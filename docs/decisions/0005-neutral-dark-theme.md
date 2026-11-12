# Design direction: neutral CAD dark mode

Protobo is an engineering workspace, not a neon dashboard. The dot-matrix brand can stay PCB green and orange while the application UI remains restrained.

## Theme palette

Dark surfaces use neutral gray RGB channels, with no green cast: app `#191B1D`, panels `#242629`, raised areas `#27292C`, hover `#303337`, and dividing lines `#414449`. Primary text is `#E6E7E9`, muted text `#B6BAC0`. The accent in dark mode is desaturated `#89A693`; reserve it for small active indicators, selected edges, and focus states rather than painting surfaces green.

The 3D viewport is part of the theme, not a separate white canvas: background `#202225`, major grid `#44474B`, minor grid `#303337`. In light mode the original pale viewport and grid remain. A theme switch updates the rendered Three.js scene without remounting Canvas, preserving camera and editor context.

Electrical semantics retain their own colors. Never recolor component materials, copper pads, routing net colors, errors, or physical board materials as part of generic UI theming.

## Design references

This direction draws on the public design guidance from Anthropic's `frontend-design` skill (product-specific visual choices), the UI/UX Pro Max design-system skill (dark mode and palette planning), and Vercel's Web Interface Guidelines (focus visibility, accessible form controls, reduced motion).

System appearance, Light, and Dark remain user-selectable under Settings → Display, with persistence and live OS synchronization.

## Anthropic Frontend Design skill, design pass

Source: https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md

### Subject and purpose
Protobo is a desktop 3D perfboard editor for engineers, electronics hobbyists and first-time circuit builders. Its primary job is to keep physical wiring and board geometry visible and easy to manipulate. Settings should support the work rather than dominate it.

### First-pass plan
Six purposeful tokens: Graphite `#191B1D` for the shell, Panel `#242629`, Raised `#34363A`, Rule `#414449`, Text `#E6E7E9`, and muted Circuit `#89A693` for occasional focus or selection. Orange is reserved for the dot-matrix P identity and physically meaningful signals.

Typography: Inter / Segoe UI Variable for compact controls; JetBrains Mono / equivalent for numeric values and coordinates where fixed width conveys meaning. Avoid decorative all-caps captions. Keep Settings navigation left-aligned and preserve the engineering canvas as the visual focus.

```text
 Settings
 ┌────────────────────┬────────────────────────────────────────────┐
 │ Display            │ Appearance                                 │
 │ Navigation         │ Brief explanation                          │
 │ KiCad              │ [preview] System  Match device        (•)  │
 │ 3D Models          │ [preview] Light   Light workspace     ( )  │
 │                    │ [preview] Dark    Graphite workspace  ( )  │
 │                    │ Changes apply immediately                  │
 └────────────────────┴────────────────────────────────────────────┘
```

### Review against the brief, then revision
The first PR draft used three large rounded cards, glowing selection indicators and circular option icons. That was generic SaaS design, not a purpose-built CAD interface. The revision replaces the cards with flat radio rows and thin meaningful separators; preview thumbnails explicitly show a CAD sidebar and a perforated board rather than decorative icons. No unnecessary animations. The branded dot-matrix P remains the only expressive motif.

### Implementation critique
Options keep real radio inputs for keyboard and assistive-technology use. Checked state is discernible without color, focus styles are visible, the preview thumbnails communicate light/dark neutrals, and System follows live OS changes. This requires local native visual and keyboard review before merge, particularly alongside complex property inspectors and diagnostic states.

The final workbench is slightly darker than adjacent panels, helping the 3D board remain the visual focal point. Settings opens on Display so the appearance control is directly discoverable, without changing the dedicated KiCad model-settings shortcut.
