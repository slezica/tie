// Shade tone report (TERMINALS.md "Block font", HARNESS.md "Glyph sheet"): a field of one shade in a
// device-pixel screenshot → its tone and evenness. Used by `tie-dev glyphs` (report) and the
// `terminal-glyphs` scenario (checks).
//
// Coverage of a pixel = (lum − lum(bg)) / (lum(fg) − lum(bg)), in encoded sRGB (as Chromium blends).
// Over the field's interior (its outer cells left out, cell boundaries inside it kept):
// - tone: mean coverage (targets ░ 0.25, ▒ 0.5, ▓ 0.75).
// - rowSm / colSm: range (max − min) of the per-device-row / per-device-column means after a 4 device
//   px box filter: a dither's own pattern (period ≤ 4) averages out; a seam line or a row gap stays
//   (a 1 px line of depth δ reads δ / 4).
// - rowLine / colLine: largest raw per-row / per-column mean minus the tone (the pattern's own lines
//   included: stripes score high here by design).
// - ext: [top, bottom, left, right] mean coverage of the field's outer 4 device px / tone: ~1 when the
//   shade fills the cell like the blocks beside it (no gap at the row's top or bottom).
const lum = (p) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]
const r3 = (v) => +v.toFixed(3)

// img: helpers `pixels()` result; x(col) / y(row): device px of a cell edge in the image; field:
// {row, col, w, h} in cells; fg / bg: [r, g, b].
export function shadeTone(img, x, y, field, fg, bg) {
  const l0 = lum(bg)
  const span = lum(fg) - l0
  const cov = (px, py) => (lum(img.at(px, py)) - l0) / span
  const mean = (x0, x1, y0, y1) => {
    let s = 0
    for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) s += cov(px, py)
    return s / ((x1 - x0) * (y1 - y0))
  }
  const X0 = Math.ceil(x(field.col + 1))
  const X1 = Math.floor(x(field.col + field.w - 1))
  const Y0 = Math.ceil(y(field.row + 1))
  const Y1 = Math.floor(y(field.row + field.h - 1))
  const rows = []
  for (let py = Y0; py < Y1; py++) rows.push(mean(X0, X1, py, py + 1))
  const cols = []
  for (let px = X0; px < X1; px++) cols.push(mean(px, px + 1, Y0, Y1))
  const tone = rows.reduce((a, b) => a + b, 0) / rows.length
  const smRange = (p, k = 4) => {
    const s = []
    for (let i = 0; i + k <= p.length; i++) s.push(p.slice(i, i + k).reduce((a, b) => a + b, 0) / k)
    return Math.max(...s) - Math.min(...s)
  }
  const line = (p) => Math.max(...p.map((v) => Math.abs(v - tone)))
  // Outer 4 device px of the whole field (top / bottom over the interior columns, sides over the interior rows).
  const FT = Math.ceil(y(field.row))
  const FB = Math.floor(y(field.row + field.h))
  const FL = Math.ceil(x(field.col))
  const FR = Math.floor(x(field.col + field.w))
  const ext = [mean(X0, X1, FT, FT + 4), mean(X0, X1, FB - 4, FB), mean(FL, FL + 4, Y0, Y1), mean(FR - 4, FR, Y0, Y1)].map((v) => r3(v / tone))
  return { tone: r3(tone), rowSm: r3(smRange(rows)), colSm: r3(smRange(cols)), rowLine: r3(line(rows)), colLine: r3(line(cols)), ext }
}
