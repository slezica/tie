import { describe, it, expect } from 'vitest'
import { chord, chordsOf, actionFor, DEFAULT_KEYMAP, ACTIONS, isAction, parseChord, validBinding, resolveKeymap, conflicts, bindingErrors, cleanBindings, accelerator, captured, capturePasses, decideKey, type Bindings, type KeyInput } from './keymap'

const k = (key: string, mods: Partial<{ meta: boolean; control: boolean; alt: boolean; shift: boolean }> = {}) => ({ key, meta: false, control: false, alt: false, shift: false, ...mods })

describe('chord', () => {
  it('modifiers in order, then key (letters upper, arrows named)', () => {
    expect(chord(k('d', { meta: true }))).toBe('Cmd+D')
    expect(chord(k('D', { meta: true, shift: true }))).toBe('Cmd+Shift+D')
    expect(chord(k('ArrowLeft', { meta: true }))).toBe('Cmd+Left')
    expect(chord(k('ArrowDown', { meta: true, shift: true }))).toBe('Cmd+Shift+Down')
    expect(chord(k('Tab', { control: true, shift: true }))).toBe('Ctrl+Shift+Tab')
    expect(chord(k('1', { meta: true }))).toBe('Cmd+1')
  })
  it('names space', () => expect(chord(k(' ', { control: true }))).toBe('Ctrl+Space'))
})

describe('chordsOf', () => {
  it('defaults: the chord, then its aliases', () => {
    expect(chordsOf('split-right')).toEqual(['Cmd+D'])
    expect(chordsOf('zoom-in')).toEqual(['Cmd+=', 'Cmd+Shift++', 'Cmd++'])
    expect(chordsOf('quit', {})).toEqual(['Cmd+Q'])
  })
  it('override: only it (aliases dropped); null: none; others keep their defaults', () => {
    expect(chordsOf('zoom-in', { 'zoom-in': 'Cmd+K' })).toEqual(['Cmd+K'])
    expect(chordsOf('quit', { quit: null })).toEqual([])
    expect(chordsOf('split-right', { quit: null, 'zoom-in': 'Cmd+K' })).toEqual(['Cmd+D'])
  })
  it('malformed / reserved override: the default, as resolveKeymap binds it', () => {
    const cases: Bindings[] = [{ quit: 'Q' }, { quit: 'Cmd+Escape' }, { quit: 'Cmd+C' }, { quit: 'nonsense' }, { quit: 5 as unknown as string }]
    for (const b of cases) {
      expect(chordsOf('quit', b)).toEqual(['Cmd+Q'])
      expect(resolveKeymap(b)['Cmd+Q']).toBe('quit')
    }
    expect(chordsOf('zoom-in', { 'zoom-in': 'Cmd+Enter' })).toEqual(['Cmd+=', 'Cmd+Shift++', 'Cmd++'])
  })
  it('agrees with resolveKeymap for every action', () => {
    const b: Bindings = { quit: 'Cmd+Escape', 'split-right': 'Cmd+K', 'close-tile': null, 'zoom-in': 'bad' }
    const map = resolveKeymap(b)
    for (const a of ACTIONS) for (const c of chordsOf(a.id, b)) expect(map[c]).toBe(a.id)
    expect(Object.values(map)).not.toContain('close-tile')
  })
})

