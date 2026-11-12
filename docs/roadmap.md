# ProtoCAD development roadmap

> **Canonical roadmap, updated 12 November 2026.** Phases 1–5, including Wire System V2 (5.33), are merged into `dev` and accepted by the project owner. Autorouting is owner-declared complete. The remaining major application work is Phase 9 (3D conversion, export and distribution) and Phase 10 (Simple Build Guide). Accounts, licensing and training-data infrastructure are deferred to a later date and are not prerequisites for completing this scope. Phase 6's documented acceptance/gaps remain to be reconciled.
>
> Earlier 0.1–0.6 milestone numbers and Phase 4 draft/PR checkpoints have been superseded by this phase sequence. The older planning documents remain historical references, not active status reports.

## Current implementation baseline: Phases 1–5 complete

The accepted `dev` baseline includes:

- Native Tauri desktop workspace with a light-first 3D CAD interface, schematic and assembly tabs, project browser, Inspector, contextual actions, keyboard shortcuts, and save/open/undo/redo.
- Read-only KiCad project import through Rust/KiCad CLI, schematic SVG sheets, component/symbol selection mapping, footprint and pin/net metadata.
- KiCad 3D model preparation and reusable GLB caching, 3D model/footprint viewers, and footprint-accurate guides.
- Physical component placement, snapping, rotation, flipping, locking, group gizmos, staging, Place All, and collision-aware diagnostics.
- Board presets/custom board definitions, multiple boards, join/separate interactions, board assignments and cross-board manual wiring.
- 3D manual wire extrusion, bends/through-hole transitions, explicit board ownership, solder and lead visualization, incomplete/savable geometry.
- Assembly display styles, visibility controls, camera orientation and view-normal tools, unified editing sessions, and in-viewport loading feedback.
- Physical Problems diagnostics, application logging and automatically written recovery snapshots.

**Important distinction:** Phase 5's electrical connectivity graph, net visualization, airwires and electrical diagnostics are accepted. They are not a claim of manufacturing certification. Autorouting is now owner-declared complete. Full-scene export and the Simple Build Guide remain in the active scope; source-change review acceptance retains its documented status below. The account/event backend is deferred.

## Phase 5: Electrical intelligence

> **Completed and owner-accepted on `dev`, 10 November 2026.** Includes the authoritative electrical graph, hole-based manual wiring, inferred nets, airwires, electrical Problems and Phase 5.33 Wire System V2. Earlier Phase 5 PRs are historical. Advanced free-standing wire-to-wire solder junctions remain deferred.

**Goal:** Represent the electrical meaning of the physical assembly in one authoritative graph, shared by visualization, diagnostics and later routing.

### Implement in order

1. **Physical connectivity graph.** Associate imported KiCad pins and nets with component pads, drilled holes, solder contacts, explicit wire endpoints, wire segments, junctions and board ownership. Crossing conductors are not automatically connected. Treat unassigned and partial geometry explicitly.
2. **Advanced manual wire editing.** Edit arbitrary existing segments, insert/remove bends, allow one wire per drilled hole per board face, and preserve valid hole anchors and incomplete routes. Free-standing wire-to-wire solder junctions are deferred. Keep the document as source of truth rather than Three.js meshes.
3. **Net visualization.** Assign consistent colors to net-bound wires, highlight connected pins/holes/solder joints, and trace connections across joined boards.
4. **Airwires.** Show the electrically required but physically missing connections from the KiCad source without implying a route has already been constructed.
5. **Electrical diagnostics.** Detect shorts, disconnected pins/nets, conflicting assignments and invalid junctions; feed results into the existing Problems system. Keep physical collision diagnostics distinct from electrical faults.

**Already present:** KiCad pin/net metadata, physical wiring geometry and solder visualization, a Problems panel, physical collision checks, and multi-board ownership.

**Done when:** For representative single-board and joined-board projects, ProtoCAD can explain which KiCad connections exist, which are missing and which are electrically wrong. Graph, highlighting, airwires and DRC agree, and saved/reopened assemblies retain their meaning.

## Phase 5.33: Wire System V2 and Unified CAD Selection (consolidated into Phase 5)

> [Wire System V2 architecture and accepted implementation](phase5.33-wire-system-v2.md). Implemented and accepted within Phase 5 on `dev`.

## Phase 6: KiCad synchronization and recovery

