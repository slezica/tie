// Terminal block font (TERMINALS.md "Block font"): measures the terminal cell with a hidden probe
// xterm, generates the font (@core/blockfont), loads it as a FontFace from an ArrayBuffer (no
// fetch: not subject to the CSP), self-checks it, and hands its family to appearance.ts, which
// puts it first in the terminal stack. One font serves every terminal: inputs are the stack, size,
// line height, letter spacing and DPR (never terminal output). Failures leave the family out and
// log (`font`, always on; successes: `blockfont`): terminals keep the stock glyphs.
import { Terminal } from '@xterm/xterm'
import { buildBlockFont, SENTINEL, type Cell } from '@core/blockfont'
import { untrusted } from '@core/log'
import { debug } from './state'

export interface BlockInputs {
  stack: string // the terminal font stack without the block family
  fontSize: number
  lineHeight: number
  letterSpacing: number // xterm option (device px)
}

export interface BlockInfo {
  status: 'off' | 'pending' | 'ready' | 'failed'
  family: string | null
  key: string | null
  error: string | null
  glyphs: number
  bytes: number
  ms: number // measure + generate + load + self-check
  cell: Cell | null
}

let gen = 0
let wanted: string | null = null // key of the inputs last asked for
let ready: { key: string; family: string; face: FontFace } | null = null
let pending: Promise<void> | null = null
let info: BlockInfo = { status: 'pending', family: null, key: null, error: null, glyphs: 0, bytes: 0, ms: 0, cell: null }
let disabled = false // dev socket `block-font` (harness: stock glyphs to compare)

const keyOf = (i: BlockInputs) => JSON.stringify([i.stack, i.fontSize, i.lineHeight, i.letterSpacing, devicePixelRatio])

// The block family for these inputs, if loaded and checked; else null (stock stack).
export function blockFamily(i: BlockInputs): string | null {
  return !disabled && ready && ready.key === keyOf(i) ? ready.family : null
}

export const blockInfo = (): BlockInfo => ({ ...info, status: disabled ? 'off' : info.status })
export const blockPending = () => pending ?? Promise.resolve()

export function setBlockDisabled(off: boolean) {
  disabled = off
}

// Generate for these inputs unless already done (or under way). `onReady` runs once the new
// family is usable (then the old face is deleted: R6).
export function updateBlockFont(i: BlockInputs, onReady: () => void): Promise<void> {
  const key = keyOf(i)
  if (key === wanted) return blockPending()
  wanted = key
  const my = ++gen
  info = { ...info, status: 'pending', key }
  pending = generate(i, my)
    .then((r) => {
      if (my !== gen) return void document.fonts.delete(r.face) // superseded meanwhile
      const old = ready
      ready = { key, family: r.family, face: r.face }
      info = { status: 'ready', family: r.family, key, error: null, glyphs: r.glyphs, bytes: r.bytes, ms: r.ms, cell: r.cell }
      debug('blockfont', 'ready', r.family, `${r.glyphs} glyphs`, `${r.bytes} bytes`, `${r.ms.toFixed(1)} ms`)
      onReady()
      if (old) document.fonts.delete(old.face)
    })
    .catch((e: Error) => {
      if (my !== gen) return
      const old = ready
      ready = null
      info = { ...info, status: 'failed', family: null, error: e.message }
      debug('font', 'block font failed, stock glyphs:', untrusted(e.message), 'stack', untrusted(i.stack), `size ${i.fontSize} line height ${i.lineHeight} spacing ${i.letterSpacing} dpr ${devicePixelRatio}`)
      if (old) {
        onReady() // terminals drop the stale family
        document.fonts.delete(old.face)
      }
    })
  return pending
}

type Dims = { css: { cell: { width: number; height: number } }; device: { cell: { width: number; height: number } } }
type Probe = { term: Terminal; el: HTMLElement; row: HTMLElement; dims: () => Dims }

