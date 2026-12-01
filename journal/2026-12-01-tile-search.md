# Topic

Search in tiles with text. Cmd+F opens a search box on the active tile; matches highlighted where the kind allows; Enter cycles with wrap-around; Esc dismisses and clears highlights.

# Settled

Product:

- **U1**: Box = input + previous / next / dismiss buttons + match counter ("3/17").
- **U2**: Enter = next, Shift+Enter = previous, both wrap around. No Cmd+G.
- **U3**: Esc dismisses only while the box has focus (terminal apps keep Esc otherwise). Dismiss clears highlights, focus back to the tile (`refocus()`).
- **U4**: Smart case (as the picker: lower-case query = insensitive, any upper-case = sensitive).
- **U5**: Content changes while the box is open (terminal output, live markdown, html reload, browser navigation): search re-runs, counter updates.
- **U6** (Q5a): Reopen after dismiss on the same tile: box shows the last query, fully selected (typing replaces, Enter repeats).
- **U7** (Q5c): Cmd+F while the box is open and focus is in the content: box refocused, text selected.
- **U8** (Q5b): Selection in the tile is ignored when opening. Selection as query: to `PENDING.md`.
- **U9**: Kinds without search (image, hex, probe): Cmd+F does nothing.
- **U10**: Overrides T11's "no search by design" for markdown (outline part of T11 stays pending).

Scroll (D1):

- **D1a**: Jumping to a match scrolls so it sits at 1/3 of the view from the top going forward (context before), 2/3 going backward, clamped to the scroll bounds.
- **D1d**: A match already fully visible: view stays still.
- **D1b**: Terminal: same rule (the addon scrolls by itself; reposition after).
- **D1c**: Browser: Chromium's find chooses the scroll position. Accepted.

Per kind:

- **K1**: Terminal: `@xterm/addon-search` if it works with the pinned xterm 6.0.0 (stable 0.16.0, no declared peer dependency: verify in a real instance first) and is better; else own buffer scan + decorations.
- **K2**: Markdown, text: search inside the viewer frame, CSS Custom Highlight API (no DOM mutation: safe with morphdom live updates).
- **K3**: Browser: guest `findInPage` / `stopFindInPage`. Chromium's own highlight colors accepted (P1).
- **K4**: Html: as K2, in the bootstrap. To verify: works with "Scripts blocked".
- **K5**: Hex: postponed, `PENDING.md`.

Architecture:

- **A1**: Optional `Surface.find` capability (search a query in a direction, clear; reports index + total).
- **A2**: Search box in the UI realm, owned by the tile host, overlay at the tile body's top-right, one per tile.
- **A3**: Action `find` in `ACTIONS`, default `Meta+f`, rebindable.
- **A4**: Frame kinds: host → frame messages (as `tie:zoom`), results back as a request verb (`core/requests.ts`).

# Pending

(none)

# Research

Implementation findings (2026-12-01):

- **K1 verdict: addon.** `@xterm/addon-search` 0.16.0 was released the same day as `@xterm/xterm` 6.0.0 (2025-12-22) and pairs with it; no declared peer dependency. Pinned exact. Verified in a real instance: decorations draw with the DOM renderer, counts via `onDidChangeResults`, search reaches the scrollback, wrapped lines and wide chars handled (its line cache), and it re-searches by itself 200 ms after output or a resize (U5 for free). Better than an own scan (wrapped lines, wide chars, decorations, refresh). Limits: highlights and counts capped at 1000 (`N/1000+`); the current match is the terminal's selection. Tie adds: the D1b reposition (the addon centres off-screen matches; the view is then set by the shared rule from where it was), the `first` anchor (view top, else the current match; none after: `findPrevious` = closest before).
- **K4 verdict: works with "Scripts blocked".** The bootstrap always runs (per-response nonce); only the page's own scripts are refused, and that is what the tag reports. Highlights via the Custom Highlight API with their rules in a constructed sheet (`adoptedStyleSheets`): accepted by the document CSP (`style-src ... 'unsafe-inline'`), nothing added to the page's DOM (`search-html` checks the element count). Colors: Chromium's find colors (the page's own background is unknown).
- Browser: `findInPage` with the same text as the last session continues from its last match even with `findNext: true`; after a navigation `stopFindInPage` first, so the new page starts from its first match.
- Mermaid labels are found and highlighted (SVG text paints `::highlight` backgrounds), but `color` in `::highlight` doesn't reach SVG `fill`: the current label reads poorly on the solid yellow. Left as a known limit (`MARKDOWN.md`).
- Scroll maths hold under page zoom (CSS `zoom` on the root): range rects and `scrollY` agree.

Implementation choices beyond the coded items:

- `first` anchor for every kind: at or after the current match (else the view's top); none after it: the closest before (a terminal at the bottom finds the newest match above, not the oldest in the scrollback).
- Counter: `0/N` when there are matches but no current one, `0/0` in red when none, `N+` when capped (viewers and html 10 000, terminal 1000).
- Queries are one line, capped at 1000 chars. `tie state` (dev only) exposes the boxes and their queries; `tie list` doesn't (the query is the user's text, the socket's other callers needn't see it).

After review (2026-12-01):

- **V2**: Terminal: the current match is the terminal's selection, so opening search replaces a selection. Accepted (the fix is an own scan instead of the addon).
- **M1**: Minimum query stays 1 character, no debounce: every keystroke searches. Left as is, to judge in practice. Options if it bothers: **O1** debounce (~150 ms, Enter immediate), **O2** 1 character only on Enter, **O3** both.
