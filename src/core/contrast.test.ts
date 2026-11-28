import { describe, expect, it } from 'vitest'
import { darkenTo, hexRgb, LIGHT_APP_DIM, lightColors, mix, mixFor, ratio, rgbHex, TARGET } from './contrast'

const BLACK = hexRgb('#000')

describe('contrast', () => {
  it('parses and prints colors, mixes like color-mix in srgb', () => {
    expect(hexRgb('#fdf6e3')).toEqual([253, 246, 227])
    expect(hexRgb('fff')).toEqual([255, 255, 255])
    expect(rgbHex([253, 246, 227])).toBe('#fdf6e3')
    expect(rgbHex(mix([0, 0, 0], [255, 255, 255], 0.5))).toBe('#808080')
  })

  it('computes WCAG ratios', () => {
    expect(ratio(hexRgb('#000'), hexRgb('#fff'))).toBeCloseTo(21, 5)
    expect(ratio(hexRgb('#777'), hexRgb('#777'))).toBe(1)
    expect(ratio(hexRgb('#657b83'), hexRgb('#fdf6e3'))).toBeCloseTo(4.13, 2) // Solarized Light's own fg
  })

  it('darkens only as far as needed', () => {
    const bg = hexRgb('#ffffff')
    expect(darkenTo(hexRgb('#1f2328'), bg, 7)).toEqual(hexRgb('#1f2328')) // already 15.8
    const c = darkenTo(hexRgb('#999999'), bg, 7)
    expect(ratio(c, bg)).toBeGreaterThanOrEqual(7)
    expect(ratio(mix(c, hexRgb('#999999'), 0.5), bg)).toBeLessThan(7) // not much further than the floor
  })

  it('finds the smallest mix share meeting the floor on every surface', () => {
    const text = hexRgb('#383a42')
    const bg = hexRgb('#fafafa')
    const surfaces = [bg, mix(bg, BLACK, 0.9)]
    const p = mixFor(text, bg, surfaces, 4.5, 40)
    expect(p).toBeGreaterThan(40)
    for (const s of surfaces) expect(ratio(mix(text, bg, p / 100), s)).toBeGreaterThanOrEqual(4.5)
    expect(surfaces.some((s) => ratio(mix(text, bg, (p - 1) / 100), s) < 4.5)).toBe(true)
    expect(mixFor(text, bg, [bg], 1.5, 55)).toBe(55) // never below the dark themes' share
    expect(mixFor(hexRgb('#eeeeee'), hexRgb('#ffffff'), [hexRgb('#ffffff')], 4.5, 10)).toBe(100) // unreachable
  })

  // Every light palette, the presets and a pathological one (pale text): floors hold on every surface.
  const palettes: [string, string, string][] = [
    ['#fdf6e3', '#657b83', '#268bd2'], // Solarized Light
    ['#ffffff', '#1f2328', '#0969da'], // GitHub Light
    ['#fafafa', '#383a42', '#4078f2'], // One Light
    ['#eff1f5', '#4c4f69', '#1e66f5'], // Catppuccin Latte
    ['#ffffff', '#bbbbbb', '#99ccff'], // pale
  ]
  it.each(palettes)('light palette %s / %s: text, accent, muted, faint reach their floors', (bgHex, fg, accent) => {
    const c = lightColors(bgHex, fg, accent)
    const bg = hexRgb(bgHex)
    const text = hexRgb(c.text)
    expect(ratio(text, bg)).toBeGreaterThanOrEqual(TARGET.text)
    expect(ratio(hexRgb(c.accent), bg)).toBeGreaterThanOrEqual(TARGET.accent)
    expect(c.ui['--app-dim']).toBe(`${LIGHT_APP_DIM * 100}%`)
    const share = (v: string) => parseInt(v) / 100
    const board = mix(bg, BLACK, 1 - LIGHT_APP_DIM)
    const panel = mix(text, bg, 0.07)
    const surfaces = [bg, mix(text, bg, 0.045), panel, mix(text, panel, 0.045), board, mix(text, board, 0.08)]
    for (const s of surfaces) {
      expect(ratio(mix(text, bg, share(c.ui['--muted-mix'])), s)).toBeGreaterThanOrEqual(TARGET.muted)
      expect(ratio(mix(text, bg, share(c.ui['--faint-mix'])), s)).toBeGreaterThanOrEqual(TARGET.faint)
    }
    for (const s of [bg, mix(text, bg, 0.07)]) expect(ratio(mix(text, bg, share(c.viewer['--muted-mix'])), s)).toBeGreaterThanOrEqual(TARGET.muted)
    expect(ratio(mix(text, bg, share(c.viewer['--subtle-mix'])), bg)).toBeGreaterThanOrEqual(TARGET.subtle)
    expect(ratio(mix(text, bg, share(c.viewer['--faint-mix'])), bg)).toBeGreaterThanOrEqual(TARGET.faint)
    // Shares never below the dark themes' fixed ones: secondary stays secondary, only stronger.
    expect(share(c.ui['--muted-mix'])).toBeGreaterThanOrEqual(0.55)
    expect(share(c.ui['--faint-mix'])).toBeGreaterThanOrEqual(0.28)
  })
})
