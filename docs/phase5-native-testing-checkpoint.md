## Final three native retests (November 10, 2026)

The previous acceptance checklist is passed by the owner except for the three
issues below. Run these against the newest `phase5` commit, not the old PR #20.

- [ ] **Detach marker at a joined edge:** In Board edit mode select either
  board of a joined pair. The orange puzzle pieces and red separation strike
  stay centered across the two physical boards, draw in front of both boards
  from above, below and oblique views, keep facing the camera and remain
  clickable. Separating the boards works.
- [ ] **Undo deletion is instant and camera-stable:** Add and rotate a secondary
  board, then pan and zoom away from the initial perspective. Delete the
  secondary board and Undo/Redo its removal in and outside Board edit mode.
  The original camera orientation, pan and zoom are preserved, and bringing
  the board back does not produce a noticeable one-second freeze. Adding or
  explicitly rotating a board can still frame the assembly appropriately.
- [ ] **SVG face toggle beside projection:** The old 3D board-normal arrow is
  absent. A borderless 32×32 SVG icon sits directly to the left of the
  Perspective/Orthographic icon. Clicking it flips Component/Solder view,
  updates its arrow, remains usable with the camera and projection controls,
  and displays an appropriate accessible tooltip.

**Completion gate:** all three native retests pass and
`npm run verify:local` succeeds on the current branch. Only then is
Phase 5 owner-accepted and PR #21 ready for merge into `dev`.

# Phase 5 native testing checkpoint

**Branch:** `phase5` (consolidated Phase 5 + Phase 5.33). **Status:** fixes committed, new native acceptance and full local verification pending. Do not merge into dev until both pass.

This is the **current Phase 5 + Phase 5.33 behavior**, not the superseded Phase 5 inspector/legacy wire workflow. Keep GitHub Actions disabled. A recent `npm run verify:local` report from an earlier commit is not proof that this checkpoint passes.

## How to record a run

Run the cases **in order, one at a time**. Each has one small action and one visible expected result. Send back a result like `05 PASS` or `05 FAIL: clicking the cube moves the last segment`. Stop on a failure that prevents later cases, rather than guessing results. If a feature needs a KiCad import or a second board you do not have prepared, mark `N/A`.

**Base project:** open or import an ordinary KiCad project with a drilled perfboard, at least two exposed holes a few columns apart, and one placed component. Where nets or airwires are tested, use a project with two placed pins sharing a named net. Begin each block in a fresh project or undo the previous destructive change as needed. Use the 3D Assembly view unless the case says otherwise.

## A. Editing and first wire (01-07)

- [ ] **01. Board selection:** Click an empty green substrate region. **Expected:** no board selection in the 3D viewport; choosing the board in Assembly Browser still selects it.
- [ ] **02. Hole picking:** Click an exposed drilled hole. **Expected:** that exact visible hole is selected, not a component or an invisible hole underneath.
- [ ] **03. Enter Wiring:** With that hole selected, press `W`. **Expected:** a wire starts at the hole; Wire toolbar and Accept/Discard are present; open-tip extrusion arrows appear automatically.
- [ ] **04. Extrusion:** Pull a horizontal arrow once. **Expected:** only the open endpoint advances by one snapped step, the start hole stays anchored, and the arrows follow the new last vertex.
- [ ] **05. Stop at substrate:** Pull the open endpoint toward and then beyond the opposite face of the board. **Expected:** any move that would cross the substrate is rejected.
- [ ] **06. Nearby hole:** With an open tip lowered close to a target hole, click the nearby hole. **Expected:** a collision-free completion is found when unobstructed, possibly retracting the unfinished final lead, without crossing through the board.
- [ ] **07. Re-enter a wire:** Select an unfinished wire, leave and re-enter Wire editing using `W`. **Expected:** its extrusion gizmo appears automatically at its open tip.

## B. Edges, vertices and the reported regression (08-15)

