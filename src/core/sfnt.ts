// Minimal TrueType writer for the generated terminal block font (TERMINALS.md "Block font").
// Conventional tables (head, hhea, maxp, OS/2, hmtx, cmap (3,1,4) + (3,10,12), glyf, loca, name,
// post v3): the block font has nothing else, so it stays on CoreText (ENGINE.md). The shade font
// adds COLR v1 + CPAL (`colrTable`, `cpalTable`: core/shadefont.ts). Glyph bounds are exact (the
// outline's coordinates). Pure: no DOM.

export interface Pt {
  x: number
  y: number
  on?: boolean // false: quadratic off-curve control point (default on-curve)
}
export type Contour = Pt[]

export interface FontGlyph {
  cp: number // code point
  contours: Contour[] // integer font units, y up, baseline 0
  adv: number // advance width, font units
}

export const TABLES = ['OS/2', 'cmap', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'name', 'post']

// glyphs: sorted by code point, unique; glyph i + 1 maps cps[i]. Glyph 0 (.notdef) is added empty,
// advance `notdefAdv`. `extra`: more tables, as written (COLR, CPAL).
export function writeFont(name: string, upm: number, glyphs: FontGlyph[], notdefAdv: number, extra: Record<string, Uint8Array> = {}): Uint8Array {
  const n = glyphs.length + 1
  const bounds = glyphs.map(glyphBounds)

  // glyf + loca (long offsets)
  const glyf = new Writer()
  const loca = new Writer()
  loca.u32(0).u32(0) // .notdef: empty (start, end)
  let maxPts = 0
  let maxCont = 0
  glyphs.forEach((g, i) => {
    const b = bounds[i]
    if (b) {
      const pts = g.contours.flat()
      maxPts = Math.max(maxPts, pts.length)
      maxCont = Math.max(maxCont, g.contours.length)
      glyf.i16(g.contours.length).i16(b[0]).i16(b[1]).i16(b[2]).i16(b[3])
      let end = -1
      for (const c of g.contours) glyf.u16((end += c.length))
      glyf.u16(0) // no instructions
      for (const p of pts) glyf.u8(p.on === false ? 0 : 1) // x, y: signed 16-bit deltas
      let px = 0
      for (const p of pts) (glyf.i16(p.x - px), (px = p.x))
      let py = 0
      for (const p of pts) (glyf.i16(p.y - py), (py = p.y))
      glyf.pad4()
    }
    loca.u32(glyf.len)
  })

  const inked = bounds.filter((b): b is Box => !!b)
  const bb: Box = inked.length ? [min(inked.map((b) => b[0])), min(inked.map((b) => b[1])), max(inked.map((b) => b[2])), max(inked.map((b) => b[3]))] : [0, 0, 0, 0]
  const asc = Math.max(0, bb[3])
  const desc = Math.min(0, bb[1])
  const advs = [notdefAdv, ...glyphs.map((g) => g.adv)]

  const head = new Writer()
  head.u32(0x00010000).u32(0x00010000).u32(0).u32(0x5f0f3cf5).u16(0x0003).u16(upm)
  const stamp = 3850070400 // created, modified: fixed (2026-01-01, seconds since 1904): same bytes per input
  head.u32(0).u32(stamp).u32(0).u32(stamp)
  head.i16(bb[0]).i16(bb[1]).i16(bb[2]).i16(bb[3]).u16(0).u16(8).i16(2).i16(1).i16(0) // macStyle, lowestRecPPEM, direction hint, long loca, glyph format

  const hhea = new Writer()
  const lsbs = inked.map((b) => b[0])
  const rsbs = glyphs.flatMap((g, i) => (bounds[i] ? [g.adv - bounds[i]![2]] : []))
  hhea.u32(0x00010000).i16(asc).i16(desc).i16(0).u16(max(advs))
  hhea.i16(min([0, ...lsbs])).i16(min([0, ...rsbs])).i16(max([0, ...inked.map((b) => b[2])]))
  hhea.i16(1).i16(0).i16(0).i16(0).i16(0).i16(0).i16(0).i16(0).u16(n) // caret, reserved, metric format, hmetrics

  const hmtx = new Writer()
  advs.forEach((a, i) => hmtx.u16(a).i16(i === 0 ? 0 : (bounds[i - 1]?.[0] ?? 0)))

  const maxp = new Writer()
  maxp.u32(0x00010000).u16(n).u16(maxPts).u16(maxCont).u16(0).u16(0).u16(2)
  for (let i = 0; i < 8; i++) maxp.u16(0)

  const os2 = new Writer()
  os2.u16(4).i16(notdefAdv).u16(400).u16(5).u16(0)
  for (let i = 0; i < 10; i++) os2.i16(0) // sub / superscript, strikeout
  os2.i16(0) // family class
  os2.raw([2, 11, 6, 9, 0, 0, 0, 0, 0, 0]) // panose: monospaced
  os2.u32(0).u32(0).u32(0).u32(0).raw([84, 73, 69, 32]) // unicode ranges; vendor 'TIE '
  const cps = glyphs.map((g) => g.cp)
  os2.u16(0x40).u16(Math.min(cps[0] ?? 0, 0xffff)).u16(Math.min(cps[cps.length - 1] ?? 0, 0xffff)) // REGULAR; char index range clamped (astral)
  os2.i16(asc).i16(desc).i16(0).u16(asc).u16(-desc).u32(1).u32(0)
  os2.i16(0).i16(0).u16(0).u16(32).u16(0)

  const post = new Writer()
  post.u32(0x00030000).u32(0).i16(0).i16(0).u32(1).u32(0).u32(0).u32(0).u32(0) // v3, monospaced

  const tables: Record<string, Writer> = { 'OS/2': os2, cmap: cmap(cps), glyf, head, hhea, hmtx, loca, maxp, name: nameTable(name), post }
  for (const [tag, bytes] of Object.entries(extra)) tables[tag] = new Writer().raw(bytes)
  return sfnt(tables)
}

