// Terminal kind: xterm in the tile body, wired to a pty in main. docs/TERMINALS.md.
// The one trusted kind: renders in the UI realm (content kinds get a sandboxed frame).
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon, type ISearchOptions } from '@xterm/addon-search'
import { SHELLS } from '../icons'
import { tie, debug } from '../state'
import { termOptions } from '../appearance'
import { activate } from '../ops'
import { pasteInto } from '../paste'
import { openExternal } from '../external'
import { prefs } from '../prefs'
import { prettyDir, tildePath } from '../tabs'
import { shellQuote } from '@core/paste'
import { caseSensitive, findScroll, type FindDir } from '@core/find'
import { hexRgb, mix, rgbHex } from '@core/contrast'
import type { Busy, Find, Host, OpenOpts, Surface } from '.'

// Per-terminal state, reached by pty id (events from main).
interface Term {
  host: Host
  term: Terminal
  fit: FitAddon
  pty: number | null // = pid
  ptySize?: { cols: number; rows: number } // last size sent to the pty
  oscTitle?: string // title escape
  proc?: string // foreground process (polled)
  cmd?: string // `--cmd`: run instead of an interactive shell
  exited?: boolean // pty exited
  search: SearchAddon
  query: string // search box query while set ('' = none: the addon's results are ignored)
  match: Sel | null // the selection the last search made (the current match)
}
type Sel = { start: { x: number; y: number }; end: { x: number; y: number } }

const byPty = new Map<number, Term>()

// SECURITY: terminal output is untrusted, and OSC 8 links can hide any URL behind any text.
// xterm's default handler (confirm + window.open) would load it in-app. Here: hover shows the real
// URL in the tile's link strip (UI realm), only cmd-click opens it, after the user confirms
// (external.ts), and only via main's openExternal (http(s) only). Non-http schemes pass xterm
// (allowNonHttpProtocols) so the strip can show them as blocked.
const webUrl = (uri: string) => /^https?:\/\//i.test(uri)
const linkHandler = (host: Host) => ({
  allowNonHttpProtocols: true,
  activate: (e: MouseEvent, uri: string) => {
    if (e.metaKey && webUrl(uri)) void openExternal(uri, `Terminal ${host.id}`)
  },
  hover: (_e: MouseEvent, uri: string) => host.hint(webUrl(uri) ? `⌘-click to open ${uri}` : `Blocked link: ${uri}`),
  leave: () => host.hint(null),
})

export function terminalKind(host: Host, opts: OpenOpts): Surface {
  const term = new Terminal({
    ...termOptions(),
    cursorBlink: true,
    scrollback: 5000,
    macOptionIsMeta: true,
    macOptionClickForcesSelection: true,
    allowProposedApi: true,
    linkHandler: linkHandler(host),
  })
  const fit = new FitAddon()
  term.loadAddon(fit)
  // Search (K1): @xterm/addon-search (matches across wrapped lines, wide chars; decorations; re-runs
  // itself 200 ms after output or a resize while a query is set: U5). Counts up to SEARCH_LIMIT.
  const search = new SearchAddon({ highlightLimit: SEARCH_LIMIT })
  term.loadAddon(search)
  const t: Term = { host, term, fit, pty: null, cmd: opts.cmd, search, query: '', match: null }
  search.onDidChangeResults((r) => {
    if (!t.query) return
    t.match = term.getSelectionPosition() ?? null
    host.found({ current: r.resultIndex + 1, total: r.resultCount, limit: SEARCH_LIMIT })
  })
  term.onTitleChange((title) => {
    t.oscTitle = title
    host.changed()
  })

  return {
    mount: () => start(t),
    resize: () => fitTerm(t),
    dispose: () => {
      if (t.pty !== null) {
        tie.pty.kill(t.pty)
        byPty.delete(t.pty)
      }
      term.dispose()
    },
    focus: () => {
      if (!term.element) return false
      term.focus()
      return true
    },
    title: () => {
      if (prefs.terminalTitle === 'directory') return prettyDir(host.cwd())
      if (prefs.terminalTitle === 'auto' && t.oscTitle) return t.oscTitle
      if (t.cmd) return t.cmd
      return t.proc || 'terminal'
    },
    tip: () => (prefs.terminalTitle === 'directory' ? tildePath(host.cwd()) : ''),
    icon: () => 'terminal', // same for every program (no per-program icons)
    // Where the shell is right now (fresh read, not the 2 s poll).
    cwdNow: async () => (t.pty !== null && !t.exited ? ((await tie.pty.cwd(t.pty)) ?? undefined) : undefined),
    appearance: () => {
      const o = termOptions()
      term.options.theme = o.theme
      term.options.lineHeight = o.lineHeight
      term.options.fontFamily = o.fontFamily
      term.options.fontSize = o.fontSize
      term.options.letterSpacing = o.letterSpacing
      if (term.element) fitTerm(t) // cell size changed
      if (t.query) termFind(t).search(t.query, 'refresh') // highlight colors from the new theme
    },
    // SECURITY: pastes and drops reach the pty only through the paste guards (paste.ts).
    paste: (text) => paste(t, text),
    drop: (data) => {
      const text = dropText(data)
      if (!text) return
      activate(host.id)
      paste(t, text)
    },
    info: () => ({ term: { cols: term.cols, rows: term.rows, pty: t.ptySize ?? null, pid: t.pty } }), // pty vs cols/rows mismatch = sizing bug
    busy: () => busy(t),
    find: termFind(t),
  }
}

