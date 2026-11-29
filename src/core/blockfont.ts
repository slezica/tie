// Generated terminal block font: glyph geometry per code point from the terminal's cell metrics
// (TERMINALS.md "Block font", record journal/2026-10-24-terminal-block-glyphs.md "Sizing maths").
// The DOM renderer draws block, box, powerline, legacy-computing and Braille characters with font
// glyphs that rarely fill the cell (QR codes, tables with gaps); this font's glyphs are shaped to
// the cell, first in the terminal stack with a unicode-range. Pure: no DOM.
//
// Glyph space: font units (em 2048), y up, baseline 0. Cell top `b·u`, bottom `(b − H)·u`, left 0,
// right `W·u`. Cell boundaries overdraw (top / bottom 2 device px, right 1, left 0: X1, X2 in the
// record); interior y edges snap to the device grid (the baseline is painted on it); x edges don't.
import { writeFont, type Contour, type FontGlyph, type Pt } from './sfnt'
import { arc, band, clipHalf, clipRect, clockwise, round, splice, unionRects, type Rect } from './outline'

export const UPM = 2048
export const SENTINEL = 0x10fffd // self-check glyph: advance 3 × W (renderer/blockfont.ts)

export interface Cell {
  fontSize: number // CSS px
  dpr: number
  cellW: number // CSS px (xterm's device cell / dpr)
  cellH: number
  baseline: number // CSS px from the row top (DOM probe)
  advance: number // CSS px: the primary font's `W` (block cells merge into spans like text)
}

export type Group = 'blocks' | 'shades' | 'box' | 'powerline' | 'legacy' | 'braille'
export const GROUPS: Group[] = ['blocks', 'shades', 'box', 'powerline', 'legacy', 'braille']

export interface Glyph {
  cp: number
  contours: Contour[]
  adv?: number // font units; default: the cell advance
}

// Overdraw on cell boundaries, device px.
export const OVER = { top: 2, bottom: 2, right: 1, left: 0 }

// Cell geometry in font units with the snapping rules.
export function geometry(c: Cell) {
  const u = UPM / c.fontSize
  const d = u / c.dpr
  const W = c.cellW * u
  const H = c.cellH * u
  const top = c.baseline * u
  const bot = top - H
  const snap = (y: number) => Math.round(y / d) * d
  // Fractions of the cell (x right, y down from the top) → font units; 0 / 1 get the overdraw.
  const X = (f: number) => (f <= 0 ? -OVER.left * d : f >= 1 ? W + OVER.right * d : f * W)
  const Y = (f: number) => (f <= 0 ? top + OVER.top * d : f >= 1 ? bot - OVER.bottom * d : snap(top - f * H))
  const light = Math.max(1, Math.round((c.fontSize * c.dpr) / 13)) // device px
  return { u, d, W, H, top, bot, snap, X, Y, light, adv: Math.round(c.advance * u) }
}
type Geo = ReturnType<typeof geometry>

// Rectangle from cell fractions (x0, y0) top-left to (x1, y1) bottom-right.
const R = (g: Geo, x0: number, y0: number, x1: number, y1: number): Rect => [g.X(x0), g.Y(y1), g.X(x1), g.Y(y0)]
const rects = (rs: Rect[]): Contour[] => unionRects(rs.map((r) => r.map(Math.round) as Rect))

