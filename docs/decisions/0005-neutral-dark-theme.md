# Design direction: neutral CAD dark mode

Protobo is an engineering workspace, not a neon dashboard. The dot-matrix brand can stay PCB green and orange while the application UI remains restrained.

## Theme palette

Dark surfaces use neutral gray RGB channels, with no green cast: app `#191B1D`, panels `#242629`, raised areas `#27292C`, hover `#303337`, and dividing lines `#414449`. Primary text is `#E6E7E9`, muted text `#B6BAC0`. The accent in dark mode is desaturated `#89A693`; reserve it for small active indicators, selected edges, and focus states rather than painting surfaces green.

The 3D viewport is part of the theme, not a separate white canvas: background `#242629`, major grid `#46494D`, minor grid `#34373B`. In light mode the original pale viewport and grid remain. A theme switch updates the rendered Three.js scene without remounting Canvas, preserving camera and editor context.

Electrical semantics retain their own colors. Never recolor component materials, copper pads, routing net colors, errors, or physical board materials as part of generic UI theming.

## Design references

This direction draws on the public design guidance from Anthropic's `frontend-design` skill (product-specific visual choices), the UI/UX Pro Max design-system skill (dark mode and palette planning), and Vercel's Web Interface Guidelines (focus visibility, accessible form controls, reduced motion).

System appearance, Light, and Dark remain user-selectable under Settings → Display, with persistence and live OS synchronization.
