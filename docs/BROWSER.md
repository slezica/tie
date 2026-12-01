# Browser

Browser tiles show the remote web: a `<webview>` guest in the tile's body. A regular browser (network, logins), isolated from Tie: no bridge, no Tie protocols, no local files, no other tile.

## Pieces

| Piece | Does |
|---|---|
| `core/guest.ts` | pure rules: `BROWSER_PARTITION`, `guestNavAllowed`, `guestSrc`, `locationUrl`, `popupUrl`, `downloadName`, `uniqueName`, `pageTitle`. Unit: `guest.test.ts` |
| `main/guest.ts` | `attachGuest` (attach guard), `guardGuest` (per guest: navigation, redirects, UI-started loads, popups, keys, crash / hang, held unloads), `unloadGuest`, `leaveGuest` (beforeunload), `initBrowserSession` (downloads, user agent), `noDownloads` (UI session), `noDeviceChoosers` (Bluetooth chooser cancelled), dev socket `guest` |
| `renderer/guest.ts` | `browserKind`: the surface (element, events, title, nav bar, focus, error state, Leave / Stay); `initGuests` (hang reports, popup and download dialogs) |
| `main/security.ts` | `guard()`: webview contents → `guardGuest`; `will-attach-webview` → `attachGuest` (UI page only) |
| `main/keys.ts` | `watchKeys(wc)`: the shortcut matcher on each guest's own `before-input-event` |

## Guest (`main/guest.ts`)

