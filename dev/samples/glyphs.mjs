// Terminal glyph sheet: every character the block font draws (TERMINALS.md "Block font"), by group,
// listed and in use (QR, fields, tables, prompts, plots). `node dev/samples/glyphs.mjs [group]` in
// any terminal; `tie-dev glyphs` prints it, `--png` shoots it with the block font on and off. Exports `sheet()` (text +
// row ranges per section) for the tool.
const ESC = '\x1b'
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i))
const spaced = (cs, per) => {
  const out = []
  for (let i = 0; i < cs.length; i += per) out.push(cs.slice(i, i + per).join(' '))
  return out
}

function qr(n = 21) {
  let seed = 7
  const r = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed / 0x7fffffff)
  const m = Array.from({ length: n }, () => Array.from({ length: n }, () => r() < 0.5))
  const finder = (oy, ox) => {
    for (let y = -1; y < 8; y++)
      for (let x = -1; x < 8; x++) {
        const yy = oy + y
        const xx = ox + x
        if (yy < 0 || xx < 0 || yy >= n || xx >= n) continue
        const d = Math.max(Math.abs(y - 3), Math.abs(x - 3))
        m[yy][xx] = d === 4 ? false : d !== 2
      }
  }
  finder(0, 0), finder(0, n - 7), finder(n - 7, 0)
  const H = { '00': ' ', '10': '▀', '01': '▄', '11': '█' }
  const out = []
  for (let y = 0; y < n; y += 2) out.push(m[y].map((v, x) => H[`${v ? 1 : 0}${y + 1 < n && m[y + 1][x] ? 1 : 0}`]).join(''))
  return out
}

// Braille plot: sine and cosine over 60 columns × 4 rows (2 × 4 dots per cell).
function plot(cols = 60, rows = 4) {
  const W = cols * 2
  const Hd = rows * 4
  const grid = Array.from({ length: rows }, () => new Array(cols).fill(0))
  const BIT = [[0x01, 0x08], [0x02, 0x10], [0x04, 0x20], [0x40, 0x80]]
  const set = (x, y) => {
    if (y < 0 || y >= Hd) return
    grid[Math.floor(y / 4)][Math.floor(x / 2)] |= BIT[y % 4][x % 2]
  }
  for (let x = 0; x < W; x++) {
    set(x, Math.round((Hd - 1) * (0.5 - 0.45 * Math.sin((x / W) * 4 * Math.PI))))
    set(x, Math.round((Hd - 1) * (0.5 - 0.45 * Math.cos((x / W) * 4 * Math.PI))))
  }
  return grid.map((r) => r.map((b) => String.fromCodePoint(0x2800 + b)).join(''))
}

// Sextant art: a diagonal ramp (each cell a different sextant).
function sextantArt() {
  const cs = range(0x1fb00, 0x1fb3b)
  return [cs.slice(0, 30).join(''), cs.slice(30).join('')]
}

