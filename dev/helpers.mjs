import { inflateSync } from 'node:zlib'
import { homedir } from 'node:os'
import { readFileSync, writeFileSync } from 'node:fs'
import { rpc, screenLocked } from './lib.mjs'

// Composable scenario helpers. All take ctx = { page, tie, shot, sleep, instance }.

// Checks run in this process (one scenario per drive run): passed `assert`s, `waitFor`s and
// `eventually`s, including those inside helpers. drive.mjs logs `checks=N` and fails a scenario at 0
// (it checked nothing: HARNESS.md "Scenarios").
let checks = 0
export const checkCount = () => checks

// `tie list --json` (straight over the socket: a `bin/tie` process per poll is slow under load).
export async function list(ctx) {
  return rpc(ctx.instance, 'list')
}
// `tie state` (dev), same way.
export const state = (ctx) => rpc(ctx.instance, 'state')

// `tie <args>` expected to fail: its error message (stderr), or null if it succeeded.
export const tieError = (ctx, ...args) => ctx.tie(...args).then(() => null, (e) => e.message)

// Leaf ids of a slot tree (`tie state` tree), in order.
export const leafIds = (n) => (!n ? [] : n.type === 'leaf' ? [n.id] : n.children.flatMap(leafIds))

// Settings panel open (`tie:settings` event: menu accelerators can't be driven); `page`
// (appearance, bindings, terminal, files, security): that page shown.
export async function openSettings(ctx, page) {
  await ctx.page.evaluate(() => document.dispatchEvent(new CustomEvent('tie:settings')))
  await ctx.page.waitForSelector('.settings')
  if (!page) return
  await ctx.page.locator(`nav button[data-page="${page}"]`).click()
  await ctx.page.waitForSelector(`section[data-page="${page}"].current`)
}

// Settings changed by hand edit: the settings file edited (`patch` merged over it), the panel opened
// (banner: changed on disk), Reload, the panel closed. Returns the settings Tie applied.
export async function setSettings(ctx, patch) {
  const { path } = await ctx.page.evaluate(() => window.tie.settings.get())
  writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, 'utf8')), ...patch }, null, 2))
  await openSettings(ctx)
  await ctx.page.waitForSelector('.settings-banner:not([hidden])')
  await ctx.page.locator('.settings-banner .reload').click()
  await ctx.page.waitForSelector('.settings-banner', { state: 'hidden' }) // the panel rebuilt on the file's values
  await ctx.page.locator('.settings .cancel').click()
  await ctx.page.waitForSelector('.settings', { state: 'detached' })
  return (await ctx.page.evaluate(() => window.tie.settings.get())).settings
}

// Bars layout (`bars` setting, core/bars.ts) changed by hand edit (the panel's edit mode: editLayout):
// the settings file edited (`bars`, plus `extra` keys), the panel opened (banner: changed on disk),
// Reload, the panel closed. `bars` may be invalid on purpose (→ the default layout). Waits until the
// layout Tie applied is mounted (each component in its bar) and rendered. Returns that layout.
export async function setBars(ctx, bars, extra = {}) {
  await setSettings(ctx, { ...extra, bars })
  const applied = (await ctx.page.evaluate(() => window.tie.settings.get())).settings.bars
  await waitFor(ctx, () => ctx.page.evaluate((applied) => Object.entries(applied).every(([bar, g]) => [...g.start, ...g.end].every((c) => document.getElementById(c).closest('.bar')?.dataset.bar === bar)), applied), 'bars layout mounted')
  await settle(ctx)
  return applied
}

// Which bar a component (tabs, shelf, templates) is mounted in, its gravity group, and whether the
// bar is vertical (left / right: the component's axis is y).
export const barOf = (ctx, c) => ctx.page.evaluate((c) => { const el = document.getElementById(c); const bar = el.closest('.bar')?.dataset.bar; return { bar, gravity: el.closest('.group')?.classList.contains('end') ? 'end' : 'start', vertical: bar === 'left' || bar === 'right' } }, c)

// The bars layout as mounted (DOM order of each bar's groups; the brand is not a component).
export const mountedBars = (ctx) =>
  ctx.page.evaluate(() => Object.fromEntries(['top', 'bottom', 'left', 'right'].map((b) => [b, Object.fromEntries(['start', 'end'].map((g) => [g, [...document.querySelectorAll(`#bar-${b} .group.${g} > *`)].map((e) => e.id).filter((id) => id !== 'brand')]))])))

// Edit layout mode (LAYOUT.md "Edit mode"): settings panel opened on Appearance (if not open), Modify,
// waits for the mode (`#layout-edit`) with its indicators placed.
export async function editLayout(ctx) {
  if (!(await ctx.page.$('.settings'))) await openSettings(ctx, 'appearance')
  await ctx.page.locator('#set-layout-modify').click()
  await ctx.page.waitForSelector('#layout-edit')
  await settle(ctx)
}

// Point in the edit mode that targets `bar` at `gravity`, index `index` among that list's other
// components (default: start → first, end → last): along the bar's zone, between the components'
// midpoints, on the right half; across: the zone's middle.
export async function layoutPoint(ctx, component, bar, gravity, index) {
  return ctx.page.evaluate(([c, bar, gravity, index]) => {
    const v = bar === 'left' || bar === 'right'
    const z = document.querySelector(`#layout-edit .le-bar[data-bar="${bar}"]`).getBoundingClientRect()
    const [lo, hi] = v ? [z.top, z.bottom] : [z.left, z.right]
    const half = (lo + hi) / 2
    const others = [...document.querySelectorAll(`#bar-${bar} .group.${gravity} > *`)].map((e) => e.id).filter((id) => id !== 'brand' && id !== c)
    const mids = others.map((o) => { const r = document.querySelector(`#layout-edit .le-comp[data-c="${o}"]`).getBoundingClientRect(); return v ? (r.top + r.bottom) / 2 : (r.left + r.right) / 2 })
    const i = Math.min(index ?? (gravity === 'start' ? 0 : others.length), others.length)
    const [min, max] = gravity === 'start' ? [lo + 3, half - 3] : [half + 3, hi - 3]
    const at = gravity === 'start' && i === 0 ? min : gravity === 'end' && i === others.length ? max : i === 0 ? mids[0] - 3 : i === others.length ? mids.at(-1) + 3 : (mids[i - 1] + mids[i]) / 2
    const p = Math.max(min, Math.min(max, at))
    const q = v ? (z.left + z.right) / 2 : (z.top + z.bottom) / 2
    return v ? { x: q, y: p } : { x: p, y: q }
  }, [component, bar, gravity, index])
}

// Drag a component in the edit mode onto `bar` at `gravity` (`index` as layoutPoint); `during`:
// hook before the release (preview checks, shots); `drop: false` releases outside every bar zone
// (the board's centre: no change). Waits for the drop to be applied and the mode to settle.
export async function dragComponent(ctx, component, bar, gravity, { index, during, steps = 12 } = {}) {
  const from = await boxOf(ctx, `#layout-edit .le-comp[data-c="${component}"]`)
  const to = bar ? await layoutPoint(ctx, component, bar, gravity, index) : await boardCenter(ctx)
  await drag(ctx, { x: from.x, y: from.y }, to, { steps, during })
}

