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
const OPTS = ['--theme', '--out', '--no-settings', '--contrast']
for (const a of argv) if (a.startsWith('--') && !OPTS.includes(a)) die(`unknown option ${a} (${OPTS.join(', ')})`)
const ids = themeIds()
const want = opt('--theme') ?? defaultTheme()
if (want !== 'all' && !ids.includes(want)) die(`unknown theme "${want}"; valid: all, ${ids.join(', ')}`)
const themes = want === 'all' ? ids : [want]
const settingsShot = !argv.includes('--no-settings')
const contrast = argv.includes('--contrast')
// --out: a .png file (one theme; the settings shot beside it, -settings suffix) or a directory.
const outArg = opt('--out')
const toFile = outArg && /\.png$/i.test(outArg)
if (toFile && themes.length > 1) die('--out FILE.png takes one theme; give a directory for all')
const outDir = resolve(toFile ? dirname(outArg) : (outArg ?? join(ROOT, 'tmp/themeshot')))
const pathOf = (theme, suffix = '') => (toFile ? resolve(outArg).replace(/\.png$/i, `${suffix}.png`) : join(outDir, `${theme}${suffix}.png`))

// Contrast report (--contrast): WCAG ratios of resolved colors, per UI role. A role: element
// (first match of `sel`), what to read (`prop`: 'color' (default), 'border' (border-top color over its
// own background), 'var:--x' (a probe element inside it, colored by that token)), and the
// target ratio (`min`: 4.5 text to read, 3 icons / large or secondary marks, lower for decorative).
// Foreground: its color, alpha × every ancestor's opacity; background: the ancestors' background
// colors composited down to an opaque one (images and gradients ignored).
const SHELL_ROLES = [
  { name: 'tile title (active)', sel: '.tile.active .titlebar .title', min: 4.5 },
  { name: 'tile title (inactive)', sel: '.tile:not(.active) .titlebar .title', min: 4.5 },
  { name: 'title icon (inactive)', sel: '.tile:not(.active) .titlebar .glyph', min: 3 },
  { name: 'title icon (active, accent)', sel: '.tile.active .titlebar .glyph', min: 3 },
  { name: 'title buttons', sel: '.tile:not(.active) .titlebar .btn.close', min: 3 },
  { name: 'pill (Missing)', sel: '.titlebar .pill', min: 3 },
  { name: 'nav button', sel: '.nav-btn:not(:disabled)', min: 3 },
  { name: 'nav button (disabled)', sel: '.nav-btn:disabled', min: 1.5 },
  { name: 'location', sel: '.navbar .location', min: 4.5 },
  { name: 'tab (current)', sel: '.tab.current .tab-title', min: 4.5 },
  { name: 'tab (other)', sel: '.tab:not(.current) .tab-title', min: 4.5 },
  { name: 'tab +', sel: '#tab-add', min: 3 },
  { name: 'brand (faint)', sel: '#brand', min: 2 },
  { name: 'shelf icon', sel: '#shelf .item .ico', min: 3 },
  { name: 'template icon', sel: '#templates .template .ico', min: 3 },
  { name: '--muted on bar', sel: '#bar-bottom', prop: 'var:--muted', min: 4.5 },
  { name: '--faint on bar', sel: '#bar-bottom', prop: 'var:--faint', min: 2 },
  { name: '--muted on tile', sel: '.tile .body', prop: 'var:--muted', min: 4.5 },
  { name: '--faint on tile', sel: '.tile .body', prop: 'var:--faint', min: 2 },
  { name: 'tile border', sel: '.tile', prop: 'border', min: 1.5 },
  { name: 'terminal text', sel: '.tile .xterm-rows', min: 4.5 },
]
const SETTINGS_ROLES = [
  { name: 'settings: label', sel: '.settings section.current label', min: 4.5 },
  { name: 'settings: nav (other)', sel: '.settings nav button:not(.current)', min: 4.5 },
  { name: 'settings: section title', sel: '.settings section.current h3', min: 4.5 },
  { name: 'settings: summary', sel: '.settings .layout-row .summary', min: 4.5 },
  { name: 'settings: status (path)', sel: '.settings .status', min: 4.5 },
  { name: 'settings: input text', sel: '.settings section.current input', min: 4.5 },
  { name: 'settings: button disabled', sel: '.settings .layout-row button:disabled', min: 1.5 },
  { name: 'settings: --muted on panel', sel: '.settings section.current', prop: 'var:--muted', min: 4.5 },
  { name: 'settings: --faint on panel', sel: '.settings section.current', prop: 'var:--faint', min: 2 },
]
const FRAME_ROLES = {
  markdown: [
    { name: 'md: body', sel: '#doc p', min: 4.5 },
    { name: 'md: link', sel: '#doc p a', min: 4.5 },
    { name: 'md: blockquote', sel: '#doc blockquote', min: 4.5 },
    { name: 'md: h6', sel: '#doc h6', min: 4.5 },
    { name: 'md: footnotes', sel: 'section.footnotes', min: 4.5 },
    { name: 'md: code comment', sel: '#doc .hljs-comment', min: 4.5 },
  ],
  text: [
    { name: 'text: body', sel: '#lines', min: 4.5 },
    { name: 'text: gutter', sel: '#gutter', min: 3 },
    { name: 'text: comment', sel: '.hljs-comment', min: 4.5 },
  ],
  hex: [
    { name: 'hex: bytes', sel: '.r', min: 4.5 },
    { name: 'hex: offset', sel: '.o', min: 3 },
    { name: 'hex: zero bytes', sel: '.z', min: 1.5 },
  ],
}

