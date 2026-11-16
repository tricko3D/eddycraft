# Phase 9: Implementation Plan

**Branch:** p9, created directly from dev at a0afd12454f9d083e64deeb7d8930da7f4982b8b.
**Source of truth:** [requirements.md](./requirements.md), all 19 sections and 217 requirements.
**Status:** Implementation in progress. The current checkpoint and dated corrections below supersede historical milestone notes.
**Scope:** Implement Phase 9 on p9, using dev's existing CAD code. Do not use the previous Phase 9 implementation as a reference or dependency. Do not merge into dev until the feature and verification gates pass.

This is an **implementation plan**, not a metaplan. The ordering follows architectural dependencies. Each milestone produces a coherent, verifiable part of the eventual feature, not disconnected animations.

## 1. Product contract

Build Guide is the normal Protobo CAD workspace displaying a **physical construction state** and an animation of the current operation. The immutable design already contains the final intended construction. The guide must not confuse this final design with the state of the physical board at an earlier point in assembly.

The guide starts with terms and a visual design review, including a Sharpie reference mark. It then moves to a physically empty board plus that mark, adds components and wires in a dependency-respecting order, and finally displays exactly the completed assembly.

The same design must drive the plan, dimensions, geometry, animation, descriptive labels, printed placement mask and design-change detection. There is **one design**, **one build plan**, **one build record**, and **one shared rendering system**.

### Non-negotiable invariants

1. Source design data never changes because an instructional animation plays.
2. A guide action never invents conductor length, exposed spans, wire thickness, endpoint, bend or component location.
3. A task is not completed by opening it, scrubbing its animation, or navigating past it.
4. Playback renders only the physical effects of the sequence prefix before the current operation, plus its animation. Completion controls confirmation shading, not historical visibility.
5. The final completed physical scene matches the source design geometry and material choices.
6. The preparation scene contains only the wire currently being prepared, not the complete board.
7. The review is explicitly a review of the final CAD design and does **not** imply that anything has been installed.
8. Every shared-hole solder action is blocked until all required pins and wires are physically present.
9. No review hazard is described without identifying its real objects and exact location.
10. The existing Protobo header, ribbon, browser panel, inspector, camera, viewport and material system remain the interface.
11. No special guide geometry substitutes for existing CAD geometry when the renderer can display it.
12. No claims of correctness are made without corresponding tests and native visual checks.

## 2. What dev already provides

The following inventory was checked against **dev**, not the former Phase 9 branch.

| Existing dev system | Location | Use in Phase 9 |
| --- | --- | --- |
| Project and saved physical design | src/domain/document.ts | Boards, KiCad data, placements, physical wires, junctions, validation |
| Physical wire source | src/wiring/model/wire.ts | Actual points, diameter, anchors, exposed intervals, bare-wire construction |
| Persisted stripping operations | src/wiring/engine/stripping.ts | Authoritative exposedSegments and per-segment stripped intervals |
| CAD copper tips and sleeve limits | src/wiring/engine/wire-appearance.ts | Shared renderer geometry and default stripping source when the wire has no saved Strip-tool sections |
| Complete conductor and sleeve meshes | src/viewport/wire-tube-clean.ts | Reuse buildCleanWireTube for original materials, copper cores, insulation and caps |
| Board-leg interpretation | terminalLeadLayout in src/viewport/wire-tube-clean.ts | Classify trivial hole-entry legs without altering actual wire geometry |
| Board views | src/viewport/BoardsScene.tsx and Board.tsx | Same boards, outlines, copper, holes and materials |
| Normal wire renderer | src/viewport/Wires.tsx | Reuse/refactor presentational body; do not build an unrelated wire renderer |
| Component renderer | src/viewport/PlacedComponents.tsx and PhysicalComponent.tsx | Existing model assets, transforms, pads, footprints and material styles |
| Component pad/hole attachments | src/domain/component-leads.ts, src/domain/physical-placement.ts | Pin alignment, insertion coordinates and solder site identity |
| Existing solder appearance | src/viewport/ComponentSolder.tsx | Reuse fillet, lead and metal material; make solder visibility operation-dependent |
| Existing twisted-wire appearance | src/viewport/SharedWireTwists.tsx | Reuse shared-hole coil geometry, reveal only when twist is completed |
| Electrical identification | src/domain/electrical.ts and kicad-nets.ts | Stable wire/net/pin references and display colours |
| Collision/access analysis | src/wiring/editor/component-obstacles.ts, src/domain/mesh-collisions.ts | Geometry-backed risk findings, with uncertainty surfaced |
| Native CAD viewport and camera | src/viewport/Workspace3D.tsx | Single Canvas, lighting, orbit, pan, projections, view-side controls |
| CAD application frame and panels | src/app/App.tsx, AssemblyViewControls.tsx | Integrate guide mode without replacing chrome |
| Project persistence, history | src/app/store.ts and src/domain/document.ts | Save/resume, design revision detection, undo integration |
| Existing local verification | package.json and docs/local-verification.md | TypeScript, Vitest, frontend build, Rust verification where relevant |

**Existing-code constraints that matter:** Workspace3D, Wires, PlacedComponents and BoardsScene currently read much of their content from the editor store. ComponentSolder currently renders solder for placed through-hole pins automatically. SharedWireTwists renders coils as soon as shared wire ends exist. These assumptions are correct enough for the finished CAD editor but **wrong for a progressive physical assembly**.

Phase 9 should first extract or parameterise the existing presentational primitives so the same renderers can accept an explicit read-only **build projection**, while maintaining editor behaviour unchanged. Merely hiding future objects over the finished scene is not a sound foundation.

## 3. Architecture and ownership boundaries

Four separate pure or deterministic domains, plus a thin UI adapter.

### A. DesignSource, immutable original

Input is the canonical ProjectDocument. DesignSource exposes existing board and component records, wire geometry, exact exposedIntervals, existing junctions, electrical graph, material lookups and stable IDs. It also provides a canonical design fingerprint that excludes guide progress and ephemeral editor or view state.

Do not create a second persisted copy of each wire or each component. Do not run electrical net discovery against a filtered subset of installed wires: derive wire colours and connection labels from the **full immutable original**, even when rendering an incomplete physical board.

### B. BuildPlan, deterministic action graph

The planner is a **pure function** of DesignSource and confirmed access-review findings. It emits ordered major tasks, substeps and dependency edges.

Proposed shapes, not existing dev APIs:

- BuildTask: stable id; kind = component or wire (plus top-level preparation/review/inspection phases); label; source object id; ordered substep IDs.
- BuildOperation: stable id; parent task id; kind; input references (component, wire, board, hole, end); required prior operation IDs; physical effect; animation descriptor.
- BuildJoint: stable key = board ID + drilled-hole coordinates + physical face; participating component leads and wire ends; remaining required operations; possible twist operation; eligible solder operation.
- AccessFinding: stable ID; exact involved wire/component IDs; nearest real location; reason, severity or uncertainty; response and insertion-order consequence.

Each operation belongs to **one** visible major task. A shared-hole event may depend on several tasks, but it is displayed as a substep under the task that makes that physical action possible. Do not make a second confusing "wires 28, 41, 48" major task.

The planner must be deterministic: same design, findings and choices produce the same IDs and order. Missing geometry or unsupported contact never triggers invented facts; it produces a clear unresolved finding.

### C. BuildSession, durable physical record

Persist one optional, versioned Build Guide record in ProjectDocument, with validation and migration for old projects. Keep all existing projects valid.

Store: design fingerprint, accepted terms, board-reference marks, reviewed findings/answers, stable operation completion IDs, active task/substep, stage, and any explicit user decisions needed for ambiguous source data.

**Completion is independent from navigation or animation time.** A user may inspect step 17 without having physically installed step 4. The build ledger must not silently mark any skipped operation as done. Completion is a freely editable checklist. Dependencies determine the planned instruction order, not permission to navigate or check an item.

Starting or resuming a session preserves the original design. A design change triggers a comparison of changed IDs/geometries and invalidates affected operations rather than erasing all progress. Avoid false change warnings when the user merely updates Build Guide progress.

### D. BuildProjection, derived physical scene

A pure function derives the actual constructed scene **from the BuildSession completion ledger and the immutable source**:

- installedComponentIds
- installedWireIds
- completedTwistJointIds
- completedSolderJointIds
- referenceMarkBoardIds
- temporary preview descriptor for the selected operation
- visible board set and camera focus bounds

This projection is **not** the entire source document. It may be represented as filtered views of its original object references, but must not duplicate or mutate their geometry. Incomplete build states cannot inherit automatic solder, automatic twists or future wires from the final CAD scene.

Instructional scenes are derived from the canonical operation prefix. The current item is a temporary animation; subsequent operations include its physical result regardless of its checkbox. Confirmation only changes shading. Backward navigation hides future geometry without changing the ledger. Ledger-only projection is reserved for inspection without a playback cursor.

### E. AnimationEvaluator and CAD adapters

Each operation's animation has a declared duration and a pure evaluation at normalised time t from 0 to 1. It produces a temporary visual transform or presentation state against the **same source objects**.

A single timeline, driven by Play/Pause, scrub and Replay, controls every operation. There are no independent component-local self-looping clocks and no remount-to-restart hack.

The render adapter uses existing native component, board, wire, solder and twist geometry. It receives BuildProjection and animation frame data. It does not contain ordering logic, source-data guessing, progress mutations or dependency decisions.

## 4. Build graph and physical operation order

### Guide phases