// --- COLR v1 / CPAL ---------------------------------------------------------------------------------
// Color glyph: the glyph's own outline (PaintGlyph of itself) filled with a horizontal linear
// gradient of the text colour (palette index 0xFFFF) at per-stop alphas. Stops: x in font units
// (increasing), alpha 0..1; padded beyond the ends.
export interface ColorGlyph {
  gid: number
  stops: { x: number; alpha: number }[]
}
export const FOREGROUND = 0xffff

const f2dot14 = (v: number) => Math.round(v * 16384)

// COLR version 1: BaseGlyphList (PaintGlyph → PaintLinearGradient → ColorLine) and a ClipList with
// one box for every color glyph (the box sets the glyph's bounds for the rasterizer).
export function colrTable(glyphs: ColorGlyph[], clip: [number, number, number, number]): Uint8Array {
  const sorted = [...glyphs].sort((a, b) => a.gid - b.gid)
  const paints = sorted.map((g) => {
    const x0 = Math.round(g.stops[0].x)
    const x1 = Math.round(g.stops[g.stops.length - 1].x)
    const p = new Writer()
    p.u8(10).u24(6).u16(g.gid) // PaintGlyph: the gradient at +6, clipped to this glyph's outline
    p.u8(4).u24(16).i16(x0).i16(0).i16(x1).i16(0).i16(x0).i16(1000) // PaintLinearGradient (p2 above p0: horizontal), ColorLine at +16
    p.u8(0).u16(g.stops.length) // ColorLine: extend pad
    for (const s of g.stops) p.i16(f2dot14((s.x - x0) / (x1 - x0))).u16(FOREGROUND).i16(f2dot14(s.alpha))
    return p.bytes()
  })
  const list = new Writer() // BaseGlyphList
  list.u32(sorted.length)
  let off = 4 + sorted.length * 6
  sorted.forEach((g, i) => (list.u16(g.gid).u32(off), (off += paints[i].length)))
  for (const p of paints) list.raw(p)
  const clips = new Writer() // ClipList format 1, one Clip, ClipBox format 1
  clips.u8(1).u32(1).u16(sorted[0].gid).u16(sorted[sorted.length - 1].gid).u24(12)
  clips.u8(1).i16(clip[0]).i16(clip[1]).i16(clip[2]).i16(clip[3])
  const head = 34
  const w = new Writer()
  w.u16(1).u16(0).u32(0).u32(0).u16(0) // version 1; no v0 base glyphs or layers
  w.u32(head).u32(0).u32(head + list.len).u32(0).u32(0) // BaseGlyphList, no LayerList, ClipList, no variations
  return w.raw(list.bytes()).raw(clips.bytes()).bytes()
}

// CPAL version 0: one palette, one entry (opaque black; the glyphs use the text colour, 0xFFFF).
export function cpalTable(): Uint8Array {
  return new Writer().u16(0).u16(1).u16(1).u16(1).u32(14).u16(0).raw([0, 0, 0, 255]).bytes()
}

type Box = [number, number, number, number]
const min = (a: number[]) => a.reduce((m, v) => Math.min(m, v), Infinity)
const max = (a: number[]) => a.reduce((m, v) => Math.max(m, v), -Infinity)

// Exact bounds: every coordinate (control points included, as fontTools computes them). Null: no ink.
export function glyphBounds(g: { contours: Contour[] }): Box | null {
  const pts = g.contours.flat()
  if (!pts.length) return null
  return [min(pts.map((p) => p.x)), min(pts.map((p) => p.y)), max(pts.map((p) => p.x)), max(pts.map((p) => p.y))]
}

// Runs of consecutive code points (glyph ids are consecutive too: glyph i + 1 for cps[i]).
function runs(cps: number[]): [number, number, number][] {
  const out: [number, number, number][] = [] // [start, end, first glyph id]
  cps.forEach((cp, i) => {
    const last = out[out.length - 1]
    if (last && cp === last[1] + 1) last[1] = cp
    else out.push([cp, cp, i + 1])
  })
  return out
}