// --- G1 blocks U+2580–259F (shades: G2) -------------------------------------------------------
function blocks(g: Geo, add: (cp: number, c: Contour[]) => void) {
  const fr = (cp: number, ...rs: [number, number, number, number][]) => add(cp, rects(rs.map((r) => R(g, ...r))))
  fr(0x2580, [0, 0, 1, 0.5])
  for (let i = 1; i <= 8; i++) fr(0x2580 + i, [0, 1 - i / 8, 1, 1]) // ▁..█ lower i/8
  for (let i = 7; i >= 1; i--) fr(0x2589 + (7 - i), [0, 0, i / 8, 1]) // ▉..▏ left i/8
  fr(0x2590, [0.5, 0, 1, 1])
  fr(0x2594, [0, 0, 1, 1 / 8])
  fr(0x2595, [7 / 8, 0, 1, 1])
  const Q: Record<string, [number, number, number, number]> = { a: [0, 0, 0.5, 0.5], b: [0.5, 0, 1, 0.5], c: [0, 0.5, 0.5, 1], d: [0.5, 0.5, 1, 1] }
  const quads: Record<number, string> = { 0x2596: 'c', 0x2597: 'd', 0x2598: 'a', 0x2599: 'acd', 0x259a: 'ad', 0x259b: 'abc', 0x259c: 'abd', 0x259d: 'b', 0x259e: 'bc', 0x259f: 'bcd' }
  for (const [cp, k] of Object.entries(quads)) fr(+cp, ...[...k].map((q) => Q[q]))
}

// --- G2 shades U+2591–2593 ---------------------------------------------------------------------
// No alpha in a font: horizontal stripes, one device row each, counted from the cell's top device
// row (j = 0): ░ j % 4 = 1, ▒ j odd, ▓ all but j % 4 = 0. Crisp vertically (device grid) and
// x-continuous, so runs have no seams; a row of the cell's top stays unlit, so CoreText's upward
// smoothing swell (~0.45 device px) never crosses the row clip (that left dark lines between rows).
// With smoothing on, densities read ~37 / 72 / 86 % (stock fonts' dither: ~40 / 74 / 82 %).
function shades(g: Geo, add: (cp: number, c: Contour[]) => void) {
  const top = Math.round(g.top / g.d) // device rows above the baseline (the cell's top edge)
  const bot = Math.round(g.bot / g.d)
  const pat: Record<number, (j: number) => boolean> = { 0x2591: (j) => j % 4 === 1, 0x2592: (j) => j % 2 === 1, 0x2593: (j) => j % 4 !== 0 }
  for (const [cp, on] of Object.entries(pat)) {
    const rs: Rect[] = []
    for (let j = 0; j < top - bot; j++) if (on(j)) rs.push([g.X(0), (top - j - 1) * g.d, g.X(1), (top - j) * g.d])
    add(+cp, rects(rs))
  }
}