describe('actionFor', () => {
  it('maps the default shortcuts', () => {
    expect(actionFor(k('d', { meta: true }))).toBe('split-right')
    expect(actionFor(k('D', { meta: true, shift: true }))).toBe('split-down')
    expect(actionFor(k('o', { meta: true }))).toBe('file-right')
    expect(actionFor(k('O', { meta: true, shift: true }))).toBe('file-down')
    expect(actionFor(k('ArrowUp', { meta: true }))).toBe('focus-up')
    expect(actionFor(k('ArrowLeft', { meta: true, shift: true }))).toBe('swap-left')
    expect(actionFor(k('ArrowRight', { meta: true, shift: true }))).toBe('swap-right')
    expect(actionFor(k('ArrowUp', { meta: true, shift: true }))).toBe('swap-up')
    expect(actionFor(k('ArrowDown', { meta: true, shift: true }))).toBe('swap-down')
    expect(actionFor(k('s', { meta: true }))).toBe('toggle-shelf')
    expect(actionFor(k('S', { meta: true, shift: true }))).toBe(undefined)
    expect(actionFor(k('e', { meta: true }))).toBe('toggle-expand')
    expect(actionFor(k('E', { meta: true, shift: true }))).toBe(undefined)
    expect(actionFor(k('=', { meta: true }))).toBe('zoom-in')
    expect(actionFor(k('+', { meta: true, shift: true }))).toBe('zoom-in')
    expect(actionFor(k('-', { meta: true }))).toBe('zoom-out')
    expect(actionFor(k('0', { meta: true }))).toBe('zoom-reset')
    expect(actionFor(k('ArrowLeft', { meta: true, alt: true }))).toBe(undefined)
    expect(actionFor(k('w', { meta: true }))).toBe('close-tile')
    expect(actionFor(k('Tab', { control: true }))).toBe('next-tab')
    expect(actionFor(k('9', { meta: true }))).toBe('tab-9')
    expect(actionFor(k('[', { meta: true }))).toBe('nav-back')
    expect(actionFor(k(']', { meta: true }))).toBe('nav-forward')
    expect(actionFor(k('r', { meta: true }))).toBe('nav-reload')
    expect(actionFor(k('l', { meta: true }))).toBe('nav-location')
    expect(actionFor(k('r', { meta: true, shift: true }))).toBe(undefined)
    expect(actionFor(k('q', { meta: true }))).toBe('quit')
  })
  it('never takes Esc, plain keys, or editing combos', () => {
    for (const x of [k('Escape'), k('d'), k('c', { meta: true }), k('v', { meta: true }), k('x', { meta: true }), k('a', { meta: true }), k('z', { meta: true }), k('Z', { meta: true, shift: true }), k('Enter')])
      expect(actionFor(x)).toBe(undefined)
  })
  it('has no prototype keys', () => {
    expect(actionFor(k('toString'))).toBe(undefined)
    expect(Object.keys(DEFAULT_KEYMAP).every((c) => c.includes('+'))).toBe(true)
  })
})

describe('ACTIONS', () => {
  it('unique ids, labels; defaults valid and conflict-free', () => {
    expect(new Set(ACTIONS.map((a) => a.id)).size).toBe(ACTIONS.length)
    expect(ACTIONS.every((a) => a.label)).toBe(true)
    for (const a of ACTIONS) for (const c of [a.chord, ...(a.aliases ?? [])]) expect(parseChord(c), c).not.toBe(null)
    for (const a of ACTIONS) expect(validBinding(a.chord), a.chord).toBe(null)
    expect(conflicts({})).toEqual([])
    expect(ACTIONS.filter((a) => a.id.startsWith('tab-')).length).toBe(9)
  })
  it('DEFAULT_KEYMAP holds every chord and alias', () => {
    const n = ACTIONS.reduce((s, a) => s + 1 + (a.aliases?.length ?? 0), 0)
    expect(Object.keys(DEFAULT_KEYMAP).length).toBe(n)
    expect(DEFAULT_KEYMAP['Cmd++']).toBe('zoom-in')
    expect(DEFAULT_KEYMAP['Cmd+Shift++']).toBe('zoom-in')
    expect(isAction('quit')).toBe(true)
    expect(isAction('toString')).toBe(false)
    expect(isAction(3)).toBe(false)
  })
})

