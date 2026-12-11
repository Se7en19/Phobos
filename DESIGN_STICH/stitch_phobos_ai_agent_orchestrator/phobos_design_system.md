---
name: "Phobos Design System"
description: "Mission-control desktop design system for Phobos: cold graphite surfaces, dusty Martian rust accent, 60-degree-separated provider hues, local Inter and JetBrains Mono, 4px grid, and 1px hairline borders."
---

## Overview

Phobos is a personal control room for coding agents—calm, exact, and instrument-like, evoking orbital mechanics at a mission-control desk at night. Surfaces are neutral cold graphite with 1px hairline borders and no shadows, glows, purple gradients, or glassmorphism. A single thin orbit arc serves as the signature motif: connecting a lead task to its sub-agent cards, marking a running task's progress ring, and animating the launch splash.

## Colors

Neutral cold graphite surfaces step from `#0B0D11` to `#252B36`. One dusty Martian rust accent (`#C85A32`) is reserved for primary actions, active focus rings, and a single key metric per screen. Status indicators (`queued`, `running`, `review`, `done`) use neutral icons and text; only `failed` and `error` use a red tint.

### Provider Hue Table

The four provider hues are spaced at least 60° apart on the hue wheel from each other and avoid purple (`255°–315°`) as well as Accent (`16°`), Warning (`42°`), Success (`145°`), and Error (`0°`):

| Provider | Hue | Separation from neighbors | Hex |
| :--- | :--- | :--- | :--- |
| Codex | 95° (Sage) | 80° to OpenCode, 120° to Command Code | `#7FB842` |
| OpenCode | 175° (Teal) | 80° from Codex, 60° to Claude Code | `#2BB8A0` |
| Claude Code | 235° (Cobalt) | 60° from OpenCode, 100° to Command Code | `#4F7AE8` |
| Command Code | 335° (Rose) | 100° from Claude Code, 120° to Codex | `#E05A8E` |

```yaml
colors:
  background: "#0B0D11"
  on-background: "#E6E9F0"
  surface: "#111419"
  on-surface: "#E6E9F0"
  surface-low: "#161A21"
  on-surface-low: "#D5DAE4"
  surface-high: "#1D222B"
  on-surface-high: "#E6E9F0"
  surface-highest: "#252B36"
  on-surface-highest: "#F2F4F8"
  border: "#242934"
  border-strong: "#333A48"
  text-primary: "#E6E9F0"
  text-secondary: "#A5AEBF"
  text-muted: "#8790A2"
  accent: "#C85A32"
  on-accent: "#0F0F0F"
  accent-hover: "#D66A42"
  accent-subtle: "#281712"
  on-accent-subtle: "#F3B098"
  success: "#2FB36D"
  on-success: "#052E16"
  warning: "#D99B26"
  on-warning: "#422006"
  error: "#EF4444"
  on-error: "#1C1C1C"
  error-subtle: "#2A1215"
  on-error-subtle: "#FCA5A5"
  provider-codex: "#7FB842"
  provider-opencode: "#2BB8A0"
  provider-claude: "#4F7AE8"
  provider-command: "#E05A8E"
  syntax-keyword: "#7DD3FC"
  syntax-string: "#86EFAC"
  syntax-function: "#FDE68A"
```

## Typography

Inter (UI) and JetBrains Mono (code, paths, model IDs, timestamps, terminal) are loaded locally with zero CDN requests. Weights are strictly 400 and 500, with 600 used at most for page titles. Negative letter-spacing is never applied below 20px. All numeric figures use `tabular-nums`, and all labels use sentence case with zero uppercase tracking.

```yaml
typography:
  display-md:
    fontFamily: "Inter"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: "Inter"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.015em
  title-md:
    fontFamily: "Inter"
    fontSize: 15px
    fontWeight: 500
    lineHeight: 22px
    letterSpacing: 0em
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0em
  body-sm:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0em
  label-md:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0em
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0em
  mono-md:
    fontFamily: "JetBrains Mono"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0em
  mono-sm:
    fontFamily: "JetBrains Mono"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0em
```

## Layout & Spacing

Built on a strict 4px grid for 1440x900 and 1920x1080 desktop viewports. App shells fill `100vh` (`h-screen`) with internal panel scrolling and a bottom-pinned composer. Primary sidebar width is 280px with 32px rows; Settings navigation is 240px with a 760px left-aligned content column.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  gutter-2xl: 32px
  section: 48px