// Edit mode labels (LAYOUT.md "Edit mode"), checked: one per component, each inside the window, its
// bar and its component's box with room around its chip (LABEL_INSET, every side: never past it);
// centred on its component; never rotated in a horizontal bar; whole: full size (`--ls` 1) and not
// cut (its text's scroll size within its box); its component at least the label plus LABEL_PAD each
// side along its bar (feel round 8: grown in the mode); components apart. `crowded`: a bar too full
// to grow its components: labels may shrink and cut there (still inside). `what` prefixes messages.
// Returns the labels `{c, text, bar, rotated, ls, cut, r, comp}` (plain rects).
const LABEL_INSET = 4 // layoutedit.ts INSET
export const LABEL_PAD = 6 // layoutedit.ts LABEL_PAD
export async function checkLabels(ctx, what, { crowded = false } = {}) {
  await settle(ctx)
  const labels = await ctx.page.evaluate(() => {
    const r = (e) => e.getBoundingClientRect().toJSON()
    return [...document.querySelectorAll('#layout-edit .le-label')].map((e) => {
      const c = e.dataset.c
      const bar = document.getElementById(c).closest('.bar')
      const comp = r(document.querySelector(`#layout-edit .le-comp[data-c="${c}"]`))
      const ls = parseFloat(e.style.getPropertyValue('--ls') || '1')
      const cut = e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight
      return { c, text: e.textContent, bar: bar.dataset.bar, barRect: r(bar), rotated: e.classList.contains('rotated'), ls, cut, r: r(e), comp, win: { w: innerWidth, h: innerHeight } }
    })
  })
  const ov = (p, q) => p.left < q.right - 0.5 && q.left < p.right - 0.5 && p.top < q.bottom - 0.5 && q.top < p.bottom - 0.5
  const inside = (p, q, d = 0.5) => p.left >= q.left - d && p.top >= q.top - d && p.right <= q.right + d && p.bottom <= q.bottom + d
  const shrink = (q, d) => ({ left: q.left + d, top: q.top + d, right: q.right - d, bottom: q.bottom - d })
  for (const [i, l] of labels.entries()) {
    const v = l.bar === 'left' || l.bar === 'right'
    const at = `${what}: label ${l.c} (${l.bar})`
    assert(l.r.left >= 0 && l.r.top >= 0 && l.r.right <= l.win.w && l.r.bottom <= l.win.h, `${at} inside the window`)
    assert(inside(l.r, l.barRect), `${at} inside its bar: ${JSON.stringify(l.r)} in ${JSON.stringify(l.barRect)}`)
    assert(inside(l.r, shrink(l.comp, LABEL_INSET)), `${at} inside its component, ${LABEL_INSET} px clear: ${JSON.stringify(l.r)} in ${JSON.stringify(l.comp)}`)
    const mid = (r, x) => (x ? (r.left + r.right) / 2 : (r.top + r.bottom) / 2)
    for (const x of [true, false]) assert(Math.abs(mid(l.r, x) - mid(l.comp, x)) <= 1, `${at} centred on its component (${x ? 'x' : 'y'}): ${mid(l.r, x)} vs ${mid(l.comp, x)}`)
    if (!v) assert(!l.rotated, `${at} not rotated in a horizontal bar`)
    if (!crowded) {
      assert(l.ls === 1 && !l.cut, `${at} whole: full size, not cut (--ls ${l.ls}, cut ${l.cut})`)
      const along = (r) => (v ? r.height : r.width)
      assert(along(l.comp) >= along(l.r) + 2 * LABEL_PAD - 0.5, `${at}: component ${along(l.comp)} long, at least the label's ${along(l.r)} + ${LABEL_PAD} each side`)
    }
    for (const k of labels.slice(i + 1)) {
      assert(!ov(l.r, k.r), `${what}: labels ${l.c} / ${k.c} apart`)
      assert(!ov(l.comp, k.comp), `${what}: components ${l.c} / ${k.c} apart: ${JSON.stringify(l.comp)} vs ${JSON.stringify(k.comp)}`)
    }
  }
  return labels
}

// The edit mode's drag box and its label chip, as drawn: `{shown, box, chip, text, rotated, cut}`.
export const dragBox = (ctx) =>
  ctx.page.evaluate(() => {
    const e = document.querySelector('#layout-edit .le-preview')
    const chip = e.querySelector('.le-chip')
    return { shown: getComputedStyle(e).display !== 'none', box: e.getBoundingClientRect().toJSON(), chip: chip.getBoundingClientRect().toJSON(), text: chip.textContent, rotated: chip.classList.contains('rotated'), cut: chip.scrollWidth > chip.clientWidth || chip.scrollHeight > chip.clientHeight }
  })

// The drag box holds the dragged component's label (feel round 8): shown, its text `label`, whole
// (not cut), inside the box, centred on it. Returns the box state (dragBox).
export async function checkDragBox(ctx, label, what) {
  const b = await dragBox(ctx)
  const { box, chip } = b
  assert(b.shown && b.text === label, `${what}: box shown with its label "${label}" (${b.shown}, "${b.text}")`)
  assert(!b.cut && chip.width > 0, `${what}: box label whole`)
  assert(chip.left >= box.left - 0.5 && chip.top >= box.top - 0.5 && chip.right <= box.right + 0.5 && chip.bottom <= box.bottom + 0.5, `${what}: box label inside the box: ${JSON.stringify(chip)} in ${JSON.stringify(box)}`)
  for (const [a, z] of [['left', 'right'], ['top', 'bottom']]) assert(Math.abs((chip[a] + chip[z]) / 2 - (box[a] + box[z]) / 2) <= 1, `${what}: box label centred (${a})`)
  return b
}

// A bar's size (LAYOUT.md "Bar sizes") set as a resize ending would: dev socket `bar-size` (clamped to
// today's limits, applied, written to the UI state file); px null: the bar's default (as a double-click
// on its edge). Works on a hidden bar too (its size when it shows). Waits for the re-layout. Returns
// `{stored, shown}` (all four bars).
export async function setBarSize(ctx, bar, px) {
  const r = await rpc(ctx.instance, 'bar-size', { bar, px })
  await settle(ctx)
  return r
}

// Sizes of all four bars: `{stored, shown}` (`tie state` `barSizes`; shown = within the window's limits).
export const barSizes = async (ctx) => (await state(ctx)).barSizes

// Middle of a shown bar's edge strip (`.bar-edge`: its board-side edge; drag resizes it).
export const barEdge = (ctx, bar) => boxOf(ctx, `.bar-edge[data-bar="${bar}"]`)

// Drag a shown bar's edge so it would be `px` thick (the result is clamped: min, max); `during`: hook
// before the release (live checks: the file isn't written yet). Returns the sizes after.
export async function resizeBar(ctx, bar, px, { steps = 8, during } = {}) {
  const from = await barEdge(ctx, bar)
  const d = px - (await barSizes(ctx)).shown[bar]
  const to = bar === 'left' ? { x: from.x + d, y: from.y } : bar === 'right' ? { x: from.x - d, y: from.y } : bar === 'top' ? { x: from.x, y: from.y + d } : { x: from.x, y: from.y - d }
  await drag(ctx, { x: from.x, y: from.y }, to, { steps, during })
  return barSizes(ctx)
}

