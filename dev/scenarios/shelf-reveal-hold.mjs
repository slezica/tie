// A shown reveal stays put while its item moves along the bar (SHELF.md "Reveal and pin"): a rename
// of the pinned tile, renames of its neighbours (labels: items change width, the strip is end-aligned):
// the reveal's rect holds, #peak follows the item. It moves only when #peak could no longer point at
// the item from the reveal's edge: then centred on the item again.
export default async (ctx, h) => {
  const page = ctx.page
  await h.resizeWindow(ctx, 1400, 800)
  await h.setSettings(ctx, { shelfLabels: 'always' })
  const LONG = (i) => `quite a long custom title ${i}`
  const pinned = (await ctx.tie('add', 'terminal', '--shelved', '--title', 'p')).id
  const others = []
  for (let i = 0; i < 4; i++) others.push((await ctx.tie('add', 'terminal', '--shelved', '--title', LONG(i))).id)
  await ctx.tie('focus', '--tile', pinned)
  const read = () =>
    page.evaluate((id) => {
      const r = (e) => e.getBoundingClientRect().toJSON()
      const i = r(document.querySelector(`#shelf .item[data-id="${id}"]`))
      const p = r(document.getElementById('peak'))
      return { tile: r(document.querySelector(`.tile[data-id="${id}"]`)), item: i.x + i.width / 2, peak: p.x + p.width / 2, shown: getComputedStyle(document.getElementById('peak')).display !== 'none' }
    }, pinned)
  const near = (x, y, what, d = 1) => h.assert(Math.abs(x - y) <= d, `${what}: ${x} vs ${y}`)
  let was
  let renamed
  await h.eventually(ctx, async () => {
    was = await read()
    h.assert(was.shown, 'pinned: peak shown')
    near(was.tile.x + was.tile.width / 2, was.item, 'pinned: reveal centred on its item')
    near(was.peak, was.item, 'pinned: peak at the item')
  })

  // Its own rename: the item grows, its centre moves; the reveal holds, the peak follows.
  await ctx.tie('set', '--tile', pinned, '--title', LONG('p'))
  await h.eventually(ctx, async () => {
    const now = await read()
    h.assert(Math.abs(now.item - was.item) > 20, `rename: the item moved (${was.item} → ${now.item})`)
    near(now.tile.x, was.tile.x, 'rename: reveal held', 0.01)
    near(now.peak, now.item, 'rename: peak follows the item')
    renamed = now
  })

  // A neighbour shortened: the item shifts along the bar; still within the reveal's span: held.
  await ctx.tie('set', '--tile', others[0], '--title', 'x')
  await h.eventually(ctx, async () => {
    const now = await read()
    h.assert(now.item > renamed.item + 60, `neighbour: the item shifted (${renamed.item} → ${now.item})`)
    near(now.tile.x, was.tile.x, 'neighbour: reveal held', 0.01)
    near(now.peak, now.item, 'neighbour: peak follows the item')
  })

  // The rest shortened: the item ends past the reveal's span: the reveal moves to it (into the board).
  for (const id of others.slice(1)) await ctx.tie('set', '--tile', id, '--title', 'x')
  await h.eventually(ctx, async () => {
    const now = await read()
    h.assert(now.item > was.tile.x + was.tile.width, `far: the item past the old reveal (${now.item}, reveal to ${was.tile.x + was.tile.width})`)
    h.assert(now.tile.x > was.tile.x + 1, `far: reveal moved (${was.tile.x} → ${now.tile.x})`)
    near(now.peak, now.item, 'far: peak at the item')
    const { board } = await h.list(ctx)
    h.assert(now.tile.x + now.tile.width <= board.x + board.w + 0.5, 'far: reveal inside the board')
  })

  // Unpinned and pinned again: centred afresh (nothing kept from the last showing).
  await ctx.tie('focus', '--tile', (await h.list(ctx)).tiles.find((t) => t.location !== 'shelved').id)
  await ctx.tie('set', '--tile', others[1], '--title', LONG(1))
  await ctx.tie('focus', '--tile', pinned)
  await h.eventually(ctx, async () => {
    const now = await read()
    const { board } = await h.list(ctx)
    const want = Math.max(board.x, Math.min(now.item - now.tile.width / 2, board.x + board.w - now.tile.width))
    near(now.tile.x, want, 'again: centred on the item, clamped')
  })
}