// cmap: (3,1) format 4 for the BMP, (3,10) format 12 for everything (astral: sentinel, legacy computing).
function cmap(cps: number[]): Writer {
  const all = runs(cps)
  const bmp = runs(cps.filter((cp) => cp <= 0xffff)) // a prefix of cps (sorted): same glyph ids
  const seg = bmp.length + 1
  const es = Math.floor(Math.log2(seg))
  const f4 = new Writer()
  f4.u16(4).u16(16 + seg * 8).u16(0).u16(seg * 2).u16(2 * 2 ** es).u16(es).u16(seg * 2 - 2 * 2 ** es)
  for (const [, e] of bmp) f4.u16(e)
  f4.u16(0xffff).u16(0) // reservedPad
  for (const [s] of bmp) f4.u16(s)
  f4.u16(0xffff)
  for (const [s, , g] of bmp) f4.u16((g - s) & 0xffff)
  f4.u16(1)
  for (let i = 0; i < seg; i++) f4.u16(0) // idRangeOffset
  const f12 = new Writer()
  f12.u16(12).u16(0).u32(16 + all.length * 12).u32(0).u32(all.length)
  for (const [s, e, g] of all) f12.u32(s).u32(e).u32(g)
  const subs: [number, number, Writer][] = [[3, 1, f4], [3, 10, f12]]
  const w = new Writer()
  w.u16(0).u16(subs.length)
  let off = 4 + subs.length * 8
  for (const [pl, en, b] of subs) (w.u16(pl).u16(en).u32(off), (off += b.len))
  for (const [, , b] of subs) w.raw(b.bytes())
  return w
}

function nameTable(name: string): Writer {
  const ascii = name.replace(/[^\x20-\x7e]/g, '')
  const strs: [number, string][] = [[1, ascii], [2, 'Regular'], [3, `${ascii} Regular`], [4, `${ascii} Regular`], [6, ascii.replace(/[^A-Za-z0-9-]/g, '')]]
  const enc = strs.map(([, s]) => {
    const e = new Writer()
    for (const c of s) e.u16(c.charCodeAt(0))
    return e.bytes()
  })
  const w = new Writer()
  w.u16(0).u16(strs.length).u16(6 + strs.length * 12)
  let off = 0
  strs.forEach(([id], i) => {
    w.u16(3).u16(1).u16(0x409).u16(id).u16(enc[i].length).u16(off)
    off += enc[i].length
  })
  for (const e of enc) w.raw(e)
  return w
}

function sfnt(tables: Record<string, Writer>): Uint8Array {
  const tags = Object.keys(tables).sort()
  const es = Math.floor(Math.log2(tags.length))
  const out = new Writer()
  out.u32(0x00010000).u16(tags.length).u16(16 * 2 ** es).u16(es).u16(tags.length * 16 - 16 * 2 ** es)
  let offset = 12 + tags.length * 16
  const datas: Uint8Array[] = []
  let headOff = 0
  for (const tag of tags) {
    const w = tables[tag]
    const len = w.len
    w.pad4()
    const d = w.bytes()
    if (tag === 'head') headOff = offset
    out.raw([...tag].map((c) => c.charCodeAt(0))).u32(checksum(d)).u32(offset).u32(len)
    datas.push(d)
    offset += d.length
  }
  for (const d of datas) out.raw(d)
  const bytes = out.bytes()
  new DataView(bytes.buffer).setUint32(headOff + 8, (0xb1b0afba - checksum(bytes)) >>> 0) // checkSumAdjustment
  return bytes
}

export function checksum(d: Uint8Array): number {
  let s = 0
  const v = new DataView(d.buffer, d.byteOffset, d.length)
  for (let i = 0; i + 3 < d.length; i += 4) s = (s + v.getUint32(i)) >>> 0
  return s
}

class Writer {
  private a: number[] = []
  get len() {
    return this.a.length
  }
  u8(x: number) {
    this.a.push(x & 0xff)
    return this
  }
  u16(x: number) {
    this.a.push((x >> 8) & 0xff, x & 0xff)
    return this
  }
  i16(x: number) {
    if (!Number.isInteger(x) || x < -32768 || x > 32767) throw new Error(`sfnt: not an int16: ${x}`)
    return this.u16(x & 0xffff)
  }
  u24(x: number) {
    this.a.push((x >> 16) & 0xff, (x >> 8) & 0xff, x & 0xff)
    return this
  }
  u32(x: number) {
    this.a.push((x >>> 24) & 0xff, (x >>> 16) & 0xff, (x >>> 8) & 0xff, x & 0xff)
    return this
  }
  raw(b: ArrayLike<number>) {
    for (let i = 0; i < b.length; i++) this.a.push(b[i])
    return this
  }
  pad4() {
    while (this.a.length % 4) this.a.push(0)
    return this
  }
  bytes() {
    return new Uint8Array(this.a)
  }
}
