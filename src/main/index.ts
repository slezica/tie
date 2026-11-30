import { app, BrowserWindow, Menu, screen, session, systemPreferences, dialog } from 'electron'
import { join } from 'node:path'
import { writeFileSync, rmSync } from 'node:fs'
import { untrusted } from '../core/log'
import { instance, socketPath, infoPath, logPath, debugPort, debugTags, log, PRIVATE } from './env'
import { initPty } from './pty'
import { startSocket } from './socket'
import { harden, setUiUrl, openExternal, uiIpc, serveShell, UI_URL, UI_PARTITION, noNetwork, noWebRtcUdp } from './security'
import { initKeys, setKeysSuspended, setBindings, quitChord, keyMode } from './keys'
import { accelerator } from '../core/keymap'
import { openContent, closeContent, killContent, clearContent, serveContent, initContent } from './content'
import { fileViewer, openDoc, closeDoc, clearDocs, pickFile, setNextPick, startWalk, stopWalk, stopWalks, type DocPush } from './docs'
import { initBrowserSession, noDownloads, guestMethod, allowDownload, onPopup, onPreventUnload, unloadGuest, leaveGuest } from './guest'
import { getSettings, setSettings, defaultShell, settingsPath, validateSettings, saveRefusal, loadRefusal, fileChanged, loadError, ignoreSettingsFile, reloadSettings, recreateSettings, backupPath, watchSettings } from './settings'
import { applyStaged } from './update'
import { uiState, setBarSizes } from './uistate'

const dev = !app.isPackaged
// A staged update (tie-dev install while Tie ran) swaps in first, then relaunches: update.ts.
const updating = applyStaged()
app.setName('Tie')
// macOS press-and-hold (accent picker) off: held keys repeat, as in any terminal. Registration
// domain: in memory, this launch only, nothing written to disk (the dev bundle id,
// com.github.Electron, is shared with every dev Electron app); registered before any window or text
// input exists, so no relaunch needed. A user's own `defaults write com.salezica.tie
// ApplePressAndHoldEnabled -bool true` (app domain) still wins. TERMINALS.md "Keys".
if (process.platform === 'darwin') {
  systemPreferences.registerDefaults({ ApplePressAndHoldEnabled: false })
  log('keys', 'press-and-hold', JSON.stringify(systemPreferences.getUserDefault('ApplePressAndHoldEnabled', 'string'))) // "0" = registered off; "" = unset
}
// TIE_BACKGROUND=1 (harness instances): offscreen rendering, no visible window, no dock icon,
// never takes focus. Driven entirely over the debugging port.
// TIE_BACKGROUND=hidden: a real (not offscreen) window that is never shown. Input routes like a
// visible window (into content frames), which offscreen rendering doesn't do.
const background = !!process.env.TIE_BACKGROUND

// Uncaught exceptions and rejections in main: always logged (`[error]`, with the stack), so a run
// nobody watches leaves a record (the harness fails a scenario that logs one, HARNESS.md).
// Electron's default only shows a dialog. Still shown to the user, except in background instances
// (a dialog nobody dismisses would hold the run).
function uncaught(kind: string, e: unknown) {
  const text = e instanceof Error ? (e.stack ?? e.message) : String(e)
  log('error', kind, untrusted(text)) // the message may carry values that aren't Tie's
  if (!background) dialog.showErrorBox(`Tie: ${kind}`, text)
}
process.on('uncaughtException', (e) => uncaught('uncaught exception', e))
process.on('unhandledRejection', (e) => uncaught('unhandled rejection', e))
const offscreen = background && process.env.TIE_BACKGROUND !== 'hidden'

// Per-instance user data, so instances don't share the single-instance lock.
app.setPath('userData', join(app.getPath('appData'), `tie-${instance}`))
if (dev) app.commandLine.appendSwitch('remote-debugging-port', String(debugPort))
// Harness and packaging smoke instances: Chromium's cookie encryption key would otherwise prompt for
// the Keychain ("Tie Safe Storage"), once per ad-hoc signed binary; a mock keychain keeps them quiet.
if (background) app.commandLine.appendSwitch('use-mock-keychain')
// SECURITY: a cross-origin iframe may call window.focus() / el.focus() and take the focus (and the
// keyboard) at any time. Blink can refuse focus from a frame without transient user activation when
// the frame's permissions policy disallows `focus-without-user-activation` (content iframes:
// frame.ts `allow`); the check is behind this runtime feature.
app.commandLine.appendSwitch('enable-blink-features', 'BlockingFocusWithoutUserActivation')

