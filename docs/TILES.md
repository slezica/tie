# Tiles

Every tile kind plugs into one host. The host owns the element, title bar, nav bar, error state and the security baseline; a kind supplies a `Surface` for the body.

A new content kind needs: a policy row (`core/policy.ts`), a `KindSpec` (`kinds/index.ts`), and (Tie viewers) a viewer pipeline (`src/viewers/<kind>.html|ts`). File kinds also map extensions (`core/kinds.ts`) and build on the file view.

## Host (`renderer/tile.ts`)

- `createTile(kind, opts)`: element (title bar: icon, title, exit status, kind pills (left or right of the spacer), square 22 px `.btn`s pin / collapse / expand / close (`ICON` in `icons.ts`; pin only on a shown shelved tile: Pin on a hover reveal, Unpin (crossed pin) when pinned, `SHELF.md`; collapse = arrows joining, uncollapse = arrows parting, along the axis the tile shrinks on: horizontal in a row split, vertical (`collapseV` / `uncollapseV`) in a col split or floating; never rotated, kind icon upright on a vertical strip too; expand = diagonal arrows out, unexpand = in, accented on the expanded tile (`LAYOUT.md` "Expand"); tooltips name the click's action). Active / pinged: the icon glows accent / yellow (no extra element: title text never moves); `.body`, `.link-strip`, `.rz` handles), `Host`, kind's `Surface` from the registry (`kinds/index.ts`), nav bar if the surface has `nav`.
- `Host.hint(text | null)`: the link strip at the tile's bottom-left (hovered link's real target; UI realm, text only, content can't draw it). `Surface.pills?: Pill[]`, `Pill {label(), title(), on(), toggle?(), color?, gravity?}`: labelled states in the title bar (html: a red "Scripts blocked" tag; file kinds: a red "Missing" tag while the file is gone, last render shown; kinds with `zoom`: `N%` when not 100%, click resets; a toggle only if `toggle` exists; empty label = hidden). `color`: `muted` (default), `accent`, `red`, `green`, `yellow` (theme tokens, `data-color`). `gravity`: `right` (default: after the spacer, before the buttons) or `left` (after the title). List fixed per surface; elements keyed by index (`data-pill`), kept across refreshes; refreshed by `changed()`.
- `mountTile()` → `Surface.mount()`; then `ResizeObserver` on `.body` → `Surface.resize()` (not after a failed mount).
- `disposeTile()` → `Surface.dispose()`, element removed, `S.tiles` entry dropped.
- `displayTitle` / `displayIcon`: custom first, else `Surface.title()` / `icon()`. `displayShortTitle`: custom, else `Surface.shortTitle?()`, else `title()` (the shelf's text, `DIRECTORIES.md` "Titles"). `displayIcon` → `Icon` (`icons.ts`): `{glyph}` (built-in SVG, `GLYPH` key: what `Surface.icon()` returns) or `{text}` (custom icon, user text, escaped); `iconHtml(icon)` renders either (title bar, shelf, tabs, drag ghost).

| `Host` (to the kind) | Does |
|---|---|
| `id`, `body` | tile id; the kind's area |
| `alive()` | tile still open (async work re-checks) |
| `changed()` | automatic title/icon/navigation changed → `refreshTitle` (+ nav bar) → `tile-meta` |
| `cwd()`, `setCwd(dir)` | the tile's cwd (`DIRECTORIES.md`); a change (terminal poll) → ops `setCwd` → `tile-meta` |
| `activity()` | output while shelved (shelf mark) |
| `exit(code)` | content ended: `✓` / `✗ N` |
| `error(msg)` | `showError`: message replaces the content |
| `close()` | close the tile |
| `found({current, total, limit?})` | results of the kind's search (`Surface.find`) → the search box's counter ("Find") |

| `Surface` (from the kind) | Used by |
|---|---|
| `mount`, `resize`, `dispose` | host lifecycle |
| `focus()` → bool | `refocus()`, `openTile` |
| `title()`, `icon()` | title bar, shelf, tabs, `tie list` |
| `tip?()` | title bar tooltip (terminal, directory mode: its cwd, full path) |
| `cwdNow?()` | fresh cwd for tiles opened from it (`cwdOf`; terminal: `lsof`); else `Tile.cwd` |
| `paste?(text)`, `drop?(dataTransfer)` | `paste.ts` routing |
| `appearance?()` | settings changes (`appearance.ts`) |
| `info?()` | extra `tie list --json` fields (terminal: `term`; file views: `doc`; html: `page`; browser: `web`) |
| `busy?()`, `unload?()` | `close.ts`: busy terminals ask (`TERMINALS.md` "Busy"); browser beforeunload (`BROWSER.md`) |
| `nav?` | navigation (`Nav`, below): nav bar, `cmd+[` / `cmd+]` / `cmd+R` / `cmd+L` |
| `zoom?(dir)` | page zoom (html, browser; file kinds with `zoom` in their `FileKindSpec`: markdown, text): `cmd+=` / `cmd+-` / `cmd+0` → `1` / `-1` / `0`; steps `@core/zoom`; shown as a pill |
| `find?` | search (`Find`: `search(query, dir)`, `clear()`, `state?()`): the tile's search box, `cmd+F` ("Find") |

## Find (`renderer/find.ts`, `@core/find`)

Search in a tile: `cmd+F` (action `find`, rebindable) opens a box on the active tile; matches highlighted where the kind allows; Enter cycles. Record: `journal/2026-12-01-tile-search.md` (codes U*, D1*, K*, A*).

- Box (UI realm, owned by the host, one per tile, created on first use): `.find` over the body's top-right (input, counter `3/17`, previous / next / close buttons; buttons never take focus). Hidden while collapsed; closed when the tile fails (`showError`).
- Keys in the box: Enter = next, Shift+Enter = previous (both wrap around; no `cmd+G`); Esc dismisses (only while the box has focus: Esc in the content stays the content's, terminal programs keep it); `cmd+F` selects the query (main passes it: a text field holds the keys, `INPUT.md`). Typing searches as you type.
- `cmd+F`: closed → opens with the last query of that tile, fully selected (typing replaces, Enter repeats), searched again; open with the focus in the content → the box again, query selected. Kinds without `find` (image, hex, probe), failed or collapsed tiles: nothing. A selection in the tile is ignored (not the query; `PENDING.md` T50).
- Dismiss (Esc, ×): `Surface.find.clear()` (highlights gone), the query kept for the next open, keys back to the tile (`refocus()`).
- Counter: `current/total` from `Host.found`; `0/N` without a current match; `0/0` (red) for none; a capped count reads `N+` (`FIND_LIMIT` 10 000; terminal 1000). Results arriving after a dismiss are ignored.
- Rules (`@core/find`, unit-tested): smart case (an upper-case letter = case-sensitive, as the picker: `caseSensitive`), one-line query capped at 1000 chars (`cleanQuery`), `findAll`, the current match (`pickMatch`), the scroll rule (`findScroll`), `findCounter`. Directions (`FindDir`): `first` (typing, reopening: the first match at or after the anchor, the current match or else the view's top; none after it: the closest before), `next` / `prev` (wrap), `refresh` (the content changed: recount, keep the current match, never scroll).
- Scroll (D1): a match already fully visible: the view stays; else its top goes to 1/3 of the view going forward (context before it), 2/3 going back, clamped to the scroll range. Text viewer: sideways too when the match is past an edge (clear of the gutter). Browser: Chromium decides (D1c).
- Content changes while open (U5): searched again (`refresh`), counter updated, no scroll: terminal output (the addon, 200 ms after output), viewer live updates (`live.ts` → `runtime.ts` `contentChanged`), a new document in a frame (its `ready`), a browser page loaded (`did-finish-load`).

| Kind | Searches | Highlights |
|---|---|---|
| terminal | `@xterm/addon-search` 0.16.0 (scrollback, wrapped lines, wide chars; `TERMINALS.md` "Search") | decorations (theme yellow mixes) |
| markdown, text | the viewer (`viewers/find.ts` on `runtime.ts`): rendered text, visible elements, blocks never joined | CSS Custom Highlight API, theme yellow (`--a3`) |
| html | the bootstrap (same module; works with "Scripts blocked": `VIEWERS.md` "Html") | same API, Chromium's find colors (constructed sheet, no DOM change) |
| browser | Chromium's find in page (`findInPage`, `found-in-page`; `BROWSER.md` "Find") | Chromium's |
| image, hex, probe | — (hex: `PENDING.md` T49) | |

- Frames: `FrameSpec.find`; the host posts `{type: 'tie:find', id, query, dir}` / `{type: 'tie:find-clear'}` over the tile's port (the query reaches that frame only); the frame answers `found {id, current, total}` (numbers only; the latest `id` only, else ignored). A new document gets the query again on `ready` (`refresh`).
- Harness: `tie state` `find` (dev builds; holds the queries): per tile `{open, query, focused, counter, result, kind}` (`kind`: terminal viewport / match / highlight count; frames and guests their request id); viewers `window.viewer.find` (`query`, `current`, `total`, `scrolls`); `CSS.highlights` in a frame (`h.findView`).

## Navigation (`renderer/nav.ts`)

`Surface.nav?: Nav` = `{state(), back(), forward(), reload(), go?(input)}`; `state()` → `{location, back, forward, editable}`.

- Nav bar: compact row (`--nav-h`) under the title bar: back / forward / reload buttons (square 18 px) + location field. Only for surfaces with `nav` (terminals: none). Hidden when collapsed. Refreshed on `host.changed()`.
- Buttons never take focus (keys stay with the content). Disabled at the ends.
- Location: read-only unless `editable` (then Enter → `go(input)`, Escape restores). A click into the unfocused field selects all (drag: its range); the tile activates with `focus: false` (`activate`), so the field keeps the focus. Read-only paths scroll to their end (file name).
- Keys (`INPUT.md`): `nav-back` / `nav-forward` / `nav-reload` / `nav-location` act on the active tile; no-op without `nav`; `cmd+L` no-op unless editable.

## Kind registry (`renderer/kinds/index.ts`)

`KindSpec {kind, factory, opens: 'bare' | 'file' | 'url'}`. `registerKind(spec)`; `kindSpec(kind)`, `needsFile(kind)`. Templates (template list): `TEMPLATES` (`terminal`, `file`, `browser`; decision 2026-10-17: not one per kind).

| Reader | Uses |
|---|---|
| `tile.ts` | `factory` |
| `shelf.ts` | `TEMPLATES` |
| `driver.ts` `resolveOpen` | known kind; `opens: 'file'` → "shows a file: tie add <path>"; `url` param → an `opens: 'url'` kind (`locationUrl`) |
| `drag.ts` | template drop: `file` → Tie's file picker (`picker.ts` `pickPath`, any file; `INPUT.md` "File picker") → kind as `tie add` (`doc.viewer`); else the template's kind |
| `keys.ts` | `cmd+D` on a kind that isn't `'bare'` splits a terminal |

## Kinds (`renderer/kinds/`)

| Kind | Realm | Notes |
|---|---|---|
| `terminal` | UI (trusted) | xterm + pty; the one exception to "content never in the UI realm" (`TERMINALS.md`) |
| `markdown` | content frame | file view + markdown viewer (`MARKDOWN.md`) |
| `text`, `image`, `hex` | content frame | file view + viewer (`VIEWERS.md`) |
| `html` | content frame, own origin | the file is the page (`kinds/html.ts` on the frame host; `VIEWERS.md` "Html") |
| `browser` | `<webview>` guest, browser partition | remote web (`guest.ts`; `BROWSER.md`): no frame host, no requests, no channel to the UI |
| `probe` | content frame | dev builds only (registered at boot if `info.dev`); harness kind for escape tests |

- File kinds register in one line each (`fileKind(kind, glyph, {zoom?, find?})` in `kinds/index.ts`: file view).
- `tie add <kind>` accepts registered kinds; `'file'` kinds only with a path (`tie add <path>`, drops, file template + picker).
- Files → kinds: `VIEWERS.md` "Which kind shows a file" (`core/kinds.ts`: extension, else content; `canOpenAs`).

## Policy table (`core/policy.ts`)

The one reviewable security table for content kinds. Every frame-hosted kind has a row; nothing else decides these.

| Field | markdown | text | image | hex | html | probe (dev) | Read by |
|---|---|---|---|---|---|---|---|
| `page` | `viewer` | `viewer` | `viewer` | `viewer` | `document` (the file) | `viewer` | `viewerFile`, `contentCsp`, `content.ts`, build (`viewerKinds`) |
| `sandbox` | `allow-scripts` | `allow-scripts` | `allow-scripts` | `allow-scripts` | `allow-scripts allow-same-origin` | `allow-scripts` | `frame.ts` |
| `styles` (CSP `style-src`) | `inline` | `nonce` | `nonce` | `nonce` | `inline` (unused: `documentCsp`) | `nonce` | `contentCsp` |
| `nav` (nav lock) | `viewer-exact` | `viewer-exact` | `viewer-exact` | `viewer-exact` | `within-root` | `viewer-exact` | `navAllowed` (`core/content.ts`), `frame.ts` |
| `assets` (`/_tie/`) | `markdown-mermaid.js` | — | — | — | — | — | `viewerFile` |
| `payload` | `text` | `text` | `none` (`<img>` from its token) | `bytes` | `none` (served by the protocol) | `none` | `main/docs.ts`, `fileview.ts` |
| `maxBytes` | 8 MB | 10 MB | 50 MB | 16 MB | 10 MB (the page) | 0 | `main/docs.ts`, `watch.ts` |
| `bootstrap` | no | no | no | no | yes | no | `content.ts` (injected into html documents) |
| `dev` | no | no | no | no | no | yes | `viewerKinds` (main serves dev rows in dev builds only) |

- `contentCsp(policy, nonce, token)`: viewers: `default-src 'none'`; scripts by nonce; styles by nonce or `'unsafe-inline'` (no nonce beside it); `img-src` own token; no frames, objects, `<base>`, forms. Documents: `documentCsp(nonce)` (`VIEWERS.md` "Html": scripts by nonce only (the bootstrap); styles, images, fonts, media `'self'` + `data:`/`blob:`; `connect-src 'self'`; nothing remote).
- Unit tests pin every row and each CSP string exactly (`policy.test.ts`).
- Browser tiles are not frames: no row. Their rules: `core/guest.ts` (`BROWSER.md`).

## Containers

| | Content frame (`frame.ts`) | Guest (`guest.ts`) |
|---|---|---|
| Kinds | markdown, text, image, hex, html, probe | browser |
| Element | `<iframe sandbox>` on `tie-content://<token>/` | `<webview>` (own webContents) |
| Session | the UI's (in memory, no network) | `persist:browser` (network) |
| Rules | policy table | `core/guest.ts`, `main/guest.ts` |
| Channel to the UI | one port, typed requests | none |
| Keys | main, window's `before-input-event` | main, the guest's own `before-input-event` |
| Focus → activate | `initFrames` (blur, `activeElement` iframe) | same (`WEBVIEW`) |
| Failure | watchdog (hung, crashed, no handshake) | `render-process-gone`, `unresponsive` |

## File view (`renderer/fileview.ts`)

`fileView(host, opts, {kind, icon, zoom?, find?})` → `Surface` (`zoom`: the page zoom keys; `find`: the search box; markdown and text, not fitted / virtualized viewers). A file kind is this plus its viewer (one line in `kinds/index.ts`).

- Doc: `tie.doc.open(path, kind)` (main checks the file may be shown as the tile's kind, reads, watches; payload + cap from the policy row) → `{id, kind, rev, text?, bytes?}`; changes pushed (`doc:changed`) → viewer `{type: 'doc', key, rev, src, scroll, hash, y?, text | bytes}` + shelf activity; missing → last render frozen + "Missing" pill (until the file comes back); close on dispose.
- Payload (policy): `text` → `text`; `bytes` → a copy of the bytes, its buffer transferred over the port (`post(msg, transfer)`); `none` → nothing: the viewer loads `src` (the file's URL path on the frame's token: its path within the root, `withinRoot`) itself (image).
- Root: `DIRECTORIES.md` 5–7: `resolveRoot` at mount (before the frame mounts) and on each `go` (the current root kept while it holds the target). Another root → `setRoot` (new token).
- Each handshake: theme in `tie:init`, then on `ready` the zoom (if not 100%) and the doc.
- History: list + index; push drops forward entries. `nav`: location = path (not editable), back / forward, reload (re-read the file, render as a page, scroll kept; no history entry).
- Links (`core/links.ts` `classifyLink`): anchor → viewer scrolls; web (http(s)) → `openExternal`; a file outside the root → `confirmFile` first ("Links out"); file of this kind (by extension) → this tile (cmd: new tile beside); file of another kind, or decided by content → new tile beside in its kind (`doc.viewer`: main decides; error → dialog); refused → `debug security`. Only viewers with `links` (markdown) send them.
- Title = the file's path, `~` for home (`DIRECTORIES.md` "Titles"); tiles opened beside get this tile's cwd; `info` → `doc {path, root, rev, zoom, missing, history}`.
- Theme message (`themeMessage`): `--bg`, `--fg` / `--accent` (the UI's: `uiColors`, light themes floored, `SETTINGS.md` "Color tokens"), light themes' `--muted-mix` / `--subtle-mix` / `--faint-mix`, `--a0..15`, `--font`, `--mono`, `--size`, `--code-<token>` (+ `-style`, `-weight`; themes with `code`), `dark`.

## Content kinds: frame host (`renderer/frame.ts`)

`frameSurface(host, {viewer, root, title, icon, handlers, onReady?, page?, onNavigate?, onChanged?})` → `FrameSurface` (= `Surface` + `post(msg, transfer?)`, `setRoot(root, page?)`, `load(page)`, `origin()`). A content kind gives only these.

1. `mount`: `tie.content.open(root, viewer, page?)` → main registers `root` under a fresh token → `{token, url}` (viewers: the viewer page; documents: `page` in the root) (or `{error}` → `host.error`).
2. `<iframe class="content" sandbox=<policy> allow="focus-without-user-activation 'none'" referrerpolicy="no-referrer" src=url>` in the body (fills it).
3. On each `load`: new `MessageChannel`; `tie:init` (+ the kind's `init()` fields: file kinds send `theme`, the theme message) + one port posted to that iframe's `contentWindow` (`'*'`: opaque origin). Old port closed.
4. Viewer answers `{verb: 'ready'}` within 5 s, else "Content did not load" (`runtime.ts` and the html bootstrap: the init theme applied, then after the first paint, two rAFs: an out-of-process frame shows as a white placeholder until it has submitted a frame). A frame that isn't painting (tile hidden mid-handshake, hidden window) gets no rAF: a 250 ms timer sends `ready` instead (`content-hidden`, `content-hidden-window`). Each `ready` → `onReady()` (kind sends content), and the iframe shows: it is `.loading` (`opacity: 0`, still focusable) from mount / `setRoot` until then, so a new document's white first paint never shows (the body's tile background does). Checked by `content-paint`.
5. Requests: port → `parseRequest` (`core/requests.ts`) → gesture rule → `handlers[verb]` → IPC → main (re-validates). Invalid, unhandled or refused: dropped, `debug('security', ...)`.
6. `post(msg)`: host → viewer over the port (dropped before the handshake).
7. `setRoot(root)`: new token for another directory, same iframe (`src` changes; nav lock binds the new token to it), old token closed. Handshake again.
8. `dispose`: port closed, iframe removed, `tie.content.close(token)`.
9. Documents (`nav: 'within-root'`): `load(page)` navigates the frame within the root (port closed first; same page + `#hash`: in-page, port kept); main reports the frame's own navigations (`content:navigated` → `onNavigate`), failed ones (`content:navfailed` with the URL → error "Page navigated away: <url>", no reload), folder changes (`content:changed` → `onChanged`). Routed by token (`initFrames`).

### Watchdog (`frame.ts`, timing in `core/watchdog.ts`)

| Failure | Detected by | Tile shows |
|---|---|---|
| Hung (busy loop, runaway layout, OOM) | `{type: 'tie:ping', n}` every 1 s (one outstanding); no `pong {n}` within 5 s, and 10 s since the last `post` (render grace) | "Viewer stopped responding" |
| Crashed (renderer process died) | port `close` event (the viewer's end went away; enabled by Electron, `ENGINE.md`); documents: and no frame `load` within 5 s (else it was a navigation: handshake again) | "Viewer crashed" / "Page crashed" |
| No handshake | no `ready` within 5 s | "Content did not load" |

- Every viewer answers `tie:ping` with `pong` (same `n`) from its message handler.
- On failure: watchdog stopped, port closed, iframe removed, error shown. Hung: `tie.content.kill(token)` first: main SIGKILLs the frame's process if it holds nothing else (not the UI's, not shared with another frame), then forgets the token. A stuck thread never handles the shutdown a removed frame would get: it would burn a core forever.
- No automatic reload: a document that hung or crashed the viewer would do it again. The user reopens the tile.
- Sleep / throttling: a tick > 3 s late (machine slept, hidden window throttled) restarts the ping, no verdict.
- Own process per frame (`sec-content-escape`): the UI and other tiles keep running while one spins (`content-watchdog`).
- A viewer paused in DevTools (breakpoint) for > 5 s counts as hung (no `pong` while paused; unverified: `ENGINE.md`).

- No window `message` listener in the UI: requests arrive over the port only.
- Gesture rule: verbs acting for the user (`gesture` in `VERBS`: `openLink`, `followLink`) only while the tile's iframe is `document.activeElement` (the user clicked or typed in it; VS Code's rule). Viewers post them from click handlers only. Unfocused: the request waits 150 ms for the focus (a click into an unfocused frame: its request can beat the UI's focus update), then is refused.
- Focus can't be taken by script: a cross-origin iframe may call `window.focus()` / `el.focus()` at any time and would become `document.activeElement` (passing the gesture rule, taking the keyboard from a terminal). Content iframes carry `allow="focus-without-user-activation 'none'"` and main enables Blink's `BlockingFocusWithoutUserActivation` (`app.commandLine`, `index.ts`): such calls are refused ("Blocked focus call…" in the frame's console) unless the frame has transient user activation, i.e. within a few seconds of the user's last click or key in it. Autofocus is already blocked in cross-origin frames (Blink, `ENGINE.md`). Guests (`<webview>`): a guest page's `window.focus()` never moves the UI's `activeElement` (`sec-focus`).
- Focus: a click in a frame gives the UI no `pointerdown`; `initFrames()` activates the tile on window `blur` when `document.activeElement` is its iframe (same shelf rule as pointerdown).
- Message flood: a frame posting more than 1000 messages a second has the rest dropped unparsed (`FLOOD_MAX`).
- Keys: shortcuts are matched in main (`INPUT.md`), so they work while a frame has focus; frames never see them.
- Pointer shield (frames would swallow moves and the release; pointer capture does not hold over out-of-process frames): `track()` sets `body.tracking` from pointerdown → iframes and webviews ignore the pointer; `body.dragging` → every `.body`; OS drags (`body.os-drag`) → iframes and webviews, the drop lands in the UI (`content-input`).

## Requests (`core/requests.ts`)

| Verb | Args | Handled by |
|---|---|---|
| `ready` | — | host (clears the load timer, starts the watchdog, shows the frame) → `onReady` |
| `pong` | `n` (int ≥ 0) | host (watchdog) |
| `openLink` | `url` (string, ≤ 4096); gesture | kind; probe → `tie.openExternal` (main: http(s) only) |
| `hover` | `href` (string, ≤ 4096; `''` = left) | file views, html: `Host.hint` with where the link leads (URL, path, anchor, or "Blocked link") |
| `scrolled` | `y` (int ≥ 0; throttled 200 ms, `runtime.ts`) | file views: remembered (`lastY`), sent back in the doc message (`y`) after a viewer reload (dev hot reload, `HARNESS.md` "Hot") |
| `blocked` | `n` (int ≥ 0, ≤ 1e6) | html: scripts the document CSP refused (title-bar tag) |
| `followLink` | `href` (string, ≤ 4096), `newTile` (bool); gesture | file views: `classifyLink` → browser (confirm) / this tile / new tile ("File view"); html: same, other kinds beside (`VIEWERS.md`) |
| `found` | `id` (int ≥ 0), `current`, `total` (ints ≤ `FIND_LIMIT`, `current ≤ total`) | frames with `find` (markdown, text, html): the search box's counter, latest search only ("Find"); others: unhandled |

- `parseRequest`: plain objects only (prototype `Object.prototype`), own keys, exact key set per verb. Returns a fresh object.
- New verb: type + validator in `VERBS`, unit test, kind handler, main re-validation if it reaches main.

## Links out (`renderer/external.ts`)

- The one path from any tile to the system browser: `openExternal(url, from, note?)` → confirm dialog (setting `confirmExternal`, default on) → `tie.openExternal` (main: http(s) only). Callers: file views (markdown links), html pages (links, `window.open`, `target=_blank`), terminals (cmd-click on OSC 8), browser popups (`BROWSER.md`). The probe kind (dev) calls main directly.
- Dialog `.dialog.external-open`: "`<from>` wants to open:", the full URL with the site address in bold (`.url .host`); origin and tail from the parsed URL main opens, never sliced from the string (`externalParts`, `core/links.ts`). `.warn` lines: text before an `@` in the address (`user@`: the site is the bold part); > 200 characters after the origin (+ the caller's `note`, if any). Cancel focused (Enter cancels), Open disabled 600 ms (`confirmDialog` `arm`: no click-through). One dialog app-wide; requests while it is open are dropped (`debug security`). Setting off: opened directly, `debug external`.
- `confirmFile(path, from)`: a document's link to a file outside its root (markdown, html) asks first: `.dialog.open-file` with the full path, Cancel focused, Open armed 600 ms; under the root: no dialog. Same one-at-a-time rule.

## Content protocol (`main/content.ts`, `core/content.ts`)

`tie-content://<token>/`: `standard`, `secure`, `supportFetchAPI`; no `corsEnabled`, `bypassCSP`. Opaque viewer frames still can't fetch (no CORS; and their CSP has no `connect-src`).

| Path | Serves |
|---|---|
| `/_tie/<kind>.html` | viewer page; `%NONCE%` replaced per response; CSP `contentCsp` (policy row) |
| `/_tie/<kind>.js` | viewer script (IIFE bundle) |
| `/_tie/<asset>` | the kind's listed assets only (policy `assets`: markdown → `markdown-mermaid.js`) |
| other | file inside the root (`contentFile`, then real path inside real root), streamed. Document tokens (html): `.html`/`.htm` read whole (≤ the kind's `maxBytes`) with the bootstrap injected; every file with `documentCsp`, type from `DOC_TYPES` (else `application/octet-stream`) |

- Token: 128-bit random hex, minted so the URL keeps it (all-digit hosts become IPv4). Registry: token → `{root (real path), kind, frame}`.
- Refused (404 + `[security] refused content <why>`): unknown token, non-GET, root itself, `/_tie/` names other than the kind's (page, script, listed assets), traversal/encodings, symlinks out (`outside root`), paths that don't resolve (`not found`: missing, dangling symlink; `unresolved`: permissions, loops), non-files (`not a file`), html documents over the cap (`document too large`).
- Headers: `nosniff`, `no-store`; root files of viewer tokens `CSP: default-src 'none'; sandbox`.
- Viewer CSP: from the policy row (above). Markdown: `style-src 'unsafe-inline'` instead of the style nonce (Mermaid's SVG; `MARKDOWN.md` "Diagrams").
- Frame nav lock (`contentFrameAllowed`, from `will-frame-navigate`): the kind's nav rule (`navAllowed`; `viewer-exact`: exact viewer URL; `within-root`: `.html`/`.htm` of the token's root, not `/_tie/`) of a registered token, direct child of the UI, first frame binds the token.
- Documents: main watches the root (non-recursive) and the bound frame's navigations (`initContent`: `did-frame-navigate`, `did-fail-provisional-load` except aborts) and pushes them to the UI. Storage per token origin, in memory (the UI's session: `SECURITY.md`).
- Served viewer kinds: `viewerKinds(dev)` (dev-only rows in dev builds only).
- Closed tile / UI reload: token forgotten.

## Viewers (`src/viewers/`)

- `<kind>.html` (script tag with `nonce="%NONCE%"`) + `<kind>.ts` → `out/viewers/` (vite plugin in `electron.vite.config.ts`, built with main; kinds = the policy table's viewer rows).
- Classic IIFE: opaque-origin frames can't load module scripts or `fetch` from `tie-content:` (no CORS). Content text goes over the port.
- Shared modules (a viewer = its pipeline on top):

| Module | Does |
|---|---|
| `runtime.ts` | `startViewer(spec, extra)`: handshake (`tie:init` from `parent`, one port), `pong`, theme vars (CSSOM) → `onTheme`, `scroll` → anchor, `tie:zoom` → CSS `zoom` on the root, `tie:find` / `tie:find-clear` → `find.ts` (spec `find`: root, left inset), other messages → `onMessage`; `scrolled` reports (throttled 200 ms); link clicks: always `preventDefault`, with `links` → anchors scroll, rest `followLink` (click handler only), pointer over a link → `hover`; `Shift+↑/↓` third-page scroll; plain `keys`; auxclick / drop guards; `style(css)` (nonce'd `<style>`); base CSS (colors, selection, focus). Harness: `window.viewer` = `window[name]` |
| `live.ts` | `createLive(root, {blockHash, volatile})`: `key(next)` (data-k = hash + occurrence), `place(next, page\|live\|quiet)` (morphdom keyed diff, manual anchoring, marks), `renders`, `next` (`n`), `hash` |
| `marks.ts` | change marks, edge markers, `n` walk (own CSS) |
| `highlight.ts` | highlight.js core + common languages; `highlight(code, lang)`; token colors (own CSS) |
| `find.ts` | `createFind({root, report, insetLeft?})`: search in the rendered text (Custom Highlight API), D1 scroll, `refresh`; `highlightCss`. Also bundled into the html bootstrap ("Find") |

- `probe`: own minimal handshake (no runtime: the attacker's seat). `window.probe = {port, received, inits}`. Scenarios run code in it (`h.contentFrame`).
- `markdown` (runtime + live + highlight): markdown-it + DOMPurify; Mermaid on demand (`mermaid.ts` + asset `markdown-mermaid.js`, copied from `@mermaid-js/tiny`); `window.markdown` for the harness (`MARKDOWN.md`).
- `text` (runtime + live + highlight), `image` (runtime), `hex` (runtime): `VIEWERS.md`; `window.text|image|hex`.
- Styles: `<style nonce="%NONCE%">` in the page (kind typography) + shared modules' `style()`; values from the host via CSSOM (`nonce` rows: the CSP blocks style attributes).

## Limitations

- OS drags entering straight over a frame go to the frame (a drop there can only try to navigate it: nav lock).
- Gesture rule checks focus, not a fresh click: once the user clicked into a frame, script in it can post gesture verbs until focus leaves (and a script may refocus the frame within Chromium's transient activation window, a few seconds after that click). Html requests come from the page's realm (the bootstrap; page scripts don't run): routed as hostile anyway (confirm for the web, Open disabled for 600 ms, one new tile per second).
