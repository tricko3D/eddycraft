# Warm medium-graphite CAD design

**Status:** implementation on PR #32, superseding the cooler, flat-gray dark palette in decision 0005.

The user selected a hybrid of SOLIDWORKS and Plasticity: SOLIDWORKS's clear, organized engineering controls plus Plasticity's quieter modern typography and spacing. The logo remains PCB green and orange. Green is permitted in focused/selected control states, not as a green tint over the whole interface. Warm graphite was explicitly preferred over blue-gray and green-black.

## Decisions

| Region | Color | Role |
|---|---|---|
| Shell and titlebar | `#34322F` | Mid-dark warm graphite |
| Browser / inspector | `#3D3B38` | Readable work panels |
| Secondary toolbar / panel headers | `#383632` | Distinguish control groups |
| Selected neutral surface | `#4A4742` | Deliberate hierarchy, not glow |
| Borders | `#5B5650` | Crisp, restrained separators |
| Main text | `#EEEAE3` | Warm off-white |
| Secondary text | `#C6BFB5` | Less bright, still legible |
| 3D viewport | `#2B2927` | Darker than adjacent panels |
| Viewport grid major / minor | `#4F4C46` / `#373530` | Visible, low-contrast construction lines |
| Brand accent | `#88AE92` | Muted PCB green, used sparingly |

The dark palette is neutral by construction: grayscale shifts are biased slightly toward warm red/amber, not toward green. Red errors, amber warnings, electric net colors, copper materials, PCB substrates and other physical signals remain independent.

## Structural design changes

The former 42px undifferentiated action row is a 58px compact engineering command bar, with real tool-group labels for **Tools**, **Wiring**, **Wire edits**, and **Inspect**, and hairline separators. Tool buttons have a compact 3px radius. Their active state relies on a thin accent line and a warm raised neutral surface, not a bright green fill.

The Circuit and Routing browser tabs use concise labels and an underline selection. The property inspector aligns sections into clear headed groups with neutral input backgrounds. The document tabs, status bar, menu, tooltip surfaces, and workspace chrome all share the same material hierarchy. The previously implemented Settings → Display radio rows and functional previews are retained, with the preview updated to the warm dark colors.

The viewport background and major/minor grids update live through `viewportPalette(darkMode)`. The Canvas component remains mounted on theme changes, so camera and 3D editing state are preserved.

## Implementation review

The palette uses one memorable visual motif, the dotted P logo, instead of decorating engineering controls. Display group labels describe actual tool categories; colors and separators encode function. Use deliberate restrained typography and no unnecessary entrance animations. Focus states remain visible and physical circuit/electrical materials are not recolored.

The [Anthropic frontend-design skill](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md), SOLIDWORKS UI references and Plasticity workspace references informed this design direction. Automated palette assertions cover warm bias, contrast, visual depth and code linkage. Full TypeScript/build and graphical tests still require a native development environment.

## Dark-mode green parity

Light mode already uses PCB green for meaningful actions and some highlighted text. Dark mode now follows the same semantic roles rather than turning them into neutral gray: active command tools, selected document and manager tabs, circuit-tree selections, the settings category, useful menu links and primary startup actions, plus progress indicators. The viewport and all surrounding panels stay warm graphite. Green typography uses `#A6D2B0`, a lighter and slightly desaturated color for the dark surfaces, while hovered links use `#B8E2C1`. Filled buttons use deep green `#456E52` (hover `#3C674A`) with warm off-white `#F5F2EB` labels. Static contrast tests check all these combinations against the real background colors.
