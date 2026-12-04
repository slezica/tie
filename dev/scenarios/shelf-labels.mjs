// Shelf labels (setting shelfLabels: never / always / modified; SHELF.md "Forms"): short titles per kind (terminal: its title; markdown, html: the file name; browser: the path, none → the host) in labels and the list form, the full title as tooltip, a custom title over both; never: icon-only squares; always: icon + label, up to 140 px × --k (40 / 60 px bars), ellipsis; modified: only custom-titled items, a rename flips the form; the panel's select previews, Cancel reverts, Save writes. Drags with labels: the drop slot from the items' real boxes (variable widths: the ghost under the pointer at every slot, both ways), the strip's size held, ghost = item (a board tile, a group); modified: a template's ghost icon-only, as its new item. Tabs floor (B1): 25% of the bar where the shelf presses (bottom, left), content size when they don't meet.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const E = () => ({ start: [], end: [] })
const GAP = 2 // --slot-gap

export default async (ctx, h) => {
  const page = ctx.page
  const m = page.mouse
  const L = () => h.list(ctx)
  const near = (x, y, what, d = 0.5) => h.assert(Math.abs(x - y) <= d, `${what}: ${x} vs ${y}`)
  const R = realpathSync(mkdtempSync(join(tmpdir(), 'tie-labels-')))
  mkdirSync(join(R, 'docs'))
  writeFileSync(join(R, 'docs', 'notes.md'), '# Notes\n')
  writeFileSync(join(R, 'docs', 'page.html'), '<!doctype html><title>P</title><h1>P</h1>')
  const s = await h.site(ctx, (path) => (path === '/' || path === '/docs/intro/' ? '<!doctype html><title>T</title><h1>t</h1>' : null))
  const host = s.url.replace('http://', '')
  try {
    const a = (await L()).tiles[0].id
    const md = (await ctx.tie('add', join(R, 'docs', 'notes.md'), '--shelved')).id
    const html = (await ctx.tie('add', join(R, 'docs', 'page.html'), '--shelved')).id
    const web = (await ctx.tie('add', `${s.url}/docs/intro/`, '--shelved')).id
    const root = (await ctx.tie('add', `${s.url}/`, '--shelved')).id
    const term = (await ctx.tie('add', 'terminal', '--shelved')).id
    const named = (await ctx.tie('add', 'terminal', '--shelved', '--title', 'a fairly long custom title for a label')).id
    const away = async () => {
      const { board } = await L()
      await m.move(board.x + board.w / 2, board.y + board.h * 0.2, { steps: 4 }) // clear of a reveal (bottom half), wherever the item
      await h.waitRevealed(ctx, null)
      await h.settle(ctx)
    }
    await away()

    // Items as shown: box, labeled, label shown / text / cut, tooltip.
    const items = () =>
      page.$$eval('#shelf > .item', (els) =>
        els.map((e) => {
          const l = e.querySelector('.lbl')
          const r = (x) => x.getBoundingClientRect().toJSON()
          return { id: e.dataset.id, ghost: e.classList.contains('ghost'), r: r(e), ico: r(e.querySelector('.ico')), labeled: e.classList.contains('labeled'), shown: getComputedStyle(l).display !== 'none', text: l.textContent, lr: r(l), tip: e.title, cut: l.scrollWidth > l.clientWidth, radius: getComputedStyle(e).borderRadius }
        }),
      )
    const item = async (id) => (await items()).find((i) => i.id === id && !i.ghost)
    const slot = () => page.$eval('#templates .template', (e) => e.getBoundingClientRect().height) // a square slot here

    // Short titles (P1, P2): each kind's, the full title as tooltip; the terminal's = its title.
    const SHORT = { [md]: 'notes.md', [html]: 'page.html', [web]: '/docs/intro', [root]: host, [named]: 'a fairly long custom title for a label' }
    const TIP = { [md]: h.tilde(join(R, 'docs', 'notes.md')), [html]: h.tilde(join(R, 'docs', 'page.html')), [web]: `${host}/docs/intro`, [root]: host, [named]: 'a fairly long custom title for a label' }
    await h.eventually(ctx, async () => {
      for (const [id, text] of Object.entries(SHORT)) {
        const it = await item(id)
        h.assert(it.text === text && it.tip === TIP[id], `${id}: short "${it.text}" (want ${text}), tooltip "${it.tip}" (want ${TIP[id]})`)
      }
      const t = await item(term)
      h.assert(t.text && t.text === t.tip, `terminal: short = title (${t.text}, ${t.tip})`)
    })

    // Never (the default): icon-only squares, no label shown, as before.
    h.assert((await ctx.page.evaluate(() => window.tie.settings.get())).settings.shelfLabels === 'never', 'default: never')
    const sq = await slot()
    for (const it of await items()) {
      h.assert(!it.labeled && !it.shown, `never: ${it.id} icon only`)
      near(it.r.width, sq, `never: ${it.id} square`)
    }
    await ctx.shot('never')

    // Panel (Appearance > Layout): the select previews live, Cancel reverts, Save writes.
    const pick = async (v) => {
      await h.openSettings(ctx, 'appearance')
      await page.selectOption('#set-shelf-labels', v)
    }
    await pick('always')
    await h.eventually(ctx, async () => h.assert((await item(md)).labeled, 'preview: labeled'))
    // The page still fits whole, the font warning shown (its line beside the Font label).
    const fit = await page.evaluate(() => {
      document.querySelector('.settings .warn').hidden = false
      const sec = document.querySelector('section[data-page="appearance"]')
      return { sh: sec.scrollHeight, ch: sec.clientHeight }
    })
    h.assert(fit.sh <= fit.ch, `Appearance fits whole with the font warning (${fit.sh} vs ${fit.ch})`)
    await ctx.shot('panel-preview')
    await page.locator('.settings .cancel').click()
    await page.waitForSelector('.settings', { state: 'detached' })
    await h.eventually(ctx, async () => h.assert(!(await item(md)).labeled, 'cancel: reverted'))
    await pick('always')
    await page.locator('.settings .save').click()
    await page.waitForSelector('.settings', { state: 'detached' })
    const { path } = await ctx.page.evaluate(() => window.tie.settings.get())
    h.assert(JSON.parse(readFileSync(path, 'utf8')).shelfLabels === 'always', 'saved: always')

    // Always: icon + label, the label the short title; long ones capped at 140 px × --k, ellipsis.
    for (const [px, k] of [[40, 1], [60, 1.5]]) {
      await h.setBarSize(ctx, 'bottom', px)
      await h.eventually(ctx, async () => {
        for (const it of await items()) {
          h.assert(it.labeled && it.shown, `always ${px}: ${it.id} labeled`)
          h.assert(it.r.width > it.r.height, `always ${px}: ${it.id} wider than its slot (${it.r.width})`)
          h.assert(it.lr.left >= it.ico.right - 0.5, `always ${px}: ${it.id} label after the icon`)
        }
        const n = await item(named)
        near(n.r.width, 140 * k, `always ${px}: long label capped`)
        h.assert(n.cut, `always ${px}: long label cut (ellipsis)`)
        h.assert(!(await item(md)).cut, `always ${px}: short label whole`)
      })
      await ctx.shot(`always-${px}`)
    }
    await h.setBarSize(ctx, 'bottom', null)

    // Modified: only custom-titled items labeled; a rename flips an item's form, clearing it flips back.
    await h.setSettings(ctx, { shelfLabels: 'modified' })
    await h.eventually(ctx, async () => {
      for (const it of await items()) h.assert(it.labeled === (it.id === named), `modified: ${it.id} ${it.id === named ? 'labeled' : 'icon only'}`)
      near((await item(md)).r.width, sq, 'modified: plain item square')
    })
    await ctx.tie('set', '--tile', md, '--title', 'renamed')
    await h.eventually(ctx, async () => {
      const it = await item(md)
      h.assert(it.labeled && it.shown && it.text === 'renamed' && it.tip === 'renamed', `rename: labeled "renamed" (${JSON.stringify(it)})`)
    })
    await ctx.shot('modified-renamed')
    await ctx.tie('set', '--tile', md, '--title', '')
    await h.eventually(ctx, async () => {
      const it = await item(md)
      h.assert(!it.labeled && it.text === 'notes.md', `title cleared: icon only again (${it.labeled}, ${it.text})`)
    })

    // Modified, a template onto the strip: icon-only ghost (the new tile has no custom title), as its item.
    const ghosts = async () => (await items()).filter((i) => i.ghost)
    const sameLook = (g, it, what) => {
      for (const k of ['x', 'y', 'width', 'height']) near(g.r[k], it.r[k], `${what}: box ${k}`)
      for (const k of ['x', 'y', 'width', 'height']) near(g.ico[k], it.ico[k], `${what}: icon ${k}`)
      h.assert(g.radius === it.radius && g.labeled === it.labeled && g.shown === it.shown, `${what}: same form (${g.labeled}, ${it.labeled})`)
      if (g.shown) {
        h.assert(g.text === it.text, `${what}: label ${g.text} vs ${it.text}`)
        for (const k of ['x', 'width']) near(g.lr[k], it.lr[k], `${what}: label ${k}`)
      }
    }
    const before = (await L()).shelf
    let sb = (await h.boxOf(ctx, '#shelf')).box
    const tp = await h.template(ctx)
    await m.move(tp.x, tp.y)
    await m.down()
    await m.move(tp.x - 100, tp.y - 200, { steps: 6 })
    await m.move(sb.x + sb.width - 6, sb.y + sb.height / 2, { steps: 8 })
    let g
    await h.eventually(ctx, async () => {
      ;[g] = await ghosts()
      h.assert(g && !g.labeled && !g.shown, 'modified: template ghost icon only')
    })
    await m.up()
    const t = await h.waitFor(ctx, async () => (await L()).shelf.find((id) => !before.includes(id)), 'template shelved')
    await h.settle(ctx)
    sameLook(g, await item(t), 'modified: template')
    await ctx.tie('close', '--tile', t)
    await h.waitGone(ctx, t)

    // Always: drags over items of varying widths. A board tile (custom title: labeled) along the
    // strip: at each slot's ghost centre (from the real boxes) the ghost is at that slot, under the
    // pointer, both ways; the strip keeps its size; it lands where shown, its item = the ghost.
    await h.setSettings(ctx, { shelfLabels: 'always' })
    const b = (await ctx.tie('add', 'terminal', '--at', a, '--side', 'r', '--title', 'bee')).id
    await h.waitShell(ctx, b)
    await away()
    const from = await h.titlePoint(ctx, b)
    await m.move(from.x, from.y)
    await m.down()
    const { board } = await L()
    await m.move(board.x + board.w / 2, board.y + board.h / 2, { steps: 6 })
    await h.settle(ctx)
    sb = (await h.boxOf(ctx, '#shelf')).box
    const shown = (await items()).filter((i) => !i.ghost)
    const G = await page.$eval('#shelf', (e) => parseFloat(getComputedStyle(e, '::before').width)) // the hint: the ghost's length
    const X = (k) => shown.slice(0, k).reduce((n, i) => n + i.r.width + GAP, 0)
    const order = [...shown.keys(), shown.length] // 0..n
    let shot = false
    for (const k of [...order, ...order.slice().reverse()]) {
      const x = sb.x + X(k) + G / 2
      await m.move(x, sb.y + sb.height / 2, { steps: 3 })
      await h.eventually(ctx, async () => {
        const all = await items()
        const gi = all.findIndex((i) => i.ghost)
        h.assert(gi === k, `slot ${k}: ghost at ${gi}`)
        const gr = all[gi].r
        h.assert(gr.left <= x && x <= gr.right, `slot ${k}: ghost under the pointer (${gr.left}..${gr.right}, ${x})`)
        const now = (await h.boxOf(ctx, '#shelf')).box
        near(now.width, sb.width, `slot ${k}: strip keeps its size`)
      })
      if (k === 3 && !shot) (shot = true), await ctx.shot('drag-labels')
    }
    const k = 3
    await m.move(sb.x + X(k) + G / 2, sb.y + sb.height / 2, { steps: 3 })
    await h.eventually(ctx, async () => h.assert((await items()).findIndex((i) => i.ghost) === k, `ghost at ${k}`))
    ;[g] = await ghosts()
    h.assert(g.labeled && g.text === 'bee', `board tile ghost labeled (${g.text})`)
    await m.up()
    await h.waitFor(ctx, async () => (await L()).shelf.indexOf(b) === k, `bee at ${k}`)
    await h.settle(ctx)
    sameLook(g, await item(b), 'always: board tile')

    // A group (two of different widths) to the strip's start: a ghost each, the strip's size held, each lands as shown.
    await away()
    await h.selectShelf(ctx, named, md)
    const p0 = await h.shelfItem(ctx, named)
    await m.move(p0.x, p0.y)
    await m.down()
    await m.move(board.x + board.w / 2, board.y + board.h / 2, { steps: 6 })
    await h.settle(ctx)
    sb = (await h.boxOf(ctx, '#shelf')).box
    await m.move(sb.x + 4, sb.y + sb.height / 2, { steps: 8 })
    let gs
    await h.eventually(ctx, async () => {
      gs = await ghosts()
      h.assert(gs.length === 2 && gs[0].text === 'notes.md' && gs[1].text === SHORT[named], `group: two ghosts, shelf order (${gs.map((g) => g.text)})`)
      near((await h.boxOf(ctx, '#shelf')).box.width, sb.width, 'group: strip keeps its size')
    })
    await ctx.shot('drag-group-labels')
    await m.up()
    await h.waitFor(ctx, async () => (await L()).shelf.slice(0, 2).join() === [md, named].join(), 'group at the start')
    await h.settle(ctx)
    sameLook(gs[0], await item(md), 'group first')
    sameLook(gs[1], await item(named), 'group second')
    await away()

    // List form (left bar, 160): short titles too, whatever the setting; narrow: icons only.
    await h.setBars(ctx, { top: E(), right: E(), bottom: { start: ['tabs'], end: [] }, left: { start: [], end: ['shelf', 'templates'] } })
    await h.eventually(ctx, async () => {
      const it = await item(web)
      h.assert(it.shown && it.text === '/docs/intro' && !it.cut, `list form: short title (${it.text})`)
    })
    await h.setBarSize(ctx, 'left', 40)
    await h.eventually(ctx, async () => {
      for (const it of await items()) h.assert(!it.shown, `narrow: ${it.id} icon only`)
    })
    await h.setBarSize(ctx, 'left', null)

    // Tabs floor (B1): where the shelf presses, the tab list keeps 25% of its bar (at least 140);
    // with room, both content-sized.
    await h.setBars(ctx, { top: E(), left: E(), right: E(), bottom: { start: ['tabs'], end: ['shelf', 'templates'] } })
    for (let i = 0; i < 10; i++) await ctx.tie('add', join(R, 'docs', 'notes.md'), '--shelved', '--title', `labeled item ${i}`)
    const tabCount = () => page.$$eval('.tab', (els) => els.length)
    for (let i = 0; i < 9; i++) {
      const c = await tabCount()
      await h.press(ctx, 'Meta+t')
      await h.waitFor(ctx, async () => (await tabCount()) === c + 1, 'new tab')
    }
    await h.press(ctx, 'Meta+1')
    const measure = (bar, v) =>
      page.evaluate(([bar, v]) => {
        const el = document.getElementById(bar)
        const cs = getComputedStyle(el)
        const content = v ? el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) : el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
        const tabs = document.getElementById('tabs').getBoundingClientRect()[v ? 'height' : 'width']
        const sh = document.getElementById('shelf')
        return { content, tabs, tabsFull: document.getElementById('tabs').scrollWidth, shelfCut: v ? sh.scrollHeight > sh.clientHeight + 1 : sh.scrollWidth > sh.clientWidth + 1, overflow: document.getElementById('tabs').classList.contains('overflow') }
      }, [bar, v])
    await h.resizeWindow(ctx, 1400, 700)
    await h.eventually(ctx, async () => {
      const r = await measure('bar-bottom', false)
      h.assert(r.shelfCut && r.overflow, `1400: shelf and tabs both cut (${JSON.stringify(r)})`)
      near(r.tabs, r.content * 0.25, '1400: tabs at 25% of the bar', 1)
    })
    await ctx.shot('tabs-floor-1400')
    await h.resizeWindow(ctx, 480, 700)
    await h.eventually(ctx, async () => {
      const r = await measure('bar-bottom', false)
      near(r.tabs, 140, '480: tabs at --tabs-min (25% is less)', 1)
    })
    // Room: never labels, the shelf small: both content-sized (tabs not cut).
    await h.setSettings(ctx, { shelfLabels: 'never' })
    await h.resizeWindow(ctx, 1400, 700)
    await h.eventually(ctx, async () => {
      const r = await measure('bar-bottom', false)
      h.assert(!r.shelfCut && !r.overflow, `room: nothing cut (${JSON.stringify(r)})`)
    })
    // Left bar, along y: 25% of the bar's height.
    await h.setBars(ctx, { top: E(), right: E(), bottom: E(), left: { start: ['tabs'], end: ['shelf', 'templates'] } })
    for (let i = 10; i < 18; i++) await ctx.tie('add', join(R, 'docs', 'notes.md'), '--shelved', '--title', `labeled item ${i}`)
    await h.resizeWindow(ctx, 900, 800)
    await h.eventually(ctx, async () => {
      const r = await measure('bar-left', true)
      h.assert(r.shelfCut && r.overflow, `left: shelf and tabs both cut (${JSON.stringify(r)})`)
      h.assert(r.content * 0.25 > 141, `left: 25% above the minimum (${r.content})`)
      near(r.tabs, r.content * 0.25, 'left: tabs at 25% of the bar', 1)
    })
    await ctx.shot('tabs-floor-left')
  } finally {
    await s.close()
    rmSync(R, { recursive: true, force: true })
  }
}
