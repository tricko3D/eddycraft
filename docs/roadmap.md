# ProtoCAD development roadmap

> **Canonical roadmap, updated 8 November 2026.** Phases 1–4 and the architecture consolidation are merged into `dev` and accepted by the project owner. Their feature scope is treated as complete. Phases 5–9 below describe **new work**, not a reopening of the validated Phase 4 refactor.
>
> Earlier 0.1–0.6 milestone numbers and Phase 4 draft/PR checkpoints have been superseded by this phase sequence. The older planning documents remain historical references, not active status reports.

## Current implementation baseline: Phases 1–4 complete

The accepted `dev` baseline includes:

- Native Tauri desktop workspace with a light-first 3D CAD interface, schematic and assembly tabs, project browser, Inspector, contextual actions, keyboard shortcuts, and save/open/undo/redo.
- Read-only KiCad project import through Rust/KiCad CLI, schematic SVG sheets, component/symbol selection mapping, footprint and pin/net metadata.
- KiCad 3D model preparation and reusable GLB caching, 3D model/footprint viewers, and footprint-accurate guides.
- Physical component placement, snapping, rotation, flipping, locking, group gizmos, staging, Place All, and collision-aware diagnostics.
- Board presets/custom board definitions, multiple boards, join/separate interactions, board assignments and cross-board manual wiring.
- 3D manual wire extrusion, bends/through-hole transitions, explicit board ownership, solder and lead visualization, incomplete/savable geometry.
- Assembly display styles, visibility controls, camera orientation and view-normal tools, unified editing sessions, and in-viewport loading feedback.
- Physical Problems diagnostics, application logging and automatically written recovery snapshots.

**Important distinction:** Imported KiCad nets and physical collision diagnostics do **not** yet constitute an authoritative electrical connectivity engine, electrical DRC or manufacturing validation. No autorouting, full-scene export, source-change review or account/event backend is claimed complete.

## Phase 5: Electrical intelligence

