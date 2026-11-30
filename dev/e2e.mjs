// e2e runner (`tie-dev test --e2e [--jobs N] [--strict-leaks] [names|globs...]`): scenarios on fresh
// instances, N at a time. One run folder: summary.txt (scenario order) + one trace folder per scenario.
// Leaked ptys (drive.log `ptys=N`) are reported per scenario and in total; `--strict-leaks` (release)
// also fails the run on any. Skipped scenarios (h.skip, drive exit 3: a precondition outside Tie, e.g.
// the screen locked) get a `skip` line with the reason and are counted apart, never as passed;
// `--strict-skips` (release) fails the run on any.
// Scenarios exporting `exclusive = true` run alone, after the others (they touch what every
// instance shares, e.g. out/viewers).
import { spawn } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync, openSync, closeSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, screenLocked } from './lib.mjs'

const args = process.argv.slice(2)
let jobs = Number(process.env.TIE_JOBS || 4)
let strictLeaks = false
let strictSkips = false
const patterns = []
for (let i = 0; i < args.length; i++) {
  const a = args[i]
  if (a === '--jobs' || a === '-j') jobs = Number(args[++i])
  else if (a.startsWith('--jobs=')) jobs = Number(a.slice(7))
  else if (/^-j\d+$/.test(a)) jobs = Number(a.slice(2))
  else if (a === '--strict-leaks') strictLeaks = true
  else if (a === '--strict-skips') strictSkips = true
  else if (a === '--slow') process.env.TIE_SLOW = '1' // instances at background QoS (lib.mjs launch)
  else if (a.startsWith('-')) (console.error(`unknown option: ${a}`), process.exit(1))
  else patterns.push(a.replace(/^dev\/scenarios\//, '').replace(/\.mjs$/, ''))
}
if (!Number.isInteger(jobs) || jobs < 1) (console.error('--jobs needs a positive integer'), process.exit(1))

// Shell glob (* ? [..]) over scenario names.
const globRe = (g) => new RegExp('^' + g.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$')
const dir = join(ROOT, 'dev/scenarios')
const all = readdirSync(dir).filter((f) => f.endsWith('.mjs')).map((f) => f.slice(0, -4)).sort()
let names = all
if (patterns.length) {
  const res = patterns.map((p) => [p, globRe(p)])
  const none = res.filter(([, re]) => !all.some((n) => re.test(n))).map(([p]) => p)
  if (none.length) (console.error(`no scenario matches: ${none.join(' ')}`), process.exit(1))
  names = all.filter((n) => res.some(([, re]) => re.test(n)))
}
const exclusive = new Set(names.filter((n) => /^export const exclusive = true/m.test(readFileSync(join(dir, `${n}.mjs`), 'utf8'))))

const p2 = (n) => String(n).padStart(2, '0')
const d = new Date()
const run = join(ROOT, 'out/log/runs', `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}-e2e`)
mkdirSync(run, { recursive: true })

const lines = new Map()
let fail = 0
let leaks = 0
let skips = 0
const one = (name) =>
  new Promise((resolve) => {
    const t0 = Date.now()
    // drive's own output (drive.log mirrors it; this also keeps a crash before that) in the trace.
    mkdirSync(join(run, name), { recursive: true })
    const out = openSync(join(run, name, 'output.log'), 'w')
    const child = spawn(process.execPath, [join(ROOT, 'dev/drive.mjs'), join(dir, `${name}.mjs`)], { cwd: ROOT, env: { ...process.env, TIE_RUN_DIR: join(run, name) }, stdio: ['ignore', out, out] })
    child.on('exit', (code) => {
      closeSync(out)
      const secs = ((Date.now() - t0) / 1000).toFixed(1)
      const log = join(run, name, 'drive.log')
      const text = existsSync(log) ? readFileSync(log, 'utf8') : ''
      let line = code === 0 ? `ok   ${name} (${secs}s)` : code === 3 ? `skip ${name} (${secs}s): ${/^SKIP: (.*)$/m.exec(text)?.[1] ?? '?'}` : `FAIL ${name} (${secs}s) (${join(run, name)}/)`
      if (code === 3) skips++
      if (code !== 0 && code !== 3) fail = 1
      const leaked = Number(/^ptys=(\d+)/m.exec(text)?.[1] ?? 0)
      if (leaked > 0) line += ` (ptys +${leaked})`
      leaks += leaked
      lines.set(name, line)
      console.log(line)
      resolve()
    })
  })

// Hidden-window scenarios skip while the screen is locked (h.hideWindow): said up front.
if (screenLocked()) console.log('screen locked: scenarios needing the window on screen will skip')
const t0 = Date.now()
const queue = names.filter((n) => !exclusive.has(n))
await Promise.all(
  Array.from({ length: Math.min(jobs, queue.length) }, async () => {
    while (queue.length) await one(queue.shift())
  }),
)
for (const n of names.filter((n) => exclusive.has(n))) await one(n)

const failed = names.filter((n) => lines.get(n).startsWith('FAIL')).length
const total = `${names.length - failed - skips}/${names.length} passed${skips ? `, ${skips} skipped` : ''}, ${Math.round((Date.now() - t0) / 1000)}s, jobs ${jobs}${process.env.TIE_SLOW === '1' ? ' (slow)' : ''}, ptys leaked ${leaks}`
writeFileSync(join(run, 'summary.txt'), names.map((n) => lines.get(n)).join('\n') + '\n' + total + '\n')
console.log(total)
if (strictLeaks && leaks > 0) (console.log(`--strict-leaks: ${leaks} pty leak(s), see the (ptys +N) lines`), (fail = 1))
if (strictSkips && skips > 0) (console.log(`--strict-skips: ${skips} skipped, see the skip lines`), (fail = 1))
console.log(`trace: ${run}`)
process.exit(fail)
