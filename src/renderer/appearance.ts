// Look: theme colors (app-wide) and line height (tile content only) applied to CSS tokens and terminals.
import { S } from './state'
import { render } from './render'
import { theme, xtermTheme, uiColors, DEFAULT_THEME } from './themes'
import { applyBars } from './bars'
import { blockFamily, updateBlockFont, type BlockInputs } from './blockfont'
import type { Bars } from '@core/bars'
import type { ShelfLabels } from '@core/settings'

export interface Appearance {
  theme: string
  lineHeight: number
  fontFamily: string // '' = default stack
  fontSize: number
  cellWidth: number // percent of natural character width (kitty's cell_width)
  borderless?: boolean // window controls hidden: no title strip
  bars?: Bars // where tabs, shelf, templates sit (bars.ts); absent: unchanged
  shelfLabels?: ShelfLabels // titles beside shelf icons in top / bottom bars (shelf.ts); absent: never
}

const FALLBACK_FONTS = '"Hack", "JetBrains Mono", "SF Mono", Menlo, monospace'

let current: Appearance = { theme: DEFAULT_THEME, lineHeight: 1.15, fontFamily: '', fontSize: 12, cellWidth: 100 }

export const fontStack = (family: string) => (family ? `"${family.replace(/"/g, '')}", ${FALLBACK_FONTS}` : FALLBACK_FONTS)

const CANDIDATES = ['MesloLGS Nerd Font Mono', 'JetBrains Mono', 'SF Mono', 'Menlo', 'Monaco', 'Courier New', 'Hack', 'Fira Code', 'Iosevka', 'Cascadia Code', 'Source Code Pro', 'IBM Plex Mono', 'Ubuntu Mono', 'Roboto Mono', 'Inconsolata', 'Andale Mono', 'PT Mono']

function isMonospace(family: string): boolean {
  measure.font = `20px "${family.replace(/"/g, '')}", serif`
  return Math.abs(measure.measureText('iiiiiiii').width - measure.measureText('WWWWWWWW').width) < 0.5
}

// Installed monospace families: system font list when available, else known candidates.
let fontCache: Promise<string[]> | null = null
export function monospaceFonts(): Promise<string[]> {
  return (fontCache ??= queryMonospaceFonts())
}

async function queryMonospaceFonts(): Promise<string[]> {
  let families: string[] = []
  try {
    const q = (window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts
    if (q) families = [...new Set((await q()).map((f) => f.family))]
  } catch {}
  if (!families.length) families = CANDIDATES.filter(fontInstalled)
  return families.filter(isMonospace).sort((a, b) => a.localeCompare(b))
}

// Whether a font family is installed: an installed font renders differently from the bare fallback.
export function fontInstalled(family: string): boolean {
  if (!family) return true
  const c = document.createElement('canvas').getContext('2d')!
  const sample = 'mmmmmmmmmmlli10OO@#'
  c.font = '40px serif' // proportional baseline: monospace fonts (Meslo ≈ Menlo) differ from it
  const base = c.measureText(sample).width
  c.font = `40px "${family.replace(/"/g, '')}", serif`
  return c.measureText(sample).width !== base
}

export const appearance = () => current
// Which shelf items show a label in a top / bottom bar (shelf.ts; render() re-reads it).
export const shelfLabels = (): ShelfLabels => current.shelfLabels ?? 'never'

const measure = document.createElement('canvas').getContext('2d')!

// xterm has no cell-width scale; emulate it with letterSpacing. xterm adds Math.round(letterSpacing)
// to the cell width in *device* pixels, so pass the delta in device px (nearest achievable width).
function letterSpacing(a: Appearance): number {
  measure.font = `${a.fontSize}px ${fontStack(a.fontFamily)}`
  const deviceW = measure.measureText('W').width * devicePixelRatio
  return Math.round(deviceW * (a.cellWidth / 100 - 1))
}

const blockInputs = (a: Appearance): BlockInputs => ({ stack: fontStack(a.fontFamily), fontSize: a.fontSize, lineHeight: a.lineHeight, letterSpacing: letterSpacing(a) })

// Terminal font stack: the generated block font first once it is loaded and checked for these
// settings (blockfont.ts; set only after the face loaded: in-range glyphs are invisible before).
export function termOptions() {
  const i = blockInputs(current)
  const block = blockFamily(i)
  return {
    theme: xtermTheme(theme(current.theme)),
    lineHeight: current.lineHeight,
    fontFamily: block ? `"${block}", ${i.stack}` : i.stack,
    fontSize: current.fontSize,
    letterSpacing: i.letterSpacing,
  }
}

// Terminals re-read their options (block family ready, gone, or toggled by the harness).
export function refreshTerminals() {
  for (const tile of S.tiles.values()) if (tile.kind === 'terminal') tile.surface.appearance?.()
}

// Block font for the current settings and DPR; resolves once it is ready (or failed).
export const blockFontReady = () => updateBlockFont(blockInputs(current), refreshTerminals)

// Cell width (and the block font) depend on device pixels: re-apply when the window moves to a
// display with another DPR.
function watchDpr() {
  matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', () => {
    applyAppearance(current)
    watchDpr()
  }, { once: true })
}
watchDpr()

export function applyAppearance(a: Appearance) {
  current = a.bars ? a : { ...a, bars: current.bars }
  const t = theme(a.theme)
  const p = t.palette
  const root = document.documentElement.style
  const ui = uiColors(t)
  root.setProperty('--bg', p.background)
  root.setProperty('--text', ui.text)
  root.setProperty('--accent', ui.accent)
  // Light themes: computed mix shares (contrast floors); dark: the CSS defaults.
  for (const k of ['--muted-mix', '--faint-mix', '--app-dim']) {
    if (ui.ui[k]) root.setProperty(k, ui.ui[k])
    else root.removeProperty(k)
  }
  root.setProperty('--red', p.ansi[1])
  root.setProperty('--green', p.ansi[2])
  root.setProperty('--yellow', p.ansi[3])
  root.setProperty('--tile-line-height', String(a.lineHeight))
  root.setProperty('--tile-font', fontStack(a.fontFamily))
  root.setProperty('--tile-font-size', `${a.fontSize}px`)
  root.setProperty('color-scheme', t.dark ? 'dark' : 'light')
  document.documentElement.classList.toggle('light', !t.dark)
  const cl = document.documentElement.classList
  cl.toggle('borderless', !!a.borderless)
  if (a.bars) applyBars(a.bars)
  for (const tile of S.tiles.values()) tile.surface.appearance?.()
  void blockFontReady() // terminals switch to the new block family once it is loaded
  render() // the bars move the board
}
