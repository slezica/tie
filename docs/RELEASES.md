# Releases

Notes per release: what changed for the user, and what still needs a manual check. Newest first. Cut with `tie-dev release --version X.Y.Z` (`PACKAGING.md`).

## Unreleased

- Terminals: block, box-drawing, powerline, legacy-computing (sextants, eighths) and Braille characters fill the cell: QR codes, bars and fields without gaps between rows, table lines that join (light, heavy, double, rounded), powerline segments the height of the row, Braille plots evenly spaced. Tie draws them with a font it generates for the current font, size, line height and display (`TERMINALS.md` "Block font"). If that font can't be used, terminals keep the stock glyphs and the log says why (`[font]`).
- Shade characters `░▒▓`: even 25 / 50 / 75 % tones of the text colour, the full cell like the blocks beside them (no row gaps, no dither pattern, no lines between cells), from a small second generated font with color glyphs (`TERMINALS.md` "Block font" Shades). If it can't be used, shades keep the font's own glyphs and the log says why (`[font]`).
- Dev: `tie-dev glyphs`: glyph sheet printed in the terminal; `--png`: stock glyphs vs the block font, one image per group; shades: zoom crops and a tone / evenness report.
- Search in tiles: `cmd+F` (rebindable: "Find in tile") opens a search box on the active tile: matches highlighted, a `3/17` counter, Enter / Shift+Enter next / previous (wrapping), Esc closes and clears the highlights. Smart case (an upper-case letter makes it case-sensitive). Terminals (scrollback included), markdown, text, html pages (also with "Scripts blocked"), browser tiles (Chromium's find). A match off screen comes to a third of the view (two thirds going back); one already visible doesn't move the view. Output, file changes, reloads and navigations while the box is open search again. Reopening shows the last query, selected. Not in image and hex tiles (`TILES.md` "Find").
- Rename in place: double-click a tile's title text or a tab: the title becomes the field. Enter or clicking away applies, Esc discards, empty = the automatic title. A tab grows and shrinks with the text, up to its maximum. Double-click on the rest of a tile's title bar expands. Fixed: Enter in the menu's rename / icon field also reached the terminal.
- Expand replaces zoom: the expanded tile covers the board on its own layer; the other slotted tiles are hidden (no more squashed bars) and come back exactly as they were. Floats stay above it and usable. Toggle: the title-bar button (accented while expanded), a double-click on the title bar, `cmd+E` (new, rebindable: "Expand / restore tile"). Per tab. Keys and `tie focus` never reach a hidden tile (`tie focus` on one: error); new tiles opened while expanded land hidden, the expansion stays. While expanded the board takes no drops (the drag label shows a forbidden sign); shelf and tabs do. A collapsed tile can be expanded and is collapsed again after. Collapse and expand buttons say Restore when that is what they do. `tie list` flags: `expanded`, `hidden` (was `zoomed`).
- Shelf labels (setting Appearance > Layout, "Shelf labels in top and bottom bars": Always / Never / Only if modified; default Never): in a top or bottom bar, shelf items show a short title beside the icon, up to 140 px (× the bar's scale), cut with an ellipsis. "Only if modified": only tiles you renamed. The short title: a file's name (markdown, text, image, hex, html), a browser page's path (or its host at `/`), a terminal's title; a custom title wins. The tooltip keeps the full title. Side bars: the list form shows short titles too; narrow bars stay icons only.
- Shelf drags with labels: the slot under the pointer follows the items' real widths; the ghost is the item it becomes (label included) and the strip keeps its size during the drag.
- Tabs keep 25% of their bar where the shelf presses them (was a fixed 140 px; never less than that). With room between them, both keep their natural size.
- Settings, Appearance: the font warning sits beside the Font label (the page fits whole with the new row).

Manual testing:

- A real session with `qr`, `btop` (Braille graphs), a powerline prompt (Nerd Font) and box-drawing TUIs; compare with the stock look by eye.
- Move the window between a Retina and a 1x display: glyphs regenerate (no gaps, no blur after the move).
- macOS System Settings font smoothing on / off: no seams in a block field or QR.
- Settings preview: dragging the font size / line height: stock glyphs for a moment, then the block font (no lasting gaps).
- Dim (`ESC[2m`) blocks: stripes at cell edges (known, as with stock fonts).
- Shades in a real window (GPU raster): fields of `░▒▓`, `███▓▒░`, a progress bar, btop's tty graph mode; no lines between cells at 2x and 1x. Also `tie state` `blockFont.shades` is `ready`.
- Shades with many distinct truecolor colours (e.g. `lolcat` over shades, image-to-text with shades): first display of each new colour is slower (`TERMINALS.md` known limits); check it stays acceptable.
- Search: in a visible window, with real keys: the box's look in light and dark themes (terminal decoration colors, the viewers' yellow, html pages' Chromium colors); a busy terminal (`top`, a build log) with the box open (re-search every output burst: counter steady, typing in the box not slowed); a large text file (10 MB) typing in the box; Esc in vim / less with the box open stays the program's.
- Rename in place, with real keys in a visible window: an emoji / IME name; a name pasted with line breaks (one line); rename a tab in a narrow side bar.
- Expand, in a visible window: the accented button in light and dark themes; browser and html tiles hidden under an expanded tile (no bleed, nothing clickable through, no flicker when they come back); `cmd+E` from inside a browser guest and a content frame; a drag over the board while expanded (forbidden sign beside the pointer).
- Shelf labels, in a visible window: Always / Only if modified in light and dark themes, at 40 and 60 px bars; long titles and emoji / CJK custom titles (ellipsis); hover reveal centred on a labeled item, holding its place when the item is renamed (only the arrow moves); dragging a labeled item along a full strip (slot under the pointer, no jitter); a file template dropped on the strip (its ghost says "file", the item then the file's name: one shift, after the picker).

## 0.10.0 (2026-11-25)

- Electron 45.5.0 (Chromium 156.0.8078.109, Node 24.22.3; was 45.4.1). No behaviour change in Tie.
- Bar edges: no longer light up on hover in normal use (the resize cursor shows); lit while dragged. The edit layout mode keeps the hover highlight.
- Empty shelf in a top / bottom bar: one slot wide (was three).
- Edit layout mode: the other components make room for the dragged one's preview (was overlapping at a bar's far end, before the first or between two); the preview shows the drop's result.
- Bars: every bar goes down to 40 px (top / bottom were 32, sides 48). Sizes stored below 40 grow to 40.
- Side bars: shelf and template icons the same size as in a top / bottom bar of the same thickness (1x at 40 px, 1.5x from 60 px).
- Tabs in a side bar: no larger minimum (was 65 px); the bar goes down to 40 px, showing a letter or two of each title. The edit layout mode no longer widens a bar under the dragged tabs.
- Edit layout mode: the drag box shows off the bars too, following the pointer; it snaps into a bar's slot (animated) and back out. Released off the bars, it returns to the component's place (nothing changes).
- Dev builds: the quit question reads "Quit Tie (dev)?".
- Edit layout mode: the drag box carries the component's label ("Tabs", "Shelf", "Templates"), whole, off the bars and snapped; the label leaves the component's place meanwhile.
- Edit layout mode: every label reads whole: components shorter than their label (an empty or one-item shelf) grow along their bar while the mode runs; back to their size when it ends. Side bars at 60 px and below rotate all their labels.
- `tie-dev install --restart`: the installed app opens as itself (was coming up as the dev instance: `open` passed `TIE_INSTANCE=dev` on).

Manual testing:

- Verified 2026-11-24 (user): a real session on Electron 45 (terminals, browser tiles, drags, pinch / scroll feel).
- Bar edges in a visible window: no lit line on hover, lit while dragging; lit on hover in the edit layout mode.
- Edit layout mode: the others sliding aside during a drag (feel of the 140 ms shift); a reorder in a component's own list (its content and label hide).
- Edit layout mode, drag box: following the pointer over the board (no lag), snap into a bar and out (140 ms), the return animation after a release off the bars; Escape mid-drag (box gone at once).
- 40 px bars in a real window: side bar with shelf / templates (icons match a 40 px bottom bar), side bar holding the tabs (rows, brand, `+`, ellipsis).
- Edit layout mode, labels: the label inside the drag box (free, snapped, mid-snap: a brief overhang), its place left blank meanwhile; grown empty / one-item shelf in a 40 px bottom and side bar (the "+" centred under the label), others shifted to make room; Done / Cancel: everything back to its size, no jump.

## 0.9.0 (2026-11-22)

- Bars resize by dragging their board-side edge (double-click: default size). Horizontal 32 to 60 px, content scales; vertical 48 px to 30% of the window. Sizes kept in `<instance>.ui.json`.
- Tabs: Close in the tab menu; middle-click closes.
- Toolbars: four bars (top, bottom, left, right); tabs, shelf and templates each in any bar, at either end, in any order. Edited in Settings → Appearance → Layout → Modify (drag components to any edge); `toolbar` is migrated.
- Title strip (traffic lights) holds no Tie UI: a top bar sits below it.
- Vertical bars: tab list with titles, shelf and templates as lists (icons only when narrow), reveals open sideways.
- Shelf overflow: fades and auto-scroll while dragging, as tabs.
- Empty board: the bars' edges drawn as a tile's border would.
- Edit layout mode: bars resize there too (Cancel / Escape restore the sizes, Done keeps them); labels always inside their component, shrunk or truncated when it is small.
- Side bars: first and last components level with the board's top and bottom edges. Shelf / tab list no longer jitter while auto-scrolling in a drag.
- Narrow side bars: icons at the default size from 48 px; an empty shelf there is one slot with a muted "+".
- Empty shelf in a top / bottom bar: the muted dashed "+" shown at rest too (accent during a drag).
- Side bars: against a top / bottom bar the end item keeps a 2 px gap to the divider (was touching it).
- Tabs in a side bar: the bar is at least 65 px wide (5 letters of a title). In the edit layout mode, dragging the tabs over a narrower side bar widens it (animated); dropped there, it keeps that width.
- UI stylesheet read as UTF-8 (was windows-1252; only comments were affected).

### Pending manual testing (toolbars)

- Verified 2026-11-22 (user): traffic lights in the title strip; side bars drag the window on empty space.
- Verified 2026-11-24 (user): shelf reveal from a side bar stays open while the pointer crosses the bar; edit layout mode: bars do not drag the window, preview animation and gravity flip, side bar growing under the dragged tabs; bar edges: resize cursor, no window drag, double-click resets (edit layout mode too); the "Other" list below.
- Found in that pass, fixed (see Unreleased): empty shelf placeholder width; side bar minimum vs top / bottom; edit mode drop at a bar's far end (previews overlap) and no preview off the bars; bar edge lit on hover in normal mode.

### Other

- Settings panel: Save disabled when nothing differs from the active settings.
- Settings panel: About page (versions, instance, settings and log paths).
- Settings panel: `~` path on the status line (full path in its tooltip).

## 0.8.1 (2026-11-19)

Supersedes 0.8.0 (same day, tagged, never installed): adds the pty fix below.

Changes since 0.7.0:

- Key bindings: configurable (Settings → Bindings; capture fields, conflicts, Alt-only chords allowed).
- Settings file: read at start only, never reloaded or written by itself. Edited on disk: banner in the panel (`Ignore` / `Reload`). Unparseable at start: dialog (`Close` / `Recreate with defaults`, with a `.bak`). Save sets the file to 0600.
- Shelf: multi-select (cmd+click), group close / unshelve / move / drag.
- Terminal: a link no longer on screen can't be hovered or opened (stale link cache); bad pty calls no longer raise an exception dialog.
- Links out: the dialog shows the site from the parsed URL and warns about a user name before the site address. Download names and page titles: bidi and control characters removed.
- CLI: `tie state` answers in dev builds only.
- Uncaught errors in the main process are logged (`[error]`, with the stack).
- Electron 44.11.5.

Pending manual testing:

- Verified 2026-11-24 (user): a saved Alt chord runs in a terminal and in a markdown tile; uncaught-error dialog in a visible instance.
- Non-US keyboard layouts (`PENDING.md` I40).

Known, not fixed:

- `ioctl EBADF` on a pty resize was seen in harness runs and is now caught, but its trigger was not reproduced.
- Guest hang (`unresponsive`) has no test (`ENGINE.md`).

