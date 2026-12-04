# Layout

## Locations

`location(id)`: `slotted` (`S.tree`, rect from `compute()`), `floating` (`S.floats`, own rect), `shelved` (`S.shelf`, reveal rect, `SHELF.md`).

- `place(id, placement)` (`ops.ts`): `detach` from anywhere, insert, `activate` (shelf: `focusNext` if it was active).
- Placement: `{type:'slot', at, side}` | `{type:'float', rect?}` | `{type:'shelf', index?}`.
- `detach` clears the tile's collapse, expand, pin, reveal, selection.
- `swap(a, b)` (`ops.ts`): exchange two tiles' locations, same space only (else no-op, debug log). Any pair: slot ↔ slot (leaf ids, `swapLeaves`: sizes and donors stay with the positions), slot ↔ float (the slotted tile takes the float's rect and z-order), float ↔ float, shelf ↔ anything (shelf index).
  - Each tile keeps its own collapse / expand where the new place allows (`canCollapse`); onto the shelf: collapse, expand, activity cleared; off the shelf: pin, reveal, selection cleared.
  - Active tile left hidden under an expanded one ("Expand"): `focusNext`.
  - Active tile stays active; moved to the shelf: `focusNext`.
  - Keys: `cmd+shift+arrows`; mouse: a tile dropped on a slotted tile's center zone (`INPUT.md` "Drop targets"); CLI: `tie move --swap`.
- `replaceTile(old, id)` (`ops.ts`, `tie replace`, `CLI.md`): `id` takes `old`'s place (leaf via `replaceLeaf`, float rect + z-order, shelf index) and state (active, expanded, collapsed, pinned, revealed), then `old` closes (`closeTile`). Same space only (else no-op, debug log).
- `displaceTile(old, kind, opts)` (`ops.ts`): a new tile takes slotted `old`'s exact leaf, `old` moves to the end of the shelf (just shelved: not revealed, not pinned); the new tile is active. Built as open-shelved + `swap` + `activate`. Mouse: a template or OS file dropped on a tile's center zone.
- `moveToSpace(id, spaceId)` (`ops.ts`): into another space (drop onto its tab, `TABS.md`): `detach`, then `place(besidePlacement(null))` there (active in that space); the source space `focusNext`s if it was active there, and closes if emptied. Same space: shelved → unshelved beside; else no-op. `{activate: false}` (CLI `--tab` into the visible tab): as `place`.

## Slot tree (`src/core/layout.ts`)

- `row` = side by side, `col` = stacked. Sizes are fractions, sum 1.
- Normalized after every change: no single-child splits; nested same-dir splits merge (sizes multiply).

| Function | Effect |
|---|---|
| `insert(root, target, side, id)` | New leaf takes half of target. Same-dir parent: sibling; else target becomes a 2-split. Unknown/null target: first leaf |
| `remove(root, id)` | Freed space back to its donor (the sibling subtree holding it: split then close restores sizes), else to siblings proportionally. Unchanged tree keeps identity |
| `move(root, id, target, side)` | `remove` + `insert`; onto itself: no-op |
| `swapLeaves(root, a, b)` | Exchange two leaf ids (donor links relabeled: they follow the positions). Only one present: it takes the other id. Neither / same: unchanged |
| `replaceLeaf(root, a, b)` | `b` takes `a`'s leaf (size, place, donor; leaves with donor `a` now point at `b`). `b` already in the tree: removed first. `a` absent / same: unchanged |
| `resize(root, path, index, dpx, len, min)` | One border; only the two neighbors change. Min `MIN` = 80 px (at most half the pair) |
| `equalize(root, path)` | Every child of the split at `path` gets `1/n` (border double-click) |
| `insertGroup(root, at, side, ids, board, opts)` | Leaves `ids` as a group: "Group insertion" below |
| `dropZone(rect, x, y)` | `'center'` inside the centered `CENTER_ZONE` (25%) rectangle, else the nearest edge (rect split by diagonals) |
| `nearestEdge(rect, x, y)` | The nearest edge, no center (group drops) |
| `compute(root, area, opts)` | Tile rects + border hit areas |

### Group insertion

`insertGroup(root, at, side, ids, board, opts)`: how several tiles land on the board together (shelf group: `cmd+S`, "Move N to tab", drag; `ops.ts` `placeGroup`).

