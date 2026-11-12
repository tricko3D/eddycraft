# 0004: Guide operations reference the physical document

Status: implemented on the Phase 9 branch, native acceptance pending.

The domain planner derives steps from the existing project, board transforms, wire paths and component lead attachments. It does not infer connections from viewport meshes or maintain a second editable assembly model. Access estimates may consume model bounds supplied by the presentation layer; absent model bounds are explicitly reported as footprint-only estimates.

Component insertion, wire preparation/insertion, twisting and joint soldering have stable operation IDs. Every solder operation depends on all contributors to its physical hole. Same-face wire ends can be twisted; opposite-face ends are never instructed to twist through a substrate. Completion is an explicit physical record, independent of slide navigation and CAD undo history.

The persisted guide stores a serialized physical-design baseline to detect changes after building begins, with no schematic artwork or recursive guide data. A common store mutation guard holds geometry edits for explicit acknowledgment. Progress updates do not mutate geometry. Questions are frozen at build start, while answers and measurements remain locked until an explicit restart. The guide warns and disables further completion against a stale baseline.

PDF output is vector geometry in physical millimetres, converted once to PDF points. Fixed-scale A4 tiles are used rather than fit-to-page. This needs no new runtime dependencies and retains references suitable for future 3D guide export and camera-assisted alignment.
