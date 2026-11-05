# Product contract

ProtoCad converts a KiCad electrical project into an editable physical perfboard assembly.

## V1 scope

Native Windows app, left assembly/project tree, read-only KiCad schematic, reusable KiCad footprint/model transforms, a single 3D edit viewport, board placement, component placement, constrained five-direction manual wire extrusion, movable bends, explicit soldered taps, through-hole transitions, partial wires, net airwires, electrical diagnostics, source-change review, project save/load, GLB export. No automatic routing.

## Interaction

- Middle mouse: orbit camera. Wheel: inverted zoom by default, configurable.
- W: activate wire tool. Click a hole/pin to create an endpoint.
- Pull gizmo arrows: forward/left/right/up/down relative to wire orientation, independent of camera.
- S: small rectangular shortcut menu tailored to selected tool.
- Click selects. Right click opens object-specific context menu (planned).
- Ctrl-click bend removes bend when editing; ordinary selection uses Ctrl-click for multiselection.
- Undo records a single completed drag as one atomic action.
- Invalid and incomplete work stays editable and savable.

## KiCad ownership

Rust imports source files and associated metadata, tracks stable symbol identifiers, and generates change sets. User reviews changes before updating placement. KiCad schematic is never modified.

## Export

GLB is the primary mesh-based scene export for Blender, preserving boards, components, insulation and solder as separate named objects/materials. OBJ is optional. Exact STEP assembly export is a later goal.

## Not yet implemented

The first workspace milestone demonstrates geometry and interaction, not electrical or manufacturing correctness. Document and UI must not imply otherwise.
