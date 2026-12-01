// Search in markdown and text tiles (TILES.md "Find", K2: in the viewer frame, CSS Custom Highlight API): a selection is not the query (U8), counter, highlights, matches across inline elements, Enter / Shift+Enter wrap, scroll rule (stays when visible, 1/3 forward, 2/3 back; horizontal in text), live updates re-run without moving the view (U5), dismiss clears, reopen keeps the query, cmd+F from the frame; image and hex: cmd+F does nothing (U9).
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const NEEDLES = { 10: 'a needle here', 40: 'a **nee**dle split by bold', 42: 'needle again', 100: 'last NEEDLE' }

export default async (ctx, h) => {
  const dir = join(process.cwd(), 'tmp', `search-viewers-${process.pid}`)
  mkdirSync(dir, { recursive: true })
  const md = join(dir, 'doc.md')
  let extra = ''
  const write = () => writeFileSync(md, ['# Search', '', ...Array.from({ length: 120 }, (_, i) => `Paragraph ${i}: ${NEEDLES[i] ?? 'plain filler text'}.`).flatMap((p) => [p, '']), extra].join('\n'))
  write()
  const txt = join(dir, 'code.txt')
  writeFileSync(txt, Array.from({ length: 300 }, (_, i) => `${i} ` + (i % 25 === 0 && i ? 'x'.repeat(400) + ' needle' : 'nothing')).join('\n'))
  writeFileSync(join(dir, 'bytes.bin'), Buffer.from([0, 1, 2, 3, 0x6e, 0x65, 0x65, 0x64, 0x6c, 0x65, 0, 0]))
  writeFileSync(join(dir, 'dot.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'))
  try {
    const m = (await ctx.tie('add', md, '--focus')).id
    const f = await h.contentFrame(ctx, m)
    await h.waitFor(ctx, async () => (await h.mdState(ctx, m)).text.includes('Paragraph 119'), 'markdown rendered')
    // The scroll rule (D1a): the current match's top at 1/3 (forward) or 2/3 (back) of the view, clamped.
    const placed = (v, third, what) => {
      const want = Math.max(0, Math.min(v.max, Math.round(v.current.top + v.y - (v.h * third) / 3)))
      h.assert(Math.abs(v.y - want) <= 1, `${what}: match at ${third}/3 (scroll ${v.y}, want ${want}, match top ${v.current.top}, view ${v.h})`)
    }
    const stays = (v, y, what) => h.assert(v.y === y && v.current.top >= 0 && v.current.bottom <= v.h, `${what}: view stays (${y} → ${v.y})`)
    const step = async (key, counter) => {
      await ctx.page.keyboard.press(key)
      await h.waitFind(ctx, m, counter)
      return h.findView(f)
    }

    // A selection in the tile is not the query (U8).
    await f.evaluate(() => getSelection().selectAllChildren(document.querySelector('#doc p')))
    await h.openFind(ctx)
    h.assert((await h.findInput(ctx)).value === '', 'selection ignored: empty box')
    await ctx.page.keyboard.type('needle')
    await h.waitFind(ctx, m, '1/4') // NEEDLE counts (lower-case query), "**nee**dle" too (one paragraph)
    let v = await h.findView(f)
    h.assert(v.n === 4 && v.current && v.y === 0, `typed: 4 highlights, first on screen, view at the top: ${JSON.stringify(v)}`)
    v = await step('Enter', '2/4') // paragraph 40, below
    placed(v, 1, 'next')
    const y40 = v.y
    v = await step('Enter', '3/4') // paragraph 42, on screen
    stays(v, y40, 'next, on screen')
    v = await step('Enter', '4/4')
    placed(v, 1, 'next again')
    v = await step('Enter', '1/4') // wraps
    placed(v, 1, 'next wraps')
    v = await step('Shift+Enter', '4/4') // wraps back
    placed(v, 2, 'previous wraps')
    v = await step('Shift+Enter', '3/4')
    placed(v, 2, 'previous')
    await ctx.shot('markdown')

    // Live update (U5): one more match; recounted, the view doesn't move.
    const y0 = v.y
    extra = 'Appended needle.'
    write()
    await h.waitFind(ctx, m, '3/5')
    v = await h.findView(f)
    h.assert(v.n === 5 && v.y === y0, `live update: 5 highlights, view kept: ${JSON.stringify(v)}`)

    // Dismiss: highlights gone, keys to the frame.
    await ctx.page.keyboard.press('Escape')
    await h.waitFor(ctx, async () => !(await h.findOf(ctx, m)).open && (await h.findView(f)).n === 0, 'Esc: closed, highlights gone')
    await h.waitFor(ctx, async () => (await h.focused(ctx)) === m, 'keys back to the markdown tile')
    // Reopen (U6): the query selected, searched again.
    await h.openFind(ctx)
    const inp = await h.findInput(ctx)
    h.assert(inp.value === 'needle' && inp.start === 0 && inp.end === 6, `reopen: last query selected: ${JSON.stringify(inp)}`)
    await h.waitFor(ctx, async () => (await h.findOf(ctx, m)).counter?.endsWith('/5') && (await h.findView(f)).n === 5, 'reopen: searched again')
    // Keys to the frame (box open), then cmd+F: the box again, query selected (U7).
    await ctx.tie('focus', '--tile', m)
    await h.waitFor(ctx, async () => !(await h.findOf(ctx, m)).focused, 'keys to the frame')
    await h.openFind(ctx)
    h.assert((await h.findInput(ctx)).end === 6, 'cmd+F from the frame: query selected')

    // Text: lines don't wrap; a match past the right edge scrolls sideways into view (clear of the gutter).
    const t = (await ctx.tie('add', txt, '--focus')).id
    const tf = await h.contentFrame(ctx, t)
    await h.waitFor(ctx, () => tf.evaluate(() => window.text?.lines === 300), 'text rendered')
    await h.openFind(ctx)
    h.assert((await h.findInput(ctx)).value === '', 'each tile has its own box')
    await ctx.page.keyboard.type('needle')
    await h.waitFind(ctx, t, '1/11')
    const tv = await h.findView(tf)
    const gutter = await tf.evaluate(() => document.getElementById('gutter').getBoundingClientRect().right)
    h.assert(tv.n === 11 && tv.x > 0 && tv.current.left >= gutter && tv.current.right <= tv.w, `text: scrolled sideways to the match: ${JSON.stringify(tv)} gutter ${gutter}`)
    await ctx.shot('text')
    // The markdown tile's box is still open with its own query.
    h.assert((await h.findOf(ctx, m)).open && (await h.findOf(ctx, m)).query === 'needle', 'markdown box kept')

    // Image, hex: no search (U9): no box, focus unchanged.
    for (const file of ['dot.png', 'bytes.bin']) {
      const id = (await ctx.tie('add', join(dir, file), '--focus')).id
      await h.contentFrame(ctx, id)
      await h.waitActive(ctx, id)
      await h.press(ctx, 'Meta+f')
      await h.settle(ctx)
      h.assert(!(await h.findOf(ctx, id)) && !(await ctx.page.evaluate(() => document.activeElement?.classList.contains('find-input'))), `${file}: cmd+F does nothing`)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
