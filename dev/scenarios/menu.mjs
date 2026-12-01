// Right-click title: rename + set icon (empty = automatic), reset; also on a shelf item; Escape / outside click
// close it; keyboard focus returns to the terminal, which never gets the field's Enter. Double-click on the
// title's text: the rename field alone; on the rest of the bar: zoom.
export default async (ctx, h) => {
  const [a] = (await h.list(ctx)).tiles.map((t) => t.id)
  await h.waitShell(ctx, a)
  // A command typed, not run: the rename's Enter must not run it.
  await ctx.page.keyboard.type('echo ran-$((40+2))')
  await h.waitText(ctx, a, /echo ran-\$/)
  const p = await h.titlePoint(ctx, a)
  const meta = async (id) => { const t = await h.tileOf(ctx, id); return { title: t.title, icon: t.icon } }
  const menuOpen = () => ctx.page.isVisible('.menu')
  const openOn = async (at) => {
    await ctx.page.mouse.click(at.x, at.y, { button: 'right' })
    await ctx.page.waitForSelector('.menu')
  }
  const choose = (label) => ctx.page.locator('.menu-item', { hasText: label }).click()
  await ctx.page.mouse.click(p.x, p.y, { button: 'right' })
  await ctx.shot('menu')
  await ctx.page.locator('.menu-item', { hasText: 'Rename' }).click()
  await ctx.page.keyboard.type('my server')
  await ctx.page.keyboard.press('Enter')
  h.assert((await h.focused(ctx)) === a, `terminal refocused after rename: ${await h.focused(ctx)}`)
  // The terminal has the keyboard again: a marker typed after the Enter echoes; the command never ran.
  await ctx.page.keyboard.type('-typed')
  await h.waitText(ctx, a, /-typed/)
  h.assert(!/ran-42/.test(await h.screen(ctx, a)), 'rename Enter did not reach the terminal')
  await ctx.page.keyboard.press('Control+c')

  // Double-click on the title's text: the rename field, nothing else; on the empty bar: zoom.
  const b = (await ctx.tie('add', 'terminal', '--at', a, '--side', 'r')).id
  await h.waitShell(ctx, b)
  await ctx.tie('focus', '--tile', a)
  const tt = await h.titleText(ctx, a)
  await ctx.page.mouse.dblclick(tt.x, tt.y)
  await ctx.page.waitForSelector('.menu-input')
  h.assert(!(await ctx.page.isVisible('.menu-item')), 'double-click on the title: the field alone')
  h.assert((await h.state(ctx)).zoomed == null, 'double-click on the title: no zoom')
  await ctx.shot('dblclick-rename')
  await ctx.page.keyboard.type('by double click')
  await ctx.page.keyboard.press('Enter')
  await h.eventually(ctx, async () => h.assert((await meta(a)).title === 'by double click', 'renamed by double-click'))
  h.assert((await h.focused(ctx)) === a, 'terminal refocused after the double-click rename')
  const ts = await h.titleSpace(ctx, a)
  await ctx.page.mouse.dblclick(ts.x, ts.y)
  await h.eventually(ctx, async () => h.assert((await h.state(ctx)).zoomed === a, 'double-click on the empty bar: zoom'))
  h.assert(!(await menuOpen()), 'double-click on the empty bar: no field')
  await ctx.tie('close', '--tile', b)
  await h.waitGone(ctx, b)
  await ctx.tie('set', '--tile', a, '--title', 'my server')
  await ctx.page.mouse.click(p.x, p.y, { button: 'right' })
  await ctx.page.locator('.menu-item', { hasText: 'Set icon' }).click()
  await ctx.page.keyboard.type('🚀')
  await ctx.page.keyboard.press('Enter')
  await h.eventually(ctx, async () => {
    const t = (await h.list(ctx)).tiles[0]
    h.assert(t.title === 'my server' && t.icon === '🚀', 'renamed + icon')
  })

  // Closing without a choice: Escape, a click outside; Escape in the rename field: nothing renamed.
  await openOn(p)
  await ctx.page.keyboard.press('Escape')
  await h.waitFor(ctx, async () => !(await menuOpen()), 'Escape closes the menu')
  await openOn(p)
  const rb = (await h.list(ctx)).board
  await ctx.page.mouse.click(rb.x + rb.w / 2, rb.y + rb.h / 2) // a's body
  await h.waitFor(ctx, async () => !(await menuOpen()), 'outside click closes the menu')
  await openOn(p)
  await choose('Rename')
  await ctx.page.keyboard.type('discarded')
  await ctx.page.keyboard.press('Escape')
  await h.waitFor(ctx, async () => !(await menuOpen()), 'Escape closes the rename field')
  h.assert((await meta(a)).title === 'my server', 'Escape: title kept')
  h.assert((await h.focused(ctx)) === a, `terminal refocused after Escape: ${await h.focused(ctx)}`)

  // Empty rename: back to the automatic title (the icon stays).
  await openOn(p)
  await choose('Rename')
  await ctx.page.keyboard.press('Backspace') // the field starts selected
  await ctx.page.keyboard.press('Enter')
  // (The automatic title itself may change meanwhile: the folder, then the shell's name.)
  await h.eventually(ctx, async () => {
    const m = await meta(a)
    h.assert(m.title && m.title !== 'my server' && m.icon === '🚀', `empty rename: automatic title (${JSON.stringify(m)})`)
  })

  // On a shelf item: the same menu. Rename, then reset title & icon.
  await ctx.tie('move', '--tile', a, '--shelve')
  await ctx.shot('shelved-custom')
  const item = await h.shelfItem(ctx, a)
  await openOn(item)
  await choose('Rename')
  await ctx.page.keyboard.type('parked')
  await ctx.page.keyboard.press('Enter')
  await h.eventually(ctx, async () => {
    h.assert((await meta(a)).title === 'parked', 'renamed from the shelf')
    h.assert((await ctx.page.getAttribute(`.item[data-id="${a}"]`, 'title')) === 'parked', 'shelf item tooltip follows')
  })
  await openOn(item)
  await choose('Reset title & icon')
  await h.eventually(ctx, async () => {
    const m = await meta(a)
    h.assert(m.title && m.title !== 'parked' && m.icon === '', `reset: automatic title and icon (${JSON.stringify(m)})`)
  })
  await openOn(item)
  h.assert(!(await ctx.page.isVisible('.menu-item:has-text("Reset")')), 'nothing custom: no Reset entry')
  await ctx.page.keyboard.press('Escape')
  await h.waitFor(ctx, async () => !(await menuOpen()), 'menu closed')
}
