# Terminal block glyphs (QR gaps)

Symptom: QR codes printed by `qr` and `offer` (half blocks `█▀▄`) show horizontal gaps between rows in Tie, even with `lineHeight: 1`. Kitty renders them seamless (`modify_font cell_height 120%`).

# Diagnosis

- Tie terminals use xterm.js's DOM renderer (no `@xterm/addon-webgl`). The DOM renderer draws every character with the font.
- Measured (MesloLGS Nerd Font Mono 13px, lineHeight 1, DPR 2): cell 17px (font ascent 13 + descent 4), `█` glyph 13.25px (ascent 10.0 + descent 3.25). ~3.75px gap per row. The gap is Meslo's metrics, not `lineHeight`.
- Kitty draws block and box characters itself (sprites that fill the cell), regardless of font.
- xterm's `customGlyphs` (default on) does the same, but only in the WebGL renderer: "doesn't work with the DOM renderer" (`node_modules/@xterm/xterm/typings/xterm.d.ts:80-87`).
- Box drawing (`┌──┬──┐`) has the same gaps.
- Sixel (`qr -render sixel`): Tie can't render it at all. It needs `@xterm/addon-image`, which isn't installed. Separate topic.

# Settled

1. Root cause: DOM renderer + font glyphs. No settings change fixes it.
2. Plain "WebGL everywhere" is not acceptable on addon 0.19: more than 16 terminals evicts contexts, including visible ones (Research §2).
3. Not worth waiting for upstream: the blocker fixes are open PRs or issues with no milestone (Upstream status).

4. Fix now, with option 1 (generated block font), after the spike (2026-11-28). Option 2 (WebGL) not needed for this bug.
5. Always on, no setting. A setting only if someone misses their font's own glyphs.
6. First pass covers every character that benefits (scope below), not blocks only.
7. Accepted trade-off: a run of blocks bleeds 1 device px into a following default-background cell.
8. Shades (G2) removed after the first pass (2026-11-29): stripes not good enough; the main use case (QR) doesn't need them. Stock glyphs meanwhile; `PENDING.md` 47 ("Shades" below).
9. Shades (G2) back the same day as a second face: COLR v1 flat tones with transmittance edge ramps (S4e, "Shades" → "Shipped").

# Pending

1. Engine dependency check: done, safe with probes (section below). Implemented 2026-11-28 ("Implementation").
2. Scope: G1–G6 shipped; G2 shades as a second, color face (Settled 9).
3. Sixel support (`@xterm/addon-image` 0.9.0): independent of the glyph fix.

# Scope proposal (first pass)

- G1. Blocks U+2580–259F: halves, eighths, quadrants, full.
- G2. Shades U+2591–2593: device-grid patterns (untested in the spike).
- G3. Box drawing U+2500–257F, whole range: light / heavy, dashes, double, rounded corners, diagonals.
- G4. Powerline U+E0B0–E0BF: triangles, half circles (curves). Private-use: overrides the Nerd Font's own.
- G5. Legacy computing U+1FB00–1FB3B (sextants), U+1FB70–1FB8B (more eighths): cell-fill shapes, rarely in fonts.
- G6. Braille U+2800–28FF: dots on a cell grid, so plots (btop, plotext) line up across rows. Least certain: taste, not a gap bug.

# Options

1. Stay DOM, generated block font: build a tiny font at runtime for U+2580–259F (+ U+2500–257F), sized to the current cell; `FontFace` with `unicodeRange`, first in the stack; regenerate on appearance change.
   - Pro: no GPU risks, no harness changes.
   - Con: needs a font writer (e.g. opentype.js); exact sizing depends on font, size, line height, DPR, fractional cell width. Untested.
2. WebGL behind a setting, with a Tie-owned context budget (Research "Recommended strategy").
   - Pro: block, box, powerline glyphs solid; xterm's own solution.
   - Con: a subsystem: budget, leak and context workarounds, atlas budget, GPU resets on display change and wake, letterSpacing per renderer, harness rewrite (17 scenarios read `.xterm-rows`).
3. Wait for xterm 7.0 / addon 0.20, reassess.
   - Pro: no work now.
   - Con: no date; the blockers aren't scheduled for it.

# Spike: generated block font (2026-11-28)

Option 1 tested by a delegated spike. Ad-hoc scenarios only, no `src/` changes. Scripts, data and 370 screenshots in `tmp/spike-blockfont/` (ignored, not kept in git): `blockfont.js` (writer), `run.mjs` (scenario), `matrix-final.jsonl`, `compare-default-meslo12-lh1.15-dpr2.png` (before / after).

Verdict: works, with caveats. Electron 45.5.0 / Chromium 156, macOS, offscreen and real hidden window.

## Results

Deviation = max channel difference from the expected colour inside solid areas (pixel scan).

| Set | Configs | Font on | Font off |
|---|---|---|---|
| 4 fonts (Meslo, Menlo, Monaco, JetBrains Mono) × size 11 / 13 / 16 × line height 1 / 1.15 / 1.3, DPR 2 | 36 | 0 | 185 |
| Same, DPR 1 | 36 | 0 | 185 |
| `cellWidth` 90 / 110 / 120 / 125, DPR 1 + 2 | 20 | 0 | 185 |
| Tie default (Meslo, Menlo 12 / 1.15), DPR 1 + 2 | 4 | 0 | 185 |
| Real hidden window, DPR 2 | 4 | 1 | 185 |
| Font smoothing off (CSS), 1 device px right overdraw | 8 | 0 | 185 |
| Font smoothing off, 0.5 px overdraw | 8 | 12–23 (fail) | – |
| Font smoothing off, no overdraw | 2 | 56 (fail) | – |

## Answers