if (updating) {
  // exiting: the relaunch starts the new version
} else if (!app.requestSingleInstanceLock()) {
  console.error(`tie: instance "${instance}" already running`)
  app.exit(1)
}

let win: BrowserWindow | null = null
const ipc = uiIpc(() => win)
let quitting = false
const pty = initPty(() => (win && !win.isDestroyed() ? win.webContents : null))
// Put on PATH in Tie terminals: the repo's bin/ in dev; Tie.app/Contents/Resources/bin when installed.
const binDir = app.isPackaged ? join(process.resourcesPath, 'bin') : join(app.getAppPath(), 'bin')

// Renderer RPC: socket calls forwarded to renderer, replies matched by id.
// Calls wait until the renderer has registered its driver.
let rendererReady: () => void
const ready = new Promise<void>((r) => (rendererReady = r))
let uiUp = false // the UI page is booted (asks before quitting); false while it reloads or after a crash
ipc.on('renderer:ready', () => {
  uiUp = true
  rendererReady()
})

let nextReq = 1
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
async function callRenderer(method: string, params: unknown): Promise<unknown> {
  await ready
  return new Promise((resolve, reject) => {
    if (!win) return reject(new Error('no window'))
    const reqId = nextReq++
    pending.set(reqId, { resolve, reject })
    win.webContents.send('rpc:request', reqId, method, params)
    setTimeout(() => {
      if (pending.delete(reqId)) reject(new Error(`timeout: ${method}`))
    }, 10_000)
  })
}
ipc.on('rpc:reply', (_e, reqId: number, error: string | null, result: unknown) => {
  const p = pending.get(reqId)
  if (!p) return
  pending.delete(reqId)
  if (error) p.reject(new Error(error))
  else p.resolve(result)
})

