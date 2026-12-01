# Terminals

## Create

Terminal = a tile kind (`kinds/terminal.ts`) behind the `Surface` interface (`kinds/index.ts`). The host (`tile.ts`) owns element, title bar, error state.

1. `createTile()` (host): element (title bar, `.body`, link strip, `.rz` handles) in `#tiles`; `terminalKind()`: xterm + fit addon (`scrollback: 5000`, `macOptionIsMeta`, appearance options, `linkHandler`).
2. `place()` + `render()`: element gets its rect.
3. `mountTile()` → `Surface.mount()`: `term.open(body)`, `fixWidthCache`, `fixLinkCache`, fit, `tie.pty.spawn({cmd, cwd: host.cwd(), cols, rows, env: {TIE_TILE}})`.
4. Returns pty id (= pid) or `{error}`; rejection counts as `{error}`.
5. Tile closed while spawning (`host.alive()` false): new pty killed.

Terminal state (`Term`, kind-private): `term`, `fit`, `pty`, `ptySize`, `oscTitle`, `proc`, `cmd`, `exited`, `search` (addon), `query`, `match`. The cwd is the tile's (`Tile.cwd`, `DIRECTORIES.md`): read via `host.cwd()`, the poll reports via `host.setCwd`. Shell code reaches it only through `Surface` (`title`, `tip`, `icon`, `cwdNow`, `paste`, `drop`, `appearance`, `info`, `busy`, `find`).

## Start directory

The tile's cwd at open (`DIRECTORIES.md` "Pathways"). Opened from a terminal: its shell's cwd, read fresh (`cwdOf` → `Surface.cwdNow` → `pty:cwd` → `lsof`), not the 2 s poll.

## Spawn (`src/main/pty.ts`, `settings.ts`)

