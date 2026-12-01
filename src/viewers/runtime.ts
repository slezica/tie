// Viewer runtime: what every Tie viewer (markdown, text, image, hex) runs in its content
// frame (sandboxed, opaque origin, strict CSP). Handshake with the host (one MessagePort per
// document), watchdog pong, theme (CSS custom properties via CSSOM: the CSP blocks style
// attributes), message dispatch, anchors, link clicks → requests (from the click handler only:
// the host also requires frame focus), scroll keys, and the guards (nothing navigates). A viewer
// supplies only its pipeline. Harness view: window.viewer (also window[name]). docs/TILES.md
// "Viewers".

import { createFind, highlightCss, type DocFind } from './find'

// The page's nonce (script tag): styles and scripts added later carry it (CSP).
export const NONCE = (document.currentScript as HTMLScriptElement | null)?.nonce ?? ''

export interface Theme {
  vars: Record<string, string>
  dark: boolean
}

export type Message = { type: string; [k: string]: unknown }

export interface ViewerSpec {
  name: string // harness global (window[name])
  onMessage(m: Message): void // kind messages (doc, ...); runtime ones are handled here
  onTheme?(t: Theme): void // after the vars are set
  anchor?(id: string): Element | null // in-page target of #id (decoded)
  links?: boolean // <a> clicks → followLink requests (else clicks on links do nothing)
  keys?: Record<string, () => void> // plain keys (no modifiers), frame focused
  find?: { root(): Element | null; insetLeft?(): number } // searchable (the tile's search box, find.ts): what, and a left area covering text
}

export interface ViewerState {
  name: string
  port: MessagePort | null
  theme: Theme
}

// A <style> carrying the page nonce (works under nonce and 'unsafe-inline' style policies alike).
export function style(css: string) {
  const s = document.createElement('style')
  s.nonce = NONCE
  s.textContent = css
  document.head.append(s)
}

// Shared base: colors from the theme, selection, focus. Secondary colors: --muted (text to read),
// --subtle (gutters, offsets), --faint (decorative); shares fixed for dark themes, sent by the host
// for light ones (contrast floors, @core/contrast).
style(`
:root {
  --muted: color-mix(in srgb, var(--fg) var(--muted-mix, 62%), var(--bg));
  --subtle: color-mix(in srgb, var(--fg) var(--subtle-mix, 38%), var(--bg));
  --faint: color-mix(in srgb, var(--fg) var(--faint-mix, 30%), var(--bg));
  --mark: color-mix(in srgb, var(--accent) 30%, var(--bg));
  background: var(--bg);
  color: var(--fg);
  -webkit-font-smoothing: antialiased;
}
::selection { background: var(--mark); }
:focus { outline: none; }
:focus-visible { outline: 1px solid var(--accent); outline-offset: 1px; }
`)

let anchorOf: ViewerSpec['anchor'] = undefined

// Find (viewers with `find`): highlights in the theme's yellow (all matches tinted, the current one
// solid). The document changed (live.ts `place`): searched again once the caller has positioned the
// view (microtask), no scroll.
let docFind: DocFind | null = null
let refreshing = false
export function contentChanged() {
  if (!docFind || refreshing) return
  refreshing = true
  queueMicrotask(() => {
    refreshing = false
    docFind?.refresh()
  })
}

