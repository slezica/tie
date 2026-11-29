import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { blockGlyphs, geometry, type Cell } from './blockfont'
import { buildShadeFont, rampAlpha, shadeGeometry, shadeStops, shadeUpm, SHADES, CLIP } from './shadefont'
import { glyphBounds, TABLES } from './sfnt'

const RETINA: Cell = { fontSize: 12, dpr: 2, cellW: 7.2, cellH: 17, baseline: 12.5, advance: 7.2012 }
const PLAIN: Cell = { fontSize: 13, dpr: 1, cellW: 8, cellH: 17, baseline: 13.25, advance: 7.8267 }
const TINY: Cell = { fontSize: 6, dpr: 1, cellW: 3.6, cellH: 7, baseline: 5, advance: 3.6 }
const HUGE: Cell = { fontSize: 40, dpr: 3, cellW: 24, cellH: 52, baseline: 38, advance: 24 }

const tablesOf = (bytes: Uint8Array) => {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const out: Record<string, number> = {}
  for (let i = 0; i < v.getUint16(4); i++) out[String.fromCharCode(...bytes.slice(12 + i * 16, 16 + i * 16))] = v.getUint32(12 + i * 16 + 8)
  return { v, out }
}

// Alpha of a glyph's gradient at x (font units): linear between stops, padded.
function alphaAt(stops: { x: number; alpha: number }[], x: number) {
  if (x <= stops[0].x) return stops[0].alpha
  for (let i = 1; i < stops.length; i++) if (x <= stops[i].x) return stops[i - 1].alpha + ((stops[i].alpha - stops[i - 1].alpha) * (x - stops[i - 1].x)) / (stops[i].x - stops[i - 1].x)
  return stops[stops.length - 1].alpha
}