describe('parseChord', () => {
  it('splits modifiers and key, + as key', () => {
    expect(parseChord('Cmd+Shift++')).toEqual({ mods: ['Cmd', 'Shift'], key: '+' })
    expect(parseChord('Cmd++')).toEqual({ mods: ['Cmd'], key: '+' })
    expect(parseChord('F5')).toEqual({ mods: [], key: 'F5' })
    expect(parseChord('Cmd+Ctrl+Alt+Shift+Left')).toEqual({ mods: ['Cmd', 'Ctrl', 'Alt', 'Shift'], key: 'Left' })
  })
  it('refuses malformed', () => {
    for (const c of ['', 'Cmd+', 'Cmd+d', 'Shift+Cmd+D', 'Cmd+Cmd+D', 'Meta+D', 'Cmd++D', 'Cmd+ArrowLeft', 'Cmd+F25', 'Cmd+F0', 'Cmd+DD', 'Cmd+Space+D', 'Cmd+\t', 'Cmd+ ', 'cmd+D'])
      expect(parseChord(c), c).toBe(null)
    expect(parseChord(3 as unknown as string)).toBe(null)
  })
  it('round-trips chord()', () => {
    for (const x of [k('d', { meta: true, shift: true }), k('ArrowUp', { control: true, alt: true }), k('F12'), k('+', { meta: true }), k(' ', { meta: true }), k('PageDown', { meta: true })])
      expect(parseChord(chord(x)), chord(x)).not.toBe(null)
  })
})

describe('validBinding', () => {
  it('accepts Cmd / Ctrl / Alt chords and bare function keys', () => {
    for (const c of ['Cmd+K', 'Ctrl+K', 'Alt+K', 'Alt+A', 'Alt+Shift+Left', 'Alt+1', 'Alt+Space', 'Cmd+Alt+Shift+Up', 'F5', 'Shift+F12', 'Alt+F1', 'Cmd+Space', 'Cmd+Delete'])
      expect(validBinding(c), c).toBe(null)
  })
  it('refuses bare keys and Shift only', () => {
    for (const c of ['K', 'Shift+K', 'Shift+Left', 'Space', 'Delete', '1']) expect(validBinding(c), c).toBe(`Needs Cmd, Ctrl or Alt (or a function key): ${c}`)
  })
  it('Alt keeps the reserved rules', () => {
    expect(validBinding('Alt+Enter')).toMatch(/Reserved key/)
    expect(validBinding('Alt+Escape')).toMatch(/Reserved key/)
  })
  it('refuses reserved keys with any modifiers, editing combos, cmd+,', () => {
    for (const c of ['Escape', 'Cmd+Escape', 'Cmd+Enter', 'Cmd+Shift+Backspace']) expect(validBinding(c), c).toMatch(/Reserved key/)
    for (const c of ['Cmd+C', 'Cmd+V', 'Cmd+X', 'Cmd+A', 'Cmd+Z', 'Cmd+Shift+Z', 'Cmd+,']) expect(validBinding(c), c).toMatch(/Reserved combination/)
  })
  it('Tab is bindable with Cmd / Ctrl / Alt', () => {
    expect(validBinding('Cmd+Shift+Tab')).toBe(null)
    expect(validBinding('Alt+Tab')).toBe(null)
    expect(validBinding('Tab')).toMatch(/Needs Cmd, Ctrl or Alt/)
    expect(validBinding('Shift+Tab')).toMatch(/Needs Cmd, Ctrl or Alt/)
    expect(validBinding('Ctrl+Tab')).toBe(null)
    expect(validBinding('Ctrl+Shift+Tab')).toBe(null)
  })
  it('refuses malformed', () => expect(validBinding('Cmd+d')).toMatch(/Not a key combination/))
})