1. **Terms:** accept disclaimer, unlock Continue. No construction effects.
2. **Reference and review:** show the full saved design as a review only; use normal visibility controls; animate an ink reference dot on each board's component-side forward corner.
3. **Access review:** inspect individual, addressable findings with exact wire/component references, overlays and camera focus. Confirm if wire insertion before a component is required.
4. **Assembly:** show an otherwise empty physical board (plus reference dot). Complete physical operations in dependency order, building up objects.
5. **Final inspection:** inspect solder, continuity and completed physical objects; export placement PDF and save.

### Default ordering and exceptions

The initial guide supports bottom-side wiring and underside wire soldering. Surface other wire faces as outside the current guide scope. Top-mounted component pins in the target project solder from the underside. Preserve original face information for future support. Use solder alone for adjacent-pad bridges without changing the design. Install the required pin and routed-wire contacts before the bridge operation. The bridge animation owns its pad-tinning phases and final join; do not add generic prerequisite solder operations that pre-complete those pads. Existing solder on a pad shared with a preceding bridge remains visible.

Components are normally scheduled before wires. An early wire is moved **only** when a confirmed physical access dependency requires installing it before a named obstructing component. A conservative bounding-box overlap is a **finding for review**, not an automatic, certain obstruction.

For each component, its visible task owns alignment, pin insertion, board flip and solder substeps where joints are ready. For each wire, its visible task owns cut, strip, insulation mark, meaningful bends, insertion and relevant twist/solder work.

Dependencies form a directed acyclic graph, not a flat list constructed and reordered afterward. Distinct wire tasks can share solder-hole dependencies without being merged into a single visible task.

Solder eligibility requires **all relevant component pins and wire ends to be inserted**, plus required twists performed. Where a later wire must enter the hole, soldering is deferred to the latest prerequisite owner's substeps. A flip can be shared within a task, but a hole is soldered once per physical joint.

Use the editor’s shared-wire-end detection for underside twist sites. For a shared end bundle, prepare member wires individually; schedule twisting when all required ends are available and before the physical step that fixes the bundle into its final shared-hole placement, then solder only when all contacts are present. If the physical geometry requires another order, surface it as a documented access decision, not an invented automatic rearrangement.

### Hierarchy and navigation example

Major task: **Place U1, ESP32**

- Align with holes and reference dot
- Insert actual pins into holes
- Flip board to solder face
- Solder pin 1, if this hole is ready
- Solder pin 2, if this hole is ready
- Further solder substeps, each individually shown; shared joints may be deferred

Major task: **ESP32 GND to TMC2209 GND**

- Cut exactly the source modelled length
- Strip the saved sections, or the visible CAD copper when no sections were saved
- Mark insulation close to the start
- Bend A, then meaningful bend B, etc.
- Twist the prepared ends together before inserting a shared bundle
- Insert the source route into actual board holes when no shared-end twist is needed
- Solder only eligible joints

The sidebar contains these **two major task rows**. Substeps and central arrows live under the existing viewport. There is no substep list in the sidebar.

## 5. Source fidelity: wire dimensions, stripping and bends

This is a foundation milestone and must pass automated invariants **before** wire animation work.

### Exact persisted data

PhysicalWire provides points (a 3D polyline), diameterMm, start/end anchors, construction and optional exposedIntervals indexed by segment. Use src/wiring/engine/stripping.ts to resolve persisted exposed intervals. The physical cut length displayed by the guide is the **sum of the source polyline segment lengths**. No automatic 3 mm/5 mm tails, no guessed stripping interval and no unexplained bend allowance.

Saved Strip-tool intervals take precedence. For an insulated wire with no saved intervals, use the complement of the existing CAD tube's insulation ranges, including the terminal leads and sleeve setbacks. The guide and editor share the geometry calculation. Bare conductors have no stripping operation. If saved intervals leave a required contact insulated, surface that in review without adding material assumptions.

### Straighten / reconstruct without new design data

Derive a cumulative length coordinate along the source wire (0 to total modelled length). Map each persisted segment-based exposed interval into that cumulative coordinate. This is a **lossless source-to-instruction mapping**, not a new save format.

Use that coordinate for cutting, stripping, insulation marking and bend dimensions. Present a straight conductor during cut/strip/mark. During bending, apply the actual ordered source turns to this conductor, retaining all real segment lengths and previous bends. At the final frame the resulting wire points and exposed intervals must agree with the original source within defined geometric tolerance.

Only the **instruction actions** ignore trivial terminal hole-entry bends. Detect them from source endpoint anchors, board-face direction and existing terminalLeadLayout logic, not simply because they are 90 degrees. The final physical wire still contains every terminal segment.

When the first segment is a terminal leg, the reference end must be interpreted consistently, and the cumulative distance from that same end must remain correct after suppressing a terminal-bend instruction.

### Marking insulation, not copper

Find a valid short segment of **actual insulating sleeve** near the designated start, after any exposed initial portion. Animate the Sharpie applying an ink mark onto that sleeve surface. Preserve the mark through bends. Never place a ball at the copper endpoint.

Bare-wire construction, or a wire with no suitable insulated portion, cannot support a Sharpie mark on insulation. This case must be handled explicitly as a documented exception, not by painting copper or inventing insulation.

### Wire and net names

Use the full original electrical graph and KiCad component/pad references. Describe an exact direct connection only when the wire's actual endpoint is at the corresponding component lead/hole. If a wire merely belongs to a wider common net or bus, label its actual endpoints and net membership accurately. Never invent a direct ESP32-to-driver connection from same-net membership alone. Show descriptive names even in review and early-insertion exception text.

## 6. Native renderer integration contract

**Do not implement another application frame or a second Canvas.**

- App.tsx retains Header, CommandStrip, work-area, browser, inspector, document tabs, AssemblyViewControls and the same Workspace3D instance.
- Introduce Build Guide as a workspace mode/tab, with guide task contents placed in existing panel regions.
- Add a narrow, explicit **read-only presentation input** to Workspace3D or a render-data adapter. Continue using its lighting, camera presets, OrbitControls, grid, board geometry and current theme.
- Wires.tsx, PlacedComponents.tsx and BoardsScene.tsx currently read canonical editor data through useEditor; extract the shared visual logic or allow an injected design/projection without changing regular editor interaction.
- Respect user-controlled layer visibility during design review. During an isolated preparation stage, deliberately show only the current wire; do not erase the user's saved CAD layer preferences.
- Disable drag/edit/pick gestures in guide mode without making components green or transparent. Material appearance remains the user's original design look.
- Give the same renderer an **explicit solder-completion mask** so component solder does not appear before the corresponding operation is completed.
- Give the same renderer an **explicit completed-twist mask** so shared-wire twists do not appear until performed.
- Keep existing wire colours from projectNetColor of the **full source graph**, not from the partial built set.
- Keep dimensions and crosshairs as lightweight non-interactive guide overlays in actual board coordinates. Do not use HTML pin-label clouds.
- For board-flip animation, rotate the entire **physically assembled group** including board, previously installed objects and reference dot. Do not confuse rotating the user's camera with the board physically flipping.
- Native camera control wins after an intentional initial target focus. Substep changes must not constantly reset orbit or zoom.

## 7. Animation definitions and minimum proof for each

| Operation | Source and animation | Required end state |
| --- | --- | --- |
| Board reference mark | Board local corner, component-face/forward orientation, moving Sharpie; painted circle grows on board | Flat black dot fixed to board and preserved on flip |
| Component alignment | Existing ComponentGeometry and placement transform, native pin/hole attachment coordinates | Part aligned with correct holes, not yet installed |
| Component insertion | Move actual part and pins along the board normal through drilled holes in one continuous motion | Installed component exactly at design placement; prior objects unchanged |
| Board flip | Animate the assembled board group, its dot and all installed objects rotating together | Solder face visible, correct real pin protrusions |
| Wire cut | Original segment lengths summed and presented straight; real dimension extension lines, arrows, gap and readable mm text | Straight wire of exactly source-modelled length |
| Wire strip | Saved exposedIntervals or visible CAD copper mapped to cumulative length; animate sleeve removal to reveal copper | The resolved exposed spans, with original cut length |
| Wire mark | Sharpie sweeps a short mark along the real insulating sleeve near the designated end | Ink stays on insulation during subsequent bends |
| Wire bend | Animate one actual source turn at a time in its real plane, preserving previously formed turns and every segment length | Exact source polyline reconstructed, with terminal bends still physically present |
| Wire insertion | Move already-bent wire into correct holes following actual board face, anchors and route | Original wire geometry placed on board; previously installed items remain |
| Shared-end twist | Use the existing shared-twist geometry and actual exposed end coordinates, animate the physical twisting of the participating copper ends | Only the completed joined ends show a twist |
| Solder | Point to actual site and board-face dimensions, flip if needed, apply solder around real pin/wire contacts using existing metal fillet visual | One completed, correctly located fillet; no premature solder |

All animations use one canonical clock. A repeatable 0-to-1 evaluator defines each pose, so Play, Pause, Replay and scrubbing agree. Playback duration is independent of guide navigation or completion. Every animation has tests for frame 0, intermediate frame, frame 1 and replay. Visual fidelity is judged in the actual native viewport, not only by existence of React components.

## 8. Access review and board orientation

Use existing geometry/collision infrastructure to produce **individual findings** referencing exact component IDs, wire IDs and closest affected position, plus a human-readable reason.