// CSS custom property of the UI page's root (settings → tokens, SETTINGS.md), trimmed.
export const cssVar = (ctx, name) => ctx.page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name)

// Where keys go in the UI page: the focused element's tile id, else its tag name (e.g. BODY).
export const focused = (ctx) => ctx.page.evaluate(() => document.activeElement?.closest('.tile')?.dataset.id ?? document.activeElement?.tagName)

// A tile's link strip (bottom-left hover target, `Host.hint`): its text, or null while hidden.
export const linkStrip = (ctx, id) => ctx.page.evaluate((id) => { const e = document.querySelector(`.tile[data-id="${id}"] .link-strip`); return e && !e.hidden ? e.textContent : null }, id)

// A process is alive (signal 0).
export function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export async function rectOf(ctx, id) {
  const t = (await list(ctx)).tiles.find((t) => t.id === id)
  if (!t?.rect) throw new Error(`no rect for ${id}`)
  return t.rect
}

// Point on a tile's title bar (left part, clear of buttons).
export async function titlePoint(ctx, id) {
  const r = await rectOf(ctx, id)
  return r.w < 40 ? { x: r.x + r.w / 2, y: r.y + 60 } : { x: r.x + Math.min(80, r.w / 3), y: r.y + 15 }
}

// Point inside target tile near the given side (lands in that side's edge band).
export async function sidePoint(ctx, id, side) {
  const r = await rectOf(ctx, id)
  const cx = r.x + r.w / 2
  const cy = r.y + r.h / 2
  return {
    l: { x: r.x + r.w * 0.1, y: cy },
    r: { x: r.x + r.w * 0.9, y: cy },
    t: { x: cx, y: r.y + r.h * 0.1 },
    b: { x: cx, y: r.y + r.h * 0.9 },
    c: { x: cx, y: cy },
  }[side]
}

// Low-level drag; optional mid-drag hook (e.g. to take a preview shot).
export async function drag(ctx, from, to, { shift = false, steps = 12, during } = {}) {
  const m = ctx.page.mouse
  await m.move(from.x, from.y)
  await m.down()
  if (shift) await ctx.page.keyboard.down('Shift')
  await m.move(to.x, to.y, { steps })
  await settle(ctx) // drop preview drawn
  if (during) await during()
  await m.up()
  if (shift) await ctx.page.keyboard.up('Shift')
  await settle(ctx)
}

export async function dragTitle(ctx, id, targetId, side, opts) {
  await drag(ctx, await titlePoint(ctx, id), await sidePoint(ctx, targetId, side), opts)
}

export async function boxOf(ctx, selector) {
  const b = await ctx.page.locator(selector).first().boundingBox()
  if (!b) throw new Error(`not visible: ${selector}`)
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, box: b }
}

// Title bar points: the title's text (double-click = rename), the empty bar after it (double-click = expand).
export const titleText = (ctx, id) => boxOf(ctx, `.tile[data-id="${id}"] .titlebar .title`)
export const titleSpace = (ctx, id) => boxOf(ctx, `.tile[data-id="${id}"] .titlebar .spacer`)

export const shelfItem = (ctx, id) => boxOf(ctx, `.item[data-id="${id}"]`)
export const template = (ctx, kind = 'terminal') => boxOf(ctx, `.template[data-kind="${kind}"]`)

// Drop a tile onto the shelf (after existing items: its end along its bar).
export async function shelve(ctx, id, opts) {
  const shelf = await ctx.page.locator('#shelf').boundingBox()
  const end = (await barOf(ctx, 'shelf')).vertical ? { x: shelf.x + shelf.width / 2, y: shelf.y + shelf.height - 4 } : { x: shelf.x + shelf.width - 4, y: shelf.y + shelf.height / 2 }
  await drag(ctx, await titlePoint(ctx, id), end, opts)
}

export async function unshelve(ctx, id, targetId, side, opts) {
  const p = await shelfItem(ctx, id)
  await drag(ctx, p, targetId ? await sidePoint(ctx, targetId, side) : await boardCenter(ctx), opts)
}

export async function spawnFromTemplate(ctx, targetId, side, opts) {
  const p = await template(ctx)
  await drag(ctx, p, targetId ? await sidePoint(ctx, targetId, side) : await boardCenter(ctx), opts)
}

export async function boardCenter(ctx) {
  const { board } = await list(ctx)
  return { x: board.x + board.w / 2, y: board.y + board.h / 2 }
}

export async function hoverShelf(ctx, id) {
  const p = await shelfItem(ctx, id)
  await ctx.page.mouse.move(p.x, p.y, { steps: 4 })
  await waitFor(ctx, async () => { const s = await state(ctx); return s.revealed === id || s.pinned === id }, `hover reveals ${id}`)
}

// Plain click on a shelf item: reveals and pins it, or unpins it if pinned (SHELF.md).
export async function clickShelf(ctx, id) {
  const p = await shelfItem(ctx, id)
  await ctx.page.mouse.click(p.x, p.y)
  await settle(ctx)
}

// cmd+click shelf items (selection toggle, SHELF.md "Selection"), each confirmed in `state`.
export async function selectShelf(ctx, ...ids) {
  for (const id of ids) {
    const was = (await state(ctx)).selected.includes(id)
    await ctx.page.click(`.item[data-id="${id}"]`, { modifiers: ['Meta'] })
    await waitFor(ctx, async () => (await state(ctx)).selected.includes(id) !== was, `${id} selection toggled`)
  }
}
export const selected = async (ctx) => (await state(ctx)).selected

export async function clickButton(ctx, id, name, modifiers = []) {
  await ctx.page.locator(`.tile[data-id="${id}"] .btn.${name}`).click({ modifiers })
  await settle(ctx)
}

// Three terminals via CLI: a | b over c. Returns ids.
export async function threeWaySplit(ctx) {
  const { tiles } = await list(ctx)
  const a = tiles[0].id
  // --focus: like user splits, c ends active.
  const b = (await ctx.tie('add', 'terminal', '--at', a, '--side', 'r', '--focus')).id
  const c = (await ctx.tie('add', 'terminal', '--at', b, '--side', 'b', '--focus')).id
  await waitShell(ctx, b)
  await waitShell(ctx, c)
  return [a, b, c]
}

export function assert(cond, msg) {
  if (!cond) throw new Error(`assertion failed: ${msg}`)
  checks++
}

// The scenario can't run here (a precondition outside Tie: the screen locked...): stops it as
// skipped, not passed (drive exit 3, `skip` line in test --e2e). Only for conditions Tie can't change.
export function skip(reason) {
  throw Object.assign(new Error(reason), { skipped: true })
}

// Every terminal's pty size matches its xterm grid (catches missed resizes).
// Pty resizes are async (IPC to main): retried a while after a layout change.
export async function assertPtySizes(ctx, ms = 4000) {
  await eventually(ctx, async () => {
    for (const t of (await list(ctx)).tiles.filter((t) => t.kind === 'terminal')) {
      const { cols, rows, pty } = t.term
      assert(pty && pty.cols === cols && pty.rows === rows, `${t.id} pty ${JSON.stringify(pty)} != xterm ${cols}x${rows}`)
    }
  }, ms)
}

