# Engine

What Tie assumes about Chromium, Electron, its libraries and macOS. On a dependency upgrade: re-check the rows of that dependency whose evidence isn't `scenario`.

## Pinned

| Dependency | Version | Pinned in |
|---|---|---|
| Electron | 45.5.0 (Chromium 156.0.8078.109, Node v24.22.3) | `package.json` (exact); Chromium / Node: `process.versions` (sources below read at Electron `v45.4.1`, Chromium `156.0.8078.100`) |
| `@xterm/xterm` + `@xterm/addon-fit` | 6.0.0 + 0.11.0 | `package.json` |
| `node-pty` | 1.1.0 + `patches/node-pty+1.1.0.patch` | `package.json`, `patch-package` |
| `tie-peer` (`native/peer`) | local; libproc, `getsockopt` | `package.json` (`file:`) |
| markdown-it (+ deflist 4.0.0, emoji 3.1.0, footnote 4.0.0) | 15.0.2 | `package.json` |
| DOMPurify | 3.4.17 | `package.json` |
| morphdom | 2.7.8 | `package.json` |
| highlight.js | 11.12.0 | `package.json` |
| `@mermaid-js/tiny` | 12.2.0 | `package.json` |
| Playwright | 1.63.0 | `package.json` |
| macOS | arm64; checked on 26.6 | — |

## Upgrade checklist

1. Electron: `tie-dev electron-check`. Bump with `npm install --save-exact <pkg>@X`.
2. node-pty: rename the patch to the new version; `postinstall` must apply it (a hunk that no longer applies fails the install).
3. `tie-dev typecheck`, `test --unit`, full `test --e2e`, `check-package`, `check-install`.
4. Walk this guide's rows for the upgraded dependency whose evidence isn't `scenario`: re-read the cited file at the new tag.
5. Update "Pinned" and the cited tags.

Evidence: `scenario` (the named check fails if the assumption breaks), `source` (file read at the pinned tag), `docs`, `by hand` (observed, not asserted), `none`. Several: strongest first.

Security rows with their own guard and test live in `SECURITY.md` "Guards"; here only the engine side.

## Chromium (156.0.8078.109)