describe('resolveKeymap', () => {
  it('no overrides = defaults', () => expect(resolveKeymap({})).toEqual(DEFAULT_KEYMAP))
  it('override replaces the default chord', () => {
    const m = resolveKeymap({ 'split-right': 'Cmd+K' })
    expect(m['Cmd+K']).toBe('split-right')
    expect(m['Cmd+D']).toBe(undefined)
    expect(actionFor(k('k', { meta: true }), m)).toBe('split-right')
    expect(actionFor(k('d', { meta: true }), m)).toBe(undefined)
  })
  it('null unbinds', () => {
    const m = resolveKeymap({ quit: null })
    expect(Object.values(m).includes('quit')).toBe(false)
  })
  it('customized zoom-in drops its aliases', () => {
    const m = resolveKeymap({ 'zoom-in': 'Cmd+I' })
    expect(m['Cmd+I']).toBe('zoom-in')
    expect(m['Cmd+=']).toBe(undefined)
    expect(m['Cmd++']).toBe(undefined)
    expect(m['Cmd+Shift++']).toBe(undefined)
  })
  it('override equal to the default still counts', () => expect(resolveKeymap({ 'split-right': 'Cmd+D' })).toEqual(DEFAULT_KEYMAP))
  it('swap of two chords', () => {
    const m = resolveKeymap({ 'split-right': 'Cmd+Shift+D', 'split-down': 'Cmd+D' })
    expect(m['Cmd+D']).toBe('split-down')
    expect(m['Cmd+Shift+D']).toBe('split-right')
  })
  it('deterministic on conflicts: overrides first, ACTIONS order', () => {
    expect(resolveKeymap({ 'split-right': 'Cmd+T' })['Cmd+T']).toBe('split-right') // over new-tab's default
    expect(resolveKeymap({ 'new-tab': 'Cmd+K', 'split-right': 'Cmd+K' })['Cmd+K']).toBe('split-right')
  })
  it('ignores unknown actions, bad chords, wrong types', () => {
    const bad = { nope: 'Cmd+K', 'split-right': 'Cmd+d', 'split-down': 3, toString: 'Cmd+J', __proto__: { quit: null } } as unknown as Bindings
    expect(resolveKeymap(bad)).toEqual(DEFAULT_KEYMAP)
  })
})

describe('conflicts', () => {
  it('override on another default', () => expect(conflicts({ 'split-right': 'Cmd+T' })).toEqual([{ chord: 'Cmd+T', actions: ['split-right', 'new-tab'] }]))
  it('override on a default alias', () => expect(conflicts({ 'nav-reload': 'Cmd++' })).toEqual([{ chord: 'Cmd++', actions: ['nav-reload', 'zoom-in'] }]))
  it('two overrides', () => expect(conflicts({ 'split-right': 'Cmd+K', 'split-down': 'Cmd+K' })).toEqual([{ chord: 'Cmd+K', actions: ['split-right', 'split-down'] }]))
  it('resolved by unbinding the other', () => expect(conflicts({ 'split-right': 'Cmd+T', 'new-tab': null })).toEqual([]))
  it('same action twice is no conflict', () => expect(conflicts({ 'split-right': 'Cmd+D' })).toEqual([]))
})

describe('bindingErrors', () => {
  it('valid', () => {
    expect(bindingErrors({})).toEqual([])
    expect(bindingErrors({ quit: null, 'split-right': 'Cmd+K' })).toEqual([])
    expect(bindingErrors({ 'split-right': 'Alt+A', 'split-down': 'Alt+Shift+A' })).toEqual([])
  })
  it('names the action', () => {
    expect(bindingErrors({ nope: 'Cmd+K' })).toEqual(['Unknown action: nope'])
    expect(bindingErrors({ 'split-right': 'Cmd+C' })).toEqual(['Split right: Reserved combination: Cmd+C'])
    expect(bindingErrors({ 'split-right': 'K' })).toEqual(['Split right: Needs Cmd, Ctrl or Alt (or a function key): K'])
    expect(bindingErrors({ 'split-right': 'Shift+K' })[0]).toMatch(/^Split right: Needs Cmd, Ctrl or Alt/)
    expect(bindingErrors({ 'split-right': 5 })).toEqual(['Split right: not a key combination'])
    expect(bindingErrors({ 'split-right': 'Cmd+T' })).toEqual(['Split right and New tab both use Cmd+T'])
  })
  it('not an object', () => {
    for (const x of [null, 'x', [], 3]) expect(bindingErrors(x)).toEqual(['Bindings must be an object'])
  })
})