> **In progress on [phase6-kicad-sync](https://github.com/tricko3D/protocad/tree/phase6-kicad-sync).** [Architecture, implemented checkpoint, native acceptance and known gaps](phase6-kicad-sync.md). First pass covers detection, comparison, review, guarded application and private recovery restoration. Native tests and product-owner acceptance are still pending.

**Goal:** Update the physical design when its source KiCad project changes, without silently discarding physical work.

### Implement in order

1. **Native source watching.** Detect changes to the project, schematics and relevant footprint/model inputs using the Rust boundary. Avoid duplicate or incomplete notifications during multi-file writes.
2. **Snapshot comparison.** Compare imported KiCad state with refreshed source using stable identifiers; classify added, deleted and modified components, pads, nets, footprints and sheets.
3. **Change review.** Show a human-readable, explicit accept/reject workflow before mutating the physical document. The KiCad project remains read-only.
4. **Safe application.** Preserve unaffected board assignments, placements, wires and history; surface conflicts where changed pad identities or geometry invalidate physical connections. Never silently reroute or delete user work.
5. **Recovery restoration.** Discover existing private recovery snapshots at startup, compare to saved projects where possible, and provide restore/discard decisions without overwriting the user's manually saved file.

**Already present:** Read-only KiCad import, stored source metadata, project save/load, history and atomic recovery snapshot writes.

**Done when:** A source-project edit produces a reviewable change set; accepting it updates the imported schematic while retaining unrelated physical work. A recovery snapshot can be restored after an interrupted session.

## Phase 8: Conventional automatic routing

> **Owner-declared complete, 12 November 2026.** Earlier implementation documents also refer to autorouting as Phase 7. The scope below is retained as the completed feature's reference.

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

## Phase 9: 3D conversion, assembly export and distribution

**Goal:** Produce portable complete physical assemblies and distributable native builds.

### Implement in order

1. **STEP/3D-model conversion finalization.** Finish and validate the existing KiCad model conversion and reusable GLB cache pipeline.
2. **Full-scene GLB export.** Assemble boards, placed components, cached models, wire insulation, leads and solder in correct world-space millimetre transforms.
3. **Scene organization.** Preserve useful names, separate objects and materials for editing and inspection in Blender; distinguish boards, parts, wires and solder.
4. **Optional OBJ export.** Add only after the primary GLB path is verified, documenting format limitations. Exact STEP assembly export remains a separate longer-term goal.
5. **Large-assembly optimization.** Profile and improve loading, viewport interaction, model reuse and export for realistic assemblies without sacrificing document correctness.
6. **Release packaging.** Finalize and validate native Windows installers and macOS distributables, with platform-specific prerequisites and signing/distribution work as applicable.

**Already present:** Native build scripts and desktop infrastructure, individual KiCad-to-GLB conversion/cache, physically transformed viewport geometry and materials.

**Done when:** Exported GLBs can be opened in Blender with correct scale, placement, orientation, named hierarchy and material separation, and native application builds are distributable.

## Phase 10: Simple Build Guide

**Goal:** Turn the physical assembly into a practical, easy-to-follow construction experience, with millimetre-accurate placement guidance.

### Implement in order

1. **Component placement guide.** Walk through the physical board orientation and component positions, one part at a time, using the existing 3D scene.
2. **True-scale placement mask.** Generate a printable 1:1 template in physical millimetres, aligned with the selected perfboard's holes and component positions; include a scale-verification mark and printer scaling guidance.
3. **Hierarchical wire order.** Derive a sensible assembly order from electrical connectivity, with initial anchors/branches and dependencies, rather than an arbitrary component or wire list.
4. **Wire-by-wire 3D guide.** Show each wire's ends, bends, face and solder locations in the real assembly, one wire at a time. Keep geometry faithful and interactions simple; special animations are not required.
5. **Progress and verification.** Let the builder advance through placed parts and conductors, with visibility of already completed work and the next operation.

**Already present:** Physical 3D component and wire geometry, boards in real millimetres, electrical connectivity and project document.

**Done when:** A user can print a verified 1:1 component placement mask and build a saved project component by component and wire by wire using the 3D guide.

## Deferred: Accounts, licensing and routing intelligence infrastructure

**Goal:** Prepare ProtoCAD to collect useful real-world routing decisions transparently and produce a controlled research dataset. This work is postponed to a later date, outside the current major-completion scope. The previously discussed trial/licensing model remains deferred with it.

### Implement in order

1. **Accounts.** Add authentication and account lifecycle as needed for the product's licensing or research choices, with clear device/user controls.
2. **Versioned event contract.** Describe routing decisions, edits, refusals and surrounding physical context using stable project/session identifiers and explicit schema versions; capture only the data necessary for research.
3. **Local event queue.** Reliably buffer events locally and synchronize to a private backend with retry, ordering/idempotency and failure handling.
4. **Private ingestion.** Validate, deduplicate, retain and version incoming events and derived datasets without mixing raw events with the authoritative user project file.
5. **Transparency and controls.** Clearly disclose collected data and research purpose, provide appropriate user controls, and define retention/deletion and access policies. Treat pseudonymous IDs and design-derived events as potentially personal or sensitive where applicable.
6. **Training-data preparation.** Build reproducible dataset filters, quality checks, exports and evaluation splits for comparison with the conventional Phase 8 router.

**Already present:** Local project document and manual routing interactions. Accounts, telemetry transport, dataset storage and backend are not implemented.

**Done when:** The application can reliably and transparently collect well-defined routing-decision data and build a reproducible private dataset. Users retain ownership of their designs; the collected dataset is controlled separately under disclosed terms.

## Later: Separate open-source AI routing research

The neural/AI routing engine is a **separate project**, not a hidden prerequisite for Phases 5–10. Its source code will be open-sourced whether the research succeeds or fails. The user-contributed routing-event dataset remains private and is **not** included in that open-source release. Compare AI-generated proposals against the deterministic Phase 8 baseline using measurable correctness, route quality and runtime metrics.

## Delivery order and design constraints

**Active remaining sequence: Phase 9 (3D conversion, export and distribution) → Phase 10 (Simple Build Guide). Autorouting is complete. Accounts, licensing, data infrastructure and separate AI research are deferred.**

The old Phase 7 export/distribution scope is now consolidated into Phase 9. Known Phase 6 gaps retain their documented status and do not imply a new numbered phase. Each phase should integrate into the existing domain document and editing architecture. Do not introduce a parallel representation of nets, boards or physical wiring.

Phase status follows product-owner acceptance; source code or a green frontend build alone is not proof of native/manufacturing correctness. Phase 5 DRC is essential before treating a generated electrical assembly as validated. Legacy planning details are available in Git history and the archived planning documents.