ipc.handle('pty:spawn', (_e, o) => {
  const env = { ...o.env, TIE_SOCKET: socketPath, TIE_INSTANCE: instance, PATH: `${binDir}:${process.env.PATH ?? ''}` }
  return pty.spawn({ ...o, env })
})
ipc.on('pty:write', (_e, id: number, data: string) => pty.write(id, data))
ipc.on('pty:resize', (_e, id: number, cols: number, rows: number) => pty.resize(id, cols, rows))
ipc.on('pty:kill', (_e, id: number) => pty.kill(id))
ipc.handle('pty:cwd', (_e, id: number) => pty.cwd(id))
// SECURITY: reports only booleans + the foreground name about Tie's own ptys (by pid; other pids:
// not busy). Asked at close / quit time (TERMINALS.md "Busy"). At most 256 pids per call.
ipc.handle('pty:busy', (_e, ids: unknown) => {
  const list = Array.isArray(ids) ? ids.filter((x): x is number => Number.isInteger(x)).slice(0, 256) : []
  return Object.fromEntries(list.map((id) => [id, pty.busy(id)]))
})
ipc.handle('app:info', () => ({ instance, socket: socketPath, home: app.getPath('home'), cwd: process.env.TIE_CWD || app.getPath('home'), debugTags, dev }))
// Settings (SETTINGS.md "File"): `changed` read fresh from disk at each call; `error`: why Save is
// blocked (unparseable file at startup); `loadError`: the startup failure (dialog).
const about = () => ({ version: app.getVersion(), instance, electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node, log: logPath })
const settingsInfo = () => ({ about: about(), settings: getSettings(), defaults: { shell: defaultShell() }, path: settingsPath, backup: backupPath, error: loadRefusal(), changed: fileChanged(), loadError: loadError() })
ipc.handle('settings:get', () => settingsInfo())
ipc.handle('settings:set', (_e, patch) => {
  // SECURITY / data: refused while the file is unparseable (kept for the user to fix) or changed on
  // disk since loaded (would overwrite an edit the user hasn't seen): main's guard, not the button.
  const refusal = saveRefusal()
  const errors = refusal ? [{ field: 'file', message: refusal }] : validateSettings(patch)
  if (errors.length) return { ok: false, errors }
  const settings = setSettings(patch)
  applySettings()
  return { ok: true, settings }
})
ipc.handle('settings:ignore', () => {
  ignoreSettingsFile()
  return settingsInfo()
})
ipc.handle('settings:reload', () => {
  const r = reloadSettings()
  if (r.ok) applySettings()
  return r
})
ipc.handle('settings:recreate', () => {
  const r = recreateSettings()
  if (r.ok) applySettings()
  return r
})
// UI state (uistate.ts): bar sizes at boot; a resize's end (main validates the payload).
ipc.handle('ui:get', () => uiState())
ipc.handle('ui:bar-sizes', (_e, sizes: unknown) => setBarSizes(sizes))
ipc.handle('content:open', (_e, root: unknown, kind: unknown, page: unknown) => openContent(root, kind, page))
ipc.on('content:close', (_e, token: unknown) => closeContent(token))
ipc.on('content:kill', (_e, token: unknown) => killContent(token, win?.webContents.mainFrame ?? null))
const pushDoc = (id: number, p: DocPush) => win?.webContents.send('doc:changed', id, p)
ipc.handle('doc:viewer', (_e, path: unknown, kind: unknown) => fileViewer(path, kind ?? undefined))
ipc.handle('doc:open', (_e, path: unknown, kind: unknown) => openDoc(path, kind, pushDoc))
ipc.on('doc:close', (_e, id: unknown) => closeDoc(id))
ipc.handle('doc:pick', (_e, defaultPath: unknown) => pickFile(win, defaultPath))
// Picker walks (docs.ts startWalk: checks dir + gen; one per window): chunks as doc:walk-chunk.
ipc.handle('doc:walk', (e, dir: unknown, opts: unknown) => startWalk(e.sender.id, dir, opts, (gen, chunk) => !e.sender.isDestroyed() && e.sender.send('doc:walk-chunk', gen, chunk)))
ipc.on('doc:walk-stop', (e, gen: unknown) => stopWalk(e.sender.id, gen))
ipc.on('keys:suspend', (_e, on: unknown) => setKeysSuspended(on))
ipc.on('guest:download-ok', (_e, url: unknown, guest: unknown) => allowDownload(url, guest))
ipc.handle('guest:unload', (_e, guest: unknown) => unloadGuest(guest))
ipc.on('guest:leave', (_e, guest: unknown) => leaveGuest(guest))
ipc.on('app:quit', () => quitNow())
ipc.on('external:open', (_e, url: unknown) => openExternal(url))
ipc.on('log', (_e, tag: string, ...args: unknown[]) => log(tag, ...args))

// Borderless: hide the traffic lights (title bar is already hidden; the strips stay draggable).
function applyWindowSettings() {
  if (process.platform === 'darwin' && win && !win.isDestroyed()) win.setWindowButtonVisibility(!getSettings().borderless)
}
ipc.on('window:borderless-preview', (_e, on: boolean) => {
  if (process.platform === 'darwin') win?.setWindowButtonVisibility(!on)
})

