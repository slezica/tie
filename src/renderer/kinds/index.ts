// Tile kinds. The host (tile.ts) owns the element, title bar, nav bar and error state; a kind
// supplies a Surface for the tile's body. Registry: one KindSpec per kind (how it opens, its
// shelf template). docs/TILES.md.
import type { TileId } from '@core/layout'
import type { Kind } from '../state'
import type { Nav } from '../nav'
import type { Glyph } from '../icons'
import { terminalKind } from './terminal'
import { fileView } from '../fileview'
import { htmlKind } from './html'
import { browserKind } from '../guest'
import type { FindDir } from '@core/find'

export interface OpenOpts {
  title?: string // custom title ('' = automatic)
  icon?: string // custom icon (user text; '' = automatic)
  cwd?: string // the tile's cwd (DIRECTORIES.md); absent: its context tile's (ops `openTile`)
  root?: string // frame root (`tie add --root`): file kinds (must hold the file; else the rule, DIRECTORIES.md), probe (any; absent: its cwd)
  cmd?: string
  path?: string // file to view (kinds that open 'file')
  url?: string // page to load (kinds that open 'url': http(s), checked by the kind)
  hash?: string // anchor to show first (#part)
  id?: TileId // dev builds: the id to use (harness, `tie add --id`); checked by the driver
}

// What the host offers a kind.
export interface Host {
  id: TileId
  body: HTMLElement // the kind's area; sized by the host
  alive(): boolean // still open: async work re-checks before touching the tile
  changed(): void // automatic title / icon / navigation changed
  cwd(): string // the tile's cwd
  setCwd(dir: string): void // the tile's cwd changed (terminal: the shell's `cd`, polled)
  activity(): void // new output (marks shelved tiles)
  exit(code: number): void // content ended: status shown in the title bar
  error(message: string): void // failed to start: message replaces the content
  close(): void
  hint(text: string | null): void // link strip at the tile's bottom-left (hovered link's real target); null hides
  found(r: FindResult): void // results of the kind's search (Surface.find): the search box's counter
}

export interface Surface {
  mount(): Promise<void> // element placed and sized: start the content
  resize(): void // body size changed
  dispose(): void
  focus(): boolean // keys to this tile; false if it can't take them yet
  title(): string // automatic title
  tip?(): string // title tooltip (e.g. full path when the title is its basename)
  shortTitle?(): string // short title (shelf labels, list form): file kinds, html: the filename; browser: the path; absent or '': the title
  icon(): Glyph // automatic icon (built-in glyph; custom icons are the host's)
  cwdNow?(): Promise<string | undefined> // fresh cwd read (terminal: the shell's, `lsof`), for tiles opened from this one
  paste?(text: string): void
  drop?(data: DataTransfer): void
  appearance?(): void // theme / font settings changed
  info?(): Record<string, unknown> // extra fields for `tie list --json`
  nav?: Nav // navigates: the host shows the nav bar (nav.ts); keys cmd+[ / ] / R / L
  zoom?(dir: 1 | -1 | 0): void // page zoom (html, browser): cmd+= / cmd+- / cmd+0 (`@core/zoom` steps); shown as a pill
  find?: Find // searches its content: the tile's search box (cmd+F, renderer/find.ts)
  pills?: Pill[] // states the kind shows in its title bar (html: "Scripts blocked"; file kinds: "Missing"); toggles if they have one
  busy?(): Promise<Busy | null> // running something closing would kill (terminals); null = idle. Asked at close / quit time
  unload?(): Promise<boolean> // may the content go? (browser: the page's beforeunload, the user asked); false = keep the tile
}

// Search in a tile (docs/TILES.md "Find"). The host's box drives it; results come back through
// `Host.found` (asynchronously for frames and guests). While a query is set (until `clear`), the
// kind re-runs it when its content changes (dir `refresh`: recount, no scroll) and reports again.
export interface Find {
  search(query: string, dir: FindDir): void // query non-empty, one line (`@core/find` cleanQuery); smart case
  clear(): void // box dismissed (or query emptied): highlights gone, nothing re-runs
  state?(): Record<string, unknown> // harness (`tie state` find): the kind's view of it
}
export interface FindResult {
  current: number // 1-based, 0 = none
  total: number // capped (`FIND_LIMIT`, terminal 1000): the counter shows "N+"
  limit?: number // the cap if not FIND_LIMIT
}

// What a busy tile is running: a name for dialogs, null if unknown (e.g. a background job).
export interface Busy {
  what: string | null
}

// Title-bar pill: a labelled state of the tile, a toggle if it has one (tile.ts renders them, keyed
// by index: the list is fixed per surface; `changed()` refreshes them).
export interface Pill {
  label(): string // '' = hidden
  title(): string // tooltip
  on(): boolean // highlighted
  toggle?(): void // clickable
  color?: PillColor // text + border; default muted
  gravity?: 'left' | 'right' // left: after the title; right (default): before the buttons
}
export type PillColor = 'muted' | 'accent' | 'red' | 'green' | 'yellow' // theme tokens (style.css)

export type KindFactory = (host: Host, opts: OpenOpts) => Surface

export interface KindSpec {
  kind: Kind
  factory: KindFactory
  // How it opens: 'bare' (tie add <kind>, its template), 'file' (with a path only: tie add
  // <path>, drops, the file template), 'url' (an optional URL: tie add <url>, tie add <kind>
  // [url], its template). `cmd+D` on a kind that isn't 'bare' splits a terminal.
  opens: 'bare' | 'file' | 'url'
}

// Shelf templates (decision 2026-10-17): a terminal; a file (picker: any file, its kind decided as
// for tie add: extension, else content); a browser (empty, location focused). Not one per kind.
export interface Template {
  id: 'terminal' | 'file' | 'browser'
  label: string
  icon: Glyph
}
export const TEMPLATES: readonly Template[] = [
  { id: 'terminal', label: 'terminal', icon: 'terminal' },
  { id: 'file', label: 'file', icon: 'folder' },
  { id: 'browser', label: 'browser', icon: 'browser' },
]

const KINDS = new Map<string, KindSpec>()

// Dev builds add the harness probe (boot).
export function registerKind(spec: KindSpec) {
  KINDS.set(spec.kind, spec)
}

// File kinds: the file view (fileview.ts) + the kind's viewer (src/viewers/<kind>.ts). One line each.
// `zoom`: page zoom keys; `find`: the search box (the viewer searches: src/viewers/find.ts).
const fileKind = (kind: Kind, icon: Glyph, o: { zoom?: boolean; find?: boolean } = {}): KindSpec => ({ kind, factory: (host, opts) => fileView(host, opts, { kind, icon, ...o }), opens: 'file' })

registerKind({ kind: 'terminal', factory: terminalKind, opens: 'bare' })
registerKind(fileKind('markdown', 'markdown', { zoom: true, find: true })) // docs/MARKDOWN.md
registerKind(fileKind('text', 'text', { zoom: true, find: true })) // docs/VIEWERS.md
registerKind(fileKind('image', 'image'))
registerKind(fileKind('hex', 'hex'))
registerKind({ kind: 'html', factory: htmlKind, opens: 'file' }) // docs/VIEWERS.md
registerKind({ kind: 'browser', factory: browserKind, opens: 'url' }) // docs/BROWSER.md

export const kindSpec = (kind: string): KindSpec | undefined => KINDS.get(kind)
export const needsFile = (kind: string) => kindSpec(kind)?.opens === 'file'
