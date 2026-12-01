// Search in html tiles (TILES.md "Find", K4: the bootstrap searches the page): works on a page whose scripts are blocked ("Scripts blocked"), counter, highlights without touching the page's DOM, Enter / Shift+Enter wrap, scroll rule, a reload (live) re-runs the search (U5), dismiss clears.
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

export default async (ctx, h) => {
  const dir = join(process.cwd(), 'tmp', `search-html-${process.pid}`)
  mkdirSync(dir, { recursive: true })
  const page = join(dir, 'page.html')
  const write = (n) =>
    writeFileSync(page, `<!doctype html><html><head><meta charset="utf-8"><title>t</title><script>document.title = 'ran'</script></head><body onload="x()">
${Array.from({ length: n }, (_, i) => `<p>Row ${i} ${i % 30 === 0 ? 'has a <b>Nee</b>dle' : 'plain'}</p>`).join('\n')}
<script src="x.js"></script></body></html>`)
  write(150)
  try {
    const id = (await ctx.tie('add', page, '--root', dir, '--focus')).id // root = its folder: watched for the live reload
    let f = await h.htmlFrame(ctx, id)
    await h.waitTile(ctx, id, (t) => t.page.blocked > 0, 'scripts blocked tag')
    const nodes = await f.evaluate(() => document.getElementsByTagName('*').length)
    await h.openFind(ctx)
    await ctx.page.keyboard.type('needle')
    await h.waitFind(ctx, id, '1/5')
    let v = await h.findView(f)
    h.assert(v.n === 5 && v.y === 0, `page searched, scripts blocked: ${JSON.stringify(v)}`)
    const page1 = await f.evaluate(() => ({ title: document.title, nodes: document.getElementsByTagName('*').length, sheets: document.adoptedStyleSheets.length }))
    h.assert(page1.title === 't' && page1.nodes === nodes && page1.sheets === 1, `no page script ran, no DOM change (highlights + one constructed sheet): ${JSON.stringify(page1)}`)

    const placed = (v, third, what) => {
      const want = Math.max(0, Math.min(v.max, Math.round(v.current.top + v.y - (v.h * third) / 3)))
      h.assert(Math.abs(v.y - want) <= 1, `${what}: match at ${third}/3 (scroll ${v.y}, want ${want})`)
    }
    await ctx.page.keyboard.press('Enter')
    await h.waitFind(ctx, id, '2/5')
    await ctx.page.keyboard.press('Enter')
    await h.waitFind(ctx, id, '3/5') // row 60: below the first screen
    placed(await h.findView(f), 1, 'next')
    await ctx.page.keyboard.press('Shift+Enter')
    await ctx.page.keyboard.press('Shift+Enter')
    await ctx.page.keyboard.press('Shift+Enter')
    await h.waitFind(ctx, id, '5/5') // wrapped back to the last
    placed(await h.findView(f), 2, 'previous wraps')
    await ctx.shot('html')

    // Live reload (the file changed): the page reloads, the search runs again on it (U5).
    const reloads = (await h.tileOf(ctx, id)).page.reloads
    write(200)
    await h.waitTile(ctx, id, (t) => t.page.reloads > reloads && t.page.ready, 'reloaded')
    await h.waitFor(ctx, async () => (await h.findOf(ctx, id)).counter?.endsWith('/7'), 'reload: searched again (7 matches)')
    f = await h.htmlFrame(ctx, id)
    h.assert((await h.findView(f)).n === 7, 'reloaded page highlighted')

    // Dismiss: highlights gone.
    await ctx.page.keyboard.press('Escape')
    await h.waitFor(ctx, async () => !(await h.findOf(ctx, id)).open && (await h.findView(f)).n === 0, 'Esc: closed, highlights gone')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
