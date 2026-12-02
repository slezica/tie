// Single source of truth for the space: board tree, floating tiles, shelf.
import { contains, type Node, type Rect, type TileId } from '@core/layout'
import type { TieApi } from '../preload'
import type { Surface } from './kinds'
import type { ContentKind } from '@core/policy'
import { randomId } from '@core/ids'

declare global {
  interface Window {
    tie: TieApi
  }
}
export const tie = window.tie

// Geometry (px), read from CSS vars in style.css :root (readGeometry, called by render).
// Board insets from the window chrome: the title strip (traffic lights; 0 when borderless) and the
// four bars (0 when empty: bars.ts). Top = strip + top bar; left / right fit between top and bottom.
export let TOP = 28 // --strip-h + --bar-top
export let BOTTOM = 40 // --bar-bottom
export let LEFT = 0 // --bar-left
export let RIGHT = 0 // --bar-right
export let PAD = 6 // --pad: board edge padding
export let GAP = 6 // --gap: between tiles
export let TITLE = 30 // --title-h: title bar height; also collapsed bar thickness
export let PEAK = 8 // --peak: reveal arrow size
export let SLOT_GAP = 2 // --slot-gap: between shelf slots (drop slot pitch: an item's size + this)
export const MIN = 80 // min slotted tile size along split axis
export const REVEAL = { w: 0.3, h: 0.5 } // max fraction of board

export function readGeometry() {
  const cs = getComputedStyle(document.documentElement)
  const px = (name: string, fallback: number) => {
    const v = parseFloat(cs.getPropertyValue(name))
    return Number.isFinite(v) ? v : fallback
  }
  TOP = px('--strip-h', 0) + px('--bar-top', 0)
  BOTTOM = px('--bar-bottom', BOTTOM)
  LEFT = px('--bar-left', LEFT)
  RIGHT = px('--bar-right', RIGHT)
  PAD = px('--pad', PAD)
  GAP = px('--gap', GAP)
  TITLE = px('--title-h', TITLE)
  PEAK = px('--peak', PEAK)
  SLOT_GAP = px('--slot-gap', SLOT_GAP)
}

// Tile kinds: the terminal (UI realm), the content kinds (policy table, core/policy), the
// browser (<webview> guest, core/guest).
export type Kind = 'terminal' | 'browser' | ContentKind

// Common to every kind; kind state lives behind `surface` (kinds/).
export interface Tile {
  id: TileId
  kind: Kind
  customTitle?: string
  customIcon?: string
  cwd: string // context directory (DIRECTORIES.md): inherited at open, terminals follow `cd`; never a frame root
  exit: number | null // content ended with this code (terminal: process exit)
  activity: boolean
  pinged: boolean // asked for attention (tie ping); clears when the tile becomes active
  error?: string // tile failed to start; shown instead of content
  el: HTMLElement
  body: HTMLElement
  surface: Surface
}

export interface Float extends Rect {
  id: TileId // x/y relative to board origin
}

// A space = board + shelf (+ per-space focus state). Shown as a tab.
export interface Space {
  id: string
  tree: Node | null
  floats: Float[] // z-order: last on top
  shelf: TileId[]
  collapsed: Set<TileId>
  expanded: TileId | null // drawn over the board; the other slotted tiles hidden (LAYOUT.md "Expand")
  active: TileId | null
  mru: TileId[]
  pinned: TileId | null // shelf item with reveal pinned open
  revealed: TileId | null // shelf item hovered
  selected: Set<TileId> // shelf selection (cmd+click), shelved tiles only; non-empty: nothing active (SHELF.md "Selection")
  customTitle?: string
  customIcon?: string
}

// Live uniqueness check for space ids, once S exists (the first space is made before it).
let spacesReady = false
export const newSpace = (): Space => ({
  id: randomId('s', (id) => spacesReady && S.spaces.some((x) => x.id === id)),
  tree: null,
  floats: [],
  shelf: [],
  collapsed: new Set(),
  expanded: null,
  active: null,
  mru: [],
  pinned: null,
  revealed: null,
  selected: new Set(),
})

const first = newSpace()

