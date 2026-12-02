// Collapse in col split (bar) and row split (vertical strip); the button says Collapse / Uncollapse;
// a title click uncollapses; a collapsed active tile takes no keys; a collapsed tile left alone on
// the board drops its collapse.
export default async (ctx, h) => {
  const [a, b] = await h.threeWaySplit(ctx)
  const btnTitle = (id) => ctx.page.$eval(`.tile[data-id="${id}"] .btn.collapse`, (e) => e.title)
  h.assert((await btnTitle(b)) === 'Collapse', `button: Collapse (${await btnTitle(b)})`)
  await h.clickButton(ctx, b, 'collapse')
  const l = await h.list(ctx)
  h.assert(l.tiles.find((t) => t.id === b).collapsed, 'b collapsed')
  h.assert((await h.rectOf(ctx, b)).h <= 32, 'horizontal bar')
  h.assert((await btnTitle(b)) === 'Uncollapse', `button: Uncollapse (${await btnTitle(b)})`)
  await ctx.shot('collapsed-horizontal')
  await h.clickButton(ctx, a, 'collapse')
  h.assert((await h.rectOf(ctx, a)).w <= 32, 'vertical strip')
  await ctx.shot('collapsed-vertical')
  // Click on a collapsed bar uncollapses.
  const ra = await h.rectOf(ctx, a)
  await ctx.page.mouse.click(ra.x + ra.w / 2, ra.y + 200)
  await h.eventually(ctx, async () => h.assert(!(await h.list(ctx)).tiles.find((t) => t.id === a).collapsed, 'click uncollapses'))

  // Focusing a collapsed tile: keys must not keep going to the previous terminal.
  const x = (await ctx.tie('add', 'terminal', '--at', a, '--side', 'r')).id
  await h.waitShell(ctx, x)
  await h.clickButton(ctx, x, 'collapse')
  await ctx.tie('focus', '--tile', a)
  await h.press(ctx, 'Meta+ArrowRight')
  await h.eventually(ctx, async () => h.assert((await h.list(ctx)).active === x, 'collapsed tile active'))
  // refocus blurs (a collapsed tile takes no keys): nothing inside a tile keeps the focus.
  const who = (f) => (f === a ? `${f} (a, the previous tile)` : f === x ? `${f} (x, the collapsed tile)` : f)
  await h.eventually(ctx, async () => {
    const f = await h.focused(ctx)
    h.assert(f === 'BODY', `keys go nowhere (focus: ${who(f)})`)
  })

  // A collapsed tile left alone on the board drops its collapse (fresh tab: just its terminal).
  await h.press(ctx, 'Meta+t')
  await h.waitFor(ctx, async () => (await h.list(ctx)).tabs.length === 2, 'new tab')
  const lone = (await h.list(ctx)).active
  const q = (await ctx.tie('add', 'terminal', '--at', lone, '--side', 'r')).id
  await h.settle(ctx)
  await h.clickButton(ctx, lone, 'collapse')
  h.assert((await h.state(ctx)).collapsed.includes(lone), 'precondition: lone collapsed beside q')
  await ctx.tie('close', '--tile', q)
  h.assert(!(await h.state(ctx)).collapsed.includes(lone), 'sole tile not collapsed')
  await ctx.tie('add', 'terminal', '--at', lone, '--side', 'r')
  await h.eventually(ctx, async () => h.assert((await h.rectOf(ctx, lone)).w > 100, 'stays uncollapsed on next split'))
}
