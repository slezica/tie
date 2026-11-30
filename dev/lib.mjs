// Shared harness utilities: instance info, tie CLI wrapper, CDP page connection, fresh instances.
import { spawn, execFile, execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, openSync, mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createServer, connect as netConnect } from 'node:net'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
// Skip macOS 'reopen windows?' prompt after a crash; it blocks app launch indefinitely.
export const ELECTRON_ARGS = ['.', '-ApplePersistenceIgnoreState', 'YES']

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// The macOS screen is locked (console session): IORegistry root `IOConsoleLocked`, or the session's
// `CGSSessionScreenIsLocked` (older systems). Windows then never reach the screen (h.hideWindow).
// null: unknown (ioreg failed).
export function screenLocked() {
  try {
    const out = execFileSync('ioreg', ['-n', 'Root', '-d1'], { encoding: 'utf8', timeout: 5000 })
    return /"IOConsoleLocked" = Yes/.test(out) || /"CGSSessionScreenIsLocked"=Yes/.test(out)
  } catch {
    return null
  }
}

// Theme ids of `THEMES` (src/renderer/themes.ts), in order, read from the source (the harness can't
// import TypeScript): keys quoted or not, at the object's first level.
export function themeIds() {
  const src = readFileSync(join(ROOT, 'src/renderer/themes.ts'), 'utf8')
  const body = src.slice(src.indexOf('export const THEMES'), src.indexOf('export const DEFAULT_THEME'))
  return [...body.matchAll(/^ {2}'?([a-z0-9-]+)'?: \{/gm)].map((m) => m[1])
}
// The settings default theme (src/main/settings.ts DEFAULTS).
export const defaultTheme = () => /const DEFAULTS[^\n]*theme: '([^']+)'/.exec(readFileSync(join(ROOT, 'src/main/settings.ts'), 'utf8'))?.[1] ?? 'tie-dark'

// A log line as a human reads it: <untrusted> markers removed, \uXXXX escapes undone. Mirrors
// src/core/log.ts plainLog (the harness can't import TypeScript).
export const plainLog = (text) => text.replaceAll('<untrusted>', '').replaceAll('</untrusted>', '').replace(/\\u([0-9a-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))

export const stateDir = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'tie')
export const infoPath = (instance) => join(stateDir, `${instance}.json`)
// UI state file of an instance (main/uistate.ts: bar sizes). Fresh harness instances remove theirs
// at launch and on stop: never the dev or installed instance's.
export const uiStatePath = (instance) => join(stateDir, `${instance}.ui.json`)
// Electron profile of an instance (main: app userData = <appData>/tie-<instance>). Fresh harness
// instances remove theirs on stop.
export const userDataPath = (instance) => join(homedir(), 'Library/Application Support', `tie-${instance}`)
// Browser downloads of a fresh harness instance (TIE_DOWNLOADS, dev builds only): never the user's
// ~/Downloads. Removed on stop.
export const downloadsPath = (instance) => join(ROOT, 'tmp', `${instance}.downloads`)

export function readInfo(instance) {
  const p = infoPath(instance)
  if (!existsSync(p)) throw new Error(`instance "${instance}" not running (no ${p})`)
  return JSON.parse(readFileSync(p, 'utf8'))
}

// bin/tie's environment for an instance: never the Tie the harness itself may run in.
function tieEnv(instance) {
  const env = { ...process.env, TIE_INSTANCE: instance }
  delete env.TIE_SOCKET
  delete env.TIE_TILE
  return env
}

// Run bin/tie against an instance; returns parsed JSON (or null for empty output).
export const tie = (instance, ...args) => tieAt(instance, undefined, ...args)

// Same, run from `cwd` (relative paths, `--cwd .`, a tile's context: DIRECTORIES.md).
export function tieAt(instance, cwd, ...args) {
  return new Promise((resolve, reject) => {
    execFile(join(ROOT, 'bin/tie'), [...args, '--json'], { env: tieEnv(instance), cwd }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr.trim() || err.message))
      const out = stdout.trim()
      resolve(out ? JSON.parse(out) : null)
    })
  })
}

// bin/tie as a user runs it (no --json added): never rejects; `{code, out, err}` (exit code,
// trimmed stdout and stderr). opts.cwd: where it runs.
export function tieRaw(instance, args, { cwd } = {}) {
  return new Promise((resolve) => {
    execFile(join(ROOT, 'bin/tie'), args, { env: tieEnv(instance), cwd }, (err, stdout, stderr) => resolve({ code: err ? (err.code ?? 1) : 0, out: stdout.trim(), err: stderr.trim() }))
  })
}

// Socket errors for toolkit commands: the message alone, exit 1 (e.g. 'External control is off':
// a user-run instance only answers external callers like tie-dev with the setting on).
export function fail(e) {
  console.error(e.message)
  process.exit(1)
}

