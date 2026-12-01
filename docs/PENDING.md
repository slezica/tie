# Pending

Codes: section letter + number (`T44`), permanent.

- Number: unique across the file, never reused, never renumbered. Next: 49.
- Letter: the section (I Interface, A Alerts, T Tiles, C CLI, M Markdown, S Security, B Browser, H Harness, D Directories, L Layout, G Docs).
- New item: next number, any position in its section. Removed item: its number retires.
- Older references use the bare number (`PENDING 44` = `T44`).

## Interface

- **I1**: Html dynamic pages: not supported (static only, decision 2026-10-21; option B of the security review). Revisit if real use needs sandboxed JS with no network; the alternative is a local server + browser tile.
- **I2**: Settings panel review: five pages (Appearance, Bindings, Terminal, Files, Security); structure, naming and scopes deserve a pass before more settings land.
- **I3**: Done 2026-11-18: key bindings editable in the settings panel (`SETTINGS.md` "Bindings page", record `journal/2026-11-16-configurable-bindings.md`).
- **I40**: Bindings on non-US layouts: untested (key names come from Electron's `input.key`: letters, `+` as its own key, dead keys). Not pressing.
- **I4**: Exit dialog checkbox: restore tabs + layout on next launch. Variants and trade-offs to analyze first (terminal state, content tiles, scrollback).
- **I5**: Review feature, binding and menu discoverability.
- **I42**: Icon set for tabs: a default glyph per tab (none today unless the user sets one). Needed for icon-only tabs in narrow vertical bars (`journal/2026-11-19-configurable-toolbars.md` D4).

## Alerts

- **A6**: Logs in the UI: comfortable access to the instance log (at least the always-on `[security]` lines), filter by tag, follow mode. Today: `tie-dev logs -f` / the file under `~/.config/tie/log/`.

- **A7**: New system: notifications floating in a corner of the board, by the toolbar. Title, body, x to close, swipe to close.
    - Ephemeral for now. Later maybe history.
    - First use: explain blocked actions the user may not understand (refused link scheme, denied permission, blocked navigation).

## Tiles

- **T9**: Done 2026-11-13: root = the context tile's cwd when it holds the file (`DIRECTORIES.md` 5, record `journal/2026-11-13-content-roots.md`).
- **T10**: Markdown: scroll lost on back/forward to a file under another root (the frame reloads with a new token → top; same root: kept). A viewer reload already restores the last reported scroll (`scrolled`). Left: a per-path scroll map in the host (`fileview.ts`).
- **T11**: Markdown: outline, search (`MARKDOWN.md`: none by design so far).
- **T12**: Done 2026-11-28: terminal block / box / powerline / legacy / Braille glyphs from a generated block font (`TERMINALS.md` "Block font", record `journal/2026-10-24-terminal-block-glyphs.md`).
- **T44**: xterm 6.1 upgrade: `fixWidthCache` would throw there (width cache moved to `OffscreenCanvas.measureText`): remove it with the upgrade (`TERMINALS.md` "Size"). Rows' `overflow-y: visible` in 6.1 needs nothing: Tie's row clip wins (`terminal-glyphs`). Its width cache sees the block face (measured): advances unchanged.
- **T45**: Block font, untested: the macOS font smoothing setting (only the CSS switch, `antialiased`); a real DPR change between two displays (`watchDpr` regenerates; the harness's CDP override doesn't flip the `resolution` media query: `ENGINE.md` "Harness"; 1x checked at launch by `terminal-glyphs-1x`).
- **T47**: Block font shades `░▒▓`: done 2026-11-29 as a second, color face (flat tones, `TERMINALS.md` "Block font" Shades; record "Shades"). Remains: a screen full of shades repaints ~2–3× slower than stock glyphs (path-drawn color glyphs); if it bites, a setting for stock shades, or revisit when Skia caches path-drawn color glyphs. Real window (GPU raster) checked only offscreen; with CPU raster the self-check falls back to stock shades.
- **T46**: Block font: a setting to keep the user's own glyphs for these ranges (Nerd Font powerline, a font's Braille), if anyone misses them (record "Settled" 5).
- **T39**: Terminal images: sixel / iTerm inline images (`qr -render sixel`, `imgcat`) not rendered (no decoder). Needs `@xterm/addon-image` (0.9.0 stable, 0.10 beta); its worker + canvas need checking against the renderer choice (T12) and `SECURITY.md` (payload caps). Independent of the glyph fix.

## CLI

- **C14**: `tie` resolution relies on PATH. macOS `path_helper` (login shells) moves Tie's `bin/` behind system dirs, so another `tie` earlier on PATH (e.g. the installed app's, from rc files) would win in a dev instance's shells (same socket, older CLI). Trusted for now; if it bites: `TIE_BIN` (absolute path of the matching CLI) + every `tie` re-execs `TIE_BIN` when it isn't it.

## Markdown

