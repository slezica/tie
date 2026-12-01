// Find in tiles (docs/TILES.md "Find"): the rules every searching kind shares. Pure, unit-tested;
// used by the tile host (renderer/find.ts), the viewers and the html bootstrap (bundled into their
// IIFEs: no imports beyond core), the terminal kind.

// What a search asks for. `first`: typing, reopening: the first match at or after the anchor (the
// current match, else the view's top); none after it: the closest one before. `next` / `prev`:
// Enter / Shift+Enter, wrapping around. `refresh`: the content changed (U5): recount and highlight,
// keep the current match where it was, never scroll.
export type FindDir = 'first' | 'next' | 'prev' | 'refresh'
export const FIND_DIRS: readonly FindDir[] = ['first', 'next', 'prev', 'refresh']

export const MAX_QUERY = 1000 // characters; longer queries are cut (host) and refused (viewers)
export const FIND_LIMIT = 10_000 // matches counted and highlighted in a document; more: "N+"

// Lowercase, same length (index-aligned with `s`): toLowerCase, else per code unit.
export function lower(s: string): string {
  const l = s.toLowerCase()
  if (l.length === s.length) return l
  let out = ''
  for (const c of s) {
    const x = c.toLowerCase()
    out += x.length === c.length ? x : c
  }
  return out
}

// Smart case (U4, as the picker): an upper-case letter in the query = case-sensitive.
export const caseSensitive = (query: string): boolean => /\p{Lu}/u.test(query)

// The query as searched: one line (newlines never match: block boundaries are newlines), capped.
export const cleanQuery = (q: string): string => q.replace(/[\r\n]+/g, ' ').slice(0, MAX_QUERY)

// Start offsets of the query in `text` (non-overlapping, left to right), smart case, at most `limit`.
export function findAll(text: string, query: string, limit = FIND_LIMIT): number[] {
  const out: number[] = []
  if (!query) return out
  const cs = caseSensitive(query)
  const hay = cs ? text : lower(text)
  const q = cs ? query : lower(query)
  for (let i = hay.indexOf(q); i >= 0 && out.length < limit; i = hay.indexOf(q, i + q.length)) out.push(i)
  return out
}

// The new current match among `n` (document order). `current`: index now (-1 = none). `after`: index
// of the first match at or after the anchor (n if none).
export function pickMatch(n: number, current: number, dir: FindDir, after: number): number {
  if (n <= 0) return -1
  const at = Math.max(0, Math.min(after, n))
  const has = current >= 0 && current < n
  if (dir === 'next') return has ? (current + 1) % n : at < n ? at : 0
  if (dir === 'prev') return has ? (current - 1 + n) % n : at > 0 ? at - 1 : n - 1
  return at < n ? at : n - 1 // first, refresh: at or after the anchor, else the closest before
}

// D1: where the view goes for a match (`top` / `bottom` in document units: px, terminal rows) in a view
// at `y` of height `h`, scrollable to `max`. Fully visible: null (D1d, the view stays). Else its top
// at 1/3 of the view going forward (context before it), 2/3 going back, clamped. `refresh`: never.
export function findScroll(top: number, bottom: number, view: { y: number; h: number; max: number }, dir: FindDir): number | null {
  if (dir === 'refresh') return null
  if (top >= view.y && bottom <= view.y + view.h) return null
  const y = Math.round(top - (view.h * (dir === 'prev' ? 2 : 1)) / 3)
  return Math.max(0, Math.min(Math.max(0, view.max), y))
}

// Counter text (U1): "3/17"; no current match: "0/17" ("0/0": none); capped counts: "10000+".
export function findCounter(current: number, total: number, limit = FIND_LIMIT): string {
  return `${current > 0 ? current : 0}/${total >= limit ? `${limit}+` : total}`
}
