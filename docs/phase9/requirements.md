# Phase 9: Interactive Build Guide, Agreed Requirements

**Canonical requirements for p9.** These 19 sections preserve the full previously agreed feature list. The architectural and implementation decisions are specified separately in [implementation-plan.md](./implementation-plan.md).

**Source:** the user's explicit instructions. The finished design is the sole source of geometry, dimensions, electrical connectivity and material data. This document describes required behaviour, not existing implementation.

## 1. Integration with Protobo

- Build Guide is a mode inside the existing CAD application.
- Reuse the existing application header and toolbar.
- Reuse the existing left and right panels.
- Reuse the existing 3D viewport and rendering system.
- Preserve the normal camera rotation, zoom and pan behaviour.
- Reuse the existing camera and visibility controls.
- Preserve the existing component models and materials.
- Preserve the existing wire geometry, insulation and copper textures.
- Do not introduce another application interface.
- Do not introduce duplicate viewport controls.
- Do not colour selected components green.
- Do not place floating labels over the board.
- Allow users to return to the normal CAD view.

## 2. Guide workflow

- The guide follows a linear, wizard-style workflow.
- The user must accept the disclaimer before continuing.
- Continue remains disabled until the required confirmation is given.
- The next stage opens automatically when Continue is pressed.
- Preparation and review happen before physical assembly begins.
- Review the board's component orientation.
- Review potential wiring, soldering and insertion problems.
- Keep the original component and wire colours during review.
- Allow normal viewport visibility controls during review.
- Avoid hundreds of individual confirmation questions.
- Explain identified problems clearly.
- Do not use unexplained checkboxes for physical construction instructions.
- Once review is complete, begin the physical assembly sequence.

## 3. Physical reference dot

- Animate a Sharpie marking a dot on the physical board.
- The dot is a flat painted circle, not a sphere.
- Place the dot at the indicated reference corner.
- The dot identifies the component side and forward direction.
- Explain this meaning to the user.
- Perform this animation during the review stage.
- Keep the dot visible in subsequent assembly stages.
- Preserve the dot's position when the board is flipped.
- Support the reference mark on each board.

## 4. Assembly hierarchy and navigation

- The left panel displays major assembly tasks.
- One component is one major task.
- One wire is one major task.
- Give each major task its own sequential substeps. Derive task order from the execution sequence. When physical dependencies require returning to a task, expose an explicit named continuation instead of silently interleaving future work.
- Do not list individual substeps in the left sidebar.
- List the selected wire’s intermediate preparation substeps in the right panel and highlight the active substep.
- Display the current substep beneath the viewport.
- Use left and right arrows to navigate substeps.
- Support keyboard arrow navigation.
- Allow navigation backward and forward.
- Show the current substep number.
- Keep Mark all as complete visible in the task inspector and the viewport footer while the task is unfinished. On the final substep it replaces Next. It confirms the current task and advances to another unfinished task when available.
- Show task status in the left panel and numbered, individually checkable substeps in the right panel. Give Finished wire its own row. Show details for the current substep.
- Keep physical completion separate from viewing. Let the builder navigate, play and confirm tasks freely. Dependencies determine the visible instruction order; confirmation is advisory and never gates navigation.
- Track completed work.
- Save build progress between sessions.

## 5. Physical assembly order

- Build the physical board progressively.
- Start with an empty board.
- Show only components and wires already installed.
- Never display the entire finished circuit during an early assembly step.
- Add each component or wire when its installation step occurs.
- Keep previously installed objects visible.
- Use actual geometry and accessibility to determine installation order.
- Normally place components before wiring.
- Install particular wires earlier when a component would obstruct them.
- Present these exceptions as separate, explained steps.
- Do not move all wires before components unnecessarily.
- Respect physical access for inserting and soldering wires.
- Handle solder bridges and wiring levels in the correct sequence. The initial guide supports bottom-side wiring and underside wire soldering. Surface other wire faces as outside the current guide scope.
- Make adjacent-pad bridges with solder alone. Apply solder to both pads before making the bridge.
- Distinguish preparing, inserting, twisting and soldering.

## 6. Component placement instructions

- Display one component as the current installation target.
- Show its actual 3D model.
- Identify the component by its reference and value.
- Show its correct board face.
- Show its orientation and pin numbering.
- Identify pin 1 where applicable.
- Relate its position and orientation to the reference dot.
- Draw dimension lines directly on the board.
- Show distances in millimetres.
- Show hole counts and relevant placement offsets.
- Keep annotations readable and unobstructed.
- Do not display components that have not yet been installed.

## 7. Component installation animation

- Show the component aligned with the correct holes.
- Animate the component approaching the board.
- Animate its actual pins entering the holes.
- Show the component reaching its final installed position.
- Keep previously installed components and wires in place.
- Animate the entire physical board flipping over.
- Reveal the pins protruding through the solder side.
- Animate soldering the individual pins.
- Keep all these operations within the component's major task.
- Navigate between them with the central substep arrows.

## 8. Wire identity and source data

- Every wire must come directly from the existing CAD design.
- Do not invent new wire geometry.
- Use the actual wire diameter.
- Use the actual wire colour.
- Use the existing insulation and exposed-copper geometry.
- Use the actual wire length.
- Use the actual bend positions and directions.
- Use the actual exposed-copper intervals.
- Use the actual wire endpoints.
- Use the actual electrical net and pin connections.
- Give wires descriptive names.
- For example, **ESP32 GND to TMC2209 GND**.
- Do not identify wires only as Wire 28.
- Use the same process for manually routed and autorouted wires.

## 9. Wire preparation workflow