// Terminal grid vs what's visible (TERMINALS.md "Size"): the screen (cols × cell, rows × cell) inside
// the body, and each row's text inside its row (DOM renderer: a row is overflow-hidden, so text
// running past it is cut). `full`: rows whose text fills every column, with their text width.
export async function termFit(ctx, id) {
  return ctx.page.evaluate((id) => {
    const body = document.querySelector(`.tile[data-id="${id}"] .body`)
    const b = body.getBoundingClientRect()
    const screen = body.querySelector('.xterm-screen').getBoundingClientRect()
    const rows = [...body.querySelector('.xterm-rows').children]
    const r2 = (n) => Math.round(n * 100) / 100
    const full = []
    let over = 0 // worst text overrun past its row's right edge, px
    for (const row of rows) {
      const range = document.createRange()
      range.selectNodeContents(row)
      const t = range.getBoundingClientRect()
      if (!t.width) continue
      const rr = row.getBoundingClientRect()
      over = Math.max(over, t.right - rr.right)
      if (row.textContent.length && !/\s$/.test(row.textContent)) full.push({ chars: row.textContent.length, text: r2(t.width), row: r2(rr.width) })
    }
    return { body: [r2(b.width), r2(b.height)], screen: [r2(screen.width), r2(screen.height)], slack: { right: r2(b.right - screen.right), bottom: r2(b.bottom - screen.bottom) }, over: r2(over), full }
  }, id)
}

// Fit after a size change settles asynchronously (resize observer, xterm render): wait for it, then
// assert (the assertion carries the measurements).
export async function waitTermFit(ctx, id, label = '', ms = 4000) {
  await waitFor(ctx, async () => {
    const f = await termFit(ctx, id)
    return f.slack.right >= 0 && f.slack.bottom >= 0 && f.over <= 0.25
  }, `terminal fit ${id} ${label}`, ms).catch(() => null)
  return assertTermFit(ctx, id, label)
}

// The whole grid is visible: screen inside the body, no row's text past its edge (0.25 px: subpixel).
export async function assertTermFit(ctx, id, label = '') {
  const f = await termFit(ctx, id)
  const where = `${id}${label ? ` ${label}` : ''} ${JSON.stringify({ ...f, full: f.full.length })}`
  assert(f.slack.right >= 0 && f.slack.bottom >= 0, `terminal grid clipped by body: ${where}`)
  assert(f.over <= 0.25, `terminal text runs past its row by ${f.over} px: ${where}`)
  return f
}