// Fixture copies: the hex file gets deleted (Missing pill); the repo samples stay untouched.
// Fixed names (folder, instance): the same pixels run to run (titles, paths, brand), so two runs
// diff cleanly; one run at a time.
const tmp = join(ROOT, 'tmp', 'themeshot-files')
mkdirSync(tmp, { recursive: true })
const md = join(tmp, 'theme.md')
const py = join(tmp, 'theme.py')
const bin = join(tmp, 'sample.bin')
copyFileSync(join(ROOT, 'dev/samples/theme.md'), md)
copyFileSync(join(ROOT, 'dev/samples/theme.py'), py)
writeFileSync(bin, Buffer.concat([Buffer.from('TIE\0theme sample\n'), Buffer.from(Array.from({ length: 256 }, (_, i) => i))]))
const fixture = join(ROOT, 'dev/samples/theme-terminal.sh')

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
const fresh = await launch('themeshot', { settings: { theme: themes[0] }, runDir: join(ROOT, 'out/log/runs', `${stamp}-themeshot`) })
let browser
try {
  const conn = await connectPage(fresh.instance)
  browser = conn.browser
  const ctx = { page: conn.page, instance: fresh.instance, sleep, tie: (...a) => tie(fresh.instance, ...a) }
  const { page } = ctx
  await page.waitForSelector('.tab')
  await h.resizeWindow(ctx, W, H)
  const ids = await build(ctx)
  const report = {} // theme → role → {ratio, fg, bg}
  for (const theme of themes) {
    if (theme !== themes[0]) await switchTheme(ctx, theme)
    await ready(ctx, ids, theme)
    const out = pathOf(theme)
    mkdirSync(dirname(out), { recursive: true })
    await page.screenshot({ path: out })
    console.log(out)
    if (contrast) report[theme] = await measureScreen(ctx, ids)
    if (settingsShot || contrast) {
      await h.openSettings(ctx, 'appearance')
      await h.settle(ctx)
      if (settingsShot) {
        const so = pathOf(theme, '-settings')
        await page.screenshot({ path: so })
        console.log(so)
      }
      if (contrast) Object.assign(report[theme], await measure(page, SETTINGS_ROLES))
      await page.keyboard.press('Escape')
      await page.waitForSelector('.settings', { state: 'detached' })
    }
  }
  if (contrast) {
    const text = table(report)
    const file = join(toFile ? dirname(resolve(outArg)) : outDir, want === 'all' ? 'contrast.txt' : `${want}-contrast.txt`)
    writeFileSync(file, text)
    console.log(file)
    console.log(text)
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

async function measureScreen(ctx, { m, x, hx }) {
  const out = await measure(ctx.page, SHELL_ROLES)
  for (const [id, kind] of [[m, 'markdown'], [x, 'text'], [hx, 'hex']]) Object.assign(out, await measure(await h.contentFrame(ctx, id), FRAME_ROLES[kind]))
  return out
}

// Ratios in a page or frame. → {role: {ratio, fg, bg, min} | {missing}}.
function measure(target, roles) {
  return target.evaluate((roles) => {
    const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    const rgba = (c) => {
      cv.clearRect(0, 0, 1, 1)
      cv.fillStyle = '#000'
      cv.fillStyle = c
      cv.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = cv.getImageData(0, 0, 1, 1).data
      return [r, g, b, a / 255]
    }
    const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1)
    const bgOf = (el) => {
      const layers = []
      for (let e = el; e; e = e.parentElement) {
        const c = rgba(getComputedStyle(e).backgroundColor)
        if (c[3] > 0) layers.push(c)
        if (c[3] >= 1) break
      }
      let base = layers.at(-1)?.[3] >= 1 ? layers.pop() : [255, 255, 255, 1]
      while (layers.length) base = over(layers.pop(), base)
      return base
    }
    const opacity = (el) => {
      let o = 1
      for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity)
      return o
    }
    const lum = ([r, g, b]) => {
      const f = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
    }
    const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
    const out = {}
    for (const r of roles) {
      const el = document.querySelector(r.sel)
      if (!el) {
        out[r.name] = { missing: true, min: r.min }
        continue
      }
      let fgEl = el
      let probe = null
      if (r.prop?.startsWith('var:')) {
        probe = document.createElement('span')
        probe.style.cssText = `color: var(${r.prop.slice(4)}); position: absolute;`
        el.append(probe)
        fgEl = probe
      }
      const bg = bgOf(fgEl) // a border paints over its own element's background (border-box)
      let fg = rgba(r.prop === 'border' ? getComputedStyle(el).borderTopColor : getComputedStyle(fgEl).color)
      fg = over([fg[0], fg[1], fg[2], fg[3] * opacity(fgEl)], bg)
      probe?.remove()
      const [a, b] = [lum(fg), lum(bg)].sort((p, q) => q - p)
      out[r.name] = { ratio: Math.round(((a + 0.05) / (b + 0.05)) * 100) / 100, fg: hex(fg), bg: hex(bg), min: r.min }
    }
    return out
  }, roles)
}

// Roles × themes; `!` marks a ratio under the role's target.
function table(report) {
  const themes = Object.keys(report)
  const roles = [...new Set(themes.flatMap((t) => Object.keys(report[t])))]
  const w = Math.max(...roles.map((r) => r.length)) + 2
  const cell = (v) => (v?.missing ? '-' : `${v.ratio.toFixed(2)}${v.ratio < v.min ? '!' : ''}`).padStart(8)
  const head = 'role'.padEnd(w) + 'target'.padStart(7) + themes.map((t) => t.slice(0, 8).padStart(9)).join('')
  const lines = roles.map((r) => r.padEnd(w) + String(themes.map((t) => report[t][r]).find(Boolean)?.min ?? '').padStart(7) + themes.map((t) => ' ' + cell(report[t][r])).join(''))
  return [`Contrast (WCAG ratio; ! = under target). Themes: ${themes.join(', ')}`, head, ...lines, ''].join('\n')
}