// Search (docs/TERMINALS.md "Search"). The addon selects the current match and scrolls it to the
// middle when it is outside the view; then the view is set by the shared rule (D1b): it stays where
// it was when the match was fully visible there, else the match goes to 1/3 of the rows (next) or
// 2/3 (previous).
const SEARCH_LIMIT = 1000 // the addon's highlight limit; the counter shows "N/1000+"
const sameSel = (a: Sel | null | undefined, b: Sel | null | undefined) => !!a && !!b && a.start.x === b.start.x && a.start.y === b.start.y && a.end.x === b.end.x && a.end.y === b.end.y
const before = (a: { x: number; y: number }, b: { x: number; y: number }) => a.y < b.y || (a.y === b.y && a.x < b.x)

function searchOptions(t: Term): ISearchOptions {
  const th = termOptions().theme ?? {}
  const bg = hexRgb(th.background ?? '#000000')
  const y = hexRgb(th.yellow ?? '#ffcc00')
  const at = (p: number) => rgbHex(mix(y, bg, p)) // #RRGGBB (the addon's format)
  return {
    caseSensitive: caseSensitive(t.query), // smart case (U4)
    decorations: { matchBackground: at(0.3), activeMatchBackground: at(0.6), activeMatchBorder: rgbHex(y), matchOverviewRuler: rgbHex(y), activeMatchColorOverviewRuler: rgbHex(y) },
  }
}

function termFind(t: Term): Find {
  const { term, search } = t
  const run = (q: string, dir: FindDir) => {
    const buf = term.buffer.active
    const view = buf.viewportY
    t.query = q
    const opts = searchOptions(t)
    if (dir === 'next') search.findNext(q, opts)
    else if (dir === 'prev') search.findPrevious(q, opts)
    else {
      // first / refresh: at or after the anchor (the current match, kept while it still matches;
      // else the view's top: a selection of the user's own is ignored, U8), else the closest before.
      const mine = sameSel(term.getSelectionPosition(), t.match)
      const anchor = mine ? t.match!.start : { x: 0, y: view }
      if (!mine) term.select(0, view, 1)
      search.findNext(q, { ...opts, incremental: true })
      const sel = term.getSelectionPosition()
      if (sel && before(sel.start, anchor)) {
        term.select(anchor.x, anchor.y, 1)
        search.findPrevious(q, opts)
      }
    }
    const sel = term.getSelectionPosition()
    t.match = sel ?? null
    if (!sel) return term.scrollToLine(view)
    const y = findScroll(sel.start.y, sel.end.y + 1, { y: view, h: term.rows, max: buf.baseY }, dir)
    term.scrollToLine(y ?? view)
  }
  return {
    search: run,
    clear: () => {
      t.query = ''
      search.clearDecorations()
      if (sameSel(term.getSelectionPosition(), t.match)) term.clearSelection()
      t.match = null
    },
    state: () => {
      const b = term.buffer.active
      return { viewportY: b.viewportY, baseY: b.baseY, rows: term.rows, match: t.match, highlights: t.host.body.querySelectorAll('.xterm-find-result-decoration').length }
    },
  }
}

// Busy (TERMINALS.md "Busy"), asked of main now: `--cmd` alive, or the shell has child processes.
// What: the command, else the foreground program unless it's the shell (background job: unknown).
async function busy(t: Term): Promise<Busy | null> {
  if (t.pty === null || t.exited) return null
  const r = (await tie.pty.busy([t.pty]).catch(() => ({}) as Record<number, undefined>))[t.pty]
  if (!r?.busy || t.exited) return null
  return { what: t.cmd ?? (r.proc && !SHELLS.has(r.proc) ? r.proc : null) }
}

// Open xterm into the body and start the pty (the element has a size by now).
async function start(t: Term) {
  const { host, term } = t
  term.open(host.body)
  fixWidthCache(term)
  fixLinkCache(term)
  t.fit.fit()
  const { cols, rows } = term
  const res = await tie.pty.spawn({ cmd: t.cmd, cwd: host.cwd(), cols, rows, env: { TIE_TILE: host.id } }).catch((e: Error) => ({ error: e.message }))
  // Closed while spawning: dispose had no pty to kill yet.
  if (!host.alive()) return void (typeof res === 'number' && tie.pty.kill(res))
  if (typeof res !== 'number') return host.error(res.error)
  t.pty = res
  t.ptySize = { cols, rows }
  byPty.set(t.pty, t)
  debug('pty', 'started', host.id, t.pty, cols, rows)
  term.onData((d) => t.pty !== null && tie.pty.write(t.pty, d))
  term.onResize(({ cols, rows }) => {
    if (t.pty === null) return
    tie.pty.resize(t.pty, cols, rows)
    t.ptySize = { cols, rows }
  })
  // xterm may have resized while the pty was spawning (before onResize was hooked).
  if (term.cols !== cols || term.rows !== rows) {
    tie.pty.resize(t.pty, term.cols, term.rows)
    t.ptySize = { cols: term.cols, rows: term.rows }
  }
}

