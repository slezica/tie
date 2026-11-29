// Terminal block font (TERMINALS.md "Block font"): pixel scans of blocks, box lines, styles, shade tones; cell unchanged; self-check; configs, smoothing, DPR.
// Content written by `cat` through the pty, cursor-addressed; scanned from device-pixel screenshots.
// Each config: block font on (scans must pass) and off (cell size the same; the stock font's QR gaps
// prove the scan sees seams). Default config also with `-webkit-font-smoothing: antialiased` (R7).
// DPR 1: `terminal-glyphs-1x` (same checks, TIE_SCALE=1). Not a DPR change within one instance: a
// CDP device scale override doesn't reliably flip the `resolution` media query watchDpr listens to.
import { writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, rpc } from '../lib.mjs'
import { shadeTone } from '../tone.mjs'

// --- content (rows / cols 0-based) -------------------------------------------------------------
function qrMatrix(n = 25) {
  let seed = 7
  const r = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed / 0x7fffffff)
  const m = Array.from({ length: n }, () => Array.from({ length: n }, () => r() < 0.5))
  const finder = (oy, ox) => {
    for (let y = -1; y < 8; y++)
      for (let x = -1; x < 8; x++) {
        const yy = oy + y
        const xx = ox + x
        if (yy < 0 || xx < 0 || yy >= n || xx >= n) continue
        const d = Math.max(Math.abs(y - 3), Math.abs(x - 3))
        m[yy][xx] = d === 4 ? false : d !== 2
      }
  }
  finder(0, 0), finder(0, n - 7), finder(n - 7, 0)
  const N = n + 2
  return Array.from({ length: N }, (_, y) => Array.from({ length: N }, (_, x) => y >= 1 && x >= 1 && y <= n && x <= n && m[y - 1][x - 1]))
}
const E = '\x1b'
function layout() {
  const cells = { qr: [], field: [], halves: [] } // {row, col, top, bot}: expected lit halves
  const w = []
  const put = (row, col, s) => w.push(`${E}[${row + 1};${col + 1}H${s}`)
  const Q = qrMatrix()
  const HALF = { '00': ' ', '10': '▀', '01': '▄', '11': '█' }
  for (let y = 0; y < Q.length; y += 2) {
    let s = ''
    for (let x = 0; x < Q.length; x++) {
      const t = Q[y][x] ? 1 : 0
      const b = y + 1 < Q.length && Q[y + 1][x] ? 1 : 0
      s += HALF[`${t}${b}`]
      cells.qr.push({ row: 1 + y / 2, col: 1 + x, top: t, bot: b })
    }
    put(1 + y / 2, 1, s)
  }
  for (let r = 0; r < 4; r++) {
    put(1 + r, 32, '█'.repeat(16))
    for (let c = 0; c < 16; c++) cells.field.push({ row: 1 + r, col: 32 + c, top: 1, bot: 1 })
  }
  // Bands across row boundaries: ▄ ▀ ▄ ▀ (rows 6..9), the halves meeting at row boundaries and mid rows.
  for (let r = 0; r < 4; r++) {
    put(6 + r, 32, (r % 2 ? '▀' : '▄').repeat(16))
    for (let c = 0; c < 16; c++) cells.halves.push({ row: 6 + r, col: 32 + c, top: r % 2, bot: 1 - (r % 2) })
  }
  // Bleed probe: a █ run on row 12, rows 11 and 13 empty.
  put(12, 32, '█'.repeat(16))
  // Box tables, rows 16..20: light, heavy, double, rounded.
  const T = [
    ['┌──────┬──────┐', '│      │      │', '├──────┼──────┤', '│      │      │', '└──────┴──────┘'],
    ['┏━━━━━━┳━━━━━━┓', '┃      ┃      ┃', '┣━━━━━━╋━━━━━━┫', '┃      ┃      ┃', '┗━━━━━━┻━━━━━━┛'],
    ['╔══════╦══════╗', '║      ║      ║', '╠══════╬══════╣', '║      ║      ║', '╚══════╩══════╝'],
    ['╭──────┬──────╮', '│      │      │', '├──────┼──────┤', '│      │      │', '╰──────┴──────╯'],
  ]
  T.forEach((t, i) => t.forEach((s, r) => put(16 + r, 1 + i * 16, s)))
  // Styles, row 23: regular, bold, italic, bold italic runs of 8.
  put(23, 1, `████████ ${E}[1m████████${E}[0m ${E}[3m████████${E}[0m ${E}[1;3m████████${E}[0m`)
  // Shades (core/shadefont.ts): 12 × 4 fields of ░ ▒ ▓ (cols 50..61, rows 1, 6, 11), ▒ with every
  // cell its own span and background (cols 64..75, rows 1..4: colours alternate by one level), and
  // █▓▒░ runs of 4 on row 23 (cols 40..55: same height as █).
  const shades = []
  ;['░', '▒', '▓'].forEach((ch, i) => {
    for (let r = 0; r < 4; r++) put(1 + 5 * i + r, 50, ch.repeat(12))
    shades.push({ ch, tone: [0.25, 0.5, 0.75][i], row: 1 + 5 * i, col: 50, w: 12, h: 4 })
  })
  const cellSpan = Array.from({ length: 12 }, (_, i) => `${E}[38;2;230;230;${230 + (i % 2)};48;2;30;30;${40 + (i % 2)}m▒`).join('') + `${E}[0m`
  for (let r = 0; r < 4; r++) put(1 + r, 64, cellSpan)
  shades.push({ ch: '▒ cells', tone: 0.5, row: 1, col: 64, w: 12, h: 4, fg: [230, 230, 230], bg: [30, 30, 40] })
  put(23, 40, '████▓▓▓▓▒▒▒▒░░░░')
  put(25, 1, 'glyphs ready')
  return { cells, shades, text: `${E}[?25l${E}[2J${w.join('')}` }
}
const L = layout()
const BOX = { light: 1, heavy: 17, double: 33, rounded: 49 } // first col of each table (row 16)