// --- G3 box drawing U+2500–257F ----------------------------------------------------------------
// Arms [up, right, down, left]: 0 none, 1 light, 2 heavy, 3 double. Horizontal lines on the device
// grid at mid row; vertical lines centred at W/2 (x follows the glyph origin).
const ARMS: Record<number, string> = {
  0x2500: '0101', 0x2501: '0202', 0x2502: '1010', 0x2503: '2020',
  0x250c: '0110', 0x250d: '0210', 0x250e: '0120', 0x250f: '0220', 0x2510: '0011', 0x2511: '0012', 0x2512: '0021', 0x2513: '0022',
  0x2514: '1100', 0x2515: '1200', 0x2516: '2100', 0x2517: '2200', 0x2518: '1001', 0x2519: '1002', 0x251a: '2001', 0x251b: '2002',
  0x251c: '1110', 0x251d: '1210', 0x251e: '2110', 0x251f: '1120', 0x2520: '2120', 0x2521: '2210', 0x2522: '1220', 0x2523: '2220',
  0x2524: '1011', 0x2525: '1012', 0x2526: '2011', 0x2527: '1021', 0x2528: '2021', 0x2529: '2012', 0x252a: '1022', 0x252b: '2022',
  0x252c: '0111', 0x252d: '0112', 0x252e: '0211', 0x252f: '0212', 0x2530: '0121', 0x2531: '0122', 0x2532: '0221', 0x2533: '0222',
  0x2534: '1101', 0x2535: '1102', 0x2536: '1201', 0x2537: '1202', 0x2538: '2101', 0x2539: '2102', 0x253a: '2201', 0x253b: '2202',
  0x253c: '1111', 0x253d: '1112', 0x253e: '1211', 0x253f: '1212', 0x2540: '2111', 0x2541: '1121', 0x2542: '2121', 0x2543: '2112',
  0x2544: '2211', 0x2545: '1122', 0x2546: '1221', 0x2547: '2212', 0x2548: '1222', 0x2549: '2122', 0x254a: '2221', 0x254b: '2222',
  0x2550: '0303', 0x2551: '3030', 0x2552: '0310', 0x2553: '0130', 0x2554: '0330', 0x2555: '0013', 0x2556: '0031', 0x2557: '0033',
  0x2558: '1300', 0x2559: '3100', 0x255a: '3300', 0x255b: '1003', 0x255c: '3001', 0x255d: '3003', 0x255e: '1310', 0x255f: '3130',
  0x2560: '3330', 0x2561: '1013', 0x2562: '3031', 0x2563: '3033', 0x2564: '0313', 0x2565: '0131', 0x2566: '0333', 0x2567: '1303',
  0x2568: '3101', 0x2569: '3303', 0x256a: '1313', 0x256b: '3131', 0x256c: '3333',
  0x2574: '0001', 0x2575: '1000', 0x2576: '0100', 0x2577: '0010', 0x2578: '0002', 0x2579: '2000', 0x257a: '0200', 0x257b: '0020',
  0x257c: '0201', 0x257d: '1020', 0x257e: '0102', 0x257f: '2010',
}
// Dashed lines: [weight, count, vertical].
const DASHES: Record<number, [number, number, boolean]> = {
  0x2504: [1, 3, false], 0x2505: [2, 3, false], 0x2506: [1, 3, true], 0x2507: [2, 3, true],
  0x2508: [1, 4, false], 0x2509: [2, 4, false], 0x250a: [1, 4, true], 0x250b: [2, 4, true],
  0x254c: [1, 2, false], 0x254d: [2, 2, false], 0x254e: [1, 2, true], 0x254f: [2, 2, true],
}

type Span = [number, number] // lo, hi (font units)

// Line positions shared by every box glyph (so lines join across glyphs).
export function lines(g: Geo) {
  const t1 = g.light
  const cy = g.snap(g.top - g.H / 2) // mid row, on the device grid
  const cx = g.W / 2
  // Horizontal line of t device px: on the device grid around cy.
  const hy = (t: number): Span => {
    const lo = cy - Math.round(t / 2) * g.d
    return [lo, lo + t * g.d]
  }
  const vx = (t: number): Span => [cx - (t * g.d) / 2, cx + (t * g.d) / 2]
  // Double lines: two light lines with a gap of 2 light (device px).
  const total = 4 * t1
  const dLo = cy - Math.floor(total / 2) * g.d
  const dbl = { L: [dLo, dLo + t1 * g.d] as Span, U: [dLo + 3 * t1 * g.d, dLo + total * g.d] as Span }
  const dx0 = cx - (total * g.d) / 2
  const dblx = { Lx: [dx0, dx0 + t1 * g.d] as Span, Rx: [dx0 + 3 * t1 * g.d, dx0 + total * g.d] as Span }
  return { t1, cy, cx, hy, vx, dbl, dblx, T: [0, t1, 2 * t1] }
}

function box(g: Geo, arms: number[]): Rect[] {
  const L = lines(g)
  const [up, rt, dn, lf] = arms
  if (arms.includes(3)) return doubleBox(g, arms)
  const hT = Math.max(L.T[lf], L.T[rt]) // device px at the centre
  const vT = Math.max(L.T[up], L.T[dn])
  const vHalf = (vT * g.d) / 2
  const out: Rect[] = []
  const [hLo, hHi] = hT ? L.hy(hT) : [0, 0]
  if (lf) {
    const [y0, y1] = L.hy(L.T[lf])
    out.push([g.X(0), y0, L.cx + vHalf, y1])
  }
  if (rt) {
    const [y0, y1] = L.hy(L.T[rt])
    out.push([L.cx - vHalf, y0, g.X(1), y1])
  }
  if (up) {
    const [x0, x1] = L.vx(L.T[up])
    out.push([x0, hT ? hLo : L.cy - (L.T[up] * g.d) / 2, x1, g.Y(0)])
  }
  if (dn) {
    const [x0, x1] = L.vx(L.T[dn])
    out.push([x0, g.Y(1), x1, hT ? hHi : L.cy + (L.T[dn] * g.d) / 2])
  }
  return out
}

