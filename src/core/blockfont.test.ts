import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { blockGlyphs, buildBlockFont, geometry, lines, SENTINEL, unicodeRange, UPM, type Cell } from './blockfont'
import { checksum, glyphBounds, TABLES, type Contour } from './sfnt'
import { area, unionRects } from './outline'

// Tie's default (Meslo / Menlo 12 px, line height 1.15) at 2x, and a 1x config with a fractional row.
const RETINA: Cell = { fontSize: 12, dpr: 2, cellW: 7.5, cellH: 16.5, baseline: 12.5, advance: 7.2246 }
const PLAIN: Cell = { fontSize: 13, dpr: 1, cellW: 8, cellH: 17, baseline: 13.25, advance: 7.8267 }

// --- a minimal TrueType reader (tables, cmap 4 / 12, glyf) ---------------------------------------
function read(bytes: Uint8Array) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const n = v.getUint16(4)
  const tables: Record<string, { off: number; len: number; sum: number }> = {}
  for (let i = 0; i < n; i++) {
    const o = 12 + i * 16
    const tag = String.fromCharCode(...bytes.slice(o, o + 4))
    tables[tag] = { sum: v.getUint32(o + 4), off: v.getUint32(o + 8), len: v.getUint32(o + 12) }
  }
  const t = (tag: string) => tables[tag].off
  const numGlyphs = v.getUint16(t('maxp') + 4)
  const loca = (i: number) => v.getUint32(t('loca') + i * 4)
  const subtables: { pl: number; en: number; off: number }[] = []
  for (let i = 0; i < v.getUint16(t('cmap') + 2); i++) {
    const o = t('cmap') + 4 + i * 8
    subtables.push({ pl: v.getUint16(o), en: v.getUint16(o + 2), off: t('cmap') + v.getUint32(o + 4) })
  }
  const lookup4 = (cp: number) => {
    const s = subtables.find((x) => x.en === 1)!.off
    const seg = v.getUint16(s + 6) / 2
    for (let i = 0; i < seg; i++) {
      const end = v.getUint16(s + 14 + i * 2)
      const start = v.getUint16(s + 16 + seg * 2 + i * 2)
      const delta = v.getInt16(s + 16 + seg * 4 + i * 2)
      if (cp >= start && cp <= end) return (cp + delta) & 0xffff
    }
    return 0
  }
  const lookup12 = (cp: number) => {
    const s = subtables.find((x) => x.en === 10)!.off
    for (let i = 0; i < v.getUint32(s + 12); i++) {
      const o = s + 16 + i * 12
      if (cp >= v.getUint32(o) && cp <= v.getUint32(o + 4)) return v.getUint32(o + 8) + cp - v.getUint32(o)
    }
    return 0
  }
  const glyph = (gid: number) => {
    const o = t('glyf') + loca(gid)
    if (loca(gid + 1) === loca(gid)) return { contours: 0, bbox: null, points: [] as { x: number; y: number; on: boolean }[] }
    const nc = v.getInt16(o)
    const bbox = [v.getInt16(o + 2), v.getInt16(o + 4), v.getInt16(o + 6), v.getInt16(o + 8)]
    const ends = Array.from({ length: nc }, (_, i) => v.getUint16(o + 10 + i * 2))
    const np = ends[nc - 1] + 1
    let p = o + 10 + nc * 2
    p += 2 + v.getUint16(p)
    const flags = Array.from({ length: np }, (_, i) => bytes[p + i])
    p += np
    let x = 0
    let y = 0
    const xs = flags.map(() => ((x += v.getInt16(p)), (p += 2), x))
    const ys = flags.map(() => ((y += v.getInt16(p)), (p += 2), y))
    return { contours: nc, bbox, ends, points: flags.map((f, i) => ({ x: xs[i], y: ys[i], on: (f & 1) === 1 })) }
  }
  const adv = (gid: number) => v.getUint16(t('hmtx') + gid * 4)
  return { v, tables, t, numGlyphs, subtables, lookup4, lookup12, glyph, adv, upm: v.getUint16(t('head') + 18) }
}

const font = buildBlockFont('TieBlocksTest', RETINA)
const f = read(font.bytes)
const glyphOf = (c: Cell, cp: number) => blockGlyphs(c).find((g) => g.cp === cp)!
const bbox = (c: Cell, cp: number) => glyphBounds(glyphOf(c, cp))!