- X1 seams between cells: none with each glyph extended 1 device px to the right. Left extension always bleeds (later glyph paints over the earlier cell). Cost: a run of blocks bleeds 1 device px into a following cell that has the default background; a cell with its own background covers it.
- X2 vertical fit: full and half blocks meet with 0 deviation, including fractional row heights. Rows clip (`overflow: hidden`), so 2 device px of vertical overdraw is safe. The baseline must be probed in the DOM: canvas maths was 1 device px off in 13 of 72 configs.
- X3 xterm width handling: every span gets `letter-spacing = cell − measured width`, so glyphs always advance one cell. Draw the ink to the cell. Advance = the primary font's `W` width, so block cells merge into spans like normal text. Cell size unchanged with the block font first in the stack. New family name per generation (the width cache is keyed by the font string).
- X4 writer: hand-written TrueType writer, 267 lines, about 8 KB for 109 glyphs. Ten tables required (head, hhea, maxp, OS/2, hmtx, cmap, glyf, loca, name, post); the browser's sanitizer rejects the font if any is missing. Overlapping contours render brighter on shared edges: emit one union outline per glyph. `new FontFace(name, ArrayBuffer)` loads under the current CSP; `data:` and `blob:` URLs are blocked.
- X5 coverage: working: U+2580–2590, 2594–259F (blocks, eighths, quadrants); U+2500–2503, 250C–254B, 2574–257F (light / heavy lines, corners, tees, crosses). Not generated: dashes and diagonals (easy), double lines and rounded corners (medium), shades (no alpha in a font; stripes untested). Mixed sources misalign (font's `╭╮║` vs generated lines): generate the whole U+2500–257F range.
- X6 regeneration: inputs are font family, size, line height, letter spacing (`cellWidth`), DPR. Not theme, not cols / rows: one font serves every terminal. Generation 1–11 ms, load under 1 ms.
- X7 side effects:
  - Italic: one regular face gets slanted by Chromium. Fix: bold, italic, bold-italic faces of the same bytes, or `font-synthesis: none` on `.xterm`.
  - Dim: stripes at cell edges (50% alpha overlaps). Same with the stock font; not fixable in a font.
  - Bold, truecolor fg / bg, inverse, wide chars nearby, selection, copy: fine.

## Sizing maths

1. Units: em 2048; `u = 2048 / fontSize` per CSS px, `d = u / DPR` per device px.
2. Cell W, H: xterm's `dimensions.css.cell`.
3. Baseline `b` (CSS px from row top): DOM probe. A div with line height H; an inline-block span (`height: 100%; vertical-align: top`) with the terminal's font; inside it a zero-size inline-block at `vertical-align: baseline`; `b` = its top − the div's top.
4. Glyph space (y up, baseline 0): top `b·u`, bottom `(b − H)·u`, left 0, right `W·u`.
5. Overdraw on cell boundaries: top `+2d`, bottom `−2d`, right `+1d`, left 0.
6. Interior y edges snap to the device grid: `round(y/d)·d`. x edges don't snap.
7. Advance = `W` width × `u`.
8. Lines: light = `max(1, round(fontSize·DPR/13))` device px, heavy = 2 × light; horizontal on the device grid at mid row, vertical centred at W/2.

## Implementation estimate

- `src/renderer/blockfont.ts`, about 350–450 lines with the full box range: writer, glyph table, union, cache by (font stack, size, line height, letter spacing, DPR).
- Hooks: `appearance.ts` `termOptions()` prepends the family; regenerate on appearance change and in `watchDpr`; faces load before `fontFamily` is set.
- Tests: scenario `terminal-glyphs` (pixel scans, a few configs), unit test of the writer. Docs: `TERMINALS.md`, `ENGINE.md` rows (rows clip, baseline rounding, smoothing swell, ArrayBuffer under CSP, required tables).

## Open risks

1. Depends on Chromium layout details (row clip, baseline rounding): needs an `ENGINE.md` probe.
2. Font smoothing: only the CSS switch was tested, not the macOS setting.
3. Overrides the user's font for these characters: possibly a setting.
4. Powerline glyphs and Braille still come from the font.
5. A moment of stock-font rendering before the faces load.
6. Real two-display DPR change not tested.

# Engine dependency check (2026-11-28)

Delegated research: specs, Chromium 156 source, xterm 6.0 vs 6.1.0-beta.340, plus probes (`tmp/spike-blockfont/probe.mjs`, `blockfont2.js`; ignored).

Verdict: safe to rely on, with probes. Engine side low volatility; one xterm assumption already changed upstream (A6a).

| # | Assumption | Basis | Volatility | Note |
|---|---|---|---|---|
| A1 | A face whose `unicode-range` excludes U+0020 is never the primary font: cell and baseline come from the next family | spec (css-fonts-4 "first available font") + Chromium source | low | Measured: cell and baseline unchanged after prepend |
| A2 | `FontFace(ArrayBuffer)` not subject to CSP | spec (no fetch) | low | No proposal found to change it |
| A3 | Font sanitizer (OTS) accepts the 10-table TrueType | implementation, slow-moving | low | Also passes current OTS 9.2 and fontTools |
| A3b | Font rasterized by CoreText, not Fontations | implementation, hard-coded | low–medium | Fontations on Mac only for color / CFF2 / variable-ish fonts; it would autohint and could move edges |
| A4a | Baseline y snaps to device px, x subpixel | implementation (Skia, long-standing) | low | |
| A4b | Font smoothing swells edges 0.2–0.5 device px | implementation + user setting | medium | Not relied on: 1 device px overdraw works with smoothing on and off |
| A5 | DOM baseline probe = text baseline | spec (CSS 2.1 inline-block baseline) | low | UI page is never zoomed |
| A6a | xterm rows clip vertically | xterm implementation | high: changed | 6.1 betas set `overflow-y: visible` (#6265): the 2 px vertical overdraw would bleed into neighbouring rows (measured) |
| A6b | Per-span letter-spacing, one cell per glyph | xterm implementation | low | Unchanged in 6.1 |
| A6c | Width cache measures in the DOM | xterm implementation | high: changing | 6.1 uses `OffscreenCanvas.measureText`; it sees the face (measured). `fixWidthCache` would throw on 6.1 |
| A6d | Upstream won't add DOM custom glyphs soon | — | low | Maintainer: out of scope for the DOM renderer (#4658) |
| A7 | Synthetic bold / italic avoidable | spec + Chromium source | low | One face with weight and slope ranges: no synthesis (measured) |
| A8 | Private-use and astral code points | spec + implementation | low | Needs a cmap format 12 subtable; the spike writer would truncate astral code points |
| A9 | Binary faces load asynchronously | — | — | Await the load before setting `fontFamily`, else in-range glyphs are invisible meanwhile |

Design changes adopted from the check:

- R1. Tie owns the row clip: `.xterm .xterm-rows > div { overflow: clip !important }` (beats xterm's inline style; same on 6.0 and 6.1).
- R2. Font stays conventional (no variation / color tables), so it stays on CoreText. Unit test asserts the table set.
- R3. Writer: cmap (3,10,12) beside (3,1,4); OS/2 char index clamp; glyph bounds exact. Unit test through OTS + a fontTools round trip if cheap.
- R4. One face with `weight: '1 1000', style: 'oblique 0deg 90deg'` instead of four faces. Not `font-synthesis: none` (would also stop synthesis for the user's font).
- R5. Runtime self-check, no pixel readback: a sentinel glyph (U+10FFFD, advance 3 W) must measure 3 W in the terminal stack; cell and baseline unchanged after prepend. On failure: family left out, always-on log line.
- R6. `document.fonts.delete(old)` on regeneration; new family name each time.
- R7. Scenario runs with smoothing on and `antialiased`.
- R8. Scenario asserts edge position (▀▄ transition within 1 device px), not only seams; the spike scan excused ±2 px around edges.

Unverified: the macOS smoothing setting (only the CSS switch), a real two-display DPR change, Chromium's long-term Fontations plan on Mac.

Prior art: hterm ships a build-time Powerline font as a `unicode-range` face. No web terminal found with a block / box fill font.

# Implementation (2026-11-28)

Built as designed; guide: `TERMINALS.md` "Block font"; engine rows in `ENGINE.md` (Chromium, xterm, macOS, Harness).

- Files: `core/sfnt.ts` (writer, ~230 lines), `core/outline.ts` (rect union, convex clip / splice, quadratic arcs), `core/blockfont.ts` (geometry, all groups), `renderer/blockfont.ts` (probe, load, self-check, cache), hooks in `appearance.ts` (`termOptions`, `applyAppearance`, `watchDpr` via `applyAppearance`), `main.ts` (first terminal waits ≤ 1 s), `style.css` (R1 row clip), `main/env.ts` (`font` tag always on), `driver.ts` (`tie state` `blockFont`, dev `block-font`).
- Font: 521 glyphs (scope + sentinel), ~46 KB, 7 ms to build; probe + build + load + check 30–160 ms.
- Scope outcome: G1–G6 all shipped. G4 half circles: half ellipses filling the cell (flat side overdrawn top / bottom), compared with MesloLGS Nerd Font's (shorter than the row, gaps): judged better. G6: square dots (crisp; round dots blur under ~4 device px) on the 2 × 4 cell grid; the stock font's dots bunch per row.
- Shades (G2), tried by screenshot (`tie-dev glyphs --group shades`): 1-device-px stripes every other row (▒), period-4 stripes, 1 px dot dither. CoreText smoothing swells every edge ~0.45 device px upwards, so densities read high whatever the pattern: dots 53 / 91 / 94 %, period 4 37 / 61 / 85 %, alternate rows 37 / 72 / 86 % (stock dither: 40 / 74 / 82 % with gaps between rows). Picked alternate rows (closest to the stock look, crisp vertically, x-continuous), counted from the cell's top row with the top row unlit: the swell of a lit top row was cut by the row clip, a dark line between rows.

Deviations from the plan:

- D1. Cell and baseline come from a hidden probe xterm (the terminal options, 12 rows), not from a live terminal: works before any terminal exists, and the probe row hosts the self-check. Cell = xterm's device cell / DPR (independent of cols / rows); baseline corrected to that row height.
- D2. Advance `W` measured in the DOM with `letter-spacing: 0` (xterm puts its width-cache correction on rows as letter-spacing: the first cut measured that in).
- D3. Double lines: one rule for every double / mixed glyph (a double line is cut by its own side's arm; a single one stops at a double it tees into, else crosses or reaches the far line); lines two light px with a gap of two.
- D4. ╳ (and its pieces) as one outline: the second band clipped outside the first, spliced onto it along the shared edges.
- D5. DPR 1 is a second scenario (`terminal-glyphs-1x`, `TIE_SCALE=1`): a CDP device scale override in the same instance changes `devicePixelRatio` but doesn't reliably fire the `resolution` media query (`ENGINE.md` "Harness"), so `watchDpr` didn't run.
- D6. Failures log on a new always-on tag `font` (not `error`: that fails every scenario as "uncaught in main").

Found vs the spike / engine check: nothing contradicting. Measured besides: the smoothing swell is upward / rightward only (rows above lit stripes at ~45%), so overlapping overdraws brighten a swollen edge row by ~30 levels at cell seams (box line edges, shade stripes): visible only zoomed.

# Shades (2026-11-29)

G2 shipped as horizontal device-row stripes, then removed (Settled 8): `░` reads as scanlines at 1x, `▒▓` show a faint column at each cell seam, densities run high. Font now 518 glyphs, ~45 KB. Stripe code: commit `562d70b` (`core/blockfont.ts` `shades`).

Why hard:

- No alpha in a font: tone needs a pattern.
- y snaps to device px (crisp horizontal edges); x doesn't (fractional cell width): fine dots land differently per cell and blur.
- Font smoothing swells edges ~0.45 device px: patterns read denser than drawn.
- The 1 device px right overdraw doubles up on patterned glyphs: the seam column.

Options, none tried beyond the first:

- S1. Tuned stripes: no (or less) right overdraw on shades, thinner stripes for 25 / 50 / 75 %. Cheap; scanlines at 1x; uneven stripe at row boundaries when the cell height is odd. Unknown: dark seams with smoothing off.
- S2. Coarse dot dither repeating per cell (2 or 4 columns per cell, so it tiles whatever the position); soft vertical edges accepted. Closest to stock; needs density calibration per size; may shimmer at 1x.
- S3. Stock glyphs (current): row gaps; shades shorter than generated blocks in mixed runs (`███▓▒░`).
- S4. Second tiny color font (COLR v1: text colour at an alpha): real flat tone. Takes Chromium's other rasterizer (Fontations: the path R2 avoids); seams likely where cells meet. Untested, low confidence.

## Strategies tried (2026-11-29)

Harness: `tie-dev glyphs --group shades` (sheet, zoom crops, tone report: `dev/tone.mjs`), prototypes injected as a face in the block family (scripts in the session scratchpad, not kept; prototype fonts built with fontTools). Tone = mean coverage of the fg-bg distance (encoded sRGB). `sm` = range of per-device-row / per-column means after a 4 device px box (row gaps, seam lines); `line` = largest raw column mean minus the tone. Tie default (Menlo 12, line height 1.15), 2x; cell 7.2 × 17 CSS px (14.4 device px wide: every cell at another sub-pixel phase).

| # | Strategy | Tone ░ / ▒ / ▓ | ▒ sm row / col | col `line` ░ / ▒ / ▓ | Verdict |
|---|---|---|---|---|---|
| S3 | Stock glyphs (Menlo's dither) | .39 / .72 / .80 | .739 / .073 | .39 / .12 / .21 | Rejected: row gaps (ext bottom 0–.39), dense, shorter than █ |
| S1a | Stripes (device rows: ░ 1 in 4, ▒ 1 in 2, ▓ 3 in 4), no right overdraw | .38 / .72 / .85 | .002 / .011 | .02 / .04 / .03 | Rejected: scanlines; swell makes it dense; ░ ▓ uneven at row boundaries (row sm .36 / .14: 34 rows not a multiple of 4) |
| S1b | Stripes thinned by the swell (0.45 device px) | .26 / .48 / .73 | .003 / .006 | .02 / .02 / .04 | Rejected: tones right, still scanlines; ░ ▓ row sm .24 / .26 (phase restarts each row) |
| S2a | Dot dither per cell (2 × 2 Bayer, period ≈ 2 device px, dots at fractional x) | .47 / .80 / .88 | .055 / .109 | .47 / .15 / .20 | Rejected: moiré columns (dots blur differently per cell), dense |
| S2b | Same, dots thinned 0.45 | .27 / .47 / .66 | .001 / .047 | .27 / .13 / .32 | Rejected: moiré columns |
| S4a | COLR flat α (text colour), cell-exact | .25 / .49 / .74 | .000 / .100 | .15 / .29 / .44 | Rejected: a bright or dark line at every seam. Color glyphs are cached at whole device px: cells overlap or gap by up to 1 px |
| S4b | COLR, transmittance ramps 2 / 4 px centred on edges | .25 / .50 / .74–.75 | .000 / .089 (r 2), .086 (r 4) | .07–.13 / .04–.06 | Rejected: same snapping, ramps meet off by up to 1 px |
| S4c | COLR flat α, tall clip box (> 256 device px: drawn as paths at exact x) | .25 / .50 / .74 | .000 / .015 | .02 / .06 / .14 | Rejected: exact positions, but source-over of two partial pixels at each seam: deficit α² a (1 − a) (light line per cell, worst for ▓) |
| S4d | Tall clip + transmittance ramps centred on edges (2 px; 1 px) | .25 / .50 / .75 | .000 / .005 | .01 / .01 / .01 | Close: ±2 levels in fields; per-cell spans: col `line` .13 (1 px centred: the next cell's background covers the right half of the ramp) |
| S4e | Tall clip, ramps 1 device px left of each edge, outline 1 px past the ramps | .25 / .50 / .75 | .000 / .001 | .00 / .00 / .01 | Shipped: ±1 level; per-cell spans .01. Without the outline margin: ±4 levels (its antialiased edge cut into the ramp) |

S4e across configs (tone; worst `sm`; per-cell ▒ `line`):

| Config | ░ | ▒ | ▓ | worst sm | per-cell |
|---|---|---|---|---|---|
| default 2x | .252 | .499 | .751 | .002 | .005 |
| default 1x (`TIE_SCALE=1`) | .25 | .50 | .75 | .001 | .01 |
| MesloLGS NF Mono 13, 2x | .25 | .50 | .75 | .002 | .01 |
| MesloLGS NF Mono 16, line height 1.3 | .25 | .50 | .75 | .002 | .01 |
| Menlo 14, cell width 110 %, `antialiased` | .25 | .50 | .75 | .002 | .01 |

Stock in the same configs: tones .14–.45 / .36–.77 / .54–.85, row sm .2–.94 (row gaps).

## Shipped (S4e)

`core/shadefont.ts`, `TERMINALS.md` "Block font" → Shades, `ENGINE.md` rows.

- Second face, same family as the block font, `unicode-range: U+2591-2593`: the block font stays a conventional TrueType on CoreText (R2); only the shades take Fontations.
- Glyph: the cell (top / bottom overdraw as the blocks) as a PaintGlyph of itself, filled with a horizontal linear gradient of palette index 0xFFFF (text colour) at the shade's alpha; ramps `α(s) = 1 − (1 − α)^s` over 1 device px left of each cell edge (8 stops each). Two neighbours' transmittances multiply to `1 − α` exactly at each pixel centre (gradients are point-sampled), whatever the sub-pixel position.
- Ramps left of the edge, not centred: a later span's background (per-cell colours) covers what lies right of its edge; the left ramp is drawn by the later cell, over its neighbour.
- Exact x needs the path route: Skia caches color glyphs in its atlas at whole device px; glyphs whose bounds exceed 256 device px are drawn as paths at their exact position. The COLR clip box sets the bounds: `CLIP` 288 device px wide, cell height (clip box 100 px each side of the cell → snapped, 110 → exact; wide not tall: "Cost").
- Self-check on a default canvas (same raster path as the rows; a `willReadFrequently` canvas is CPU-rastered and snaps): tone ±.03, deviation along a run ≤ .04, cell top / bottom rows, text colour. Failure: stock shades only, `[font]`.
- Unchanged: dim halves the alpha like any glyph, bold / italic use the same face (weight / slope ranges), inverse and selection fine (sheet).

Cost (in-page bench: 150 × 50 one-cell spans, insert to a finished screenshot; offscreen harness, 2x, a game loading the GPU meanwhile: rough):

| Grid of 7500 cells | Stock ▒ | Shade face ▒ | █ (block font) |
|---|---|---|---|
| One colour | 120–150 ms | 390–400 ms (main thread ~+200 ms) | — |
| Every cell its own colour | 470–490 ms | 1.0–1.5 s | 95–125 ms |

- Path-drawn color glyphs cost per instance (~30 µs main thread, more in raster) and per new (glyph, colour) pair; atlas glyphs (S4a / S4b) are cached and cheap after the first frame, but seam.
- Clip box shape: tall boxes (bounds = the text's ink overflow, past the row) made a terminal screen of new colours 4–8× slower than wide ones in the terminal runs (rows overlap in raster); shipped wide. Box size beyond the limit made no clear difference in the bench.
- So a screen full of shades repaints ~2–3× slower than with stock glyphs; bars, meters and small areas: no visible difference. Accepted for the look; a setting (stock shades) if it bites (`PENDING.md` 47).

Weak points: the trailing cell of a run fades over its last device px; the first cell paints 1 device px of tone into its left neighbour; relies on two Skia behaviours (atlas limit, point-sampled gradients) and the GPU raster path (CPU raster: check fails, stock shades).

# Upstream status (2026-10-24)

- `@xterm/xterm`: latest stable 6.0.0 (2025-12-22); betas continuous (6.1.0-beta.315, 2026-10-13). Previous major gap: 5.5 → 6.0, 20 months.
- Only open milestone: 7.0.0 (464 closed, 7 open, no due date).
- Blocker items, none in a milestone:
  - #6074 atlas grows unbounded (issue, open).
  - #6187 clamp atlas pages (PR, open since 2026-09-24, no comments).
  - #6068 dispose doesn't release the WebGL context (issue, open).
  - #6115 wrong scale after DPR change (PR, open since 2026-08-18, no comments).
  - #4379 dozens of terminals on one page (issue, open since 2023).

# Upstream status (2026-11-14 re-check)

- No new stables: xterm 6.0.0 / addon-webgl 0.19.0 / addon-image 0.9.0 (all 2025-12-22). Betas: 6.1.0-beta.337, 0.20.0-beta.330, 0.10.0-beta.332 (2026-11-08).
- #6068 (dispose keeps the GL context) **closed 2026-10-29**, fixed by #6069 (merged to master, milestone 7.0.0). Verified in `0.20.0-beta.330` bundle: `WEBGL_lose_context` + `loseContext()` on dispose, `_cursorBlinkStateManager` registered (#5817). Both leak workarounds in option B become unnecessary on the beta.
- Still open, no milestone: #6074 (atlas unbounded), #6187 (clamp atlas, PR), #6115 (DPR scale, PR), #4379 (dozens of terminals), #6137 (WebGPU addon, PR).
- Prior art added: several Electron multi-terminal apps hit the 16-context cap in 2026 and converged on "WebGL for visible terminals only, park hidden ones in DOM, evict oldest" (e.g. `dPeluChe/exegol#443`, `rdfitted/hive-manager#282`). Same shape as option B.

# Research: WebGL renderer

Delegated research, 2026-10-24. Probes ran as ad-hoc harness scenarios (no `src/` changes): addon bundle evaluated into the UI page over CDP, Terminals found via `Runtime.queryObjects`. Probe scripts were not kept.

Citation keys:
- `[wgl]` = `@xterm/addon-webgl@0.19.0` tarball `src/` (npm pack).
- `[xt]` = `node_modules/@xterm/xterm/src/` (6.0.0).
- `[cr]` = Chromium `main` (raw.githubusercontent.com/chromium/chromium; Electron 44.9.3 ships Chromium 152.0.7977.167).
- `[vsc]` = `microsoft/vscode` `src/vs/workbench/contrib/terminal/browser/xterm/xtermTerminal.ts` (main).
- Tie paths relative to repo root.

---

### 0. Empirical probes (what was actually run)

Method: ad-hoc scenarios (no src changes). Addon bundle evaluated into the UI page over CDP; Terminal instances found via `Runtime.queryObjects(Object.prototype)` filtered by shape; addon loaded with `term.loadAddon`. Font: MesloLGS Nerd Font Mono 13 px, lineHeight 1.15, DPR 2 (`TIE_SCALE=2`). GPU: `ANGLE Metal Renderer: Apple M3 Max`, `MAX_TEXTURE_SIZE` 16384, `MAX_TEXTURE_IMAGE_UNITS` 16.

| # | Probe | Result |
|---|---|---|
| P1 | QR (`█▀▄`), box drawing, powerline, shades, braille: DOM vs WebGL | DOM: horizontal gaps in QR, gaps in `┌──┬──┐`. WebGL: solid QR, continuous box lines, shades as patterns. Braille still from font (0.19 doesn't cover it). |
| P2 | Cell geometry | DOM: 207 cols, cell 7.826 css (15.653 device). WebGL: 216 cols, cell 7.5 css (15 device). Rows identical (51, 19.5 px). |
| P3 | Screenshot of WebGL terminal, offscreen instance (default `drive`) | **Blank** terminal body. Canvas readback (`toDataURL`) has the content. |
| P4 | Same, `hiddenWindow` instance | Captured correctly. |
| P5 | 21 WebGL terminals in one UI renderer (20 opened `--shelved`) | 5 contexts lost: `t1` (the **visible**, active one) + 4 others. Console: "Too many active WebGL contexts. Oldest context will be lost." ×5; addon fires `onContextLoss` 3 s later. Lost canvas renders white with a sad-face icon. |
| P6 | Hostile output: random truecolor CJK, 15 + 150 screens, written straight to xterm | DOM: 52 ms/screen (worst 124). WebGL: 224–235 ms/screen while atlas grows; atlas reached 15 pages incl. two 16384² pages = **540 Mpx (~2.2 GB RGBA)**; JS heap 517 MB. No crash. |
| P7 | Cached content (same glyph/color set repeated) | Both frame-bound (33 ms per two rAFs): no throughput conclusion. |


---

### 1. Compatibility and bundling

**Change.** Add `"@xterm/addon-webgl": "0.19.0"` to `dependencies`.

- Exact match: 0.19.0 was published 2025-12-22 alongside xterm 6.0.0; its `package.json` `commit` is `f447274f…`, the same commit as Tie's `@xterm/xterm@6.0.0` and `@xterm/addon-fit@0.11.0` (`node_modules/@xterm/*/package.json`).
- Peer deps: 0.19.0 declares **none** (`npm view @xterm/addon-webgl@0.19.0 peerDependencies` empty). 0.18.0 declared `^5.0.0`. The 0.20 betas declare `^6.1.0-beta.x`, so they can't be used with 6.0.0.
- Bundle: `module` = `lib/addon-webgl.mjs` (126 KB minified, self-contained: it carries its own copies of xterm's `vs/base` + `common`; there's no runtime import of `@xterm/xterm`). Vite resolves `module`. Types: `typings/addon-webgl.d.ts` (`declare module '@xterm/addon-webgl'`, type-only import of `@xterm/xterm`).
- Scan of the bundle: no `eval`, `new Function`, `Worker`, `createObjectURL`, `fetch`. One `window.addEventListener('message')` used for `setTimeout0` (`vscodeScheduleAsyncWork`). xterm core already has the same listener (`xterm.mjs`), so this adds no new surface.
- Lazy load option: `await import('@xterm/addon-webgl')` gives a separate chunk served from Tie's own origin. Allowed by the UI CSP `script-src 'self'` (`src/renderer/index.html:11`).

**Problem.** The addon reaches into private core internals (`_core._renderService`, `_charSizeService`, … `[wgl] WebglAddon.ts:50-67`). That's fine only while both packages come from the same commit.
**Solution.** Pin all three exactly (already Tie's policy). Bump them together.
**Confidence.** High.

---

### 2. WebGL context limits (blocker-class)

**Facts.**
- Cap: 16 active contexts per renderer process on desktop, 8 on Android, 4 on workers. Source: `[cr] content/renderer/webgraphicscontext3d_provider_impl.cc:120-126`. Switch `--max-active-webgl-contexts=N` overrides both (`:128-137`). The switch is forwarded to renderers (`[cr] content/browser/renderer_host/render_process_host_impl.cc:3975`), so `app.commandLine.appendSwitch` works.
- Eviction: when a new context would exceed the cap, Chromium force-loses the context with the **oldest last flush** (`[cr] third_party/blink/renderer/modules/webgl/webgl_rendering_context_base.cc:452-482, 498-513`). Visibility is not considered. P5 confirmed it: the visible terminal was evicted.
- Restoration: an evicted context is only restored when another context is destroyed and the evicted list has room (`…base.cc:532-560`). The addon `preventDefault`s `webglcontextlost`, waits 3 s for `webglcontextrestored`, then fires `onContextLoss` (`[wgl] WebglRenderer.ts:110-131`).
- Tie's case: one UI renderer for all tabs (`docs/TABS.md`). Hidden spaces are `display:none` but still mounted (`src/renderer/render.ts:10-15`). Every terminal holds its context forever, so the **17th terminal anywhere in Tie kills one**, possibly a visible one. Content frames and browser guests run in other processes and don't count.
- `display:none` terminals don't render: the IntersectionObserver pause (`[xt] browser/services/RenderService.ts:123-150`) stops them. But their context still counts.
- Shelved tiles are `visibility:hidden` (`src/renderer/style.css:626-633`). They still "intersect", so they keep rendering into an invisible canvas.
- Dispose doesn't free the context: `WebglRenderer` dispose removes the canvas but never calls `WEBGL_lose_context` (`[wgl] WebglRenderer.ts:144-150`). The context lives until GC and still counts. Upstream #6068 is **open**, and was confirmed with xterm 6.0.0 + addon 0.19.0 in Obsidian using exactly a "dispose when hidden" strategy: live panes garbled after about 16 tab switches.
- Leak: `_cursorBlinkStateManager` isn't registered for disposal in 0.19 (`[wgl] WebglRenderer.ts:32`). Its `setInterval` (`CursorBlinkStateManager.ts`) keeps the disposed renderer, and through it the **whole Terminal plus 5000 lines of scrollback**, alive. The interval runs while focused, and Tie uses `cursorBlink: true` (`src/renderer/kinds/terminal.ts:54`). Fixed upstream in #5817 (merged 2026-04-21, 0.20 only). Tabby works around it (`tabby-terminal/src/frontends/webglAddon.ts`).

**Prior art.**
- VS Code: per terminal, `onContextLoss` → dispose → DOM (`[vsc]:958-961`). A load failure sets a static `_suggestedRendererType = 'dom'` for all later terminals (`[vsc]:130, 973-975`). No visibility-based release.
- Hyper (xterm 5): context loss → canvas addon (`lib/components/term.tsx:224-231`). The canvas addon no longer exists in xterm 6.
- Wave: context loss → `setTermRenderer("dom")` (`frontend/app/view/term/termwrap.ts:351-352`).
- Tabby: context loss → dispose (with the leak workaround), then recreate on reactivate or window focus, only when visible and focused, max 3 attempts, then DOM (`tabby-terminal/src/frontends/xtermFrontend.ts:53, 853-890`).
- xterm #4379 (open since 2023): "dozens of terminals" asks for one shared context. #6137 (open, experimental WebGPU addon) would remove the cap.

**Problems for Tie.**
1. More than 16 terminals → Chromium evicts by flush age → a visible terminal goes white (sad-face icon) for 3 s, then is gone unless handled.
2. Dispose/recreate churn (tab switching) leaks contexts until GC (#6068) and Terminals via the blink interval.
3. Renderer switch changes cell width (§3), so DOM fallback means different `cols` and a pty resize (SIGWINCH). Fine for rare fallback, bad on every tab switch.

**Solution options.**
- **A. WebGL everywhere + fallback on loss** (VS Code / Wave). Simplest, but past 16 terminals the victims are arbitrary, including visible ones. Not acceptable for Tie's many-tabs model.
- **B. Tie-owned GPU budget, visible terminals only** (recommended). One `gpu` module in the renderer:
  - Budget ≤ 14 live contexts (headroom below 16).
  - Acquire on show:
    - Space visible, not collapsed, not shelved-hidden.
    - Hook it into `Surface.resize()` *before* `fitTerm`, so the fit always measures the WebGL cell. Hidden → shown fires the host's ResizeObserver (0 → size), and that's the hook.
  - Release LRU-hidden first, only under budget pressure. Keeps recently used tabs warm and avoids churn on quick tab flips.
  - Release = `disposeWebgl(addon)`:
    - dispose `_renderer._cursorBlinkStateManager` (leak);
    - `addon.dispose()`;
    - `_renderer._gl.getExtension('WEBGL_lose_context')?.loseContext()` (#6068), after dispose, so the addon's own loss listener is already gone.
  - While released, xterm falls back to its DOM renderer (`[wgl] WebglAddon.ts:90-96`), paused while hidden. No fit runs while hidden: `fitTerm` skips bodies under 10 px (`terminal.ts:193-198`). So `cols` never flips and the pty sees no resize.
  - Over budget with more than 14 *visible* terminals: the extras stay DOM. Their cols differ from a GPU one, which is fine.
  - Unexpected `onContextLoss` (GPU reset): release, mark, retry on next show/focus, max N attempts (Tabby pattern), then DOM.
- **C. Raise the cap** (`--max-active-webgl-contexts=32/64`). Cheap, but:
  - It also applies to browser-guest renderers.
  - Every context costs a drawing buffer (§6).
  - It doesn't fix #6068 zombies or the leak.
  - Possible complement to B (headroom), not a substitute.
- **D. Stay DOM** (see §10 for DOM-side glyph alternatives).

**Confidence.**
- High: cap, eviction order, P5.
- High: #6068 and the leak (source + upstream reports).
- Medium: B's no-resize claim. It depends on every fit path going through `Surface.resize`. `appearance()` also calls `fitTerm` (`terminal.ts:106`) and needs the same guard.

---

### 3. Rendering differences vs DOM

| Topic | Change | Problem | Solution | Conf. |
|---|---|---|---|---|
| Custom glyphs (default `customGlyphs: true`, `[xt] typings/xterm.d.ts:80-87`) | 0.19 draws itself: U+2500–257F box (128), U+2580–259F blocks + quadrants, U+2591–2593 shades (patterns), U+1FB70–1FB8B, U+1FB95–1FB97 legacy, powerline U+E0A0–E0A2, U+E0B0–E0BF (`[wgl] CustomGlyphs.ts`, dispatch `:402-440`; `TextureAtlas.ts:516-518`). Fills the full cell incl. lineHeight/letterSpacing. | Braille U+2800–28FF, other legacy computing, progress U+EE00–EE0B, git-branch U+F5D0–F60D still use the font. Added only in 0.20 beta (`addon-webgl.d.ts` 0.20: `customGlyphs` moved to an addon option). | Accept; revisit on 6.1. | High (P1) |
| Cell width | WebGL floors device char width: `floor(charW·dpr)` (`[wgl] WebglRenderer.ts:566`). DOM keeps it fractional (`[xt] DomRenderer.ts:116`). Cell = char + `round(letterSpacing)` in both (`:583` / `:118`). | Meslo 13 px @2x: 15.65 → 15 device px: cells 4.2 % narrower (207 → 216 cols, P2). Glyphs overhang neighbours by 0.65 px. `appearance.ts:61-67` assumes the DOM formula, so `cellWidth: 100` ≠ natural width under WebGL. | Compute per renderer: `target = round(W·dpr·cellWidth/100)`; WebGL `letterSpacing = target − floor(W·dpr)` (here 16 − 15 = 1 → 8.0 css, +2 % vs natural); DOM as today. `char.left = floor(ls/2)` centres glyphs (`:587`). | High |
| Line height | Same formula both: `floor(ceil(charH·dpr)·lineHeight)` (`[wgl] :571-576`, `[xt] DomRenderer.ts:117-119`). Text centred via `char.top` (`:580`). | None: rows identical (P2). | — | High |
| Font loading / fallback | Glyphs rasterized once into the atlas with `ctx.font = … fontFamily` (`TextureAtlas.ts:500-503`); browser fallback still applies per glyph. Nerd Font PUA icons render (P1). | A web font loading late would be cached wrong. Tie uses system fonts only (`docs/TERMINALS.md` "Size"). Icons wider than 2 cells are clipped (`TextureAtlas.ts` allowedWidth = cell·max(len, 2)). | None needed. | High |
| Ligatures | Per-cell raster; joined runs only via a character joiner (ligatures addon). Tie has none. | A ligature font may show browser ligatures in DOM spans but not in WebGL (unverified; DOM row letter-spacing ≠ 0 likely disables them already). | Accept. | Low |
| Bold / italic / dim | Atlas uses `fontWeightBold`, italic, dim alpha (`TextureAtlas.ts:474-503`). | P1: equivalent. | — | High |
| Underline styles | Drawn in atlas: single, double, curly, dotted, dashed, overline, strike (`TextureAtlas.ts:532-690`). | Curly looks thinner than DOM (P1 image). Cosmetic. | — | Medium |
| minimumContrastRatio | Supported (`TextureAtlas.ts:394-409`). Tie leaves it at 1. | — | — | High |
| Transparency | `allowTransparency` false → canvas paints the opaque theme bg. | Tie's xterm bg = `--tile-bg` = `--bg` (`themes.ts:115-120`, `style.css:18`), so no visible change. `.xterm-viewport { transparent }` becomes moot. Image addon later wants `allowTransparency` (VS Code `[vsc]:284`). | — | High |
| Selection / cursor | Drawn in canvas from the selection model (`WebglRenderer.ts:228-234, 477-500`). Copy = buffer text (unchanged). | None observed. | — | Medium |
| DPR change (move between displays) | Core `onDprChange` → `handleDevicePixelRatioChange` (`WebglRenderer.ts:164-171`). Device-pixel box observer (`DevicePixelObserver.ts`). Atlas keyed by DPR. Tie's `watchDpr` re-applies options (`appearance.ts:79-86`) → `handleResize` (`[xt] RenderService.ts:94-109`). | Upstream #6115 (**open**): wrong scale after a DPR change (viewport/uniforms not updated on the device-box path). | On DPR change: recreate GPU addons (same mechanism as §2 release + acquire). Needs a real 2-display check. | Medium |
| Texture atlas growth | Atlas cached per (glyph, bg, fg, ext), never evicted. Pages 512² merge 4 → 1 up to `MAX_TEXTURE_SIZE` (16384), not the "forced" 4096 (`TextureAtlas.ts:150-197`, `:159`; `GlyphRenderer.ts:121-125`). | **P6: 540 Mpx (~2.2 GB) from untrusted output; 224 ms/screen.** Real triggers: truecolor half-block images (chafa/timg), gradients, heatmaps. Upstream #6074, #6187 open. | §7 "atlas budget": watch `onAddTextureAtlasCanvas` / pages, reset GPU when over budget (e.g. 64 Mpx). | High (measured) |
| Atlas clear | `clearTextureAtlas()` clears contents but keeps page sizes (`TextureAtlas.ts:1068-1075`). It can no-op (`:138-148`, #6238 open). In 0.19 it corrupts siblings sharing the atlas (#6014, fixed only in 0.20). Atlases are shared across terminals with equal config (`CharAtlasCache.ts`). | Can't shrink memory via clear. Recreating one terminal gets the same shared atlas back. | "GPU reset" = release **all** addons (last owner disposes the atlas, `removeTerminalFromCache`), re-acquire visible ones. | High (source) |
| Theme change | `onChangeColors` → new atlas config → re-raster (`WebglRenderer.ts:93, 157-162`). | Tie sets 5 options one by one (`terminal.ts:99-107`): up to 4 throwaway atlas configs per change (shared across terminals). | Accept, or set `term.options` keys before fit only. Minor. | Medium |
| macOS lock/unlock, Spaces, sleep | — | VS Code #311614 (**open**): garbled or solid-colour terminals after lock/unlock/Space switch, WebGL. #317969 duped into it. #6238 says `clearTextureAtlas` workaround can no-op. | Main `powerMonitor` `resume` / `unlock-screen` + window `show`/`focus` → renderer GPU reset of visible terminals. Unverified on Tie. | Medium-low |

---

### 4. Interactions with existing Tie code

| Item | Effect | Action |
|---|---|---|
| `fixWidthCache` (`terminal.ts:171-191`) | Patches `WidthCache.prototype` via the DOM renderer instance. With WebGL loaded first, `_renderer.value` is WebglRenderer, `_widthCache` is undefined, and it logs "shape changed, skipped" (misleading). The prototype patch persists, so a later DOM fallback (`_createRenderer()`, `[xt] CoreBrowserTerminal.ts:583-584`) is covered **only if** the patch ran once. | Keep order: `open` → `fixWidthCache` → load WebGL → fit. Still needed for DOM fallback until xterm ≥ 6.1. |
| `term.open` timing | Loading the addon before `open` defers `activate` to `onWillOpen` (`[wgl] WebglAddon.ts:51-54`). Then a WebGL2 failure throws *inside `term.open`* (`WebglRenderer.ts:88-91`). | Load after `open`, in `try/catch`. Failure → DOM + remember (VS Code static flag pattern). |
| Fit addon | Reads `_renderService.dimensions` (`addon-fit/src/FitAddon.ts:62`): works with either renderer. Cols change on renderer swap (P2). | Fit right after load (VS Code comment `[vsc]:963-964`). Never fit while a GPU-eligible terminal is temporarily DOM. |
| Runtime option updates (`terminal.ts:99-107`) | Trigger `handleResize` per option (`[xt] RenderService.ts:94-109`). Works. | letterSpacing formula per renderer (§3). |
| Zoom / collapse / float resize | Canvas realloc on each cols/rows change (`WebglRenderer.ts:173-204`). Collapsed = `.body` `display:none` → release candidate. | Unmeasured cost during drag-resize; check in a scenario. |
| Shelved tiles (`visibility:hidden`) | Keep rendering and hold contexts. | Treat unrevealed shelved tiles as hidden in the budget. |
| Tile close | `term.dispose()` disposes the addon → blink leak + zombie context. | `dispose` path calls `disposeWebgl` first. |
| CSS (`style.css:557-576`) | `.xterm` padding still holds. Canvas is inside `.xterm-screen`. Scrollbar rules unaffected. | None. |
| `keys.ts:15` (`xterm-helper-textarea`) | Textarea still exists. | None. |

---

### 5. Harness and scenarios

- **`.xterm-rows` disappears** with WebGL (P2 `hasRows: false`). Dependents:
  - `dev/helpers.mjs`: `termFit` (`:127-151`), `screen` (`:212`).
  - 10 scenarios via `h.screen`: content-watchdog, markdown-open, sec-focus, sec-drop, sec-mermaid, sec-paste, sec-paste-off, sec-socket, sec-socket-external, shelf-reveal.
  - Direct DOM reads:
    - `boot-settings.mjs:8` (fontFamily)
    - `cli.mjs:8`
    - `collapse-zoom.mjs:37`
    - `cwd-inherit.mjs:7`
    - `terminal.mjs:15`
    - `settings.mjs:10, 34, 45, 70` (bg, span width for cellWidth, font)
    - `sec-links.mjs:15` (word positions for clicks)
- **Text access options:**
  - (a) Dev-only renderer hook, e.g. `window.tieDev.term(id) → {lines, cursor, cols, rows, cell, renderer, contexts}`, compiled only into dev builds. Never over the socket: `TERMINALS.md` "No terminal read over the CLI".
  - (b) My probe's CDP heap query (`Runtime.queryObjects`). It works with zero src changes but is slow and fragile.
  - (a) is recommended.
- **`sec-links`** needs click points from buffer coordinates: find the word in `buffer.getLine(y).translateToString()`, x = `.xterm-screen` left + col·cell.width.
- **`terminal-fit`:**
  - With WebGL, check: canvas css size == `cols × css cell`, and the screen is inside the body.
  - The "text past its row" check is DOM-only.
  - Keep a DOM run of the scenario so `fixWidthCache` stays covered (forced-DOM switch).
- **Screenshots:**
  - Offscreen (`TIE_BACKGROUND=1`) captures a **blank** WebGL terminal (P3); hidden window works (P4). Root cause not investigated (likely OSR compositing of GPU canvases).
  - `tie-dev screenshot` on a visible instance should be fine (real window).
  - Options:
    - (a) `hiddenWindow` for pixel scenarios;
    - (b) dev flag `preserveDrawingBuffer` + helper that composites `canvas.toDataURL()` into `ctx.shot`;
    - (c) env `TIE_TERM_RENDERER=dom|webgl` so unrelated scenarios stay DOM in OSR.
- **WebGL itself works offscreen** (context, render, readback: P3 data URL, P5 cap). So logic tests (budget, loss, fallback) run in default `drive`.
- New scenarios:
  - `terminal-gpu`: budget, eviction never hits a visible tile, fallback, recreate.
  - `terminal-glyphs`: hidden-window pixel check of QR rows, no gap rows.
  - `terminal-atlas`: hostile output → atlas stays under budget.
  - Leak check: close N focused terminals → heap `queryObjects` count of Terminals returns to baseline.

---

### 6. Accessibility and text access

- Screen reader: Tie doesn't enable `screenReaderMode`. When on, `AccessibilityManager` builds its own DOM tree (`[xt] CoreBrowserTerminal.ts:554-559`), independent of the renderer. Change: without it, there's no readable text in the DOM at all under WebGL (DOM renderer rows were at least present). Confidence medium (VoiceOver not tested).
- Selection / copy: `SelectionService` reads the buffer, so no change. Rendering verified (P1/P2).
- Links: OSC 8 `linkHandler` is renderer-independent. The underline is drawn by `LinkRenderLayer` (2D canvas `xterm-link-layer`, seen in P2).
- Find: Tie has none. Native text selection/find in the DOM was never xterm's path anyway.
- Confidence: high for copy/links, medium for a11y.

---

### 7. Performance and memory

- GPU memory per terminal ≈ drawing buffer `cols·cellW × rows·cellH × 4 B`, ×2 for double buffering. P5: maximized 3240×1990 = 25.8 MB, ~52 MB with the back buffer. Quarter-screen ≈ 13 MB. Plus per-context texture copies of atlas pages (1 MB per 512² page, typical 1–9 MB). The JS-side atlas canvas is shared per config.
- CPU:
  - Steady state is frame-bound for both in P7. No throughput number; a real benchmark needs pty-fed `cat` of a large file with `performance` marks.
  - New-glyph rasterization (`getImageData` per glyph, `TextureAtlas.ts:440-700`) is main-thread and **slower than DOM under colour churn** (P6: 224 vs 52 ms/screen).
- Idle: cursor blink rAF in both. Hidden spaces paused in both (IntersectionObserver). Shelved tiles render in both.
- Atlas budget (from §3): sum page pixels, observed via `onAddTextureAtlasCanvas` + private `_renderer._charAtlas.pages`. Over the threshold → GPU reset. Alternative hack: set the static `TextureAtlas.maxTextureSize = 4096` after the first load (GlyphRenderer only sets it when unset, `GlyphRenderer.ts:121-125`). That mirrors #6187 but may hit the merge edge case when all pages are at max (unverified). Prefer the reset.
- GPU process crash: all contexts lost.
  - Restore within 3 s → addon re-inits (`WebglRenderer.ts:122-131`); else `onContextLoss`.
  - Repeated crashes → software compositing. WebGL then fails: SwiftShader WebGL fallback is deprecated/removed in recent Chromium (blink-dev "Intent to Remove: SwiftShader Fallback"; opt-in `--enable-unsafe-swiftshader`).
  - `getContext('webgl2')` null → ctor throws → DOM.
  - Log `app.on('child-process-gone')` type `GPU` in main.
- `app.disableHardwareAcceleration()` / `--disable-gpu`: same, WebGL unavailable → DOM. Fine with the try/catch.
- Harness instances: each fresh instance gets real GPU contexts (ANGLE Metal). Parallel `test --e2e` instances each have their own cap. Fine.

---

### 8. Security (`docs/SECURITY.md`)

- Fuses (`electron-builder.yml:30-39`): unaffected.
- UI CSP: unaffected (no workers/eval/blob). `sec-csp` comment about xterm's injected `<style>` still holds.
- Realms: WebGL runs only Tie's code in the UI realm. Content never in the UI realm, so no content-controlled shaders. Untrusted terminal output only picks glyphs, colours and atlas growth.
- GPU process: the UI renderer already talks to it (compositing, 2D canvas). WebGL adds command-buffer surface reachable by Tie's own code only. Marginal.
- **New availability issue (untrusted output):**
  - (1) atlas growth to GB (P6);
  - (2) more than 16 terminals → a visible terminal blanks.
  - Neither leaks data. Both deserve guards + scenarios under Tie's "every guard has a scenario" rule (red first: P6 is the red).
- `--max-active-webgl-contexts`, if used, also raises the cap for browser-guest renderers (web pages). Minor.
- Confidence: high.

---

### 9. Known open bugs relevant to 0.19 + xterm 6.0, macOS, Electron

| Issue | State | Impact on Tie | Workaround |
|---|---|---|---|
| xterm #5818 / PR #5817: blink interval leak (`WebglRenderer.ts:32`) | Fixed in 0.20 only | Closed focused terminal leaks Terminal + scrollback | Dispose `_cursorBlinkStateManager` before `addon.dispose()` (Tabby) |
| xterm #6068: dispose doesn't release the context | Open | Churn → zombies → live terminals evicted | `WEBGL_lose_context.loseContext()` after dispose |
| xterm #6074 / #6187: atlas unbounded, pages up to `MAX_TEXTURE_SIZE` | Open | GB memory from output (P6) | Budget + GPU reset |
| xterm #6238: `clearTextureAtlas` no-op after merge/clear | Open | Clear unreliable | Reset via recreate, not clear |
| xterm #6014: clear corrupts sibling terminals sharing the atlas | Fixed after 0.19 (2026-07) | Don't call clear | Same |
| xterm #5929: atlas cache equality ignored cell size / max texture | Fixed after 0.19 | Low (cell size derivable from letterSpacing + char size in Tie) | — |
| xterm #6115: wrong scale after DPR change | Open | Moving window Retina ↔ external display | Recreate on DPR change |
| xterm #4379: many terminals per page | Open (WebGPU PR #6137 experimental) | Root cause of §2 | Budget |
| VS Code #311614 (+#317969): corruption after macOS lock/unlock/Spaces | Open | Likely on Tie (same stack) | Reset on resume/unlock/focus |
| VS Code #332859: braille/truecolor animation in one terminal corrupts all others (shared atlas) | Open | Shared atlas across Tie terminals | Budget/reset; unverified |
| xterm #4728: DPR mismatch under devtools emulation | Open | Not observed in OSR at scale 2 (P2: canvas 3240 = 216·15) | — |

---

### 10. Alternatives that keep the DOM renderer (for the QR bug only)

- **Wait for xterm 6.1 / addon 0.20.** Fixes the leak, atlas family #6014, wider custom glyphs (Braille, progress, git). Still open there: #6068, #6074, #6115, VS Code #311614. 6.1 is still beta (beta.315, 2026-10-13); 6.0 shipped 2025-12-22. The DOM renderer in 6.1 beta has no custom glyphs (`src/browser/renderer/dom/` has no glyph code; option docs still say DOM unsupported).
- **Generated block font (DOM).**
  - Build a tiny font at runtime for U+2580–259F and U+2500–257F, sized to the current cell (fontSize, lineHeight, DPR).
  - Load it via `new FontFace(name, arrayBuffer, {unicodeRange})` and prepend it to the font stack.
  - Rows clip vertically, so oversized glyphs fill the cell exactly.
  - Needs a font writer (e.g. opentype.js) and has to be regenerated on appearance change. Width must equal the DOM cell (fractional).
  - Untested idea. Medium-high effort, low blast radius.
- **WebGL opt-in setting** (`terminalRenderer: dom | gpu`) with option B machinery. Lets the user pick quality vs risk while upstream matures.

---

### Recommended strategy

1. Don't flip globally on 0.19 without the budget. Plain "WebGL everywhere" breaks Tie at 17 terminals, the normal multi-tab case.
2. Implement option B as a `gpu.ts` module in `src/renderer/kinds/`, behind a setting (`terminalRenderer: 'auto' | 'dom'`; `auto` = WebGL when available):
   - budget 14, LRU over hidden terminals, acquire before fit;
   - `disposeWebgl` = blink-leak workaround + dispose + `loseContext`;
   - unexpected loss → mark, retry on show/focus (3 attempts), then DOM;
   - "GPU reset" (release all, re-acquire visible) on: atlas over budget, DPR change, `powerMonitor` resume/unlock, window show;
   - letterSpacing formula per renderer (`appearance.ts`);
   - order `open → fixWidthCache → gpu acquire → fit`, all in `try/catch`.
3. Docs: `TERMINALS.md` "Size" + new "GPU" section. `SECURITY.md` rows for the atlas budget and context budget. This record.
4. Re-evaluate on xterm 6.1 / addon 0.20 stable. Drop workarounds as fixed: #5817, #6014, plus whichever of #6068/#6187 land.
5. Alternative if the machinery feels too heavy: stay DOM, wait for 6.1, and try the generated-font approach for blocks only.

### Harness / scenario changes needed

1. Dev-only renderer hook `tieDev.term(id)`: lines, cols, rows, css cell, renderer kind, live contexts, atlas pixels.
2. `helpers.mjs`: `screen()` via the hook. `termFit()` with WebGL and DOM branches. New `wordPoint(ctx, id, word)` for clicks.
3. Rewrite the direct `.xterm-rows` reads: boot-settings, cli, collapse-zoom, cwd-inherit, terminal, settings (cellWidth via hook), sec-links.
4. Env/setting to force a renderer per instance (`TIE_TERM_RENDERER`), so `terminal-fit` runs both, and OSR pixel-free scenarios can stay DOM if desired.
5. Screenshots: `hiddenWindow` for terminal-pixel scenarios, or dev `preserveDrawingBuffer` + canvas composite in `ctx.shot`. Document the OSR blank-canvas behaviour in `HARNESS.md`.
6. New scenarios:
   - `terminal-gpu`: 20+ terminals across tabs; visible never evicted; tab flip keeps pty sizes (`assertPtySizes`); context loss → fallback → recovery.
   - `terminal-glyphs`: hidden window; QR/box rows without background gaps (pixel scan).
   - `terminal-atlas` (security-style, red first): hostile truecolor output keeps atlas under budget.
   - `terminal-leak`: close focused terminals; Terminal count via heap query returns to baseline.
7. Main log of GPU process loss (`child-process-gone` type GPU) so `app.log` explains blank terminals.