The review interface visits a finding at a time, highlights only its actual objects using **non-material-altering** edge or focus cues, frames its location and retains ordinary OrbitControls. If the finding concerns a wire, its path must actually be visible. Do not show a count such as "20 conflicts" without named and inspectable wires.

Separate three levels: verified incompatible geometry, credible clearance/access concern, and unknown due to missing component model or absent physical data. Do not interpret conservative obstacle bounds as certainty. An explicit response can add dependency edges for particular wires before particular components; ordinary wiring remains after component placement.

Multiple boards retain correct per-board reference dots, local coordinates, face orientation and rotation. A joined-board scenario must never silently treat two disconnected boards as one set of unqualified hole coordinates.

## 9. Durable state, resume and safe revisions

Add an optional BuildSession to ProjectDocument with a versioned validator, backward-compatible with existing schemaVersion 2 documents. Store only durable physical facts and choices; keep animation time and camera state transient.

Before construction begins, compute a canonical fingerprint of source design objects, excluding Build Guide progress and transient preferences. On reopening, rebuild the plan using stable source identities and revalidate the recorded completion ledger. A changed wire's points, stripping, endpoints or net assignment must be visible in a change review; don't retain stale instructions without marking them invalid.

A change to component placement can affect wire accessibility and solder dependencies. The revision UI reports changed IDs, affected tasks and downstream operations, then asks for the user's decision. It must not reset all progress without explanation or allow the guide to assume physical rewiring already happened.

No change to document autosave/recovery or ordinary editor undo may silently destroy the build state. Test a Save -> close -> Open -> resume cycle and a changed-design warning.

## 10. 1:1 placement export

Generate a genuine physical millimetre-scale PDF from board dimensions, hole grid, component placements, footprints, orientation and reference dots from the same original project. Include a printed ruler/known-size check, actual-size print instruction, per-board page handling and explicit face/forward orientation. Print to real scale, not a screenshot resized to fit.

Use normal PDF generation tooling for export. PDF export is a downstream consumer of the **same source contract**, not a second layout algorithm. Test geometry programmatically and check a real paper print at 100% scale.

## 11. Incremental milestones and acceptance gates

**Milestones are sequential by foundational dependency.** A milestone may be split into small commits, but it is not accepted because the code compiles. Each must preserve normal CAD behaviour, add targeted tests, and be capable of review before advancing.

### M0. Freeze requirements, baseline and architecture (current)

Changes: requirements and this plan under docs/phase9. Establish dev SHA, core module inventory, existing command for local verification and explicit non-goals.

Gate: all 19 requirement sections represented in the implementation plan. p9 diff from dev contains only the intended plan documents at this point.

### M1. Source contract, wire preparation mathematics and joint identities

Create a **pure domain module** under src/domain/build-guide, no UI. Read the original ProjectDocument; define stable component/wire/hole/joint keys, accurate net labels, cumulative wire lengths, segment-to-length exposed intervals and meaningful bend classification. Detect unsupported or missing source data.

Tests: exact source lengths and spans, multiple exposed islands, bare wire, missing endpoint, multi-board same-hole coordinates, terminal bend filtering, no automatic tails, no data mutation, source-to-reconstructed-wire tolerance. Include representative real source wires, not fabricated examples alone.

Gate: cut/strip/bend information is demonstrably derived from the saved design.

### M2. Build graph, completion ledger and physical scene projection

Create pure BuildPlan, BuildSession reducer and BuildProjection. Encode component-first ordering, precise early-wire exceptions, shared-hole, twist, insertion and solder dependencies, deterministic IDs and completion gating. Keep task/substep hierarchy separate from physical state.

Tests: no future component or wire visible; visiting/scrubbing is not completion; a completed item persists; a shared hole is not soldered early; only an obstructed wire moves earlier; backward navigation is read-only; build plan reproducible; full completion reconstructs the source object set.

Gate: the entire construction can be simulated as data with no Three.js rendering at all. This is the central foundation.

### M3. Reusable read-only CAD presentation

Carefully parameterise/extract the **existing** Wires, PlacedComponents, BoardsScene and solder/twist visuals for an injected physical projection. Preserve editor behaviour through regression tests. Keep a **single** Workspace3D renderer and native UI/chrome.

Tests: normal editor selection, moving, wiring, visibility and cameras unchanged; incomplete projection has no future objects; no automatic solder or twist; correct colours and models; native interaction disabled only in guide mode.

Gate: an empty-board scene and a fully completed scene can be displayed using the existing visual pipeline, with no duplicate app.

### M4. Wizard, reference dot, review and native panel navigation

Integrate the guide into the existing App tabs/browser/viewport. Terms unlock Continue. Mark the corner with Sharpie in review. Add named access findings with accurate wire/component overlay and deliberate camera focus. Display only major tasks on left and central substep arrows beneath the viewport.

Tests: acceptance gating, forward/back navigation, no duplicate sidebars/toolbars, native visibility/camera controls, no label clutter, each reported access finding locatable.

Gate: usable review sequence and correct guide navigation, even before all animations exist.

### M5. First physical vertical slice: one complete component

Implement a real component task from empty board to installed state: identify/align, animate actual pins entering holes, physically flip the already constructed assembly, then solder only ready individual pin sites. Add the global animation timeline.

Tests: before install no component; intermediate frame part approaching; end frame correct placement; prior objects stay; board flip retains reference; incomplete solder hidden; replay leaves completion unchanged.

Gate: a user can build and visually verify **one component** without seeing future components.

### M6. Complete wire preparation, exact design-driven animation

Implement straightening view, cut, exact stripped intervals, insulation-only Sharpie mark and meaningful bends in their original order. Use the same CAD wire core/sleeve mesh and source data. No board during preparation.

Tests: compare every measurement and final wire state with original design; no fabricated 20 mm strip; strip changes visibly across time; mark lies on insulation; irrelevant terminal bends suppressed as instructions but not removed from source; all multi-bend paths retained.

Gate: one real wire can be prepared completely and ends at its exact saved design shape.

### M7. Wire insertion and progressive construction

Animate each prepared wire moving to its actual board holes, with previously installed objects in place. The persistent scene changes only on completion. Show accurately named wires, one task at a time.

Tests: zero completed wires yields zero installed wires; subsequent steps show only earlier completed wires; source endpoints and material remain correct; replay doesn't insert twice; multiple-board transforms work.

Gate: a real routed design can be constructed incrementally, wire by wire, without future wiring appearing.

### M8. Shared-hole twisting, deferred solder and board-face dependencies

Integrate shared-end twists from the existing renderer, precise dependency handling and already-tested solder fillet geometry. Sequence individual hole operations under the correct parent task, including real assembled-board flipping.

Tests: shared ends are twisted only after prerequisites; no premature fillets or automatic coils; each eligible solder site shows once; no double-solder for shared pins; underside wire soldering and actual joint coordinates work.

Gate: an assembly with shared wires and component pins is visually and logically complete.

### M9. Save/resume, design changes and printed guide

Finish optional persisted BuildSession, stable IDs, invalidation of affected operations after design edits and 1:1 placement PDF export.

Tests: old files still load; restart resumes correctly; same design doesn't falsely trigger conflict; changed stripping/placement does; printed board dimensions and reference orientation match source; no hidden loss on editor save.

Gate: an ongoing real build can survive restarts and design revisions and produce an accurate print mask.

### M10. Integrated physical acceptance and hardening

Test representative projects end to end, including a genuinely **routed** multi-wire design. Note: dev's benchmarks/botty-fisher/compact-unrouted.protobo explicitly contains **zero wires**, and dev's board.protobo is an autorouter input, **not** a fully routed fixture. Neither may be used to claim wire-assembly coverage. Prepare or obtain an appropriate routed fixture on p9 and verify its provenance before using it.

Exercise incomplete source data, joined boards, missing imported GLBs, reference dots, multiple leads, bottom-side wiring, all animation scrub positions, UI scaling, tool visibility, and long build plans.

Run npm run verify:local:frontend for each frontend milestone and full npm run verify:local where available. Where the connected environment cannot execute builds, mark the milestone **unverified** until native checks are provided. Check actual viewport screenshots or short screen captures for the animation gates.

Gate: each of the 19 requirement sections has a demonstrated acceptance result and no known regression to normal Protobo workflow.

## 12. Traceability to requirements

| Requirement section | Responsible foundation / milestone | Must visibly work |
| --- | --- | --- |
| 1. Integration | M3, M4 | Same Protobo panels, camera and renderer |
| 2. Guide workflow | M2, M4 | Wizard order, acceptance and review |
| 3. Board reference dot | M4, M5 | Flat ink dot, correct face and flip persistence |
| 4. Hierarchy/navigation | M2, M4 | Major tasks on left, substeps in centre |
| 5. Assembly order | M2, M7, M8 | Progressive, dependency-respecting scene |
| 6. Component instructions | M1, M5 | Accurate positions, orientation and dimensions |
| 7. Component animation | M5, M8 | Insert pins, rotate assembly, solder progressively |
| 8. Wire source identity | M1, M3, M7 | Correct real wire/net/pin/material |
| 9. Wire preparation | M1, M6 | Cut/strip precisely matching source |
| 10. Wire reference marking | M1, M6 | Sharpie on insulation |
| 11. Wire bending | M1, M6 | Real ordered bends, trivial terminal bends omitted as instructions |
| 12. Wire insertion | M2, M7 | Animate into actual holes with earlier work present |
| 13. Shared holes and twisting | M1, M2, M8 | Physically sequenced twist, deferred joint |
| 14. Soldering | M2, M3, M5, M8 | Correct ready hole, separate physical solder operation |
| 15. Assembly-access review | M1, M2, M4 | Exact inspectable wire/part findings |
| 16. Playback | M3, M5-M8 | One pause/scrub/replay timeline |
| 17. Printable template | M9 | Print at 100% with scale-verification measurement |
| 18. Progress/change detection | M2, M9 | Durable completion and safe revision review |
| 19. Overall behaviour | M2-M10 | Actual physical construction, not finished CAD masquerading as assembly |

