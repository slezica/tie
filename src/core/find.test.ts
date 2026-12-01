import { describe, expect, it } from 'vitest'
import { caseSensitive, cleanQuery, findAll, findCounter, findScroll, lower, pickMatch, MAX_QUERY } from './find'

describe('find', () => {
  it('smart case: an upper-case letter makes the query case-sensitive (U4)', () => {
    expect(caseSensitive('foo')).toBe(false)
    expect(caseSensitive('foo bar 42 .*')).toBe(false)
    expect(caseSensitive('Foo')).toBe(true)
    expect(caseSensitive('éÉ')).toBe(true)
    expect(caseSensitive('ß')).toBe(false)
    expect(findAll('Foo foo FOO', 'foo')).toEqual([0, 4, 8])
    expect(findAll('Foo foo FOO', 'Foo')).toEqual([0])
    expect(findAll('Foo foo FOO', 'FOO')).toEqual([8])
    expect(findAll('ÉCOLE école', 'école')).toEqual([0, 6])
  })
  it('finds non-overlapping matches, in order, capped', () => {
    expect(findAll('aaaa', 'aa')).toEqual([0, 2])
    expect(findAll('abc', '')).toEqual([])
    expect(findAll('abc', 'x')).toEqual([])
    expect(findAll('a a a a', 'a', 3)).toEqual([0, 2, 4])
    // Lower-casing that changes length (İ → i̇) keeps offsets aligned.
    expect(lower('İx').length).toBe(2)
    expect(findAll('İx x', 'x')).toEqual([1, 3])
  })
  it('one line, capped', () => {
    expect(cleanQuery('a\nb\r\nc')).toBe('a b c')
    expect(cleanQuery('x'.repeat(MAX_QUERY + 5)).length).toBe(MAX_QUERY)
  })
  it('picks the current match: wraps around (U2), first at or after the anchor, else the closest before', () => {
    // next / prev from a current match, wrapping.
    expect(pickMatch(3, 0, 'next', 0)).toBe(1)
    expect(pickMatch(3, 2, 'next', 0)).toBe(0)
    expect(pickMatch(3, 0, 'prev', 0)).toBe(2)
    expect(pickMatch(3, 2, 'prev', 0)).toBe(1)
    // No current: from the anchor.
    expect(pickMatch(3, -1, 'next', 1)).toBe(1)
    expect(pickMatch(3, -1, 'next', 3)).toBe(0)
    expect(pickMatch(3, -1, 'prev', 1)).toBe(0)
    expect(pickMatch(3, -1, 'prev', 0)).toBe(2)
    // first / refresh: at or after the anchor; none: the last before it.
    expect(pickMatch(3, 0, 'first', 1)).toBe(1)
    expect(pickMatch(3, -1, 'first', 3)).toBe(2)
    expect(pickMatch(3, 1, 'refresh', 1)).toBe(1)
    expect(pickMatch(3, 5, 'next', 0)).toBe(0) // stale current (fewer matches now): from the anchor
    // Nothing to pick.
    for (const d of ['first', 'next', 'prev', 'refresh'] as const) expect(pickMatch(0, -1, d, 0)).toBe(-1)
  })
  it('scroll rule D1: visible stays; else 1/3 forward, 2/3 back, clamped', () => {
    const view = { y: 1000, h: 300, max: 5000 }
    expect(findScroll(1100, 1120, view, 'next')).toBe(null) // D1d
    expect(findScroll(1000, 1300, view, 'prev')).toBe(null) // exactly fits
    expect(findScroll(1290, 1310, view, 'next')).toBe(1190) // partly visible: moves
    expect(findScroll(2000, 2020, view, 'next')).toBe(1900)
    expect(findScroll(2000, 2020, view, 'first')).toBe(1900)
    expect(findScroll(2000, 2020, view, 'prev')).toBe(1800)
    expect(findScroll(500, 520, view, 'prev')).toBe(300)
    expect(findScroll(50, 60, view, 'prev')).toBe(0) // clamped at the top
    expect(findScroll(5250, 5260, view, 'next')).toBe(5000) // and at the end
    expect(findScroll(2000, 2020, view, 'refresh')).toBe(null) // content changes never scroll
    // Terminal rows: 24 rows at 100, max 200.
    expect(findScroll(30, 31, { y: 100, h: 24, max: 200 }, 'next')).toBe(22)
    expect(findScroll(110, 111, { y: 100, h: 24, max: 200 }, 'next')).toBe(null)
  })
  it('counter', () => {
    expect(findCounter(3, 17)).toBe('3/17')
    expect(findCounter(0, 0)).toBe('0/0')
    expect(findCounter(-1, 5)).toBe('0/5')
    expect(findCounter(2, 1000, 1000)).toBe('2/1000+')
  })
})