| Assumption | Used by | Evidence | If false | Re-check on |
|---|---|---|---|---|
| A key-down blocked in `before-input-event` loses its key-up and char: neither the page nor `before-input-event` sees them (Escape key-up excepted) | `decideKey` capture mode passes bare modifiers (`INPUT.md` "Capture fields") | scenario: `engine` (no key-up in main for a blocked key-down); source: `content/browser/renderer_host/render_widget_host_impl.cc` `suppress_events_until_keydown_` (Electron emits `before-input-event` from `PreHandleKeyboardEvent`, after that check) | The pass-through becomes unneeded; nothing breaks | Electron major |
| Frames can't focus themselves without transient activation: runtime feature `BlockingFocusWithoutUserActivation` (status `experimental`: on only via `--enable-blink-features`) + permissions policy `focus-without-user-activation 'none'`. Still allowed: a user-gesture trigger, an initiator with transient activation, focus already inside the initiator | `frame.ts` `allow`, `main/index.ts` switch; gesture rule (`SECURITY.md`) | scenario `sec-focus` (mutation: feature off → red); source `third_party/blink/renderer/core/dom/document.cc` (focus check), `platform/runtime_enabled_features.json5` | security: a frame takes focus, passes the gesture rule, takes the keyboard. A renamed / removed feature is ignored silently by the switch | Electron major |
| Autofocus never fires in a cross-origin subframe (nor in a sandboxed frame without `allow-scripts`) | no guard of ours (`TILES.md`): an html page's `autofocus` attribute needs no script | scenario: `engine` (autofocus input not focused); source: `third_party/blink/renderer/core/dom/element.cc` ("Blocked autofocusing … cross-origin subframe") | security: an html page takes focus at load (keyboard off the terminal) | Electron major |
| After a layout, Blink sends a synthetic mouse move at the last pointer position (only while the window is active; not during drags, pointer lock, hidden cursor): an element appearing under a still pointer gets `pointerenter` | shelf: a new item under the pointer is revealed (`SHELF.md`); `shelf.mjs` moves the pointer away first | source: `third_party/blink/renderer/core/input/mouse_event_manager.cc` `RecomputeMouseHoverStateIfNeeded`; by hand (`shelf.mjs` comment) | Cosmetic: reveal waits for the next move | Electron major |
| Redirects to `file:`, `about:`, `data:`, `blob:`, `filesystem:`, WebUI are refused before any navigation throttle (`will-redirect`). `tie:`, `mailto:`, custom schemes: also refused before it (observed), mechanism not traced | `guardGuest` / `guard()` `will-redirect`: no harness path reaches them (`SECURITY.md`) | scenario: `sec-browser-nav` (no `blocked guest redirect` log); source: `content/public/common/url_utils.cc` `IsSafeRedirectTarget`, `content/browser/loader/navigation_url_loader_impl.cc`; by hand (`sec-browser-nav`: tried `file:`, `tie:`, `mailto:`, custom, `data:`, `about:`, `javascript:`, `chrome:`) | Our guard becomes reachable (still refuses); the scenario could then assert its log | Electron major |
| Each content frame runs in its own process (opaque viewer frames, html token origins) | `killContent`, watchdog, isolation (`TILES.md`) | scenario `sec-content-escape` (`outOfProcess`), `content-watchdog` (separate pids) | security: a frame sharing the UI's process; a hung frame freezes the UI | Electron major |
| Sandbox flags hold: no `allow-popups` → `window.open` returns null; no top navigation, forms, modals, downloads | policy rows, `frame.ts` | scenario `sec-content-escape` (mutations: `+ allow-popups`, `+ allow-top-navigation` → red) | security | Electron major |
| Proxy rule `<-loopback>` removes the implicit loopback bypass; WebRTC `disable_non_proxied_udp` keeps it off direct UDP; no enforced CSP directive covers WebRTC | `noNetwork`, `noWebRtcUdp` | scenario `sec-html` (STUN / TURN probes, red first), `sec-browser-session` (`resolveProxy`); docs `net/docs/proxy.md` | security: html pages reach loopback / the network | Electron major |
| Page visibility is per top-level page: a frame hidden by CSS (shelved tile) still reports `visibilityState === 'visible'` | change marks fade (`marks.ts` `visible()`); `MARKDOWN.md` "Limitations" | scenario: `engine` (shelved frame visible); docs: WHATWG HTML "page visibility" (the top-level traversable's state) | Limitation gone: marks wait while shelved | Electron major |
| `unresponsive` comes from an input-event ack timeout (plus unload timeouts): a busy page with no input pending never fires it. Timeout 15 s (desktop `kHungRendererDelay`, feature param `RendererHangWatcher:delay`). Never reported for a hidden widget (`is_hidden_`), a webContents not `VISIBLE`, one with a debugger attached (`ShouldIgnoreUnresponsiveRenderer`: `DevToolsAgentHost::IsDebuggerAttached`), or with `--disable-hang-monitor` | guest hang → error (`BROWSER.md`) | scenario `sec-browser-hang` (red with Playwright attached: no event in 40 s; detached: ~16 s); source: `content/browser/renderer_host/render_widget_host_impl.cc` `OnInputEventAckTimeout` → `RendererIsUnresponsive`, `content/browser/web_contents/web_contents_impl.cc` `RendererUnresponsive`, `ShouldIgnoreUnresponsiveRenderer`, `components/input/input_constants.h` | security: a hung page sits forever (no error, renderer spinning) | Electron major |
| A guest can't move the UI's focus by script: `window.focus()`, `el.focus()`, `autofocus`, even with transient activation (right after a click into it). The guest's frame tree takes the focus only from the embedder's side: `SetFocusedFrame` transfers it into an inner WebContents only when the request's `source` is the outer frame's SiteInstanceGroup (the UI's `wv.focus()`, a click) or the inner one is already focused. `window.focus()` without window-interaction permission focuses only inside the page | no guard of ours: browser tiles (`BROWSER.md` "Focus") | scenario `engine` (UI focus + active tile stay on the terminal, both cases; control: a real click focuses the guest); source: `content/browser/web_contents/web_contents_impl.cc` `SetFocusedFrame`, `third_party/blink/renderer/core/frame/dom_window.cc` `DOMWindow::focus` | security: a site takes the keyboard from the terminal | Electron major |
| `calc-size()` (Chromium 129+) works in `min-width` | `#tabs` floor: `min(content, max(--tabs-min, 25%))` (`LAYOUT.md` "Bars"; a percentage inside the calculation resolves against the bar) | scenario `layout-geometry` (tabs at a bar's end reach its edge, brand beside them), `shelf-labels` (floor at 25% of the bar); `CSS.supports` true on 152 (checked by hand) | Invalid declaration dropped: no floor, the tab list can shrink to `+` | Electron major |
| An inline event handler is checked against the CSP when its attribute is set or parsed (`setAttribute`, `innerHTML`, `DOMParser`, inert documents included), not when it would first run: a `script-src-attr` violation fires even for a handler removed before any event (Chromium 156; 152 checked lazily) | `sec-mermaid` violation list (DOMPurify's scratch parse, Mermaid's sequence `onclick`); html "Scripts blocked" pill counts handlers at parse (`html-bootstrap.ts`) | by hand (`sec-mermaid` trace on 156, 2026-11-22: violations at the `parseFromString` / `setAttribute` call sites, no event fired); source not traced | Fewer violations: the scenario still passes; the pill shows only once a handler would run | Electron major |
| A frame paused in DevTools runs no tasks: no `pong`, so > 5 s paused = hung, frame killed | watchdog (`TILES.md`) | none | Dev only | — |
| `beforeunload` prompts only after a user activation | `BROWSER.md` "Leaving a page" | none (harness can't cover it: `BROWSER.md`) | More prompts, same dialog | Electron major |
| Zoom levels are per origin (HostZoomMap): another tile on the same site would share it | browser zoom re-applied on every `did-navigate` | docs: Electron `web-contents.md` `setZoomFactor` note | Re-apply becomes a no-op | Electron major |
| `<meta charset>` is found only in the first 1024 bytes (prescan) | html: header charset from `htmlCharset` (bootstrap may push the meta past it) | docs: WHATWG HTML "prescan a byte stream to determine its encoding" | — | — |
| Media elements seek by range requests; `tie-content` answers 200 with `Content-Length`, no `Range` | `VIEWERS.md` "Limitations" | none | Seeking works | — |
| Layout coordinates: `LayoutUnit` = int32 with 6 fractional bits (≈ 33.5 M px max) | hex viewer `MAX_PX` 16 M | source: `third_party/blink/renderer/platform/geometry/layout_unit.h` | Rows past the limit unreachable | Electron major |
| A face whose `unicode-range` excludes U+0020 is never the first available font: cell size and baseline come from the next family | block font first in the terminal stack (`TERMINALS.md` "Block font") | scenario `terminal-glyphs` (cell and row tops the same with the font off); runtime self-check (cell, baseline); spec css-fonts-4 "first available font" | Self-check fails: stock glyphs, `[font]` logged | Electron major |
| `new FontFace(name, ArrayBuffer)` loads under the UI's CSP (no fetch); `data:` / `blob:` font URLs are refused by it | `renderer/blockfont.ts` | scenario `terminal-glyphs` (face `loaded`); spec (binary source: no fetch) | Stock glyphs, `[font]` logged | Electron major |
| The font sanitizer (OTS) accepts the 10-table TrueType (head, hhea, maxp, OS/2, hmtx, cmap 4 + 12, glyf, loca, name, post v3) and refuses it without any one of them | `core/sfnt.ts` | scenario `terminal-glyphs` (loaded); unit `core/blockfont.test.ts` (table set, fontTools round trip); by hand (spike: each table dropped → refused) | Stock glyphs, `[font]` logged | Electron major |
| A conventional TrueType (no variation / color tables) is rasterized by CoreText, not Fontations (which would autohint and move edges) | block font geometry (edges placed on the device grid) | source: Fontations on Mac only for color / CFF2 / variable-ish fonts (record "Engine dependency check" A3b); scenario `terminal-glyphs` (scans) | Edges move: seams, blur (scans red) | Electron major |
| Glyph baselines snap to device px vertically; x is subpixel. Font smoothing swells edges ~0.45 device px up / right; `-webkit-font-smoothing: antialiased` doesn't | interior y edges snapped, overdraw (top / bottom 2 device px, right 1) | scenario `terminal-glyphs` (▀ edge within 1 device px of the row's middle; scans with smoothing on and `antialiased`) | Seams or blurred edges (scans red) | Electron major |
| A zero-size inline-block at `vertical-align: baseline` inside a span sits on the text baseline | block font baseline probe | scenario `terminal-glyphs` (▀ edge, bands); self-check (baseline unchanged after prepend); spec CSS 2.1 inline-block baseline | Halves off by a device px | Electron major |
| One face with `weight: '1 1000'`, `style: 'oblique 0deg 90deg'` matches bold, italic and bold italic: no synthetic bold / slant of its glyphs | block font face | scenario `terminal-glyphs` (regular / bold / italic / bold italic runs: same ink); self-check (sentinel 3 W in bold and italic) | Slanted or emboldened blocks; self-check fails if the face stops matching | Electron major |
| Astral and plane-16 code points need a (3,10) format 12 cmap (format 4 truncates) | `core/sfnt.ts` (legacy computing, sentinel U+10FFFD) | unit `core/blockfont.test.ts` (both subtables); scenario `terminal-glyphs` (sentinel width) | Sextants / eighths from the stock font; self-check fails | Electron major |
| Binary faces load asynchronously: in-range glyphs are invisible until then | the block family is set only after `load()` (boot waits ≤ 1 s) | by design (record A9) | — | — |
| The font sanitizer accepts COLR v1 (BaseGlyphList, PaintGlyph, PaintLinearGradient, ClipList) + CPAL v0; color glyphs render, gradient stops at palette index 0xFFFF take the text colour with the stop's alpha | shade face (`core/shadefont.ts`, `TERMINALS.md` "Shades") | shade self-check (canvas: tone, text colour); scenario `terminal-glyphs` (face loaded, tones); unit `core/shadefont.test.ts` (fontTools decode) | Check fails: stock shades, `[font]` logged | Electron major |
| Color fonts are rasterized by Fontations (not CoreText): no smoothing swell; `-webkit-font-smoothing` has no effect on them | shade tones exact (no dilation) | scenario `terminal-glyphs` (tones, `antialiased` config) | Tones off: check fails, stock shades | Electron major |
| Color glyphs are cached in the atlas at whole device px (no sub-pixel x), unless the glyph's bounds (COLR clip box) exceed 256 device px: then drawn as paths at their exact x. The DOM rows and a default (GPU) canvas take the same path; a `willReadFrequently` (CPU) canvas snaps | shade clip box `CLIP` = 288 device px wide, cell height (ramps meet exactly at fractional x) | shade self-check (canvas: no seams at fractional x); scenario `terminal-glyphs` (evenness, per-cell spans); by hand (2026-11-29: clip box 100 px → snapped, 110 px → exact) | Seams at every cell (±0.1–0.3): check fails, stock shades. CPU raster (no GPU): same | Electron major |
| Path-drawn color glyphs cost per instance and per new text colour (no atlas reuse); bounds taller than the row make rows overlap in raster (much slower than wide bounds) | shade clip box wide, not tall; perf limit documented (`TERMINALS.md` known limits) | by hand (record "Shipped": in-page bench, terminal runs) | Shade-heavy screens slower or faster | Electron major |
| Gradients are evaluated at pixel centres (no area averaging); source-over per glyph, in tree order (a later span's background covers what an earlier cell drew past its edge) | shade ramps (transmittance, left of each edge) | unit `core/shadefont.test.ts` (ramp maths); scenario `terminal-glyphs` (fields, per-cell spans) | Faint lines at seams (scenario red) | Electron major |
| Over a window drag region (`-webkit-app-region: drag`) macOS owns the pointer: Chromium reports leaving the document | shelf reveal zone check (`SHELF.md`) | by hand | Reveal dismissal simpler | Electron major |
| On macOS a modifier's own key-up may still report its flag held | `captured()` (`core/keymap.ts`) | by hand | — | Electron major |

## Electron (45.5.0; sources read at 45.4.1)

| Assumption | Used by | Evidence | If false | Re-check on |
|---|---|---|---|---|
| Every permission is granted unless a handler denies | `harden` (`session-created`: request, check, device handlers) | scenario `sec-permissions`, `sec-browser-session`; docs `docs/tutorial/security.md` | — (we deny anyway) | Electron major |
| `before-input-event` fires for key-down and key-up before the page and menu accelerators; `preventDefault` blocks both; synthetic DOM events never reach it | `main/keys.ts`, `decideKey` | scenario `sec-keys`, `keys`; docs `web-contents.md`; source `shell/browser/api/electron_api_web_contents.cc` `PreHandleKeyboardEvent` | security: content sees / swallows shortcuts | Electron major |
| A guest's keys reach only its own `before-input-event` | `watchKeys` per guest | scenario `browser` (mutation: not attached → red) | Shortcuts dead in guests | Electron major |
| `MessagePort` `close` event: Chromium ships it as `test` only; Electron enables it in every renderer | watchdog crash detection (`frame.ts` `onclose`) | scenario `content-watchdog` (crash → "Viewer crashed"); source `shell/renderer/renderer_client_base.cc` `RenderThreadStarted`, Chromium `runtime_enabled_features.json5`, `core/messaging/message_port.cc` | Crashed frames show no error; documents' navigations misread | Electron major (Chromium may ship or drop it) |
| No popup blocker: `CanCreateWindow` lets a webContents open unless its prefs set `disablePopups` (a `<webview>` without `allowpopups`). `attachGuest` rebuilds prefs without it, so every `window.open` (gesture or not) reaches `setWindowOpenHandler` | guest popups → link-out confirm (`BROWSER.md`) | scenario `sec-browser-popups` (gesture-less popup: the dialog); source `shell/browser/electron_browser_client.cc` `CanCreateWindow`, `lib/browser/guest-view-manager.ts` (`disablePopups: !params.allowpopups`) | Popups return null silently (safe; scenario red) | Electron major |
| `will-frame-navigate` covers main frame and subframes, not loads started by `loadURL` / `src` / history | `guard()`, `guardGuest` (+ `did-start-navigation` stop) | scenario `sec-navigate`, `sec-content-nav`, `sec-browser-nav` (mutation → `file:///etc/hosts` loaded) | security | Electron major |
| `<webview>` is set up only in main frames: content frames can't create guests | `attachGuest` embedder check never reached (`SECURITY.md`) | scenario `sec-browser-nav` (outcome: no guest from a frame); layer by hand | Our `fromUi` check refuses (second layer) | Electron major |
| Protocol handlers are per session: `tie:` / `tie-content:` exist on the UI session only | browser partition (`BROWSER.md` "Partition") | docs `docs/api/protocol.md`; scenario `sec-browser-nav` (outcome; our navigation guard refuses first) | security (second layer) | Electron major |
| A partition without `persist:` is in memory | `UI_PARTITION` (`sec-storage`) | scenario `sec-storage`; docs `session.md` | security: content storage on disk | Electron major |
| `select-client-certificate`: default sends the first certificate in the store | `harden` prevents | docs `app.md` | — | Electron major |
| `select-bluetooth-device`: a listener that doesn't prevent → first device picked; no listener → every request cancelled | `noDeviceChoosers` prevents + cancels | docs `web-contents.md` | — (`SECURITY.md` row "Device choosers" and the `main/guest.ts` comment say "default picks the first": only with a listener) | Electron major |
| `webContents.close({waitForBeforeUnload: true})` on a guest destroys it even when the page holds the unload (docs say it isn't closed) | `unloadGuest` loads `about:blank` instead | by hand | Simpler close path possible | Electron major / minor |
| `stop()` inside `did-start-navigation` crashes Electron | `guardGuest` defers it | by hand | — | Electron major |
| `setBackgroundColor` on a guest hangs the attach in a real window | `renderer/guest.ts` (not used) | by hand | — | Electron major |
| No pinch zoom for `<webview>` guests (`setVisualZoomLevelLimits` no-op, no gesture events) | `BROWSER.md` "Limitations" | by hand | Feature possible | Electron major |
| `forcefullyCrashRenderer` on a hung guest also kills same-site guests sharing its process | `BROWSER.md` | by hand | — | Electron major |
| SIGTERM / SIGINT → graceful quit (`before-quit`), Node never sees them; a second signal exits | quit flow (`ARCHITECTURE.md` "Quit") | source `shell/browser/electron_browser_main_parts_posix.cc` | Signals kill Tie without the question | Electron major |
| `file://` pages get extra privileges unless fuse `grantFileProtocolExtraPrivileges` is off | UI on `tie://app/`; fuse off in packages | docs `docs/tutorial/fuses.md`; `tie-dev check-package` | security | Electron major |
| Fuses | `electron-builder.yml` | `SECURITY.md` "Fuses"; `tie-dev check-package` | security | Electron major |

## xterm.js (6.0.0) + fit addon (0.11.0)

| Assumption | Used by | Evidence | If false | Re-check on |
|---|---|---|---|---|
| DOM renderer width cache measures with integer `offsetWidth / 32`; private shape `_core._renderService._renderer.value._widthCache` (prototype `_measure`, `_measureElements`), `handleCharSizeChanged` | `fixWidthCache` (`TERMINALS.md` "Size") | scenario `terminal-fit`; source `src/browser/renderer/dom/WidthCache.ts`. Upstream master: canvas `measureText` (6.1.0 betas; it sees the block face: measured). `fixWidthCache` would throw on 6.1 (record `journal/2026-10-24-terminal-block-glyphs.md` A6c; `PENDING.md` T44) | Shape changed: fix skipped (debug line), last column cut | xterm any; drop on ≥ 6.1 |
| Rows clip vertically: inline `overflow: hidden` on every row (6.1 betas: `overflow-x: clip; overflow-y: visible`, #6265). Tie's `.xterm .xterm-rows > div { overflow: clip !important }` wins over both | block font overdraw (2 device px above / below) | scenario `terminal-glyphs` (rows styled as 6.1; no bleed into empty rows; mutation `GLYPHS_MUTATE_CLIP=1` → red) | Overdraw bleeds into neighbouring rows | xterm any |
| Every glyph advances one cell: rows / spans get `letter-spacing = cell − measured width`; a glyph with the primary font's `W` advance merges into runs like text | block font advance (= `W`) | scenario `terminal-glyphs` (field, QR scans; cell unchanged); source `DomRendererRowFactory.ts` (6.1 unchanged) | Block cells drift off the grid | xterm any |
| Cell maths: `device.cell = device.char + round(letterSpacing)` × line height (floored); private `_core._renderService.dimensions` | block font probe (cell size, `renderer/blockfont.ts`) | scenario `terminal-glyphs` (font cell = terminal cell); source `DomRenderer.ts` `_updateDimensions` | Shape changed: probe throws, stock glyphs, `[font]` logged | xterm any |
| Linkifier caches the last hovered line (`_core.linkifier._activeLine`, `_currentLink`) even after its text changed | `fixLinkCache` | scenario `sec-links` (stale link case); source `src/browser/Linkifier.ts` `_handleHover`. Upstream master: unchanged (still needed on 6.1) | security: hover / cmd-click act on a link no longer on screen | xterm any |
| Printable keydowns are cancelled except A-Z (`CoreBrowserTerminal.ts` "HACK: Process A-Z", left to `keypress`) | press-and-hold off (`TERMINALS.md` "Keys") | source `src/browser/CoreBrowserTerminal.ts` `_keyDown` | Accent picker fix maybe unneeded | xterm any |
| Fit addon: private `_core._renderService.dimensions`; available width = parent's computed `width` (border box: `box-sizing: border-box`) − `.xterm` padding − 14 px scrollbar (`DEFAULT_SCROLL_BAR_WIDTH`, unless `scrollback: 0`) | `fitTerm`, `.xterm` padding rule; block font probe | scenario `terminal-fit`; source `addon-fit/src/FitAddon.ts`, `src/browser/shared/Constants.ts` | Wrong grid, cut rows | xterm / fit any |
| `letterSpacing` is rounded in device px (`device.char.width + Math.round(letterSpacing)`) | char width setting (`SETTINGS.md` "Fonts") | source `src/browser/renderer/dom/DomRenderer.ts` | Char width steps off | xterm any |

## node-pty (1.1.0)

| Assumption | Used by | Evidence | If false | Re-check on |
|---|---|---|---|---|
| The macOS spawn path is `pty_posix_spawn` in `src/unix/pty.cc` with a local `posix_spawnattr_t attrs` | `patches/node-pty+1.1.0.patch` (disclaim) | scenario `sec-disclaim`; `patch-package` fails on a changed hunk | security: terminal children prompt as Tie | node-pty any |
| `kill()` sends SIGHUP to the shell pid only; the shell hangs up its jobs; the kernel hangs up the session when the master closes at exit | close, `killAll` (SIGKILL after 1.5 s) | scenario `close-busy` (busy command killed with its tab), `quit` (HUP-trapping tile: only `killAll` ends it); source `lib/unixTerminal.js` | Leaked processes | node-pty any, macOS |
| Callbacks into a torn-down JS env (quit with live ptys), or a throw inside a callback, abort the process | `killAll` before exit; never throw in callbacks | by hand (`journal/2026-10-09-electron-crash-on-quit.md`) | — | node-pty any, Electron major |
| `spawn-helper` and the native module must be real files (unpacked from asar) | `electron-builder.yml` | by hand (`PACKAGING.md` "Bundle") | Terminals fail in packages | node-pty any |

## Markdown pipeline (markdown-it 15.0.2, DOMPurify 3.4.17, morphdom 2.7.8)

| Assumption | Used by | Evidence | If false | Re-check on |
|---|---|---|---|---|
| `html: false` turns off `html_block` and `html_inline`: raw HTML stays text | `viewers/markdown.ts` | scenario `sec-markdown` (raw HTML, front matter, footnotes as text); source `dist/markdown-it.cjs.js` | security (DOMPurify still behind it) | markdown-it any (plugins too) |
| `validateLink` refuses `javascript:`, `vbscript:`, `file:`, `data:` (except `data:image/(gif\|png\|jpeg\|webp)`) | links, images | source `dist/markdown-it.cjs.js` `BAD_PROTO_RE` | DOMPurify's URI rule behind it | markdown-it any |
| DOMPurify default drops scripts and handlers; `SANITIZE_NAMED_PROPS` prefixes ids / names `user-content-`; `ALLOWED_URI_REGEXP` binds URIs, except `data:` on `DATA_URI_TAGS` (`img` …), which stays | `sanitize`, `sanitizeSvg` | scenario `sec-markdown` ("DOMPurify active", prefix), `markdown`; source `src/purify.ts`. `data:` images: the viewer's placeholder rule + CSP `img-src` own token | security: markup from a document in the viewer realm | DOMPurify any |
| morphdom parses only a string target; given an element it moves / copies nodes, never parses | `live.ts` (`SECURITY` comment) | source `src/morphdom.js` | security: only if `live.ts` ever passed strings | morphdom any |

## Mermaid (`@mermaid-js/tiny` 12.2.0)

| Assumption | Used by | Evidence | If false | Re-check on |
|---|---|---|---|---|
| `secure` keys of the site config, and any `__` key, are deleted from `%%{init}%%` directives; `securityLevel: 'strict'`, `htmlLabels: false` hold | `viewers/mermaid.ts` | scenario `sec-mermaid` (init overrides refused, config asserted); source `dist/mermaid.tiny.js` (minified: `sanitizeDirective`) | security (output DOMPurify behind it) | Mermaid any |
| Base theme `dropShadow` defaults to `rgba(185,185,185,1)`; `themeVariables.dropShadow` would override it | "neo" shadows gray (`MARKDOWN.md` "Limitations") | source `dist/mermaid.tiny.js` (base theme `calculate`) | — | Mermaid any |
| Copied as is to `out/viewers/markdown-mermaid.js`, global `mermaid` | `viewerFile`, `mermaid.ts` | scenario `markdown-mermaid`; `check-package` (diagram served) | Diagrams fail | Mermaid any |

## macOS

| Assumption | Used by | Evidence | If false | Re-check on |
|---|---|---|---|---|
| `responsibility_spawnattrs_setdisclaim(&attrs, 1)` (private libSystem) makes the child its own TCC responsible process; same call as Chromium | node-pty patch (`TERMINALS.md` "Spawn") | scenario `sec-disclaim` (red first); source Chromium `base/process/launch_mac.cc` | security: children's grants are Tie's | macOS major |
| Which app a real TCC prompt then names | `HARNESS.md` "macOS permission prompts" | none (`PENDING.md` G37) | — | macOS major |
| Other terminals disclaim too | `TERMINALS.md` "Spawn" (rationale only) | none: not in Ghostty `src/termio/Exec.zig` or WezTerm `pty/src/unix.rs` (main); iTerm2: a setting "Disclaim ownership of children" (web search, not source) | — | — |
| Socket peer: `LOCAL_PEERPID`, `LOCAL_PEERCRED` on the fd; Node's private `net.Socket._handle.fd` exposes it (absent: every caller external, fail-closed) | `socket.ts`, `native/peer` | scenario `sec-socket`, `sec-socket-external` (terminal allowed) | Tile callers refused (fail-closed) | macOS major, Electron major (Node) |
| `proc_listchildpids` returns a count of pids (libproc divides `proc_listpids` bytes), direct children only (`PROC_PPID_ONLY`); `proc_pidinfo` `PROC_PIDTBSDINFO` gives the ppid | busy terminals, lineage | scenario `close-busy`, `sec-busy`, `sec-socket`; source xnu `libsyscall/wrappers/libproc/libproc.c` (main) | Busy misread; lineage broken | macOS major |
| Shell plugins that keep a child (async prompt workers) make a shell always busy | `TERMINALS.md` "Busy" | none | — | — |
| `-ApplePersistenceIgnoreState YES` skips the "reopen windows?" prompt that blocks launch after a crash | `tie-dev start`, fresh instances | by hand (`journal/2026-10-09-electron-crash-on-quit.md`) | Harness launches hang after crashes | macOS major |
| `ApplePressAndHoldEnabled` in the registration domain turns the accent picker off; the app domain beats it | `main/index.ts` | scenario `keys` (registration only); picker by hand | Held keys show the picker | macOS major |
| An ad-hoc signature is a new identity per build: Keychain "Tie Safe Storage" asks again; TCC grants stop matching; `use-mock-keychain` avoids the Keychain | `PACKAGING.md` "Signing", `HARNESS.md` | by hand | — | macOS major |
| Alt composes characters (`Alt+D` → `∂`); `input.code` names the physical key | chords (`INPUT.md`) | scenario `settings-bindings` (Alt+A seen as `KeyA`) | Alt chords misnamed | macOS, Electron major |
| The system "font smoothing" setting changes the swell the block font's overdraw absorbs | block font (`TERMINALS.md` "Block font") | none: only the CSS switch is tested (`terminal-glyphs` `antialiased`; `PENDING.md` T45) | Seams with some setting | macOS major |
| FSEvents misses changes right after a watch starts | backstop poll (`MARKDOWN.md` "Watching") | by hand | — | macOS major |
| A read under a TCC-protected folder can block until the prompt is answered (holds a libuv thread) | picker walk fences (`main/walk.ts`) | by hand (`journal/2026-10-30-file-picker.md` "Research") | — | macOS major |

## Harness (Playwright 1.63.0, CDP)

| Assumption | Used by | Evidence | If false | Re-check on |
|---|---|---|---|---|
| `evaluate` runs with a user gesture (`Runtime.callFunctionOn` `userGesture: true`) | gesture-less checks from page timers (`sec-focus`, popups) | source `playwright-core/lib/coreBundle.js` | Gesture-dependent checks need rethinking | Playwright any |
| `sendInputEvent` keys pass `before-input-event`; CDP keys skip it | `h.press` / `keyDown` / `keyUp` vs `ctx.page.keyboard` | scenario `keys`, `sec-keys` (positive control) | Shortcut scenarios fail | Electron, Playwright |
| Offscreen rendering never routes input into content frames | `hiddenWindow` scenarios | by hand | — | Electron major |
| Playwright auto-attaches to `<webview>` guests and answers their dialogs (crash) | `browser-unload` no-op `dialog` listener | by hand | — | Playwright any |
| An attached Playwright (debugger on the guest) suppresses `unresponsive` | `sec-browser-hang` detaches for the hang | scenario `sec-browser-hang`; source: `ShouldIgnoreUnresponsiveRenderer` (Chromium row "`unresponsive`") | The scenario could stay attached | Playwright any, Electron major |
| Input to a guest before its first paint is dropped (paint holding) | `sec-browser-hang`, `engine` wait for the page's double-rAF report before clicking | by hand (a click right after `dom-ready` lost, 2026-11-25) | — | Electron major |
| Harness keys never reach a focused guest: CDP keys on the window page and main's `sendInputEvent` on the window both stop at the UI page; `sendInputEvent` keys on the guest itself (`h.guestKey`) need it focused (Electron docs), mouse events don't | guest focus check asserts typing lands in the terminal, not "the page saw no keys"; `sec-browser-hang` hangs on a click | by hand (2026-11-25: no `keydown` in a clicked, focused guest) | Key-routing checks into guests become possible | Electron major, Playwright any |
| A hidden window's page: `hidden`, no rAF, timers still run (with `backgroundThrottling`); a never-shown window counts as visible, and hiding it changes nothing until it reached the screen once; macOS `show` / `hide` events follow the occlusion state (not the calls); an attached Playwright keeps a hidden page visible and painting | viewers' `ready` timer (`runtime.ts`), `h.hideWindow` (detaches; waits on `show` / `hide`, `HARNESS.md` "Hidden window") | scenario `content-hidden-window` (asserts hidden + 0 frames, from main); no `show` while a fullscreen game held the display (2026-11-30) | Hidden-window scenario fails at its premise, or skips every run | Electron major, Playwright any |
| CDP `Emulation.setDeviceMetricsOverride` changes `devicePixelRatio` but doesn't reliably flip the `resolution` media query (no `change` after a screenshot) | DPR 1 checked at launch (`terminal-glyphs-1x`, `TIE_SCALE=1`), not as a change | by hand (2026-11-28) | A DPR-change scenario becomes possible | Playwright, Electron major |
| CDP `Page.crash` on a frame's own target kills that renderer | `content-watchdog` | scenario `content-watchdog` | — | Playwright, Electron |

## Worth a probe scenario

Rows above with evidence `source` / `docs` / `none` that a cheap scenario could make self-checking.

Done, in `dev/scenarios/engine.mjs` (run `test --e2e engine` after an upgrade): key-up of a blocked key-down, autofocus in a cross-origin frame, shelved frame visibility, guest self-focus. Hang reports: `sec-browser-hang`. Redirect layer: `sec-browser-nav` (fails when a redirect reaches Tie's guard).

- Hover after layout (`hiddenWindow`): pointer parked on the strip's left slot, `tie add --shelved`; the new item is revealed.
- DevTools pause: CDP `Debugger.pause` on a viewer frame's target → "Viewer stopped responding" after ~5 s.
- `beforeunload` activation: guest page installs the handler from its own timer, no click; close asks nothing.
- Media range: html page with an `<audio>` / `<video>`; set `currentTime` past the buffer, check `seeked` and `seekable`.
- `waitForBeforeUnload` on a guest: dev method closing a held guest with it; asserts it is destroyed (red when Electron honours the docs).
- xterm A-Z: capture listener on xterm's textarea; `Shift+W` keydown not `defaultPrevented`, `w` prevented.
- morphdom: unit test (jsdom): `place()` with markup in text nodes never creates elements.
- Mermaid shadow: `look: neo` diagram; the filter color is the default gray (flips if Tie passes `dropShadow`).
