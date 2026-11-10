# Phase 5: electrical intelligence implementation

> **Historical Phase 5 proposal, superseded by the consolidated [Phase 5.33 V2](phase5.33-wire-system-v2.md) on the `phase5` branch.** The current public UI uses hole-based solder connections and branching, not the advanced Inspector solder-tap and bend-control flows described below. This document is retained as design history, not as the current acceptance contract.

Status: **implemented for review on PR #19**, based on the accepted dev baseline.
Not merged or marked product-owner accepted. Electrical correctness must be
checked in representative native single-board and joined-board assemblies
before the phase is closed.

> **Next planned replacement:** [Phase 5.33: Wire System V2 + Unified CAD Selection](phase5.33-wire-system-v2.md) is the approved future architecture, including the no-migration cutover and new wire/selection contracts. The implementation described below is the current Phase 5 baseline, not the final 5.33 design.

## Architecture

The immutable ProjectDocument remains authoritative. The source KiCad import
is read-only. The graph in src/domain/electrical.ts is derived once per document
revision and shared by the viewport, Inspector and Problems. No Three.js object
owns electrical meaning, and no parallel netlist is serialized.

Nodes comprise individual KiCad footprint-pad instances, board-owned solder
holes and physical wires. Joining boards mechanically never connects their
copper. A wire crossing, occupying the same XYZ location, or visually passing
over a pad does not create an electrical edge. Edges come from actual pad-to-hole
lead attachments, the wire's soldered starting anchor and through-hole
transitions, and explicit user-authored solder junctions. An electrical junction
is validated against geometry before it contributes to any connection.

ProjectDocument.junctions is optional to preserve earlier schema-v1 files.
A solderedHole contact identifies its board, physical hole and wire. A
solderedTap identifies both conductors and the exact contact position.
These remain ordinary saved/undoable physical design edits. Invalid saved
junction geometry is diagnosed and ignored rather than used to infer a net.

## User-facing behavior

Selecting a wire highlights its connected conductors, pins and soldered holes.
KiCad net names use stable hashed colors; unassigned conductors retain a neutral
physical status until a unique net is established. A net contradiction reports
an electrical short rather than assigning an arbitrary color.

Virtual footprints now render for staged components outside a board's drilled
outline, including previews, using the same footprint frame as placed models;
their visibility is independent of showing the actual component geometry.
The viewport top-right provides a Perspective/Orthographic projection toggle,
independent of the View menu's camera directions (Top, Isometric, Bottom,
etc.). Projection changes preserve the current orbit target, camera direction
and approximate on-screen scale, including after zooming and resizing.
The preference is stored with per-device viewport settings, not the assembly
document. Top view retains its stable plan orientation in either projection. Show/Hide has independent Copper and
Solder layers: Copper affects visible rings, edge fingers and metallic rims
while preserving the drilled substrate and pointer hit targets; Solder
affects component fillets and wire terminals/taps without changing the
electrical graph or hiding wires/leads. Both layers default to visible and
old local view preferences are upgraded with these defaults.

The footprint display on either face uses thicker high-contrast contours,
dark-bordered pad outlines and larger pin/net labels to remain legible over
dense copper holes at normal zoom. Both existing independent footprint
visibility toggles and component visibility remain unchanged.

The Assembly Browser includes a **Nets** section sourced from every named
KiCad component-pin net, including nets with unplaced components. Each net
shows its pin count and remaining missing physical links or unresolved pad
locations. Expanding a net lists component pin references, and selecting a
net highlights the corresponding graph-connected physical pads and wires.
Net selection is transient and does not dirty the saved assembly.
The browser and Properties display local root-sheet names without their sole
leading slash (for example `/STEP` displays `STEP`). Hierarchical names
such as `/MotorDriver/STEP` are left intact. The formatter never alters
KiCad import values, persisted wire net IDs, net colour keys or connectivity.
Generated KiCad `unconnected-(...)` NC names are deliberately excluded
from routable nets, missing-connection reports and the browser without rewriting
the original KiCad source. Named genuine single-pin nets are still shown.

Clicking a net opens its Properties panel with pin and unresolved-link counts,
physical wire and short statistics, and a per-assembly editable display colour.
Overrides are validated hexadecimal colours, stored in optional
`ProjectDocument.netColors`, and fully undoable. Airwires remain red instead
of inheriting the individual net colour.

Clicking a specific net pin locates that pad on the 3D assembly with a temporary
four-second pulsing glow ring and core, drawn through geometry from the
appropriate physical board face (both faces for through-hole pads). The effect
is non-pickable and does not enter saved project data. For unplaced components
or missing footprint pad geometry, the Inspector selects the component but the
application reports that the physical pin cannot be located.

