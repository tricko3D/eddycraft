### Scene after loading the large board (pass A)

| Metric | Value |
|---|---|
| Draw calls per frame | 15,539 |
| Triangles per frame | 11,183,154 |
| gl.render() calls per frame | 2 |
| JS time inside gl.render per frame (ms, software GL) | 147.6 |
| Geometries in GPU memory | 13,981 |
| Textures | 103 |
| Shader programs | 17 |
| Scene objects | 28,815 |
| Meshes | 15,696 |
| InstancedMeshes (instances) | 7 (33,581) |
| Groups | 12,986 |
| Unique geometries | 14,483 |
| Unique materials | 14,509 |
| Invisible (opacity≈0) meshes still drawn | 2,224 |
| Raycastable meshes | 3,583 |
| Document JSON size (bytes) | 976,406 |
| JSON.stringify(document) ms | 2.9 |
| JS heap after GC, before load (MB) | 20.9 |
| JS heap after GC, after load (MB) | 421.3 |

### Meshes and triangles by geometry type

| Geometry type | Meshes | Triangles drawn | of which invisible |
|---|---|---|---|
| TubeGeometry | 1,006 | 7,460,416 | 0 |
| CylinderGeometry (instanced) | 3 | 818,592 | 2 |
| ExtrudeGeometry | 1 | 800,012 | 0 |
| RingGeometry (instanced) | 2 | 768,000 | 0 |
| SphereGeometry (instanced) | 2 | 556,512 | 0 |
| SphereGeometry | 900 | 411,840 | 0 |
| BufferGeometry | 1,300 | 182,288 | 0 |
| CylinderGeometry | 3,131 | 150,288 | 1,403 |
| RingGeometry | 720 | 46,080 | 0 |
| LineGeometry | 6,993 | 41,958 | 0 |
| CircleGeometry | 720 | 23,040 | 0 |
| BoxGeometry | 720 | 8,640 | 720 |
| PlaneGeometry | 198 | 396 | 99 |

### Scenarios, pass A (no React hook)

| Scenario | Wall ms | Frames | Main-thread script ms | Task ms | Store updates | Draw calls (last frame) |
|---|---|---|---|---|---|---|
| load-large | 105,745 | 16 | 58,816.2 | 104,841.4 | 1 | 15,539 |
| idle-3s | 3,000 | 4 | 472.5 | 7,535.2 | 0 | 15,539 |
| orbit-middle-drag | 60,214 | 29 | 9,666.3 | 62,738.1 | 8 | 15,814 |
| pointer-sweep-select-tool | 87,543 | 64 | 11,814.4 | 88,916.5 | 0 | 15,820 |
| pointer-sweep-wire-tool | 94,574 | 65 | 13,177.8 | 96,004.2 | 0 | 15,853 |
| toggle-underside-x4 | 102,462 | 57 | 26,996.9 | 103,945.1 | 0 | 15,814 |
| build-guide-step-x6 | 26,809 | 19 | 3,929.7 | 28,455.9 | 0 | 15,814 |
| load-unload-x10 | 1,068,391 | 349 | 667,327.2 | 1,050,595.1 | 20 | 15,814 |

### Reload loop (large ↔ small), after each large load, pass A

| Iteration | Heap after GC (MB) | GPU geometries | GPU textures |
|---|---|---|---|
| 1 | 442.6 | 14,369 | 105 |
| 2 | 449.9 | 14,511 | 105 |
| 3 | 458 | 14,653 | 105 |
| 4 | 462.7 | 14,795 | 105 |
| 5 | 473.6 | 14,937 | 105 |
| 6 | 478.4 | 15,079 | 105 |
| 7 | 489.1 | 15,221 | 105 |
| 8 | 496.4 | 15,363 | 105 |
| 9 | 504.3 | 15,505 | 105 |
| 10 | 512.1 | 15,647 | 105 |

### React work per scenario, pass B (commit hook installed)

| Scenario | Commits (by renderer id) | Component renders | Top components (renders) |
|---|---|---|---|
| load-large | {"1":10,"2":31} | 170,789 | Line5 64791, SolderSurface 20412, LeadSegment 15552, WireSegment 12627, BentComponentLead 7533, Anonymous 6549, WireVertex 6480, PadShape 6084 |
| idle-3s | {} | 0 |  |
| orbit-middle-drag | {"1":20,"2":10} | 47,302 | WireSegment 12639, Line5 7137, WireVertex 6487, SolderSurface 3376, WireMesh 3243, ContinuousWireBody 3243, WireSurfaceMaterial 3243, LeadSegment 2440 |
| pointer-sweep-select-tool | {"1":17} | 2,573 | SolderSurface 896, LeadSegment 692, Line5 392, BentComponentLead 346, SolderFillet 102, PlacedModel 29, ComponentGeometry 29, PartMesh 29 |
| pointer-sweep-wire-tool | {"1":18} | 2,848 | SolderSurface 1020, LeadSegment 768, Line5 400, BentComponentLead 384, SolderFillet 126, PlacedModel 30, ComponentGeometry 30, PartMesh 30 |
| toggle-underside-x4 | {"1":16,"2":20} | 143,073 | Line5 55944, SolderSurface 18144, LeadSegment 13824, WireSegment 11224, BentComponentLead 6696, WireVertex 5760, Anonymous 5172, TreeToggle 3992 |
| build-guide-step-x6 | {} | 0 |  |
| load-unload-x2 | {"1":40,"2":130} | 419,086 | Line5 160320, SolderSurface 53400, LeadSegment 38600, WireSegment 28060, BentComponentLead 18740, Anonymous 16270, WireVertex 14400, PadShape 13520 |
