import '@xterm/xterm/css/xterm.css'
import { S, tie, location, squashed } from './state'
import { render } from './render'
import { openTile, activate, toggleCollapse, toggleZoom, pin, setMeta } from './ops'
import { requestCloseTile } from './close'
import { initTerminals } from './kinds/terminal'
import { initFileViews } from './fileview'
import { registerKind } from './kinds'
import { probeKind } from './kinds/probe'
import { initFrames } from './frame'
import { reloadViewers } from './fileview'
import { initGuests } from './guest'
import { initShelf } from './shelf'
import { initMenu, showTileMenu } from './menu'
import { editInline, editing } from './rename'
import { displayTitle, refreshTitle } from './tile'
import { startDrag, startFloatResize } from './drag'
import { initDriver } from './driver'
import { initSettings, settingsLoadDialog } from './settings'
import { applyAppearance, blockFontReady } from './appearance'
import { applyPrefs } from './prefs'
import { initKeys } from './keys'
import { initTabs, setHome } from './tabs'
import { initPaste, dropOnTile } from './paste'
import { initSizes, initBarEdges } from './barsize'
import { initQuit } from './quit'

// SECURITY: native drops (from Finder, browsers) are no-ops. Unclaimed, the browser navigates the
// window to a dropped link/file (and the preload would follow), and dropped text lands in xterm's
// textarea = typed into the UI. Capture phase: claimed before any element sees it.
// Tie's own drags use pointer events, not HTML drag-and-drop.
window.addEventListener('dragover', (e) => e.preventDefault(), true)
window.addEventListener(
  'drop',
  (e) => {
    e.preventDefault()
    e.stopPropagation()
    document.body.classList.remove('os-drag')
    dropOnTile(e) // on a terminal: paths/text through the paste guards; files elsewhere: viewers (paste.ts)
  },
  true,
)
// SECURITY: while an OS drag is over the window, content frames ignore the pointer (body.os-drag,
// style.css): the drop lands in the UI (opens files beside the tile), and content never sees
// dropped files. A drag entering the window straight over a frame still reaches it (no dragenter
// here first); viewers refuse drops.
window.addEventListener('dragenter', () => document.body.classList.add('os-drag'), true)
window.addEventListener('dragleave', (e) => !e.relatedTarget && document.body.classList.remove('os-drag'), true)
window.addEventListener('dragend', () => document.body.classList.remove('os-drag'), true)

const tiles = document.getElementById('tiles')!
const tileId = (el: Element | null) => (el?.closest('.tile') as HTMLElement | null)?.dataset.id

// Delegated tile interactions.
tiles.addEventListener('pointerdown', (e) => {
  const target = e.target as HTMLElement
  const id = tileId(target)
  if (!id || !S.tiles.has(id)) return
  if (editing(target.closest('.title'))) return // the rename field: the press is its own (caret, selection)
  if (location(id) !== 'shelved' || S.pinned === id) {
    // A button on a tile squashed by a zoom: no activation (it would unzoom and move the button
    // from under the pointer before the click); the button's action decides.
    if (S.active !== id && !(squashed(id) && target.closest('.btn'))) activate(id, { focus: !target.closest('.navbar .location, .find') })
  } else if (S.revealed === id && !target.closest('.btn.pin')) pin(id) // a click into a hover reveal pins it (SHELF.md); Pin acts on click
  if (target.closest('.rz')) return startFloatResize(e, id)
  if (e.button !== 0 || target.closest('.btn') || !target.closest('.titlebar')) return
  startDrag(e, { type: 'tile', id }, () => onTitleClick(id, !!target.closest('.title')))
})

// Clicks on title bars arrive via startDrag (pointer capture retargets native click/dblclick).
let lastClick = { id: '', at: 0 }
function onTitleClick(id: string, onText: boolean) {
  const now = performance.now()
  const double = lastClick.id === id && now - lastClick.at < 350
  lastClick = { id: double ? '' : id, at: now }
  if (S.collapsed.has(id)) toggleCollapse(id)
  else if (double && onText) renameAtTitle(id) // on the title's text: rename; the rest of the bar: zoom
  else if (double && location(id) !== 'shelved') toggleZoom(id)
}

// The title becomes the field (rename.ts); automatic title changes wait for its end.
function renameAtTitle(id: string) {
  const t = S.tiles.get(id)
  if (!t) return
  const was = t.customTitle
  editInline(t.el.querySelector('.title') as HTMLElement, was ?? displayTitle(t), (v) => S.tiles.has(id) && setMeta(id, { title: v }), {
    keep: () => S.tiles.has(id) && t.customTitle !== was && setMeta(id, { title: was ?? null }),
    done: () => S.tiles.has(id) && refreshTitle(t),
  })
}

tiles.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('.btn')
  const id = tileId(btn)
  if (!btn || !id) return
  if (btn.classList.contains('close')) void requestCloseTile(id, { force: e.shiftKey })
  else if (btn.classList.contains('collapse')) toggleCollapse(id)
  else if (btn.classList.contains('zoom')) toggleZoom(id)
  else if (btn.classList.contains('pin')) pin(S.pinned === id ? null : id)
  else if (btn.classList.contains('pill')) S.tiles.get(id)?.surface.pills?.[Number((btn as HTMLElement).dataset.pill)]?.toggle?.()
})

tiles.addEventListener('contextmenu', (e) => {
  const target = e.target as HTMLElement
  const id = tileId(target)
  if (!id || !target.closest('.titlebar')) return
  e.preventDefault()
  showTileMenu(id, e.clientX, e.clientY)
})

window.addEventListener('resize', () => render())

async function boot() {
  const info = await tie.info()
  const settingsInfo = await tie.settings.get()
  const { settings } = settingsInfo
  initSizes((await tie.ui.get()).bars) // bar sizes: main's UI state file
  applyAppearance(settings)
  applyPrefs(settings)
  S.cwd = info.cwd
  setHome(info.home)
  if (info.instance !== 'default') document.getElementById('brand')!.textContent = info.instance
  initTerminals()
  initFileViews()
  initFrames()
  tie.content.onViewer(reloadViewers) // dev: rebuilt viewer → its frames reload
  initGuests()
  if (info.dev) registerKind({ kind: 'probe', factory: probeKind, opens: 'bare' })
  initShelf()
  initBarEdges()
  initMenu()
  initPaste()
  initDriver({ dev: !!info.dev })
  initQuit(!!info.dev)
  initSettings()
  initKeys()
  initTabs()
  // The first terminal starts with the block font when it's ready (a few ms); never held for long.
  await Promise.race([blockFontReady(), new Promise((r) => setTimeout(r, 1000))])
  openTile('terminal', { type: 'slot', at: null, side: 'r' })
  tie.ready()
  void settingsLoadDialog(settingsInfo) // the file didn't load: say so once the UI is up
}

boot()
