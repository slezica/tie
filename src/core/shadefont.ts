// Generated shade font: ░▒▓ (U+2591–2593) as flat 25 / 50 / 75 % tones of the text colour
// (TERMINALS.md "Block font" → "Shades", record journal/2026-10-24-terminal-block-glyphs.md "Shades").
// A second font beside the block font (same family, its own unicode-range): COLR v1 color glyphs,
// since an outline font has no alpha (patterns: stripes read as scanlines, dots blur and swell).
// Pure: no DOM.
//
// Each glyph fills the cell (top / bottom overdraw as the blocks: rows clip) with the text colour
// (palette index 0xFFFF) at alpha α, through a horizontal gradient:
// - x seams: cells start at fractional device x, so two neighbours share a pixel. Flat α glyphs
//   composite (source-over) to 1 − (1 − aα)(1 − (1 − a)α) < α there: a light line per seam. Instead
//   each glyph fades over a 1 device px ramp at both edges in transmittance: alpha(s) = 1 − (1 − α)^s,
//   s 0 → 1 over [−r, 0] (into the left neighbour) and 1 → 0 over [W − r, W]. Where two glyphs meet
//   their ramps cover the same span, and (1 − α)^s · (1 − α)^(1 − s) = 1 − α: exactly α at every
//   pixel centre, whatever the sub-pixel position (gradients are sampled at pixel centres).
// - Ramps sit left of each cell edge (never right): a cell painted later (its own background) covers
//   only what lies right of its edge, so per-cell colours (image-to-text output) keep the seam exact.
// - The outline runs 1 device px past each ramp end (alpha 0 there): the outline's antialiased edge
//   never cuts into a ramp.
// - Exact x: Skia rasterizes small color glyphs into its atlas at whole device px (seams ±0.5 px off),
//   but draws glyphs over 256 device px as paths at their exact position. The clip box (the glyph's
//   bounds for the rasterizer) is made `CLIP` device px wide, centred on the cell (ENGINE.md). Ink
//   stays in the cell. Wide, not tall: the bounds are the text's ink overflow, and a tall one makes
//   every row overlap its neighbours' raster (measured: a screen of new colours 8× slower).
// Color fonts are rasterized by Fontations, not CoreText (the block font stays conventional: R2).
import { geometry, OVER, unicodeRange, UPM, type Cell } from './blockfont'
import { colrTable, cpalTable, writeFont, type ColorGlyph, type FontGlyph } from './sfnt'
import { unionRects } from './outline'

export const SHADES: Record<number, number> = { 0x2591: 0.25, 0x2592: 0.5, 0x2593: 0.75 } // code point → tone
export const RAMP = 1 // device px: the edge ramp
export const MARGIN = 1 // device px: outline past each ramp end
export const CLIP = 288 // device px: clip box width (Skia's atlas limit: 256; margin)
export const STEPS = 8 // gradient stops per ramp (piecewise linear 1 − (1 − α)^s)

// Font units per em: 2048 unless the wide clip box would overflow 16-bit coordinates (small fonts at 1x).
export function shadeUpm(c: Cell): number {
  const px = Math.max(Math.max(c.baseline, c.cellH - c.baseline) * c.dpr + OVER.top, CLIP / 2 + c.cellW * c.dpr) + 2 // device px from the origin (bound)
  return Math.max(16, Math.min(UPM, Math.floor((32000 * c.fontSize * c.dpr) / px)))
}

// Alpha at transmittance share s (0..1) of a tone α.
export const rampAlpha = (alpha: number, s: number) => 1 - (1 - alpha) ** s

export function shadeGeometry(c: Cell) {
  const upm = shadeUpm(c)
  const g = geometry(c, upm)
  const r = RAMP * g.d
  const m = MARGIN * g.d
  const box: [number, number, number, number] = [-r - m, g.Y(1), g.W + m, g.Y(0)].map(Math.round) as [number, number, number, number]
  const extra = Math.max(0, (CLIP * g.d - (box[2] - box[0])) / 2) // left and right of the box
  const clip: [number, number, number, number] = [Math.round(box[0] - extra), box[1], Math.round(box[2] + extra), box[3]]
  return { upm, g, r, box, clip }
}

// Gradient stops of one shade (x in font units, increasing).
export function shadeStops(c: Cell, alpha: number): { x: number; alpha: number }[] {
  const { g, r } = shadeGeometry(c)
  const out: { x: number; alpha: number }[] = []
  for (let i = 0; i <= STEPS; i++) out.push({ x: -r + (i / STEPS) * r, alpha: rampAlpha(alpha, i / STEPS) })
  for (let i = 0; i <= STEPS; i++) out.push({ x: g.W - r + (i / STEPS) * r, alpha: rampAlpha(alpha, 1 - i / STEPS) })
  return out
}

export interface ShadeFont {
  bytes: Uint8Array
  unicodeRange: string
  cps: number[]
  upm: number
}

export function buildShadeFont(name: string, c: Cell): ShadeFont {
  const { upm, g, box, clip } = shadeGeometry(c)
  const cps = Object.keys(SHADES).map(Number)
  const outline = unionRects([box])
  const glyphs: FontGlyph[] = cps.map((cp) => ({ cp, contours: outline, adv: g.adv }))
  const color: ColorGlyph[] = cps.map((cp, i) => ({ gid: i + 1, stops: shadeStops(c, SHADES[cp]) }))
  const bytes = writeFont(name, upm, glyphs, g.adv, { COLR: colrTable(color, clip), CPAL: cpalTable() })
  return { bytes, unicodeRange: unicodeRange(cps), cps, upm }
}
