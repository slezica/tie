// Shelf hover reveal: the pointer travels from the item into the reveal and it stays (terminal,
// markdown frame, browser guest); keys stay with the active tile until a click inside, which pins
// and interacts; leaving item + reveal + band (or the window) dismisses; title bar Pin / Unpin; a pin
// survives outside clicks, focus keys, tie focus; reveal above an expanded tile; a shelved terminal's pty
// size never changes (hover, pin, unpin: one reveal size). Hidden window: real pointer input into frames and guests.
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from '../lib.mjs'

export const hiddenWindow = true

export default async (ctx, h) => {
  const page = ctx.page
  const L = () => h.list(ctx)
  const info = async (id) => (await L()).tiles.find((t) => t.id === id)
  const revealed = async () => (await ctx.tie('state')).revealed
  // Tile under a point (the reveal must take the pointer, and be on top).
  const under = (x, y) => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('.tile')?.dataset.id ?? null, [x, y])
  const center = async (id) => {
    const r = await h.rectOf(ctx, id)
    return { x: r.x + r.w / 2, y: r.y + r.h * 0.6 }
  }
  // Pointer: onto the item, then straight into the reveal (across the gap and the peak).
  const into = async (id) => {
    await h.hoverShelf(ctx, id)
    const p = await center(id)
    await page.mouse.move(p.x, p.y, { steps: 25 })
    await h.settle(ctx)
    return p
  }
  const away = async () => {
    await page.mouse.move(60, 300, { steps: 10 })
    await h.settle(ctx)
  }

  const dir = join(ROOT, 'tmp', `shelf-reveal-${process.pid}`)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'doc.md'), '# Reveal\n\nSome text.\n')
  const s = await h.site(ctx, () => '<!doctype html><title>Guest</title><body style="margin:0;height:100vh;background:#c33">guest</body>')
  try {
    const [a] = (await L()).tiles.map((t) => t.id)
    const c = (await ctx.tie('add', 'terminal', '--shelve')).id
    const md = (await ctx.tie('add', join(dir, 'doc.md'), '--shelve')).id
    const w = (await ctx.tie('add', s.url + '/', '--shelve')).id
    await h.waitShell(ctx, c)
    await h.waitTile(ctx, md, (t) => t.doc?.rev, 'markdown loaded')
    await h.waitTile(ctx, w, (t) => t.web?.ready && !t.web.loading, 'guest loaded')

    // A shelved terminal's pty size: the same hidden, revealed, pinned, unpinned (SHELF.md: reveal size
    // independent of the item; shelved tiles stay laid out at it).
    const ptySize = async (id) => {
      const t = (await info(id)).term
      return `${t.pty?.cols}x${t.pty?.rows} (xterm ${t.cols}x${t.rows})`
    }
    await h.assertPtySizes(ctx)
    const size0 = await ptySize(c)
    const sameSize = async (what) => h.assert((await ptySize(c)) === size0, `${what}: pty size ${await ptySize(c)}, was ${size0}`)

    // Terminal: hover the item, move into the reveal: kept, takes the pointer, not the keys.
    let p = await into(c)
    await sameSize('hover reveal')
    h.assert((await revealed()) === c, 'terminal reveal kept while the pointer moves into it')
    h.assert((await under(p.x, p.y)) === c, 'hover reveal takes the pointer')
    let l = await L()
    h.assert(l.active === a && !(await info(c)).pinned, 'hover neither pins nor activates')
    await page.keyboard.type('echo to-a\n')
    await h.waitFor(ctx, async () => (await h.screen(ctx, a)).includes('to-a'), 'keys stay with the active tile')
    h.assert(!(await h.screen(ctx, c)).includes('to-a'), 'hover reveal gets no keys')
    await ctx.shot('hover-in-reveal')

    // Click inside: pins + activates; typing reaches its terminal; the pin survives leaving.
    await page.mouse.click(p.x, p.y)
    await h.eventually(ctx, async () => {
      l = await L()
      h.assert((await info(c)).pinned && l.active === c, 'click in hover reveal pins + activates')
    })
    await page.keyboard.type('echo reveal-$((6*7))\n')
    await h.waitFor(ctx, async () => (await h.screen(ctx, c)).includes('reveal-42'), 'typed into the revealed terminal')
    await sameSize('pinned')
    await away()
    h.assert((await info(c)).pinned && (await revealed()) === null, 'pin survives the pointer leaving')
    await h.clickShelf(ctx, c) // item click: unpin
    h.assert(!(await info(c)).pinned, 'item click unpins')
    await away()
    await sameSize('unpinned, hidden')

    // Leaving dismisses: out of the reveal's far side; back over the band to the item, then along the toolbar.
    await into(c)
    await away()
    h.assert((await revealed()) === null, 'leaving the reveal dismisses')
    p = await into(c)
    const it = await h.shelfItem(ctx, c)
    await page.mouse.move(it.x, it.y, { steps: 15 })
    await h.settle(ctx)
    h.assert((await revealed()) === c, 'back across the band to the item: kept')
    await page.mouse.move(it.x - 200, it.y, { steps: 6 })
    await h.eventually(ctx, async () => h.assert((await revealed()) === null, 'along the toolbar, off the item: dismissed'))

    // Markdown (content frame): kept while the pointer is over the frame; a click inside pins.
    p = await into(md)
    await page.mouse.move(p.x + 40, p.y + 30, { steps: 5 })
    await h.settle(ctx)
    h.assert((await revealed()) === md, 'markdown reveal kept over its frame')
    await away()
    h.assert((await revealed()) === null, 'leaving the frame and the reveal dismisses')
    await into(md)
    await h.clickIn(ctx, await h.contentFrame(ctx, md), 'h1')
    l = await L()
    h.assert((await info(md)).pinned && l.active === md, `click in markdown reveal pins + activates (active ${l.active})`)
    await ctx.shot('markdown-pinned')
    const mp = await center(md)
    await page.mouse.click(60, 300) // click outside: terminal a
    await h.eventually(ctx, async () => {
      l = await L()
      h.assert(l.active === a && (await info(md)).pinned, `outside click activates a, pin stays (active ${l.active})`)
    })
    h.assert((await under(mp.x, mp.y)) === md, 'pinned markdown stays on top')
    await h.clickButton(ctx, md, 'pin') // Unpin
    l = await L()
    h.assert(!(await info(md)).pinned && l.active === a, 'Unpin button unpins')
    await away()

    // Browser (guest): kept over the guest; a real click inside pins.
    p = await into(w)
    await page.mouse.move(p.x - 30, p.y + 20, { steps: 5 })
    await h.settle(ctx)
    h.assert((await revealed()) === w, 'browser reveal kept over its guest')
    await page.mouse.click(p.x - 30, p.y + 20)
    await h.eventually(ctx, async () => {
      l = await L()
      h.assert((await info(w)).pinned && l.active === w, `click in browser reveal pins + activates (active ${l.active})`)
    })
    await h.clickShelf(ctx, w)
    h.assert(!(await info(w)).pinned, 'unpinned')
    await away()

    // Title bar Pin / Unpin: hidden on the board, shown on reveals.
    const pinBtn = (id) => page.evaluate((id) => {
      const b = document.querySelector(`.tile[data-id="${id}"] .btn.pin`)
      return b && getComputedStyle(b).display !== 'none' ? b.title : null
    }, id)
    h.assert((await pinBtn(a)) === null, 'no pin button on a board tile')
    p = await into(c)
    h.assert((await pinBtn(c)) === 'Pin', 'hover reveal shows Pin')
    await h.clickButton(ctx, c, 'pin')
    l = await L()
    h.assert((await info(c)).pinned && l.active === c && (await pinBtn(c)) === 'Unpin', 'Pin button pins + activates')
    await away()
    // Pin survives focus keys, tie focus of a board tile, and a click on a board terminal.
    await h.press(ctx, 'Meta+ArrowLeft')
    await h.eventually(ctx, async () => {
      l = await L()
      h.assert(l.active === a && (await info(c)).pinned && (await under(p.x, p.y)) === c, `focus key: a active, pin stays on top (active ${l.active})`)
    })
    await page.mouse.click(p.x, p.y) // back into the pinned reveal
    await h.eventually(ctx, async () => h.assert((await L()).active === c, 'click in pinned reveal activates it'))
    await ctx.tie('focus', '--tile', a)
    await h.eventually(ctx, async () => {
      l = await L()
      h.assert(l.active === a && (await info(c)).pinned, 'tie focus of a board tile keeps the pin')
    })
    await page.mouse.click(p.x, p.y)
    await h.waitActive(ctx, c)
    await page.mouse.click(60, 300) // terminal a
    await h.eventually(ctx, async () => {
      l = await L()
      h.assert(l.active === a && (await info(c)).pinned && (await under(p.x, p.y)) === c, 'click on a board terminal: pin stays on top')
    })
    await page.keyboard.type('echo after-pin\n')
    await h.waitFor(ctx, async () => (await h.screen(ctx, a)).includes('after-pin'), 'keys go to the clicked terminal')
    await page.mouse.click(p.x, p.y)
    await h.waitActive(ctx, c)
    await h.clickButton(ctx, c, 'pin') // Unpin while active: focus moves back to the board
    l = await L()
    h.assert(!(await info(c)).pinned && l.active === a, `Unpin button unpins, focusNext (active ${l.active})`)
    await away()

    // Pointer leaving the window ends a hover reveal.
    p = await into(c)
    const vw = await page.evaluate(() => window.innerWidth)
    await page.mouse.move(vw + 20, p.y, { steps: 8 })
    await h.eventually(ctx, async () => h.assert((await revealed()) === null, 'leaving the window dismisses'))
    await away()
    // The document reporting the pointer gone while it is in the band (the toolbar strip between
    // item and board is a window drag region: macOS takes the pointer there) keeps the reveal.
    p = await into(c)
    const it2 = await h.shelfItem(ctx, c)
    const rr = await h.rectOf(ctx, c)
    await page.evaluate(([x, y]) => document.documentElement.dispatchEvent(new PointerEvent('pointerleave', { clientX: x, clientY: y })), [it2.x, (rr.y + rr.h + it2.y) / 2])
    await h.settle(ctx)
    h.assert((await revealed()) === c, 'document pointerleave inside the band (drag region) keeps the reveal')
    await page.evaluate(([x, y]) => document.documentElement.dispatchEvent(new PointerEvent('pointerleave', { clientX: x, clientY: y })), [it2.x - 200, it2.y])
    await h.eventually(ctx, async () => h.assert((await revealed()) === null, 'document pointerleave outside the zone dismisses'))
    await away()

    // Above an expanded tile; the pin survives keyboard focus moving off it.
    await h.clickButton(ctx, a, 'expand')
    p = await into(c)
    h.assert((await under(p.x, p.y)) === c, 'hover reveal above the expanded tile')
    await page.mouse.click(p.x, p.y)
    await h.waitActive(ctx, c)
    await h.press(ctx, 'Meta+ArrowLeft')
    await h.eventually(ctx, async () => {
      l = await L()
      h.assert(l.active === a && (await info(a)).expanded, `focus key moves to the expanded tile (active ${l.active})`)
    })
    h.assert((await info(c)).pinned && (await under(p.x, p.y)) === c, 'pinned reveal stays on top after a focus change')
    await sameSize('pinned over an expanded tile, after the rest')
    await h.assertPtySizes(ctx)
    await ctx.shot('pinned-over-expanded')
  } finally {
    await s.close()
    rmSync(dir, { recursive: true, force: true })
  }
}
