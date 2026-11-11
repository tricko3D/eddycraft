# Matched through-hole pin tails in assembled models

Imported GLB pin tails can extend past the board and falsely block a wire from
terminating on its own contact. The assembly now represents matched pins as
trimmed halfway into the owning board, leaving the generated lead/solder
visualization to represent the through-hole connection.

Eligibility comes from `componentLeadAttachments`, including the actual pad
instance, drilled-hole fit, placement side and board assignment. A local column
centred on each eligible footprint pad is cut only beyond half substrate depth.
SMD, NPTH, incompatible and off-board pads receive no cut. A whole mesh is never
exempted: triangle clipping supports GLBs that combine body and several pins.
Materials, vertex attributes and original cached source geometry are preserved.
Standalone model previews continue to show the original imported model.

Rendering and collision preparation share a cached derived model, keyed by
source record, footprint and trim columns. Board/component translation and
rotation reuse it. A combined mesh's obstacle envelope is split around the cut
columns before applying wire clearance, instead of filling those holes again
with a single AABB. The native router receives those same prepared obstacle
pieces. Neither mesh overlap nor trimming creates an electrical connection.

The existing pin/hole electrical graph, terminal anchors, board penetration,
wire clearance and joint-capacity rules remain authoritative. No blanket
component collision exemption or inferred net connection was introduced.

Validation: 490 frontend tests, 16 routing-core tests and 11 script tests pass;
TypeScript checking and Vite production build pass. The compact saved terminal
case is tested with a synthetic loaded J2 pin model. The owner's exact GLBs and
a native Windows viewport were not available for desktop validation. Full
routing of the compact fixture within two levels has not been established.
