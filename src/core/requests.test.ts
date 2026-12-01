import { describe, it, expect } from 'vitest'
import { parseRequest, needsGesture, type Verb } from './requests'

describe('parseRequest', () => {
  it('accepts known verbs with valid args, as fresh objects', () => {
    expect(parseRequest({ verb: 'ready' })).toEqual({ verb: 'ready' })
    expect(parseRequest({ verb: 'pong', n: 7 })).toEqual({ verb: 'pong', n: 7 })
    expect(parseRequest({ verb: 'scrolled', y: 120 })).toEqual({ verb: 'scrolled', y: 120 })
    expect(parseRequest({ verb: 'scrolled', y: 0 })).toEqual({ verb: 'scrolled', y: 0 })
    expect(parseRequest({ verb: 'scrolled', y: 100_000_000 })).toEqual({ verb: 'scrolled', y: 100_000_000 }) // the bound itself
    expect(parseRequest({ verb: 'found', id: 3, current: 2, total: 17 })).toEqual({ verb: 'found', id: 3, current: 2, total: 17 })
    expect(parseRequest({ verb: 'found', id: 0, current: 0, total: 0 })).toEqual({ verb: 'found', id: 0, current: 0, total: 0 })
    const m = { verb: 'openLink', url: 'https://example.com' }
    const r = parseRequest(m)
    expect(r).toEqual(m)
    expect(r).not.toBe(m)
  })
  it('drops unknown verbs, extra keys, wrong types', () => {
    for (const m of [
      { verb: 'spawn', cmd: 'id' },
      { verb: 'toString' },
      { verb: '__proto__' },
      { verb: 'ready', extra: 1 },
      { verb: 'pong' },
      { verb: 'pong', n: -1 },
      { verb: 'pong', n: 1.5 },
      { verb: 'pong', n: '1' },
      { verb: 'scrolled' },
      { verb: 'scrolled', y: -1 },
      { verb: 'scrolled', y: 1.5 },
      { verb: 'scrolled', y: 100_000_001 },
      { verb: 'scrolled', y: Infinity },
      { verb: 'scrolled', y: NaN },
      { verb: 'scrolled', y: '120' },
      { verb: 'found', id: 1, current: 3, total: 2 }, // current past the total
      { verb: 'found', id: 1, current: 0, total: 10_001 }, // past FIND_LIMIT
      { verb: 'found', id: -1, current: 0, total: 0 },
      { verb: 'found', id: 1, current: 1.5, total: 2 },
      { verb: 'found', id: 1, current: 1, total: 2, query: 'secret' }, // never text back
      { verb: 'found', id: 1, current: 1 },
      { verb: 'openLink' },
      { verb: 'openLink', url: 42 },
      { verb: 'openLink', url: 'https://x', cmd: 'id' },
      { verb: 'openLink', url: 'https://x/' + 'a'.repeat(5000) },
    ])
      expect(parseRequest(m)).toBe(null)
  })
  it('drops non-plain data', () => {
    for (const m of [null, undefined, 'ready', 42, ['ready'], new Date(), Object.create({ verb: 'ready' }), Object.assign(Object.create(null), { verb: 'ready' }), JSON.parse('{"__proto__": {"verb": "ready"}}')])
      expect(parseRequest(m)).toBe(null)
  })
})

describe('link and page verbs (file views, html bootstrap)', () => {
  it('followLink: href + newTile', () => {
    expect(parseRequest({ verb: 'followLink', href: 'b.md', newTile: true })).toEqual({ verb: 'followLink', href: 'b.md', newTile: true })
    for (const m of [
      { verb: 'followLink', href: 'b.md' },
      { verb: 'followLink', href: 'b.md', newTile: 'yes' },
      { verb: 'followLink', href: 7, newTile: false },
      { verb: 'followLink', href: 'x'.repeat(5000), newTile: false },
      { verb: 'followLink', href: 'b.md', newTile: false, path: '/etc' },
    ])
      expect(parseRequest(m)).toBe(null)
  })
  it('read-only: no write verbs (task toggles removed)', () => {
    for (const m of [
      { verb: 'toggleTask', line: 3, expected: '- [ ] a', rev: '0123456789abcdef' },
      { verb: 'writeFile', path: '/tmp/x', text: 'x' },
      { verb: 'saveDoc', text: 'x' },
    ])
      expect(parseRequest(m)).toBe(null)
  })
  it('gesture verbs: link opens', () => {
    // Every verb, by type: a verb added to requests.ts and missing here fails typecheck.
    const gesture: Record<Verb, boolean> = { ready: false, pong: false, openLink: true, followLink: true, hover: false, blocked: false, scrolled: false, found: false }
    for (const [v, g] of Object.entries(gesture)) expect([v, needsGesture(v as Verb)]).toEqual([v, g])
  })
  it('hover, blocked: bounded; no title verb (content never names its tile)', () => {
    expect(parseRequest({ verb: 'hover', href: 'x.md' })).toEqual({ verb: 'hover', href: 'x.md' })
    expect(parseRequest({ verb: 'hover', href: '' })).toEqual({ verb: 'hover', href: '' })
    expect(parseRequest({ verb: 'blocked', n: 3 })).toEqual({ verb: 'blocked', n: 3 })
    for (const m of [{ verb: 'hover' }, { verb: 'hover', href: 3 }, { verb: 'hover', href: 'x'.repeat(4097) }, { verb: 'title', text: 'Report' }, { verb: 'blocked', n: -1 }, { verb: 'blocked', n: 1e9 }]) expect(parseRequest(m)).toBe(null)
  })
})