describe('shade font', () => {
  it('is the conventional table set plus COLR v1 and CPAL, three glyphs U+2591–2593', () => {
    const f = buildShadeFont('TieShadeTest', RETINA)
    const { v, out } = tablesOf(f.bytes)
    expect(Object.keys(out)).toEqual(['COLR', 'CPAL', ...TABLES])
    expect(v.getUint16(out.COLR)).toBe(1) // COLR version 1
    expect(v.getUint32(out.COLR + 14)).toBe(34) // BaseGlyphList right after the header
    expect(v.getUint32(out.COLR + 14 + 34 - 14)).toBe(3) // three paint records
    expect(f.cps).toEqual([0x2591, 0x2592, 0x2593])
    expect(f.unicodeRange).toBe('U+2591-2593')
  })

  for (const [label, c] of [['2x', RETINA], ['1x', PLAIN]] as const) {
    it(`${label}: neighbours composite to exactly α wherever they meet (any sub-pixel position)`, () => {
      const { g, r } = shadeGeometry(c)
      for (const [cp, a] of Object.entries(SHADES)) {
        const st = shadeStops(c, a)
        // Left glyph at 0, right glyph at W: sample the shared ramp [W − r, W] and around it.
        for (let k = -20; k <= 60; k++) {
          const x = g.W - r + (k / 40) * r
          const left = alphaAt(st, x)
          const right = alphaAt(st, x - g.W)
          const both = 1 - (1 - left) * (1 - right)
          expect(Math.abs(both - a), `${cp} at ${k}`).toBeLessThan(0.004)
        }
        // Inside the cell: flat α; outside the ramps: nothing.
        expect(alphaAt(st, g.W / 2)).toBeCloseTo(a, 6)
        expect(alphaAt(st, -r - 1)).toBe(0)
        expect(alphaAt(st, g.W + 1)).toBe(0)
      }
    })

    it(`${label}: ramps left of each cell edge (a later cell's background never covers them), outline past them`, () => {
      const { g, r, box } = shadeGeometry(c)
      const st = shadeStops(c, 0.5)
      expect(st[0].x).toBeCloseTo(-r, 6)
      expect(st[st.length - 1].x).toBeCloseTo(g.W, 6)
      expect(Math.abs(r - g.d)).toBeLessThan(1e-9) // 1 device px
      expect(box[0]).toBeLessThanOrEqual(Math.round(-r - g.d) + 1)
      expect(box[2]).toBeGreaterThanOrEqual(Math.round(g.W + g.d) - 1)
    })

    it(`${label}: same height as █ (top / bottom overdraw), in device px`, () => {
      const { g, box } = shadeGeometry(c)
      const bg = geometry(c)
      const full = glyphBounds(blockGlyphs(c, ['blocks']).find((x) => x.cp === 0x2588)!)!
      expect(Math.abs(box[1] / g.d - full[1] / bg.d)).toBeLessThan(0.05)
      expect(Math.abs(box[3] / g.d - full[3] / bg.d)).toBeLessThan(0.05)
    })
  }

  it('tones: transmittance ramp ends at α and 0', () => {
    expect(rampAlpha(0.75, 1)).toBeCloseTo(0.75)
    expect(rampAlpha(0.75, 0)).toBe(0)
    expect(rampAlpha(0.5, 0.5)).toBeCloseTo(1 - Math.SQRT1_2)
  })

  it('clip box: CLIP device px wide (past the atlas limit), no taller than the outline, at every size (16-bit coordinates)', () => {
    for (const c of [RETINA, PLAIN, TINY, HUGE]) {
      const { g, box, clip, upm } = shadeGeometry(c)
      expect(upm).toBe(shadeUpm(c))
      expect(() => buildShadeFont('T', c)).not.toThrow()
      expect((clip[2] - clip[0]) / g.d).toBeGreaterThanOrEqual(CLIP - 1)
      expect((clip[2] - clip[0]) / g.d).toBeGreaterThan(256 + 16) // past Skia's atlas limit (ENGINE.md), with a margin
      expect([clip[1], clip[3]]).toEqual([box[1], box[3]]) // tall bounds: rows overlap in raster (slow)
      expect(clip[0]).toBeLessThanOrEqual(box[0])
      expect(clip[2]).toBeGreaterThanOrEqual(box[2])
    }
    expect(shadeUpm(RETINA)).toBe(2048)
    expect(shadeUpm(TINY)).toBeLessThan(2048)
  })

  it.skipIf(!hasFontTools())('fontTools reads the color glyphs: PaintGlyph of itself → linear gradient of the text colour, one clip box', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tie-shadefont-'))
    try {
      const path = join(dir, 's.ttf')
      writeFileSync(path, buildShadeFont('TieShadeTest', RETINA).bytes)
      const py = `
import sys
from fontTools.ttLib import TTFont
f = TTFont(sys.argv[1])
c = f['COLR'].table
order = f.getGlyphOrder()
for r in c.BaseGlyphList.BaseGlyphPaintRecord:
    p = r.Paint
    g = p.Paint
    stops = g.ColorLine.ColorStop
    print(r.BaseGlyph == p.Glyph, p.Format, g.Format, g.y0 == g.y1 == 0, g.x2 == g.x0, {s.PaletteIndex for s in stops}, round(max(s.Alpha for s in stops), 3), stops[0].Alpha, stops[-1].Alpha)
boxes = {(b.xMin, b.yMin, b.xMax, b.yMax) for b in c.ClipList.clips.values()}
print(len(c.ClipList.clips), len(boxes), len(f['CPAL'].palettes))
`
      const out = execFileSync('python3', ['-I', '-c', py, path], { encoding: 'utf8' }).trim().split('\n')
      expect(out).toEqual(['True 10 4 True True {65535} 0.25 0.0 0.0', 'True 10 4 True True {65535} 0.5 0.0 0.0', 'True 10 4 True True {65535} 0.75 0.0 0.0', '3 1 1'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

function hasFontTools() {
  try {
    execFileSync('python3', ['-I', '-c', 'import fontTools'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}