## 13. Validation approach and regression strategy

### Pure tests, required before visual work

- Source data is never mutated; exposed spans round-trip to the correct persisted segment/t values.
- Total cut length equals the original polyline cumulative length, without invented allowances.
- Every completed bend reconstructs the original polyline, including terminal hole legs.
- The marker always lies on insulating sleeve when an insulating section exists.
- Direct pin labels come from a proven physical endpoint; shared-net labels are not represented as direct connections.
- Playback object sets equal the exact prefix of the visible instruction sequence, independent of checklist state. Ledger-only inspection remains separate.
- The shared joint graph prevents solder and twist before required conductors are available.
- Stable IDs and saved completion survive re-planning; changed source objects trigger targeted invalidation.
- The renderer receives the exact original object references and materials for completed elements.

### Native visual acceptance, required for every animation

For each demonstration capture at least t=0, t=0.5 and t=1, plus a replay and manual camera orbit:

- Current component starts above a physically empty placement and its pins enter the real board holes.
- Previously installed parts remain while the board physically flips.
- Cut dimensions have extension lines, visible gaps and arrowheads and do not obscure the geometry.
- Insulation actually moves away to expose the source-specified copper; it is not pre-stripped at t=0.
- Sharpie ink is on the sleeve, not copper.
- Each meaningful bend occurs in the correct plane without collapsing downstream path segments.
- Wire enters the actual holes with real bent shape and earlier wires persist.
- Two ends physically twist and then remain joined; nothing is twisted before that operation.
- Solder forms at the actual permitted pin/hole and is absent beforehand.
- User CAD controls and material colours remain stable.

### Test fixture strategy

Keep dev's documented unwired benchmark exactly as it is. Add new explicitly named routed assembly fixtures on p9 only after their provenance and saved wire count have been validated. Provide a minimal two-component fixture, a multi-bend/partial-strip wire, an access-occluded wire, a shared-hole/twist case, joined boards, underside wiring and a larger real routed circuit. Capture screenshot comparisons against the same saved source document and model assets. Missing GLB assets produce a stated limitation, not silent guessed component geometry.

## 14. Project organisation and implementation discipline

Suggested **new** domain files once implementation begins:

- src/domain/build-guide/source.ts: design fingerprint, source adapters and references.
- src/domain/build-guide/wire-preparation.ts: exact arclength, exposed intervals, bends and reconstruction.
- src/domain/build-guide/joints.ts: stable physical hole/contact graph.
- src/domain/build-guide/access.ts: inspectable placement and wiring findings.
- src/domain/build-guide/planner.ts: task graph and deterministic topological order.
- src/domain/build-guide/session.ts: completion reducer, persistence validator and invalidation.
- src/domain/build-guide/projection.ts: installed object sets and next preview state.
- src/domain/build-guide/animations.ts: declarative animation descriptions and time evaluation.

These are proposed boundaries, not permission to duplicate dev's renderer or rewrite the existing electrical and stripping systems. Refactor existing presentation modules minimally where they are currently editor-store-bound; keep guide UI components under a small src/build-guide area. UI code orchestrates the pure functions but does not reimplement them.

A milestone should have focused commits containing its source changes and tests. At completion, update this file with a short record: files changed, decisions, verification commands, results, and remaining limitations. If a foundational assumption is falsified by real data, correct the foundation and its tests before proceeding; do not add an appearance-only workaround.

**No new major subsystem should exist only to make an animation screenshot look correct.**

## 15. Boundaries and open source-data limitations

- With no saved Strip-tool intervals, derive default stripping from visible CAD copper. Keep the saved design immutable.
- Do not give bare metal an imaginary insulation sleeve just to apply a reference mark.
- Do not claim that a precise manufacturer pin dimension exists when dev's component-leads logic describes an approximate visual radius.
- Do not infer electrical connections from wire proximity or crossing geometry. Only explicit saved contacts and graph relationships count.
- Do not turn conservative overlap warnings into definitive obstruction claims.
- Do not change editor selection materials merely to signal guide focus.
- Do not suppress real design geometry just because its trivial terminal bends are omitted from the teaching sequence.
- Do not place or solder objects before their relevant physical completion operation.
- Do not let PDF layout compute a second, contradictory board coordinate system.
- Do not overwrite dev or merge p9 before the full integrated acceptance gate.

## 16. Current checkpoint

M8 shared-joint guidance: Place wire explicitly leaves the ends unsoldered. The scheduled solder or bridge row explains when to solder, with exact board and hole coordinates for solder steps. The guide still uses the existing dependency sequence.

M9 placement print increment: the sticky Placement PDF row opens a vector sheet preview in the viewport. Export includes all board sheets, and Print opens the macOS or Windows system dialog for the selected sheet. The PDF uses 72 points per inch, preserves board geometry, and includes a 50 mm ruler. Preview, page export and native print input share millimetre geometry. PDF sample rendering checked with Poppler. Native dialog and physical printer measurement remain unverified.

When the user first enters Sanity Check or assembly for the loaded project, the Build Guide now opens an orientation dialog explaining the task and substep panels. The dialog links to the renamed Sanity Check and calls out its value for checking autorouted boards. Native visual verification is pending.

Build Guide UI follow-up: the acknowledgement, wire preparation option and checklist share a CSS-drawn checkbox. Focus has a fixed slot in the playback toolbar for access findings and assembly steps, with a matching action on the board-marking screen. The fitted SVG wire sketch has no camera to reset. Each checklist row includes a brief instruction, with measured details still available for the active step. Native visual comparison on Windows and macOS remains pending.

