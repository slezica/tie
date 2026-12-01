// Search in browser tiles (TILES.md "Find", K3: Chromium's find in page on the guest): counter from found-in-page, Enter / Shift+Enter wrap, smart case, the query typed in the UI's box (the page sees no key, no selection), a navigation re-runs the search (U5), Esc clears and gives the keys back to the page.
export default async (ctx, h) => {
  const rows = Array.from({ length: 150 }, (_, i) => `<p>Row ${i} ${i % 20 === 0 ? 'with needle' : 'plain'}${i === 75 ? ' NEEDLE' : ''}</p>`).join('')
  const keys = `<script>window.__keys = []; addEventListener('keydown', (e) => window.__keys.push(e.key))</script>`
  const s = await h.site(ctx, (p) => (p === '/a' ? `<!doctype html><title>A</title>${keys}${rows}` : p === '/b' ? `<!doctype html><title>B</title>${keys}<p>needle one</p><p>needle two</p>` : null))
  try {
    const b = (await ctx.tie('add', s.url + '/a', '--focus')).id
    let g = await h.guestPage(ctx, b)
    await h.waitActive(ctx, b)
    await h.openFind(ctx)
    await ctx.page.keyboard.type('needle')
    await h.waitFind(ctx, b, '1/9', 6000) // 8 rows + NEEDLE (lower-case query: any case)
    await ctx.page.keyboard.press('Enter')
    await h.waitFind(ctx, b, '2/9')
    await ctx.page.keyboard.press('Shift+Enter')
    await ctx.page.keyboard.press('Shift+Enter')
    await h.waitFind(ctx, b, '9/9') // wraps
    await ctx.page.keyboard.press('Enter')
    await h.waitFind(ctx, b, '1/9') // and back
    // Smart case: NEEDLE only.
    await h.press(ctx, 'Meta+f')
    await ctx.page.keyboard.type('NEEDLE')
    await h.waitFind(ctx, b, '1/1')
    const seen = await g.evaluate(() => ({ keys: window.__keys, sel: String(getSelection()) }))
    h.assert(seen.keys.length === 0 && seen.sel === '', `the page saw no key and no selection: ${JSON.stringify(seen)}`)
    await ctx.shot('browser')

    // Navigation while open (U5): the new page is searched.
    await h.press(ctx, 'Meta+f')
    await ctx.page.keyboard.type('needle')
    await h.waitFor(ctx, async () => (await h.findOf(ctx, b)).counter?.endsWith('/9'), 'all case again: 9') // Chromium starts at its active match
    await g.evaluate((u) => (location.href = u), s.url + '/b')
    await h.waitFind(ctx, b, '1/2', 6000) // from its first match

    // Esc: closed, Chromium's find stopped (no selection left), keys back to the page.
    await ctx.page.keyboard.press('Escape')
    await h.waitFor(ctx, async () => !(await h.findOf(ctx, b)).open && (await h.findOf(ctx, b)).kind.request === 0, 'Esc: closed, find stopped')
    await h.waitFor(ctx, async () => (await h.focused(ctx)) === b, 'keys back to the guest')
    g = await h.guestPage(ctx, b)
    h.assert((await g.evaluate(() => String(getSelection()))) === '', 'no selection left in the page')
  } finally {
    await s.close()
  }
}