describe('cleanBindings', () => {
  it('keeps valid entries and null, drops the rest', () => {
    expect(cleanBindings({ quit: null, 'split-right': 'Cmd+K', 'split-down': 'Cmd+C', nope: 'Cmd+J', 'new-tab': 4 })).toEqual({ quit: null, 'split-right': 'Cmd+K' })
    expect(cleanBindings({ 'split-right': 'Alt+A', 'split-down': 'Shift+A' })).toEqual({ 'split-right': 'Alt+A' })
    for (const x of [null, undefined, 'x', [], 3]) expect(cleanBindings(x)).toEqual({})
    expect(Object.keys(cleanBindings(JSON.parse('{"__proto__": {"quit": null}}')))).toEqual([])
  })
})

describe('accelerator', () => {
  it('converts to Electron syntax', () => {
    expect(accelerator('Cmd+Q')).toBe('Cmd+Q')
    expect(accelerator('Cmd+Shift++')).toBe('Cmd+Shift+Plus')
    expect(accelerator('Ctrl+Alt+Left')).toBe('Ctrl+Alt+Left')
    expect(accelerator('Cmd+Space')).toBe('Cmd+Space')
    expect(accelerator('F5')).toBe('F5')
    expect(accelerator('Cmd+[')).toBe('Cmd+[')
  })
  it('null when unbound, malformed or not expressible', () => {
    expect(accelerator(undefined)).toBe(null)
    expect(accelerator('Cmd+q')).toBe(null)
    expect(accelerator('Cmd+Alt+∂')).toBe(null)
  })
})

describe('alt chords and capture', () => {
  const k = (key: string, o: Partial<KeyInput> = {}): KeyInput => ({ key, meta: false, control: false, alt: false, shift: false, ...o })
  it('names the key from its code while Alt is held', () => {
    expect(chord(k('∂', { alt: true, code: 'KeyD' }))).toBe('Alt+D')
    expect(chord(k('Dead', { alt: true, meta: true, code: 'KeyE' }))).toBe('Cmd+Alt+E')
    expect(chord(k('¡', { alt: true, code: 'Digit1' }))).toBe('Alt+1')
    expect(chord(k('“', { alt: true, control: true, code: 'BracketLeft' }))).toBe('Ctrl+Alt+[')
    expect(chord(k('ArrowLeft', { alt: true, code: 'ArrowLeft' }))).toBe('Alt+Left')
    expect(validBinding('Cmd+Alt+E')).toBeNull()
  })
  it('an Alt chord binds and matches as captured', () => {
    const m = resolveKeymap({ 'split-right': 'Alt+A' })
    expect(actionFor(k('å', { alt: true, code: 'KeyA' }), m)).toBe('split-right')
    expect(actionFor(k('a', { alt: true, code: 'KeyA' }), m)).toBe('split-right')
  })
  it('ignores the code without Alt', () => {
    expect(chord(k('d', { meta: true, code: 'KeyE' }))).toBe('Cmd+D')
  })
  it('captures chords, shows held modifiers', () => {
    expect(captured(k('d', { meta: true, shift: true }))).toEqual({ chord: 'Cmd+Shift+D', complete: true })
    expect(captured(k('Shift', { meta: true, shift: true }))).toEqual({ chord: 'Cmd+Shift+', complete: false })
    expect(captured(k('Meta'))).toEqual({ chord: 'Cmd+', complete: false }) // its own key: held, even unflagged
    expect(captured(k('CapsLock'))).toEqual({ chord: '', complete: false })
  })
  it("a modifier's own key decides its flag: held on key-down, released on key-up", () => {
    expect(captured(k('Meta', { meta: true }), false)).toEqual({ chord: '', complete: false })
    expect(captured(k('Shift', { meta: true, shift: true }), false)).toEqual({ chord: 'Cmd+', complete: false })
    expect(captured(k('Shift', { meta: true }), false)).toEqual({ chord: 'Cmd+', complete: false })
    // Right-hand keys, by code too.
    expect(captured(k('Meta', { meta: true, code: 'MetaRight' }), false)).toEqual({ chord: '', complete: false })
    expect(captured(k('Alt', { alt: true, control: true, code: 'AltRight' }), false)).toEqual({ chord: 'Ctrl+', complete: false })
    expect(captured(k('Unidentified', { control: true, code: 'ControlRight' }), false)).toEqual({ chord: '', complete: false })
  })
  it("passes the field's own keys, unless with Cmd / Ctrl / Alt", () => {
    for (const key of ['Escape', 'Enter', 'Backspace']) expect(capturePasses(k(key))).toBe(true)
    expect(capturePasses(k('Enter', { shift: true }))).toBe(true)
    expect(capturePasses(k('Enter', { control: true }))).toBe(false)
    expect(capturePasses(k('Tab'))).toBe(false)
    expect(capturePasses(k('d'))).toBe(false)
  })
})