// Glyphs with double lines (singles in them are light). Each line runs from its arm's cell edge to
// a stop at the lines across it:
// - A double line is cut by the arm on its side (U by up, L by down, Lx by left, Rx by right): it
//   stops at the far edge of the nearest crossing line. Uncut: through when the opposite arm
//   exists, else on to the far edge of the farthest crossing line (outer corner).
// - A single line runs through when its opposite arm exists; stops at the nearest crossing line
//   when the crossing lines go on past it (a tee onto a double); else on to the farthest (corner).
function doubleBox(g: Geo, [up, rt, dn, lf]: number[]): Rect[] {
  const L = lines(g)
  const light = 1
  const H = lf === 3 || rt === 3 ? [L.dbl.U, L.dbl.L] : lf || rt ? [L.hy(L.T[light])] : [] // top to bottom
  const V = up === 3 || dn === 3 ? [L.dblx.Lx, L.dblx.Rx] : up || dn ? [L.vx(L.T[light])] : [] // left to right
  const out: Rect[] = []
  // One line along its axis: arms a / b before and after it (left / right, or top / bottom), the
  // lines across it in axis order (`across`, increasing), cell edges, segments out through `push`.
  const run = (double: boolean, armA: number, armB: number, cutBy: number, across: Span[], acrossBoth: boolean, edgeA: number, edgeB: number, push: (a: number, b: number) => void) => {
    const nearA = across[0]
    const nearB = across[across.length - 1]
    const cut = double ? !!cutBy : !(armA && armB) && acrossBoth
    if (armA && armB && !(double && cut)) return push(edgeA, edgeB)
    if (armA) push(edgeA, cut ? nearA[1] : nearB[1])
    if (armB) push(cut ? nearB[0] : nearA[0], edgeB)
  }
  H.forEach((h, i) => run(H.length === 2, lf, rt, i === 0 ? up : dn, V, !!(up && dn), g.X(0), g.X(1), (a, b) => out.push([a, h[0], b, h[1]])))
  // Vertical lines run top to bottom: in negated y (increasing downwards) the same rule applies.
  const Hd = H.map(([lo, hi]) => [-hi, -lo] as Span)
  V.forEach((v, i) => run(V.length === 2, up, dn, i === 0 ? lf : rt, Hd, !!(lf && rt), -g.Y(0), -g.Y(1), (a, b) => out.push([v[0], -b, v[1], -a])))
  return out
}

function dashes(g: Geo, [w, n, vertical]: [number, number, boolean]): Rect[] {
  const L = lines(g)
  const t = L.T[w]
  const out: Rect[] = []
  for (let k = 0; k < n; k++) {
    const f0 = k / n + 0.2 / n // gap: 40% of each segment, split around it
    const f1 = (k + 1) / n - 0.2 / n
    if (vertical) {
      const [x0, x1] = L.vx(t)
      out.push([x0, g.snap(g.top - f1 * g.H), x1, g.snap(g.top - f0 * g.H)])
    } else {
      const [y0, y1] = L.hy(t)
      out.push([f0 * g.W, y0, f1 * g.W, y1])
    }
  }
  return out
}

