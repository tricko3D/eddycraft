# Phase 9: Interactive Build Guide

Implementation branch: `phase9-build-guide`. Based on the renamed Protobo `dev` baseline.

The assembly tab exposes Build Guide, a separate read-only workspace with a slide/substep navigator and no Properties inspector. Browser navigation and physical completion are separate actions. The guide retains ordinary 3D camera controls, board-face switching, focused objects, pin labels, CAD-style millimetre/hole-offset dimensions and board reference dots.

## Construction sequence

Preparation presents full-project review separately from the disclaimer, followed by exactly two broad visual reviews: placement/orientation and wiring/assembly access. Conservative findings highlight the relevant parts and wires together in 3D without per-wire confirmations. A single option schedules under-component wire groups before components. No/Not sure keeps review pending. Component meshes stay opaque; footprint/pin/dimension labels are limited to the current placement step, and bend labels to bend steps.

Components normally precede wires. Wiring sorts bridges first, then groups by their maximum height above their board face. A shared-hole group can span heights and is deliberately prepared together. Each wire has cut, strip/mark and numbered bend substeps; same-face ends sharing a hole are twisted together before insertion. Solder readiness belongs to the joint and depends on every participating insertion and component placement. Shared component pins are explicitly left unsoldered. Completion cannot advance over unmet physical prerequisites, and unchecking a prerequisite clears dependent completion. Free-standing solder taps currently block starting the generated guide because their assembly sequence needs separate design.

Each wire has its own cut, strip/mark and bend substeps with its actual colour swatch and diameter. There is no global measurement form. Default preparation uses centerline length plus 3 mm at each end for joining and trimming, stripped 5 mm from each end (bounded for short wires); explicitly modeled stripped sections are retained. These are standard preparation allowances, not inferred measurements or exact finite-radius developed lengths. Existing saved custom allowances remain readable.

## Persistence and changes

`ProjectDocument.buildGuide` is optional, versioned and validated. It stores preparation answers and allowances, completed operation IDs, the current operation, review acknowledgments and a physical-design baseline. Guide progress is saved with the project and included in the existing private recovery path, without becoming an undoable CAD edit.

When physical assembly starts, the accepted access questions are frozen so late background model loading cannot silently change the reviewed procedure. A geometric edit to a started build is held at the store mutation boundary until a prominent warning is accepted. The previous physical reference and progress survive undo/redo. A changed design displays a blocking stale-reference warning in guide mode and identifies affected objects. Starting a new guide clears progress only after an explicit warning; save a separate project copy to retain an earlier build record.

## PDF

The guide exports a vector PDF of footprints over the board outline and hole grid at 1:1 millimetre scale. Separate mirrored pages are generated for solder-side components. Larger boards use overlapping A4 tiles without scaling. Every page includes physical face identification, reference-dot labeling, actual-size printing guidance and a 50 mm verification line. The native save command accepts PDF output only. QR generation, mobile/AR alignment and a standalone 3D guide export are deferred; steps refer to stable project object IDs for later reuse.

## Validation and remaining acceptance

Automated coverage exercises joint dependencies, deferred soldering, early wire insertion, shared-hole fit, wire measurements, rotated board references, completion invalidation, persisted progress, edit protection and PDF structure/tiling. All 526 tests pass across 97 suites; production frontend compilation passes. A generated fixture PDF was rendered and visually inspected; its A4 media box, print scaling preference and vector coordinates were checked.

Interactive Chromium validation is blocked in the current execution environment by a socket permission error. Windows/macOS native execution, native PDF save, real model rendering and physical print-scale/assembly acceptance remain pending. No signing/notarization or Phase 10 performance/DRC overhaul is included, and this implementation is not claimed to be owner-accepted.