- [ ] **08. Stable hover:** Move slowly along a wire edge and hold the pointer still. **Expected:** black/yellow hover stripes stay stable, without flashing.
- [ ] **09. Pencil hover:** In Wire mode click Pencil beside Pliers, then hover along the middle of a long wire edge. **Expected:** a translucent cube previews valid vertex positions, snapping to the physical grid. The S menu no longer offers Add vertex at cursor.
- [ ] **10. Pencil inserts cube:** Click a valid snapped cube preview. **Expected:** a permanent neutral cube appears immediately while Pencil remains active. The new cube is **not selected**, and no gizmo appears.
- [ ] **11. Added cube cannot be pulled:** Exit Pencil with Escape, then click the inserted straight cube. **Expected:** no vertex selection or drag gizmo; the wire stays unchanged. A genuine bend vertex still has its normal editing gizmo.
- [ ] **12. Undo/Redo insertion:** Undo the new straight vertex, then Redo. **Expected:** Undo removes the cube; Redo restores it at its snapped position without changing bends.
- [ ] **13. Vertex review on Accept:** Leave Pencil, click empty space, then Accept the Wire edit. **Expected:** a compact merge review appears. Cancel preserves the existing straight vertices without exiting Wire edit.
- [ ] **14. Geometry selection:** Click an edge, then Ctrl-click (Cmd-click on macOS) a vertex or another edge. **Expected:** additive selection affects only those geometric elements; their grouped gizmo acts on that selection.
- [ ] **15. Whole-wire selection:** Shift-click the wire. **Expected:** the whole conductor becomes selected, without changing its soldered anchor locations.

## C. Picking, disconnecting and joining (16-19)

- [ ] **16. Wire over pad:** Hover/click a visible wire directly in front of a pad, then rotate the camera so the pad is unobstructed. **Expected:** the front wire wins first; only the newly visible pad becomes selectable after rotation. Hidden rear layers are not cycled through.
- [ ] **17. Occupied-hole W:** Select a drilled hole that already hosts a completed wire on the visible face and press `W`. **Expected:** a compact 2D screen-space Disconnect icon appears at the cursor, not a 3D mesh. No Start Branch is offered because only one wire is allowed per hole per face.
- [ ] **18. Disconnect:** Use Disconnect on a finished wire. **Expected:** only that end detaches, the last descending lead is removed up to its previous bend, and the new open tip has extrusion arrows. The same action can be opened by selecting a connected wire endpoint while editing.
- [ ] **19. Join two wires:** Make two separate wires with open endpoints, activate one open endpoint, then click the other. **Expected:** `Join wires` appears on hover and, when physically valid, one continuous conductor retains both original board anchors.

## D. Pliers and geometry rejection (20-24)

- [ ] **20. Pliers/Pencil exclusivity:** During Wire mode activate Pliers, then Pencil, then Pliers. **Expected:** only one tool is active, Pliers remains available only during Wire editing, and there is no detached-piece dialog.
- [ ] **21. Cut snap:** Move the scissors pointer slowly along a wire. **Expected:** the translucent red cut plane jumps between valid snapped positions rather than following the mouse freely.
- [ ] **22. One cut on an open wire:** Cut an unfinished wire ahead of its anchored end. **Expected:** the anchored portion survives; the fully detached tail disappears automatically, without a dialog.
- [ ] **23. One/two cuts on a completed wire:** Cut a wire soldered at both ends, then separately try Shift-click and a second cut to isolate a middle span. **Expected:** one cut leaves two anchored stubs; two cuts remove the middle immediately, retaining the anchored outer sections.
- [ ] **24. Physical invalid moves:** Try to push a wire through the substrate or another wire or placed component. **Expected:** invalid candidate is rejected, unchanged wire remains, and no edit is silently committed.

## E. Electrical Phase 5 baseline and persistence (25-31)