// --- scans ---------------------------------------------------------------------------------------
const lum = (p) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]
const dev = (p, q) => Math.max(...[0, 1, 2].map((i) => Math.abs(p[i] - q[i])))

// Every device pixel of the cells vs its expected colour, except within 2 device px of an edge
// between differing halves (true edges antialias). Seams between equal halves are not excused.
function scanHalves(s, cells, amb = 2) {
  const map = new Map(cells.map((c) => [`${c.row},${c.col}`, c]))
  const rowOf = (y) => s.rowsY.findIndex((t, r) => y >= t && y < s.rowsY[r + 1])
  const exp = (x, y) => {
    const col = Math.floor((x - s.x(0)) / (s.x(1) - s.x(0)))
    const row = rowOf(y)
    const c = map.get(`${row},${col}`)
    if (!c) return null
    return y >= (s.rowsY[row] + s.rowsY[row + 1]) / 2 ? c.bot : c.top
  }
  let max = 0
  let over = 0
  let worst = null
  for (const c of cells) {
    for (let py = Math.floor(s.y(c.row)); py < Math.ceil(s.y(c.row + 1)); py++)
      for (let px = Math.floor(s.x(c.col)); px < Math.ceil(s.x(c.col + 1)); px++) {
        const cx = px + 0.5
        const cy = py + 0.5
        if (cx < s.x(c.col) || cx >= s.x(c.col + 1) || cy < s.y(c.row) || cy >= s.y(c.row + 1)) continue
        const v = exp(cx, cy)
        let near = false
        for (const dx of [-amb, 0, amb]) for (const dy of [-amb, 0, amb]) if (exp(cx + dx, cy + dy) !== v) near = true
        if (near) continue
        const d = dev(s.img.at(px, py), v ? s.fg : s.bg)
        if (d > 16) over++
        if (d > max) (max = d), (worst = `${px},${py} cell ${c.row},${c.col}`)
      }
  }
  return { max, over, worst }
}
const cov = (s, x, y) => (lum(s.img.at(x, y)) - lum(s.bg)) / (lum(s.fg) - lum(s.bg))

// Coverage profile along a line: 'h': per device x, coverage summed over the row's height; 'v': per
// device y, summed over the cell's width. From the middle of the first cell to the middle of the last.
function lineProfile(s, dir, row, col, len) {
  const prof = []
  if (dir === 'h') {
    for (let x = Math.ceil((s.x(col) + s.x(col + 1)) / 2); x <= Math.floor((s.x(col + len - 1) + s.x(col + len)) / 2); x++) {
      let sum = 0
      for (let y = Math.ceil(s.y(row)); y < Math.floor(s.y(row + 1)); y++) sum += Math.max(0, cov(s, x, y))
      prof.push(sum)
    }
  } else {
    for (let y = Math.ceil((s.y(row) + s.y(row + 1)) / 2); y <= Math.floor((s.y(row + len - 1) + s.y(row + len)) / 2); y++) {
      let sum = 0
      for (let x = Math.ceil(s.x(col)); x < Math.floor(s.x(col + 1)); x++) sum += Math.max(0, cov(s, x, y))
      prof.push(sum)
    }
  }
  const med = [...prof].sort((a, b) => a - b)[prof.length >> 1]
  return { min: +Math.min(...prof).toFixed(2), median: +med.toFixed(2) }
}