**14 November, M4 review/UI correction verified in Docker:** Fix the reserved footer details row so it spans the viewport at a constant height, cap placement/pin annotations at 12px type with screen-space collision avoidance, and separate camera lens clearance from sightline occlusion. Pad contact must not reject focus; enclosed findings get an exterior view instead of a failed navigation. Scope is requirements 6, 15 and 16, reusing the existing footer, PlacementDimensions and access-focus helper. The component framing, physical geometry and dimension values are unchanged. Regression tests cover near-pin clearance, endpoint contact, enclosed findings and colliding label projections. Full `npm run verify:local` passed on `1a031f55c6c632ee5f33c7a6e32b4d84de21e1e5`, [Docker run 43625057089](https://github.com/tricko3D/protocad/actions/runs/43625057089): 112 Vitest files / 579 tests, tooling self-tests, TypeScript, production bundle, icon generation, routing-core and Rust tests. Local Node smoke checks also passed. A local browser footer check could not run because the environment denied Chromium sockets. Native visual acceptance remains pending: in target.protobo inspect C1 bent-pin Focus finding, switch access findings and assembly substeps to confirm stable footer height, and orbit/zoom U1 Align to check smaller separated labels.

**14 November correction verified in Docker:** M2 ordering/projection was reopened following native evidence of future wires appearing at the first bridge. The owner approved a stable Kahn schedule, task rows derived from that same timeline, historical prefix rendering independent of confirmation, and bridge-owned pad tinning. Requirements 4-5, 12-14, 16 and 19 are the current increment. Existing source adapters, physical renderers and animation geometry are reused. Full Docker verification passed on d0f8b59831e0498425431b5cff82a31d9b6e3d1d, run 43536587194. Native acceptance of the corrected sequence remains pending.


- [x] p9 created directly from the current dev baseline.
- [x] All 19 sections and 217 individual agreed requirements committed to docs/phase9/requirements.md.
- [x] Existing dev systems inspected for the architecture described above.
- [x] Implementation boundaries, dependencies, milestones and verification gates defined.
- [x] M1 source contract and pure tests. CAD copper fallback and underside source scope passed the Docker gate.
- [x] M2 task graph, ledger and scene projection. Full routed target and Docker verification passed.
- [x] M3 reusable read-only rendering. Docker and native acceptance passed.
- [ ] M4 wizard and access review. Owner approved the revised native review. The confirmed-order control passed Docker verification.
- [ ] M5 component physical installation vertical slice. Initial playback and completion passed Docker verification. The owner approved nearest-edge placement dimensions. Native bridge playback verification is pending.
- [ ] M6 exact wire preparation. Cut, strip, mark and bend playback passed Docker verification. Native acceptance is pending.
- [x] M7 progressive wire insertion. Owner approved native behavior and orbit follow-up. Joined-board insertion regression passed Docker verification.
- [ ] M8 twisting, board flip and solder dependencies. Initial playback passed Docker verification. Native acceptance and deferred-joint guidance remain open.
- [ ] M9 persistence, change review and 1:1 PDF.
- [ ] M10 native full-build acceptance.

M1–M3 passed their gates. The owner confirmed the full M3 native checklist on target.protobo. M4 is in progress.

### M1 progress: wire preparation

- Scope: requirements 8–11. Derive cumulative wire length, persisted exposed spans, a sleeve reference region and ordered turns from saved points. Terminal hole-entry turns are classified separately and retained by the reconstruction. Missing endpoint/exposure and ambiguous bend geometry are surfaced.
- Files: `src/domain/build-guide/wire-preparation.ts` and its pure tests. `src/wiring/engine/terminal-leads.ts` extracts the existing terminal layout for reuse by the guide and the unchanged tube rendering path in `src/viewport/wire-tube-clean.ts`; its test imports the shared function.
- Verification: the parent `a7d2bf366dfde915895d0d9f86f3a3f7669a80dc` passed the full P9 Docker workflow (run 43397544767). The source adapter and routed fixture tests passed full Docker verification on commit `07d3f177fa8d4f7b0f1ce6fb4c6432e0e25c27d3` (run 43399812236, 523 Vitest tests passed). The targeted cases use synthetic geometry. A representative routed project is still required by the M1 gate. Native visual acceptance begins with the visual milestones.
- Next increment on `p9`: wire and component source identities, exact physical contacts, net and pin labels, face-qualified joint identities and routed fixture tests. The owner was asked to confirm solder-face semantics and the default shared-end twist order before those choices enter the dependency planner.

### M1 progress: source identities and routed geometry

- Scope: requirements 6, 8–11 and 13–15. Added a pure `ProjectDocument` adapter for original placements, through-hole pin attachments, wire endpoints, original graph net labels/colours, board-qualified holes, face-qualified contact keys and declared solder junctions. Endpoint labels require matching terminal geometry and use the shared lead assignments. An explicit soldered-hole junction retains all physically possible faces.
- Files: `src/domain/build-guide/source.ts`, `source.test.ts`, `target-wire-excerpt.test.ts` and `fixtures/target-wire-excerpt.json`. The fixture preserves the board frame and wire records 0, 1 and 51 from the owner-provided `target.protobo` (SHA-256 `c82a609c17f2aa2abefac9f951c0826692ec35d86f0745be6185fcabc46d0d02`). The complete project has 120 connected wires, including 76 bare solder bridges and 44 insulated wires. None of the insulated wires has saved stripping intervals. The target exercises the normal CAD copper defaults. Saved Strip-tool intervals are covered by focused synthetic tests.
- Verification: `0a07256e6c525a6c59b82c8241a30c98ef75a72d` passed `npm run verify:local` on `protobo-p9-docker` (run 43399061128). The uploaded report confirms tooling, TypeScript, Vitest, the frontend bundle, Tauri icon generation and both Rust suites passed. This increment is pending its own Docker result.
- Next on `p9`: use underside wiring and soldering in the first planner. Confirm shared-end twist ordering before M2. M1 is data-only and has no native visual check.

### M1 progress: physical hole membership

- `src/domain/build-guide/source.ts` now indexes each valid physical contact by its owning drilled hole across both faces. It retains distinct pin instances, wire ends, solder bridges and explicit contacts, and avoids counting an adjacent-pad bridge's coincident start twice. No solder operation or twist ordering is assigned by this source index.
- `source.test.ts` covers opposing-face contacts with matching coordinates on a second board, and `target-wire-excerpt.test.ts` checks the saved shared hole between a bridge and an insulated route. Full `npm run verify:local` passed on `protobo-p9-docker` for `78caa443bb0170d9812e51089076137f5ffcae57` (run 43400197639). The uploaded report confirms all seven checks passed, including 524 Vitest tests.
- The owner selected bottom-side wiring for the initial guide and a builder choice of solder alone or thin stripped wire for adjacent-pad bridges. The owner subsequently confirmed twist-first.

### M1 progress: visible CAD copper defaults

- Requirements 5, 8–11 and 14: saved stripping wins. The guide shares the CAD tube sleeve range calculation to get visible copper when no Strip-tool sections are saved. The routed target now tests actual default strip dimensions. Source metadata identifies wire routes with underside anchors. Bridge selection belongs to the planner and review workflow.
- Changed the shared wire appearance calculations, the CAD wire tube adapter, the Build Guide source and wire preparation, and their targeted tests. No native visual gate is required for this source increment. Full `npm run verify:local` passed on `protobo-p9-docker` for `86c5882fa9b61aa28b9843ff4f1ed0e1d4c5c0c3` (run 43405631837, all seven checks and 524 Vitest tests passed).

### M2 progress: twist-first dependency graph

- Requirements 4–5, 12–14, 18–19. Confirmed shared ends depend on all member preparations. A twisted bundle installs together, and each affected hole waits for all its contacts before soldering. Explicit completion drives the pure scene projection. The planner keeps one task per source component or wire.
- Files: `src/domain/build-guide/planner.ts`, `session.ts`, `projection.ts` and `planner.test.ts`. Targeted tests combine the saved routed fixture with a synthetic shared end. The first increment includes an explicit thin-wire bridge choice and underside-only wire operations.
- Verification: `npm run verify:local` passed on `protobo-p9-docker` for `207290b74632aedcad794205970ee5ead0fa5b1f` (run 43406608030, 526 Vitest tests). This follow-up adds a component access and partial projection regression; its first Docker run (43407036599) passed Vitest and Rust but found a TypeScript error in the test helper. The corrected helper passed full Docker verification on `0ebcb433eb33b4e6c59b964eb98b30ff24c4f56c` (run 43407368186, all seven checks and 527 Vitest tests). Native visual checks begin with the renderer milestones.
- Follow-up: reuse the CAD shared-end detector, then twist before bundle insertion. For both bridge methods, finish both pad joints before completing the bridge. The pure projection records a solder-only bridge separately from installed wire geometry. The full target test retains 120 routed wire records, 11 placements, and the original board and pin geometry. It excludes schematic artwork and model assets and replaces machine-specific import paths. Full `npm run verify:local` passed on `protobo-p9-docker` for `1c86f8bccdecffc96f0f833ad31484473d745483` (run 43409709509). All seven checks and 529 Vitest tests passed, including complete simulation of the 120-wire, 11-component target and both pad-first bridge methods. Native visual checks are pending the renderer and animation milestones.

### M3 progress: native viewport projection

- Requirements 1, 8 and 14. The single CAD Canvas accepts a read-only build projection. Board geometry, component models, wire bodies, solder and twists use the editor's rendering primitives. Guide mode masks editor handles, selection and inferred solder/twists.
- Changed `App.tsx`, `Workspace3D.tsx`, `Board.tsx`, `BoardsScene.tsx`, `PlacedComponents.tsx`, `Wires.tsx`, `SharedWireTwists.tsx` and `build-guide-scene.ts` plus its focused regression test.
- Verification: full `npm run verify:local` passed on `protobo-p9-docker` for `cbdd92075d007ed346a4cf516441a7196b440852` (run 43413165744). All seven checks and 530 Vitest tests passed. Native validation uses the development preview selector beside the 3D Circuit camera/visibility controls. With `target.protobo` open, compare CAD editor, Build Guide: empty and Build Guide: complete. Inspect both camera faces and visibility toggles, try geometry clicks, and verify normal picking after returning to CAD editor. The complete preview uses solder-only bridges as a test choice.

### M3 requirements audit

| M3 requirement | Implementation and evidence |
| --- | --- |
| One native CAD viewport and existing geometry | Source inspection confirms the existing Canvas, board, component model, wire, twist, and solder primitives are reused. Native material and model fidelity remain pending. |
| Empty, partial and complete construction | The development selector now exposes all three. The focused automated regression checks source wire identity, suppression of future wires and bridges, and no early twist or solder state. Native rendering remains pending. |
| Completed-only solder and twists | Solder sites are deduplicated and tested against the completion mask. Native placement of the fillets and twist visibility remain pending. |
| Read-only preview and editor regressions | The preview now suppresses viewport editing, inactivates the editing chrome, and hides stale editing popups. Existing automated editor tests run on the Docker runner. Native selection, moving, wiring, visibility and camera checks remain pending. |

With the native development build on `p9`, open `target.protobo` and cycle **CAD editor**, **Build Guide: empty**, **Build Guide: partial** and **Build Guide: complete** beside the 3D Circuit camera controls. The partial preview stops just after the first routed-wire installation. The complete preview uses solder-only bridges. Inspect orbit, pan, zoom, orthographic mode, face switching, layer toggles and original materials. The preview's editing chrome and geometry should be inert. Back in CAD editor, check selecting and moving a part and starting wiring, using discard to keep the fixture intact.

The audit follow-up passed all seven checks on `protobo-p9-docker` for `f47736346ae72601b9c33eccf2436dd5bee9f18f` (run 43415139542), including 531 Vitest tests and both focused viewport adapter tests.

### M4 progress: workspace entry point

The owner confirmed all M3 native checks with the empty, partial and complete preview states. The temporary state selector has been removed. The Build Guide workspace tab uses the same Canvas, native camera controls and visibility controls as 3D Circuit. The existing browser and inspector regions host the guide content. The first tab increment is development-only while the terms and reference/access review are being implemented.

The owner later approved a limitations acknowledgement and the far corner in the initial component-side view. Continue with terms acceptance, per-board marks, access findings and central substep navigation before the M4 native gate.

The initial increment also adds pure wizard stage and substep navigation in `src/domain/build-guide/navigation.ts` with focused tests. The first tab build failed on an unclosed JSX expression (run 43420548086). The follow-up closes it and connects task/substep navigation to the actual plan. This is an intermediate development preview before terms and review are connected. The corrected tab and navigation passed as part of run 43421254269.

A pure access-review adapter now identifies named component-clearance findings and shared holes using existing collision and board geometry. The focused test verifies the saved bridge/wire names and exact shared-hole location. UI focus, highlighting, close-crossing review, and the native M4 gate remain pending.

**Native feedback, 13 November 2026:** In Build Guide mode, the owner observed dead clicks in the top menu bar and ribbon. The development tab applies `inert` to the whole header/ribbon to protect the editor from accidental changes. Defer the fix while implementing the wizard. Before release, replace that blanket lock with command-level availability. Verify in the native app that menus open and applicable navigation and view controls respond in Build Guide, that commands which edit the design are visibly unavailable there, and that normal editor controls work after returning to 3D Circuit.

### M4 progress: access-review preview

The development Build Guide opens a read-only design review. Its inspector names component-clearance, shared-hole and close-crossing findings. The existing viewport can focus an individual finding and overlay its wire paths and component bounds without recolouring the saved materials. A bridge-method selection applies to the development assembly preview. The assembly preview starts empty and substep navigation still does not record completion.

The gated terms/reference flow is described in the next increment. Confirmed access decisions and full native M4 acceptance remain open. Full `npm run verify:local` passed on `protobo-p9-docker` for `3d4d277c462b5d623c8d037cb5cd129412e7dade` (run 43423590877), including 535 Vitest tests. An interim duplicate obstacle import was corrected before this pass. Native acceptance of the full wizard remains pending.

### M4 progress: acknowledgement and board orientation

The development guide begins with a limitations acknowledgement that preserves statutory rights. Continue requires acknowledgement. The next stage resets to the initial component-side isometric view and animates a marker at each board's far corner. The flat dot is board-local and stays visible in access review and assembly. Replay only restarts the mark animation. Reference placement and animation frame tests cover all board rotations and the final dot state.

Native check on `target.protobo`: open Build Guide, verify Continue unlocks after acknowledgement, then watch and replay the marker. Orbit and switch the viewed face, then advance to access review and assembly to check the dot remains attached to the same component-side corner. Physical board-flip animation is a later milestone. The configured Docker workflow passed on `8bcef15ce83ae770e1075f5a780364a28cd94159` (run 43424585766). Native checks remain open.

The owner clarified that bridge selection belongs at each bridge demonstration. Access review has no global method selector. The development assembly navigation asks at the specific bridge step and replans only that bridge when a method is chosen. A thin-wire choice takes the builder to that bridge's cut step. Choices are transient at this milestone.

### M4 native feedback: bare board and assembly-specific review

The owner confirmed the reference dot animation and requested bare boards while marking. Access review now omits routine shared pads, CAD clearance and collision reports, and generic crossing notices. Its initial assembly-specific check locates a routed wire crossing directly below the insertion path of an underside terminal. The viewport focuses from the solder side and highlights the relevant wire paths. Bridge choice testing is deferred by the owner. The owner provided a reference showing a routed wire with adjacent-pad bridges at both ends. Review now flags those chains, bent through-hole pins, confirmed CAD mesh intersections, and same-face wire routes beneath a component's projected body. Component findings use one bounds cue per part. They are advisory and leave the design untouched. The bare-board and initial insertion-path increment passed Docker verification (run 43425919701). The expanded review passed the configured Docker workflow on `4ad340f1bf5818f165bd2adef4d73a3e498b3884` (run 43426376665), including a regression test using saved bridge–wire–bridge routes in the target fixture. Native verification remains pending.

### M4 review feedback: clearer bridge findings

The owner confirmed that the first native wire-over-wire example should be omitted and approved the other pictured bridge findings. Access review no longer reports the straight-approach wire-over-wire heuristic. Bridge chains remain, with actual bridged pin pairs and schematic net or unused-pin labels where present. The focus marker moves to the bridge that ties the pins together. The saved fixture stays unchanged for later autorouter work. Animated highlights and user-applied routing suggestions are deferred. The focused regression uses J3 pins 3 and 4 from the saved target and tests suppression of a wire-only crossing. The configured Docker workflow passed on `157027a642628ae046ae0ed30bb5709ed59514cb` (run 43428056081).

### M4 review acceptance and confirmed ordering

The owner approved the revised native access findings and bridge wording. Animated highlights, route fixes, and bridge demonstration verification remain deferred as agreed. A same-face obstruction finding now offers a reversible, explicit choice to plan the named underside wire before the named component. Advisory findings leave the assembly order alone until the choice is made. The fixture and CAD document remain unchanged. The in-memory choice feeds the existing M2 planner. The order-choice regression passed the configured Docker workflow on `9185e44` (run 43429004251). Once this control is verified, the next milestone is the component installation and solder demonstration.

### M5 progress: component playback and completion

The development guide now previews component alignment and pin insertion using the existing placement model and lead geometry. Play, pause, scrub and replay are independent of the physical completion ledger. Completing a step records it explicitly. The assembled geometry rotates for the solder demonstration, including the board reference dot and installed parts, and only the ready solder site is previewed.

The configured Docker workflow passed on `b1832a1dc58b913e5e407764c8448e78bff88c85` (run 43442329686). Native acceptance and the physical fidelity of the first component sequence remain open. Wire operation demonstrations, animation refinements and durable completion are later work.

Native check on target.protobo: enter assembly from access review. Use the first component task (U1), play Align, mark it complete, then scrub Install at start, midpoint and end. Replay must leave the build ledger unchanged. Mark Install complete and verify the model remains when viewing the next substep. In Flip to solder, check that the component, board and dot rotate together. At a ready Solder substep check that only its target pad previews solder. No other components should appear until their installation steps.

### M5 native feedback: placement dimensions and solder navigation

The owner approved the initial component motion and requested the missing dimension arrows. Alignment and insertion show board-local CAD arrows, extension lines, distances and hole counts from the grid corner nearest the reference dot. Component solder uses the same dimensions to locate its actual pin. The guide offers a direct jump to the next eligible flip or solder operation for the selected component task. At a bridge step, the viewport previews its conductor and pads separately from recorded completion. The most recently selected bridge method is the default for later unassigned bridges across app launches; explicit per-bridge choices take priority. The configured Docker workflow passed on `d56775564c8469d1cfb80972cc7488829c761991` (run 43444794847). Native feedback remains pending. Full bridge playback and persistent build state remain later milestones.

### M5 native feedback: nearest-edge dimensions

The owner rejected using the dot corner grid for both dimensions. The primary arrow now runs directly from the physical edge closest to the target hole. The perpendicular measurement uses the dot-side edge on the other axis, keeping the hole tied to the marked orientation. Millimetres include the board margin; pitch counts start at the outermost drilled hole. Tests cover an off-centre target, board rotation, the solder face, and tied edge distances. Native verification remains open.

The configured Docker workflow passed on `6d5934c519beac3ecb6820768169692f1e6eb17e` (run 43446076571). For the native check, revisit the alignment from the screenshot and inspect the short nearest-edge arrow and its perpendicular dot-side reference. Solder uses the same layout on the underside.

### M5 native feedback: measure the component outline

The owner clarified that alignment and insertion measure from the component's outer edge, independent of pin 1. The guide uses the placed CAD model's board-local projected outline, or the saved footprint outline when the model is unavailable. It shows the shortest edge gap and the perpendicular dot-side gap in millimetres. Only soldering keeps hole-based dimensions and pitch counts. A regression covers the case where the pin and the component body have different closest edges. The configured Docker workflow passed on `9f5e620` (run 43447399169). Native feedback requested a real edge pin as the endpoint.

### M5 native feedback: dimension to the nearest edge pin

The component outline still selects the closest physical board edge. Both arrows then land on the same through-hole pin, ranked first by proximity to that edge and then to the perpendicular dot-side edge. Each label shows millimetres from the physical edge and hole spacings from the first drilled row or column. Components without mapped through-hole pins retain outline dimensions. Solder continues to dimension its actual joint. The configured Docker workflow passed on `db49f667448680393fde192fd0434b01ee2bccf3` (run 43448777542). Native verification remains open.

### M5 native feedback: pin tie-break and dimension contrast

The U1 native screenshot showed pin 19 selected over the nearer pin on the same row. Tied pins now use the nearer perpendicular board edge for selection. The perpendicular arrow still measures from the dot-side edge. Dimension strokes, arrowheads and the target ring are black. The labels retain light text on a dark backing. The regression covers a nearer pin opposite the dot-side reference. The first Docker run caught a stale colour reference and a test geometry tie. Both were corrected. The configured Docker workflow passed on `370102cba8952f297776055580f900310c16b483` (run 43450257317). Native verification remains open.

### M5 native feedback: use the nearer edge on both axes

The screenshot confirmed that U1 pin 20 was selected, but the horizontal arrow still ran to the far dot-side edge. Placement now dimensions both axes to the nearby board edges. The existing board dot provides the separate orientation reference. Black strokes and solder-hole dimensions retain their existing behavior. The routed target regression checks pin 20 and both distances (24.6 mm and 29.28 mm). The configured Docker workflow passed on `a01653fdc3e92b4aa06ba304739e3c620e8dccf2` (run 43451407522). Native verification remains open.

### Native feedback: bridge framing and playback

The owner confirmed the two-nearest-edge placement dimensions. At Make bridge the camera now frames the saved adjacent pads from the underside, the two pads highlight, and black nearest-edge dimensions locate the first pad. The animation tins the pads individually, then either lowers a thin wire horizontally and solders both ends, or runs solder from pad to pad. Preview playback uses the existing guide timeline and never marks work complete. The planner still requires ready pad joints and, for thin wire, its cut step before recording bridge completion. Full wire preparation remains pending. Verify both bridge methods in the native target project. `App.tsx`, `Workspace3D.tsx`, and `Wires.tsx` use `bridge-animation.ts` and the shared placement dimensions. Its fixture tests cover the saved underside pad centers, pad order and wire seating before soldering. The bridge and nearest board edges are framed together in both camera projections. Full verification passed on the configured Docker runner for `bf6579dd408d696167ae5840c88ec2f6cca61ff7` (run 43453916153). In `target.protobo`, open Make bridge and play both choices. Inspect the opening underside framing and both highlighted pads, then the two solder deposits around 0.8–2.5 s, the flat wire placement around 2.6–3.4 s, and the joined pads at the end. Native acceptance remains open.

### Native feedback: solder-only bridges and sidebar navigation

The owner selected solder alone for bridges and reported that the task list could not scroll. The Build Guide plans solder-only bridges, ignores the earlier method preference, and opens Make bridge directly from a labelled bridge task in the shared browser scroll layout. Playback and physical completion retain their existing controls. Native verification uses `target.protobo`: scroll the task list to a Solder bridge entry, select it, and play the pad-first solder demonstration. Full Docker verification passed for `673600086d2eb3e671e7055ac2ada4c60e66378a` (run 43455083685). Native verification remains open.

### Native feedback: keep bridge labels clear of the animation

The owner reported that the dimension text covered the solder deposits. Bridge dimensions now use compact labels sized in screen pixels and positioned near the board-edge ends of the arrows. The two existing pad highlights identify the bridge without a text label over the first pad. Component placement and individual solder dimensions retain their existing labels. Full Docker verification passed for `02de36b785f4f948510a1130c9a5e21ca858868e` (run 43455898135). Native verification remains open. The native check is to replay the short bridge from the screenshot and check that both solder deposits and the joining pass remain visible.

### Native feedback: opaque bridge solder

The owner approved the compact bridge labels and requested opaque solder. Bridge deposits and the joining pass use solid materials during playback, and recorded bridges keep a solid span. The reported J3 pin 3 to Board 1, hole 27, 33 (ENC_L_SDA) entry is the insulated route that shares its destination with a separate adjacent-pad bridge. The routed fixture regression checks the Cut entry and the adjacent bridge's two solder prerequisites. Verify that the J3 route frames its path and indicates that its demonstration is pending, and that the adjacent bridge's joining pass is opaque.

### Native feedback: frame the selected build task

Selecting a build task starts a camera move that backs out to the owning board, turns to the working face, then closes in on the component, route, solder joint or bridge and its dimensions. Manual orbit and zoom can interrupt the move. Camera movement is separate from the physical playback and completion ledger. Wire preparation and insertion demonstrations remain later milestones. Full Docker verification passed for `86db3f10e31052df66d78ebe7466bdb0940883ad` (run 43457678506). Native verification remains open. In `target.protobo`, select a component, the J3 Cut task and a Solder bridge in succession to verify the camera movement from both faces. Play the bridge to verify opaque deposits and span.

### M6 progress: isolated wire preparation playback

Cut, strip, mark and bend steps now open an isolated wire scene and share the existing playback and completion controls. The tube renderer accepts an explicit insulation profile for preview, while ordinary CAD retains its existing sleeve calculation. The animation uses the source arc length, strip intervals, reference sleeve and ordered turns. The final meaningful bend folds in the terminal legs without adding separate instructions. Full Docker verification passed for `2fa38e099cf24435d1f30e5cb0a438316312fa87` (run 43459526752). Native gate: in `target.protobo`, open J3 pin 3 to Board 1, hole 27, 33 (ENC_L_SDA), play Cut (132.01 mm), Strip, Mark and each Bend. Check that the board stays hidden, the ink lands on insulation, and the last bend matches the CAD route including its terminal legs.

### M6 native feedback: framing and playback

Wire preparation uses action names, step instructions in the right panel, and close-up camera targets for the cut, each strip span, the insulation mark, and the active bend. The bend camera looks into the saved bend plane. Mark uses the board-reference Sharpie. Forward navigation starts playback after the camera settles, while completion remains explicit. Full Docker verification passed for `62ffaf4d2e562d4e8d71bd7cbd7442774fcbefe2` (run 43461932162). Native acceptance remains open. Revisit J3 in target.protobo and advance through Strip, Mark, and the first two bends using Next to check automatic playback, local framing, and the right-panel instructions.

### M6 native feedback: dimension each bend from its preceding reference

The first bend is dimensioned from the starting wire tip, and subsequent bends are dimensioned from the preceding instructed bend. The Sharpie identifies the starting end. The viewport dimension and inspector share the same CAD arc length and the camera frames both measurement endpoints. Full Docker verification passed for `4725c314594e7f9b443da23a2c3cf7a437f0454b` (run 43463054939). Native acceptance remains open. Compare the first three J3 bend dimensions in target.protobo with their displayed wire segments.

### M6 native feedback: finished-wire dimensions and shortcuts

The owner approved the consecutive bend measurements. Wire preparation ends with the saved shape, bend angles and segment lengths. A one-time jump and a session-wide animation bypass both open the same dimensioned view. A separate action records physical preparation. The right panel uses the scrollable inspector layout and shows instructions or the finished dimensions. Full Docker verification passed for `5b5ee2d20a4aea9e3c29828ffbd83cd2c5e7504f` (run 43464629000). Native check in target.protobo: open the J3 wire, use Show finished wire, then enable Skip preparation animations and select another wire. Both views should show the whole wire, dimension arrows, and the right-panel measurements. Confirm that Mark wire prepared is the action that records completion.

### M6 native feedback: sketch dimensions and intermediate steps

The finished wire uses an orthographic sketch of the saved route, with separate linear dimensions and angular arcs. Both shortcuts sit in the viewport controls. The right inspector lists each intermediate wire-preparation operation with its measurements and active state. Docker verification passed for `95b93ae0a061ec9e19a60177edfe8818bdda97f1` (run 43466084950). Native verification remains open. In target.protobo, select J3 and verify the inspector lists the intermediate preparation steps. Open the finished view from the viewport controls and inspect the separate length and angle annotations.

### M6 native feedback: final preparation substep

Finished wire is always the final entry in the right-hand preparation list, including for straight wires. The entry opens the same sketch as Next and the existing shortcuts. Viewing the sketch leaves physical completion separate. Docker verification passed (run 43466477936).

### M7 progress: insert prepared wires in the assembly

The Install wire substep returns to the existing build scene and renders the current operation’s prepared wire or bundle through the CAD tube renderer. The viewport shows the target holes and moves the unchanged route toward the underside, pauses at alignment, then seats its ends at the saved coordinates. It retains the existing dependency gate and only records installation through Mark step complete. The test checks routed fixture identity, exact seating and exclusion of installed or future wires. Full Docker verification passed for `0d9e920ab7d801ce1d2b2e715f57ffac7aa77b47` (run 43498200143). Native acceptance remains open. In target.protobo, complete component installation prerequisites, open a single-wire task such as J3, confirm Finished wire, and use Go to wire installation when ready. Check the aligned pause, seating, and that only previously installed geometry remains after leaving an uncompleted preview. Confirm completion and verify the wire remains when the next operation opens. M8 still owns animated twisting and shared-hole solder demonstrations.

### M7 native feedback: discoverable placement and accumulated assembly

Place wire stays reachable from preparation before its dependencies are complete. The footer offers a jump to the next required operation, and physical completion is available for planned operations even when a demonstration is pending. Earlier installed components, wires, completed bridges and solder deposits remain in the assembly view. Completed standalone bridges use the same solid span as the demonstration, and both follow the solder visibility setting. Full Docker verification passed on `cba531cea3f8d36965c60eb7476c699b4677b132` (run 43507841927). Native check: open a Cut wire entry in target.protobo and use Place wire before its dependencies are complete. Follow Go to required step and complete the required work. Confirm the installed wire and earlier components remain when advancing to a bridge, and that a completed bridge remains on the board when viewing the next one.

### Native feedback: task checklist and cumulative assembly

The final substep confirms the task and advances. Navigation and playback remain available out of sequence, with prerequisite guidance retained. Both panels show completion and attention. Scene projection applies each confirmed operation independently and carries earlier completed geometry through the assembly views. Full Docker verification passed on `96f7eff9efff22b54e7bddd384fbb75ca2f9209c` (run 43509195352). Native check in target.protobo: mark a bridge complete before its recommended tasks, verify the left and right checkmarks and retained solder, then revisit a component or wire and verify completion accumulates without blocking previews.

### Native feedback: show earlier assembly work when jumping ahead

The assembly viewport includes the physical results of all earlier planned operations, even if the builder jumped ahead. Unconfirmed components, wires, bridges and solder joints use yellow shading. Confirmation stays independent of the preview, and the current operation remains available for demonstration. The wire preparation view remains isolated. Full Docker verification passed on `9630a0c97b3f75f1e198ad167454d4943c008cd9` (run 43511055286). Native check: in a fresh target.protobo guide, jump to the fifth component placement and confirm that the preceding four appear yellow. Confirm one earlier component and revisit the fifth to check that only its confirmed predecessor uses normal materials. Repeat on a later wire or bridge to check that earlier routed work carries forward.

### Native feedback: compact, numbered checklist

The inspector shows sequential substep rows with individual checkboxes and details for the active substep. Finished wire has its own row and confirms or clears the preparation group when checked. The footer uses the same numbering and offers Mark all as complete at the final substep. Full Docker verification passed for `4c85ebff50b58eb4b9d6123733bf9674b3d5ddb0` (run 43519095061). Native check: open a routed task with at least 10 substeps in target.protobo. Check numbering, individual toggle behavior and the final Mark all as complete action.

### Native feedback: keep task completion visible

Mark all as complete is available from any unfinished substep in the viewport footer and in a fixed action area below the scrollable checklist. It replaces Next on the final substep. Both buttons confirm only the selected task. Full Docker verification passed for `25c8cbdf8c6e810bdf836cd6af14b359dcea08ee` (run 43521268230). Native check: select Flip to solder in the J3 wire task and verify both completion controls are visible, then use either control to confirm all rows for that task.

### M7 native feedback: orbit performance

The owner approved the native M7 behavior and reported slower orbiting in a populated guide. Static guide wire surfaces are batched by material finish and retain CAD geometry and warning colors. Transparent mode keeps individually sorted wires. Static solder barrels and fillets use instancing. Guide mode skips editor hit filtering and ray bounds while retaining viewport navigation controls. Full Docker verification passed on `26e65596bb6f567fec96f80b7f4c87a6ab74d034` (run 43522496168). Native check: orbit and zoom the same populated step in target.protobo, then verify warning colors and ordinary CAD navigation on returning to 3D Circuit. Native orbit performance and the separate multi-board coverage check remain open.

### M7 joined-board coverage and M8 shared-joint playback

The insertion regression exercises a wire joining rotated board instances and checks both world-space anchors and replay deduplication. The first M8 viewport increment animates the existing shared-end twist shape at the planned hole and gives wire flip and solder substeps playback. The twist plays just below the board, with no change to the checklist. Full Docker verification passed for `fc08531e12b28bdfd75e5a6ebb6743e1ee81493a` (run 43524334467). Native check: open a wire task with a Twist row in target.protobo, play Twist, Place wire bundle, Flip to solder, and Solder. Inspect the shared site and the later joint while scrubbing. Deferred-joint guidance and the complete shared-hole acceptance gate remain open.

### M8 native feedback: animation sequence audit

| Sequence | Source review and outcome |
| --- | --- |
| Reference dot and access review | The mark belongs to the board. Review uses camera focus on saved geometry. |
| Component Align → Install → Flip → Solder | Align ends at the insertion start offset. Component placement starts on top, so the explicit physical flip stays and its final pose matches component solder playback. |
| Cut → Strip → Mark → Bend → Finished wire | Preparation is isolated from the board. The finished sketch shows the saved route. Next, replay, and checklist confirmation remain separate. |
| Twist → Place wire → Solder | Twist and placement use the underside camera with the board in its CAD pose. The planner had inserted an extra physical flip between placement and solder. Wire-owned solder now uses the same underside orientation as placement. |
| Adjacent-pad bridge | The camera already opens on the underside. Standalone bridge tasks no longer generate a redundant flip; pad-first animation and completed solder remain. |
| Camera and replay | Placement shortcuts reset playback. Manual orbit interrupts automatic framing without stranding queued playback. Completed wire and bridge geometry remains static when revisiting a step. |

Native visual checks remain open for the twist preview's full bundle fidelity, the solder tool and contact timing, and transitions between component-side and underside tasks. This audit covers source and automated checks. Full Docker verification passed for `5a588d6a284a2e003d87e49852680fe73f0b092b` (run 43526343949). Native check: open the first J3 bridge and the first wire solder step, check that unrelated routes stay hidden, then play Place wire through seating and proceed directly to Solder on the same face.

Native follow-up: the planner now walks the task sequence and pulls forward only the operations each step depends on. This keeps later wires out of early bridge, placement and solder previews. The routed fixture checks the first bridge against the exact install prerequisites of its two pads, and checks the first wire's solder step against its bundle. Wire insertion updates its moving group on the render clock while the timeline updates at a lower rate. Native placement smoothness remains to be checked.



### 14 November: one visible assembly sequence

Replaced the recursive task walk with `sequence.ts`: stable Kahn scheduling with ready heaps, explicit unresolved dependency reporting, and presentation groups derived directly from the scheduled operations. A genuine later return is a named continuation retaining its original source identity and stable operation IDs. Task flattening must exactly equal the execution array. Next/Previous moves in this array; task completion advances forward before revisiting skipped earlier work. Both panels resolve the same task IDs and source identities.

Bridge pad readiness now refers to installed physical contacts. Bridge playback owns pad tinning and joining, rather than depending on generic solder actions that pre-completed the pads and silently pulled future work into the scene. The inspector names later tasks that finish deferred shared connections.

`projectBuild(..., true)` renders only the prefix before the active operation, even if later actions have been checked. The current action remains available for Replay. The ledger-only projection is retained for inspection without a historical cursor. This corrects the earlier claim that one future wire was acceptable at a visually first bridge.

Tests cover the full routed target at every operation boundary with empty and fully checked ledgers, exact sidebar/timeline agreement, dependency ordering, backward navigation, Kahn determinism, cycles/missing prerequisites, task continuations, and forward completion navigation. Existing bridge tests now assert contact placement before bridge-owned solder rather than encoding the old error. A local Node smoke check of the scheduler passed. Full TypeScript/Vitest/build/Rust verification is pending the configured Docker runner; this partial workspace has no npm dependencies. Native acceptance is NOT RUN.

Native gate: open target.protobo on p9. The J3 pin 3 route must visibly precede its dependent J3 pin 4-to-3 bridge. Inspect the first wire placement at t=0, 0.5 and 1; inspect the bridge at t=0, 0.5 and 1 and Replay. Jump backward after marking later work complete: later geometry must disappear while checkmarks remain. Jump forward: only preceding work appears, yellow when unconfirmed. Confirm a middle task: Continue should advance forward before returning to earlier skipped work.


Verification follow-up: the local Node execution of the real planner/projection passed all 370 solder-only and 446 thin-wire operation boundaries with both empty and fully checked ledgers. The solder-only target resolves to 131 task rows, 44 installed insulated wires, 76 bridges and 11 components. The J3 routed wire precedes its bridge in those rows. Another local check passed 500 generated DAGs for dependency order, deterministic scheduling, unique continuation identities and exact task flattening.

Docker run 43536070768 on 7ba0550 found a narrowed-away bridge fallback, an overly broad BuildPlan test cast, and one old viewport assertion expecting early pad tinning. All three are corrected in the follow-up. The other 570 Vitest tests, tooling and Rust checks passed; the new head still requires a full passing run. The inspector keeps deferred-joint detail collapsed, and completing the final remaining task opens the last operation at its final frame so the completed board is visible.


Final verification for this correction: full `npm run verify:local` PASS on `d0f8b59831e0498425431b5cff82a31d9b6e3d1d`, [Docker run 43536587194](https://github.com/tricko3D/protocad/actions/runs/43536587194). The job log reports 110 Vitest files / 571 tests passed, plus tooling self-tests, TypeScript, frontend production bundle, Tauri icon generation, routing-core tests and Rust unit tests. The code is on p9 only. The final checkpoint commit changes documentation only. Native t=0/intermediate/t=1, Replay, backward historical projection and task navigation remain unverified until the owner runs the gate above. M9 persistence/PDF and remaining M8 native animation fidelity are unchanged.

### 14 November: solder cue artwork

The Phase 9 Build Guide cues show “Do not solder yet” on wire seating and “Solder now” on soldering and bridge steps. Recolored the approval ring in `public/solder-allowed.svg` to match its checkmark. Before/after renders at 54 px and full SVG size confirmed that the artwork outside the ring is pixel-identical. Docker verification and native Build Guide visual acceptance are pending for this change.

The solder cue now has a centered row beneath playback. Prerequisite navigation names the destination task and operation and uses direct unchecked dependencies. At Place wire, generic component-first ordering dependencies are omitted from the shortcut while wire preparation and twists remain eligible. The planner and completion ledger are unchanged. Five focused navigation scenarios passed. Docker and native UI verification remain pending.

The Build Guide footer now expands to fit its details without an internal scrollbar. An unchecked prerequisite appears as substep 0 with its named jump action. It has no checkbox and stays outside the physical operation count and progress. Next previews the physical substep, and Previous returns to its prerequisite prompt. The left Place components heading shows the share of component tasks fully checked in that section. TSX transpilation and six focused prerequisite/progress checks passed. Docker verification and native layout acceptance are pending.

Native follow-up: row 0 in the right Build Guide details panel now opens the named prerequisite directly. The centered footer shows the red solder cue at substep 0 and Place wire, and keeps it on solder and bridge previews while their prerequisite is unchecked. TSX transpilation, panel action placement and five cue states passed locally. Native acceptance and Docker verification are pending.

Removed the virtual prerequisite substep and jump action after native review. The centered red cue remains on Place wire and on solder or bridge operations with unchecked direct prerequisites. Navigation uses the physical substeps. TSX transpilation and five cue cases passed locally. Native and Docker verification are pending.

Finished wire follow-up: removed the duplicate Place wire and Show finished wire shortcuts. Skip to finished wire now sits inline with playback. The finished-wire dimensioned projection rotates around two view axes by dragging or using arrow keys, with dimensions drawn from the same source geometry. Both TSX files transpiled and the projection check confirmed that either rotation axis reveals an out-of-plane segment. Native layout, interaction and Docker verification remain pending.

Solder cue correction: solder and bridge operations show the green Solder now cue based on the current action. Unchecked completion entries no longer override that instruction. Place wire shows the red Do not solder yet cue. Verified the action predicate for solder, bridge, placement, bend and missing operation kinds. Full build and native validation remain pending.