> **Implementation candidate in [PR #19](https://github.com/tricko3D/protocad/pull/19).** The physical graph, explicit solder junctions, Inspector wire editing, net display, airwires and electrical Problems are implemented on the Phase 5 branch. The shared graph is document-derived, not a separate persistent netlist. This phase is **not yet owner-accepted or merged**. See [Phase 5 implementation and native acceptance](phase5-electrical-intelligence.md) for tested scope and the remaining direct-from-free-wire branch-start limitation.

**Goal:** Represent the electrical meaning of the physical assembly in one authoritative graph, shared by visualization, diagnostics and later routing.

### Implement in order

1. **Physical connectivity graph.** Associate imported KiCad pins and nets with component pads, drilled holes, solder contacts, explicit wire endpoints, wire segments, junctions and board ownership. Crossing conductors are not automatically connected. Treat unassigned and partial geometry explicitly.
2. **Advanced manual wire editing.** Edit arbitrary existing segments, insert/remove bends, add explicit solder taps/branches, and preserve through-hole transitions and partial routes. Keep the document as source of truth rather than Three.js meshes.
3. **Net visualization.** Assign consistent colors to net-bound wires, highlight connected pins/holes/solder joints, and trace connections across joined boards.
4. **Airwires.** Show the electrically required but physically missing connections from the KiCad source without implying a route has already been constructed.
5. **Electrical diagnostics.** Detect shorts, disconnected pins/nets, conflicting assignments and invalid junctions; feed results into the existing Problems system. Keep physical collision diagnostics distinct from electrical faults.

**Already present:** KiCad pin/net metadata, physical wiring geometry and solder visualization, a Problems panel, physical collision checks, and multi-board ownership.

**Done when:** For representative single-board and joined-board projects, ProtoCAD can explain which KiCad connections exist, which are missing and which are electrically wrong. Graph, highlighting, airwires and DRC agree, and saved/reopened assemblies retain their meaning.

## Phase 5.33: Wire System V2 and Unified CAD Selection (planned)

> **Approved implementation plan, not yet implemented.** [Read the complete Phase 5.33 architecture, workflows, use cases and acceptance gates](phase5.33-wire-system-v2.md). This replaces the existing wiring runtime instead of layering patches onto it: no migration layer, no dual runtime. Scope includes render-only viewport board substrate, ephemeral scroll-wheel overlap selection, reliable pad selection/contextual W, anchored wire creation and connection, physical collision rules, 3D segment and height editing, pliers cutting, and wire grouping inside Nets. The current Phase 5 code remains the reference baseline until V2 is integrated.

## Phase 6: KiCad synchronization and recovery

**Goal:** Update the physical design when its source KiCad project changes, without silently discarding physical work.

### Implement in order

1. **Native source watching.** Detect changes to the project, schematics and relevant footprint/model inputs using the Rust boundary. Avoid duplicate or incomplete notifications during multi-file writes.
2. **Snapshot comparison.** Compare imported KiCad state with refreshed source using stable identifiers; classify added, deleted and modified components, pads, nets, footprints and sheets.
3. **Change review.** Show a human-readable, explicit accept/reject workflow before mutating the physical document. The KiCad project remains read-only.
4. **Safe application.** Preserve unaffected board assignments, placements, wires and history; surface conflicts where changed pad identities or geometry invalidate physical connections. Never silently reroute or delete user work.
5. **Recovery restoration.** Discover existing private recovery snapshots at startup, compare to saved projects where possible, and provide restore/discard decisions without overwriting the user's manually saved file.

**Already present:** Read-only KiCad import, stored source metadata, project save/load, history and atomic recovery snapshot writes.

**Done when:** A source-project edit produces a reviewable change set; accepting it updates the imported schematic while retaining unrelated physical work. A recovery snapshot can be restored after an interrupted session.

## Phase 7: Assembly export and distribution

**Goal:** Produce portable complete physical assemblies and distributable native builds.

### Implement in order

1. **Full-scene GLB export.** Assemble boards, placed components, cached models, wire insulation, leads and solder in correct world-space millimetre transforms.
2. **Scene organization.** Preserve useful names, separate objects and materials for editing and inspection in Blender; distinguish boards, parts, wires and solder.
3. **Optional OBJ export.** Add only after the primary GLB path is verified, documenting format limitations. Exact STEP assembly export remains a separate longer-term goal.
4. **Large-assembly optimization.** Profile and improve loading, viewport interaction, model reuse and export for realistic assemblies without sacrificing document correctness.
5. **Release packaging.** Finalize and validate native Windows installers and macOS distributables, with platform-specific prerequisites and signing/distribution work as applicable.

**Already present:** Native build scripts and desktop infrastructure, individual KiCad-to-GLB conversion/cache, physically transformed viewport geometry and materials.

**Done when:** Exported GLBs can be opened in Blender with correct scale, placement, orientation, named hierarchy and material separation, and native application builds are distributable.

## Phase 8: Conventional automatic routing

**Goal:** Build a deterministic, non-AI autorouter as a usable product feature and a measurable baseline for later research.

### Implement in order

1. **Routing graph.** Derive candidates from real board holes, board transforms, valid transitions, component pin/footprint locations and the Phase 5 electrical connectivity graph.
2. **Geometric constraints.** Respect substrates, wire gauge/height, occupied holes, existing wires, component obstacles, copper contacts and clearances. Support both board faces and explicit through-hole transitions.
3. **Multi-board routes.** Use actual world-space offsets, orientations and joined-board geometry for connections spanning multiple physical boards.
4. **Route planning and costs.** Implement deterministic search with configurable costs for length, bends, height changes, crossings/stacking, solder contacts and board transitions.
5. **Interactive review.** Preview proposals before committing; support accept/discard, manual adjustments, undo and preserving manually placed wires.
6. **Partial solutions and validation.** Save valid partial routes when full routing is impossible. Explain unresolved nets and run the same Phase 5 connectivity/DRC checks after a proposal.

**Already present:** Manual wire geometry, board/hole/world transforms, component placement and physical collision infrastructure. The Phase 5 electrical graph is the required new foundation.

**Done when:** ProtoCAD can propose physically plausible, electrically valid connections for a placed KiCad assembly without using AI, including across joined boards, and users can inspect and edit the result.

## Phase 9: Routing intelligence infrastructure

**Goal:** Prepare ProtoCAD to collect useful real-world routing decisions transparently and produce a controlled research dataset. This is the **final planned ProtoCAD application phase**.

### Implement in order

1. **Free accounts.** Add authentication and account lifecycle for the planned free product. No separate paid/private product or cloud-backup requirement is part of this phase.
2. **Versioned event contract.** Describe routing decisions, edits, refusals and surrounding physical context using stable project/session identifiers and explicit schema versions; capture only the data necessary for research.
3. **Local event queue.** Reliably buffer events locally and synchronize to a private backend with retry, ordering/idempotency and failure handling.
4. **Private ingestion.** Validate, deduplicate, retain and version incoming events and derived datasets without mixing raw events with the authoritative user project file.
5. **Transparency and controls.** Clearly disclose collected data and research purpose, provide appropriate user controls, and define retention/deletion and access policies. Treat pseudonymous IDs and design-derived events as potentially personal or sensitive where applicable.
6. **Training-data preparation.** Build reproducible dataset filters, quality checks, exports and evaluation splits for comparison with the conventional Phase 8 router.

**Already present:** Local project document and manual routing interactions. Accounts, telemetry transport, dataset storage and backend are not implemented.

**Done when:** The application can reliably and transparently collect well-defined routing-decision data and build a reproducible private dataset. Users retain ownership of their designs; the collected dataset is controlled separately under disclosed terms.

## After Phase 9: Separate open-source AI routing research

The neural/AI routing engine is a **separate project**, not a hidden prerequisite for Phases 5–9. Its source code will be open-sourced whether the research succeeds or fails. The user-contributed routing-event dataset remains private and is **not** included in that open-source release. Compare AI-generated proposals against the deterministic Phase 8 baseline using measurable correctness, route quality and runtime metrics.

## Delivery order and design constraints

**Agreed sequence: Phase 5 → Phase 6 → Phase 7 → Phase 8 → Phase 9 → separate AI research.**

Phases 6 and 7 can be engineered independently after the Phase 5 foundation, but the agreed roadmap order remains unchanged. Each phase should integrate into the existing domain document and editing architecture. Do not introduce a parallel representation of nets, boards or physical wiring.

Phase status follows product-owner acceptance; source code or a green frontend build alone is not proof of native/manufacturing correctness. Phase 5 DRC is essential before treating a generated electrical assembly as validated. Legacy planning details are available in Git history and the archived planning documents.
