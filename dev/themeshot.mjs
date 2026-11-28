// tie-dev themeshot: PNG of a representative screen in a theme, to judge a color scheme whole and
// repeat the check later. One fresh offscreen instance; themes switched through the settings panel
// (Save), as a user would. docs/HARNESS.md "Theme screenshots".
//
// Screen: bottom bar with 3 tabs (one pinged), shelf (terminal with activity, markdown, browser),
// templates; board: left, terminal fixture (16 ANSI colors fg / bg, bold, styles, selection,
// prompt + cursor; active) over a text tile (python) over a hex tile (file deleted: "Missing"
// pill); right, the markdown sample over a collapsed terminal. Plus `<theme>-settings.png`: the
// settings panel (Appearance).
import { mkdirSync, rmSync, writeFileSync, copyFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { ROOT, sleep, tie, connectPage, launch, themeIds, defaultTheme } from './lib.mjs'
import * as h from './helpers.mjs'

const W = 1600 // window, CSS px (2x device scale: TIE_SCALE)
const H = 1000

const argv = process.argv.slice(2)
function die(msg) {
  console.error(`themeshot: ${msg}`)
  process.exit(1)
}
const opt = (name) => {
  const i = argv.indexOf(name)
  if (i < 0) return undefined
  const v = argv[i + 1]
  if (!v || v.startsWith('--')) die(`${name} needs a value`)
  return v
}
const OPTS = ['--theme', '--out', '--no-settings']
for (const a of argv) if (a.startsWith('--') && !OPTS.includes(a)) die(`unknown option ${a} (${OPTS.join(', ')})`)
const ids = themeIds()
const want = opt('--theme') ?? defaultTheme()
if (want !== 'all' && !ids.includes(want)) die(`unknown theme "${want}"; valid: all, ${ids.join(', ')}`)
const themes = want === 'all' ? ids : [want]
const settingsShot = !argv.includes('--no-settings')
// --out: a .png file (one theme; the settings shot beside it, -settings suffix) or a directory.
const outArg = opt('--out')
const toFile = outArg && /\.png$/i.test(outArg)
if (toFile && themes.length > 1) die('--out FILE.png takes one theme; give a directory for all')
const outDir = resolve(toFile ? dirname(outArg) : (outArg ?? join(ROOT, 'tmp/themeshot')))
const pathOf = (theme, suffix = '') => (toFile ? resolve(outArg).replace(/\.png$/i, `${suffix}.png`) : join(outDir, `${theme}${suffix}.png`))

// Fixture copies: the hex file gets deleted (Missing pill); the repo samples stay untouched.
const tmp = join(ROOT, 'tmp', `themeshot-${process.pid}`)
mkdirSync(tmp, { recursive: true })
const md = join(tmp, 'theme.md')
const py = join(tmp, 'theme.py')
const bin = join(tmp, 'sample.bin')
copyFileSync(join(ROOT, 'dev/samples/theme.md'), md)
copyFileSync(join(ROOT, 'dev/samples/theme.py'), py)
writeFileSync(bin, Buffer.concat([Buffer.from('TIE\0theme sample\n'), Buffer.from(Array.from({ length: 256 }, (_, i) => i))]))
const fixture = join(ROOT, 'dev/samples/theme-terminal.sh')

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
const fresh = await launch(undefined, { settings: { theme: themes[0] }, runDir: join(ROOT, 'out/log/runs', `${stamp}-themeshot`) })
let browser
try {
  const conn = await connectPage(fresh.instance)
  browser = conn.browser
  const ctx = { page: conn.page, instance: fresh.instance, sleep, tie: (...a) => tie(fresh.instance, ...a) }
  const { page } = ctx
  await page.waitForSelector('.tab')
  await h.resizeWindow(ctx, W, H)
  const ids = await build(ctx)
  for (const theme of themes) {
    if (theme !== themes[0]) await switchTheme(ctx, theme)
    await ready(ctx, ids, theme)
    const out = pathOf(theme)
    mkdirSync(dirname(out), { recursive: true })
    await page.screenshot({ path: out })
    console.log(out)
    if (settingsShot) {
      await h.openSettings(ctx, 'appearance')
      await h.settle(ctx)
      const so = pathOf(theme, '-settings')
      await page.screenshot({ path: so })
      console.log(so)
      await page.keyboard.press('Escape')
      await page.waitForSelector('.settings', { state: 'detached' })
    }
  }
} catch (e) {
  console.error(e.stack || e.message)
  process.exitCode = 1
} finally {
  await browser?.close().catch(() => {})
  await fresh.stop()
  rmSync(tmp, { recursive: true, force: true })
}

// The screen: tiles, tabs, shelf. Returns the ids readiness checks need.
async function build(ctx) {
  const [boot] = (await h.list(ctx)).tiles.map((t) => t.id)
  const m = (await ctx.tie('add', md, '--at', boot, '--side', 'r')).id
  const t = (await ctx.tie('add', 'terminal', '--cmd', `/bin/bash ${fixture}`, '--at', boot, '--side', 't', '--title', 'ansi colors')).id
  const x = (await ctx.tie('add', py, '--at', boot, '--side', 'b')).id
  await ctx.tie('close', '--tile', boot)
  const c = (await ctx.tie('add', 'terminal', '--at', m, '--side', 'b', '--title', 'collapsed')).id
  const hx = (await ctx.tie('add', bin, '--at', x, '--side', 'b')).id
  // Shelf: a terminal with unseen output (activity dot), a markdown file, a browser.
  await ctx.tie('add', 'terminal', '--shelved', '--cmd', 'echo output; exec /bin/bash --noprofile --norc -i', '--title', 'server')
  await ctx.tie('add', md, '--shelved', '--title', 'notes')
  await ctx.tie('add', 'browser', '--shelved')
  // Tabs: two more, one pinged.
  await ctx.tie('add', 'terminal', '--tab', 'new', '--title', 'build')
  const p = (await ctx.tie('add', 'terminal', '--tab', 'new', '--title', 'logs')).id
  await ctx.tie('ping', '--tile', p)

  await h.waitShell(ctx, c)
  await h.clickButton(ctx, c, 'collapse')
  // Sizes: the terminal fits its fixture (more room for the text tile), the hex tile a few rows.
  await edgeTo(ctx, x, 290)
  await edgeTo(ctx, hx, H - 290)
  await h.waitText(ctx, t, /select +the quick brown fox[\s\S]*\$/, 8000)
  await h.waitFor(ctx, async () => (await h.mdState(ctx, m)).text.includes('Footnote'), 'markdown rendered', 8000)
  for (const id of [x, hx]) await h.contentFrame(ctx, id)
  await h.waitFor(ctx, async () => (await h.contentFrame(ctx, x)).evaluate(() => document.querySelectorAll('.hljs-keyword').length > 0), 'text highlighted', 8000)
  // Hex file gone: last view stays, "Missing" pill.
  rmSync(bin)
  await h.waitFor(ctx, () => ctx.page.evaluate((id) => [...document.querySelectorAll(`.tile[data-id="${id}"] .pill`)].some((e) => e.textContent === 'Missing'), hx), 'Missing pill', 8000)
  await select(ctx, t)
  return { t, m, x, hx }
}

// The split border above tile `id` dragged to window y (its top edge moves there).
async function edgeTo(ctx, id, y) {
  const r = await h.rectOf(ctx, id)
  await h.drag(ctx, { x: r.x + r.w / 2, y: r.y - 3 }, { x: r.x + r.w / 2, y }, { steps: 6 })
  await h.waitFor(ctx, async () => Math.abs((await h.rectOf(ctx, id)).y - y) < 12, `${id} top at ${y}`)
}

// Selection in the fixture terminal: "quick brown fox" dragged over (activates the tile too).
async function select(ctx, t) {
  const r = await ctx.page.evaluate((id) => {
    const rows = document.querySelector(`.tile[data-id="${id}"] .xterm-rows`)
    const w = document.createTreeWalker(rows, NodeFilter.SHOW_TEXT)
    for (let n; (n = w.nextNode()); ) {
      const i = n.textContent.indexOf('quick brown fox')
      if (i < 0) continue
      const range = document.createRange()
      range.setStart(n, i)
      range.setEnd(n, i + 'quick brown fox'.length)
      const b = range.getBoundingClientRect()
      return { x: b.x, y: b.y, w: b.width, h: b.height }
    }
    return null
  }, t)
  if (!r) throw new Error('selection line not found')
  await h.drag(ctx, { x: r.x + 2, y: r.y + r.h / 2 }, { x: r.x + r.w - 2, y: r.y + r.h / 2 }, { steps: 6 })
  await h.waitFor(ctx, () => ctx.page.evaluate((id) => document.querySelector(`.tile[data-id="${id}"] .xterm-selection div`) !== null, t), 'terminal selection', 4000)
  await h.waitActive(ctx, t)
}

// Theme through the settings panel, saved (the instance's own settings file).
async function switchTheme(ctx, theme) {
  await h.openSettings(ctx, 'appearance')
  await ctx.page.selectOption('#set-theme', theme)
  await ctx.page.locator('.save').click()
  await ctx.page.waitForSelector('.settings', { state: 'detached' })
}

// Everything drawn in the theme: UI tokens, viewer frames' backgrounds, terminal, selection.
async function ready(ctx, { t, m, x, hx }, theme) {
  const bg = await ctx.page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim())
  const rgb = await ctx.page.evaluate((c) => {
    const e = document.createElement('div')
    e.style.color = c
    document.body.append(e)
    const v = getComputedStyle(e).color
    e.remove()
    return v
  }, bg)
  for (const id of [m, x, hx]) await h.waitFor(ctx, async () => (await (await h.contentFrame(ctx, id)).evaluate(() => getComputedStyle(document.documentElement).backgroundColor)) === rgb, `${theme}: ${id} frame background ${rgb}`, 8000)
  await h.waitFor(ctx, () => ctx.page.evaluate(([id, rgb]) => getComputedStyle(document.querySelector(`.tile[data-id="${id}"] .xterm-scrollable-element`)).backgroundColor === rgb, [t, rgb]), `${theme}: terminal background`)
  const selected = await ctx.page.evaluate((id) => document.querySelector(`.tile[data-id="${id}"] .xterm-selection div`) !== null, t)
  if (!selected) await select(ctx, t)
  await h.settle(ctx)
}