- Area: what `insert(root, at, side, ids[0])` gives that tile, measured with `compute` in `board` with `opts` (the board's `layoutOpts()`). Empty tree: the whole board.
- Split evenly along the area's longer side (`w >= h`: `row`, side by side; else `col`, stacked), in order.
- Normalized: a group in the parent's direction merges into it (shares multiply); the other children's shares are those of a single insert.
- Donors: every group leaf has the target (`at`) as donor: closing all, in any order, gives the target its space back.
- N = 1: exactly `insert`. `ids` already in the tree: moved.

`compute()`:

- Collapsed leaf: `--title-h` thick; others share the rest by size. All collapsed: last stays uncollapsed.
- Borders only between two non-collapsed siblings (none drawn while a tile is expanded: "Expand").

## Floats

- `S.floats` order = z-order, last on top. `activate()` raises.
- Min 200×120. Clamped into the board on every render.
- Default rect: 45% of board, centered. `--float` on an already floating tile keeps its rect.
- Always above slotted tiles. Not drop targets.
- Px coords: not proportional to board size.

## Collapse

- Shape: slotted in `col` → bar (`collapsed-h`); in `row` → vertical strip, rotated title (`collapsed-v`); floating → title bar (`collapsed-h`).
- Button arrows follow the shrinking axis: horizontal in `row`, vertical in `col` / floating (`render.ts` `setButtons`). Kind icon stays upright on the strip.
- Not for a root slotted tile or shelved tiles (button hidden). Slotted tile left without siblings: collapse cleared.
- Uncollapse: title click, button, `tie focus`.
- The expanded tile: shown full size, its collapse kept ("Expand").

## Expand

A tile drawn over the board, the layout under it untouched and hidden (`S.expanded`, per space).

- Slotted or floating. One per space, kept across tab switches. Toggle (`toggleExpand`, `ops.ts`; the tile becomes active either way): title-bar button, title bar double-click (off the title's text: that renames, `INPUT.md` "Rename"), `cmd+E` (`toggle-expand`, the active tile). A sole slotted tile too.
- Rect: what a single slotted tile gets (the board: `boardRect()`, padding kept). Layer: `Z.expanded` 8, above the borders (5), below the floats (10+i): every other float stays above it and usable (moved, resized, activated: the expansion stays). A float keeps its own rect for after.
- The layout is computed as if nothing were expanded (`compute` knows nothing of it): only the expanded tile's rect is overridden (`render.ts`). The other slotted tiles keep their rects, hidden (`hidden(id)`, `state.ts`; `.tile.hidden`: `visibility: hidden`: not drawn, no pointer, no bleed past the rounded corners; never unmounted: terminals run, grids unchanged). Resize borders not drawn. No animation.
- Indicator: the expanded tile's button only (unexpand icon, accent: `.tile.expanded .btn.expand`).
- Collapse: a collapsed tile can be expanded: shown full size, collapse button hidden, a title click doesn't uncollapse it; its collapse stays in `S.collapsed` (`shownCollapsed`, `state.ts`) and is back on unexpand.
- Focus never reaches a hidden tile: `activate` refuses one (the input stays; nothing active: `focusNext`); `focusNext` skips them; focus keys rank the expanded tile and the floats only (`keys.ts` `neighbor`); swap keys never move the expanded tile (floats among themselves). `tie focus` on a hidden tile: error, nothing changes (`CLI.md`).
- New slotted tiles (split, `tie add`, template or file dropped onto a tab, OS file drop) land in the hidden layout, hidden; the expansion and the focus stay. A new float shows as usual. `tie move` works on the hidden layout, no focus change; a tile moved there is hidden.
- Drags: the board takes no drop (`computeTarget`: `forbidden`, no preview; the ghost shows a forbidden sign); shift (float) drops still land, except for the expanded tile itself. Shelf and tab drops as usual; the expanded tile dropped there ends the expansion.
- Ends: unexpand; the tile closed, shelved, moved to another tab (or within the board by `tie move`: `detach`). `replaceTile` passes it on.
- Ping, activity on hidden tiles: nothing shown.

## Focus

- `S.active`: per space. Null when no board tile is left, or with a shelf selection (`SHELF.md` "Selection"). A pinned shelved tile can be active.
- `S.mru`: most recent first, updated by `activate()`.
- After close or shelve: `focusNext()` = MRU tile still on the board, not hidden ("Expand").
- `activate()` calls `refocus()` only if its space is visible.
- `refocus()`: keys to the active tile; blur if none, collapsed, or it can't take them (`Surface.focus()` false: not started).
- Empty board: hint "Drag a terminal from the templates, or press ⌘D".

## Ping

`tie ping [--tile id] [--clear]`: soft attention mark (`Tile.pinged`). Strong counterpart: `tie focus`.

- No focus, layout or tab change. Ignored for the active tile of the visible tab.
- Yellow (`--yellow`): title-bar icon glow (the active tile's icon glows accent; no extra element, title text never moves), shelf item dot (hides activity dot), tab dot (non-current tabs only).
- Cleared by `activate()` (click, focus keys, `tie focus`, pin, switching to its tab) or `--clear`.

## Bars

Window chrome around the board (`renderer/bars.ts`, rules `core/bars.ts`; design: `journal/2026-11-19-configurable-toolbars.md`).

- Title strip `#titlebar`: the system traffic lights only, never Tie UI. `--strip-h` 28 px; 0 with `borderless`. Drags the window.
- Four bars `#bar-top`, `#bar-bottom`, `#bar-left`, `#bar-right` (`.bar.h` / `.bar.v`).
  - Top / bottom: full width; top sits below the strip. Left / right: between them (S9).
  - Each: `.group.start`, `.bar-space`, `.group.end`. Groups are `display: contents`: components are the bar's flex items.
  - Each its own size ("Bar sizes" below): top / bottom 40 px high by default, left / right 160 px wide.
- Components: `tabs` (`#tabs`, with `#brand` always just before it), `shelf` (`#shelf`), `templates` (`#templates`).
- Layout: setting `bars` (`SETTINGS.md`): per bar, `start` and `end` lists of components, in order. Each component in exactly one bar. Default: bottom, `start: [tabs]`, `end: [shelf, templates]`.
- `applyBars(bars)` (from `applyAppearance`): moves components into their groups (only what changed: a move resets scroll); hides an empty bar (`hidden`, no space); root class `has-<bar>` sets its inset var.
- Templates divider: only when beside the shelf in the same group, on the side facing it (`.after-shelf` / `.before-shelf`).
- Contest along a bar (S12): `#tabs` content-sized, shrinks first (`flex-shrink` 1e6) down to `min(content, max(--tabs-min, 25% of the bar))` (`calc-size`; width, or height in a vertical bar; `TABS.md` "Overflow"), then the shelf; templates never. Free space: `.bar-space`, between the groups.
- Window drag: bars are `-webkit-app-region: drag`; tabs, `+`, `#shelf`, `#templates` are `no-drag`.
- Vertical bars (`.bar.v`): a column; components stretch to the bar's width less `--pad` each side. Everything along y: tab rows (`TABS.md` "In a vertical bar"), shelf / template rows and their forms by width (`SHELF.md` "Forms"), drop slots, overflow, auto-scroll; reveal beside the item (`SHELF.md`). Dividers: templates on the side facing the shelf (top / bottom border); tabs overflow divider below the tabs.
  - Ends (S45, S48): against the title strip or the window, level with the board: the start group's first box starts at the board's top edge, the end group's last box ends at its bottom edge (a tile's outer box); padding max(0, `--board-pad` - the inset there): 0 against the strip, 6 against the window (borderless top, no bottom bar). Against a top / bottom bar (a junction divider): 1 px + `--slot-gap` (the divider's row, then the bar's item gap, 2 px). Never the bar's own `--pad`.
- Junction dividers: where a side bar ends against a shown top / bottom bar, a 1 px line across it (`.bar.v::before` at its top with `has-top`, `::after` at its bottom with `has-bottom`): `--border` (tile borders; the templates divider's `--fg-c`), inset by `--pad` like the bar's rows (4 px in a narrow bar). On the board edge's pixel row: a tile there has its 1 px border on the same row (collinear, never doubled). The bar's end component clears it by `--slot-gap` (S48). None where only one of the two bars shows.
- Board edge (`#board-edge`, design S41): while no tile is slotted (`body.bare`, `render.ts`: `S.tree` empty), the board's edges against the shown bars drawn as a tile's border: 1 px on the board's edge pixels, only the sides with a bar (`has-<bar>`). Two layers (`::before` `--tile-bg`, `::after` `--border`): the same pixels as a tile's border. Under every tile (floats, an expanded float cover it); a slotted tile (its border draws the edge) hides it: never doubled. Level with the junction dividers.
- Scrolling lists (tab list, shelf strip): `overflow.ts`, axis per the component's bar (`TABS.md` "Overflow"). No scroll anchoring (`overflow-anchor: none`): only Tie's code scrolls them (a ghost move mid-drag would shift the scroll and fight the auto-scroll).
- Lookups: `bars()` (layout applied), `barOfComponent(c)`, `verticalComponent(c)`.

### Bar sizes (`renderer/barsize.ts`, rules `core/barsize.ts`, file `main/uistate.ts`)

Design S19 to S24.

- Each bar has its own size (top / bottom: height; left / right: width), kept while the bar is empty (it shows at that size).
- Limits (static: a stored size; `HBAR`, `VBAR`):

| Bars | Default | Min | Max |
|---|---|---|---|
| Top, bottom | 40 | 40 | 60 (1.5x) |
| Left, right | 160 | 40 (holding the tabs too) | 30% of the window width (stored: up to 1200) |

- Shown size (`shownSize`): the stored one within today's limits. A window narrowed below a side bar's 30%: shown clamped, stored kept (back when the window grows). Choice: the user's size is not lost to a temporary small window.
- Minimum 40 for every bar (S53): a stored size under it (an older file: 32, 48 were minimums) is clamped up at load. A side bar holding the tabs has no larger minimum (S54): at 40 a tab row shows one or two letters and the ellipsis ("n…", `TABS.md`); the user's choice, not the resizer's. A window too small (30% < 40): the minimum wins.
- Resize: drag the bar's edge (`.bar-edge`, `INPUT.md`). Live: the bar, the board insets and every tile follow at each move. Double-click: the default size. Also in the edit mode ("Edit mode").
- Edge strip: 6 px, 4 inside the bar and 2 over the board (tile borders, float handles keep the rest); z 1500 (above floats and an expanded float, below reveals, previews, menus); in the edit mode 6600 / 6601 (above its root); `no-drag` (carved out of the bar's window drag region: after the bars in the DOM). Corners: top / bottom edges span the width and win (z 1501); side edges run between them. Lit (accent, as tile borders) while dragged; on hover only in the edit mode (normal use: the resize cursor says it; feel round 6).
- CSS (`applySizes`, at each render, only on change): root `--size-<bar>` (shown px; `has-<bar>` maps it to `--bar-<bar>`), per bar `--k` (content scale); per side bar `.narrow` (its form) and `--kn` (its narrow scale).
- Horizontal scale (S19, `barScale`): `--k` = size / 40, 1x at 40 to 1.5x at 60. Scaled (× `--k`): `--slot` (shelf items, templates, the "+" hint and ghost slots, `+` in a drag), glyphs, custom icons, dots, tab height (via the tab list's padding), paddings, radii, gaps, `+`, close button, tab list floor, text (tabs, brand, `+`). JS measures (drop slots from the items' boxes, the "+" hint's length, reveal, overflow fades, ghost slots): no constant to change.
- Side bars: `--k` 1 (tabs never scale); their shelf and templates in the narrow form scale by `--kn` (`narrowScale`, set per side bar; `SHELF.md` "Forms"): the same formula as `barScale` (S53): at the same size an icon, its slot and its room across are the same in a top / bottom bar and a narrow side bar (40: 28 px slot, 16 px glyph, 6 px each side; 50: 35, 20, 7.5; 60: 42, 24, 9). A narrow side bar sets its own `--pad` to 4 px (rows, dividers; not its ends: `--board-pad`): a 40 px bar holds the 1x slot.
- Persistence (S24): UI state, not settings. File `<stateDir>/<instance>.ui.json` (0600, `ARCHITECTURE.md` "Instances"): `{ "bars": { "top": 40, "bottom": 40, "left": 160, "right": 160 } }`.
  - Main owns it: read once at start (`parseUiState`: missing, unparseable, wrong shape → defaults; per field: known bars with finite numbers, clamped to the static limits, else the default; problems logged `[app]`, never a dialog); handed to the renderer at boot (`ui:get`).
  - Written at a resize's end only (drag release, double-click; in the edit mode: at its end, "Edit mode"): the renderer sends the bars whose size the file lacks (`ui:bar-sizes`; it tracks what it wrote); main cleans it again (`cleanSizes`: a plain object of known bars → finite numbers, clamped; else dropped, logged `[security]`; not an object: refused), writes the whole file if anything changed. Never during a drag, never at load.
  - Not touched by the settings panel (its layout Reset included), nor by `bars` changes.

### Drops on bars (`barDropAt`, used by `drag.ts` `computeTarget`)

- Point in a shown bar → the component whose span (along the bar's axis: x, or y in a left / right bar) holds it.
- Else (bar space, brand, gaps) → the nearest drop-taking component in that bar, along its axis (`dropComponent`, `core/bars.ts`; ties: the first).
- Tabs: on the tab list → that tab (`tabDropAt`, along the axis); `+`, rest of `#tabs`, bar space → a new tab (`TABS.md` "Drops onto tabs").
- Shelf: on the strip → the slot under the pointer (along the axis); bar space before it → slot 0, after it → the end (`SHELF.md`).
- Templates, a bar holding only templates: no drop.
- Tabs and shelf in different bars: each bar only sees its own components.

### Edit mode (`renderer/layoutedit.ts`)

The layout edited by drag (design S28 to S38). Entered from the settings panel's Layout row (`Modify`, `SETTINGS.md` "Layout row"); `editLayout(done)`.

- Root `#layout-edit`: covers the window below the title strip, transparent, z 6500 (menus 6000 < it < settings 7000 < dialogs 7500). Nothing under it takes the pointer: no tab switch, reveal, pin, spawn, context menu, wheel, tile drag.
- Not a window drag region (`no-drag`); bars neither while it runs (root class `layout-editing`). The title strip still drags the window.
- `.le-dim`: the board area between the bars that exist (`--top-h` etc.), the dialog backdrop's color. Tiles keep running behind it; they re-lay out as bars come and go.
- `.le-bar[data-bar]` (S31), one per bar: an existing bar outlined (`.exists`, its rect); an absent one a dashed zone at its edge. Zones never overlap (`barZones`, `core/bars.ts`): potential top / bottom between the side bars that exist; potential left / right between the top / bottom zones.
- `.le-comp[data-c]`: one box per component (tabs: with the brand), the drag handle. Outlined; hover highlights. Clipped to its bar.
- `.le-label[data-c]` (S37): "Tabs", "Shelf", "Templates", inside the component's box, centred on it, never past it: 4 px clear on every side (`INSET`). Window-positioned (push nothing). Whole: full size, never cut (feel round 8). The bars' components are dimmed in the mode (opacity 0.45, the dragged one 0.15): the accent pill reads over them.
  - Label size (`.le-chip`, measured once per mode by `.le-measure`): 12 px bold, 2 / 6 px padding: 18 px high; "Tabs" ≈ 41, "Shelf" ≈ 43, "Templates" ≈ 75 px long. Rotated (7 / 3 px padding): 20 px wide; ≈ 42.5 / 45.3 / 76.5 px long.
  - Side bars: all of a bar's labels rotated (`.rotated`, `writing-mode: vertical-rl`, read top to bottom) when the longest ("Templates") doesn't fit across (with `INSET` each side, in the bar less its `--pad`): rotated at 40 and 60, across at 99 (narrow) and in the list form. One look per bar, whatever it holds (a drop turns no other label).
- Room for the labels (feel round 8, `grow`): in the mode a component is at least its label plus 6 px each side (`LABEL_PAD`) along its bar: `--le-min` on the component's element (`#tabs`, `#shelf`, `#templates`; the templates' divider added, 7 px), a min size under `:root.layout-editing` (style.css). Never across: bars keep their size. Minimums (label + 12): horizontal Tabs 52.5, Shelf 55.3, Templates 86.5 (93.5 with the divider); rotated (side bars ≤ 60) 54.5 / 57.3 / 88.5 (95.5); across in a side bar 30 for each.
  - Neighbours make room as in normal use (the tab list shrinks first); outlines, labels, the drag preview and the drop result all read the grown boxes. Content centred in the room (`safe center`); the empty shelf's "+" keeps its one slot (centred under the label).
  - A bar too full for that (its components past its end with the minimums): no minimum in that bar; its labels shrink (`--ls`: font, padding, radius; down to 0.65), then truncate (ellipsis), still inside the component and the bar.
  - Leaving the mode (Done, Cancel, Escape, abort): `--le-min` removed, the class gone: natural sizes, nothing left over.
- `.le-box`: centred on the board. One line ("Drag Tabs, Shelf and Templates to any edge"), `Cancel`, `Done`. A pill, no title: not a dialog.
- Re-placed on window resize, any bar or component size change (`ResizeObserver`), each drop.
- Bar resize: the bars' edges work in the mode ("Bar sizes"), above its root; overlays follow at each move. Applied at the release; written when the mode ends (S46, `holdSizes` / `releaseSizes`, `barsize.ts`): Done writes the sizes as they are; Cancel, Escape (also mid-resize: the edge drag ends there) and `abortLayoutEdit` restore the sizes as the mode opened (nothing to write: the file still holds them). A crash or quit in the mode: the file holds the sizes from before it. Sizes stay out of the panel's changeset: after Done, the panel's Cancel keeps them. The top / bottom edge overlaps the tabs' box by 4 px: there it resizes. During a component drag the edges take no pointer (root `layout-dragging`).
- Keys (window, capture): Escape cancels a drag, else the mode. Tab moves between the box's buttons. Every other key is blocked (a tile focused meanwhile gets nothing). Shortcuts stay suspended (main: `fields`, as with the panel open). A dialog over the mode (Quit) keeps its keys.
- Done: `done(layout)`; Cancel / Escape: `done(null)`. `abortLayoutEdit()`: ends it as Cancel, no callback (panel closing or rebuilding).
- Component drag: `INPUT.md` "Edit layout drag". Each drop is applied live (`applyAppearance` with the new `bars`): later drags start from it.
- Tabs dropped on a side bar keep its size (40 included, S54): no bar grows for them.

## Geometry

CSS vars in `style.css` `:root`, read by `readGeometry()` each render:

- Insets: `TOP` = `--strip-h` + `--bar-top`; `BOTTOM` = `--bar-bottom`; `LEFT` = `--bar-left`; `RIGHT` = `--bar-right`. A bar var is 0 when the bar is empty, else its shown size `--size-<bar>` (`:root.has-<bar>`; set by `barsize.ts` `applySizes`, "Bar sizes").
- `--top-h`, `--bottom-h`, `--left-w`, `--right-w`: the same insets for CSS (`calc`, so layout code adds the parts itself).
- `--pad` (window edge, 6; `--board-pad`: the same, resolved at the root, for side bar ends), `--gap` (between tiles, 6), `--title-h` (title bar, collapsed thickness, 30), `--peak` (reveal arrow, 8), `--slot-gap` (between shelf slots, 2).
- CSS only: `--size-<bar>` (set by JS), `--tabs-min` (tab list floor's minimum, 140; × `--k`; the floor is 25% of the bar above it), `--slot-base` (28) and `--slot` (shelf item / template square: `--slot-base` × `--k` in a bar; drop slots are measured from the items), `--k` (per bar: content scale, text included), `--kn` (a side bar's narrow scale: the shelf's and templates' `--k` there), `--item` (an item's size along the strip: `--slot`, scaled by `--kn` in a narrow vertical bar), `--nav-h`, `--tile-pad`. Constants in `state.ts`: `MIN` (80), `REVEAL` (0.3 × 0.5).

```
top  = max(TOP, pad);   bottom = max(BOTTOM, pad)
left = max(LEFT, pad);  right  = max(RIGHT, pad)
board = { x: left, y: top, w: W - left - right, h: H - top - bottom }
```

- `shelfRect()`: the shelf strip's DOM box in its bar (slot math; `SHELF.md`).
- Traffic lights: `trafficLightPosition {x: 12, y: 7}` (`main/index.ts`): centred in the 28 px strip.

## Rendering

- `S.rects`: last rendered rects of the visible space (used by keys, driver, drag). Other spaces' tiles: `display: none`.
- z-index: board edge auto (under `#tiles`), slotted 1, borders 5, expanded 8, floating 10+i, bar edges 1500 (top / bottom 1501), reveal 2000 (hovered +1, peak +2), preview 5000, ghost 5001, menu 6000, layout edit 6500 (bar edges 6600 / 6601 in it), settings 7000, dialog 7500.
- Layout is not persisted across restarts.

## Scenarios

`layout-borders`, `layout-collapse`, `layout-expand`, `layout-displace`, `layout-drop`, `layout-float`, `layout-geometry`, `keys-swap`, `ping`. Edit mode: `settings-layout`, `settings-layout-drag`, `settings-layout-preview` (the others make room for the box; the result matches it; the free box follows the pointer, returns after a drop outside every bar). Edit mode labels: `settings-layout-labels`. Resize in the edit mode: `settings-layout-resize`. Bar sizes: `layout-bars-size` (edges, clamps, reset, restart), `layout-bars-scale` (scaling, forms, same icon at the same size in both orientations), `layout-bars-dividers` (junctions), `layout-bars-board-edge` (bare board), `layout-bars-ends` (side bar ends level with the board), `layout-bars-state` (bad files), `sec-state` (file mode, IPC payload).