// Raw socket call (JSON-RPC) to an instance; for methods bin/tie doesn't expose (dev `input`).
export function rpc(instance, method, params = {}) {
  return new Promise((resolve, reject) => {
    const c = netConnect(readInfo(instance).socket)
    let buf = ''
    c.on('error', reject)
    c.on('connect', () => c.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) + '\n'))
    c.on('data', (d) => {
      buf += d
      if (!buf.includes('\n')) return
      c.end()
      const msg = JSON.parse(buf.slice(0, buf.indexOf('\n')))
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result)
    })
  })
}

// Connect to the instance's renderer page over the debugging port.
export async function connectPage(instance) {
  const { debugPort } = readInfo(instance)
  if (!debugPort) throw new Error('instance has no debug port (release build?)')
  let lastErr
  for (let i = 0; i < 50; i++) {
    try {
      const browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`)
      for (const ctx of browser.contexts()) {
        for (const page of ctx.pages()) {
          // Must be *this* instance's page: ports can be reused, never drive another Tie (e.g. the user's).
          const id = await page.evaluate(async () => (await window.tie?.info())?.instance).catch(() => null)
          if (id === instance) return { browser, page }
        }
      }
      await browser.close()
      lastErr = new Error('Tie page not found')
    } catch (e) {
      lastErr = e
    }
    await sleep(200)
  }
  throw lastErr
}

// Quit a dev instance without the quit question (a visible one asks on SIGTERM): the UI page's own
// `tie.quit()` (= the user's yes), over the debugging port.
export async function quitInstance(instance) {
  const { browser, page } = await connectPage(instance)
  await page.evaluate(() => window.tie.quit()).catch(() => {})
  await browser.close().catch(() => {})
}

// Settings of a fresh instance: external control on (the harness is an external socket caller);
// terminals run a bare bash, never the user's profile (speed; rc output can't break scenarios).
// Prompt: `bash-3.2$ `. A scenario wanting the login shell: `export const settings = { shell: '' }`.
export const SEED = { allowExternalControl: true, shell: '/bin/bash --noprofile --norc' }

// Launch a fresh built instance in the background; returns { instance, stop }.
// A port nobody is listening on right now (instance-name hashing can collide).
// Never 65535: Chromium ignores it as a debugging port and listens on another one (seen 2026-11-25:
// asked 65535, "DevTools listening on …:49152", connectOverCDP refused). The OS hands it out as any other.
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      srv.close(() => (port < 65535 ? resolve(port) : freePort().then(resolve, reject)))
    })
  })
}

// opts.settings: pre-seed the instance's settings file (object, merged over SEED; or raw string
// e.g. malformed JSON, written as-is).
// opts.hiddenWindow: never-shown real window instead of offscreen (input reaches content frames).
// opts.env: extra environment (scenario `export const env`).
// opts.uiState: pre-seed the instance's UI state file (object as JSON, or a raw string as-is).
// opts.restart: the same instance again (ctx.restart): settings and UI state files kept as they are,
// the Electron log appended.
export async function launch(instance = `drive-${process.pid}`, opts = {}) {
  rmSync(infoPath(instance), { force: true })
  if (instance === 'default' || instance === 'dev') throw new Error(`launch: refusing instance ${instance} (fresh instances only)`)
  // Own settings file: tests never see (or touch) the user's settings.
  const env = {
    ...process.env,
    TIE_INSTANCE: instance,
    TIE_BACKGROUND: opts.hiddenWindow ? 'hidden' : '1',
    TIE_CWD: ROOT,
    TIE_SETTINGS: join(ROOT, 'tmp', `${instance}.settings.json`),
    TIE_DOWNLOADS: downloadsPath(instance),
    TIE_DEBUG_PORT: String(await freePort()),
    TIE_SCALE: process.env.TIE_SCALE || '2', // like a retina Mac
    BASH_SILENCE_DEPRECATION_WARNING: '1', // macOS bash's zsh notice: screens start with the prompt
    ...opts.env,
  }
  // Trace folder (TIE_RUN_DIR): app log with all debug tags + Electron stderr, kept after the run.
  const runDir = opts.runDir
  if (runDir) {
    mkdirSync(runDir, { recursive: true })
    env.TIE_LOG = join(runDir, 'app.log')
    env.TIE_DEBUG = opts.env?.TIE_DEBUG ?? (process.env.TIE_DEBUG || '*') // scenario env wins (sec-log: debug off)
  }
  delete env.TIE_SOCKET
  delete env.TIE_TILE
  delete env.ELECTRON_RUN_AS_NODE
  mkdirSync(join(ROOT, 'tmp'), { recursive: true })
  if (!opts.restart) {
    rmSync(env.TIE_SETTINGS, { force: true })
    rmSync(`${env.TIE_SETTINGS}.bak`, { force: true }) // "Recreate with defaults" backup (settings-malformed-recreate)
    // The harness drives Tie from outside (not from a Tie terminal): external control seeded on.
    // Scenario settings win (seed first); a raw string is written as-is (no seed).
    const seeded = typeof opts.settings === 'string' ? opts.settings : JSON.stringify({ ...SEED, ...opts.settings })
    writeFileSync(env.TIE_SETTINGS, seeded)
    rmSync(uiStatePath(instance), { recursive: true, force: true }) // a directory: layout-bars-state (unreadable case)
    if (opts.uiState !== undefined) writeFileSync(uiStatePath(instance), typeof opts.uiState === 'string' ? opts.uiState : JSON.stringify(opts.uiState))
  }
  const errFile = runDir ? join(runDir, 'electron.log') : join(ROOT, 'tmp', `${instance}.stderr`)
  const err = openSync(errFile, opts.restart ? 'a' : 'w')
  const bin = join(ROOT, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron')
  // Electron's binary is downloaded by `install-electron` (our postinstall), not by its package.
  if (!existsSync(bin)) throw new Error(`no Electron binary at ${bin}: run npm install (postinstall downloads it)`)
  // TIE_SLOW=1 (`test --e2e --slow`): the instance at background QoS (`taskpolicy -b`: efficiency
  // cores, lowest priority; its processes inherit it), about the speed of a locked or sleeping Mac
  // (2026-11-30: scenario times as in a locked run). For timing-sensitive flakes (HARNESS.md "Slow").
  const slow = process.env.TIE_SLOW === '1'
  const child = slow ? spawn('/usr/sbin/taskpolicy', ['-b', bin, ...ELECTRON_ARGS], { cwd: ROOT, env, stdio: ['ignore', err, err] }) : spawn(bin, ELECTRON_ARGS, { cwd: ROOT, env, stdio: ['ignore', err, err] })
  // The info file, once complete: main writes it in place, so a read may catch it half-written
  // (seen under parallel load).
  const info = () => {
    try {
      return readInfo(instance)
    } catch {
      return null
    }
  }
  for (let i = 0; i < 150 && !info()?.pid; i++) await sleep(100)
  if (!info()?.pid) {
    child.kill()
    throw new Error(`instance failed to start, see ${errFile}`)
  }
  // Kill Electron itself (pid from info file), not the npm wrapper.
  const pid = info().pid
  // keep: the instance's files stay (settings, UI state, profile): a restart follows (ctx.restart).
  const stop = async ({ keep = false } = {}) => {
    try {
      process.kill(pid, 'SIGTERM')
    } catch {}
    // Gone, not just quitting (the info file goes first; Electron may still write its userData).
    const alive = () => {
      try {
        return process.kill(pid, 0)
      } catch {
        return false
      }
    }
    for (let i = 0; i < 50 && alive(); i++) await sleep(100)
    if (keep) return
    if (!runDir) rmSync(errFile, { force: true })
    rmSync(env.TIE_SETTINGS, { force: true })
    rmSync(`${env.TIE_SETTINGS}.bak`, { force: true })
    rmSync(env.TIE_DOWNLOADS, { recursive: true, force: true })
    rmSync(uiStatePath(instance), { recursive: true, force: true }) // a directory: layout-bars-state (unreadable case)
    rmSync(userDataPath(instance), { recursive: true, force: true })
  }
  return { instance, stop }
}

// Live pty count: /dev/ttysNNN nodes exist only while a master is open (macOS removes them on close).
// The runner compares before launch / after stop: a scenario that leaves ptys behind leaked them
// (or the machine's pty subsystem is wedged: `tie-dev ptys`).
import { readdirSync } from 'node:fs'
export function ptys() {
  return readdirSync('/dev').filter((n) => n.startsWith('ttys')).length
}

// Processes of an instance still alive (environment TIE_INSTANCE=<instance>: every terminal's
// processes inherit it), from `ps eww`. After stop: terminal processes left behind (holding a pty) or
// spawn-helpers stuck in the kernel (the pty wedge). Per instance: parallel runs don't disturb it.
// Electron's own helpers (no tty) may linger a moment and are not counted.
export function leftovers(instance) {
  const out = execFileSync('ps', ['eww', '-o', 'pid=,tty=,command=', '-U', String(process.getuid())], { encoding: 'utf8', maxBuffer: 64 << 20 })
  const mark = ` TIE_INSTANCE=${instance} `
  return out
    .split('\n')
    .filter((l) => `${l} `.includes(mark))
    .map((l) => /^\s*(\d+)\s+(\S+)\s+(.*)$/.exec(l))
    .filter((m) => m && (m[2] !== '??' || m[3].includes('spawn-helper')))
    .map((m) => ({ pid: Number(m[1]), tty: m[2], command: m[3].slice(0, 120) }))
}
// Ptys an instance left behind: distinct ttys of its leftover processes (each stuck spawn-helper: one).
export const leakedPtys = (procs) => new Set(procs.map((p) => (p.tty === '??' ? `helper-${p.pid}` : p.tty))).size
