// Browser tile: a <webview> guest showing the remote web in the tile's body. The guest is its own
// webContents on the browser partition (main/guest.ts rebuilds its prefs at attach: no preload, no
// Node, sandboxed; guards its navigation, popups, downloads; matches shortcuts in its own
// before-input-event). No channel to the UI: no requests, no window.tie. Here: the element
// (never re-parented, like every tile body), title from the URL (host + path), nav bar (editable
// location: core/guest locationUrl), focus, crash / hang → host error. docs/BROWSER.md.
import { tie, debug } from './state'
import type { Glyph } from './icons'
import { untrusted } from '@core/log'
import { infoDialog, confirmDialog } from './dialog'
import { openExternal } from './external'
import { guestSrc, locationUrl, pageTitle, BROWSER_PARTITION } from '@core/guest'
import { zoomLabel, zoomStep } from '@core/zoom'
import { caseSensitive, type FindDir } from '@core/find'
import type { Host, OpenOpts, Surface } from './kinds'

const ICON: Glyph = 'browser'

type Webview = Electron.WebviewTag

// Main's reports by guest webContents id (initGuests): a hung page; a download to confirm.
const byGuest = new Map<number, () => void>()
const titleOf = new Map<number, () => string>()
const heldBy = new Map<number, () => void>() // a page held an unload (beforeunload)
let askingDownload = false
export function initGuests() {
  tie.guest.onUnresponsive((id) => byGuest.get(id)?.())
  tie.guest.onPreventUnload((id) => heldBy.get(id)?.())
  // SECURITY: a site's popup is a link out: the same confirm as links from files and terminals.
  tie.guest.onPopup((p) => void openExternal(p.url, titleOf.get(p.guest)?.() ?? 'A browser tile'))
  // SECURITY: a site started a download: nothing is saved until the user says so, here (one dialog
  // at a time; requests while it is open are dropped). Name sanitized by main, shown as text.
  tie.guest.onDownload(async (d) => {
    if (askingDownload) return debug('security', 'download request dropped (dialog open)', untrusted(d.url))
    askingDownload = true
    try {
      const p = (text: string, cls = '') => Object.assign(document.createElement('p'), { textContent: text, className: cls })
      const from = titleOf.get(d.guest)?.() ?? 'A browser tile'
      const size = d.bytes ? ` (${d.bytes < 1024 * 1024 ? `${Math.ceil(d.bytes / 1024)} KB` : `${(d.bytes / 1024 / 1024).toFixed(1)} MB`})` : ''
      const ok = await confirmDialog({ cls: 'save-download', title: 'Save file?', body: [p(`${from} wants to save:`), p(`${d.name}${size}`, 'url'), p(`from ${hostOf(d.url) || d.url}`)], confirm: 'Save', arm: 600 })
      debug('guest', ok ? 'download confirmed' : 'download cancelled', untrusted(d.url))
      if (ok) tie.guest.download(d.url, d.guest)
    } finally {
      askingDownload = false
    }
  })
}