// Per-space fields (tree, floats, ...) are accessors onto the *current* space: the visible one,
// or another one temporarily during withSpace(). Code mutating S.tree etc. needs no space plumbing.
export const S = {
  tiles: new Map<TileId, Tile>(),
  spaces: [first] as Space[],
  visible: first.id, // the space shown on screen
  current: first.id, // the space ops act on (== visible except inside withSpace)
  cwd: '', // app cwd: tiles opened from nothing (boot, new tab); TIE_CWD, else home
  rects: new Map<TileId, Rect>(), // last rendered rects (visible space), window coords
  get sp(): Space {
    return this.spaces.find((x) => x.id === this.current) ?? this.spaces[0]
  },
  get tree() { return this.sp.tree },
  set tree(v: Node | null) { this.sp.tree = v },
  get floats() { return this.sp.floats },
  set floats(v: Float[]) { this.sp.floats = v },
  get shelf() { return this.sp.shelf },
  set shelf(v: TileId[]) { this.sp.shelf = v },
  get collapsed() { return this.sp.collapsed },
  get expanded() { return this.sp.expanded },
  set expanded(v: TileId | null) { this.sp.expanded = v },
  get active() { return this.sp.active },
  set active(v: TileId | null) { this.sp.active = v },
  get mru() { return this.sp.mru },
  set mru(v: TileId[]) { this.sp.mru = v },
  get pinned() { return this.sp.pinned },
  set pinned(v: TileId | null) { this.sp.pinned = v },
  get revealed() { return this.sp.revealed },
  set revealed(v: TileId | null) { this.sp.revealed = v },
  get selected() { return this.sp.selected },
}
spacesReady = true

// Run fn with ops acting on another space (e.g. CLI call from a terminal in a background tab).
export function withSpace<T>(spaceId: string, fn: () => T): T {
  const prev = S.current
  const prevVisible = S.visible
  S.current = spaceId
  try {
    return fn()
  } finally {
    // If fn switched tabs, ops now belong to the newly visible space. A space fn dropped (emptied
    // tab) can't be restored: the visible one then.
    S.current = S.visible !== prevVisible || !S.spaces.some((x) => x.id === prev) ? S.visible : prev
  }
}

export function spaceOf(id: TileId): Space | null {
  return S.spaces.find((x) => (x.tree && contains(x.tree, id)) || x.floats.some((f) => f.id === id) || x.shelf.includes(id)) ?? null
}

export const newId = () => randomId('t', (id) => S.tiles.has(id))

export type Location = 'slotted' | 'floating' | 'shelved'
// Where a tile sits within its own space.
export function location(id: TileId): Location | null {
  const sp = spaceOf(id)
  if (!sp) return null
  if (sp.shelf.includes(id)) return 'shelved'
  if (sp.floats.some((f) => f.id === id)) return 'floating'
  return 'slotted'
}

// A slotted tile under an expanded one in its own space (LAYOUT.md "Expand"): not shown, never
// focused or activated.
export function hidden(id: TileId): boolean {
  const sp = spaceOf(id)
  return !!sp?.expanded && sp.expanded !== id && contains(sp.tree, id)
}

// Collapsed as drawn: an expanded tile shows full size, its collapse kept for after.
export const shownCollapsed = (id: TileId) => S.collapsed.has(id) && S.expanded !== id

export function boardRect(): Rect {
  const W = window.innerWidth
  const H = window.innerHeight
  const top = Math.max(TOP, PAD)
  const left = Math.max(LEFT, PAD)
  return { x: left, y: top, w: W - left - Math.max(RIGHT, PAD), h: H - top - Math.max(BOTTOM, PAD) }
}

// Layout options the board renders with (render.ts); drop previews and group insertion use the same.
export const layoutOpts = () => ({ gap: GAP, bar: TITLE, collapsed: S.collapsed })

// The shelf strip in its bar (its DOM box): what reveals open next to.
export function shelfRect(): Rect {
  const r = document.getElementById('shelf')!.getBoundingClientRect()
  return { x: r.x, y: r.y, w: r.width, h: r.height }
}

// Size of a shelved tile's reveal; independent of item position so pty size stays stable.
export function revealSize() {
  const b = boardRect()
  return { w: Math.round(b.w * REVEAL.w), h: Math.round(b.h * REVEAL.h) }
}

export function getTile(id: TileId | undefined | null): Tile {
  const t = id ? S.tiles.get(id) : undefined
  if (!t) throw new Error(`no such tile: ${id}`)
  return t
}

export function debug(tag: string, ...args: unknown[]) {
  tie.log(tag, ...args)
}
