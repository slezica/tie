// tie-dev glyphs: the terminal glyph sheet (dev/samples/glyphs.mjs) shot with the block font off
// (stock glyphs) and on, one image per group: stock left, block font right (TERMINALS.md "Block
// font", docs/HARNESS.md "Glyph sheet"). Fresh offscreen instance; settings from the options.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { ROOT, sleep, tie, rpc, connectPage, launch } from './lib.mjs'
import * as h from './helpers.mjs'
import { sheet } from './samples/glyphs.mjs'

const argv = process.argv.slice(2)
const die = (msg) => (console.error(`glyphs: ${msg}`), process.exit(1))
const OPTS = { '--out': 'out', '--font': 'fontFamily', '--size': 'fontSize', '--line-height': 'lineHeight', '--cell-width': 'cellWidth', '--group': 'group' }
const o = {}
for (let i = 0; i < argv.length; i += 2) {
  const k = OPTS[argv[i]]
  if (!k) die(`unknown option ${argv[i]} (${Object.keys(OPTS).join(', ')})`)
  if (argv[i + 1] === undefined) die(`${argv[i]} needs a value`)
  o[k] = argv[i + 1]
}
const { sections } = sheet()
if (o.group && !sections.some((s) => s.id === o.group)) die(`unknown group ${o.group}: ${sections.map((s) => s.id).join(', ')}`)
const settings = {}
if (o.fontFamily) settings.fontFamily = o.fontFamily
for (const k of ['fontSize', 'lineHeight', 'cellWidth']) if (o[k]) settings[k] = Number(o[k])
const outDir = resolve(o.out ?? join(ROOT, 'tmp/glyphs'))
mkdirSync(outDir, { recursive: true })

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
const fresh = await launch(`glyphs-${process.pid}`, { settings, runDir: join(ROOT, 'out/log/runs', `${stamp}-glyphs`) })
let browser
try {
  const conn = await connectPage(fresh.instance)
  browser = conn.browser
  const ctx = { page: conn.page, instance: fresh.instance, sleep, tie: (...a) => tie(fresh.instance, ...a) }
  await ctx.page.waitForSelector('.tab')
  await h.resizeWindow(ctx, 1600, 1300)
  const [boot] = (await h.list(ctx)).tiles.map((t) => t.id)
  const id = (await ctx.tie('add', 'terminal', '--cmd', `printf '\\033[?25l'; node ${join(ROOT, 'dev/samples/glyphs.mjs')}; exec sleep 100000`)).id
  await ctx.tie('close', '--tile', boot)
  await h.waitText(ctx, id, /G6 Braille/, 8000)
  const font = await h.waitFor(ctx, async () => ((await h.state(ctx)).blockFont.status === 'ready' ? (await h.state(ctx)).blockFont : null), 'block font ready')
  const shoot = async (s) => {
    const g = await h.termGeometry(ctx, id)
    const clip = { x: Math.floor(g.left), y: Math.floor(g.rows[s.row]), width: Math.ceil(Math.min(g.width, 84 * g.cellW)), height: Math.ceil(g.rows[s.row + s.rows] ?? g.rows[s.row] + s.rows * g.cellH) - Math.floor(g.rows[s.row]) }
    return (await ctx.page.screenshot({ clip, scale: 'device' })).toString('base64')
  }
  const shots = {}
  for (const on of [false, true]) {
    await rpc(fresh.instance, 'block-font', { on })
    await h.waitBlockFont(ctx, id, on)
    for (const s of sections) if (!o.group || o.group === s.id) (shots[s.id] ??= {})[on ? 'on' : 'off'] = await shoot(s)
  }
  for (const [gid, { off, on }] of Object.entries(shots)) {
    const png = await sideBySide(ctx.page, off, on)
    const file = join(outDir, `${gid}.png`)
    writeFileSync(file, Buffer.from(png, 'base64'))
    console.log(file)
  }
  console.log(`block font ${font.family}: ${font.glyphs} glyphs, ${font.bytes} bytes, ${font.ms} ms; cell ${JSON.stringify(font.cell)}`)
} catch (e) {
  console.error(e.stack || e.message)
  process.exitCode = 1
} finally {
  await browser?.close().catch(() => {})
  await fresh.stop()
}

// Two PNGs side by side with a label strip, composed in the page (no image library, no URL loads).
function sideBySide(page, a, b) {
  return page.evaluate(async ([a, b]) => {
    const load = (s) => createImageBitmap(new Blob([Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0))], { type: 'image/png' })) // no URL: the UI's CSP
    const [ia, ib] = await Promise.all([load(a), load(b)])
    const gap = 24
    const top = 40
    const c = document.createElement('canvas')
    c.width = ia.width + ib.width + gap
    c.height = Math.max(ia.height, ib.height) + top
    const x = c.getContext('2d')
    x.fillStyle = '#808080'
    x.fillRect(0, 0, c.width, c.height)
    x.drawImage(ia, 0, top)
    x.drawImage(ib, ia.width + gap, top)
    x.fillStyle = '#fff'
    x.font = '24px -apple-system, sans-serif'
    x.fillText('stock glyphs', 8, 28)
    x.fillText('block font', ia.width + gap + 8, 28)
    return c.toDataURL('image/png').split(',')[1]
  }, [a, b])
}
