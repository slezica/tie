// Search guards (SECURITY.md "Find"): the query goes to the searched tile's frame only (another tile's viewer, an attacker frame see nothing); results back are numbers for the tile's latest search only: text-bearing or malformed results dropped and logged, stale ones ignored, kinds without search refuse them; the counter is text.
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

export default async (ctx, h) => {
  const dir = join(process.cwd(), 'tmp', `sec-search-${process.pid}`)
  mkdirSync(dir, { recursive: true })
  const md = join(dir, 'doc.md')
  writeFileSync(md, '# Secret search\n\nneedle one\n\nneedle two\n')
  try {
    const a = (await ctx.tie('add', md)).id
    const b = (await ctx.tie('add', md)).id
    const p = (await ctx.tie('add', 'probe')).id
    const fa = await h.contentFrame(ctx, a)
    const fb = await h.contentFrame(ctx, b)
    const fp = await h.contentFrame(ctx, p)
    await h.waitFor(ctx, async () => (await h.mdState(ctx, b)).text.includes('needle two'), 'b rendered')

    // Kinds without search (the probe): cmd+F does nothing.
    await ctx.tie('focus', '--tile', p)
    await h.waitActive(ctx, p)
    await h.press(ctx, 'Meta+f')
    await h.settle(ctx)
    h.assert(!(await h.findOf(ctx, p)), 'probe: no search box')

    // Search in a: the query reaches a's viewer only.
    await ctx.tie('focus', '--tile', a)
    await h.waitActive(ctx, a)
    await h.openFind(ctx)
    await ctx.page.keyboard.type('needle')
    await h.waitFind(ctx, a, '1/2')
    h.assert((await fa.evaluate(() => window.viewer.find.query)) === 'needle', 'a searched')
    const leak = { b: await fb.evaluate(() => ({ q: window.viewer.find.query, n: CSS.highlights.get('tie-find')?.size ?? 0 })), probe: await fp.evaluate(() => JSON.stringify(window.probe.received)) }
    h.assert(leak.b.q === '' && leak.b.n === 0 && !leak.probe.includes('needle') && !leak.probe.includes('tie:find'), `no other tile got the query: ${JSON.stringify(leak)}`)

    // Results from a's frame (its realm can post anything over its port).
    const id = (await h.findOf(ctx, a)).kind.id
    const post = (m) => fa.evaluate((m) => window.viewer.port.postMessage(m), m)
    const counter = async () => (await h.findOf(ctx, a)).counter
    const dropped = () => (ctx.appLog().match(/\[security\] dropped request/g) ?? []).length
    const d0 = dropped()
    await post({ verb: 'found', id, current: 1, total: 2, query: '<img src=x onerror=alert(1)>' }) // text back: never
    await post({ verb: 'found', id, current: 3, total: 2 }) // current past the total
    await post({ verb: 'found', id, current: '1', total: 2 })
    await h.waitFor(ctx, () => dropped() >= d0 + 3, 'malformed results dropped and logged')
    // An earlier search's result, then a malformed one: once that one is logged, the first was handled (one port, in order).
    await post({ verb: 'found', id: id - 1, current: 2, total: 9 })
    await post({ verb: 'found', id })
    await h.waitFor(ctx, () => dropped() >= d0 + 4, 'marker dropped')
    h.assert((await counter()) === '1/2', `stale result ignored: ${await counter()}`)
    await post({ verb: 'found', id, current: 2, total: 7 }) // positive control: numbers for this search
    await h.waitFind(ctx, a, '2/7')
    h.assert(await ctx.page.evaluate((id) => document.querySelector(`.tile[data-id="${id}"] .find-count`).children.length === 0, a), 'counter is text')

    // Results from a kind without search: refused (logged), no box.
    await fp.evaluate(() => window.probe.port.postMessage({ verb: 'found', id: 1, current: 1, total: 1 }))
    await h.waitFor(ctx, () => /\[security\] unhandled request \S+ found/.test(ctx.appLog()), 'probe found: unhandled, logged')
    h.assert(!(await h.findOf(ctx, p)), 'still no box on the probe')

    // After dismiss, results are ignored (no search in progress).
    await ctx.page.keyboard.press('Escape')
    await h.waitFor(ctx, async () => !(await h.findOf(ctx, a)).open, 'closed')
    await post({ verb: 'found', id: (await h.findOf(ctx, a)).kind.id, current: 1, total: 1 })
    await h.settle(ctx)
    h.assert((await h.findOf(ctx, a)).result === null, 'closed box takes no results')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
