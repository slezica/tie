// Search in a terminal (TILES.md "Find", K1: @xterm/addon-search): cmd+F box, counter, highlights, Enter / Shift+Enter wrap around, scroll rule (stays when visible, 1/3 forward, 2/3 back), smart case, output re-runs the search (U5), Esc only in the box, cmd+F back to the box, dismiss clears, reopen keeps the query, first match = closest before when none after.
export default async (ctx, h) => {
  const [a] = (await h.list(ctx)).tiles.map((t) => t.id)
  await h.waitShell(ctx, a)
  // 600 lines, "needle" on 100, 300, 305, 590 (the command line itself never holds the word).
  await ctx.page.keyboard.type('n=nee; for i in $(seq 1 600); do case $i in 100|300|305|590) echo "line $i ${n}dle";; *) echo "line $i";; esac; done; echo done-$((1+1))\n')
  await h.waitText(ctx, a, 'done-2')

  const kind = async () => (await h.findOf(ctx, a)).kind
  const clamp = (y, k) => Math.max(0, Math.min(k.baseY, y))
  // Enter / Shift+Enter in the box, then the counter.
  const step = async (key, counter) => {
    await ctx.page.keyboard.press(key)
    await h.waitFind(ctx, a, counter)
    return kind()
  }
  // The scroll rule (D1b): `was` = viewportY before; the match's row placed or the view kept.
  const placed = (k, third, what) => h.assert(k.viewportY === clamp(Math.round(k.match.start.y - (k.rows * third) / 3), k), `${what}: match row ${k.match.start.y} at ${third}/3 of ${k.rows} rows (viewport ${k.viewportY}, base ${k.baseY})`)
  const stays = (k, was, what) => h.assert(k.viewportY === was && k.match.start.y >= was && k.match.end.y < was + k.rows, `${what}: view stays (${was} → ${k.viewportY}, match row ${k.match?.start.y})`)

  await h.openFind(ctx)
  h.assert((await h.findInput(ctx)).value === '', 'first open: empty box')
  let k0 = await kind()
  await ctx.page.keyboard.type('needle')
  // Typing: the first match at or after the view's top (line 590, on screen): the view stays.
  let k = (await h.waitFind(ctx, a, '4/4')).kind
  stays(k, k0.viewportY, 'typing, match on screen')
  h.assert(k.viewportY === k.baseY, `at the bottom: ${JSON.stringify(k)}`)
  await h.waitFor(ctx, async () => (await kind()).highlights >= 1, 'matches highlighted (decorations drawn)')
  await ctx.shot('typed')

  let was = k.viewportY
  k = await step('Shift+Enter', '3/4') // line 305: above the view
  placed(k, 2, 'previous')
  was = k.viewportY
  k = await step('Shift+Enter', '2/4') // line 300: 5 rows above, on screen
  stays(k, was, 'previous, on screen')
  k = await step('Shift+Enter', '1/4') // line 100
  placed(k, 2, 'previous again')
  k = await step('Shift+Enter', '4/4') // wraps to the last
  placed(k, 2, 'previous wraps')
  k = await step('Enter', '1/4') // wraps to the first
  placed(k, 1, 'next wraps')
  h.assert(k.viewportY > 0, 'line 100 placed, not clamped')
  k = await step('Enter', '2/4')
  placed(k, 1, 'next')
  was = k.viewportY
  k = await step('Enter', '3/4')
  stays(k, was, 'next, on screen')
  await ctx.shot('next')

  // Smart case (U4): an upper-case letter = case-sensitive. cmd+F in the box selects the query
  // (main passes it to a focused text field): typing replaces it.
  await h.press(ctx, 'Meta+f')
  h.assert((await h.findInput(ctx)).end === 6, 'cmd+F in the box selects the query')
  await ctx.page.keyboard.type('Needle')
  await h.waitFind(ctx, a, '0/0')
  h.assert(await ctx.page.evaluate((id) => document.querySelector(`.tile[data-id="${id}"] .find`).classList.contains('none'), a), 'no match: counter marked')
  await h.press(ctx, 'Meta+f')
  await ctx.page.keyboard.type('needle')
  await h.waitFind(ctx, a, '2/4') // no current match left: the first at or after the view's top (300, 305 on screen)

  // Keys back to the terminal (box stays open). Output while open: the search runs again (U5).
  await ctx.tie('focus', '--tile', a)
  await h.waitFor(ctx, async () => (await h.focused(ctx)) === a, 'terminal focused')
  await ctx.page.keyboard.type('echo ${n}dle-new\n')
  await h.waitFor(ctx, async () => (await h.findOf(ctx, a)).counter?.endsWith('/5'), 'output re-ran the search: 5 matches')
  // Esc in the terminal is the terminal's (U3): the box stays.
  await h.press(ctx, 'Escape')
  await ctx.sleep(300) // nothing happens meanwhile
  h.assert((await h.findOf(ctx, a)).open, 'Esc in the content leaves the box open')
  // cmd+F from the content: the box again, query selected (U7).
  await h.openFind(ctx)
  const inp = await h.findInput(ctx)
  h.assert(inp.value === 'needle' && inp.start === 0 && inp.end === 6, `cmd+F from the content selects the query: ${JSON.stringify(inp)}`)

  // Dismiss (Esc in the box): closed, highlights and the match selection gone, keys to the terminal.
  await ctx.page.keyboard.press('Escape')
  await h.waitFor(ctx, async () => !(await h.findOf(ctx, a)).open, 'Esc closes the box')
  await h.waitFor(ctx, async () => (await h.focused(ctx)) === a, 'keys back to the terminal')
  k = await kind()
  h.assert(k.highlights === 0 && k.match === null, `dismiss clears: ${JSON.stringify(k)}`)
  h.assert(!(await ctx.page.evaluate((id) => document.querySelector(`.tile[data-id="${id}"] .xterm-selection div`) !== null, a)), 'no selection left')

  // More output, no match on screen. Reopen (U6): the last query, selected, searched again: no
  // match at or after the view's top, so the closest before (the newest), placed at 1/3.
  // (Leading space: bash still holds the Esc above as a Meta prefix; M-space is harmless.)
  await ctx.page.keyboard.type(' for i in $(seq 1 80); do echo pad; done; echo done-$((2+1))\n')
  await h.waitText(ctx, a, 'done-3')
  await h.openFind(ctx)
  const again = await h.findInput(ctx)
  h.assert(again.value === 'needle' && again.start === 0 && again.end === 6, `reopen: last query selected: ${JSON.stringify(again)}`)
  k = (await h.waitFind(ctx, a, '5/5')).kind
  placed(k, 1, 'reopen: closest before')
  await ctx.shot('reopened')
  // The × closes too.
  await ctx.page.click(`.tile[data-id="${a}"] .find-btn[data-find="close"]`)
  await h.waitFor(ctx, async () => !(await h.findOf(ctx, a)).open && (await kind()).highlights === 0, 'close button clears')
}