function createWindow(ses: Electron.Session) {
  const { workArea } = screen.getPrimaryDisplay()
  // Borderless at creation: frameless with square corners (macOS only allows that when frameless,
  // and only at creation). Toggling later hides the traffic lights live; corners follow on restart.
  const frame = getSettings().borderless
    ? { frame: false, roundedCorners: false }
    : { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 12, y: 7 } } // centred in the 28 px title strip (--strip-h; buttons 14 px)
  win = new BrowserWindow({
    ...workArea,
    ...frame,
    backgroundColor: '#1b1e23', // ≈ Tie Dark app background, avoids a flash at startup
    show: false,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      session: ses, // in-memory (security.ts UI_PARTITION): content storage never on disk
      sandbox: true,
      contextIsolation: true,
      // Harness: TIE_SCALE sets the offscreen device scale (default 1x; real Macs are 2x).
      offscreen: offscreen ? { deviceScaleFactor: Number(process.env.TIE_SCALE) || 1 } : false,
      // Harness instances never throttle. TIE_THROTTLE=1 (harness, with TIE_BACKGROUND=hidden):
      // throttling on as in the real app, so a hidden window (dev socket `window-hide`) gets no
      // rAF and slow timers (`content-hidden-window`).
      backgroundThrottling: !background || !!process.env.TIE_THROTTLE,
      webviewTag: true, // browser tiles: guests attach only through attachGuest (guest.ts)
    },
  })
  // A (re)load (e.g. dev HMR) starts a fresh UI with no tiles: drop the old ptys and content tokens.
  // SECURITY: on commit (`did-navigate`), not `did-start-loading`: the latter also fires for
  // navigations the guards then block, so hostile content could kill every terminal.
  win.webContents.on('did-navigate', () => {
    uiUp = false // until the fresh page says ready
    clearContent()
    clearDocs()
    stopWalks()
    if (pty.count()) {
      log('pty', 'page reload, killing', pty.count())
      pty.killAll()
    }
  })
  noWebRtcUdp(win.webContents)
  initKeys(win, (action) => win?.webContents.send('keys:action', action), (c) => win?.webContents.send('keys:capture', c))
  initContent(win.webContents, (channel, ...args) => win?.webContents.send(channel, ...args))
  applyWindowSettings()
  win.once('ready-to-show', () => !background && win?.show())
  win.webContents.on('render-process-gone', () => (uiUp = false))
  // Red button: the same question as ⌘Q.
  win.on('close', (e) => {
    if (quitting) return
    e.preventDefault()
    askQuit()
  })
  win.on('closed', () => {
    stopWalks()
    win = null
  })
  if (process.env.ELECTRON_RENDERER_URL) {
    setUiUrl(process.env.ELECTRON_RENDERER_URL)
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    setUiUrl(UI_URL)
    win.loadURL(UI_URL)
  }
}

// Dev builds only, answered by main (harness): `frames` (tie-dev frames), `input`: a key or mouse
// event through webContents.sendInputEvent. Unlike CDP input, it passes before-input-event like
// real keys (shortcuts live there). `pick {path}`: the next file picker's answer in harness
// instances (null = cancel; docs.ts). `guest {action}`: browser guests (guest.ts). `window-close`:
// the window's close, as its red button. `window-size {w, h}`: resize the window (layout tests).
// `key-mode`: main's key suspend level (`off | fields | capture`, keys.ts), read-only.
const devMethods: Record<string, (params: unknown) => unknown> = {
  frames: () => frameTree(),
  'window-close': () => void win?.close(), // as the red button (close event)
  'window-size': (params) => {
    const { w, h } = params as { w: number; h: number }
    win?.setSize(Math.round(w), Math.round(h))
  },
  // Hidden as the real app's window is when hidden or covered (page `hidden`, no rAF; with
  // TIE_THROTTLE). A never-shown window counts as visible: shown once (transparent, inactive: nothing
  // on screen, no focus taken), then hidden. Each step waits for Electron's macOS `show` / `hide`,
  // fired by the window's occlusion state (what the page's visibility follows). The show never lands
  // while the screen is locked or another app holds the display (exclusive fullscreen): hiding a window
  // that never reached the screen changes nothing (`{shown: false}`; the harness skips, HARNESS.md).
  'window-hide': async () => {
    const w = win
    if (!w) return { shown: false, hidden: false }
    const event = (name: 'show' | 'hide', ms: number) =>
      new Promise<boolean>((done) => {
        const on = () => (clearTimeout(timer), done(true))
        const timer = setTimeout(() => (w.off(name as 'show', on), done(false)), ms)
        w.once(name as 'show', on)
      })
    w.setOpacity(0)
    const show = event('show', 3000)
    w.showInactive()
    const shown = await show
    const hide = shown ? event('hide', 3000) : Promise.resolve(false)
    w.hide()
    return { shown, hidden: await hide }
  },
  // The UI page as Chromium sees it, over 1 s: visibility state, animation frames run. Asked from
  // main: an attached debugger (Playwright) keeps a hidden window's page visible and painting.
  'window-state': () =>
    win?.webContents.executeJavaScript(
      `new Promise((done) => { let frames = 0; const tick = () => (frames++, requestAnimationFrame(tick)); requestAnimationFrame(tick); setTimeout(() => done({ visibility: document.visibilityState, frames }), 1000) })`,
    ),
  input: (params) => win?.webContents.sendInputEvent(params as Electron.KeyboardInputEvent),
  pick: (params) => setNextPick((params as { path?: unknown } | null)?.path),
  guest: (params) => guestMethod(params, shellSession), // browser guests (guest.ts)
  'key-mode': () => keyMode(),
}
let shellSession: Electron.Session | null = null