- **M15**: Change marks fade while the tile is shelved (the frame's `visibilityState` stays visible). Host should tell the viewer it's hidden.
- **M16**: Math: Temml researched (2026-10-15), ready if wanted.

## Security

- **S17**: `runAsNode` fuse on: CLI launcher runs Tie as Node. Signed binary usable as generic Node (Wave CVE-2025-12843 class). Fix: `Tie --cli` mode in main, then fuse off.
- **S18**: Opt-ins to revisit, each scoped and guarded: remote images per tile, `file://` links in terminals (open in Tie's viewer), OSC 52 write-only, raw HTML in markdown, popups for the browser tile (OAuth: today they go to the system browser, after the link-out confirm).
- **S19**: Per-tile capabilities (shell without pty power): terminals as `<webview>`s with their own preload, not `nodeIntegrationInSubFrames`.
- **S20**: OS drag entering straight over a content frame goes to the frame (it can read dropped files; no way out but `openLink`). Mitigated: `body.os-drag` shield once the drag is over the shell; viewers refuse drops.
- **S21**: Gesture rule = frame focused, not a fresh user activation: once the user clicked into a frame, script in it may post gesture verbs until focus leaves (scripts can't focus the frame by themselves: Blink policy, `SECURITY.md`; they may re-focus it within Chromium's transient activation window after a click). Today no untrusted script runs in a content frame (viewers are Tie's; html pages static, `SECURITY.md` "Html static"); matters again with html dynamic pages (I1). Option: transient activation on the UI side too (main can't see input routed into out-of-process frames; a trusted signal would need the viewer or a different mechanism).
- **S22**: Done 2026-11-13: roots = the context cwd (html too), `--root` for file tiles, `/` asks (record `journal/2026-11-13-content-roots.md`).
- **S23**: Sandbox as a Tie feature (to discuss): Tie launches agents / commands in a sandbox (seatbelt profile, container) and brokers the socket; then per-tile tokens, ownership scoping and prompts (never / once / always) become the broker's policy rather than theatre. Research first: microsoft/mxc, `sandbox-exec` profiles as Claude Code and Codex use them, Apple Containerization, what agents expect.
- **S24**: Html: persistent storage per file (opt-in; today in memory, per open), range requests (media seeking), subfolder watch.

## Browser

- **B25**: Favicon as the tile icon (needs a fetch on the browser partition, never the shell's).
- **B26**: Search from the location bar (today: http(s) and bare hosts only).
- **B27**: `mailto:` and other OS handlers (today refused): confirm → system handler?
- **B28**: Find in page, devtools for a guest.
- **B29**: Hung page: today error + renderer killed (same-site guests too). Option: "wait / close" like Chrome.
- **B30**: Per-tile profiles / private mode (one shared `persist:browser` today).

## Harness

- **H31**: Guards without a scenario: device choosers: Bluetooth, USB / HID / serial, client certificates (no device in the harness).

- **H32**: Flake: `markdown-links` / `markdown-nav` lost clicks under load. 2026-11-30: `h.clickIn` proves the click in the frame (pointer move, then mousedown, seen on the target element) and repeats it otherwise; the old focus-based check was blind when `tie focus` had already put focus in the frame (a lost click after it: `markdown-links` "b.md: a back entry", reproduced with `--slow`). Root cause of the loss (OOPIF surface not yet hit-testable?) still unconfirmed; the helper no longer depends on it.

- **H43**: Scenarios depend on the screen's size (window = work area; seen 1728x1083 and 2336x1429): geometric checks must not assume one. (Shelf reveal dismissed on a diagonal pointer path in a tall window: kept as is, user 2026-11-22.)
- **H48**: Heavy load (~4-7x slower: the unexplained load of 2026-11-29, or `test --e2e --slow` with the screen locked) overruns some 4 s waits: `viewer-text` `big.js shown` (720 KB, 60k lines: the doc arrives and is built in ~0.6 s, then style / layout of the 60k-line DOM holds the frame's main thread past 4 s; quiet: ~0.45 s in all), `markdown-nav` plain Down (the frame gets the keydown, Chromium's keyboard scroll doesn't start within 4 s). Quiet machine, locked or not: 0 failures (counts: `journal/2026-11-30-e2e-flakes.md`). The lock was a confounder (a locked quiet run is as fast as an unlocked one). Options: (a) text viewer virtualized like hex (cost independent of size; `#wrap` `max-content` width needs a measured longest line); (b) accept: e2e results on a loaded machine aren't evidence. Fixed meanwhile: `markdown-nav` mid-glide reads (`h.scrollKey`), lost clicks (H32).

## Directories

- **D34**: Done 2026-11-01: `docs/DIRECTORIES.md`, record `journal/2026-10-30-working-directories.md` (cwd on every tile, inherited from the context tile).
- **D35**: TCC prompts (2026-10-30): every `tie-dev install` changes Tie.app's cdhash, invalidating its TCC records; the next `sec-browser-session` (mic) and picker walks into protected folders prompt again, and prompts can hide behind windows. Options: a stable signing identity (Developer ID or a self-signed certificate in the keychain: same code requirement across builds), or the harness launching from a plain terminal so prompts land on the dev Electron.app. HARNESS.md "macOS permission prompts". May no longer apply to harness runs from a Tie terminal (G37).

## Layout

- **L38**: Shelf reveal (hover preview of a shelved tile) resizable, like a float (edge / corner handles), size remembered per tile; today fixed at 30% × 50% of the board (`revealSize()`, `SHELF.md`).

- **L36**: Zoom (tile expansion): animate the expansion. Evaluate: activating a squashed bar moves the zoom there (accordion) instead of unzooming (today only its zoom button does, `LAYOUT.md` "Zoom").

- **L41**: Closing a tile: if all its siblings have the same size along the split, share the freed space equally among them (never resized = the user means equal sizes). Today the freed space goes to the donor (the sibling it split from) when there is one, else to all siblings in proportion (`core/layout.ts` `remove`).

## Docs

- **G37**: Verify documentation claims against behaviour, periodically (agent pass over the guides, each claim checked in code / harness). Known suspect: TCC attribution of instances launched from a Tie terminal (`HARNESS.md` "macOS permission prompts"): shells spawn disclaimed, the responsible process is the shell (`sec-disclaim`); which app a real prompt names needs a real prompt to check.
