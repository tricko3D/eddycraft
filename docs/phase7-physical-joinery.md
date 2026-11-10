# Phase 7 physical connection techniques

Status: feature branch, pending native build and real perfboard validation.

## Preferred construction order

RoutingManager displays three draggable techniques, with accessibility-friendly
Up/Down keyboard reordering. Default order and estimated relative manual build
difficulty are:

| Priority | Technique | Difficulty |
| --- | --- | --- |
| 1 | Straight bare wire | 1/5 |
| 2 | Adjacent-pad solder bridge | 2/5 |
| 3 | Shared solder joint | 3/5 |

The ranking is user-configurable and stored as a device routing preference.
Rust receives that same order and considers construction methods in that
order when generating each connection. In candidate scoring, electrical
completeness remains paramount. Route length, elevations and other physical
costs remain relevant.

## Physical construction rules

**Bare wire:** A single exposed conductor with soldered endpoints. The initial
generator produces straight north/south/east/west runs elevated above the
board face, with the same normal conductor collision restrictions. It does
not yet create intermediate solder taps or multi-branch buses. No diagonals.

**Adjacent-pad solder bridge:** The final portion of an insulated route can
terminate at one free neighbouring pad. A surface solder bridge connects
that neighbouring pad to the target hole. The bridge is explicit in persisted
wire data (`solderBridgeStart`), electrical connectivity, 3D rendering and
collision validation. Only one pitch along north, south, east or west is
permitted. A center pad may join all four neighbours, five connected pads
in a cross, assuming clearance and net compatibility. Diagonals are forbidden.
The solver checks occupied pin pads against the requested net to avoid
bridging unrelated circuits.

**Shared solder joint:** A pad may accept up to four independent routed
cables, with at most one incoming cable on each cardinal side.
The limitation is **pad solder attachment**, not physical throughput of
four conductors through the drilled hole. Local contact inside the solder
collar is intentional, while unrelated wire intersections remain collisions.

## Electrical model

Solder-bridge starts are explicit electrically soldered sites. They join the
route wire to both the adjacent pad and the destination pad, rather than
relying on visually touching conductors. A candidate that shorts different
KiCad nets fails the existing editor electrical safety validation.

## Regression coverage and remaining work

- Native tests: cardinal bare wire, full five-pad cross, fifth cable rejected,
  diagonal bridge rejected.
- Editor tests: cross connectivity, cross capacity, diagonal bridge rejected.
- Routing contract tests: default order, reordered list, native request payload.
- Still requires actual `cargo test`, `npm test`, `npm run typecheck`,
  `npm run build` and Windows/macOS manual route verification. The GitHub
  connector does not run those commands.

Known V1 limits: bare-wire routing is point-to-point rather than a branching
power bus; bridge shapes are represented as a short wire segment with solder
rendering; several connected existing-route intermediate segments are not
automatically selected as separate net branch destinations. These are future
upgrades, not implicitly solved by the three methods.