// beforeunload (BROWSER.md "Leaving a page"): Leave / Stay, Enter leaves. A page's own navigation
// (not the user's request here): Leave armed 600 ms (a prompt timed under a keystroke can't be
// accepted by it). One at a time; while any dialog is open, a page's prompt is dropped (Stay).
let askingLeave = false
async function askLeave(o: { page: boolean }): Promise<boolean> {
  askingLeave = true
  try {
    const body = [Object.assign(document.createElement('p'), { textContent: 'Unsaved changes may be lost.' })]
    return await confirmDialog({ cls: 'leave-page', title: 'Leave page?', body, confirm: 'Leave', cancel: 'Stay', focus: 'confirm', arm: o.page ? 600 : undefined })
  } finally {
    askingLeave = false
  }
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

// Tile title: host + path, no scheme, no trailing `/` (DIRECTORIES.md "Titles"). Not the page's
// title (the site can't label the tile).
const urlTitle = (url: string) => {
  try {
    const u = new URL(url)
    return u.host ? (u.host + u.pathname).replace(/\/+$/, '') : ''
  } catch {
    return ''
  }
}

export function browserKind(host: Host, opts: OpenOpts): Surface {
  const start = guestSrc(opts.url ?? 'about:blank') ?? 'about:blank'
  let wv: Webview | null = null
  let ready = false // dom-ready seen: webview methods usable
  let url = start // committed main-frame URL (or the one being loaded)
  let committed = start // last committed main-frame URL (a held unload restores the location to it)
  let pending: { redo: () => void; at: number } | null = null // last UI navigation: redone after Leave
  let title = ''
  let loading = false
  let gid: number | null = null // guest webContents id
  let dead = false
  let zoom = 1 // page zoom (cmd+= / -), this tile's, re-applied on every navigation (Chromium keeps zoom per host)
  let findQuery = '' // search box query while set (K3: Chromium's find in page)
  let findReq = 0 // findInPage request id whose results the box shows

  // Webview methods throw before dom-ready (and after a crash): the tile just does nothing then.
  const call = <T>(fn: (w: Webview) => T, fallback: T): T => {
    if (!wv || !ready || dead) return fallback
    try {
      return fn(wv)
    } catch {
      return fallback
    }
  }
  const changed = () => host.alive() && host.changed()

  // The UI's own navigations (reload, back, forward, location): remembered, so a page holding the
  // unload can be left by redoing it.
  const navigate = (fn: () => void) => {
    pending = { redo: fn, at: performance.now() }
    fn()
  }
  // SECURITY: the page held an unload: only the user's Leave lets the guest go (main allows its
  // next unload once), then the UI's navigation is redone; a page's own one (no recent UI
  // navigation) is left to the page to retry. Stay: location back to the committed URL.
  const held = async () => {
    const redo = pending && performance.now() - pending.at < 5000 ? pending.redo : null
    pending = null
    if (askingLeave || document.querySelector('.dialog-backdrop')) return debug('guest', 'unload prompt dropped (dialog open)', host.id)
    const leave = await askLeave({ page: !redo })
    if (!host.alive() || dead || gid === null) return
    if (!leave) {
      url = committed
      return changed()
    }
    tie.guest.leave(gid)
    redo?.()
  }

  // SECURITY: a crashed or hung page is the site failing: the guest goes away (main kills a hung
  // renderer), the failure stays visible, nothing restarts it. The user reopens the tile.
  const fail = (message: string, why: string) => {
    if (dead || !host.alive()) return
    dead = true
    if (gid !== null) (byGuest.delete(gid), titleOf.delete(gid), heldBy.delete(gid))
    wv?.remove()
    wv = null
    debug('guest', why, host.id)
    host.error(message)
  }

  // Location field of this tile's nav bar (the empty tile focuses it).
  const locationField = () => host.body.parentElement?.querySelector<HTMLInputElement>('.navbar .location') ?? null

  const load = (u: string) => {
    url = u
    title = ''
    if (!wv || dead) return
    if (ready) wv.loadURL(u).catch(() => {}) // failures show in the guest (Chromium's error page)
    else wv.src = u
    changed()
  }

  const setZoom = (dir: 1 | -1 | 0) => {
    const z = zoomStep(zoom, dir)
    if (z === zoom) return
    zoom = z
    call((w) => w.setZoomFactor(zoom), undefined)
    host.changed()
  }

  // Find (K3, docs/BROWSER.md "Find"): Chromium's find in page on the guest (its highlights, its
  // scroll: D1c). Typing, reopening, a new page: a new session; Enter / Shift+Enter: follow-ups.
  // Results from `found-in-page` (numbers). Smart case as everywhere (U4).
  const findRun = (dir: FindDir) => {
    if (!findQuery) return
    const again = dir === 'next' || dir === 'prev'
    // A new page: a session from scratch (with the same text Chromium would go on from its last match).
    if (dir === 'refresh') call((w) => w.stopFindInPage('clearSelection'), undefined)
    findReq = call((w) => w.findInPage(findQuery, { forward: dir !== 'prev', findNext: !again, matchCase: caseSensitive(findQuery) }), 0)
  }

  return {
    mount: async () => {
      const el = document.createElement('webview') as Webview
      el.className = 'guest'
      // Main rebuilds prefs and drops every attribute but src at attach (guest.ts attachGuest).
      el.setAttribute('partition', BROWSER_PARTITION)
      el.setAttribute('src', start)
      el.addEventListener('dom-ready', () => {
        ready = true
        if (gid === null) {
          gid = el.getWebContentsId()
          byGuest.set(gid, () => fail('Page stopped responding', 'unresponsive'))
          titleOf.set(gid, () => `${hostOf(url) || 'A browser tile'} (${host.id})`)
          heldBy.set(gid, () => void held())
        }
        changed()
      })
      el.addEventListener('did-navigate', (e) => {
        url = committed = e.url
        title = ''
        if (zoom !== 1) call((w) => w.setZoomFactor(zoom), undefined)
        changed()
      })
      // A new page while the box is open: searched again (U5), once loaded.
      el.addEventListener('did-finish-load', () => findRun('refresh'))
      // SECURITY: numbers from Chromium (no page text), for the latest request only.
      el.addEventListener('found-in-page', (e) => {
        const r = e.result
        if (!findQuery || r.requestId !== findReq || !host.alive()) return
        host.found({ current: Math.max(0, r.activeMatchOrdinal ?? 0), total: Math.max(0, r.matches ?? 0) })
      })
      el.addEventListener('did-navigate-in-page', (e) => {
        if (!e.isMainFrame) return
        url = committed = e.url
        changed()
      })
      el.addEventListener('page-title-updated', (e) => {
        title = pageTitle(e.title)
        changed()
      })
      el.addEventListener('update-target-url', (e) => host.alive() && host.hint(e.url || null)) // hovered link (site text, shown as text)
      el.addEventListener('did-start-loading', () => ((loading = true), changed()))
      el.addEventListener('did-stop-loading', () => ((loading = false), changed()))
      el.addEventListener('did-fail-load', (e) => e.isMainFrame && e.errorCode !== -3 && debug('guest', 'load failed', host.id, e.errorCode, untrusted(e.validatedURL)))
      el.addEventListener('render-process-gone', (e) => fail('Page crashed', `crashed (${e.details?.reason ?? '?'})`))
      wv = el
      host.body.appendChild(el)
      debug('guest', 'mount', host.id, untrusted(start))
    },
    resize: () => {}, // fills the body (CSS)
    dispose: () => {
      dead = true
      if (gid !== null) (byGuest.delete(gid), titleOf.delete(gid), heldBy.delete(gid))
      wv?.remove()
      wv = null
    },
    // Keys to the page; an empty tile (nothing loaded yet) to its location field.
    focus: () => {
      if (!wv || dead) return false
      const loc = url === 'about:blank' ? locationField() : null
      if (loc) {
        loc.focus()
        loc.select()
      } else wv.focus()
      return true
    },
    title: () => urlTitle(url) || 'browser',
    icon: () => ICON,
    nav: {
      state: () => ({
        location: url === 'about:blank' ? '' : url,
        back: call((w) => w.canGoBack(), false),
        forward: call((w) => w.canGoForward(), false),
        editable: true,
      }),
      back: () => navigate(() => call((w) => w.goBack(), undefined)),
      forward: () => navigate(() => call((w) => w.goForward(), undefined)),
      reload: () => navigate(() => call((w) => w.reload(), undefined)),
      // SECURITY: typed input → http(s) only (bare host → https://), no search, no other scheme.
      // Main stops anything else too (guest.ts).
      go: (input) => {
        const u = locationUrl(input)
        if (!u) {
          debug('guest', 'refused location', host.id, untrusted(input))
          return void infoDialog("Can't open", `Not a web address: ${input.trim()}\nhttp(s) addresses only (no search).`)
        }
        navigate(() => load(u))
      },
    },
    // Closing: the page's beforeunload runs (main closes the guest as the page allows). Held → ask;
    // Leave: the caller closes the tile (removing the guest asks nothing more).
    unload: async () => {
      if (gid === null || dead || !ready) return true
      const r = await tie.guest.unload(gid)
      if (r !== 'blocked') return true
      return host.alive() ? askLeave({ page: false }) : true
    },
    pills: [{ label: () => zoomLabel(zoom), title: () => 'Page zoom (⌘= / ⌘-). Click: back to 100% (⌘0)', on: () => false, toggle: () => setZoom(0) }],
    zoom: (dir) => setZoom(dir),
    find: {
      search: (q, dir) => {
        findQuery = q
        findRun(dir)
      },
      // Highlights and Chromium's active match gone; no selection left behind (the page never keeps a trace of the query).
      clear: () => {
        findQuery = ''
        findReq = 0
        call((w) => w.stopFindInPage('clearSelection'), undefined)
      },
      state: () => ({ request: findReq }),
    },
    info: () => ({ web: { url, title, loading, ready, guest: gid, zoom, back: call((w) => w.canGoBack(), false), forward: call((w) => w.canGoForward(), false) } }),
  }
}