- Attach (`will-attach-webview` on the embedder): only the UI window's page (`isUiContents`: window/offscreen contents showing the UI URL). Electron sets up `<webview>` in main frames only: content frames (sandboxed, preload-less, out of process) can't create one (Electron's layer: Tie's embedder check is never reached, `SECURITY.md`).
- Prefs rebuilt from nothing: `sandbox`, `contextIsolation`, no Node (`nodeIntegration*` off), `webviewTag` off, `webSecurity` on, no insecure content, no experimental features, no navigate-on-drop, safe dialogs, partition `persist:browser`. Every attribute but `src` dropped (`preload`, `nodeintegration`, `webpreferences`, `partition`, `allowpopups`, `disablewebsecurity`, `useragent`, `httpreferrer`, blink features; Electron's internal `instanceId` kept). `src`: http(s) or `about:blank` (`guestSrc`), else refused.
- Navigation (`will-frame-navigate`): main frame http(s) (+ `about:blank`); subframes also `about:`, `data:`, `blob:`. Refused: `file:`, `tie:`, `tie-content:`, `chrome:`, `devtools:`, OS handlers (`mailto:`...). Redirects: same rule (`will-redirect`; Chromium refuses redirects to local schemes first: `file:`, `about:`, `data:`, `blob:` by source, `tie:`, `mailto:`, custom observed; `ENGINE.md`).
- UI-started loads (`src`, `loadURL`, back/forward: no `will-frame-navigate`): `did-start-navigation` → refused URL → `stop()` (deferred: stopping inside the event crashes Electron; skipped when `will-frame-navigate` already refused it).
- Popups (`setWindowOpenHandler`): always denied in Tie. http(s) (`popupUrl`) → `guest:popup` → the UI's link-out confirm (`external.ts`, setting `confirmExternal`) → `openExternal`; else blocked + logged. No timing heuristics (decision 2026-10-21). Electron has no popup blocker, and the rebuilt prefs drop `<webview>`'s `disablePopups` (`ENGINE.md`): a script's gesture-less `window.open` reaches the handler and gets the same dialog (one at a time, Open armed 600 ms).
- Keys: `watchKeys(guest)`: same keymap and blocking as the window (`INPUT.md`). While the UI captures (settings capture field): a guest's keys are never forwarded and run nothing; they stay the guest's.
- Crash (`render-process-gone`): logged; the tile shows "Page crashed" (DOM event). Hang (`unresponsive`; Chromium: only with input unanswered for 15 s, never with a debugger attached, `ENGINE.md`): UI told (`guest:unresponsive`, by guest id) → "Page stopped responding"; renderer killed (`forcefullyCrashRenderer`; same-site guests sharing the process crash too).

## Partition (`persist:browser`)

- One for all browser tiles, per instance (`<userData>/Partitions/browser`): cookies, storage, logins survive restarts. Never the UI's session (in memory, no network).
- Network: direct. The UI session's dead proxy (`noNetwork`) is not applied here (`sec-browser-session`: `resolveProxy` ui `PROXY 127.0.0.1:1`, browser `DIRECT`).
- Protocols: none of Tie's (`tie:`, `tie-content:` have no handler on this session: requests fail).
- Permissions: denied (`harden`, every session, this one included: `sec-browser-session`).
- User agent: `Electron/` and `Tie/` tokens removed (sites refuse or degrade "Electron").
- Hovered links (`update-target-url`): shown in the tile's link strip (`Host.hint`, text only).
- Downloads (`will-download`): every one asks (`guest:download` → UI dialog `.dialog.save-download`: sanitized name, size, site; Save disabled 600 ms; one at a time); Save → `guest:download-ok` → `allowDownload` allows that URL once (60 s) and calls `downloadURL` on the guest; then saved to `~/Downloads` (dev builds: `TIE_DOWNLOADS`; harness instances set it) under a sanitized (`downloadName`: base name; no controls, line separators, bidi controls, leading dots) unique (`uniqueName`: `a (1).txt`) name; no native dialog; never opened. The UI session refuses downloads (`noDownloads`).

## Surface (`renderer/guest.ts`)

- `<webview class="guest">` appended once to the body (never re-parented, like every tile body). Background `--web-canvas` (the web's default white: pages without a background expect it). `setBackgroundColor` on the guest hangs the attach in a real window: not used.
- Title: host + path of the current URL (no scheme, trailing `/` stripped; before any URL, the start URL's), else `browser` (`DIRECTORIES.md` "Titles"); never the page's title (`page-title-updated`, `pageTitle`: controls, line separators, bidi embeddings / overrides / isolates out, 200 chars: `tie list --json` `web.title` only). Tab title: the tile's cwd. Icon: `browser` glyph (globe; no favicon: v1).
- Nav bar: location = committed URL (`did-navigate`, `did-navigate-in-page`), editable. Enter → `locationUrl`: http(s) as typed, bare `host[:port][/path]` → `https://`, `about:blank`; else dialog "Not a web address" (no search). Back / forward / reload: webview API (no-ops before `dom-ready`).
- Focus: `focus()` → the page; an empty tile (`about:blank`) → its location field (templates, `--focus`). A click in the guest activates the tile (`initFrames` blur handler: `activeElement` = `WEBVIEW`). The page can't take the focus by script (`window.focus()`, `el.focus()`, even right after a click): Chromium's rule, no guard of ours (`ENGINE.md`, scenario `engine`).
- Pointer shield: `body.tracking` / `body.os-drag` / `body.dragging` → `webview` ignores the pointer (`style.css`).
- Split (`cmd+D`): a terminal (kinds that aren't `'bare'` split into terminals).
- Hidden tiles: other tabs (`display: none`) and shelved (`visibility: hidden`) keep the page (no reload: `browser` scenario).
- Zoom: `cmd+=` / `cmd+-` / `cmd+0` (from the UI or the guest: main's `watchKeys`) → `setZoomFactor` (`@core/zoom` steps); re-applied on every `did-navigate` (Chromium keeps zoom per host; the tile keeps its own); pill `N%` (click: reset).
- `tie list --json`: `web {url, title, loading, ready, guest (webContents id), zoom, back, forward}`.

## Find

The search box (`TILES.md` "Find", K3): Chromium's find in page on the guest (`<webview>` `findInPage` / `stopFindInPage`; renderer `guest.ts`).

- Typing, reopening: a new session (`findNext: true`); Enter / Shift+Enter: follow-ups (`forward`). Smart case → `matchCase`. Chromium's highlight colors and scroll (D1c).
- Counter: the `found-in-page` result of the latest request (`activeMatchOrdinal`, `matches`: numbers only).
- A new page (`did-finish-load`) while the box is open: `stopFindInPage`, then a new session (U5); with the same text Chromium would otherwise go on from its last match. In-page changes (scripts) aren't followed.
- Dismiss: `stopFindInPage('clearSelection')`: highlights gone, no selection left (the page sees no trace of the query: keys go to the UI's box, never the guest; scenario `search-browser`).

## Leaving a page (beforeunload)

- A page may hold its unload (`beforeunload` handler; Chromium: only after a user activation). Tie asks: `.dialog.leave-page` "Leave page?" "Unsaved changes may be lost.", Leave / Stay (Enter leaves, Esc stays). Only the user's Leave lets the page go.
- Closing the tile (`Surface.unload`, from `close.ts` / `quit.ts`): main `unloadGuest` loads `about:blank` (beforeunload runs; the tile is removed right after): held → `will-prevent-unload` → 'blocked' → ask; Leave → the tile closes (removing the guest asks nothing more). Not `webContents.close({waitForBeforeUnload})`: on a guest it destroys the page even when held (Electron 44). No answer in 3 s: closes. Shift+click on the × (tile, tab): `closeTile` directly, the page isn't asked (`INPUT.md` "Closing").
- UI navigations (reload, back, forward, location; `navigate()` in `renderer/guest.ts`): held → `guest:prevent-unload` → ask; Leave → `leaveGuest` (main lets that guest's next unload through, once, 10 s) → the navigation is redone. Stay → location back to the committed URL.
- The page's own navigation (link, script): same prompt, Leave armed 600 ms (a prompt timed under a keystroke); Leave allows the next try (the page's navigation isn't redone: unknown to Tie; the user repeats it).
- Tab close, quit: after their own question, each browser tile in turn; Stay aborts (tiles whose page already went stay closed).
- One prompt at a time; a page's prompt while any dialog is open: dropped (= Stay).
- Harness: Playwright auto-attaches to guests and would answer their dialogs itself (and crash): `browser-unload` registers a no-op `dialog` listener. In the harness the prompt came without a real click too (Playwright's `evaluate` gives activation; maybe CDP attach): the activation rule isn't covered.

## Opening

- `tie add <http(s) URL>`, `tie add browser [url]` (bare host → `https://`; refused: `Not a web address: <url> (http(s) only)`, exit 1). Driver: `resolveOpen` (`locationUrl`), kind `opens: 'url'`.
- Template `browser` (toolbar): empty tile, location focused.
- Links elsewhere (file views, html pages, terminals): the link-out confirm → system browser (`SECURITY.md` "Links out"). Nothing opens a browser tile by itself.

## Scenarios

- `browser`: open, title, link strip (hovered link's real target), real-click link + activation, back/forward (UI keys, guest keys), reload, plain keys / Esc reach the page, cmd+D from the guest, location bar (cmd+L, typed URL, Enter through main, refused input), pointer shield, tab switch / shelve keep the page, template, `tie add browser [url]`, CLI errors.
- `sec-browser-nav` (realm, partition, user agent, navigation, redirects, subframes, UI loads, attach, bad src, content frames), `sec-browser-popups` (popups, downloads, Save arming), `sec-browser-session` (permissions, proxy, crash): `SECURITY.md` rows.
- `search-browser`: find in page (counter, wrap, smart case, the page sees no key or selection, re-run after navigation, Esc).
- `browser-unload`: beforeunload on close (Stay keeps the same page, Leave closes), reload (Stay / Leave), the page's own link (armed, next try passes), tab close, quit (Stay aborts, Leave quits); shift+click on the × (no question); one prompt at a time (a prompt while a dialog is open: dropped); a hung handler (3 s) doesn't keep the tile open.

## Limitations

- No favicon, no location-bar search, no devtools for guests, no `mailto:` (refused). Find in page: "Find".
- No pinch zoom (Electron 44): `setVisualZoomLevelLimits` on a guest does nothing (visual zoom belongs to the outermost page; a `<webview>` guest is an inner frame tree), and the guest's `input-event` carries no gesture events. Would need the guest as a top-level `WebContentsView`.
- Popups that need a window (OAuth flows) go to the system browser (`PENDING.md`).
- One shared partition: no per-tile profiles, no private mode.