Airwires are vivid, screen-width red debugging lines rendered without depth
occlusion on either side of the boards, independent of the net-specific colors
of physical wires. When a net is selected in the Assembly Browser, only that
net's remaining airwires turn orange and animate as moving short dashes
(marching ants). Other nets remain solid red, and the animation does not
change the physical graph or create any saved document state. All airwires
remain unpickable.

Electrical airwires show the minimum set of straight display links between
disconnected groups of *placed* KiCad pins. They are never saved routes and can
be independently hidden via the Assembly visibility menu. Pins with missing
placements, footprints or through-hole attachments are reported separately,
since such pins do not have verified physical solder locations.

A selected wire's Inspector exposes net assignment, segment selection, bend
insertion/removal, constrained X/Y/Z segment movement and explicit solder tap
creation/removal. The first anchored segment stays fixed. Only physically valid
changes are committed, through-hole metadata is recalculated and already
authored solder junctions cannot be silently detached.

At a physical wire endpoint aligned with a board hole, Inspector can add a
solderedHole contact. Where two conductor centerlines meet, Inspector can add
an explicit solderedTap joining them. A new wire routed from a drilled hole can
join an existing wire as a soldered branch. The wire model does not yet support
starting a route directly from the middle of an existing free-standing
conductor, so this alternate initiation gesture is **not** claimed.

The existing Problems source continues to report physical collisions.
Electrical DRC adds independent errors/warnings for multiple KiCad nets in one
conductive group, disconnected net groups, invalid junctions, missing physical
pin attachments, and unknown manual wire net assignments. DRC is derived from
the same graph that drives visualization and airwires.

## Verification and native acceptance

Automated cases cover disconnected and shorted nets, non-connecting crossings,
explicit soldered hole/tap contacts, joined-board coordinates, edit geometry,
serializable documents, undo/redo, deletion of dependent junctions and
persistent viewport visibility settings.

Native acceptance still requires checking on the actual desktop application:
a single-board net completed by soldering both endpoints, independent crossed
wires only joining after a tap is authored, a deliberate SIGNAL-to-GND short,
joined-board routes across rotations, and reopening a saved physical assembly.
The three presentations, connected highlights, missing airwires and Problems
must agree after each edit, undo, redo, save and reopen.

Phase 6 KiCad source refresh and Phase 8 automatic routing must reuse this
document-derived graph and must not invent electrical connectivity from
geometric intersections or mechanical board joins.

## Contextual tool selection and local checks

- `W` operates on an existing selection only. With a selected component
  (including a footprint-only selection) or a group, it enters the existing
  Move edit transaction; with a selected physical wire, it enters wire editing.
  Nothing is created when no suitable object is selected.
- The Move command sits next to Wiring and is *pick-first*, even when another
  object is already selected. It arms a transient selector; clicking a component
  or the visible footprint chooses its parent component and begins the one
  existing Move transaction. Ctrl/Cmd-click can build an atomic group first,
  followed by a normal click on a selected member. Locked/unplaced group
  members prevent a partial Move transaction.
- Footprints on either visible board face have non-rendered hit surfaces over
  their KiCad body, not their extended legend margins. They share the same
  selection identity and movement gizmo as their parent component. Hiding
  component models does not hide the gizmo for a selected footprint.
- All Move edits use the existing single Accept/Discard checkmark flow. No
  second save stage or new serialized mode was introduced.

GitHub Actions are temporarily backed up as
`.github/workflows/verify.yml.bak` on this branch to conserve the available
quota. See [local verification](local-verification.md) for the offline
`npm run verify:local` runner and shareable test rundown.

## Net colour presets and hole-picking regression

Net Properties now offers ten conventional, named swatches (yellow, green,
blue, white, gray, purple, black, orange, red and brown), plus an automatic
colour control. The former free-form HEX picker and explanatory text are gone.
Swatches still use the existing net-colour override persistence and Undo/Redo.

Footprint-only selection remains available on both visible faces, but its
non-rendered selection mesh filters out raycasts over each KiCad pad (including
rotated and edge-touching pads). Physical board-hole hover and click events
therefore pass through the footprint selection surface. Wiring and component
gizmo drag start callbacks rely on the existing R3F event propagation and
native pointer-capture controller, without calling preventDefault inside
passive pointer handlers. Test these interactions in the desktop viewport;
automated raycast and palette tests cover their pure logic.
