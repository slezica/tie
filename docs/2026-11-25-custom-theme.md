# Topic

Custom color theme: one user-editable theme, "Custom", edited from the settings panel with an in-app color picker.

Status: brainstorming, phase 1 (understanding). Paused 2026-11-25, questions open. No code written.

# Pending

Open questions, in order of weight.

1. Code tokens (viewer syntax-highlight colors, 21 kinds, optional per theme) in Custom:
   - A: from the base preset. Customised Tie Dark keeps its code colors. Risk: dark-tuned tokens on a background made light. Keeps `base` in the file.
   - B: always the ANSI fallback (`viewers/highlight.ts`). Always coherent with the palette. Customising Tie Dark changes code highlighting silently. Drops `base`: `customTheme` = 22 colors only.
   - C: editable too (21 rects + italic / bold). Heavy; proposed postponed.
   - Claude: A, low confidence between A and B.
2. User's last message had a bullet starting "Include" that cut off. Include what: code tokens as editable? a dark toggle?
3. `dark`: derive from background luminance, no toggle? (Proposed; not confirmed.)
4. Reset shape: "Reset to ▾" listing the presets (copies that preset's colors into Custom; sets `base` under 1A)? User agreed to a "Reset" button; the preset menu is not confirmed.
5. Small defaults, not confirmed:
   - Preset swatches: default cursor, tooltip "Select Custom to edit".
   - Custom swatches: tooltip with color name + hex.
   - File validation: unknown `base` → `tie-dark`; bad color entries → the base's.

Then: phase 2 (proposal, plan), phase 3 (roadmap here).

Separate, agreed, not done: settings dropdown caret bug (see Research).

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
- Caret bug: `.settings select` (`style.css:1668`) is a native select with custom padding; Chromium draws the arrow flush right. Planned fix: `appearance: none`, caret from gradients in `var(--muted)`, right padding to clear it; own commit, checked by screenshot.
