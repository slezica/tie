// tie-dev glyphs: the terminal glyph sheet (dev/samples/glyphs.mjs) shot with the block font off
// (stock glyphs) and on, one image per group: stock left, block font right (TERMINALS.md "Block
// font", docs/HARNESS.md "Glyph sheet"). Fresh offscreen instance; settings from the options.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { ROOT, sleep, tie, rpc, connectPage, launch } from './lib.mjs'
import * as h from './helpers.mjs'
import { sheet, shades } from './samples/glyphs.mjs'
import { shadeTone } from './tone.mjs'

const argv = process.argv.slice(2)
const die = (msg) => (console.error(`glyphs: ${msg}`), process.exit(1))
const OPTS = { '--out': 'out', '--font': 'fontFamily', '--size': 'fontSize', '--line-height': 'lineHeight', '--cell-width': 'cellWidth', '--group': 'group' }
const o = {}
let png = false
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--png') { png = true; continue } // prettier-ignore
  const k = OPTS[argv[i]]
  if (!k) die(`unknown option ${argv[i]} (--png, ${Object.keys(OPTS).join(', ')})`)
  if (argv[i + 1] === undefined) die(`${argv[i]} needs a value`)
  o[k] = argv[++i]
}
const { text, sections } = sheet()
if (o.group && !sections.some((s) => s.id === o.group)) die(`unknown group ${o.group}: ${sections.map((s) => s.id).join(', ')}`)
if (!png) {
  // Default: print the sheet (all groups, or one) in this terminal: the glyphs as the terminal draws them.
  const extra = Object.keys(o).filter((k) => k !== 'group')
  if (extra.length) die(`${Object.entries(OPTS).filter(([, v]) => extra.includes(v)).map(([f]) => f).join(', ')}: only with --png`)
  const rows = text.split('\r\n')
  const s = sections.find((x) => x.id === o.group)
  process.stdout.write((s ? rows.slice(s.row, s.row + s.rows) : rows).join('\n') + '\n')
  process.exit(0)
}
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
  // One terminal per group (the sheet may not fit the window at large sizes): rows 0 .. its rows.
  let prev = boot
  const shots = {}
  const tones = {} // shades: tone report per side (tone.mjs)
  const zooms = {}
  for (const s of sections) {
    if (o.group && o.group !== s.id) continue
    const id = (await ctx.tie('add', 'terminal', '--cmd', `printf '\\033[?25l'; node ${join(ROOT, 'dev/samples/glyphs.mjs')} ${s.id}; exec sleep 100000`)).id
    await ctx.tie('close', '--tile', prev)
    prev = id
    await h.waitText(ctx, id, new RegExp(s.title.split(' ')[0]), 8000)
    for (const on of [false, true]) {
      await rpc(fresh.instance, 'block-font', { on })
      await h.waitBlockFont(ctx, id, on)
      const g = await h.termGeometry(ctx, id)
      const clip = { x: Math.floor(g.left), y: Math.floor(g.rows[0]), width: Math.ceil(Math.min(g.width, 84 * g.cellW)), height: Math.ceil(g.rows[s.rows]) - Math.floor(g.rows[0]) }
      const buf = await ctx.page.screenshot({ clip, scale: 'device' })
      ;(shots[s.id] ??= {})[on ? 'on' : 'off'] = buf.toString('base64')
      if (s.id === 'shades') {
        const img = h.pixels(buf)
        const x = (c) => (g.left + c * g.cellW - clip.x) * g.dpr
        const y = (r) => (g.rows[r] - clip.y) * g.dpr
        tones[on ? 'block font' : 'stock'] = shades().fields.map((f) => ({ label: f.cells ? `${f.ch} cells` : f.ch, ...shadeTone(img, x, y, { ...f, row: f.row + 1 }, f.fg ?? g.fg, f.bg ?? g.bg) }))
        // ×4 nearest crops: the ░|▒|▓ field joins, the █▓▒░ bar, the per-cell field.
        const r = (c0, r0, c1, r1) => ({ x: Math.round(x(c0)), y: Math.round(y(r0)), w: Math.round(x(c1) - x(c0)), h: Math.round(y(r1) - y(r0)) })
        zooms[on ? 'on' : 'off'] = await zoom(ctx.page, buf.toString('base64'), [r(10, 1, 36, 3), r(0, 8, 30, 10), r(60, 1, 78, 3)], 4)
      }
    }
  }
  const font = (await h.state(ctx)).blockFont
  for (const [gid, { off, on }] of Object.entries(shots)) {
    const png = await sideBySide(ctx.page, off, on)
    const file = join(outDir, `${gid}.png`)
    writeFileSync(file, Buffer.from(png, 'base64'))
    console.log(file)
  }
  if (zooms.on) {
    const file = join(outDir, 'shades-zoom.png')
    writeFileSync(file, Buffer.from(await sideBySide(ctx.page, zooms.off, zooms.on), 'base64'))
    console.log(file)
  }
  for (const [side, rows] of Object.entries(tones)) {
    console.log(`shades, ${side}: tone (░ .25, ▒ .5, ▓ .75), rowSm / colSm (evenness, 4 px box), rowLine / colLine, ext (top bottom left right)`)
    for (const t of rows) console.log(`  ${t.label.padEnd(8)} tone ${t.tone.toFixed(3)}  sm ${t.rowSm.toFixed(3)} / ${t.colSm.toFixed(3)}  line ${t.rowLine.toFixed(3)} / ${t.colLine.toFixed(3)}  ext ${t.ext.join(' ')}`)
  }
  console.log(`block font ${font.family}: ${font.glyphs} glyphs, ${font.bytes} bytes, ${font.ms} ms; cell ${JSON.stringify(font.cell)}`)
} catch (e) {
  console.error(e.stack || e.message)
  process.exitCode = 1
} finally {
  await browser?.close().catch(() => {})
  await fresh.stop()
}

// Rectangles of a PNG stacked, scaled ×k without smoothing (pixel structure visible).
function zoom(page, png, rects, k) {
  return page.evaluate(async ([png, rects, k]) => {
    const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (ch) => ch.charCodeAt(0))], { type: 'image/png' }))
    const c = document.createElement('canvas')
    c.width = Math.max(...rects.map((r) => r.w)) * k
    c.height = rects.reduce((s, r) => s + r.h * k + 8, -8)
    const x = c.getContext('2d')
    x.imageSmoothingEnabled = false
    x.fillStyle = '#7a2a52' // not a grey: 50 % shades are grey
    x.fillRect(0, 0, c.width, c.height)
    let y = 0
    for (const r of rects) (x.drawImage(bmp, r.x, r.y, r.w, r.h, 0, y, r.w * k, r.h * k), (y += r.h * k + 8))
    return c.toDataURL('image/png').split(',')[1]
  }, [png, rects, k])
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
    x.fillStyle = '#7a2a52' // not a grey: 50 % shades are grey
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