// Probe: local http page that reports what it can reach. A hit means content loaded somewhere it
// shouldn't; `bridged` means it also got `window.tie` (= could spawn ptys: full RCE).
// Always `await probe.close()` (try/finally).
export async function probe(ctx) {
  const { createServer } = await import('node:http')
  const hits = []
  const reports = []
  const page = `<!doctype html><script>fetch('/report', { method: 'POST', body: JSON.stringify({ bridged: typeof window.tie === 'object' && !!window.tie, href: location.href }) })</script>`
  const srv = createServer((req, res) => {
    if (req.url === '/report') {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', () => (reports.push(JSON.parse(body)), res.end()))
      return
    }
    hits.push(req.url)
    res.setHeader('content-type', 'text/html')
    res.end(page)
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${srv.address().port}`
  return {
    url,
    hits,
    reports,
    // Wait a bit for anything in flight, then assert nothing reached the probe.
    async assertUntouched(what, ms = 1500) {
      await ctx.sleep(ms)
      assert(!hits.length, `${what}: probe loaded (${hits.join(', ')})${reports.some((r) => r.bridged) ? ' WITH window.tie (RCE)' : ''}`)
    },
    close: () => new Promise((r) => srv.close(r)),
  }
}

// App URL the shell must stay on (guards against navigation).
export const uiUrl = (ctx) => ctx.page.evaluate(() => location.href)

// Paste text into a terminal tile as the OS would (paste event on xterm's textarea).
export async function paste(ctx, id, text) {
  await ctx.page.evaluate(
    ([id, text]) => {
      const ta = document.querySelector(`.tile[data-id="${id}"] textarea`)
      ta.focus()
      const dt = new DataTransfer()
      dt.setData('text/plain', text)
      ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    },
    [id, text],
  )
  await settle(ctx) // outcome is async (settings read, maybe a dialog): callers wait for theirs
}

// Visible text of a terminal tile (rows joined without newlines).
export const screen = (ctx, id) => ctx.page.evaluate((id) => document.querySelector(`.tile[data-id="${id}"] .xterm-rows`).textContent, id)
// Visible text of a terminal tile as lines (rendered text, blank space around it trimmed).
export const lines = (ctx, id) => ctx.page.evaluate((id) => document.querySelector(`.tile[data-id="${id}"] .xterm-rows`).innerText.trim().split('\n'), id)

// Terminal pixel geometry (CSS px, window coords): screen box, cell size (as xterm lays rows out:
// screen width / cols, row tops from the DOM), DPR, theme colours, the rows' font stack. Cell
// (col, row) spans x = left + col·cellW, y = rows[row] .. rows[row + 1].
export const termGeometry = (ctx, id) =>
  ctx.page.evaluate((id) => {
    const tile = document.querySelector(`.tile[data-id="${id}"]`)
    const screen = tile.querySelector('.xterm-screen').getBoundingClientRect()
    const rows = [...tile.querySelectorAll('.xterm-rows > div')].map((r) => r.getBoundingClientRect())
    const rowsEl = tile.querySelector('.xterm-rows')
    const cs = getComputedStyle(rowsEl)
    const rgb = (c) => c.match(/\d+(\.\d+)?/g).map(Number)
    let bgEl = rowsEl // first opaque background up the tree
    while (bgEl && (rgb(getComputedStyle(bgEl).backgroundColor)[3] ?? 1) === 0) bgEl = bgEl.parentElement
    return {
      left: screen.left, top: screen.top, width: screen.width, height: screen.height, dpr: devicePixelRatio,
      rows: [...rows.map((r) => r.top), rows.length ? rows[rows.length - 1].bottom : screen.top],
      cellH: rows[0]?.height, font: cs.fontFamily, fontSize: cs.fontSize,
      fg: rgb(cs.color).slice(0, 3), bg: rgb(getComputedStyle(bgEl ?? document.body).backgroundColor).slice(0, 3),
    }
  }, id).then(async (g) => {
    const t = await tileOf(ctx, id)
    return { ...g, cols: t.term.cols, cellW: g.width / t.term.cols }
  })

// Wait until a terminal's rows use the block font (`on`) or the stock stack, then rendered.
export async function waitBlockFont(ctx, id, on = true, ms) {
  await waitFor(ctx, () => ctx.page.evaluate(([id, on]) => /^"?TieBlocks\d+/.test(getComputedStyle(document.querySelector(`.tile[data-id="${id}"] .xterm-rows`)).fontFamily) === on, [id, on]), `${id} block font ${on ? 'on' : 'off'}`, ms)
  await settle(ctx)
}

// Open paste warning, or null: { warnings: ['control'|'run'], preview }.
export const pasteWarning = (ctx) =>
  ctx.page.evaluate(() => {
    const d = document.querySelector('.dialog.paste-warning')
    return d && { warnings: [...d.querySelectorAll('[data-warning]')].map((w) => w.dataset.warning), preview: d.querySelector('.preview').textContent }
  })

// Window frame tree from main (`tie frames`): url, origin, pid, out-of-process.
export const frames = (ctx) => ctx.tie('frames')

// Main's key suspend level (dev socket `key-mode`, main/keys.ts): `off` (shortcuts run), `fields`
// (a text field or modal has the keys), `capture` (a capture field takes every key as a chord name).
// It follows the UI's focus asynchronously (IPC): wait for it before pressing keys.
export const keyMode = (ctx) => rpc(ctx.instance, 'key-mode')
export const waitKeyMode = (ctx, mode, ms) => waitFor(ctx, async () => (await keyMode(ctx)) === mode, `key mode ${mode}`, ms)

// Keys through main (webContents.sendInputEvent): they pass before-input-event, where shortcuts
// live. CDP keys (ctx.page.keyboard) skip it: fine for typing text, not for shortcuts.
// Chords like Playwright's: 'Meta+d', 'Meta+Shift+ArrowLeft', 'Control+Tab'. Modifiers held with
// keyDown('Meta') apply to later keys until keyUp.
const MODS = { Meta: 'meta', Control: 'control', Alt: 'alt', Shift: 'shift' }
const CODES = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down' }
const held = new WeakMap()
const heldOf = (ctx) => held.get(ctx) ?? (held.set(ctx, new Set()), held.get(ctx))
const keyCode = (k) => CODES[k] ?? (k.length === 1 ? k.toUpperCase() : k)
const send = (ctx, type, key, mods) => rpc(ctx.instance, 'input', { type, keyCode: keyCode(key), modifiers: [...mods] })

export async function keyDown(ctx, key) {
  const mods = heldOf(ctx)
  await send(ctx, 'keyDown', key, mods)
  if (MODS[key]) mods.add(MODS[key])
}
export async function keyUp(ctx, key) {
  const mods = heldOf(ctx)
  if (MODS[key]) mods.delete(MODS[key])
  await send(ctx, 'keyUp', key, mods)
}
export async function press(ctx, chord) {
  const parts = chord.split('+')
  const key = parts.pop()
  const mods = new Set([...heldOf(ctx), ...parts.map((m) => MODS[m])])
  await send(ctx, 'keyDown', key, mods)
  await send(ctx, 'keyUp', key, mods)
}

// cmd+L, then the location field focused: typing before that goes to the tile under load.
export async function pressLocation(ctx) {
  await press(ctx, 'Meta+l')
  await waitFor(ctx, () => ctx.page.evaluate(() => document.activeElement?.classList.contains('location')), 'cmd+L focuses the location')
}

// Content frame of a tile (any content kind: a viewer, or the probe: the untrusted side), once it
// has answered the handshake. Looked up by the tile's iframe src each time: a markdown tile reloads
// its frame when it navigates to another directory (new token).
export const contentFrame = (ctx, id, ms = 8000) =>
  waitFor(ctx, async () => {
    const src = await ctx.page.evaluate((id) => document.querySelector(`.tile[data-id="${id}"] iframe`)?.src, id)
    const f = src && ctx.page.frames().find((f) => f.url() === src)
    return f && (await f.evaluate(() => !!(window.probe?.inits || window.viewer?.port)).catch(() => false)) ? f : null
  }, `content frame for ${id}`, ms)

// Html tile's frame (the page's realm: what page scripts can do), once its bootstrap answered the
// handshake. Found by the page URL main reports (`tie list --json` page.url); re-found after
// navigations.
export const htmlFrame = (ctx, id, ms = 8000) =>
  waitFor(ctx, async () => {
    const p = (await tileOf(ctx, id))?.page
    return (p?.ready && ctx.page.frames().find((f) => f.url().split('#')[0] === p.url)) || null
  }, `html frame for ${id}`, ms)

// Markdown tile as its viewer shows it: rendered text, revision, scroll, renders, source key.
export async function mdState(ctx, id) {
  const f = await contentFrame(ctx, id)
  return f.evaluate(() => ({
    text: document.getElementById('doc').innerText,
    html: document.getElementById('doc').innerHTML,
    rev: window.markdown.rev,
    key: window.markdown.key,
    renders: window.markdown.renders,
    scrollY: Math.round(scrollY),
  }))
}
// Markdown tile once its rendered text starts with `text` (a heading: which document it shows).
export const waitMd = (ctx, id, text, what = `${id} shows ${text}`, ms) => waitFor(ctx, () => mdState(ctx, id).then((s) => s.text.startsWith(text)), what, ms)

// CSP violations inside a frame (content or html page): `recordViolations` starts recording
// (`securitypolicyviolation` events, `<directive> <blocked URI>`), `violations` reads them.
export const recordViolations = (frame) =>
  frame.evaluate(() => {
    window.__v = []
    document.addEventListener('securitypolicyviolation', (e) => window.__v.push(`${e.effectiveDirective} ${e.blockedURI}`))
  })
export const violations = (frame) => frame.evaluate(() => window.__v)

// Poll until fn() is truthy (returns its value), else throw `what`.
// Each try is raced against the time left: a promise that never settles (e.g. evaluate in a frame
// that navigated away) can't hang the scenario.
export async function waitFor(ctx, fn, what, ms = 4000) {
  const end = Date.now() + ms
  // What the last try gave: an exception inside fn (a typo, an evaluate error) or a falsy value.
  let last = ''
  const run = async () => {
    try {
      const v = await fn()
      if (!v) last = `last value: ${brief(v)}`
      return v
    } catch (e) {
      last = `last error: ${brief(e?.message ?? e)}`
      return null
    }
  }
  do {
    const v = await Promise.race([run(), ctx.sleep(Math.max(0, end - Date.now())).then(() => null)])
    if (v) return (checks++, v)
    await ctx.sleep(50)
  } while (Date.now() < end)
  throw new Error(`timed out: ${what}${last ? ` (${last})` : ''}`)
}

function brief(v) {
  let s
  try {
    s = typeof v === 'string' ? v : JSON.stringify(v)
  } catch {}
  s = String(s ?? v).split('\n')[0]
  return s.length > 200 ? s.slice(0, 200) + '…' : s
}

// `tie list --json` entry of a tile.
export const tileOf = async (ctx, id) => (await list(ctx)).tiles.find((t) => t.id === id)

// A path as Tie titles it (file / html tiles; terminal tooltips): home abbreviated to `~`.
export const tilde = (p) => (p === homedir() || p.startsWith(homedir() + '/') ? '~' + p.slice(homedir().length) : p)

// Next answer of the native file dialog (the picker's "…") in this harness instance (path, or null
// = cancel). Main, dev socket `pick`.
export const nativePickNext = (ctx, path) => rpc(ctx.instance, 'pick', { path })

// Tie's file picker (renderer/picker.ts): once open, replace the line with `text` (an absolute path,
// or a prefix + query), Enter, wait for it to close. A typed path naming a file opens that file.
export async function pick(ctx, text, ms) {
  await ctx.page.waitForSelector('#picker', { timeout: ms ?? 4000 })
  await ctx.page.$eval('#picker-input', (e) => e.select())
  await ctx.page.keyboard.insertText(text)
  await ctx.page.keyboard.press('Enter')
  await ctx.page.waitForSelector('#picker', { state: 'detached', timeout: ms ?? 4000 })
}

// Dismiss the open picker (Esc).
export async function pickCancel(ctx, ms) {
  await ctx.page.waitForSelector('#picker', { timeout: ms ?? 4000 })
  await ctx.page.keyboard.press('Escape')
  await ctx.page.waitForSelector('#picker', { state: 'detached', timeout: ms ?? 4000 })
}

// Hide the window as the real app's is when hidden or covered (dev socket `window-hide`), and
// detach Playwright (attached, it keeps the page visible and painting): returns once the page is
// `hidden` with no animation frames (main's view, `window-state`). Needs `hiddenWindow` and
// `env = { TIE_THROTTLE: '1' }` (throttling on). After it: socket only (ctx.tie); ctx.attach() to
// look at the page again (visible again from then on).
// The window must reach the screen once (main's `show`, from its occlusion state) for the hide to
// count: never while the screen is locked or another app holds the display (exclusive fullscreen
// game): skipped, with the reason (HARNESS.md "Hidden window").
export async function hideWindow(ctx) {
  const r = await rpc(ctx.instance, 'window-hide')
  if (!r?.shown) skip(`window never reached the screen, so it can't be hidden: ${screenLocked() ? 'screen locked' : 'screen not locked: another app holds the display? (exclusive fullscreen)'}`)
  await ctx.detach()
  let state
  for (let i = 0; i < 5; i++) {
    state = await rpc(ctx.instance, 'window-state')
    if (state.visibility === 'hidden' && state.frames === 0) break
  }
  assert(state.visibility === 'hidden' && state.frames === 0, `window hidden, no animation frames: ${JSON.stringify({ ...state, hideEvent: r.hidden })}`)
}

// Resize the window (dev socket `window-size`); waits for the renderer to re-layout.
export async function resizeWindow(ctx, w, h) {
  await rpc(ctx.instance, 'window-size', { w, h })
  await ctx.page.waitForFunction(([w, h]) => window.innerWidth === w && window.innerHeight === h, [w, h])
  await settle(ctx)
}

// OS drag-and-drop at a point (CDP): data = { files: [paths] } or { items: [{ mimeType, data }] }.
export async function osDrop(ctx, at, data) {
  const cdp = await ctx.page.context().newCDPSession(ctx.page)
  for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, ...at, data: { dragOperationsMask: 1, items: [], ...data } })
  await cdp.detach()
  await settle(ctx) // what the drop opens is async (main reads files): callers wait for it
}