// Rounded corner ╭╮╯╰: light stroke, radius W/2 (up to the cell edge), centred on the line positions.
// sx: horizontal arm +1 right / −1 left; sy: vertical arm −1 down / +1 up.
function corner(g: Geo, sx: number, sy: number): Pt[] {
  const L = lines(g)
  const t = L.t1 * g.d
  const [hLo, hHi] = L.hy(L.t1)
  const hc = (hLo + hHi) / 2
  const r = g.W / 2
  const C = { x: L.cx + sx * r, y: hc + sy * r }
  const vEnd = sy < 0 ? g.Y(1) : g.Y(0)
  const hEnd = sx > 0 ? g.X(1) : g.X(0)
  const av = sx > 0 ? Math.PI : 0
  let ah = sy < 0 ? Math.PI / 2 : -Math.PI / 2
  if (ah - av > Math.PI) ah -= 2 * Math.PI
  if (ah - av < -Math.PI) ah += 2 * Math.PI
  // Vertical line's outer edge, outer arc onto the horizontal line's outer edge, to the cell edge,
  // back on its inner edge, inner arc back to the vertical line's inner edge.
  return clockwise([
    { x: L.cx - sx * (t / 2), y: vEnd },
    ...arc(C.x, C.y, r + t / 2, r + t / 2, av, ah, 2),
    { x: hEnd, y: hc - sy * (t / 2) },
    { x: hEnd, y: hc + sy * (t / 2) },
    ...arc(C.x, C.y, r - t / 2, r - t / 2, ah, av, 2),
    { x: L.cx + sx * (t / 2), y: vEnd },
  ])
}

// Diagonal strokes ╱╲ (and ╳): corner to corner of the cell, light, clipped to the overdraw box.
function diagonal(g: Geo, rising: boolean, t: number): Pt[] {
  const far = 4 * g.H // past the clip box both ways
  const dx = g.W / Math.hypot(g.W, g.H)
  const dy = g.H / Math.hypot(g.W, g.H)
  const s = rising ? 1 : -1
  const p = { x: g.W / 2 - far * dx, y: (g.top + g.bot) / 2 - s * far * dy }
  const q = { x: g.W / 2 + far * dx, y: (g.top + g.bot) / 2 + s * far * dy }
  return clipRect(band(p, q, t), [g.X(0), g.Y(1), g.X(1), g.Y(0)])
}

function cross(g: Geo, t: number): Pt[] {
  const a = diagonal(g, true, t)
  const b = diagonal(g, false, t)
  // b outside a's band, on either side: two pieces sharing an edge with a.
  const nx = -g.H
  const ny = g.W // normal of the rising line (W, H)
  const len = Math.hypot(nx, ny)
  const c0 = (nx * g.W) / 2 + (ny * (g.top + g.bot)) / 2
  const off = (t / 2) * len
  const left = clipHalf(b, nx, ny, -c0 - off) // n·p >= c0 + off
  const right = clipHalf(b, -nx, -ny, c0 - off) // n·p <= c0 − off
  let out = a
  for (const piece of [left, right]) if (piece.length >= 3) out = splice(out, clockwise(piece)) ?? out
  return out
}

function boxDrawing(g: Geo, add: (cp: number, c: Contour[]) => void) {
  for (const [cp, s] of Object.entries(ARMS)) add(+cp, rects(box(g, [...s].map(Number))))
  for (const [cp, d] of Object.entries(DASHES)) add(+cp, rects(dashes(g, d)))
  add(0x256d, [round(corner(g, 1, -1))])
  add(0x256e, [round(corner(g, -1, -1))])
  add(0x256f, [round(corner(g, -1, 1))])
  add(0x2570, [round(corner(g, 1, 1))])
  const t = lines(g).t1 * g.d
  add(0x2571, [round(clockwise(diagonal(g, true, t)))])
  add(0x2572, [round(clockwise(diagonal(g, false, t)))])
  add(0x2573, [round(clockwise(cross(g, t)))])
}

