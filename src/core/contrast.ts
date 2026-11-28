// Contrast floors for light themes (SETTINGS.md "Color tokens"). A light palette's derived UI colors
// (secondary text, faint marks, the board) are computed from its colors so they stay legible on every
// surface Tie paints them on, whatever the palette: fixed mix percentages tuned on dark themes fade
// out on light ones (text mixed toward a light background loses contrast fast, and the board
// darkened 20% sits under the bars' muted text). Dark themes keep the fixed mixes (style.css,
// viewers/runtime.ts). Pure: the renderer sets the results as CSS variables (appearance.ts,
// fileview.ts themeMessage); the colors themselves stay `color-mix` of base tokens in CSS.

export type Rgb = [number, number, number]

export function hexRgb(hex: string): Rgb {
  const h = hex.replace(/^#/, '')
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h.slice(0, 6)
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb
}

export const rgbHex = (c: Rgb) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')

// `color-mix(in srgb, a p, b)`: p of a (0..1), the rest b.
export const mix = (a: Rgb, b: Rgb, p: number): Rgb => [0, 1, 2].map((i) => a[i] * p + b[i] * (1 - p)) as Rgb

// WCAG relative luminance and contrast ratio (1..21).
export function luminance([r, g, b]: Rgb): number {
  const f = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}
export function ratio(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

const BLACK: Rgb = [0, 0, 0]

// Targets (WCAG): text to read 4.5, secondary marks and icons 3, faint (decorative, disabled) 2;
// UI text 7 (AAA): room for the muted step below it.
export const TARGET = { text: 7, accent: 4.5, muted: 4.5, subtle: 3, faint: 2 }

// Board darkening (style.css `--app-dim`): dark themes 20%; light ones less, so the bars (on the
// board) don't sink their muted text.
export const LIGHT_APP_DIM = 0.06

// `c` darkened toward black just enough to reach `min` against `bg` (unchanged if it already does).
export function darkenTo(c: Rgb, bg: Rgb, min: number): Rgb {
  for (let p = 1; p >= 0; p -= 0.01) {
    const m = mix(c, BLACK, p)
    if (ratio(m, bg) >= min) return m
  }
  return BLACK
}

// Smallest share of `text` over `bg` (whole percent, at least `from`) whose mix reaches `min` on every
// surface; 100 when none does.
export function mixFor(text: Rgb, bg: Rgb, surfaces: Rgb[], min: number, from: number): number {
  for (let p = from; p < 100; p++) {
    const c = mix(text, bg, p / 100)
    if (surfaces.every((s) => ratio(c, s) >= min)) return p
  }
  return 100
}

export interface LightColors {
  text: string // UI and viewer text (the terminal keeps the palette foreground)
  accent: string
  ui: Record<string, string> // shell CSS variables (style.css :root)
  viewer: Record<string, string> // viewer CSS variables (viewers/runtime.ts)
}

// Derived colors of a light theme. Shell surfaces where secondary text sits: tile, title bar (text
// 4.5% over the tile), panel (text 7% over bg), its nav (4.5% over the panel), the board (bars) and a
// current tab / pinned shelf item (8% over the board). Viewers: their background only.
export function lightColors(background: string, foreground: string, accentHex: string): LightColors {
  const bg = hexRgb(background)
  const text = darkenTo(hexRgb(foreground), bg, TARGET.text)
  const accent = darkenTo(hexRgb(accentHex), bg, TARGET.accent)
  const board = mix(bg, BLACK, 1 - LIGHT_APP_DIM)
  const panel = mix(text, bg, 0.07)
  const surfaces = [bg, mix(text, bg, 0.045), panel, mix(text, panel, 0.045), board, mix(text, board, 0.08)]
  const pct = (n: number) => `${n}%`
  return {
    text: rgbHex(text),
    accent: rgbHex(accent),
    ui: {
      '--app-dim': pct(LIGHT_APP_DIM * 100),
      '--muted-mix': pct(mixFor(text, bg, surfaces, TARGET.muted, 55)),
      '--faint-mix': pct(mixFor(text, bg, surfaces, TARGET.faint, 28)),
    },
    viewer: {
      '--muted-mix': pct(mixFor(text, bg, [bg, mix(text, bg, 0.07)], TARGET.muted, 62)), // also on code blocks (markdown --code-bg)
      '--subtle-mix': pct(mixFor(text, bg, [bg], TARGET.subtle, 38)),
      '--faint-mix': pct(mixFor(text, bg, [bg], TARGET.faint, 30)),
    },
  }
}
