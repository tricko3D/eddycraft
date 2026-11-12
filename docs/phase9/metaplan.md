# Phase 9 Rebuild: Metaplan

Status: **Planning the implementation plan, not implementing Phase 9.**

## Mandate and baseline

- Begin from the **`dev`** branch only.
- Do not read, compare against, cherry-pick, copy, or depend on the previous Phase 9 implementation.
- Keep **`dev`** unchanged until separately reviewed and approved.
- This planning branch starts directly at the recorded `dev` commit. It contains documentation only.
- Treat [requirements.md](./requirements.md) as the fixed 19-section requirements baseline.
- Do not introduce features, guessed geometry, standard stripping lengths, additional wire allowances, or new viewport components without source evidence and explicit justification.
- Implementation does **not** begin until the actual implementation plan and acceptance criteria have been reviewed.

## How I will build the implementation plan

### 1. Audit the existing application on dev

Read only what is needed to identify the existing CAD workspace, scene renderer, camera controls, panels, 3D component models, physical-wire model, stripping model, twisted-wire geometry, solder geometry, electrical graph, project persistence and test infrastructure.

**Output:** a factual reuse inventory: module, responsibility, stable interface, relevant limitation, intended use. Record what can be reused as-is. Flag unknowns rather than writing replacements.

### 2. Build a requirements-to-code traceability matrix

For every requirement in the 19 sections, record its identifier, expected user-visible behaviour, source-of-truth data, existing `dev` module(s), minimal integration point, validation method and dependencies. Separate requirements that need new orchestration from those already implemented in the CAD editor.

**Output:** a complete matrix with no unaccounted requirement and no invented alternative interface.

### 3. Establish the exact design-data contract

Document how a complete `ProjectDocument` provides boards, placements, physical wires, points, exposed intervals, bends, holes, nets, labels, shared joints and component leads.

Specify how an existing wire can be **conceptually straightened and unstripped** for animation, then reconstructed into the **same** design wire. All cut, strip and bend measurements must derive from that exact input. Existing geometry and source data are never mutated by instruction playback. Distinguish geometric truths from physical assumptions and explicitly surface missing data.

**Output:** a data contract with round-trip invariants and real project examples from `dev`.

### 4. Define the physical assembly state machine

Write the user's journey from terms and board reference marking, through review, into progressive construction, and finally inspection. Model independently: stage navigation, physical completion, material visibility, component insertion, individual wire preparation, wire installation, twist dependencies, board flipping and solder readiness.

For every stage and substep, define what is visible, what can animate, what is physically installed and what is merely a preview. Explain ordering exceptions for obstructed wires. Specify exactly when the left browser changes, when the centre arrows advance and what happens when navigating backward.

**Output:** a hierarchical task tree, state transitions and dependency rules. No component or wire may be shown installed before its physical installation state.

### 5. Specify animation contracts before animation code

For board marking, component alignment/insertion, pin insertion, board flipping, cutting, stripping, insulation marking, meaningful bends, wire insertion, twisting and soldering, document the **start state**, **end state**, **existing geometry reused**, **interpolation**, **camera framing**, **dimension annotations**, **playback controls** and **replay behaviour**.

The final frame must match the design model. Wire stripping must match the design's exposed intervals, and markings must sit on insulation. Ignore trivial terminal-entry bends as instructional actions without changing the physical wire. Soldering must identify the exact board hole and its contributing conductors.

**Output:** a small animation specification per operation, with testable visual examples.

### 6. Design only the minimal CAD integration

Identify how the guide will reuse Protobo's existing header, tabs, side panels, normal viewport, camera/orbit controls, component models, wires and materials. Plan one guide controller and read-only presentation state, not a duplicate application or rendering engine. Define what can be derived at runtime rather than copied into a parallel data model.

**Output:** a proposed module map and API boundaries, explicitly listing what **will not** be duplicated.

### 7. Plan verification before scheduling implementation

Select representative real `dev` projects covering multiple components, routed wires, both board faces, exposed spans, multi-bend wires, shared holes, solder bridging, inaccessible wiring, joined boards and save/resume.

Specify automated assertions for source-data fidelity, bend filtering, assembly dependency order, completion/visibility, accurate pin/net labels, state persistence and design-change warnings.

Specify visual/native checks for animation alignment, camera freedom, materials, visible dimensions, wire-only preparation, progressive scene population, and real insertion/twisting/solder demonstrations. Identify which checks can run in CI and which require a native test run with screenshots or recording.

**Output:** fixture matrix, automated test plan and visual acceptance checklist. No claim of success without running the corresponding check.

### 8. Break implementation into small, reviewable milestones

Propose milestones ordered by dependency, not by visual appeal: shared-data contracts and planner, native UI flow, review and source-data overlays, progressive scene reconstruction, wire preparation, component installation, wire installation/twists, soldering, PDF/progress/invalidation, then end-to-end verification.

Each milestone must specify the affected modules, requirements satisfied, acceptance tests, and rollback boundary. Avoid combining unrelated work into large speculative commits.

**Output:** a scoped implementation plan. It is a proposal until reviewed.

### 9. Review gate

Before implementing, present the entire plan for review. Any disputed ambiguity should become an explicit question or a documented choice, never an invisible assumption. Commit the approved plan separately from the implementation.

**Output:** an approved plan and an initial small implementation milestone. No code changes during the metaplanning stage.

## Planning quality gates

The plan is ready for implementation only when:

1. Every sentence in the 19-section requirements document has an owner, integration path and acceptance check.
2. Every animated object uses a documented, original design datum and the existing CAD visual pipeline wherever available.
3. The plan proves how construction can progress from a visually empty board to the final design without exposing future parts.
4. The plan explains both routine component-first work and justified wire-first exceptions.
5. The plan defines exact wire strip intervals and physical bend actions without invented lengths.
6. The proposed UI remains the normal Protobo workspace, with central substep arrows and an independent playback timeline.
7. The plan has explicit native visual validation, not just TypeScript or unit-test completion.
8. Milestones are independently testable, reviewable and reversible.

## Scope of the first repository change

This planning-only commit contains exactly two documents:

- `docs/phase9/requirements.md`
- `docs/phase9/metaplan.md`

It does not create or edit application code, open a merge into `dev`, or incorporate work from the earlier Phase 9 branch.