// Scroll to the element of `#id` (percent-decoded), if the viewer has anchors.
export function scrollToHash(hash: string) {
  let id = hash.replace(/^#/, '')
  try {
    id = decodeURIComponent(id)
  } catch {}
  anchorOf?.(id)?.scrollIntoView()
}

// `ready` without a paint: frames that aren't painting get no rAF (Chromium), and timers in a
// hidden window run at most once a second. Well under the host's 5 s (frame.ts READY_MS).
const READY_FALLBACK_MS = 250

// `extra`: the viewer's own harness fields (kept as is, getters included).
export function startViewer<T extends object>(spec: ViewerSpec, extra: T): ViewerState & T {
  const state = Object.assign(extra, { name: spec.name, port: null as MessagePort | null, theme: { vars: {}, dark: true } as Theme })
  const w = window as unknown as Record<string, unknown>
  w.viewer = w[spec.name] = state
  anchorOf = spec.anchor
  if (spec.find) {
    style(highlightCss('color-mix(in srgb, var(--a3) 35%, transparent)', 'background-color: var(--a3); color: var(--bg);'))
    const f = spec.find
    docFind = createFind({ root: f.root, insetLeft: f.insetLeft, report: (r) => state.port?.postMessage(r) })
    Object.defineProperty(state, 'find', { get: () => docFind!.state(), enumerable: true })
  }

  // Scroll position to the host (throttled): kept there, restored after a viewer reload (dev).
  let scrollTimer = 0
  addEventListener(
    'scroll',
    () => {
      if (scrollTimer) return
      scrollTimer = setTimeout(() => {
        scrollTimer = 0
        state.port?.postMessage({ verb: 'scrolled', y: Math.max(0, Math.round(scrollY)) })
      }, 200) as unknown as number
    },
    { passive: true },
  )

  function onMessage(m: Message) {
    // Watchdog (frame.ts): answering proves this thread isn't stuck.
    if (m.type === 'tie:ping') return state.port?.postMessage({ verb: 'pong', n: m.n })
    if (m.type === 'theme') {
      const s = document.documentElement.style
      const vars = (m.vars ?? {}) as Record<string, unknown>
      const theme: Theme = { vars: {}, dark: !!m.dark }
      // The message is the whole set: vars the new theme doesn't send go (optional ones, code tokens).
      for (const k of Object.keys(state.theme.vars)) if (!(k in vars)) s.removeProperty(k)
      for (const [k, v] of Object.entries(vars)) if (/^--[a-z0-9-]+$/.test(k) && typeof v === 'string') s.setProperty(k, (theme.vars[k] = v))
      s.colorScheme = theme.dark ? 'dark' : 'light'
      state.theme = theme
      return spec.onTheme?.(theme)
    }
    if (m.type === 'scroll') return scrollToHash(String(m.hash ?? ''))
    // Page zoom (cmd+= / -, fileview.ts): CSS zoom on the root, as browser zoom does.
    if (m.type === 'tie:zoom') return void (typeof m.factor === 'number' && (document.documentElement.style.zoom = String(m.factor)))
    if (docFind?.onMessage(m)) return
    spec.onMessage(m)
  }

  // Handshake: the host posts tie:init with one port after load; everything after goes over it.
  // Its `theme` (a theme message) is applied before `ready`: the host shows the frame on `ready`,
  // so the first paint it shows is already in the tile's colors (no white flash).
  addEventListener('message', (e) => {
    if (state.port || e.source !== parent || (e.data as { type?: string })?.type !== 'tie:init' || !e.ports[0]) return
    state.port = e.ports[0]
    state.port.onmessage = (m) => typeof m.data?.type === 'string' && onMessage(m.data as Message)
    const theme = (e.data as { theme?: unknown }).theme
    if (theme && typeof theme === 'object' && (theme as Message).type === 'theme') onMessage(theme as Message)
    // `ready` once a themed frame has been painted (two rAFs: the first runs before this frame's
    // paint, the second after it was submitted): the host shows the iframe on `ready`, and an
    // out-of-process frame without a submitted frame yet shows as a white placeholder.
    // Not painting (tile hidden mid-handshake, window hidden or covered): rAF never runs, so a
    // timer sends `ready` instead (READY_FALLBACK_MS; the host fails the tile at 5 s, frame.ts).
    const port = state.port
    let sent = false
    const ready = () => {
      if (sent) return
      sent = true
      port.postMessage({ verb: 'ready' })
    }
    requestAnimationFrame(() => requestAnimationFrame(ready))
    setTimeout(ready, READY_FALLBACK_MS)
  })

  // Clicks on links: nothing navigates. With `links`, anchors scroll here and the rest become
  // requests (only from here: a real click). SVG links may use xlink:href.
  addEventListener('click', (e) => {
    const a = (e.target as Element).closest?.('a')
    if (!a) return
    e.preventDefault()
    if (!spec.links) return
    const href = a.getAttribute('href') ?? a.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? ''
    if (!href) return
    if (href.startsWith('#')) return scrollToHash(href)
    state.port?.postMessage({ verb: 'followLink', href, newTile: e.metaKey })
  })

  // Shift+Up / Shift+Down: scroll a third of the tile's height (fast scanning), animated: a glide, not
  // a jump (key repeat chains glides). Plain arrows keep the browser's small step. Plain keys: the viewer's (`keys`); viewers have no text input to steal from.
  addEventListener('keydown', (e) => {
    const plain = !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey
    const fn = plain && spec.keys && Object.hasOwn(spec.keys, e.key) ? spec.keys[e.key] : null
    if (fn) {
      e.preventDefault()
      return fn()
    }
    if (!e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
    e.preventDefault()
    scrollBy({ top: (e.key === 'ArrowDown' ? 1 : -1) * Math.round(innerHeight / 3), behavior: 'smooth' })
  })

  // Pointer over a link: the host shows its real target in the tile's link strip ('' = left).
  if (spec.links) {
    let hovered = ''
    const hrefOf = (t: EventTarget | null) => {
      const a = (t as Element | null)?.closest?.('a')
      return a ? (a.getAttribute('href') ?? a.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? '') : ''
    }
    addEventListener('mouseover', (e) => {
      const h = hrefOf(e.target)
      if (h !== hovered) state.port?.postMessage({ verb: 'hover', href: (hovered = h) })
    })
    addEventListener('mouseout', (e) => {
      if (hovered && !hrefOf(e.relatedTarget)) state.port?.postMessage({ verb: 'hover', href: (hovered = '') })
    })
  }

  // Middle clicks, drops: never navigate (the nav lock would refuse anyway).
  addEventListener('auxclick', (e) => (e.target as Element).closest?.('a') && e.preventDefault())
  addEventListener('dragover', (e) => e.preventDefault())
  addEventListener('drop', (e) => e.preventDefault())

  return state
}
