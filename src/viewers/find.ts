// Find in a document (K2, K4): the viewers' search (markdown, text: runtime.ts) and the html
// bootstrap's (html documents). The host's box posts the query (`tie:find`), this searches the
// rendered text and answers with numbers only (`found`: current, total). Highlights: the CSS Custom
// Highlight API (ranges painted by the browser, no DOM mutation: safe beside live updates' keyed
// diff and a page's own DOM). Rules (smart case, picking, the scroll rule D1): @core/find.
// docs/TILES.md "Find".
// SECURITY: the query only arrives from the host (this tile's own port); nothing here sends text back.
import { findAll, pickMatch, findScroll, FIND_DIRS, FIND_LIMIT, MAX_QUERY, type FindDir } from '../core/find'

export interface FindOpts {
  root(): Element | null // what is searched
  report(r: { verb: 'found'; id: number; current: number; total: number }): void
  insetLeft?(): number // px covered on the left (text: the sticky gutter): a match under it isn't visible
}

export interface DocFind {
  onMessage(m: { type?: unknown; [k: string]: unknown }): boolean // a find message: handled (true)
  refresh(): void // the document changed (live update, new page): search again, no scroll (U5)
  state(): { query: string; current: number; total: number; scrolls: number } // harness
}

// Elements whose text never runs into a neighbour's: a match can't span two of them.
const BLOCKS = new Set(['ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BODY', 'BR', 'CAPTION', 'DD', 'DETAILS', 'DIALOG', 'DIV', 'DL', 'DT', 'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'HTML', 'LI', 'MAIN', 'NAV', 'OL', 'OPTION', 'P', 'PRE', 'SECTION', 'SELECT', 'SUMMARY', 'TABLE', 'TBODY', 'TD', 'TEXTAREA', 'TFOOT', 'TH', 'THEAD', 'TR', 'UL', 'text', 'svg'])

const MATCHES = 'tie-find'
const CURRENT = 'tie-find-current'
// Highlight colors: rules on ::highlight(tie-find) / ::highlight(tie-find-current), supplied by the
// caller (viewers: the theme's; html pages: Chromium's own find colors).
export const highlightCss = (match: string, current: string) => `::highlight(${MATCHES}) { background-color: ${match}; }\n::highlight(${CURRENT}) { ${current} }`

interface Index {
  nodes: Text[]
  starts: number[] // offset of each node in `text`
  text: string // the nodes' text; blocks apart joined by "\n" (never in a query)
}

export function createFind(o: FindOpts): DocFind {
  let query = ''
  let id = 0
  let index: Index | null = null
  let matches: number[] = [] // start offsets in index.text
  let ranges: Range[] = []
  let current = -1
  let curTop: number | null = null // document y of the current match (anchor after a rebuild)
  let scrolls = 0

  const build = (): Index => {
    const nodes: Text[] = []
    const starts: number[] = []
    let text = ''
    const root = o.root()
    if (!root) return { nodes, starts, text }
    const seen = new Map<Element, boolean>()
    const visible = (el: Element | null): boolean => {
      if (!el) return false
      let v = seen.get(el)
      if (v === undefined) seen.set(el, (v = el.checkVisibility({ visibilityProperty: true } as CheckVisibilityOptions)))
      return v
    }
    const blockOf = (el: Element | null) => {
      for (let e = el; e && e !== root; e = e.parentElement) if (BLOCKS.has(e.tagName)) return e
      return root
    }
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    let last: Element | null = null
    for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
      if (!n.data || !visible(n.parentElement)) continue
      const b = blockOf(n.parentElement)
      if (last && b !== last) text += '\n'
      last = b
      nodes.push(n)
      starts.push(text.length)
      text += n.data
    }
    return { nodes, starts, text }
  }

  // Last node index with starts[i] <= at (strict: < at, for a range end).
  const nodeAt = (ix: Index, at: number, strict: boolean) => {
    let lo = 0
    let hi = ix.starts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (strict ? ix.starts[mid] < at : ix.starts[mid] <= at) lo = mid
      else hi = mid - 1
    }
    return lo
  }
  const rangeOf = (ix: Index, start: number, end: number) => {
    const a = nodeAt(ix, start, false)
    const b = nodeAt(ix, end, true)
    const r = new Range()
    r.setStart(ix.nodes[a], start - ix.starts[a])
    r.setEnd(ix.nodes[b], end - ix.starts[b])
    return r
  }

  const paint = () => {
    CSS.highlights.set(MATCHES, new Highlight(...ranges))
    const h = new Highlight(...(current >= 0 ? [ranges[current]] : []))
    h.priority = 1
    CSS.highlights.set(CURRENT, h)
  }
  const clear = () => {
    query = ''
    index = null
    matches = []
    ranges = []
    current = -1
    curTop = null
    CSS.highlights.delete(MATCHES)
    CSS.highlights.delete(CURRENT)
  }

  // Index of the first match not above the view's top (rects in document order: binary search).
  const firstInView = () => {
    let lo = 0
    let hi = ranges.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (ranges[mid].getBoundingClientRect().bottom > 0) hi = mid
      else lo = mid + 1
    }
    return lo
  }
  const firstBelow = (y: number) => {
    let lo = 0
    let hi = ranges.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (ranges[mid].getBoundingClientRect().top + scrollY >= y - 1) hi = mid
      else lo = mid + 1
    }
    return lo
  }

  const run = (q: string, dir: FindDir) => {
    const prevStart = current >= 0 && index ? matches[current] : null
    const rebuilt = !index || dir === 'refresh'
    if (rebuilt) index = build()
    const ix = index!
    const changed = q !== query || rebuilt
    query = q
    if (changed) {
      matches = findAll(ix.text, q, FIND_LIMIT)
      ranges = matches.map((m) => rangeOf(ix, m, m + q.length))
    }
    // The anchor (first / refresh): the current match (by offset while the text is the same, by
    // position after a rebuild), else the view's top.
    let after = ranges.length
    if (dir === 'first' || dir === 'refresh' || current < 0) {
      if (!rebuilt && prevStart !== null) after = matches.findIndex((m) => m >= prevStart)
      else if (rebuilt && curTop !== null) after = firstBelow(curTop)
      else after = firstInView()
      if (after < 0) after = ranges.length
    }
    current = pickMatch(ranges.length, changed && dir !== 'next' && dir !== 'prev' ? -1 : current, dir, after)
    paint()
    if (current >= 0) {
      const r = ranges[current].getBoundingClientRect()
      curTop = r.top + scrollY
      const left = o.insetLeft?.() ?? 0
      const y = findScroll(r.top + scrollY, r.bottom + scrollY, { y: scrollY, h: innerHeight, max: document.documentElement.scrollHeight - innerHeight }, dir)
      const inX = r.left >= left && r.right <= innerWidth
      const x = dir === 'refresh' || inX ? null : Math.max(0, Math.round(scrollX + r.left - left - (innerWidth - left) / 3))
      if (y !== null || x !== null) {
        scrolls++
        scrollTo({ top: y ?? scrollY, left: x ?? scrollX, behavior: 'instant' })
      }
    } else curTop = null
    o.report({ verb: 'found', id, current: current + 1, total: ranges.length })
  }

  return {
    // SECURITY: host messages over this tile's port; checked anyway (shape, sizes).
    onMessage: (m) => {
      if (m.type === 'tie:find-clear') return clear(), true
      if (m.type !== 'tie:find') return false
      const { query: q, dir, id: n } = m
      if (typeof q !== 'string' || !q || q.length > MAX_QUERY || !FIND_DIRS.includes(dir as FindDir) || !Number.isSafeInteger(n) || (n as number) < 0) return true
      id = n as number
      run(q, dir as FindDir)
      return true
    },
    refresh: () => {
      if (!query) return
      index = null
      run(query, 'refresh')
    },
    state: () => ({ query, current: current + 1, total: ranges.length, scrolls }),
  }
}
