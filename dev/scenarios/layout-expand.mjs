// Expand (LAYOUT.md "Expand"): the tile drawn over the board (a single tile's rect) on its own layer;
// the layout under it untouched (rects, tree), hidden, no borders, its terminals running; floats
// above and usable (moved with shift, activated: the expansion stays); the unexpand button accented.
// Toggles: button, title double-click, cmd+E. Focus never reaches a hidden tile (keys; tie focus:
// error). New slotted tiles land hidden (split, tie add), floats show; tie move works on the hidden
// layout. Drags: the board takes no drop (forbidden ghost, no preview), the shelf does; the expanded
// tile dragged onto the shelf ends it. A collapsed tile expands full size, its collapse back after.
// Per tab (a sole tile too). An expanded float: below the other floats, its own rect kept; closing
// the expanded tile ends it.
export default async (ctx, h) => {
  const page = ctx.page
  const L = () => h.list(ctx)
  const S = () => h.state(ctx)
  const info = async (id) => (await L()).tiles.find((t) => t.id === id)
  const cls = (id) => page.$eval(`.tile[data-id="${id}"]`, (e) => e.className)
  const near = (p, r) => Math.abs(p.x - r.x) < 2 && Math.abs(p.y - r.y) < 2 && Math.abs(p.w - r.w) < 2 && Math.abs(p.h - r.h) < 2
  const fmt = (r) => JSON.stringify(r)
  const top = (x, y) => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('.tile')?.dataset.id ?? null, [x, y])
  const visibility = (id) => page.$eval(`.tile[data-id="${id}"]`, (e) => getComputedStyle(e).visibility)
  const borders = () => page.$$eval('#borders .border', (bs) => bs.length)
  const btn = (id, name) => page.$eval(`.tile[data-id="${id}"] .btn.${name}`, (e) => ({ color: getComputedStyle(e).color, title: e.title, shown: getComputedStyle(e).display !== 'none' }))
  const accent = await page.evaluate(() => {
    const d = document.body.appendChild(document.createElement('div'))
    d.style.color = 'var(--accent)'
    const c = getComputedStyle(d).color
    d.remove()
    return c
  })
  const ticks = async (id) => Math.max(0, ...[...(await h.screen(ctx, id)).matchAll(/tick(\d+)/g)].map((m) => Number(m[1])))

  // a | b over c, plus a ticker under b (a terminal printing all along) and a float.
  const [a, b, c] = await h.threeWaySplit(ctx)
  const tk = (await ctx.tie('add', 'terminal', '--at', b, '--side', 'b', '--cmd', 'i=0; while [ $i -lt 3000 ]; do i=$((i+1)); echo tick$i; sleep 0.05; done')).id
  const fl = (await ctx.tie('add', 'terminal', '--float')).id
  await h.waitShell(ctx, fl)
  await h.waitText(ctx, tk, /tick\d/)
  await h.settle(ctx)
  const tree0 = (await S()).tree
  const before = {}
  for (const id of [a, b, tk]) before[id] = await h.rectOf(ctx, id)
  const board = (await L()).board
  h.assert((await borders()) > 0, 'precondition: borders between slotted tiles')
  h.assert((await btn(c, 'expand')).title === 'Expand', 'button: Expand')

  // Button: c expanded, active. The layout under it as it was (tree, rects), hidden; no borders.
  await h.clickButton(ctx, c, 'expand')
  await h.eventually(ctx, async () => {
    const s = await S()
    h.assert(s.expanded === c && s.active === c, `c expanded + active (${s.expanded}, ${s.active})`)
    h.assert(near(await h.rectOf(ctx, c), board), `c takes the board ${fmt(await h.rectOf(ctx, c))}`)
    h.assert(/\bexpanded\b/.test(await cls(c)) && (await visibility(c)) === 'visible', 'c drawn')
    for (const id of [a, b, tk]) {
      h.assert(near(await h.rectOf(ctx, id), before[id]), `${id} keeps its rect under c (${fmt(await h.rectOf(ctx, id))})`)
      h.assert((await info(id)).hidden && (await visibility(id)) === 'hidden', `${id} hidden`)
    }
    h.assert(JSON.stringify(s.tree) === JSON.stringify(tree0), 'tree untouched')
    h.assert((await borders()) === 0, 'no borders')
    h.assert(!(await info(fl)).hidden && (await visibility(fl)) === 'visible', 'float shown')
  })
  // Indicator: the expanded tile's button accented, saying Unexpand; another tile's plain.
  h.assert((await btn(c, 'expand')).color === accent && (await btn(c, 'expand')).title === 'Unexpand', `c's button accented, Unexpand (${fmt(await btn(c, 'expand'))}, accent ${accent})`)
  h.assert((await btn(fl, 'expand')).color !== accent && (await btn(fl, 'expand')).title === 'Expand', `float's button plain (${fmt(await btn(fl, 'expand'))})`)
  // A hidden terminal keeps running (its xterm too).
  const t0 = await ticks(tk)
  await h.eventually(ctx, async () => h.assert((await ticks(tk)) > t0 + 5, `hidden ticker runs (${t0} → ${await ticks(tk)})`), 5000)

  // A float moves while expanded (shift drag): left of the board's center.
  let rf = await h.rectOf(ctx, fl)
  const grab = await h.titlePoint(ctx, fl)
  const dx = -Math.round(rf.x - board.x - 40)
  await h.drag(ctx, grab, { x: grab.x + dx, y: grab.y }, { shift: true })
  await h.eventually(ctx, async () => {
    const r = await h.rectOf(ctx, fl)
    h.assert(Math.abs(r.x - (rf.x + dx)) < 3 && (await info(fl)).state === 'floating', `float moved (${fmt(r)})`)
    h.assert((await S()).expanded === c, 'still expanded')
  })
  rf = await h.rectOf(ctx, fl)
  // Layers: the float above the expanded tile, the expanded tile above the hidden layout.
  h.assert((await top(rf.x + rf.w / 2, rf.y + rf.h / 2)) === fl, 'float above the expanded tile')
  const corner = { x: board.x + board.w - 30, y: board.y + board.h - 30 }
  h.assert((await top(corner.x, corner.y)) === c, `expanded tile over the hidden layout (${await top(corner.x, corner.y)})`)
  await ctx.shot('expanded-float')

  // Focus keys: only the expanded tile and the floats. From c: left → the float; from the float:
  // nothing hidden is reached (left, up, down), right → c.
  await h.press(ctx, 'Meta+ArrowLeft')
  await h.waitActive(ctx, fl)
  h.assert((await S()).expanded === c, 'activating a float keeps the expansion')
  for (const k of ['Meta+ArrowLeft', 'Meta+ArrowUp', 'Meta+ArrowDown']) {
    await h.press(ctx, k)
    await h.settle(ctx)
    h.assert((await L()).active === fl && (await h.focused(ctx)) === fl, `${k} from the float: stays (active ${(await L()).active}, focus ${await h.focused(ctx)})`)
  }
  await h.press(ctx, 'Meta+ArrowRight')
  await h.waitActive(ctx, c)
  await h.eventually(ctx, async () => h.assert((await h.focused(ctx)) === c, `keys to c (${await h.focused(ctx)})`))
  // Swap keys: the expanded tile neither swaps nor is swapped.
  await h.press(ctx, 'Meta+Shift+ArrowLeft')
  await h.settle(ctx)
  h.assert((await info(fl)).state === 'floating' && (await info(c)).state === 'slotted' && (await S()).expanded === c, 'swap key from the expanded tile: nothing')

  // New slotted tiles land hidden; the expansion and the focus stay (split, tie add). A new float shows.
  const n0 = (await L()).tiles.length
  await h.press(ctx, 'Meta+d')
  const n1 = await h.waitFor(ctx, async () => (await L()).tiles.find((t) => ![a, b, c, tk, fl].includes(t.id))?.id, 'split: a new tile')
  await h.eventually(ctx, async () => {
    const s = await S()
    h.assert(h.leafIds(s.tree).includes(n1) && (await info(n1)).hidden, 'split: in the layout, hidden')
    h.assert(s.expanded === c && s.active === c, `split: expansion + focus stay (${s.expanded}, ${s.active})`)
  })
  const n2 = (await ctx.tie('add', 'terminal')).id
  const n3 = (await ctx.tie('add', 'terminal', '--float')).id
  await h.waitShell(ctx, n3)
  await h.eventually(ctx, async () => {
    const s = await S()
    h.assert((await info(n2)).hidden && (await visibility(n2)) === 'hidden', 'tie add: hidden')
    h.assert(!(await info(n3)).hidden && (await visibility(n3)) === 'visible', 'tie add --float: shown')
    h.assert(s.expanded === c && s.active === c && (await L()).tiles.length === n0 + 3, `tie add: expansion + focus stay (${s.expanded}, ${s.active})`)
  })
  await ctx.tie('close', '--tile', n3)

  // tie focus on a hidden tile: refused, nothing changes. tie move: the hidden layout, no focus change.
  const err = await h.tieError(ctx, 'focus', '--tile', a)
  h.assert(err && /expanded/.test(err), `tie focus on a hidden tile: error (${err})`)
  h.assert((await L()).active === c && (await S()).expanded === c, 'tie focus refused: nothing changed')
  await ctx.tie('move', '--tile', n2, '--at', a, '--side', 'b')
  await h.eventually(ctx, async () => {
    const s = await S()
    h.assert(JSON.stringify(s.tree).indexOf(n2) > 0 && (await info(n2)).hidden && s.active === c && s.expanded === c, `tie move: in the hidden layout, focus stays (${s.active})`)
  })

  // Drags: the board takes no drop (ghost: forbidden sign, no preview); the shelf does.
  const ghost = () => page.$eval('#ghost', (g) => ({ shown: getComputedStyle(g).display !== 'none', forbidden: g.classList.contains('forbidden'), sign: getComputedStyle(g.querySelector('.no-drop')).display !== 'none' }))
  const preview = () => page.$eval('#preview', (p) => getComputedStyle(p).display !== 'none')
  await ctx.tie('move', '--tile', n2, '--shelve')
  await h.waitTile(ctx, n2, (t) => t.state === 'shelved', 'n2 shelved')
  const shelf0 = (await S()).shelf.join()
  await h.drag(ctx, await h.shelfItem(ctx, n2), { x: board.x + board.w - 120, y: board.y + board.h / 2 }, {
    during: async () => {
      const g = await ghost()
      h.assert(g.shown && g.forbidden && g.sign && !(await preview()), `shelf item over the board: forbidden (${fmt(g)})`)
      await ctx.shot('forbidden')
    },
  })
  h.assert((await info(n2)).state === 'shelved' && (await S()).shelf.join() === shelf0, 'dropped on the board: nothing')
  h.assert(!(await ghost()).shown && !(await ghost()).forbidden, 'ghost gone after the drop')
  const count = (await L()).tiles.length
  await h.drag(ctx, await h.template(ctx), { x: board.x + board.w - 120, y: board.y + board.h / 2 }, {
    during: async () => h.assert((await ghost()).forbidden && !(await preview()), 'template over the board: forbidden'),
  })
  await h.settle(ctx)
  h.assert((await L()).tiles.length === count, 'template dropped on the board: no tile')
  // The expanded tile itself: the board refused (even with shift), the shelf taken: the expansion ends.
  const ct = await h.titlePoint(ctx, c)
  await h.drag(ctx, ct, { x: ct.x + 200, y: ct.y + 200 }, { shift: true, during: async () => h.assert((await ghost()).forbidden, 'expanded tile over the board (shift): forbidden') })
  h.assert((await info(c)).state === 'slotted' && (await S()).expanded === c, 'expanded tile dropped on the board: nothing')
  await h.shelve(ctx, c)
  await h.eventually(ctx, async () => {
    const s = await S()
    h.assert((await info(c)).state === 'shelved' && s.expanded === null, `expanded tile shelved: expansion ended (${s.expanded})`)
    h.assert(!(await info(a)).hidden && (await visibility(a)) === 'visible' && (await borders()) > 0, 'layout shown again, borders back')
  })
  // Unexpanded: every terminal's grid fits its pty (the hidden ones never re-laid out).
  await h.assertPtySizes(ctx)
  await ctx.tie('close', '--tile', tk)

  // A collapsed tile: expanded full size (collapse button hidden; a title click doesn't uncollapse
  // it); its collapse back on unexpand. cmd+E toggles the active tile.
  await h.clickButton(ctx, b, 'collapse')
  await h.eventually(ctx, async () => h.assert((await S()).collapsed.includes(b) && (await h.rectOf(ctx, b)).h <= 32, 'b collapsed'))
  await h.clickButton(ctx, b, 'expand')
  await h.eventually(ctx, async () => {
    const s = await S()
    h.assert(s.expanded === b && s.collapsed.includes(b), `b expanded, its collapse kept (${s.expanded}, ${fmt(s.collapsed)})`)
    h.assert(near(await h.rectOf(ctx, b), board) && !/collapsed/.test(await cls(b)), `b full size ${fmt(await h.rectOf(ctx, b))}`)
    h.assert(!(await btn(b, 'collapse')).shown, 'collapse button hidden')
  })
  const bs = await h.titleSpace(ctx, b)
  await page.mouse.click(bs.x, bs.y)
  await h.settle(ctx)
  h.assert((await S()).expanded === b && (await S()).collapsed.includes(b), 'title click on the expanded tile: still expanded, collapse kept')
  await h.press(ctx, 'Meta+e')
  await h.eventually(ctx, async () => {
    const s = await S()
    h.assert(s.expanded === null && s.collapsed.includes(b) && (await h.rectOf(ctx, b)).h <= 32, `cmd+E: unexpanded, b collapsed again (${fmt(await h.rectOf(ctx, b))})`)
  })
  await h.clickButton(ctx, b, 'collapse')

  // Title double-click toggles (off the title's text).
  await ctx.tie('focus', '--tile', a)
  let ts = await h.titleSpace(ctx, a)
  await page.mouse.dblclick(ts.x, ts.y)
  await h.eventually(ctx, async () => h.assert((await S()).expanded === a, 'dblclick: expanded'))
  ts = await h.titleSpace(ctx, a)
  await page.mouse.dblclick(ts.x, ts.y)
  await h.eventually(ctx, async () => h.assert((await S()).expanded === null, 'dblclick again: unexpanded'))

  // Per tab: a expanded in tab 1; a new tab's sole tile expands too (cmd+E); each kept across switches.
  await h.press(ctx, 'Meta+e')
  await h.eventually(ctx, async () => h.assert((await S()).expanded === a, 'cmd+E: a expanded'))
  await h.press(ctx, 'Meta+t')
  await h.waitFor(ctx, async () => (await L()).tabs.length === 2, 'new tab')
  const lone = (await L()).active
  await h.waitShell(ctx, lone)
  h.assert((await S()).expanded === null, 'new tab: nothing expanded')
  await h.press(ctx, 'Meta+e')
  await h.eventually(ctx, async () => h.assert((await S()).expanded === lone && near(await h.rectOf(ctx, lone), board), 'sole tile expanded'))
  await h.press(ctx, 'Meta+1')
  await h.eventually(ctx, async () => h.assert((await L()).tabs[0].current && (await S()).expanded === a && (await info(b)).hidden, 'tab 1: a still expanded'))
  await h.press(ctx, 'Meta+2')
  await h.eventually(ctx, async () => h.assert((await L()).tabs[1].current && (await S()).expanded === lone, 'tab 2: lone still expanded'))
  await h.press(ctx, 'Meta+e')
  await h.eventually(ctx, async () => h.assert((await S()).expanded === null, 'lone unexpanded'))

  // An expanded float: below the other floats (even raised last), the slotted tile hidden; its own
  // rect back after.
  const f1 = (await ctx.tie('add', 'terminal', '--float')).id
  await h.waitShell(ctx, f1)
  const f2 = (await ctx.tie('add', 'terminal', '--float')).id
  await h.waitShell(ctx, f2)
  await ctx.tie('focus', '--tile', f1) // raised above f2 (same default rect)
  await h.settle(ctx)
  const rf1 = await h.rectOf(ctx, f1)
  const rf2 = await h.rectOf(ctx, f2)
  await h.press(ctx, 'Meta+e')
  await h.eventually(ctx, async () => {
    h.assert((await S()).expanded === f1 && near(await h.rectOf(ctx, f1), board), `float f1 expanded over the board ${fmt(await h.rectOf(ctx, f1))}`)
    h.assert((await top(rf2.x + rf2.w / 2, rf2.y + rf2.h / 2)) === f2, 'the other float above it')
    h.assert((await info(lone)).hidden && (await visibility(lone)) === 'hidden', 'slotted tile hidden under the expanded float')
  })
  await ctx.shot('expanded-float-under-float')
  await h.press(ctx, 'Meta+e')
  await h.eventually(ctx, async () => h.assert((await S()).expanded === null && near(await h.rectOf(ctx, f1), rf1), `f1 back to its rect ${fmt(await h.rectOf(ctx, f1))}`))
  // Closing the expanded tile ends the expansion.
  await h.press(ctx, 'Meta+e')
  await h.eventually(ctx, async () => h.assert((await S()).expanded === f1, 'f1 expanded again'))
  await ctx.tie('close', '--tile', f1)
  await h.waitGone(ctx, f1)
  await h.eventually(ctx, async () => h.assert((await S()).expanded === null && !(await info(lone)).hidden && (await visibility(lone)) === 'visible', 'closed: expansion ended, lone shown'))
}