// Ink of a run of cells (summed coverage, with 2 device px around).
function runInk(s, row, col, n) {
  let sum = 0
  for (let x = Math.floor(s.x(col)) - 2; x < Math.ceil(s.x(col + n)) + 2; x++) for (let y = Math.ceil(s.y(row)); y < Math.floor(s.y(row + 1)); y++) sum += Math.max(0, cov(s, x, y))
  return sum
}

// Max coverage in the first / last `n` device rows of a row, over the columns of a run.
function edgeRows(s, row, col, len, fromBottom, n = 3) {
  let m = 0
  for (let j = 0; j < n; j++) {
    const y = fromBottom ? Math.floor(s.y(row + 1)) - 1 - j : Math.ceil(s.y(row)) + j
    for (let x = Math.ceil(s.x(col)); x < Math.floor(s.x(col + len)); x++) m = Math.max(m, cov(s, x, y))
  }
  return +m.toFixed(3)
}

// ▀ cell: the device y where coverage at the cell's centre column drops below 50%, vs the row's middle.
function halfEdge(s, row, col) {
  const x = Math.round((s.x(col) + s.x(col + 1)) / 2)
  for (let y = Math.ceil(s.y(row)); y < Math.floor(s.y(row + 1)); y++) if (cov(s, x, y) < 0.5) return +(y - (s.y(row) + s.y(row + 1)) / 2).toFixed(2)
  return null
}

// --- run -----------------------------------------------------------------------------------------
export const CONFIGS = [
  { name: 'default', settings: {} },
  { name: 'menlo-16-1.3-cw110', settings: { fontFamily: 'Menlo', fontSize: 16, lineHeight: 1.3, cellWidth: 110 } },
  { name: 'antialiased', settings: { fontFamily: '', fontSize: 12, lineHeight: 1.15, cellWidth: 100 }, smoothing: 'antialiased' },
]
export default (ctx, h) => glyphChecks(ctx, h, CONFIGS)

