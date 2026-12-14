---
name: "Stock Mind — Archival Intelligence"
description: "Editorial financial research design system pairing warm archival paper surfaces with deep ink typography, burnt amber accents, and calm tonal layering."
---

## Overview

Stock Mind is a multi-agent stock research platform built for curious individual investors who want institutional-grade historical context, SEC filing synthesis, and balanced bull-versus-bear analysis—without trading terminals, order execution, or market-tick noise.

The visual personality is **Editorial Financial Intelligence**: calm, spacious, and evidence-first. Warm archival paper surfaces (`#F9FAF0`) evoke classic annual reports and research journals, anchored by deep charcoal-olive ink (`#1A1C16`), burnt amber primary actions (`#8D4F05`), and muted teal citations (`#00687B`). The UI relies on generous whitespace, crisp transitional serif headlines, and tabular monospace figures to make complex multi-agent research feel approachable and trustworthy.

## Colors

The palette pairs a warm burnt-amber primary (`#8D4F05` / `#F3A257`) with warm neutral stone grays (`#5D5F58` / `#A1A39A`) and a deep teal tertiary (`#00687B`) for source citations and agent status indicators.

- **Primary:** Used for primary calls to action, active agent tabs, and key interactive highlights.
- **Secondary:** Used for supporting labels, metadata, and secondary button containers.
- **Tertiary:** Used for verified source citations, filing links, and historical data callouts.
- **Success / Warning / Error:** Reserved strictly for data state indicators (e.g., positive historical growth, caution flags, form validation).

```yaml
colors:
  brand-apricot: "#F3A257"
  brand-sage: "#A1A39A"
  success: "#1B6B3A"
  on-success: "#FFFFFF"
  warning: "#8D4F05"
  on-warning: "#FFFFFF"
  light:
    primary: "#8D4F05"
    on-primary: "#FFFFFF"
    primary-container: "#F3A257"
    on-primary-container: "#6B3900"
    secondary: "#5D5F58"
    on-secondary: "#FFFFFF"
    secondary-container: "#DFE1D7"
    on-secondary-container: "#61645C"
    tertiary: "#00687B"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#57C1DC"
    on-tertiary-container: "#004D5C"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#F9FAF0"
    on-background: "#1A1C16"
    surface: "#F9FAF0"
    surface-dim: "#D9DBD1"
    surface-bright: "#F9FAF0"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F3F4EA"
    surface-container: "#EDEFE5"
    surface-container-high: "#E8E9DF"
    surface-container-highest: "#E2E3D9"
    on-surface: "#1A1C16"
    surface-variant: "#F5DECE"
    on-surface-variant: "#534438"
    outline: "#857466"
    outline-variant: "#D8C3B3"
    inverse-surface: "#2F312B"
    inverse-on-surface: "#F0F2E7"
    inverse-primary: "#FFB779"
    shadow: "#000000"
    scrim: "#000000"
  dark:
    primary: "#FFC492"
    on-primary: "#4C2700"
    primary-container: "#F3A257"
    on-primary-container: "#6B3900"
    secondary: "#C6C7BE"
    on-secondary: "#2F312B"
    secondary-container: "#454840"
    on-secondary-container: "#B4B6AD"
    tertiary: "#76DDF9"
    on-tertiary: "#003641"
    tertiary-container: "#57C1DC"
    on-tertiary-container: "#004D5C"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#12140F"
    on-background: "#E2E3D9"
    surface: "#12140F"
    surface-dim: "#12140F"
    surface-bright: "#373A33"
    surface-container-lowest: "#0C0F0A"
    surface-container-low: "#1A1C16"
    surface-container: "#1E201A"
    surface-container-high: "#282B24"
    surface-container-highest: "#33362F"
    on-surface: "#E2E3D9"
    surface-variant: "#534438"
    on-surface-variant: "#D8C3B3"
    outline: "#A08D7F"
    outline-variant: "#534438"
    inverse-surface: "#E2E3D9"
    inverse-on-surface: "#2F312B"
    inverse-primary: "#8D4F05"
    shadow: "#000000"
    scrim: "#000000"
```

## Typography

A classic editorial pairing of **DM Serif Text** for display and section headlines, **Lato** for clean humanist body copy and interface controls, and **DM Mono** for stock tickers, financial metrics, filing dates, and agent citations. Scale follows a 1.25 modular ratio.