- argv: settings `shell` (`parseCommand`: whitespace split, quotes group).
- Empty → `defaultShell()`: `userInfo().shell -l` (ignores `$SHELL`, which rc files may override), fallback `$SHELL`, `/bin/zsh`.
- `--cmd C` → `<argv> -i -c C`.
- Shell resolved via `PATH` or path (`~/` expanded). Not executable → `{error}` (`Shell not found or not executable: <shell>` + `Fix it in Settings → Terminal.`).
- cwd: the tile's, else home. Not a directory → `{error}` (`Directory not found: <cwd>`).
- Env added: `TIE_TILE`, `TIE_SOCKET`, `TIE_INSTANCE`, `PATH` with `bin/` prepended (`tie` available; `PACKAGING.md`), `TERM=xterm-256color`, `COLORTERM=truecolor`, `TERM_PROGRAM=tie`.
- Responsibility (macOS TCC): the shell is spawned disclaimed (`patches/node-pty+1.1.0.patch`: `responsibility_spawnattrs_setdisclaim` on node-pty's `posix_spawn`, applied by `patch-package` at install, before the rebuild). A program in the terminal asking for the microphone, camera, etc. prompts under its own name, and a grant to it is not a grant to Tie or to every other child; Tie only ever asks for its own permissions (it needs none: all web permissions are denied). Same call as Chromium's launcher; other terminals: unverified (`ENGINE.md`). Test: `sec-disclaim`.

## Paste (`paste.ts`)

- cmd+V on a tile (capture `paste` listener on `#tiles`) → `Surface.paste`; OS drops on a tile (`dropOnTile`) → `Surface.drop`. The terminal's go through `pasteInto()`, never straight to xterm.
- Asks first (`confirmDialog` `.paste-warning`, preview with control chars as red `^X`, first 2000 chars):
  - control characters (C0 except tab/LF/CR, DEL, C1): `warnPasteControl`.
  - newlines while the program hasn't enabled bracketed paste (would run): `warnPasteRun`.
- Cancel = nothing. "Paste anyway" or check off = raw text via `term.paste()`.
- Drops (`dropText`): files → shell-quoted paths + space; else first link; else plain text. Then activate + guarded paste.

## Links

- OSC 8 hyperlinks only (no plain-URL detection). Hover: the tile's link strip (`Host.hint`, bottom-left, UI realm) shows the real URL (`⌘-click to open <url>`), or `Blocked link: <uri>` for non-http(s) schemes.
- xterm 6.0 link cache: the linkifier reuses the links of the line last hovered even after its text changed (stale link on hover / cmd-click). `fixLinkCache()` forgets that line on every write while no link is under the pointer (with one, xterm re-reads the line itself) (private API; no-op if it changes; `sec-links` stale link case). Upstream master still caches: keep on 6.1 (`ENGINE.md`).
- cmd-click on http(s) → confirm dialog (`external.ts`, setting `confirmExternal`) → `tie.openExternal` → main, http(s) only. Plain click, other schemes: nothing. `SECURITY.md`.

## Size

- `ResizeObserver` on `.body` (host, after a successful mount) → `Surface.resize()` → `fitTerm()` → xterm resize → `pty.resize`.
- `fitTerm()` skips bodies under 10 px (collapsed, hidden tab).
- Resync after spawn: xterm may resize while the pty spawns.
- `t.ptySize` = last size sent; `tie list --json` `term` shows both (+ `pid`). Mismatch = bug (`assertPtySizes`).
- Grid from the fit addon: parent (`.body`) border box minus `.xterm` padding minus 14 px (xterm's scrollbar, hidden here: right slack). So terminal tiles pad `.xterm` (`--tile-pad`), never `.body` (counted as space: last row cut).
- Renderer: xterm's DOM renderer (no WebGL). xterm 6.0.0 bug: its width cache measures glyphs with integer `offsetWidth` (12 px: 7.1875 vs 7.2), the gap becomes row letter-spacing, text runs `cols × 0.0125` px past its `overflow: hidden` row, last column cut (2.8 px at 225 cols). `fixWidthCache()` measures fractionally (private API; no-op if it changes). Drop on xterm ≥ 6.1 (canvas measure upstream).
- Fonts: system fonts (`appearance.ts`), plus the generated block font ("Block font").
- Check: `terminal-fit` scenario (`termFit`, `assertTermFit`: screen inside body, no text past its row, full rows exactly `cols` cells; float size sweep).

## Block font

The DOM renderer draws every character with the font. Block, box, powerline, legacy-computing and Braille glyphs rarely fill the cell, so QR codes, fields and tables show gaps between rows (record `journal/2026-10-24-terminal-block-glyphs.md`). Tie generates, at runtime, a TrueType font whose glyphs are shaped to the terminal cell and puts it first in the terminal stack. Always on, no setting.

- Scope (518 glyphs, ~45 KB): blocks U+2580–259F (the shades U+2591–2593 from a second face: "Shades" below), box drawing U+2500–257F (whole range: light / heavy, dashes, double, rounded corners, diagonals, half lines), powerline U+E0B0–E0BF (triangles, chevrons, half circles, slants; overrides a Nerd Font's own), legacy computing U+1FB00–1FB3B (sextants), U+1FB70–1FB8B (eighths), Braille U+2800–28FF; plus a sentinel U+10FFFD. Glyph sheet: `tie-dev glyphs` (`HARNESS.md`).
- Font (`core/sfnt.ts`): conventional tables only (head, hhea, maxp, OS/2, hmtx, cmap (3,1,4) + (3,10,12), glyf, loca, name, post v3; no variation / color: stays on CoreText), exact bounds, quadratic curves for arcs. One non-overlapping outline per shape (`core/outline.ts`: rectangle unions, spliced convex pieces): overlapping contours render brighter on shared antialiased edges.
- Geometry (`core/blockfont.ts`): em 2048, `u = 2048 / fontSize` per CSS px, `d = u / DPR` per device px. Cell W, H = xterm's device cell / DPR; baseline from a DOM probe (canvas maths is a device px off in some configs). Cell boundaries overdraw: top / bottom 2 device px, right 1, left 0 (no seams; rows clip). Interior y edges snap to the device grid (the baseline is painted on it); x edges don't (cells start at fractional x). Advance = the primary font's `W`, so block cells merge into spans like text. Lines: light `max(1, round(fontSize · DPR / 13))` device px, heavy 2 ×, double: two light lines, gap 2 light; one set of line positions for every box glyph, so lines join.
- Braille: square dots on a 2 × 4 cell grid, rows snapped: patterns line up across rows and columns.
- Shades `░▒▓` (`core/shadefont.ts`): a second face, same family, `unicode-range: U+2591-2593`, ~1.5 KB: COLR v1 color glyphs, flat 25 / 50 / 75 % tones of the text colour (palette index 0xFFFF at an alpha; an outline font has no alpha, and patterns failed: record "Shades"). Rasterized by Fontations, not CoreText (the main font stays conventional).
  - Cell-filling, top / bottom overdraw as the blocks (rows clip).
  - Seams: neighbours share a pixel at fractional x; flat α glyphs would composite to less than α there (a light line per cell). Each glyph fades over 1 device px at both edges, in transmittance (`α(s) = 1 − (1 − α)^s`), both ramps left of their cell edge: where two meet the product is exactly `1 − α` at every pixel centre. Left of the edge, because a later cell painting its own background covers only what lies right of its edge (per-cell colours stay exact).
  - Exact x: Skia caches small color glyphs at whole device px; the COLR clip box (`CLIP`: 288 device px wide, centred on the cell, cell height: a tall box makes rows overlap in raster, slow) pushes them past its 256 px atlas limit, so they are drawn as paths at their exact position (`ENGINE.md`).
  - Self-check: the three shades drawn cell by cell at fractional x on a default (GPU) canvas, read back: tone within 0.03, deviation along the run ≤ 0.04 (seams), full cell height, the text colour. Failure: the shade face is deleted (stock shades), `[font]` logged; the block font stays. `tie state` `blockFont.shades`, `shadeError`, `shadeCheck`.
- Load (`renderer/blockfont.ts`): a hidden probe xterm with the terminal options gives the cell (`_renderService.dimensions`, as the fit addon) and a row for the baseline probe; `new FontFace(name, ArrayBuffer, {unicodeRange, weight: '1 1000', style: 'oblique 0deg 90deg'})` (no fetch: the CSP doesn't apply; one face for every weight and slope: no synthetic bold / italic). The family is set only after the face loaded (in-range glyphs are invisible before). New family name per generation (xterm's width cache is keyed by the font string); the old face is deleted.
- Self-check (no pixel readback): prepended in the probe, the cell and baseline don't move, and the sentinel (advance 3 W) measures 3 W, regular, bold and italic. Any failure: the family is left out (stock glyphs), log `[font]` (always on, values `untrusted`). Never breaks a terminal.
- Inputs: font stack, size, line height, letter spacing, DPR (`appearance.ts`: settings, previews, `watchDpr`); never terminal output. One font serves every terminal. Generation + check 30–160 ms; the first terminal at boot waits for it (at most 1 s); later changes show stock glyphs for that moment.
- Rows clip both ways: Tie's `.xterm .xterm-rows > div { overflow: clip !important }` (`style.css`), not xterm's inline style (6.1 betas set `overflow-y: visible`).
- Harness: `tie state` `blockFont` (status, family, cell, timing, shades), dev socket `block-font {on}` (stock glyphs to compare), `tie-dev glyphs` (sheet printed in the terminal), `tie-dev glyphs --png --group shades` (shots, zoom crops, tone report: `HARNESS.md`). Checks: `terminal-glyphs`, `terminal-glyphs-1x` (pixel scans: no seams in a field, a half-block QR, bands; ▀ edge within 1 device px of the row's middle; no bleed into empty rows with rows styled as 6.1; box lines continuous; bold / italic same ink; cell unchanged; sentinel 3 W; shade tones ±0.03, evenness, per-cell spans, same height as █; smoothing on and `antialiased`; DPR 2 and 1); unit `core/blockfont.test.ts` (table set, cmap 4 / 12, bounds, fontTools round trip when installed, geometry), `core/shadefont.test.ts` (tables, ramp maths, clip box, fontTools decode).

Known limits:

- A run of blocks bleeds 1 device px into a following cell with the default background (right overdraw; a cell with its own background covers it). Accepted.
- Dim cells show stripes at cell edges (50% alpha overlaps), as with stock fonts. Not fixable in a font.
- With font smoothing on, edges swell ~0.45 device px up / right: where two cells' overdraws overlap, a swollen edge row is a little brighter (box line edges).
- Shades: a run's last cell fades over its last device px (an antialiased-looking edge), and its first cell paints 1 device px into the cell on its left (the text colour at up to the shade's alpha: invisible after █ of the same colour, a faint tint over a letter or another colour).
- Shades need the GPU raster path (exact x); with CPU raster the check fails and shades stay stock.
- Shades cost more to paint than stock glyphs: each is drawn as a path (and each new text colour is a new color glyph). A screen full of shades repaints ~2–3× slower (7500 cells: ~0.4 s one colour, ~1–1.5 s every cell its own colour, vs ~0.13 / 0.5 s stock; record "Shipped"); bars and small areas: no visible difference.
- Shades as tone, not texture: users who like the font's dither pattern lose it (same as note below).
- Overrides the user's font for these characters (no setting; one if someone misses their font's own glyphs).

## Search

The search box (`TILES.md` "Find") on `@xterm/addon-search` 0.16.0 (pinned; released with xterm 6.0.0, no declared peer dependency; verified in a real instance 2026-12-01: highlights, counts, scrollback, wrapped lines; journal K1).

- Smart case; matches across wrapped lines and wide characters (the addon's line cache). Counts up to 1000 (`highlightLimit`; the counter shows `N/1000+`; past it the current match has no index: `0/1000+`).
- Highlights: decorations (`.xterm-find-result-decoration`, needs `allowProposedApi`), colors from the theme: its yellow mixed 30% (matches) / 60% (current, yellow border) into the background; the current match is also the terminal's selection. Theme change: searched again in the new colors.
- Anchor for `first` (typing, reopening): the current match (the addon's incremental search keeps it while it still matches), else the view's top (a selection of the user's own is replaced: U8 ignores it as a query); none at or after it: `findPrevious` from it (the closest before: the newest match above when the view is at the bottom).
- Scroll (D1b): the addon scrolls a match outside the view to the middle; then the view is set by the shared rule from where it was: stays if the match was fully visible there, else its row at 1/3 (next) or 2/3 (previous) of the rows, clamped to the scrollback.
- Output or a resize while a query is set: the addon searches again 200 ms later (no scroll) and reports (U5). Dismiss: decorations and the match selection cleared (a selection the user made since stays).
- Harness: `tie state` `find.<id>.kind`: `viewportY`, `baseY`, `rows`, `match` (selection position), `highlights` (decoration elements). Scenario `search-terminal`.

## Keys

- Shortcuts: main, `before-input-event` (`INPUT.md`). Everything else: xterm's hidden textarea.
- Why shift+letters: xterm cancels the keydown of printable keys (the text system never sees them, held lowercase repeats), except A-Z, left to `keypress` for macOS caps-lock input methods (`CoreBrowserTerminal.ts` "HACK: Process A-Z"). Those reach the text system, which shows the accent picker.
- macOS press-and-hold (accent picker, e.g. holding shift+W in nvim → `Ŵ` bubble) off: main registers `ApplePressAndHoldEnabled = false` at startup (`systemPreferences.registerDefaults`), so held keys repeat.
  - Registration domain: in memory, nothing written (dev bundle id `com.github.Electron` is shared); before any window, so no relaunch.
  - User override: `defaults write com.salezica.tie ApplePressAndHoldEnabled -bool true` (app domain beats registration domain).
  - Check: log `[keys] press-and-hold "0"` (`keys` scenario). The picker itself needs a held real key in a visible window: not drivable by the harness.

## Observe

| Source | How | Sets |
|---|---|---|
| Output | `pty:data` | `term.write`, shelf activity (`host.activity()`) |
| Title escape | xterm `onTitleChange` | `oscTitle` |
| Foreground process | node-pty `process`, polled 500 ms | `proc` |
| Shell cwd | one batched `lsof -d cwd` every 2 s | `Tile.cwd` (`host.setCwd`: titles, tab title) |

`displayTitle()`: `customTitle`, else `Surface.title()`, by setting `terminalTitle` (`SETTINGS.md`, read from `prefs`):

| `terminalTitle` | Title (first match) | Tooltip |
|---|---|---|
| `auto` | `oscTitle`, then as `command` | none |
| `command` (default) | `cmd`, `proc` (shells too: `zsh`), `terminal` (program titles ignored) | none |
| `directory` | basename of `Tile.cwd`; `~` for home | full path, `~`-abbreviated (`Surface.tip`) |

- Basename + tooltip: titles ellipsize at the end (title bar, shelf, tab), so a full path would hide its last part.
- Setting applied (Save, Reload, Recreate: renderer `applySettings`): `refreshTitle` on every tile.

`displayIcon()`: `customIcon` (user text: escaped, never markup), else `Surface.icon()`: always glyph `terminal`, whatever the program (no per-program icons). Glyphs: `GLYPH` line SVGs, muted `currentColor`.

Meta changes: `host.changed()` → `refreshTitle()` → `tile-meta` event.

## Exit

- Writes `[process exited with code N]`, `host.exit(code)`: sets tile `exit`, title shows `✓` / `✗ N`.
- Shell tiles (no `cmd`): `host.close()`. `--cmd` tiles: stay open.

## Errors

- Spawn failure (shell, cwd, throw): `host.error()` → `showError()`: "Error" + message replaces content. Tile stays open; `tie list --json` shows `error`.
- Settings refuse to save an invalid shell (`SETTINGS.md`).
- Calls on a pty that node-pty would throw on are dropped in `main/pty.ts` (logged `pty`): sizes that aren't positive integers, non-text writes, a resize / write / kill after the terminal side closed (`ioctl EBADF`: the exit comes only once the process is gone too). Scenario `terminal-pty-errors` (bad sizes and writes; the EBADF case is not reproduced).

## Busy

A terminal is busy when closing it would kill something (`Surface.busy()`, asked at close / quit time):

| Tile | Busy |
|---|---|
| Shell (no `cmd`) | the shell has at least one child process: foreground command, pipeline member, background or suspended job |
| `--cmd` | the command is alive (pty not exited) |
| Exited (`exit !== null`) | never |

- Read fresh at decision time (not the polls): renderer `tie.pty.busy([pid])` → main `pty:busy` → `pty.busy(pid)` → `childrenOf(pid)` (`native/peer`, libproc `proc_listchildpids`).
- `what`: the command (`cmd`), else node-pty's foreground name read now unless it's a shell (`SHELLS`; a background job: unknown, dialogs say "running").
- `native/peer` missing: busy = foreground process isn't the shell (background jobs missed).
- Shell plugins that keep a child (async prompt workers) make that shell always busy: close always asks, `tie replace` always fails.
- `tie replace` (`CLI.md`): same rule, tie's own pid ignored (`pty.busyIgnoring`); its error names the first other child (`native/peer` `nameOf`).

## Close

`closeTile()` → `disposeTile()`: `Surface.dispose()` (kill pty, dispose xterm), remove element, drop from `S.tiles`. Confirm before closing a busy one: `INPUT.md` "Closing".

## Limitations

- No terminal read/write over the CLI (by design: secrets, elevated programs).
- `Tile.cwd` up to 2 s stale (poll); tiles opened from a terminal read it fresh.