export async function glyphChecks(ctx, h, configs) {
  const dir = join(ROOT, 'tmp', `${ctx.instance}-glyphs`)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'screen.txt')
  writeFileSync(file, L.text)
  try {
    const [boot] = (await h.list(ctx)).tiles.map((t) => t.id)
    let prev = boot
    const results = {}
    const dpr = await ctx.page.evaluate(() => devicePixelRatio)
    for (const cfg of configs) {
      if (Object.keys(cfg.settings).length) await h.setSettings(ctx, cfg.settings)
      // The block font for these settings (and DPR): generated, loaded, self-checked.
      const font = await h.waitFor(ctx, async () => {
        const b = (await h.state(ctx)).blockFont
        return b.status === 'ready' && b.cell?.dpr === dpr && b.cell.fontSize === (cfg.settings.fontSize ?? 12) && b
      }, `${cfg.name}: block font ready`)
      h.assert(font.error === null && font.glyphs === 518, `${cfg.name}: block font has every glyph (${font.glyphs})`)
      h.assert(font.shades === 'ready' && font.shadeError === null, `${cfg.name}: shade face passed its canvas check (${font.shadeError}, ${JSON.stringify(font.shadeCheck)})`)
      // A fresh terminal per config (a refit would scroll cursor-addressed content).
      const id = (await ctx.tie('add', 'terminal', '--cmd', `cat ${file}; exec sleep 100000`)).id
      await ctx.tie('close', '--tile', prev)
      prev = id
      await h.waitText(ctx, id, /glyphs ready/)
      if (cfg.smoothing) await ctx.page.evaluate(([id, v]) => (document.querySelector(`.tile[data-id="${id}"] .xterm`).style.webkitFontSmoothing = v), [id, cfg.smoothing])
      await h.waitBlockFont(ctx, id, true)
      // Rows styled as xterm 6.1 does (`overflow-y: visible`, ENGINE.md): Tie's own row clip must hold.
      // Mutation: GLYPHS_MUTATE_CLIP=1 overrides that clip → the QR and bleed checks go red.
      await ctx.page.evaluate(([id, mutate]) => {
        for (const row of document.querySelectorAll(`.tile[data-id="${id}"] .xterm-rows > div`)) (row.style.overflowX = 'clip'), (row.style.overflowY = 'visible')
        if (mutate) document.head.insertAdjacentHTML('beforeend', '<style>.tile .xterm .xterm-rows > div { overflow: visible !important }</style>')
      }, [id, process.env.GLYPHS_MUTATE_CLIP === '1'])
      const faces = await ctx.page.evaluate((fam) => [...document.fonts].filter((f) => /^TieBlocks/.test(f.family)).map((f) => [f.family, f.status, f.unicodeRange]), font.family)
      h.assert(faces.length === 2 && faces.every((f) => f[0] === font.family && f[1] === 'loaded') && faces.filter((f) => f[2] === 'U+2591-2593').length === 1, `${cfg.name}: block face + shade face, one family, loaded (old ones deleted): ${JSON.stringify(faces)}`)
      const sentinel = await ctx.page.evaluate((id) => {
        const row = document.querySelector(`.tile[data-id="${id}"] .xterm-rows > div`)
        const w = (t) => {
          const sp = document.createElement('span')
          sp.style.letterSpacing = '0'
          sp.textContent = t.repeat(4)
          row.appendChild(sp)
          const r = sp.getBoundingClientRect().width / 4
          sp.remove()
          return r
        }
        return w('\u{10FFFD}') / w('W')
      }, id)
      h.assert(Math.abs(sentinel - 3) < 0.01, `${cfg.name}: sentinel is 3 W in the terminal stack (${sentinel})`)

      const shoot = async (label) => {
        const g = await h.termGeometry(ctx, id)
        const k = g.dpr
        h.assert(g.cols >= 78, `${cfg.name}: terminal holds the screen (${g.cols} cols)`)
        const clip = { x: Math.floor(g.left), y: Math.floor(g.rows[0]), width: Math.ceil(78 * g.cellW) + 2, height: Math.ceil(g.rows[26] - g.rows[0]) + 2 }
        const buf = await ctx.page.screenshot({ clip, scale: 'device' })
        const img = h.pixels(buf)
        const sx = k
        h.assert(Math.abs(img.w - clip.width * k) <= 1, `${cfg.name} ${label}: screenshot at ${k}x (${img.w} px for ${clip.width} CSS px)`)
        return { g, img, fg: g.fg, bg: g.bg, rowsY: g.rows.map((y) => (y - clip.y) * sx), x: (c) => (g.left + c * g.cellW - clip.x) * sx, y: (r) => (g.rows[r] - clip.y) * sx, k }
      }
      const on = await shoot('on')
      await ctx.shot(`${cfg.name}-on`)
      await rpc(ctx.instance, 'block-font', { on: false })
      await h.waitBlockFont(ctx, id, false)
      const off = await shoot('off')
      await ctx.shot(`${cfg.name}-off`)
      await rpc(ctx.instance, 'block-font', { on: true })
      await h.waitBlockFont(ctx, id, true)

      const r = (results[cfg.name] = { cell: [on.g.cellW, on.g.cellH], font: font.cell })
      // Cell size and row positions unchanged by the block font (A1).
      h.assert(on.g.cellW === off.g.cellW && on.g.cellH === off.g.cellH && on.g.rows.every((y, i) => y === off.g.rows[i]), `${cfg.name}: cell unchanged (${on.g.cellW} × ${on.g.cellH} vs ${off.g.cellW} × ${off.g.cellH})`)
      h.assert(Math.abs(font.cell.cellW - on.g.cellW) < 0.01 && Math.abs(font.cell.cellH - on.g.cellH) < 0.05, `${cfg.name}: font made for this cell (${font.cell.cellW} × ${font.cell.cellH})`)
      // No seams: solid field, QR, bands across row boundaries.
      for (const set of ['field', 'qr', 'halves']) {
        const sc = (r[set] = scanHalves(on, L.cells[set]))
        h.assert(sc.over === 0, `${cfg.name}: ${set} solid, no seams (max deviation ${sc.max} at ${sc.worst})`)
      }
      if (cfg.name === 'default') {
        r.offQr = scanHalves(off, L.cells.qr)
        h.assert(r.offQr.over > 0, `${cfg.name}: stock font shows the QR gaps the scan looks for (max ${r.offQr.max})`)
      }
      // R8: the ▀ edge within 1 device px of the row's middle (rows 7 and 9: ▀ runs).
      r.halfEdge = [halfEdge(on, 7, 36), halfEdge(on, 9, 40)]
      h.assert(r.halfEdge.every((e) => e !== null && Math.abs(e) <= 1), `${cfg.name}: ▀ edge at the row's middle ±1 device px (${r.halfEdge})`)
      // R1: overdraw clipped by the rows: nothing in the empty rows around the █ run.
      r.bleed = [edgeRows(on, 11, 32, 16, true), edgeRows(on, 13, 32, 16, false)]
      h.assert(r.bleed.every((b) => b < 0.1), `${cfg.name}: no bleed into the empty rows around a block run (${r.bleed})`)
      // Box lines continuous (light, heavy, double, rounded corners included). A corner carries one
      // line of a double pair, an arc a part of the line: half the median there, never a gap. Double
      // tees and crosses cut the inner lines by design: outer lines only.
      r.lines = {}
      for (const [t, c0] of Object.entries(BOX)) {
        const runs = [['top', lineProfile(on, 'h', 16, c0, 15)], ['left', lineProfile(on, 'v', 16, c0, 5)]]
        if (t !== 'double') runs.push(['middle', lineProfile(on, 'h', 18, c0, 15)], ['centre', lineProfile(on, 'v', 16, c0 + 7, 5)])
        for (const [label, p] of runs) {
          r.lines[`${t} ${label}`] = p
          const floor = (t === 'rounded' || t === 'double') && (label === 'top' || label === 'left') ? 0.4 : 0.8
          h.assert(p.median > 0.5 && p.min >= floor * p.median, `${cfg.name}: ${t} table ${label} line continuous (min ${p.min}, median ${p.median})`)
        }
      }
      // Bold / italic blocks: same ink as regular (one face for every weight and slope: no synthesis).
      const ink = [1, 10, 19, 28].map((c) => runInk(on, 23, c, 8))
      r.ink = ink.map((v) => +(v / ink[0]).toFixed(3))
      h.assert(r.ink.every((v) => Math.abs(v - 1) < 0.02), `${cfg.name}: regular / bold / italic / bold italic blocks same ink (${r.ink})`)
      // Shades: flat tones at 25 / 50 / 75 % of the fg-bg distance, no seams or row gaps (4 px box
      // evenness, raw lines), filling the cell like █ (tone.mjs). Stock glyphs fail these (default config).
      r.shades = {}
      const toneOf = (s, f) => shadeTone(s.img, s.x, s.y, f, f.fg ?? s.fg, f.bg ?? s.bg)
      for (const f of L.shades) {
        const t = (r.shades[f.ch] = toneOf(on, f))
        h.assert(Math.abs(t.tone - f.tone) <= 0.03, `${cfg.name}: ${f.ch} tone ${t.tone} (want ${f.tone})`)
        h.assert(t.rowSm <= 0.02 && t.colSm <= 0.02 && t.rowLine <= 0.04 && t.colLine <= 0.04, `${cfg.name}: ${f.ch} even, no seams or row gaps (${JSON.stringify(t)})`)
        h.assert(t.ext.slice(0, 2).every((e) => Math.abs(e - 1) <= 0.05) && t.ext.slice(2).every((e) => e >= 0.8 && e <= 1.1), `${cfg.name}: ${f.ch} fills the cell to the field's edges (${t.ext})`)
      }
      if (cfg.name === 'default') {
        r.offShades = Object.fromEntries(L.shades.map((f) => [f.ch, toneOf(off, f)]))
        h.assert(L.shades.every((f) => { const t = r.offShades[f.ch]; return Math.abs(t.tone - f.tone) > 0.03 || t.rowSm > 0.02 }), `${cfg.name}: stock shades fail the tone / evenness checks (they see what they look for): ${JSON.stringify(r.offShades)}`)
      }
      // Same height as █: in each run of 4 on row 23 (cols 40..55), the cell's top and bottom device
      // rows carry the run's tone (middle row) — no gap at the row's edges.
      r.heights = [40, 44, 48, 52].map((c) => {
        const at = (y) => { let sum = 0; let n = 0; for (let x = Math.ceil(on.x(c + 1)); x < Math.floor(on.x(c + 3)); x++) (sum += cov(on, x, y)), n++; return sum / n }
        const top = Math.ceil(on.y(23))
        const bot = Math.floor(on.y(24)) - 1
        const mid = at(Math.round((top + bot) / 2))
        return [+(at(top) / mid).toFixed(3), +(at(bot) / mid).toFixed(3)]
      })
      h.assert(r.heights.flat().every((v) => Math.abs(v - 1) <= 0.05), `${cfg.name}: █▓▒░ same height (top / bottom device row vs middle: ${JSON.stringify(r.heights)})`)
    }
    // Every generation passed its self-check: no failure line (`font`, always on).
    const failed = (await ctx.appLog()).split('\n').filter((l) => l.includes('[font]'))
    h.assert(!failed.length, `no block font failure logged: ${failed.join(' | ')}`)
    return results
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