- [ ] **25. Named net browser:** Open `Nets` in the Assembly Browser. **Expected:** named KiCad nets and their pin membership appear, including unresolved pins, without creating any wire.
- [ ] **26. Net selection:** Select a net. **Expected:** matching connected wires/pins highlight; remaining airwires for the selected net are orange animated dashes, while other airwires remain red.
- [ ] **27. Visibility:** Toggle Airwires, Copper, and Solder separately in display settings. **Expected:** each display layer changes independently, without deleting real wire geometry or changing derived connectivity.
- [ ] **28. Net color:** Select a named net and choose a preset color. **Expected:** corresponding physical wires reflect the override; Undo returns to the previous color.
- [ ] **29. Connection semantics:** Cross two insulated wires at distinct elevations; they retain separate electrical groups. Create a wire at a drilled hole on the top face, then another at the same hole on the bottom face. **Expected:** both are allowed and electrically share the hole; a second wire on either already-occupied face is blocked.
- [ ] **30. Board/face ownership:** Try a valid route on a second joined board or the underside if available. **Expected:** the board offset and underside face are respected, and extrusion cannot go through the board to the opposite face.
- [ ] **31. Accept and merge:** Insert two straight vertices using Pencil and click the Wire checkmark. **Expected:** review shows the vertex count and focused blue/red beacon, with other vertices gray. Previous/Next focuses each, Cancel preserves geometry; Merge & Finish removes redundant points and exits Wire mode as one undoable global history action. Ctrl/Cmd+S saves the working project without opening the merge review.
- [ ] **32. Transaction and reopen:** Accept edits, Undo/Redo, save, and reopen. **Expected:** anchors, solder relationships, net colors and board ownership survive. A canceled or failed save retains the original editable vertices.

## F. Tool exit and discard protection (33-35)

- [ ] **33. Pencil Escape:** Start Wire, make a change, select Pencil, then press Escape. **Expected:** only Pencil exits. Press Escape again: a confirmation appears before discarding the Wire edit. Cancel preserves the changes.
- [ ] **34. Pliers Escape:** Activate Pliers after a Wire change and press Escape twice. **Expected:** the first keypress exits Pliers; the second offers the same discard confirmation.
- [ ] **35. Don't ask again:** Discard a dirty Wire session with **Don't ask again** checked. In the next dirty edit session, Escape discards without asking. The choice persists after restarting the app. Unchanged sessions never prompt.

## Automated gate and status

From the repo root run `npm run verify:local` once after updating to the checkpoint commit. It covers TypeScript, frontend unit tests, frontend build and Rust tests. Save `.verification/report.md` and, on a failure, `.verification/last-run.log`. These automated checks do **not** substitute for the pointer/hover/drag cases above.

**Checkpoint acceptance:** record PASS/FAIL/N/A per numbered case. Do not mark Phase 5 done merely because compilation or unit tests pass. Keep the consolidated Phase 5 PR in draft and GitHub Actions disabled until native acceptance and local verification pass.

## Follow-up from second native test round (2026-11-10)

- [ ] Add a 10×15 board, rotate it and verify the full multi-board assembly stays inside the camera frame.
- [ ] Select the secondary board in the Browser, press Delete/Backspace, Undo, and repeat inside Board edit; primary or wired/joined boards cannot be destroyed accidentally.
- [ ] A wire without connected pins has no disclosure chevron in the Nets tree.
- [ ] An unfinished wire never advertises Disconnect at its sole anchored hole; a finished end does. The action is a single screen-facing icon near the pointer, not a large 3D control.
- [ ] One wire per drilled hole per board face, with independent top/bottom occupation; never leave a short, uneditable second-wire stub.
- [ ] Clicking a pin in Nets highlights/locates its component without scrolling the Assembly Browser up to the Component section.
- [ ] Switching tabs preserves both the 3D camera and the Schematic page/zoom/pan state.
- [ ] Global axis gizmo and board face toggle accept pointer clicks.
- [ ] Nets connection-status filter uses the shared non-native CadSelect component, with no browser-native dropdown.