describe('block font writer', () => {
  it('has exactly the conventional table set, sorted, checksums right', () => {
    expect(Object.keys(f.tables)).toEqual(TABLES)
    expect(Object.keys(f.tables)).not.toContain('fvar')
    for (const [, tb] of Object.entries(f.tables)) {
      expect(tb.off % 4).toBe(0)
      const padded = font.bytes.slice(tb.off, tb.off + Math.ceil(tb.len / 4) * 4)
      if (tb !== f.tables.head) expect(checksum(padded)).toBe(tb.sum)
    }
    expect(checksum(font.bytes)).toBe(0xb1b0afba) // whole-file checksum with checkSumAdjustment
    expect(f.upm).toBe(UPM)
    expect(f.v.getUint32(f.t('post'))).toBe(0x00030000)
    expect(f.v.getUint16(f.t('OS/2'))).toBe(4)
  })

  it('maps BMP code points in (3,1,4) and every code point in (3,10,12), astral included', () => {
    expect(f.subtables.map((s) => [s.pl, s.en])).toEqual([[3, 1], [3, 10]])
    expect(f.numGlyphs).toBe(font.cps.length + 1)
    font.cps.forEach((cp, i) => {
      expect(f.lookup12(cp)).toBe(i + 1)
      if (cp <= 0xffff) expect(f.lookup4(cp)).toBe(i + 1)
    })
    expect(f.lookup12(0x1fb82)).toBe(font.cps.indexOf(0x1fb82) + 1)
    expect(f.lookup12(SENTINEL)).toBe(font.cps.length) // the last glyph
    expect(f.lookup4(0x41)).toBe(0) // 'A': not ours
    expect(f.lookup12(0x20)).toBe(0) // space: never the primary font (ENGINE.md)
    // OS/2 char index range clamped to the BMP.
    expect(f.v.getUint16(f.t('OS/2') + 64)).toBe(0x2500)
    expect(f.v.getUint16(f.t('OS/2') + 66)).toBe(0xffff)
  })

  it('writes glyphs with exact bounds and the advances asked for', () => {
    const g = geometry(RETINA)
    for (const cp of [0x2580, 0x2588, 0x256d, 0x2573, 0xe0b4, 0x2800, 0x28ff]) {
      const gl = f.glyph(f.lookup12(cp))
      const pts = gl.points
      if (!pts.length) {
        expect(cp).toBe(0x2800) // blank Braille: no ink
        continue
      }
      expect(gl.bbox).toEqual([Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.y))])
      expect(f.adv(f.lookup12(cp))).toBe(g.adv)
    }
    expect(f.adv(f.lookup12(SENTINEL))).toBe(3 * g.adv)
    expect(f.glyph(f.lookup12(0x256d)).points.some((p) => !p.on)).toBe(true) // rounded corner: quadratic curves
    // head bbox = union of glyph bounds.
    const all = font.cps.map((cp) => f.glyph(f.lookup12(cp)).bbox).filter(Boolean) as number[][]
    const h = f.t('head')
    expect([f.v.getInt16(h + 36), f.v.getInt16(h + 38), f.v.getInt16(h + 40), f.v.getInt16(h + 42)]).toEqual([
      Math.min(...all.map((b) => b[0])), Math.min(...all.map((b) => b[1])), Math.max(...all.map((b) => b[2])), Math.max(...all.map((b) => b[3])),
    ])
  })

  it('covers the whole scope, nothing outside it', () => {
    const want = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i)
    // Shades U+2591–2593 stay on the font's own glyphs (PENDING 47).
    const scope = [...want(0x2500, 0x2590), ...want(0x2594, 0x259f), ...want(0x2800, 0x28ff), ...want(0xe0b0, 0xe0bf), ...want(0x1fb00, 0x1fb3b), ...want(0x1fb70, 0x1fb8b), SENTINEL]
    expect(font.cps).toEqual(scope)
    expect(unicodeRange([0x2500, 0x2501, 0x2503, 0x1fb00])).toBe('U+2500-2501, U+2503, U+1FB00')
    expect(font.unicodeRange).toBe('U+2500-2590, U+2594-259F, U+2800-28FF, U+E0B0-E0BF, U+1FB00-1FB3B, U+1FB70-1FB8B, U+10FFFD')
  })

  it.skipIf(!hasFontTools())('round-trips through fontTools without complaints, bounds unchanged', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tie-blockfont-'))
    try {
      const path = join(dir, 'b.ttf')
      writeFileSync(path, font.bytes)
      const py = `
import sys, io, logging
from fontTools.ttLib import TTFont
log = io.StringIO()
logging.basicConfig(stream=log, level=logging.WARNING)
f = TTFont(sys.argv[1])
order = f.getGlyphOrder()
g = f['glyf']
for name in order:
    gl = g[name]
    before = (getattr(gl, 'xMin', 0), getattr(gl, 'yMin', 0), getattr(gl, 'xMax', 0), getattr(gl, 'yMax', 0))
    gl.recalcBounds(g)
    after = (getattr(gl, 'xMin', 0), getattr(gl, 'yMin', 0), getattr(gl, 'xMax', 0), getattr(gl, 'yMax', 0))
    if gl.numberOfContours and before != after: print('bounds', name, before, after)
f.save(sys.argv[1] + '.out')
TTFont(sys.argv[1] + '.out')['cmap'].getBestCmap()
print(sorted(f.keys()))
print(log.getvalue(), end='')
`
      const out = execFileSync('python3', ['-I', '-c', py, path], { encoding: 'utf8' }).trim().split('\n')
      expect(out).toEqual([`['GlyphOrder', 'OS/2', 'cmap', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'name', 'post']`])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('block font geometry', () => {
  for (const [label, c] of [['2x', RETINA], ['1x', PLAIN]] as const) {
    const g = geometry(c)
    it(`${label}: ▀ and ▄ meet at the same snapped y, on the device grid`, () => {
      const upper = bbox(c, 0x2580)
      const lower = bbox(c, 0x2584)
      expect(upper[1]).toBe(lower[3])
      expect(Math.abs(upper[1] / g.d - Math.round(upper[1] / g.d))).toBeLessThan(0.02) // rounding to font units only
      expect(Math.abs(upper[1] - (g.top - g.H / 2))).toBeLessThanOrEqual(g.d / 2 + 1) // the nearest device row
    })

    it(`${label}: █ covers the cell plus the overdraw (top / bottom 2 device px, right 1, left 0)`, () => {
      const full = bbox(c, 0x2588)
      expect(full).toEqual([0, Math.round(g.bot - 2 * g.d), Math.round(g.W + g.d), Math.round(g.top + 2 * g.d)])
      expect(glyphOf(c, 0x2588).contours).toHaveLength(1)
    })

    it(`${label}: box lines join: ─ and │ on the shared line positions, ┼ one outline`, () => {
      const L = lines(g)
      const h = bbox(c, 0x2500)
      const v = bbox(c, 0x2502)
      expect([h[1], h[3]]).toEqual(L.hy(L.t1).map(Math.round))
      expect([h[0], h[2]]).toEqual([0, Math.round(g.W + g.d)])
      expect([v[0], v[2]]).toEqual(L.vx(L.t1).map(Math.round))
      expect([v[1], v[3]]).toEqual([Math.round(g.bot - 2 * g.d), Math.round(g.top + 2 * g.d)])
      for (const cp of [0x253c, 0x254b, 0x256c, 0x2573, 0x256d]) expect(glyphOf(c, cp).contours.length, cp.toString(16)).toBeLessThanOrEqual(cp === 0x256c ? 4 : 1)
      // ═ ║ two lines each; ╬ four corners.
      expect(glyphOf(c, 0x2550).contours).toHaveLength(2)
      expect(glyphOf(c, 0x2551).contours).toHaveLength(2)
      expect(glyphOf(c, 0x256c).contours).toHaveLength(4)
      // Rounded corner ╭ ends on ─'s line and │'s line.
      const arc = bbox(c, 0x256d)
      expect(arc[3]).toBe(h[3])
      expect(arc[1]).toBe(v[1])
    })
  }

  it('emits non-overlapping clockwise outlines for every glyph', () => {
    for (const c of [RETINA, PLAIN])
      for (const gl of blockGlyphs(c).filter((x) => x.contours.length)) {
        for (const ct of gl.contours) expect(ct.length).toBeGreaterThanOrEqual(3)
        // Clockwise outer contours; total signed area = covered area (no doubly counted overlap).
        const outer = gl.contours.filter((ct) => area(ct) < 0)
        expect(outer.length, gl.cp.toString(16)).toBeGreaterThan(0)
        expect(noOverlap(gl.contours), gl.cp.toString(16)).toBe(true)
      }
  })

  it('unions rectangles into one outline per connected shape', () => {
    expect(unionRects([[0, 0, 10, 10], [5, 5, 20, 20]])).toHaveLength(1)
    expect(unionRects([[0, 0, 10, 10], [10, 10, 20, 20]])).toHaveLength(2) // corner contact: two loops
    const ring = unionRects([[0, 0, 30, 10], [0, 20, 30, 30], [0, 0, 10, 30], [20, 0, 30, 30]])
    expect(ring).toHaveLength(2) // outline + hole
    expect(ring.map((c) => Math.sign(area(c))).sort()).toEqual([-1, 1])
    expect(Math.abs(ring.reduce((s, c) => s + area(c), 0))).toBe(900 - 100)
  })
})

// Sampled coverage check: at every sample point, the nonzero winding number is 0 or ±1 (never 2).
function noOverlap(contours: Contour[]): boolean {
  const polys = contours.map((c) => c.filter((p) => p.on !== false)) // control polygons suffice for winding sign
  const b = glyphBounds({ contours })
  if (!b) return true
  const steps = 41
  for (let i = 0; i < steps; i++)
    for (let j = 0; j < steps; j++) {
      const x = b[0] + ((b[2] - b[0]) * (i + 0.37)) / steps
      const y = b[1] + ((b[3] - b[1]) * (j + 0.61)) / steps
      let w = 0
      for (const p of polys) w += winding(p, x, y)
      if (Math.abs(w) > 1) return false
    }
  return true
}
function winding(poly: { x: number; y: number }[], x: number, y: number) {
  let w = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const c = poly[(i + 1) % poly.length]
    if (a.y <= y && c.y > y && (c.x - a.x) * (y - a.y) - (x - a.x) * (c.y - a.y) > 0) w++
    else if (a.y > y && c.y <= y && (c.x - a.x) * (y - a.y) - (x - a.x) * (c.y - a.y) < 0) w--
  }
  return w
}
function hasFontTools() {
  try {
    execFileSync('python3', ['-I', '-c', 'import fontTools'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}