```yaml
typography:
  display-lg:
    fontFamily: "DM Serif Text"
    fontSize: 56px
    fontWeight: 400
    lineHeight: 64px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "DM Serif Text"
    fontSize: 32px
    fontWeight: 400
    lineHeight: 38px
    letterSpacing: -0.25px
  display-md:
    fontFamily: "DM Serif Text"
    fontSize: 44px
    fontWeight: 400
    lineHeight: 52px
    letterSpacing: -0.25px
  display-md-mobile:
    fontFamily: "DM Serif Text"
    fontSize: 28px
    fontWeight: 400
    lineHeight: 34px
    letterSpacing: 0px
  headline-lg:
    fontFamily: "DM Serif Text"
    fontSize: 34px
    fontWeight: 400
    lineHeight: 42px
    letterSpacing: 0px
  headline-lg-mobile:
    fontFamily: "DM Serif Text"
    fontSize: 24px
    fontWeight: 400
    lineHeight: 30px
    letterSpacing: 0px
  headline-md:
    fontFamily: "DM Serif Text"
    fontSize: 24px
    fontWeight: 400
    lineHeight: 32px
    letterSpacing: 0px
  title-lg:
    fontFamily: "Lato"
    fontSize: 20px
    fontWeight: 700
    lineHeight: 28px
    letterSpacing: 0px
  title-md:
    fontFamily: "Lato"
    fontSize: 16px
    fontWeight: 700
    lineHeight: 24px
    letterSpacing: 0.1px
  body-lg:
    fontFamily: "Lato"
    fontSize: 18px
    fontWeight: 400
    lineHeight: 28px
    letterSpacing: 0px
  body-md:
    fontFamily: "Lato"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0.1px
  body-sm:
    fontFamily: "Lato"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Lato"
    fontSize: 14px
    fontWeight: 700
    lineHeight: 20px
    letterSpacing: 0.25px
  label-md:
    fontFamily: "Lato"
    fontSize: 12px
    fontWeight: 700
    lineHeight: 16px
    letterSpacing: 0.4px
  label-sm:
    fontFamily: "Lato"
    fontSize: 11px
    fontWeight: 700
    lineHeight: 16px
    letterSpacing: 0.5px
  mono-md:
    fontFamily: "DM Mono"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "DM Mono"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0.2px
```

## Layout & Spacing

Desktop screens use a centered **Fixed-Max-Width Grid** (`1200px` max width, 12 columns, `24px` gutters) with generous `64px`–`80px` vertical section spacing to maintain an airy, minimalist editorial rhythm. Auth screens use a centered single-column or balanced split frame (`max-w-md` card) over the warm archival surface. All spacing values derive from a strict `4px` / `8px` grid.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section-md: 48px
  section-lg: 64px
  section-xl: 80px
  page-margin: 32px
```

## Elevation & Depth

Stock Mind uses **flat tonal layering** rather than heavy drop shadows or frosted glass. Visual hierarchy is established by stepping outward through surface container tiers (`surface` `#F9FAF0` -> `surface-container-low` `#F3F4EA` -> `surface-container` `#EDEFE5`, or `surface-container-lowest` `#FFFFFF` for focused cards and auth panels) paired with crisp `1px` low-contrast hairline borders (`outline-variant`). Avoid `backdrop-blur` and heavy shadows.

## Shapes

**Pill-accented modern** geometry: primary and secondary CTAs use full pill radii (`9999px`), research dossier cards and auth containers use `16px` (`rounded-lg`), and form inputs use `8px` (`rounded`) for a tactile, structured feel.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Motion is crisp, quiet, and purposeful. Hover states and tab switches resolve in `120ms` (`ease-out`), while agent pipeline steps and dossier panels enter with a `220ms` decelerating curve. Nothing loops decoratively, and all transitions respect `prefers-reduced-motion`.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Calm, evidence-first, plain-spoken institutional analyst. Focuses on historical context, primary SEC filings, and multi-agent verification. Never uses trading hype, urgency, or buzzwords ("Reimagine", "Revolutionize", "10x").
- **Capitalisation:** Sentence case for all headings, navigation links, buttons, and form labels. Stock tickers are uppercase (`AAPL`, `MSFT`, `COST`).
- **Terminology:** Always say "research dossier", "agent brief", or "historical analysis"—never "trade", "buy/sell signal", "order", or "brokerage".
- **Button labels:** Clear verb-noun phrases ("Start free research", "Sign in to Stock Mind", "Create research account", "Inspect 10-year brief").
- **Numbers & dates:** Monospace `tabular-nums` for all tickers, percentages, multiples, and fiscal years (`FY2016–FY2025`, `10-yr CAGR +14.2%`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
