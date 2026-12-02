// Search box (docs/TILES.md "Find"): one per tile, owned by the tile host, in the UI realm, over the
// top-right of the tile's body. The kind searches (Surface.find: terminal addon, viewer frames, html
// bootstrap, browser findInPage) and reports back (Host.found → the counter). Keys: cmd+F (action
// `find`) opens it or takes the focus back to it; in the box Enter = next, Shift+Enter = previous
// (both wrap), Esc dismisses (only while the box has focus), cmd+F selects the query.
// Record: journal/2026-12-01-tile-search.md (U*, A*).
import { S, debug, shownCollapsed, type Tile } from './state'
import type { TileId } from '@core/layout'
import { ICON } from './icons'
import { refocus } from './ops'
import { cleanQuery, findCounter, type FindDir } from '@core/find'
import type { FindResult } from './kinds'

interface Box {
  el: HTMLElement
  input: HTMLInputElement
  count: HTMLElement
  open: boolean
  query: string // last query searched (kept after dismiss: U6)
  result: FindResult | null // last results, while open
}

const boxes = new Map<TileId, Box>()

function create(t: Tile): Box {
  const el = document.createElement('div')
  el.className = 'find'
  el.hidden = true
  el.innerHTML = `
    <input class="find-input" spellcheck="false" autocomplete="off" placeholder="Find" />
    <span class="find-count"></span>
    <button class="find-btn" data-find="prev" tabindex="-1" title="Previous match (⇧↩)">${ICON.up}</button>
    <button class="find-btn" data-find="next" tabindex="-1" title="Next match (↩)">${ICON.down}</button>
    <button class="find-btn" data-find="close" tabindex="-1" title="Close (Esc)">${ICON.close}</button>
  `
  t.body.appendChild(el)
  const b: Box = { el, input: el.querySelector('.find-input')!, count: el.querySelector('.find-count')!, open: false, query: '', result: null }
  b.input.addEventListener('input', () => search(t, b, 'first'))
  b.input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault()
      return search(t, b, e.shiftKey ? 'prev' : 'next')
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation() // the box's Esc only (no shelf selection clear behind it)
      return closeFind(t, { focus: true })
    }
    // cmd+F with the box focused: main passes it (a text field holds the keys, INPUT.md): select the
    // query again (U7).
    if (e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'f') {
      e.preventDefault()
      b.input.select()
    }
  })
  // Buttons never take the focus (it stays in the box, or the content).
  el.addEventListener('mousedown', (e) => (e.target as Element).closest('.find-btn') && e.preventDefault())
  el.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLElement>('.find-btn')?.dataset.find
    if (a === 'close') closeFind(t, { focus: true })
    else if (a === 'prev' || a === 'next') search(t, b, a)
  })
  boxes.set(t.id, b)
  return b
}

// The box's query → the kind. Empty: highlights cleared, no counter.
function search(t: Tile, b: Box, dir: FindDir) {
  const find = t.surface.find
  if (!find || !b.open) return
  const q = cleanQuery(b.input.value)
  if (dir !== 'first' && !q) return
  b.query = q
  if (!q) {
    find.clear()
    b.result = null
    return showCount(b)
  }
  debug('find', dir, t.id)
  find.search(q, dir)
}

function showCount(b: Box) {
  const r = b.result
  b.count.textContent = r && b.query ? findCounter(r.current, r.total, r.limit) : ''
  b.el.classList.toggle('none', !!r && !!b.query && r.total === 0)
}

// Action `find` on the active tile. Kinds without search (image, hex, probe), a failed or collapsed
// tile: nothing (U9). Closed: opens with the last query selected (U6) and searches it again; open:
// the focus back to the box, query selected (U7). The selection in the tile is ignored (U8).
export function openFind(t: Tile) {
  if (!t.surface.find || t.error || shownCollapsed(t.id)) return
  const b = boxes.get(t.id) ?? create(t)
  if (!b.open) {
    b.open = true
    b.el.hidden = false
    b.input.value = b.query
    b.result = null
    showCount(b)
    if (b.query) search(t, b, 'first')
  }
  b.input.focus()
  b.input.select()
}

// Dismiss (Esc in the box, its ×): highlights cleared (Surface.find.clear), the query kept for the
// next open; `focus`: keys back to the active tile (U3). Tile failed: closed without the focus.
export function closeFind(t: Tile, o: { focus?: boolean } = {}) {
  const b = boxes.get(t.id)
  if (!b?.open) return
  b.open = false
  b.el.hidden = true
  b.result = null
  t.surface.find?.clear()
  if (o.focus) refocus()
}

// Host.found: the kind's results (ignored once dismissed: a late answer to an earlier search).
export function findFound(t: Tile, r: FindResult) {
  const b = boxes.get(t.id)
  if (!b?.open) return
  b.result = r
  showCount(b)
}

export function disposeFind(id: TileId) {
  boxes.delete(id)
}

// Harness (`tie state` find, dev builds): per tile with a box: open, query, counter, the kind's view.
export function findInfo() {
  const out: Record<string, unknown> = {}
  for (const [id, b] of boxes) {
    const t = S.tiles.get(id)
    out[id] = { open: b.open, query: b.query, focused: document.activeElement === b.input, counter: b.count.textContent, result: b.result, kind: t?.surface.find?.state?.() ?? null }
  }
  return out
}
