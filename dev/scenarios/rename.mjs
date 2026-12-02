// Inline rename (rename.ts): double-click on a tile's title text or on a tab makes the title the field. Enter /
// focus leaving apply, Escape discards; the terminal gets the keyboard back and never the Enter; an empty name =
// the automatic title (never an empty one); unchanged = nothing; a very long name: ellipsis, the tile's buttons
// and the tab's max width hold. The tab follows the text as it is typed, between its min and max; also in a side
// bar. Double-click on the rest of a tile's bar: expand, no field.
const E = () => ({ start: [], end: [] })
const LONG = 'a very long name '.repeat(20).trim() // 339 chars

export default async (ctx, h) => {
  const page = ctx.page
  const kb = page.keyboard
  const [a] = (await h.list(ctx)).tiles.map((t) => t.id)
  await h.waitShell(ctx, a)
  const titleSel = `.tile[data-id="${a}"] .titlebar .title`
  const titleOf = async (id) => (await h.tileOf(ctx, id)).title
  const inTerminal = () => page.evaluate(() => !!document.activeElement?.classList.contains('xterm-helper-textarea'))
  const field = (sel) => page.evaluate((sel) => {
    const e = document.querySelector(sel)
    const r = e.getBoundingClientRect()
    return { editing: e.classList.contains('editing'), focused: document.activeElement === e, text: e.textContent, w: r.width, right: r.right, clipped: e.scrollWidth > e.clientWidth, overflow: getComputedStyle(e).textOverflow }
  }, sel)
  const edit = async (sel, at) => {
    await page.mouse.dblclick(at.x, at.y)
    await h.eventually(ctx, async () => { const f = await field(sel); h.assert(f.editing && f.focused, `double-click: field focused (${JSON.stringify(f)})`) })
  }
  const ended = (sel) => h.waitFor(ctx, async () => !(await field(sel)).editing, `${sel}: field closed`)

  // A command typed, not run: no rename's Enter may run it.
  await kb.type('echo ran-$((40+2))')
  await h.waitText(ctx, a, /echo ran-\$/)
  const notRun = async (what) => h.assert(!/ran-42/.test(await h.screen(ctx, a)), `${what}: Enter did not reach the terminal`)

  // --- Tile title.
  const auto = await titleOf(a)
  // Enter with nothing changed: the title stays automatic (no custom title frozen).
  await edit(titleSel, await h.titleText(ctx, a))
  // (The automatic title may change meanwhile: the folder, then the shell's name.)
  h.assert([auto, await titleOf(a)].includes((await field(titleSel)).text), 'field starts from the shown title')
  h.assert((await h.state(ctx)).expanded == null, 'double-click on the title: no expand')
  await kb.press('Enter')
  await ended(titleSel)
  h.assert(await inTerminal(), 'Enter: keyboard back in the terminal')
  await ctx.tie('set', '--tile', a, '--icon', '🚀')
  await h.eventually(ctx, async () => h.assert((await h.tileOf(ctx, a)).icon === '🚀', 'icon set'))
  await page.mouse.click(...Object.values(await h.titlePoint(ctx, a)).slice(0, 2), { button: 'right' })
  await page.waitForSelector('.menu')
  h.assert(await page.isVisible('.menu-item:has-text("Reset")'), 'menu open')
  await kb.press('Escape')
  await ctx.tie('set', '--tile', a, '--icon', '')

  // Typing replaces (the text starts selected); Enter applies.
  await edit(titleSel, await h.titleText(ctx, a))
  await kb.type('my server')
  await ctx.shot('tile-editing')
  await kb.press('Enter')
  await h.eventually(ctx, async () => h.assert((await titleOf(a)) === 'my server', 'tile renamed'))
  h.assert(await inTerminal(), 'renamed: keyboard back in the terminal')
  await notRun('tile rename')

  // A title change from elsewhere during the edit: the field keeps its text; Escape: discarded, the title shown again.
  await edit(titleSel, await h.titleText(ctx, a))
  await kb.type('discarded')
  await ctx.tie('set', '--tile', a, '--title', 'from cli')
  await h.waitFor(ctx, async () => (await titleOf(a)) === 'from cli', 'title set by the CLI')
  h.assert((await field(titleSel)).text === 'discarded', 'field keeps its text under a title change')
  await kb.press('Escape')
  await ended(titleSel)
  h.assert((await field(titleSel)).text === 'from cli' && (await titleOf(a)) === 'from cli', 'Escape: nothing renamed, title shown')
  h.assert(await inTerminal(), 'Escape: keyboard back in the terminal')

  // Accepted: the edit wins over a change made meanwhile; unchanged text: the title as the edit began.
  for (const [typed, want] of [['kept', 'kept'], [null, 'kept']]) {
    await edit(titleSel, await h.titleText(ctx, a))
    if (typed) await kb.type(typed)
    await ctx.tie('set', '--tile', a, '--title', 'meanwhile')
    await h.waitFor(ctx, async () => (await titleOf(a)) === 'meanwhile', 'title set meanwhile')
    await kb.press('Enter')
    await ended(titleSel)
    h.assert((await titleOf(a)) === want && (await field(titleSel)).text === want, `accepted edit wins (${typed}): ${await titleOf(a)}`)
  }

  // Focus leaving (a click into the terminal) applies.
  await edit(titleSel, await h.titleText(ctx, a))
  await kb.type('by blur')
  const body = await h.boxOf(ctx, `.tile[data-id="${a}"] .body`)
  await page.mouse.click(body.x, body.y)
  await h.eventually(ctx, async () => h.assert((await titleOf(a)) === 'by blur', 'click away applies'))
  await ended(titleSel)

  // Empty: the automatic title, never an empty one. Spaces only: the same.
  for (const keys of [['Backspace'], [' ', ' ']]) {
    await ctx.tie('set', '--tile', a, '--title', 'custom')
    await h.waitFor(ctx, async () => (await titleOf(a)) === 'custom', 'custom title')
    await edit(titleSel, await h.titleText(ctx, a))
    for (const k of keys) await kb.press(k === ' ' ? 'Space' : k)
    if (keys[0] === 'Backspace') {
      const f = await field(titleSel)
      h.assert(f.text === '' && f.w > 0, `empty field keeps room for the caret (${f.w})`)
    }
    await kb.press('Enter')
    await ended(titleSel)
    await h.eventually(ctx, async () => { const t = await titleOf(a); h.assert(t && t.trim() && t !== 'custom', `empty name: automatic title (${JSON.stringify(t)})`) })
  }

  // Very long: while typed the field stays inside the bar (no ellipsis, buttons in place); applied: ellipsis.
  const buttons = async () => {
    const r = await h.rectOf(ctx, a)
    const c = (await h.boxOf(ctx, `.tile[data-id="${a}"] .btn.close`)).box
    const f = await field(titleSel)
    h.assert(c.x + c.width <= r.x + r.w && f.right <= c.x, `long title: inside the bar, before the buttons (${f.right} vs ${c.x})`)
    return f
  }
  await edit(titleSel, await h.titleText(ctx, a))
  await kb.insertText(LONG)
  let f = await buttons()
  h.assert(f.clipped && f.overflow === 'clip', `long text in the field: clipped, no ellipsis (${JSON.stringify(f)})`)
  await ctx.shot('tile-long-editing')
  await kb.press('Enter')
  await h.eventually(ctx, async () => h.assert((await titleOf(a)) === LONG, 'long name applied'))
  f = await buttons()
  h.assert(f.clipped && f.overflow === 'ellipsis', `long title: ellipsis (${JSON.stringify(f)})`)
  await ctx.shot('tile-long')
  await notRun('long rename')

  // The rest of the bar: expand (two tiles), no field.
  const b = (await ctx.tie('add', 'terminal', '--at', a, '--side', 'r')).id
  await h.waitShell(ctx, b)
  await ctx.tie('set', '--tile', a, '--title', 'short')
  await ctx.tie('focus', '--tile', a)
  const ts = await h.titleSpace(ctx, a)
  await page.mouse.dblclick(ts.x, ts.y)
  await h.eventually(ctx, async () => h.assert((await h.state(ctx)).expanded === a, 'double-click on the empty bar: expand'))
  h.assert(!(await field(titleSel)).editing, 'double-click on the empty bar: no field')
  await ctx.tie('close', '--tile', b)
  await h.waitGone(ctx, b)
  await ctx.tie('focus', '--tile', a)

  // --- Tabs.
  const tab = (await h.list(ctx)).tab
  const tabSel = `.tab[data-space="${tab}"]`
  const tSel = `${tabSel} .tab-title`
  const tabTitle = async () => (await h.list(ctx)).tabs.find((t) => t.id === tab).title
  const tabW = async () => (await h.boxOf(ctx, tabSel)).box.width
  const tabs = async (bar) => {
    const autoTab = await tabTitle()
    await edit(tSel, await h.boxOf(ctx, tabSel))
    h.assert((await field(tSel)).text === autoTab, 'tab field starts from the shown title')
    // The tab follows the text: grows, stops at its max, shrinks; empty: its min, still a tab.
    await kb.type('abc')
    const w3 = await tabW()
    await kb.type('defghijkl')
    const w12 = await tabW()
    await kb.insertText(LONG)
    const wMax = await tabW()
    f = await field(tSel)
    await ctx.shot(`tab-${bar}-long-editing`)
    await kb.press('Meta+a')
    await kb.press('Backspace')
    const w0 = await tabW()
    h.assert((await field(tSel)).text === '' && (await field(tSel)).w > 0, 'empty tab field keeps room for the caret')
    if (bar === 'bottom') {
      h.assert(w12 > w3 + 20, `tab grows as typed (${w3} → ${w12})`)
      h.assert(wMax > w12 && wMax <= 200.5, `tab stops at its max (${wMax})`)
      h.assert(w0 < w3 && w0 >= 20, `tab shrinks to its min when empty (${w0})`)
    } else h.assert(w3 === w12 && w12 === wMax && wMax === w0, `side bar: the row keeps its width (${[w3, w12, wMax, w0]})`)
    h.assert(f.clipped && f.overflow === 'clip', `long text in the tab field: clipped, no ellipsis (${JSON.stringify(f)})`)
    // Empty: the automatic title.
    await kb.press('Enter')
    await ended(tSel)
    h.assert((await tabTitle()) === autoTab && (await field(tSel)).text === autoTab, `empty tab name: automatic title (${await tabTitle()})`)
    h.assert(await inTerminal(), 'tab Enter: keyboard back in the terminal')
    // Rename, Escape, long.
    await edit(tSel, await h.boxOf(ctx, tabSel))
    await kb.type('work')
    await kb.press('Enter')
    await h.eventually(ctx, async () => h.assert((await tabTitle()) === 'work', 'tab renamed'))
    const wWork = await tabW()
    await edit(tSel, await h.boxOf(ctx, tabSel))
    await kb.type('discarded, and longer')
    await kb.press('Escape')
    await ended(tSel)
    h.assert((await tabTitle()) === 'work' && (await field(tSel)).text === 'work' && (await tabW()) === wWork, 'tab Escape: nothing renamed, size back')
    await edit(tSel, await h.boxOf(ctx, tabSel))
    await kb.insertText(LONG)
    await page.mouse.click(body.x, body.y) // focus leaving applies
    await h.eventually(ctx, async () => h.assert((await tabTitle()) === LONG, 'long tab name applied'))
    await ended(tSel)
    f = await field(tSel)
    h.assert(f.clipped && f.overflow === 'ellipsis', `long tab title: ellipsis (${JSON.stringify(f)})`)
    const w = await tabW()
    const barBox = (await h.boxOf(ctx, '#tabs')).box
    h.assert(bar === 'bottom' ? w <= 200.5 : w <= barBox.width, `long tab title: the tab keeps its max (${w})`)
    h.assert(await page.isVisible('#tab-add'), 'long tab title: + still shown')
    await ctx.shot(`tab-${bar}-long`)
    await notRun(`tab rename (${bar})`)
    // Back to automatic for the next round.
    await edit(tSel, await h.boxOf(ctx, tabSel))
    await kb.press('Backspace')
    await kb.press('Enter')
    await ended(tSel)
  }
  await tabs('bottom')
  await h.setBars(ctx, { top: E(), bottom: E(), left: { start: ['tabs'], end: [] }, right: { start: ['shelf', 'templates'], end: [] } })
  await tabs('left')
}
