# Topic

Labels in the shelf: optional title text beside each shelf item's icon in horizontal bars; a short title per tile; tabs keep a share of a bar the shelf fills; overflow review (shelf strip, tab list).

# Settled

- **P1**: Every tile has a title and a short title derived from it. The shelf shows the short one (labels, list form, ghosts). A custom title overrides both.
  - Terminal: same as the title (`terminalTitle` setting).
  - File kinds, html: the filename, no path.
  - Browser: the URL's pathname; nothing or `/` → the host.
- **P2**: The item's tooltip keeps the full title.
- **P3**: Drag ghosts show the same label as the item they become.
- **P4**: Labels scale with the bar (`--k`), as tabs.
- **P5**: Overflow review: run `shelf-overflow` and the tab overflow scenarios, test with labels on (both axes), judge coverage; a new scenario only for a gap worth filling.
- **Q1**: Setting off by default. Amended by R3: three values, default `never`.
- **Q2**: The vertical list form uses the short title too. The setting only changes horizontal bars (narrow vertical bars: icons only, as today).
- **Q3**: Label item max width 140 px (× `--k`), ellipsis.
- **B1**: Tabs floor when the shelf compresses them: 25% of the bar along its axis (was `--tabs-min` 140 px; never under it). No clash (free space between them): both take their content size, nothing pinned.
- **B2**: The setting lives in Appearance > Layout, no Shelf page. Amended by R3: a dropdown, not a checkbox.
- **R3** (user decision, during implementation; amends Q1, B2): `shelfLabels` is a 3-value dropdown in Appearance > Layout: Always / Never / Only if modified (`'always' | 'never' | 'modified'`, default `'never'`, unknown values sanitized to it).
  - always: every item in a horizontal bar labeled.
  - never: icons only (the look before).
  - modified: only items whose tile has a custom title (rename, `tie set --title`, `--title`); one strip mixes icon-only and labeled items. Slots, ghosts (a tile's ghost: the form of the item it becomes; a template: icon-only, the new tile has no custom title) and renames while shelved (`tile-meta`: the item changes form) handle it.
  - Vertical list and narrow forms: unchanged by the setting (the list always shows short titles).
- **O2** (user decision, after review): a shown reveal never jumps when its item moves (a rename, neighbours changing width). It holds its place; only the arrow follows. It moves only when the arrow could no longer point at the item (the item past the reveal's span).

# Pending

(none)

# Implementation notes

- Short title: `Surface.shortTitle?()` (file kinds, html: `nameOf(path)`; browser: `urlShortTitle`, `core/guest.ts`, beside `urlTitle` moved there from the renderer, unit-tested). `displayShortTitle` in `tile.ts`. Browser short title keeps the leading `/` (`/docs/intro`) and isn't decoded (as the title): it tells a path from a host at a glance.
- Per-item form: `.labeled` set by `shelf.ts` (`labeled(custom)` from the mode, `appearance.ts` `shelfLabels()`), not a root class: needed for `modified`. CSS only under `.bar.h #shelf`, so vertical forms ignore it. Label 12 px × `--k`, padding-right 10 px × `--k` to clear the dot.
- Drop slot (`drag.ts` `computeTarget`): from the shown items' boxes. Boundary between slot s and s + 1: `X_s + (G + w_s) / 2 + gap`, G = the first ghost's length (measured at drag start). Equals the old pitch rule for uniform items (groups included: the first ghost, not the block); a pure function of the position, so no flicker over varying widths.
- "+" hint: `--drag-len` (measured length of all the ghosts, `ghostLength`: hidden absolutely-positioned copies in the strip, labeled ones at `max-content` so the strip's room doesn't cap them) replaces `--drag-slots`. Hint and ghosts stay one block of one length: the strip's size holds in every form. Empty shelf: the hint stays one slot (S44 "same box at rest and during a drag" kept); a labeled ghost over it grows the strip when it shows, never at the drop.
- Templates: icons only in every mode (tools, not items). A template's ghost under `always`: labeled with its label ("terminal", "file", "browser"); a new terminal / browser starts with that same title, so no shift at the drop; a file template's tile gets the file name (after the picker: one shift).
- Pointer label (`#ghost`, off the strip) keeps the full title.
- Tabs floor (B1): `max(var(--tabs-min) [× --k], 25%)` inside the existing `calc-size(max-content, min(size, …))`; the percentage resolves against the bar (flex container). Both axes, edit mode rules too.
- Settings panel: the new row pushed Appearance past the panel with the font warning shown; the warning moved onto the Font label's line (`.label-row`) to keep "Appearance fits whole". The row reuses `.layout-row` (description as the select's label, the meaning in its tooltip).
- Fades re-synced on `tile-meta` (a rename changes a label's length, hence the overflow).
- Overflow review (P5): `shelf-overflow`, `tabs-overflow`, `tabs-vertical` pass unchanged. With labels: fades, wheel, auto-scroll + drop at the ends all work. Gap filled: `shelf-overflow` got a third pass (bottom bar, labels `always`, titles of varying length); its "items in view" count is now measured instead of assuming 30 px per item. Vertical bars: labels don't apply, existing passes cover them. No bug found beyond the fades sync.
- Scenario `shelf-labels`: the three values, short titles per kind + tooltips, caps at 40 / 60 px, `modified` + rename flip, panel preview / cancel / save, Appearance fit, template ghost under `modified`, board tile across every slot both ways (ghost under the pointer, strip size held, ghost = item), group ghosts, list / narrow forms, tabs floor at 25% (bottom, left) and content-sized with room.
- Reveal hold (O2): `render.ts` `held` (tile → side, position along the bar), kept while shown, dropped when hidden; reused while the item's centre is within the reveal's span less `PEAK`, else centred again. Applies to every cause of an item moving, not renames only. Scenario `shelf-reveal-hold`.