// Shades: fields of each shade beside █ (`fields`: rows / cols within these lines, for the tone report
// in dev/glyphs.mjs), a █▓▒░ bar, shades beside half blocks, a progress bar, colours, inverse, and a
// truecolor ramp made of shades (fg one colour, bg the next: as image-to-text tools draw gradients).
export function shades() {
  const W = 14
  const H = 6
  const rgb = (fg, bg) => `${ESC}[38;2;${fg.join(';')};48;2;${bg.join(';')}m`
  const R0 = `${ESC}[0m`
  // Last field: ▒ with every cell its own span (colours alternating by 1 level: same look, but each
  // cell paints its own background over its left neighbour's overhang, as in image-to-text output).
  const FG = [230, 230, 230]
  const BG = [30, 30, 40]
  const fields = [...['░', '▒', '▓', '█'].map((ch) => ({ ch })), { ch: '▒', fg: FG, bg: BG, cells: true }].map((f, i) => ({ ...f, row: 0, col: i * (W + 2), w: W, h: H }))
  const perCell = Array.from({ length: W }, (_, i) => `${rgb([FG[0], FG[1], FG[2] + (i % 2)], [BG[0], BG[1], BG[2] + (i % 2)])}▒`).join('') + R0
  const lines = Array.from({ length: H }, () => fields.map((f) => (f.cells ? perCell : f.ch.repeat(W))).join('  '))
  lines.push('')
  const bar = (n) => ['█', '▓', '▒', '░', ' '].map((c) => c.repeat(n)).join('')
  for (let r = 0; r < 3; r++) lines.push(`${bar(6)}   ${'███▓▒░   '.repeat(3)}  ${'▀▀▓▓▄▄▒▒▌▐░░▐▌'}`)
  lines.push(` [${'█'.repeat(14)}▓▒${'░'.repeat(16)}] 42%   ${ESC}[32m[${'█'.repeat(9)}▒${'░'.repeat(10)}]${R0}  ${ESC}[7m ▓▒░ inverse ░▒▓ ${R0}`)
  lines.push('')
  const pairs = [[[255, 170, 0], [20, 40, 90]], [[90, 220, 120], [60, 20, 60]], [[230, 230, 230], [200, 40, 40]], [[30, 30, 30], [240, 240, 220]]]
  for (let r = 0; r < 2; r++) lines.push(pairs.map(([f, b]) => `${rgb(f, b)}${'░'.repeat(4)}${'▒'.repeat(4)}${'▓'.repeat(4)}${R0}`).join(' '))
  lines.push([['2', 'dim'], ['1', 'bold'], ['3', 'italic'], ['1;3', 'bold italic'], ['4', 'underline'], ['9', 'strike']].map(([a, l]) => `${ESC}[${a}m▓▒░ ${l}${R0}`).join('  '))
  lines.push('')
  // Truecolor ramp: 16 colours, 4 cells between each pair (█▓▒░ of colour i over colour i + 1).
  const hue = (t) => [0, 2, 4].map((k) => Math.round(127.5 + 127.5 * Math.cos(2 * Math.PI * (t + k / 6))))
  for (let r = 0; r < 3; r++) {
    let s = ''
    for (let i = 0; i < 20; i++) for (const ch of '█▓▒░') s += rgb(hue(i / 20), hue((i + 1) / 20)) + ch
    lines.push(s + R0)
  }
  return { lines, fields }
}