// --- G4 powerline U+E0B0–E0BF -------------------------------------------------------------------
function powerline(g: Geo, add: (cp: number, c: Contour[]) => void) {
  const T = g.Y(0)
  const B = g.Y(1)
  const l = g.X(0)
  const r = g.X(1)
  const mid = (g.top + g.bot) / 2
  const t = lines(g).t1 * g.d
  const poly = (...p: [number, number][]) => [round(clockwise(p.map(([x, y]) => ({ x, y }))))]
  add(0xe0b0, poly([l, T], [r, mid], [l, B])) //
  add(0xe0b2, poly([r, T], [r, B], [l, mid])) //
  // Thin chevrons: the triangle's slanted edges as a stroke of t (perpendicular).
  const chevron = (sx: number) => {
    const x0 = sx > 0 ? 0 : g.W
    const x1 = sx > 0 ? g.W : 0
    const len = Math.hypot(g.W, g.H / 2)
    const k = (t * len) / (g.H / 2) // horizontal offset giving thickness t
    const dy = ((g.H / 2) * k) / g.W
    return poly([x0, g.top], [x1, mid], [x0, g.bot], [x0, g.bot + dy], [x1 - sx * k, mid], [x0, g.top - dy])
  }
  add(0xe0b1, chevron(1)) //
  add(0xe0b3, chevron(-1)) //
  // Half circles: half ellipses filling the cell (flat side on the cell edge).
  const ry = g.H / 2 + OVER.top * g.d
  const half = (sx: number, solid: boolean) => {
    const cx = sx > 0 ? 0 : g.X(1)
    const rx = sx > 0 ? g.W : g.X(1)
    const [a0, a1] = sx > 0 ? [Math.PI / 2, -Math.PI / 2] : [(3 * Math.PI) / 2, Math.PI / 2]
    if (solid) return [round(clockwise(arc(cx, mid, rx, ry, a0, a1, 4)))]
    const outer = arc(cx, mid, rx, g.H / 2, a0, a1, 4)
    const inner = arc(cx, mid, rx - t, g.H / 2 - t, a1, a0, 4)
    return [round(clockwise([...outer, ...inner]))]
  }
  add(0xe0b4, half(1, true)) //
  add(0xe0b5, half(1, false)) //
  add(0xe0b6, half(-1, true)) //
  add(0xe0b7, half(-1, false)) //
  add(0xe0b8, poly([l, T], [l, B], [r, B])) //  lower left
  add(0xe0ba, poly([r, T], [r, B], [l, B])) //  lower right
  add(0xe0bc, poly([l, T], [r, T], [l, B])) //  upper left
  add(0xe0be, poly([l, T], [r, T], [r, B])) //  upper right
  const back = [round(clockwise(diagonal(g, false, t)))]
  const fwd = [round(clockwise(diagonal(g, true, t)))]
  add(0xe0b9, back) //  backslash separator
  add(0xe0bb, fwd) //  forward slash separator
  add(0xe0bd, fwd)
  add(0xe0bf, back)
}

// --- G5 legacy computing: sextants U+1FB00–1FB3B, eighths U+1FB70–1FB8B ------------------------
function legacy(g: Geo, add: (cp: number, c: Contour[]) => void) {
  const fr = (cp: number, rs: [number, number, number, number][]) => add(cp, rects(rs.map((r) => R(g, ...r))))
  // Sextants: bits 1..6 = (left, right) × (top, middle, bottom); 21 (left column), 42 (right), 63
  // (full) are ▌▐█ and have no sextant code point.
  let cp = 0x1fb00
  for (let n = 1; n < 63; n++) {
    if (n === 21 || n === 42) continue
    const rs: [number, number, number, number][] = []
    for (let b = 0; b < 6; b++) if (n & (1 << b)) rs.push([(b % 2) / 2, Math.floor(b / 2) / 3, (b % 2) / 2 + 0.5, (Math.floor(b / 2) + 1) / 3])
    fr(cp++, rs)
  }
  const e = 1 / 8
  for (let i = 2; i <= 7; i++) fr(0x1fb70 + i - 2, [[(i - 1) * e, 0, i * e, 1]]) // vertical eighth i
  for (let i = 2; i <= 7; i++) fr(0x1fb76 + i - 2, [[0, (i - 1) * e, 1, i * e]]) // horizontal eighth i
  fr(0x1fb7c, [[0, 0, e, 1], [0, 1 - e, 1, 1]]) // left and lower
  fr(0x1fb7d, [[0, 0, e, 1], [0, 0, 1, e]]) // left and upper
  fr(0x1fb7e, [[1 - e, 0, 1, 1], [0, 0, 1, e]]) // right and upper
  fr(0x1fb7f, [[1 - e, 0, 1, 1], [0, 1 - e, 1, 1]]) // right and lower
  fr(0x1fb80, [[0, 0, 1, e], [0, 1 - e, 1, 1]]) // upper and lower
  fr(0x1fb81, [1, 3, 5, 8].map((k) => [0, (k - 1) * e, 1, k * e] as [number, number, number, number])) // horizontal 1358
  ;[2, 3, 5, 6, 7].forEach((k, i) => fr(0x1fb82 + i, [[0, 0, 1, k * e]])) // upper 1/4 3/8 5/8 3/4 7/8
  ;[2, 3, 5, 6, 7].forEach((k, i) => fr(0x1fb87 + i, [[1 - k * e, 0, 1, 1]])) // right 1/4 .. 7/8
}