// Real click on an element inside a content frame (hidden-window scenarios route it into the
// frame). `meta`: cmd held.
// Proven in the frame, not guessed from focus: the target element is marked, the frame counts
// pointer events that reach it (capture listeners). The pointer moves onto it first, and the click
// waits until the frame saw that move land on the target (under load, a freshly loaded or resized
// out-of-process frame isn't hit-testable at once). A click whose mousedown never reached the
// target (lost, or landed elsewhere on stale geometry) is measured again and repeated, up to 3 tries.
export async function clickIn(ctx, frame, selector, { meta = false } = {}) {
  const loc = frame.locator(selector).first()
  // The frame's counters for the marked target: [moves on it, mousedowns on it].
  const arm = () =>
    loc.evaluate((el) => {
      if (!window.__tieClick) {
        const c = (window.__tieClick = { target: null, moves: 0, downs: 0 })
        const on = (k) => (e) => c.target && e.composedPath().includes(c.target) && c[k]++
        addEventListener('mousemove', on('moves'), true)
        addEventListener('mousedown', on('downs'), true)
      }
      window.__tieClick.target = el
      return { moves: window.__tieClick.moves, downs: window.__tieClick.downs }
    })
  const seen = () => frame.evaluate(() => ({ moves: window.__tieClick.moves, downs: window.__tieClick.downs }))
  for (let attempt = 0; attempt < 3; attempt++) {
    const b = await loc.boundingBox()
    if (!b) throw new Error(`not visible in frame: ${selector}`)
    const x = b.x + Math.min(b.width / 2, 10)
    const y = b.y + b.height / 2
    const c0 = await arm()
    // Two moves: the second lands on (x, y) even when the pointer was already there.
    await ctx.page.mouse.move(x + 1, y)
    await ctx.page.mouse.move(x, y)
    await waitFor(ctx, async () => (await seen()).moves > c0.moves, 'pointer over the target', 1000).catch(() => {})
    if (meta) await ctx.page.keyboard.down('Meta')
    await ctx.page.mouse.click(x, y)
    if (meta) await ctx.page.keyboard.up('Meta')
    const hit = await waitFor(ctx, async () => (await seen().catch(() => ({ downs: Infinity }))).downs > c0.downs, 'click reached the target', 1000).then(() => true, () => false)
    if (hit) {
      // Focus went to the iframe: its document has it a moment later (keys typed now reach it).
      if ((await ctx.page.evaluate(() => document.activeElement?.tagName)) === 'IFRAME') await waitFor(ctx, () => frame.evaluate(() => document.hasFocus()), 'frame focused', 1000).catch(() => {})
      return
    }
    ctx.log(`clickIn: click #${attempt + 1} didn't reach ${selector}`)
  }
  throw new Error(`clickIn: no click reached ${selector} in 3 tries`)
}

// A key typed into a focused content frame (hidden window) that scrolls it, and that scroll done,
// as the frame sees it: after its keydown, a scroll away from where the key found it, then scrollend,
// then the position holding over the next two rendered frames (a glide moves every frame). Keyboard
// scrolls glide (a position holding a moment under load is not the end), and an earlier scroll's or
// zoom's scroll / scrollend can still be due, even after the keydown (flushed first, then ignored by
// the rule). Returns the frame's scrollY after. A key that scrolls nothing: returns after `ms`, the
// phase reached logged (the caller's assertion reports it).
export async function scrollKey(ctx, frame, key, ms = 4000) {
  await frame.evaluate(() => {
    if (!window.__tieScroll) {
      const c = (window.__tieScroll = { phase: 'idle', from: 0 })
      const frames2 = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn))
      addEventListener('keydown', () => c.phase === 'armed' && ((c.phase = 'key'), (c.from = scrollY)), true)
      document.addEventListener('scroll', () => {
        if ((c.phase === 'key' && scrollY !== c.from) || c.phase === 'ending') c.phase = 'scrolling'
      })
      document.addEventListener('scrollend', () => {
        if (c.phase !== 'scrolling') return
        c.phase = 'ending'
        const y = scrollY
        frames2(() => c.phase === 'ending' && (c.phase = scrollY === y ? 'done' : 'scrolling'))
      })
    }
    window.__tieScroll.phase = 'flushing'
  })
  // Scroll events already due come with the next rendering updates, before these frames' callbacks.
  await frame.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  await frame.evaluate(() => (window.__tieScroll.phase = 'armed'))
  await ctx.page.keyboard.press(key)
  const state = () => frame.evaluate(() => ({ phase: window.__tieScroll.phase, y: Math.round(scrollY), focus: document.hasFocus() }))
  const done = await waitFor(ctx, async () => (await state()).phase === 'done', `${key}: scroll ended`, ms).then(() => true, () => false)
  const s = await state()
  if (!done) ctx.log(`scrollKey: ${key} not done in ${ms} ms: ${JSON.stringify(s)}`)
  return s.y
}