- Wire preparation belongs inside that wire's major task.
- Show only the current wire during preparation.
- Hide the board and all other components and wires.
- Start by showing the straight, unprepared wire.
- Conceptually derive this straight wire from the actual finished design.
- Show the exact cutting length.
- Animate the cutting operation.
- Show the exact insulation sections that need removal.
- Animate the insulation being stripped away.
- Show the exposed copper appearing.
- Use saved Strip-tool sections when present. For an insulated wire without them, use the copper already visible in the normal CAD tube, including its terminal leads.
- Do not invent extra end allowances.
- Do not ask for unexplained tail-length inputs.
- Always end wire preparation with a Finished wire substep, including for straight wires. Show a CAD sketch with separate linear dimensions and angular arcs.
- Place the one-time finished-wire jump and the skip-preparation control beneath the viewport. Both paths show the same dimensions.
- Do not represent stripped ends with spheres.
- Preserve the existing wire material and thickness.

## 10. Wire reference marking

- Animate a Sharpie marking one end of the wire.
- Mark the **insulation**, not the exposed copper.
- Keep the mark visible during subsequent preparation.
- Use the mark to identify the starting end.
- Measure the first bend from the wire tip at that end, then measure each subsequent bend from the previous instructed bend.
- Make it clear which end is marked and which is unmarked.

## 11. Wire bending animation

- Demonstrate bends sequentially.
- Derive every bend from the actual wire route.
- Preserve bends already completed.
- Animate the remaining wire into the next required shape.
- Show the bend location.
- Show the bend angle.
- Show relevant distances in millimetres.
- Use CAD-style dimension lines and arrows.
- Frame the wire so the bend is easy to see.
- Show the correct bending plane and direction.
- Do not add separate instructions for trivial terminal bends into board holes.
- Keep meaningful bends that shape the physical wire route.
- Do not simplify multi-bend wires into inaccurate straight-line animations.

## 12. Wire insertion animation

- Return to the physical board after wire preparation.
- Show only previously installed wires and components.
- Introduce the current prepared wire.
- Animate the wire moving towards its installation position.
- Show its ends aligning with the correct holes.
- Animate its ends entering the holes.
- Show the wire settling into its actual route.
- Keep its real bends, material and stripping.
- Add it to the visible assembly after installation.
- Continue building the wiring one wire at a time.
- Do not reveal future wires.

## 13. Shared holes and twisting

- Detect wires sharing the same solder hole.
- Preserve their physical installation dependencies.
- Prepare each wire separately.
- Use the CAD view’s shared-end detection to identify which underside ends to twist together.
- Distinguish marked and unmarked ends.
- Twist the prepared shared ends together before inserting the bundle into the hole.
- Animate the exposed ends being twisted together.
- Use the existing twisted-wire geometry.
- Do not solder a shared hole before all required conductors and pins are installed.
- Explain when a connection must remain unsoldered.

## 14. Soldering instructions and animation

- Soldering is a substep within the relevant component or wire task.
- Do not create unrelated standalone soldering tasks.
- Identify the exact hole being soldered.
- Highlight that hole directly on the physical board.
- Identify the relevant component pin or wire ends.
- Show dimension lines or distances to locate the hole.
- Do not cover the board with floating text labels.
- Show the board from the correct soldering face.
- Animate the solder being applied around the actual connection.
- Show the solder joint forming.
- Use the existing solder material and geometry.
- Do not use a growing metallic ball as the entire soldering demonstration.
- Keep the soldering animation short.
- Preserve the appropriate animation speed.
- Defer soldering when additional wires or component pins must enter the same hole.

## 15. Assembly-access review

- Analyse potential wire and component access conflicts.
- Identify wires obstructed by components.
- Identify difficult soldering positions.
- Identify close wire crossings and shared-hole constraints.
- Show the exact affected wires in the viewport.
- Highlight the relevant component or obstruction.
- Allow the user to inspect one problem at a time.
- Focus the camera on the relevant area.
- Keep normal camera controls available.
- Explain why the identified area might cause a problem.
- Ask whether physical insertion or soldering is possible.
- Suggest rerouting or a larger board when access is inadequate.
- Do not simply state that a number of conflicts was found without identifying them.

## 16. Animation playback

- Put animation playback controls beneath the viewport.
- Use a Play/Pause button.
- Include a visible timeline.
- Allow the animation to be replayed.
- Allow the user to move through the timeline.
- Keep playback separate from substep navigation.
- Do not restart the entire guide just to replay an animation.
- Keep animations synchronised with the current physical construction state.

## 17. Printable placement guide

- Provide a printable 1:1 scale PDF.
- Show the actual board outline.
- Show the hole grid.
- Show component footprints.
- Show component orientation.
- Include the reference dot.
- Include a scale-verification measurement.
- Preserve exact physical dimensions.
- Support printing at actual size.

## 18. Progress and design changes

- Track each completed physical operation.
- Save progress inside the project.
- Allow users to resume their build.
- Allow users to revisit previous instructions.
- Detect changes to the CAD design after assembly has started.
- Warn when changes affect the physical construction.
- Identify affected components, wires and joints.
- Do not silently discard existing build progress.
- Do not treat viewing an instruction as completing it.

## 19. Overall construction behaviour

- The guide is a simulation of physically building the designed circuit.
- The finished CAD design is the source of truth.
- Preparation does not count as installation.
- Reviewing an object does not count as installation.
- An object appears in the physical assembly only when its installation operation is reached.
- Every assembly substep shows exactly the physical results of the preceding operations in the visible sequence, plus its current animation. Shade unconfirmed earlier work yellow. Future work stays hidden even if checked complete; backward navigation preserves the ledger.
- All animations use the existing geometry and materials.
- The assembly grows progressively from an empty board to the finished circuit.
- The interface remains Protobo throughout the entire process.

