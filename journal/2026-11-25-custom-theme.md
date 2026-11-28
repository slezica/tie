# Topic

Custom color theme: one user-editable theme, "Custom", edited from the settings panel with an in-app color picker.

Status: brainstorming, phase 1 (understanding). Resumed 2026-11-27, few questions left. No code written.

# Pending

Open questions.

1. Light code tokens: GitHub Light's (preset added 2026-11-27 with its own `code`), to confirm on screenshots.
2. Changing Mode: only `dark` + code tokens change, the 22 colors stay (Claude's reading; not confirmed).
3. Small defaults, not confirmed:
   - Preset swatches: default cursor, tooltip "Select Custom to edit".
   - Custom swatches: tooltip with color name + hex.
   - File validation: bad color entries → the default's; bad mode → dark.

Then: phase 2 (proposal, plan), phase 3 (roadmap here).

Related work, 2026-11-27 (own commits, before the feature):
- `tie-dev` command: screenshot of a representative screen (all tile kinds, chrome, code tokens) in a given theme. Repeatable check for any theme, Custom included.
- Light themes contrast: text faded, icons barely visible. Real issue, to fix.

# Settled

- One custom theme, named "Custom". Not a list of named themes.
- "Custom" is the last item in the theme dropdown.
- Editable colors, 22: 16 ANSI + background, foreground, cursor, selection background, selection foreground, accent.
- Panel layout: ANSI grid 2 × 8 (as now); below it the other six in a grid, each rect labeled.
- Swatches editable only while Custom is selected. On presets: inert. (Replaces the first idea: editing a preset's swatch switches to Custom.)
- Reset button next to the dropdown, visible only with Custom selected.
- Picker: own HTML component (no native `<input type=color>`, no library). Hue wheel + saturation / value area, hex / RGB / HSL inputs, old vs new chips. Playwright-drivable.
- Picker buttons: Cancel / Apply. Not "Save": Apply sets the panel draft; the panel's Save stays the only file writer.
- No live preview while the picker is open (background is dimmed anyway). Apply → normal panel preview.
- No alpha channel.
- Storage: `customTheme` key in the settings file, validated in `sanitize`.
- Mode (2026-11-27): a Dark / Light dropdown, shown with Custom. Sets `dark` (no derivation from luminance) and the code token scheme: Dark = Tie Dark's tokens; Light = a light scheme (Pending 2). Code tokens not editable. No `base` preset in the file: `customTheme` = 22 colors + mode.
- Reset (2026-11-27): plain button, always back to Tie Dark (its colors, dark). No preset menu.
- Dark / light is a property of the theme: presets have theirs, fixed; only Custom can change it (the Mode dropdown).
- Light presets (2026-11-27): Solarized Light stays; three more added: GitHub Light, One Light, Catppuccin Latte (separate work, before the feature).

# Research

- `renderer/themes.ts`: `Theme {label, dark, accent, palette, code?}`; `Palette {background, foreground, cursor, selectionBackground, selectionForeground?, ansi[16]}`; `THEMES` record, `theme(id)` lookup.
- `renderer/settings.ts`: theme `<select id="set-theme">` from `THEMES` entries (line ~110); `.swatches` = 16 read-only ANSI spans (line ~241); `preview` on change.
- `core/settings.ts`: `theme: string` (id), `THEME_ALIASES`, `sanitize`, `parseSettings`.
- `renderer/appearance.ts`: `applyAppearance` sets `--bg`, `--text`, `--accent`, `--red` / `--green` / `--yellow`; the rest is `color-mix`. A custom theme recolors the whole app.
- `dark` consumers:
  - UI: `color-scheme` + `:root.light` (softer `--shadow`) (`appearance.ts:103`, `style.css:2204`).
  - Viewer tiles (markdown, text, image, hex): `color-scheme` in the frame (`viewers/runtime.ts:102`); mermaid `darkMode`.
  - Not: terminals, browser tiles, html tiles.
- `docs/PENDING.md`: no entry found for this feature (grep on custom / theme / color scheme).
- Caret bug (fixed, separate commit): `.settings select` was a native select with custom padding; Chromium drew the arrow flush right. Now `appearance: none`, caret from gradients in `var(--muted)`, 10px from the border. Checked by screenshot, dark + light theme.