// A hidden xterm with the terminal options: its own cell maths (fit addon's private
// `_renderService.dimensions`, ENGINE.md) and a real row to probe baselines and widths in.
function openProbe(i: BlockInputs): Probe {
  const el = document.createElement('div')
  el.className = 'block-font-probe'
  el.style.cssText = 'position:fixed;left:0;top:0;width:600px;height:400px;visibility:hidden;pointer-events:none;z-index:-1'
  document.body.appendChild(el)
  // 12 rows: the CSS row height is the device height / DPR exactly at DPR 1, 1.5, 2, 3 (xterm rounds the canvas).
  const term = new Terminal({ cols: 20, rows: 12, fontFamily: i.stack, fontSize: i.fontSize, lineHeight: i.lineHeight, letterSpacing: i.letterSpacing })
  term.open(el)
  const rs = (term as unknown as { _core?: { _renderService?: { dimensions?: Dims } } })._core?._renderService
  const row = el.querySelector<HTMLElement>('.xterm-rows > div')
  if (!rs?.dimensions || !row) {
    term.dispose()
    el.remove()
    throw new Error('xterm shape changed (no dimensions or rows)')
  }
  return { term, el, row, dims: () => rs.dimensions! }
}

// Baseline (CSS px from the row top): a zero-size inline-block on the baseline of a span styled
// as xterm's (record "Sizing maths" 3; canvas maths is off by a device px in some configs).
function baseline(p: Probe): number {
  const sp = document.createElement('span')
  sp.textContent = 'W'
  const mark = document.createElement('i')
  mark.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline'
  sp.appendChild(mark)
  p.row.appendChild(sp)
  const b = mark.getBoundingClientRect().top - p.row.getBoundingClientRect().top
  sp.remove()
  return b
}

// Advance of a character in the probe row, with extra span styles; no letter-spacing (xterm sets
// some on rows: its width cache correction).
function advance(p: Probe, ch: string, style = ''): number {
  const sp = document.createElement('span')
  sp.textContent = ch.repeat(4)
  sp.style.cssText = `letter-spacing:0;${style}`
  p.row.appendChild(sp)
  const w = sp.getBoundingClientRect().width / 4
  sp.remove()
  return w
}

async function generate(i: BlockInputs, my: number) {
  const t0 = performance.now()
  const p = openProbe(i)
  try {
    const d0 = p.dims()
    const dpr = devicePixelRatio
    const rowH = p.row.getBoundingClientRect().height
    const cellH = d0.device.cell.height / dpr
    // Baseline for a row of exactly cellH (other terminals' rows differ by under 1 / rows px).
    const b0 = baseline(p) + (cellH - rowH) / 2
    const W = advance(p, 'W')
    const cell: Cell = { fontSize: i.fontSize, dpr, cellW: d0.device.cell.width / dpr, cellH, baseline: b0, advance: W }
    if (!(cell.cellW > 0 && cell.cellH > 0 && W > 0)) throw new Error(`no cell size (${cell.cellW} × ${cell.cellH}, W ${W})`)
    const family = `TieBlocks${my}`
    const font = buildBlockFont(family, cell)
    // One face for every weight and slope: no synthetic bold / italic of our glyphs (R4).
    const face = new FontFace(family, font.bytes.buffer as ArrayBuffer, { unicodeRange: font.unicodeRange, weight: '1 1000', style: 'oblique 0deg 90deg' })
    await face.load()
    document.fonts.add(face)
    try {
      // Self-check (R5): prepended, the cell and baseline don't move, and the sentinel measures 3 W
      // in every style (the face is the one drawing our code points).
      p.term.options.fontFamily = `"${family}", ${i.stack}` // re-measures synchronously
      const d1 = p.dims()
      if (d1.device.cell.width !== d0.device.cell.width || d1.device.cell.height !== d0.device.cell.height)
        throw new Error(`cell changed: ${d0.device.cell.width} × ${d0.device.cell.height} → ${d1.device.cell.width} × ${d1.device.cell.height} device px`)
      const b1 = baseline(p) + (cellH - p.row.getBoundingClientRect().height) / 2
      if (Math.abs(b1 - b0) > 0.02) throw new Error(`baseline moved: ${b0} → ${b1}`)
      const s = String.fromCodePoint(SENTINEL)
      for (const st of ['', 'font-weight:bold', 'font-style:italic']) {
        const w = advance(p, s, st)
        if (Math.abs(w - 3 * W) > 0.05) throw new Error(`sentinel ${w.toFixed(3)} px, want ${(3 * W).toFixed(3)} (${st || 'regular'}): face not used`)
      }
    } catch (e) {
      document.fonts.delete(face)
      throw e
    }
    return { family, face, cell, glyphs: font.cps.length, bytes: font.bytes.length, ms: performance.now() - t0 }
  } finally {
    p.term.dispose()
    p.el.remove()
  }
}