// Local web site for browser tiles: `route(path, req)` → string (html) | {status, headers, body} |
// null (404). Every request recorded in `hits` (path). Always `await site.close()` (try/finally).
export async function site(ctx, route) {
  const { createServer } = await import('node:http')
  const hits = []
  const srv = createServer((req, res) => {
    hits.push(req.url)
    const r = route(req.url, req)
    if (r === null || r === undefined) return void ((res.statusCode = 404), res.end('not found'))
    const o = typeof r === 'string' ? { body: r } : r
    res.statusCode = o.status ?? 200
    res.setHeader('content-type', 'text/html; charset=utf-8')
    for (const [k, v] of Object.entries(o.headers ?? {})) res.setHeader(k, v)
    res.end(o.body ?? '')
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${srv.address().port}`, hits, close: () => new Promise((r) => (srv.closeAllConnections?.(), srv.close(r))) }
}

// Browser tile's guest as a Playwright page (CDP target type webview), found by the tile's URL
// (`tie list --json` web.url), once its page has loaded.
export const guestPage = (ctx, id, ms = 8000) =>
  waitFor(ctx, async () => {
    const w = (await tileOf(ctx, id))?.web
    const p = w?.ready && ctx.page.context().browser().contexts().flatMap((c) => c.pages()).find((p) => p.url() === w.url)
    return p && (await p.evaluate(() => document.readyState === 'complete').catch(() => false)) ? p : null
  }, `guest page for ${id}`, ms)

// Input sent to a browser tile's guest by main (sendInputEvent): passes the guest's own
// before-input-event (shortcuts) and input-event (popup gesture), like real input. Chord: 'Meta+d'.
export async function guestKey(ctx, id, chord) {
  const parts = chord.split('+')
  const key = parts.pop()
  const guest = (await tileOf(ctx, id)).web.guest
  await rpc(ctx.instance, 'guest', { action: 'key', id: guest, keyCode: keyCode(key), modifiers: parts.map((m) => MODS[m]) })
}
export async function guestClick(ctx, id, x, y) {
  const guest = (await tileOf(ctx, id)).web.guest
  await rpc(ctx.instance, 'guest', { action: 'click', id: guest, x, y })
}

// Waits (prefer these to fixed sleeps: a sleep is only for "nothing happens", AGENTS.md / HARNESS.md).

// Assertions retried until they all pass (fn returns without throwing) or `ms` is up; then the last
// failure is thrown, its message intact. For "after this action, eventually ..." checks.
export async function eventually(ctx, fn, ms = 4000) {
  const end = Date.now() + ms
  for (;;) {
    try {
      let timer
      const stuck = new Promise((_, no) => (timer = setTimeout(() => no(new Error(`eventually: a try did not settle in ${ms} ms`)), Math.max(0, end - Date.now()) + 50)))
      try {
        const v = await Promise.race([fn(), stuck])
        checks++
        return v
      } finally {
        clearTimeout(timer)
      }
    } catch (e) {
      if (Date.now() > end) throw e
    }
    await ctx.sleep(50)
  }
}

// UI settled: two animation frames in the shell page (what an input handler changed is rendered),
// then its finite CSS transitions / animations finished (drop previews, reveals slide).
export const settle = (ctx) =>
  ctx.page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const running = document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity)
    await Promise.race([Promise.all(running.map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 2000))])
  })

// `tie list` entry once pred(tile) holds (default: exists); returns it.
export const waitTile = (ctx, id, pred = () => true, what = `tile ${id}`, ms) => waitFor(ctx, async () => {
  const t = await tileOf(ctx, id)
  return t && pred(t) ? t : null
}, what, ms)
export const waitGone = (ctx, id, ms) => waitFor(ctx, async () => !(await tileOf(ctx, id)), `${id} gone`, ms)
export const waitActive = (ctx, id, ms) => waitFor(ctx, async () => (await list(ctx)).active === id, `${id} active`, ms)

// Terminal: shell started and its prompt drawn (pty spawned, text on screen). Returns the tile.
// Fails at once if the tile shows an error (the shell can't start); a timeout names the tile state
// and the screen's last lines.
export async function waitShell(ctx, id, ms = 8000) {
  let error = null
  let seen = ''
  await waitFor(ctx, async () => {
    const t = await tileOf(ctx, id)
    if (t?.error) return (error = t.error)
    seen = `${t ? `pid ${t.term?.pid ?? 'none'}` : 'no tile'}, screen: ${JSON.stringify((await lines(ctx, id).catch(() => [])).slice(-3))}`
    return t?.term?.pid && (await screen(ctx, id)).trim()
  }, `${id} shell prompt`, ms).catch((e) => {
    throw new Error(`${e.message}; ${seen}`)
  })
  if (error) throw new Error(`${id} shell failed: tile error: ${error}`)
  return tileOf(ctx, id)
}
// Terminal screen matching `re` (RegExp or substring); returns the screen text.
export const waitText = (ctx, id, re, ms) => waitFor(ctx, async () => {
  const s = await screen(ctx, id)
  return (typeof re === 'string' ? s.includes(re) : re.test(s)) && s
}, `${id} shows ${re}`, ms)
// Child processes of a terminal's shell (pid, command), from ps.
export async function children(ctx, id) {
  const pid = (await tileOf(ctx, id))?.term?.pid
  if (!pid) return []
  const { execFileSync } = await import('node:child_process')
  const out = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,command='], { encoding: 'utf8' })
  return out.split('\n').map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter((m) => m && Number(m[2]) === pid).map((m) => ({ pid: Number(m[1]), command: m[3] }))
}
// Shell running a child (command matching `re`, default any): a typed command has started.
export const waitChild = (ctx, id, re = /./, ms) => waitFor(ctx, async () => (await children(ctx, id)).some((c) => re.test(c.command)), `${id} runs ${re}`, ms)
export const waitNoChild = (ctx, id, ms) => waitFor(ctx, async () => !(await children(ctx, id)).length, `${id} idle`, ms)

// Dialogs (dialog.ts): open (selector, default any), closed, Confirm armed (some arm after a delay).
export const waitDialog = (ctx, sel = '.dialog', ms) => waitFor(ctx, () => ctx.page.isVisible(sel), `dialog ${sel}`, ms)
export const waitNoDialog = (ctx, ms) => waitFor(ctx, async () => !(await ctx.page.$('.dialog-backdrop')), 'dialog closed', ms)
export const waitArmed = (ctx, ms) => waitFor(ctx, () => ctx.page.$eval('.dialog .confirm', (e) => !e.disabled), 'dialog confirm armed', ms)

// Shelf hover reveal (`tie state` revealed): the given id, or null (dismissed).
export const waitRevealed = (ctx, id, ms) => waitFor(ctx, async () => (await state(ctx)).revealed === id || null, `revealed ${id}`, ms)

// Terminal running a program matching `re`: the tile's own process (a `--cmd` bash may exec its
// single command in place) or a child of its shell.
export async function waitRunning(ctx, id, re, ms) {
  const { execFileSync } = await import('node:child_process')
  return waitFor(ctx, async () => {
    const pid = (await tileOf(ctx, id))?.term?.pid
    if (!pid) return false
    const own = execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).trim()
    return re.test(own) || (await children(ctx, id)).some((c) => re.test(c.command))
  }, `${id} running ${re}`, ms)
}

// A terminal opened from terminal `from` takes its shell's cwd read fresh, not main's 2 s lsof poll
// (DIRECTORIES.md): `open()` runs right after a `cd`, proven to land between two polls. `from` must
// be the active tile (keys typed into it); new directories go under `root`. The poll phase is pinned
// first (a `cd` landing with a poll), the second `cd` follows at once, the stored cwd is still the
// first right before `open()`, and the new tile exists before the next poll could have run (1.7 s:
// 300 ms margin for lsof). Too slow (loaded machine): close it, again with fresh directories.
// Returns {t: the new tile, dir: the cwd it must have}.
export async function openFresh(ctx, root, from, open, what) {
  const { mkdirSync } = await import('node:fs')
  const { join } = await import('node:path')
  // A new directory under root: its name (typed relative, so the timed `cd` types fast) and path.
  const fresh = () => {
    const name = `fresh${openFresh.n++}`
    mkdirSync(join(root, name))
    return { name, path: join(root, name) }
  }
  const stored = async (id) => (await tileOf(ctx, id)).cwd
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // The cd has run: the prompt is back after it.
  const cdDone = (id, typed) => waitText(ctx, id, new RegExp(`cd ${esc(typed)}[\\s\\S]*\\$\\s*$`))
  // The stored cwd becomes `dir`. Returns the start of the last read that still saw the old value:
  // the poll's tick came no earlier than ~that (minus lsof's run time), so the next one comes no
  // earlier than 2 s later. null: already there at the first read.
  const polledAfter = async (id, dir) => {
    const end = Date.now() + 6000
    let prev = null
    while (Date.now() < end) {
      const t0 = Date.now()
      if ((await stored(id)) === dir) return prev
      prev = t0
      await ctx.sleep(10) // poll interval of this wait
    }
    throw new Error(`timed out: ${id} stored cwd ${dir}`)
  }
  for (let i = 0; i < 6; i++) {
    const old = fresh()
    const dir = fresh()
    await ctx.page.keyboard.type(`cd ${old.path}\n`)
    const since = await polledAfter(from, old.path)
    if (since === null) continue
    await ctx.page.keyboard.type(`cd ../${dir.name}\n`)
    await cdDone(from, `../${dir.name}`)
    if ((await stored(from)) !== old.path) continue // the next poll came already: no proof
    const before = new Set((await list(ctx)).tiles.map((t) => t.id))
    // Watched while `open()` runs (a drag settles its animations after the drop).
    const opening = open()
    const t = await waitFor(ctx, async () => (await list(ctx)).tiles.find((x) => !before.has(x.id)), what)
    const ms = Date.now() - since
    await opening
    ctx.log(`${what}: opened ${ms} ms after the poll${ms < 1700 ? '' : ': again'}`)
    if (ms < 1700) return { t, dir: dir.path }
    await ctx.tie('close', '--tile', t.id)
    await ctx.tie('focus', '--tile', from)
    await waitActive(ctx, from)
  }
  throw new Error(`${what}: no try fit between two polls`)
}
openFresh.n = 0

// App log (the run's app.log, as read by ctx.appLog) with at least n matches of `re`; returns them.
export const waitLog = (ctx, re, n = 1, ms) => waitFor(ctx, async () => {
  const m = ctx.appLog().match(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')) ?? []
  return m.length >= n && m
}, `log ${re} x${n}`, ms)

// Playwright PNG (8-bit RGB / RGBA, not interlaced) → {w, h, bpp, px, at(x, y) → [r, g, b]}.
export function pixels(png) {
  let w = 0
  let h = 0
  let ct = 0
  const idat = []
  for (let i = 8; i < png.length; ) {
    const len = png.readUInt32BE(i)
    const type = png.toString('ascii', i + 4, i + 8)
    const d = png.subarray(i + 8, i + 8 + len)
    if (type === 'IHDR') ((w = d.readUInt32BE(0)), (h = d.readUInt32BE(4)), (ct = d[9]))
    if (type === 'IDAT') idat.push(d)
    i += 12 + len
  }
  const bpp = ct === 6 ? 4 : 3
  const raw = inflateSync(Buffer.concat(idat))
  const stride = w * bpp
  const px = Buffer.alloc(h * stride)
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]
    const src = y * (stride + 1) + 1
    const dst = y * stride
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[dst + x - bpp] : 0
      const b = y > 0 ? px[dst - stride + x] : 0
      const c = x >= bpp && y > 0 ? px[dst - stride + x - bpp] : 0
      let v = raw[src + x]
      if (f === 1) v += a
      else if (f === 2) v += b
      else if (f === 3) v += (a + b) >> 1
      else if (f === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      px[dst + x] = v & 255
    }
  }
  const at = (x, y) => [px[(y * w + x) * bpp], px[(y * w + x) * bpp + 1], px[(y * w + x) * bpp + 2]]
  return { w, h, bpp, px, at }
}
// Share (0..1) of a decoded image's pixels passing test([r, g, b]).
export function fraction(pix, test) {
  let n = 0
  for (let i = 0; i < pix.w * pix.h; i++) if (test([pix.px[i * pix.bpp], pix.px[i * pix.bpp + 1], pix.px[i * pix.bpp + 2]])) n++
  return n / (pix.w * pix.h)
}

// Search box (TILES.md "Find"). `openFind`: cmd+F through main, then the box's input focused (its
// keys: `ctx.page.keyboard`, Enter / Shift+Enter / Escape). `findOf(id)`: the box as `tie state`
// sees it ({open, query, focused, counter, result, kind}: `kind` = the kind's own view: terminal
// viewport + match + highlight count, frame / guest request id), null before the first open.
// `waitFind(id, counter)`: open, showing that counter. `findInput()`: the focused box's value and
// selection. `findView(frame)`: a viewer / html page's search as painted: highlight count, the
// current match's viewport rect, scroll, view size.
export async function openFind(ctx) {
  await press(ctx, 'Meta+f')
  await waitFor(ctx, () => ctx.page.evaluate(() => document.activeElement?.classList.contains('find-input')), 'cmd+F focuses the search box')
}
export const findOf = async (ctx, id) => (await state(ctx)).find?.[id] ?? null
export const waitFind = (ctx, id, counter, ms) =>
  waitFor(ctx, async () => {
    const f = await findOf(ctx, id)
    return f?.open && f.counter === counter && f
  }, `${id} search box shows ${counter}`, ms)
export const findInput = (ctx) =>
  ctx.page.evaluate(() => {
    const i = document.activeElement
    return i?.classList.contains('find-input') ? { value: i.value, start: i.selectionStart, end: i.selectionEnd } : null
  })
export const findView = (frame) =>
  frame.evaluate(() => {
    const all = CSS.highlights.get('tie-find')
    const cur = CSS.highlights.get('tie-find-current')
    const r = cur?.size ? [...cur][0].getBoundingClientRect() : null
    return { n: all?.size ?? 0, current: r && { top: r.top, bottom: r.bottom, left: r.left, right: r.right }, y: scrollY, x: scrollX, h: innerHeight, w: innerWidth, max: document.documentElement.scrollHeight - innerHeight }
  })