// --- G6 Braille U+2800–28FF ---------------------------------------------------------------------
// 2 × 4 dots on the cell grid (same pitch across rows and columns), dot rows snapped to the device
// grid. Dots are squares: crisp at every size (round dots blur below ~4 device px).
function braille(g: Geo, add: (cp: number, c: Contour[]) => void) {
  const BITS = [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [0, 3], [1, 3]] // dot 1..8 → [col, row]
  const sx = g.W / 2
  const sy = g.H / 4
  const sz = Math.max(g.d, Math.round((Math.min(sx, sy) * 0.5) / g.d) * g.d) // dot side, device px
  const dot = (col: number, row: number): Rect => {
    const x0 = col * sx + (sx - sz) / 2
    const y1 = g.snap(g.top - row * sy - (sy - sz) / 2)
    return [x0, y1 - sz, x0 + sz, y1]
  }
  for (let n = 0; n < 256; n++) {
    const rs = BITS.flatMap(([c, r], b) => (n & (1 << b) ? [dot(c, r)] : []))
    add(0x2800 + n, rects(rs))
  }
}

const BUILD: Record<Group, (g: Geo, add: (cp: number, c: Contour[]) => void) => void> = { blocks, shades, box: boxDrawing, powerline, legacy, braille }

export function blockGlyphs(c: Cell, groups: Group[] = GROUPS): Glyph[] {
  const g = geometry(c)
  const out: Glyph[] = []
  const add = (cp: number, contours: Contour[]) => out.push({ cp, contours })
  for (const grp of groups) BUILD[grp](g, add)
  // Self-check sentinel (never displayed): a cell-sized square, advance 3 × W.
  out.push({ cp: SENTINEL, contours: rects([R(g, 0, 0, 1, 1)]), adv: 3 * g.adv })
  return out.sort((a, b) => a.cp - b.cp)
}

export function unicodeRange(cps: number[]): string {
  const out: string[] = []
  const h = (n: number) => n.toString(16).toUpperCase()
  for (let i = 0; i < cps.length; ) {
    let j = i
    while (j + 1 < cps.length && cps[j + 1] === cps[j] + 1) j++
    out.push(i === j ? `U+${h(cps[i])}` : `U+${h(cps[i])}-${h(cps[j])}`)
    i = j + 1
  }
  return out.join(', ')
}

export interface BlockFont {
  bytes: Uint8Array
  unicodeRange: string
  cps: number[]
}

export function buildBlockFont(name: string, c: Cell, groups: Group[] = GROUPS): BlockFont {
  const g = geometry(c)
  const glyphs = blockGlyphs(c, groups)
  const font: FontGlyph[] = glyphs.map((gl) => ({ cp: gl.cp, contours: gl.contours, adv: gl.adv ?? g.adv }))
  const cps = glyphs.map((gl) => gl.cp)
  return { bytes: writeFont(name, UPM, font, g.adv), unicodeRange: unicodeRange(cps), cps }
}