```

## Elevation & Depth

Hierarchy relies on tonal graphite surface stepping (`background` -> `surface` -> `surface-low` -> `surface-high`) and `1px` hairline borders. Drop shadows, ambient glows, and backdrop-blur glassmorphism are prohibited.

## Shapes

Controls use 8px radius, cards use 12px radius, and outer panels use 14px radius, stepping inner radii down by container padding.

```yaml
rounded:
  control: 8px
  card: 12px
  panel: 14px
  full: 9999px
```

## Motion & Micro-interaction

Transitions animate only `color`, `background-color`, `border-color`, `opacity`, and `transform` using `cubic-bezier(0.2, 0, 0, 1)`—100ms for interactive feedback and 150ms for panel changes. Active press scales to `0.98`, focus-visible renders an instant 2px accent ring, and `@media (prefers-reduced-motion: reduce)` disables non-essential motion.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  panel-toggle:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  splash-orbit:
    duration: 1500ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Components

- `components/button.html` — Primary, secondary, icon, and destructive triggers with hover, focus-visible, active, and disabled states.
- `components/input.html` — Text inputs, search fields, selects, and toggles.
- `components/tabs.html` — Segmented mode switch (`32px` height), editor file tabs, and terminal session tabs.
- `components/chip.html` — Neutral provider chips with 6px hue dots and provider names.
- `components/row.html` — Sidebar navigation rows (`32px` height), recent chat rows, connections rows, and table rows.
- `components/card.html` — Sub-agent cards, provider cards, and Kanban task cards (`12px` radius).
- `components/badge.html` — Neutral status indicators and compatibility text badges (`Exact`, `Emulated`, `Not available`).
- `components/keycap.html` — Keyboard shortcut keycaps (`<kbd>`).
- `components/banner.html` — Informational, warning (disconnected provider), and error (failed turn) inline banners.
- `components/toast.html` — Transient feedback toasts (`Saved`, `Copied`, `Connection test failed`).
- `components/empty-state.html` — Empty project and empty Kanban column states.
- `components/dialog.html` — Destructive confirmation modals (`Reset settings`, `Disconnect`).
- `components/skeleton.html` — Loading placeholders for recent list, connections list, and usage chart.

## Light Theme

Defined under `:root[data-theme="light"]` using identical CSS custom property names:

- **Surfaces**: Cold off-white steps `#F6F7F9` (`--bg`), `#EFF1F5` (`--surface`), `#FFFFFF` (`--surface-low`), `#E5E8EE` (`--surface-high`), `#D9DEE7` (`--surface-highest`).
- **Text & Hairline Borders**: `#141820` (`--text-primary`), `#434B5C` (`--text-secondary`), `#5C6578` (`--text-muted`); hairline borders `rgba(20, 24, 32, 0.09)` and `rgba(20, 24, 32, 0.16)` with zero drop shadows.
- **Accent**: `#B2441E` (`--accent`) with `#FFFFFF` (`--on-accent`) yielding 6.0:1 contrast.
- **Provider Hues (same hue angles, tuned for light ground)**: Codex `#4E7A1F` (95°), OpenCode `#147A68` (175°), Claude Code `#2D54C4` (235°), Command Code `#B8336A` (335°).

## Responsive Breakpoints

- **1920x1080**: Chat column and Settings content remain capped at `760px`; `Chat | Editor` segmented control stays centered in the top bar.
- **1440x900**: Default desktop workspace layout (`280px` sidebar, `240px` Settings nav).
- **1180px and below**: Sidebar collapses to a `56px` icon rail with hover tooltips and overlay Recent list; Editor minimap hides and agent chat becomes a collapsible drawer; Settings nav collapses into a top section `<select>` menu; Kanban columns scroll horizontally with `scroll-snap-type: x mandatory`.
- **960x600**: Minimum supported desktop window frame.

## Assets & Specimens

- `icons.html` — Full 30-icon inline SVG set (`24x24` viewBox, `1.5` stroke, `currentColor`, `16px`).
- `typography.html` — Type scale, weights (`400`, `500`, `600`), `tabular-nums`, and monospace syntax specimen.
- `mark.svg` / `mark-16.svg` — Standalone Phobos orbital mark and 16px favicon.