describe('decideKey', () => {
  const ev = (key: string, mods: Partial<{ meta: boolean; control: boolean; alt: boolean; shift: boolean; down: boolean; repeat: boolean }> = {}) => ({ ...k(key), down: true, repeat: false, ...mods })
  const split = ev('d', { meta: true })
  const quit = ev('q', { meta: true })

  it('off: a bound chord runs and is blocked from the page; plain keys pass', () => {
    expect(decideKey(split, 'off', true)).toEqual({ pass: false, action: 'split-right' })
    expect(decideKey(split, 'off', false)).toEqual({ pass: false, action: 'split-right' }) // guests too
    expect(decideKey(ev('d'), 'off', true)).toEqual({ pass: true })
    expect(decideKey(ev('Escape'), 'off', true)).toEqual({ pass: true })
  })
  it('key-ups never run anything and pass', () => {
    expect(decideKey({ ...split, down: false }, 'off', true)).toEqual({ pass: true })
  })
  it('repeats run again, except quit (one question)', () => {
    expect(decideKey({ ...split, repeat: true }, 'off', true)).toEqual({ pass: false, action: 'split-right' })
    expect(decideKey({ ...quit, repeat: true }, 'off', true)).toEqual({ pass: false })
    expect(decideKey(quit, 'off', true)).toEqual({ pass: false, action: 'quit' })
  })
  it('fields: only quit runs; other chords stay the field\'s', () => {
    expect(decideKey(split, 'fields', true)).toEqual({ pass: true })
    expect(decideKey(split, 'fields', false)).toEqual({ pass: true })
    expect(decideKey(quit, 'fields', true)).toEqual({ pass: false, action: 'quit' })
  })
  it('capture, UI keys: nothing runs, the chord goes to the field', () => {
    expect(decideKey(split, 'capture', true)).toEqual({ pass: false, capture: { chord: 'Cmd+D', complete: true } })
    expect(decideKey(quit, 'capture', true)).toEqual({ pass: false, capture: { chord: 'Cmd+Q', complete: true } })
    expect(decideKey(ev('x'), 'capture', true)).toEqual({ pass: false, capture: { chord: 'X', complete: true } })
  })
  it('capture, UI keys: complete chords once (no key-up, no repeat); held modifiers live', () => {
    expect(decideKey({ ...split, down: false }, 'capture', true)).toEqual({ pass: false })
    expect(decideKey({ ...split, repeat: true }, 'capture', true)).toEqual({ pass: false })
    expect(decideKey(ev('Meta', { meta: true }), 'capture', true)).toEqual({ pass: true, capture: { chord: 'Cmd+', complete: false } })
    expect(decideKey(ev('Meta', { down: false }), 'capture', true)).toEqual({ pass: true, capture: { chord: '', complete: false } })
  })
  it('capture, UI keys: bare modifiers pass (Chromium drops the key-up of a blocked key-down)', () => {
    for (const key of ['Meta', 'Control', 'Alt', 'Shift']) {
      expect(decideKey(ev(key), 'capture', true).pass).toBe(true)
      expect(decideKey(ev(key, { down: false }), 'capture', true).pass).toBe(true)
    }
  })

  // A capture field fed by decideKey, as renderer/capture.ts shows it: a complete chord becomes the
  // value; held modifiers show while any are held, else the value.
  const field = (value: string, events: ReturnType<typeof ev>[]) => {
    const shown: string[] = []
    for (const e of events) {
      const c = decideKey(e, 'capture', true).capture
      if (c?.complete) value = c.chord
      shown.push(c && !c.complete && c.chord ? c.chord : value)
    }
    return shown
  }
  // Real key presses: + down, - up. `upHeld`: the key-up still flags its own modifier (as Chromium
  // on macOS may); `downFlag`: the key-down flags it (hardware does; the harness doesn't).
  const variants = [
    { upHeld: false, downFlag: true },
    { upHeld: true, downFlag: true },
    { upHeld: false, downFlag: false },
    { upHeld: true, downFlag: false },
  ]
  const FLAG = { Meta: 'meta', Shift: 'shift' } as const
  const keys = (seq: string, v: (typeof variants)[number]) => {
    const now = { meta: false, control: false, alt: false, shift: false }
    return seq.split(' ').map((s) => {
      const down = s[0] === '+'
      const key = s.slice(1)
      const flag = FLAG[key as keyof typeof FLAG]
      let e
      if (!flag) e = ev(key.toLowerCase(), { ...now })
      else if (down) {
        e = ev(key, { ...now, [flag]: v.downFlag || now[flag] })
        now[flag] = true
      } else {
        now[flag] = false
        e = ev(key, { ...now, [flag]: v.upHeld, down: false })
      }
      return e
    })
  }
  for (const v of variants)
    it(`capture field follows held modifiers (key-up ${v.upHeld ? 'still flagged' : 'cleared'}, key-down ${v.downFlag ? 'flagged' : 'unflagged'})`, () => {
      expect(field('', keys('+Meta +Shift -Meta -Shift +A', v))).toEqual(['Cmd+', 'Cmd+Shift+', 'Shift+', '', 'A'])
      expect(field('', keys('+Meta -Meta +Shift', v))).toEqual(['Cmd+', '', 'Shift+'])
      expect(field('Cmd+D', keys('+Meta +Shift -Meta -Shift', v))).toEqual(['Cmd+', 'Cmd+Shift+', 'Shift+', 'Cmd+D'])
      expect(field('Cmd+D', keys('+Shift +Meta -Shift -Meta', v))).toEqual(['Shift+', 'Cmd+Shift+', 'Cmd+', 'Cmd+D'])
    })
  it('capture, UI keys: the field\'s own keys pass (bare Escape, Enter, Backspace), not with modifiers', () => {
    for (const key of ['Escape', 'Enter', 'Backspace']) expect(decideKey(ev(key), 'capture', true)).toEqual({ pass: true })
    expect(decideKey(ev('Enter', { meta: true }), 'capture', true).pass).toBe(false)
  })
  it('capture, guest keys: never forwarded, nothing runs, quit included', () => {
    for (const e of [split, quit, ev('x'), ev('Meta', { meta: true })]) expect(decideKey(e, 'capture', false)).toEqual({ pass: true })
  })
  it('follows the given keymap', () => {
    const km = resolveKeymap({ 'split-right': 'Ctrl+G' })
    expect(decideKey(split, 'off', true, km)).toEqual({ pass: true })
    expect(decideKey(ev('g', { control: true }), 'off', true, km)).toEqual({ pass: false, action: 'split-right' })
  })
})
