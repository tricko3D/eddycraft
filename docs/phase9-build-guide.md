# Phase 9: Interactive Build Guide

Implementation branch: `phase9-build-guide`. Based on the renamed Protobo `dev` baseline.

The assembly tab exposes Build Guide, a separate read-only workspace with a slide/substep navigator and no Properties inspector. Browser navigation and physical completion are separate actions. The guide retains ordinary 3D camera controls, board-face switching, focused objects, pin labels, CAD-style millimetre/hole-offset dimensions and board reference dots.

## Construction sequence

Preparation runs as a linear wizard: responsibility acceptance, animated board reference-dot marking, then two broad visual reviews: placement/orientation and wiring/assembly access. Conservative findings highlight the relevant parts and wires together in 3D without per-wire confirmations. A single option schedules under-component wire groups before components. No/Not sure keeps review pending. Component meshes stay opaque; footprint/pin/dimension labels are limited to the current placement step, and bend labels to bend steps.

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


## Wizard and assembly demonstrations (12 November follow-up)

The revised guide uses an explicit linear flow. Accepting responsibility enables the central **Next** control, which progresses through reference-dot marking, orientation review, wiring/access review, and conditional under-component wire explanation. The left sidebar is optional navigation; central Previous/Next and left/right keyboard arrows can traverse the screens. Normal material shading remains in reviews, with a full visibility menu. Physical completion is recorded separately from browsing.

A specific wire-overlap access finding automatically schedules the affected group before its obstructing component. The former global "install wires beneath components" checkbox is removed. Access findings are saved when assembly starts so late model loading cannot silently change the order.

Wire cut, stripping, Sharpie marking and bending steps render **only the current wire**, with all boards, components, other wires, and grids hidden. Marking one end is a dedicated operation, and each bend is measured from that marked end. The cut view is straight and the bend animation progressively rotates the subsequent segment. The wire's normal colour is retained.

Component placement, solder application and physical board flips have animated guide overlays. Flip substeps rotate the **actual board, component, and wire scene together** using the existing board geometry and selected component models. Each solder operation is a unique dependent substep nested within the relevant component/wire task, not a standalone sidebar slide. Solder-side choice and joint indicator height depend on which face the leads enter.

The 1:1 PDF exporter, physical completion guard, saved progress, and design-staleness warning remain in place.

**Validation status:** The 526-test/97-suite result documented above applies to the earlier Phase 9 baseline before this follow-up. New code and updated tests were committed but could not be executed in the current connected GitHub-only environment (Actions has no runs on this branch). A current frontend build, Windows/macOS native launch, and direct interactive visual/physical acceptance are outstanding. This branch stays a draft and is not considered owner-accepted.
