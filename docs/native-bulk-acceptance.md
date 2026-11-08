# ProtoCAD consolidated native acceptance

This is one end-to-end acceptance pass for the architecture refactor in PR #18.
It is intentionally deferred until the branch has finished automated checks.
Save the project before destructive scenarios. Reuse one KiCad project with
multiple components and several schematic sheets.

## Startup and project identity

| Area | Expected behavior |
|---|---|
| Launch | Mandatory, non-dismissable New Project / Open Existing Project gate |
| New | Pick a real `.kicad_pro`, successful import creates an assembly; cancelling stays at the gate |
| Open | Existing `.protocad` loads document, schematic mapping, board names and placements |
| New default | One 10 × 15 cm physical board, board selected, join edges visible |
| Assembly & board | Independent editable names; board library changes physical type only |
| Legacy UI | No Link/Unlink KiCad and no separate import command after startup |
| S key | Context menu appears at pointer with only actions valid for current target |
| Inspector | Development build: Option+I (macOS) or Ctrl+Shift+I (Windows) |

## Component gestures and selection

| Scenario | Expected behavior |
|---|---|
| Single gizmo | World X/Y/Z and consistent screen size at all zoom levels |
| Group gizmo | Same implementation and scale as single; rigid transform of all members |
| Locked + unlocked group | No member moves; all-or-nothing precedence |
| Placed + unplaced group | No partial movement, no phantom mode |
| Drag into board | Existing off-board component can cross board boundary and snap |
| Drag out | Snap remains while eligible component pins occupy the grid |
| Rotate/flip | Preview is transient; Accept preserves, Discard restores previous placement |
| Cancel pointer drag | Releases orbit lock, no history entry, no unintended placement |
| Finish Move | Leaves Move mode and all gizmos; further actions do not resurrect a stale gesture |
| Unplace during Move | Confirmation applies to intended part(s), then exits Move and remains undoable |
| Place All during Move | Existing edit transaction is accepted before Place All dialog opens |
| Board assignment | Unplaced destination can change, placed component cannot jump boards via assignment |
| Selection target | Selecting a wire/hole/board/component clears incompatible selection flags |

## Boards and manual routing

| Scenario | Expected behavior |
|---|---|
| Add board | Separate physical substrate and independent board name/type |
| Join edges | Rotation and offset align without overlap; preview and Accept/Discard work |
| Rotate board | Works for unoccupied/unwired boards without invalidating other board ownership |
| Existing soldered wires | Cannot silently move/reflow/redrill their owning boards |
| New wire on secondary | First solder joint belongs to clicked board; correct rotated world coordinates |
| Route between boards | Wire spans physical board instances rather than assuming only primary grid |
| Bottom-side transition | Only passes through actual drill holes, not solid FR4 |
| Solder joint rendering | Each pad/barrel appears on the correct board and both sides |
| Move wire endpoint | Six world-axis arrows, reversible drag, one history action per commit |
| Active wire | Clicking a second hole does not silently abandon a live conductor |
| Undo/redo | Preserves wires, board ownership, selected board when present, and history |
| Different board thicknesses | Browser drag from below projects onto each board's actual bottom surface |

## Persistence and resilience

| Scenario | Expected behavior |
|---|---|
| Save/reopen | Component poses, boards, joins, names, wire points and through-hole joints survive |
| Reopen selected KiCad | SVG sheet borders and symbol-to-component mapping remain coherent |
| Modification indicator | Changes vs last *manual save* determine dirty status |
| Unsaved document replacement | Confirmation before opening/new project or closing |
| Recovery snapshot | Stored separately from the manually chosen `.protocad` path |
| App log | Errors can be inspected and exported on native desktop |
| React viewport failure | Rest of editor remains mounted; retry remounts 3D Canvas without losing project |
| macOS bundle | `.app`/`.dmg` created using platform override, not Windows NSIS configuration |

Automated tests cover geometry, state transitions, data validation, TypeScript,
frontend bundle and (when `run-native` is triggered) platform compilation.
They do not prove pointer ergonomics, native GPU recovery or visual fit.
Any native differences should be recorded against PR #18 as a single batch
with platform, reproduction and log reference, rather than unreviewed point fixes.