export function sheet() {
  const sections = []
  const lines = []
  const add = (id, title, body) => {
    sections.push({ id, title, row: lines.length, rows: body.length + 1 })
    lines.push(`${ESC}[2m${title}${ESC}[0m`, ...body)
  }
  const field = (ch, w, h) => Array.from({ length: h }, () => ch.repeat(w))
  const q = qr()
  add('blocks', 'G1 blocks U+2580–259F', [
    ...spaced(range(0x2580, 0x259f).filter((c) => !'░▒▓'.includes(c)), 32),
    range(0x2580, 0x259f).filter((c) => !'░▒▓'.includes(c)).join(''),
    ...q.map((r, i) => `${r}   ${field('█', 12, q.length)[i]}   ${i % 2 ? '▀'.repeat(12) : '▄'.repeat(12)}`),
  ])
  add('shades', 'G2 shades U+2591–2593', shades().lines)
  add('box', 'G3 box drawing U+2500–257F', [
    ...spaced(range(0x2500, 0x257f), 32),
    '┌───┬───┐ ┏━━━┳━━━┓ ╔═══╦═══╗ ╭───┬───╮ ┍━━━┯━━━┑ ╓───╥───╖ ╒═══╤═══╕',
    '│ a │ b │ ┃ a ┃ b ┃ ║ a ║ b ║ │ a │ b │ │ a │ b │ ║ a ║ b ║ │ a │ b │',
    '├───┼───┤ ┣━━━╋━━━┫ ╠═══╬═══╣ ├───┼───┤ ┝━━━┿━━━┥ ╟───╫───╢ ╞═══╪═══╡',
    '│ c │ d │ ┃ c ┃ d ┃ ║ c ║ d ║ │ c │ d │ │ c │ d │ ║ c ║ d ║ │ c │ d │',
    '└───┴───┘ ┗━━━┻━━━┛ ╚═══╩═══╝ ╰───┴───╯ ┕━━━┷━━━┙ ╙───╨───╜ ╘═══╧═══╛',
    '┄┄┄┄ ┅┅┅┅ ┈┈┈┈ ┉┉┉┉ ╌╌╌╌ ╍╍╍╍  ┆ ┇ ┊ ┋ ╎ ╏  ╱╲╱╲ ╳╳╳  ╴╶ ╵╷ ╸╺ ╹╻ ╼╾ ╽╿',
    '                                ┆ ┇ ┊ ┋ ╎ ╏  ╲╱╲╱ ╳╳╳',
  ])
  // Powerline: a prompt (triangles), rounded pills (half circles), thin separators, slants.
  const P = (cp) => String.fromCodePoint(cp)
  const c = (bg, fg) => `${ESC}[48;5;${bg};38;5;${fg}m`
  const R0 = `${ESC}[0m`
  const seg = (bg, text, next) => `${c(bg, 255)} ${text} ${next === null ? `${R0}${ESC}[38;5;${bg}m${P(0xe0b0)}${R0}` : `${c(next, bg)}${P(0xe0b0)}`}`
  add('powerline', 'G4 powerline U+E0B0–E0BF', [
    range(0xe0b0, 0xe0bf).join(' '),
    `${seg(24, '~/tie', 31)}${seg(31, 'master', 238)}${seg(238, '12:00', null)}   ${ESC}[38;5;31m${P(0xe0b6)}${c(31, 255)} pill ${R0}${ESC}[38;5;31m${P(0xe0b4)}${R0}   ${ESC}[38;5;24m${P(0xe0ba)}${c(24, 255)} slant ${R0}${ESC}[38;5;24m${P(0xe0b8)}${R0}`,
    `${c(238, 250)} a ${P(0xe0b1)} b ${P(0xe0b1)} c ${R0}  ${c(238, 250)} c ${P(0xe0b3)} b ${P(0xe0b3)} a ${R0}  ${c(238, 250)} x ${P(0xe0b9)} y ${P(0xe0bb)} z ${R0}  ${ESC}[38;5;31m${P(0xe0b7)} thin ${P(0xe0b5)}${R0}`,
    `${ESC}[38;5;24m${(P(0xe0bc) + P(0xe0be)).repeat(4)} ${(P(0xe0b8) + P(0xe0ba)).repeat(4)} ${(P(0xe0b4) + P(0xe0b6)).repeat(4)}${R0}`,
  ])
  add('legacy', 'G5 legacy computing U+1FB00–1FB3B, U+1FB70–1FB8B', [...spaced(range(0x1fb00, 0x1fb3b), 30), ...spaced(range(0x1fb70, 0x1fb8b), 28), ...sextantArt(), range(0x1fb70, 0x1fb75).join('') + ' ' + range(0x1fb76, 0x1fb7b).join('')])
  add('braille', 'G6 Braille U+2800–28FF', [...spaced(range(0x2800, 0x28ff), 40).map((l) => l), ...plot(), '⣿'.repeat(20) + '  ' + '⠿'.repeat(10)])
  return { text: lines.join('\r\n'), sections }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const want = process.argv[2]
  const { text, sections } = sheet()
  if (!want) process.stdout.write(text + '\n')
  else {
    const s = sections.find((x) => x.id === want)
    if (!s) throw new Error(`unknown group ${want}: ${sections.map((x) => x.id).join(', ')}`)
    process.stdout.write(text.split('\r\n').slice(s.row, s.row + s.rows).join('\n') + '\n')
  }
}