// The window's frame tree; content frames should be out-of-process.
function frameTree() {
  const top = win?.webContents.mainFrame
  if (!top) return []
  return top.framesInSubtree.map((f) => ({ url: f.url, origin: f.origin, pid: f.osProcessId, outOfProcess: f.osProcessId !== top.osProcessId, depth: depth(f) }))
}
const depth = (f: Electron.WebFrameMain): number => (f.parent ? 1 + depth(f.parent) : 0)

// Main's side of applying settings (save, reload, recreate); the UI applies its own (renderer
// settings.ts applySettings).
function applySettings() {
  applyWindowSettings()
  applyBindings()
}

// Keymap (keys.ts) + the Quit menu label, from the settings' bindings: startup and every apply.
function applyBindings() {
  setBindings(getSettings().bindings)
  setMenu()
}

function setMenu() {
  const quit = accelerator(quitChord())
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        role: 'appMenu',
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: () => win?.webContents.send('settings:open') },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          // The `quit` binding shown but not registered: main's keys.ts matches it (in guests too). Both ask.
          { label: 'Quit Tie', ...(quit && { accelerator: quit }), registerAccelerator: false, click: () => askQuit() },
        ],
      },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: dev ? [{ role: 'reload' }, { role: 'toggleDevTools' }, { role: 'togglefullscreen' }] : [{ role: 'togglefullscreen' }],
      },
      // No windowMenu: its cmd+w would close the single window.
    ]),
  )
}

harden()

app.whenReady().then(async () => {
  if (updating) return
  if (background && process.platform === 'darwin') app.setActivationPolicy('accessory')
  applyBindings()
  const ses = session.fromPartition(UI_PARTITION)
  serveShell(ses, join(import.meta.dirname, '../renderer'))
  serveContent(ses)
  await noNetwork(ses, dev ? process.env.ELECTRON_RENDERER_URL : undefined)
  noDownloads(ses)
  shellSession = ses
  initBrowserSession((d) => win?.webContents.send('guest:download', d))
  onPopup((p) => win?.webContents.send('guest:popup', p))
  onPreventUnload((g) => win?.webContents.send('guest:prevent-unload', g))
  createWindow(ses)
  // Hand edits are reported, never applied (no auto-reload): the panel shows a banner.
  watchSettings((changed) => win?.webContents.send('settings:file', { changed, path: settingsPath }))
  startSocket(socketPath, (method, params) => (dev && method in devMethods ? Promise.resolve(devMethods[method](params)) : callRenderer(method, params)), {
    tiles: pty.tiles,
    allowExternal: () => getSettings().allowExternalControl,
    busyIgnoring: pty.busyIgnoring,
  })
  await ready
  writeFileSync(infoPath, JSON.stringify({ pid: process.pid, instance, socket: socketPath, debugPort: dev ? debugPort : null, log: logPath }), { mode: PRIVATE })
  log('app', 'ready', { instance, socketPath, debugPort })
})

// Quit asks first. ⌘Q (renderer), menu Quit and the red button ask the UI directly (askQuit);
// anything else reaching before-quit unconfirmed (Dock, logout, signals: Electron turns SIGTERM /
// SIGINT into app.quit(), Node never sees them) asks too, except in background (harness) instances,
// where signals are how the harness stops Tie. The user's yes: app:quit → quitNow. No question
// when the UI isn't up (booting, reloading, crashed) or there is no window.
let confirmed = false
function quitNow() {
  confirmed = true
  app.quit()
}
function askQuit() {
  if (uiUp && win && !win.isDestroyed()) win.webContents.send('app:ask-quit')
  else quitNow()
}

// Graceful quit: stop ptys and wait for their exit callbacks before Electron tears down.
app.on('before-quit', (e) => {
  if (quitting) return
  e.preventDefault()
  if (!confirmed && !background && uiUp && win && !win.isDestroyed()) return win.webContents.send('app:ask-quit')
  quitting = true
  rmSync(socketPath, { force: true })
  rmSync(infoPath, { force: true })
  // exit (not quit): skips a second quit cycle, ptys are already gone.
  pty.killAll().finally(() => app.exit(0))
})