function paste(t: Term, text: string) {
  if (t.pty === null) return
  pasteInto(text, { bracketed: t.term.modes.bracketedPasteMode, alive: t.host.alive, write: (s) => t.term.paste(s) })
}

// SECURITY: dropped file names are untrusted: shell-quoted (shellQuote), then the paste guards.
// Files → quoted paths + space; else the first link; else plain text.
function dropText(dt: DataTransfer): string {
  const files = [...dt.files].map((f) => tie.pathForFile(f)).filter(Boolean)
  const link = dt.getData('text/uri-list').split(/\r?\n/).find((l) => l && !l.startsWith('#'))
  return files.length ? files.map(shellQuote).join(' ') + ' ' : link || dt.getData('text/plain')
}

// xterm 6.0.0 DOM renderer bug (fixed upstream in 6.1, where the width cache uses canvas
// measureText): its width cache measures a glyph as `offsetWidth / 32`, and offsetWidth is an
// integer. 12px Menlo-class fonts: 32 × 7.2 = 230.4 → 230 → 7.1875. The renderer then adds the
// difference to the cell width (7.2) as letter-spacing on every row, so each glyph advances
// 7.2125 px, the text runs `cols × 0.0125` px past its row (`overflow: hidden`: 2.8 px at 225
// cols) and the last column is cut. Measure fractionally instead. Private API (as is the fit
// addon's): if its shape changes this is a no-op, and the `terminal-fit` scenario fails.
// Remove when on xterm ≥ 6.1.
type Renderer = { _widthCache?: WidthCache; handleCharSizeChanged?: () => void }
type WidthCache = { _measure?: unknown; _measureElements?: HTMLElement[] }
function fixWidthCache(term: Terminal) {
  const r = (term as unknown as { _core?: { _renderService?: { _renderer?: { value?: Renderer } } } })._core?._renderService?._renderer?.value
  const proto = r?._widthCache && Object.getPrototypeOf(r._widthCache)
  if (!r || !proto || typeof proto._measure !== 'function' || !r.handleCharSizeChanged) return debug('pty', 'width cache fix: shape changed, skipped')
  proto._measure = function (this: WidthCache, c: string, variant: number) {
    const el = this._measureElements![variant]
    el.textContent = c.repeat(32)
    return el.getBoundingClientRect().width / 32
  }
  r.handleCharSizeChanged() // clears the cache, re-derives the row letter-spacing
}

// xterm 6.0 link cache: the linkifier keeps the links of the line last hovered (`_activeLine`,
// `_activeProviderReplies`) and reuses them when the pointer comes back to that line, even if its
// text changed meanwhile (`clear`, a redraw): hover and cmd-click then act on a link no longer on
// screen. While a link is under the pointer xterm re-reads the line itself (viewport-change
// listener); otherwise forget the line on every write, so the next hover asks afresh. Private API:
// if its shape changes this is a no-op, and the `sec-links` scenario (stale link case) fails.
type Linkifier = { _activeLine?: number; _currentLink?: unknown }
function fixLinkCache(term: Terminal) {
  const l = (term as unknown as { _core?: { linkifier?: Linkifier } })._core?.linkifier
  if (!l || typeof l._activeLine !== 'number') return debug('pty', 'link cache fix: shape changed, skipped')
  term.onWriteParsed(() => {
    if (!l._currentLink) l._activeLine = -1
  })
}

function fitTerm(t: Term) {
  const body = t.host.body
  if (body.clientWidth < 10 || body.clientHeight < 10) return // collapsed/hidden
  const d = t.fit.proposeDimensions()
  if (d && (d.cols !== t.term.cols || d.rows !== t.term.rows)) t.fit.fit()
}

// pty events from main, routed by pty id. Shell tiles close when the shell dies; --cmd tiles stay
// to show the exit status.
export function initTerminals() {
  tie.pty.onData((pid, data) => {
    const t = byPty.get(pid)
    if (!t) return
    t.term.write(data)
    t.host.activity()
  })
  tie.pty.onExit((pid, code) => {
    const t = byPty.get(pid)
    if (!t) return
    t.exited = true
    t.term.write(`\r\n\x1b[90m[process exited with code ${code}]\x1b[0m`)
    t.host.exit(code)
    if (!t.cmd) t.host.close()
  })
  tie.pty.onCwd((pid, cwd) => {
    const t = byPty.get(pid)
    if (!t) return
    t.host.setCwd(cwd)
  })
  tie.pty.onProcess((pid, name) => {
    const t = byPty.get(pid)
    if (!t) return
    t.proc = name
    t.host.changed()
  })
}
