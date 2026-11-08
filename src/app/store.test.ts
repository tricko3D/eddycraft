import { beforeEach, describe, expect, it } from 'vitest';
import { isDocumentDirty, useEditor } from './store';
import { createDocument, isProjectDocument, type KiCadImport } from '../domain/document';
import { dragWireRoute } from '../domain/route-drag';
import { snapYawQuarterTurn } from '../domain/gizmo-movement';

describe('editor document commands', () => {
  beforeEach(() => {
    useEditor.getState().setDocument(createDocument());
  });

  it('switches between physical selection targets atomically',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'board.kicad_pro',schematicPath:'board.kicad_sch',
      cliVersion:'10',netCount:0,sheets:[],
      components:[{id:'U1',reference:'U1',value:'Part',
        footprint:'Test:Part',libraryId:'Test:Part',sheetPath:'/',pins:{}}]};
    useEditor.getState().setDocument(doc);
    useEditor.getState().selectBoard();
    expect(useEditor.getState().boardSelectionActive).toBe(true);
    useEditor.getState().selectComponent('U1');
    expect(useEditor.getState().boardSelectionActive).toBe(false);
    useEditor.getState().startWire({column:2,row:4});
    const selection=useEditor.getState();
    expect(selection.selectedHole).toEqual({column:2,row:4});
    expect(selection.selectedComponentIds).toEqual([]);
    expect(selection.boardSelectionActive).toBe(false);
    useEditor.getState().selectAssembly();
    expect(useEditor.getState().assemblySelected).toBe(true);
    expect(useEditor.getState().selectedHole).toBeNull();
    useEditor.getState().clearSelection();
    expect(useEditor.getState().assemblySelected).toBe(false);
  });

  it('selects a board hole without drawing in select mode', () => {
    useEditor.getState().startWire({ column: 2, row: 4 });
    expect(useEditor.getState().selectedHole).toEqual({ column: 2, row: 4 });
    expect(useEditor.getState().document.wires).toHaveLength(0);
  });

  it('clears previously hovered pads when moving a component',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'board.kicad_pro',schematicPath:'board.kicad_sch',
      cliVersion:'10',netCount:0,sheets:[],
      components:[{id:'U1',reference:'U1',value:'Part',
        footprint:'Test:Part',libraryId:'Test:Part',sheetPath:'/',pins:{}}]};
    doc.placements=[{componentId:'U1',anchorHole:{column:4,row:5},
      side:'top',rotationQuarterTurns:0}];
    useEditor.getState().setDocument(doc);
    useEditor.getState().selectComponent('U1');
    useEditor.getState().setHoveredHole({column:4,row:5});
    useEditor.getState().setTool('move');
    expect(useEditor.getState().tool).toBe('move');
    expect(useEditor.getState().hoveredHole).toBeNull();
    expect(useEditor.getState().selectedHole).toBeNull();
  });

  it('locks camera orbit during wire arrow drag and always releases the lock',()=>{
    const editor=useEditor.getState();
    editor.setTool('wire');
    editor.startWire({column:4,row:5});
    useEditor.getState().setWireHandleDragging(true);
    expect(useEditor.getState().wireHandleDragging).toBe(true);
    expect(useEditor.getState().tool).toBe('wire');
    // Releasing or cancelling a handle drag restores orbit navigation.
    useEditor.getState().setWireHandleDragging(false);
    expect(useEditor.getState().wireHandleDragging).toBe(false);
    useEditor.getState().setWireHandleDragging(true);
    const activeBeforeFinish=useEditor.getState().activeWireId;
    useEditor.getState().finishCurrentWire();
    expect(useEditor.getState().wireHandleDragging).toBe(true);
    expect(useEditor.getState().activeWireId).toBe(activeBeforeFinish);
    useEditor.getState().setWireHandleDragging(false);
    useEditor.getState().finishCurrentWire();
    expect(useEditor.getState().activeWireId).toBeNull();
    useEditor.getState().startWire({column:4,row:5});
    useEditor.getState().setWireHandleDragging(true);
    useEditor.getState().finishWire();
    // Finishing a mode must not accept it under an active pointer gesture.
    expect(useEditor.getState().wireHandleDragging).toBe(true);
    expect(useEditor.getState().editSession?.kind).toBe('wire');
    useEditor.getState().setWireHandleDragging(false);
    useEditor.getState().finishWire();
    expect(useEditor.getState().wireHandleDragging).toBe(false);
    expect(useEditor.getState().editSession).toBeNull();
    useEditor.getState().setTool('wire');
    useEditor.getState().setWireHandleDragging(true);
    useEditor.getState().setTool('select');
    expect(useEditor.getState().tool).toBe('wire');
    expect(useEditor.getState().wireHandleDragging).toBe(true);
    useEditor.getState().setWireHandleDragging(false);
    useEditor.getState().acceptEditSession();
    expect(useEditor.getState().tool).toBe('select');
    expect(useEditor.getState().wireHandleDragging).toBe(false);
    useEditor.getState().setWireHandleDragging(true);
    useEditor.getState().setDocument(createDocument());
    expect(useEditor.getState().wireHandleDragging).toBe(false);
  });

  it('starts wires on the physically nearest picked copper side',()=>{
    const editor=useEditor.getState();
    const board=editor.document.board;
    editor.setTool('wire');
    editor.startWire({column:7,row:7,side:'bottom'});
    const underside=useEditor.getState().document.wires[0];
    expect(underside.points[0][1]).toBeCloseTo(-board.thicknessMm-.06);
    expect(underside.points[1][1]).toBeLessThan(underside.points[0][1]);
    // Face choice is transient and is intentionally not serialized in the
    // wire's permanent drilled-hole address.
    expect(underside.start.hole).toEqual({column:7,row:7});
    editor.finishCurrentWire();
    editor.startWire({column:8,row:7,side:'top'});
    const top=useEditor.getState().document.wires[1];
    expect(top.points[0][1]).toBeCloseTo(.06);
    expect(top.points[1][1]).toBeGreaterThan(top.points[0][1]);
    expect(top.start.hole).toEqual({column:8,row:7});
  });

  it('retains a bottom-face selection when switching from select to wire',()=>{
    const editor=useEditor.getState();
    const board=editor.document.board;
    editor.startWire({column:3,row:4,side:'bottom'});
    expect(useEditor.getState().selectedHole?.side).toBe('bottom');
    editor.setTool('wire');
    const created=useEditor.getState().document.wires[0];
    expect(created.points[0][1]).toBeCloseTo(-board.thicknessMm-.06);
  });

  it('starts wiring through a mounted component without activating its selection',()=>{
    const imported:KiCadImport={
      sourcePath:'board.kicad_pro',schematicPath:'board.kicad_sch',
      cliVersion:'10',netCount:0,sheets:[],
      components:[{id:'connector',reference:'J1',value:'4-pin header',
        footprint:'Connector:Header',libraryId:'Connector:Header',
        sheetPath:'/',pins:{}}],
    };
    useEditor.getState().importKiCad(imported);
    useEditor.getState().selectComponent('connector');
    useEditor.getState().placeSelectedComponent({column:6,row:7});
    expect(useEditor.getState().selectedComponentId).toBe('connector');

    useEditor.getState().setTool('wire');
    expect(useEditor.getState().tool).toBe('wire');
    expect(useEditor.getState().selectedComponentId).toBeNull();

    // The board hit target underneath the component supplies this hole;
    // component mesh event handlers are absent in Wire mode.
    useEditor.getState().startWire({column:6,row:7});
    const state=useEditor.getState();
    expect(state.tool).toBe('wire');
    expect(state.activeWireId).not.toBeNull();
    expect(state.document.wires).toHaveLength(1);
    expect(state.document.wires[0].start).toEqual({
      kind:'boardHole',hole:{column:6,row:7},
    });
    expect(state.document.placements).toHaveLength(1);
    expect(state.document.placements?.[0].anchorHole).toEqual({
      column:6,row:7,
    });
  });

  it('allows starting, resuming, deleting, undoing and redoing a partial wire', () => {
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire({ column: 2, row: 4 });
    const id = useEditor.getState().document.wires[0].id;
    expect(useEditor.getState().activeWireId).toBe(id);
    expect(useEditor.getState().extendActiveWire('forward', 4)).toBe(true);
    expect(useEditor.getState().document.wires[0].points).toHaveLength(3);
    useEditor.getState().finishWire();
    expect(useEditor.getState().activeWireId).toBeNull();
    useEditor.getState().selectWire(id);
    useEditor.getState().setTool('wire');
    expect(useEditor.getState().activeWireId).toBe(id);
    useEditor.getState().deleteWire(id);
    expect(useEditor.getState().document.wires).toHaveLength(0);
    useEditor.getState().undo();
    expect(useEditor.getState().document.wires).toHaveLength(1);
    useEditor.getState().redo();
    expect(useEditor.getState().document.wires).toHaveLength(0);
  });

  it('keeps the current wire active when another board hole is clicked', () => {
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire({ column: 1, row: 1 });
    const id = useEditor.getState().activeWireId;
    useEditor.getState().startWire({ column: 10, row: 9 });
    expect(useEditor.getState().document.wires).toHaveLength(1);
    expect(useEditor.getState().activeWireId).toBe(id);
  });

  it('finishes only the active wire while retaining W for another route', () => {
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire({ column: 1, row: 1 });
    const first = useEditor.getState().activeWireId;
    useEditor.getState().finishCurrentWire();
    expect(useEditor.getState().tool).toBe('wire');
    expect(useEditor.getState().activeWireId).toBeNull();
    useEditor.getState().startWire({ column: 10, row: 9 });
    expect(useEditor.getState().document.wires).toHaveLength(2);
    expect(useEditor.getState().activeWireId).not.toBe(first);
    useEditor.getState().finishWire();
    expect(useEditor.getState().tool).toBe('select');
  });

  it('prevents switching active wires without explicitly finishing', () => {
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire({ column: 1, row: 1 });
    useEditor.getState().finishCurrentWire();
    useEditor.getState().startWire({ column: 2, row: 1 });
    const editing = useEditor.getState().activeWireId;
    const firstId = useEditor.getState().document.wires[0].id;
    useEditor.getState().selectWire(firstId);
    useEditor.getState().setTool('wire');
    useEditor.getState().selectBoard();
    expect(useEditor.getState().activeWireId).toBe(editing);
    expect(useEditor.getState().selectedWireId).toBe(editing);
  });

  it('supports de-extrusion and one undo action per completed edit', () => {
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire({ column: 1, row: 1 });
    useEditor.getState().extendActiveWire('forward', 4);
    useEditor.getState().extendActiveWire('forward', -2);
    expect(useEditor.getState().document.wires[0].points).toHaveLength(3);
    const finalX = useEditor.getState().document.wires[0].points[2][0];
    useEditor.getState().undo();
    expect(useEditor.getState().document.wires[0].points[2][0]).toBeCloseTo(finalX + 2 * 2.54);
    useEditor.getState().redo();
    expect(useEditor.getState().document.wires[0].points[2][0]).toBeCloseTo(finalX);
  });

  it('commits an entire continuous through-hole drag as one undoable edit', () => {
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire({ column: 11, row: 7 });
    const baseline = useEditor.getState().document.wires[0];
    const route = dragWireRoute(baseline, [0, -1, 0], 6, useEditor.getState().document.board);
    expect(route?.throughHoles).toHaveLength(1);
    expect(route && useEditor.getState().commitWireDrag(route)).toBe(true);
    expect(useEditor.getState().history).toHaveLength(2);
    expect(useEditor.getState().document.wires[0].throughHoles).toHaveLength(1);
    useEditor.getState().undo();
    expect(useEditor.getState().document.wires[0].throughHoles).toBeUndefined();
    useEditor.getState().redo();
    expect(useEditor.getState().document.wires[0].throughHoles).toHaveLength(1);
  });

  it('rejects forged wire previews without altering document history',()=>{
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire({column:11,row:7});
    const before=useEditor.getState().document;
    const wire=before.wires[0];
    const history=useEditor.getState().history.length;
    const movedStart={...wire,points:[[999,0.06,0],[999,1.08,0]] as
      [number,number,number][]};
    expect(useEditor.getState().commitWireDrag(movedStart)).toBe(false);
    expect(useEditor.getState().document).toBe(before);
    expect(useEditor.getState().history).toHaveLength(history);
  });

  it('tracks modifications to all project fields, not just the wire count', () => {
    const current = useEditor.getState().document;
    expect(useEditor.getState().projectPath).toBeNull();
    expect(isDocumentDirty(useEditor.getState())).toBe(false);
    useEditor.getState().renameProject('Edited name');
    expect(isDocumentDirty(useEditor.getState())).toBe(true);
    useEditor.getState().undo();
    expect(isDocumentDirty(useEditor.getState())).toBe(false);
    useEditor.getState().markSaved(current, 'C:\\temp\\assembly.protocad');
    expect(useEditor.getState().projectPath).toBe('C:\\temp\\assembly.protocad');
    useEditor.getState().renameProject('Edited again');
    expect(isDocumentDirty(useEditor.getState())).toBe(true);
  });

  it('uses the snapshot actually saved, even if the user edits during native IO', () => {
    const saved = useEditor.getState().document;
    useEditor.getState().renameProject('Modified while saving');
    useEditor.getState().markSaved(saved, 'C:\\temp\\old.protocad');
    expect(isDocumentDirty(useEditor.getState())).toBe(true);
    expect(useEditor.getState().projectPath).toBe('C:\\temp\\old.protocad');
  });

  it('loads a file cleanly and resets its associated manual path on New Assembly', () => {
    const loaded = createDocument();
    loaded.name = 'Loaded project';
    useEditor.getState().setDocument(loaded, 'C:\\temp\\loaded.protocad');
    expect(useEditor.getState().projectPath).toBe('C:\\temp\\loaded.protocad');
    expect(isDocumentDirty(useEditor.getState())).toBe(false);
    const newDoc = createDocument();
    useEditor.getState().setDocument(newDoc);
    expect(useEditor.getState().projectPath).toBeNull();
    expect(isDocumentDirty(useEditor.getState())).toBe(false);
    expect(useEditor.getState().document.id).not.toBe(loaded.id);
  });

  it('imports KiCad components without affecting existing physical wires, and undoes atomically', () => {
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire({ column: 1, row: 1 });
    const wiresBefore = useEditor.getState().document.wires;
    const imported: KiCadImport = {
      sourcePath: 'demo.kicad_pro', schematicPath: 'demo.kicad_sch',
      cliVersion: '10.0', netCount: 1,
      components: [{ id: 'sheet:uuid', reference: 'U1', value: 'ESP32',
        footprint: 'Module:ESP32', libraryId: 'MCU:ESP32',
        sheetPath: '/', pins: { '1': 'GND' } }],
      sheets: [{ id: 'main', name: 'Main', svg: '<svg xmlns="http://www.w3.org/2000/svg"/>' }],
    };
    useEditor.getState().importKiCad(imported);
    expect(useEditor.getState().document.wires).toEqual(wiresBefore);
    expect(useEditor.getState().activeWireId).toBeNull();
    expect(useEditor.getState().document.kicad?.components[0].reference).toBe('U1');
    expect(isProjectDocument(useEditor.getState().document)).toBe(true);
    useEditor.getState().selectComponent('sheet:uuid');
    expect(useEditor.getState().selectedComponentId).toBe('sheet:uuid');
    useEditor.getState().undo();
    expect(useEditor.getState().document.kicad).toBeUndefined();
    expect(useEditor.getState().selectedComponentId).toBeNull();
    useEditor.getState().redo();
    expect(useEditor.getState().document.kicad?.sheets).toHaveLength(1);
  });

  it('starts a fresh assembly after opening an imported KiCad project', () => {
    const opened = createDocument();
    opened.name = 'Previous controller';
    opened.kicad = {
      sourcePath: 'controller.kicad_pro',
      schematicPath: 'controller.kicad_sch',
      cliVersion: '9.0',
      netCount: 1,
      components: [{ id: 'root:U1', reference: 'U1', value: 'ESP32',
        footprint: 'Module:ESP32', libraryId: 'MCU:ESP32',
        sheetPath: '/', pins: { '1': 'GND' } }],
      sheets: [{ id: 'root', name: 'Root', svg: '<svg/>' }],
    };
    useEditor.getState().setDocument(opened, 'C:\\projects\\controller.protocad');
    useEditor.getState().selectComponent('root:U1');
    useEditor.getState().setHoveredHole({ column: 3, row: 3 });
    useEditor.getState().setShortcutOpen(true);

    const next = createDocument();
    useEditor.getState().setDocument(next);

    const state = useEditor.getState();
    expect(state.document.id).not.toBe(opened.id);
    expect(state.document.kicad).toBeUndefined();
    expect(state.document.wires).toEqual([]);
    expect(state.projectPath).toBeNull();
    expect(state.selectedComponentId).toBeNull();
    expect(state.hoveredHole).toBeNull();
    expect(state.shortcutOpen).toBe(false);
    expect(state.history).toEqual([]);
    expect(state.future).toEqual([]);
    expect(isDocumentDirty(state)).toBe(false);
  });

  it('places an imported component on a hole, rotates and moves it with undo', () => {
    const imported: KiCadImport = {
      sourcePath: 'demo.kicad_pro', schematicPath: 'demo.kicad_sch',
      cliVersion: '10', netCount: 0,
      components: [{ id: 'uuid-a', reference: 'U1', value: 'Driver',
        footprint: 'Module:Driver', libraryId: 'Device:Driver',
        sheetPath: '/', pins: {} }],
      sheets: [],
    };
    useEditor.getState().importKiCad(imported);
    useEditor.getState().selectComponent('uuid-a');
    useEditor.getState().placeSelectedComponent({ column: 2, row: 3 });
    let state = useEditor.getState();
    expect(state.document.placements).toEqual([{
      componentId: 'uuid-a', boardId:'board-primary', anchorHole: { column: 2, row: 3 },
      rotationQuarterTurns: 0, side: 'top',
    }]);
    expect(state.document.wires).toHaveLength(0);
    expect(state.tool).toBe('select');
    state.rotateSelectedComponent();
    expect(useEditor.getState().document.placements?.[0].rotationQuarterTurns).toBe(1);
    useEditor.getState().placeSelectedComponent({ column: 4, row: 5 });
    state = useEditor.getState();
    expect(state.document.placements).toHaveLength(1);
    expect(state.document.placements?.[0].anchorHole).toEqual({ column: 4, row: 5 });
    state.undo();
    expect(useEditor.getState().document.placements?.[0].anchorHole).toEqual({ column: 2, row: 3 });
    state.undo();
    expect(useEditor.getState().document.placements?.[0].rotationQuarterTurns).toBe(0);
    state.redo();
    expect(useEditor.getState().document.placements?.[0].rotationQuarterTurns).toBe(1);
    expect(isProjectDocument(useEditor.getState().document)).toBe(true);
    useEditor.getState().unplaceSelectedComponent();
    expect(useEditor.getState().document.placements).toEqual([]);
    useEditor.getState().undo();
    expect(useEditor.getState().document.placements).toHaveLength(1);
  });

  it('flips a placed imported component without moving it and restores both sides with undo', () => {
    const imported: KiCadImport = {
      sourcePath: 'demo.kicad_pro', schematicPath: 'demo.kicad_sch',
      cliVersion: '10', netCount: 0,
      components: [{ id: 'uuid-flip', reference: 'U2', value: 'Module',
        footprint: 'Custom:Module', libraryId: 'Device:Module', sheetPath: '/', pins: {} }],
      sheets: [],
    };
    useEditor.getState().importKiCad(imported);
    useEditor.getState().selectComponent('uuid-flip');
    useEditor.getState().placeSelectedComponent({ column: 8, row: 6 });
    const original = useEditor.getState().document.placements![0];
    const before = useEditor.getState().history.length;
    useEditor.getState().flipSelectedComponent();
    const flipped = useEditor.getState().document.placements![0];
    expect(flipped.side).toBe('bottom');
    expect(flipped.anchorHole).toEqual(original.anchorHole);
    expect(flipped.rotationQuarterTurns).toBe(original.rotationQuarterTurns);
    expect(useEditor.getState().history).toHaveLength(before + 1);
    useEditor.getState().undo();
    expect(useEditor.getState().document.placements?.[0].side).toBe('top');
    useEditor.getState().redo();
    expect(useEditor.getState().document.placements?.[0].side).toBe('bottom');
    useEditor.getState().unplaceSelectedComponent();
    expect(useEditor.getState().document.kicad?.components).toHaveLength(1);
    expect(useEditor.getState().document.placements).toHaveLength(0);
    useEditor.getState().undo();
    expect(useEditor.getState().document.placements?.[0].side).toBe('bottom');
  });

  it('locks a placement against drag, move, rotate, flip and unplace and persists undoably',()=>{
    const imported: KiCadImport={
      sourcePath:'demo.kicad_pro',schematicPath:'demo.kicad_sch',
      cliVersion:'10',netCount:0,sheets:[],
      components:[{id:'locked',reference:'U5',value:'Driver',
        footprint:'Custom:Driver',libraryId:'MCU:Driver',sheetPath:'/',pins:{}}],
    };
    useEditor.getState().importKiCad(imported);
    useEditor.getState().selectComponent('locked');
    useEditor.getState().placeSelectedComponent({column:7,row:8});
    const before=useEditor.getState().history.length;
    useEditor.getState().setSelectedPlacementLocked(true);
    const fixed=useEditor.getState().document;
    expect(fixed.placements?.[0].locked).toBe(true);
    expect(useEditor.getState().history).toHaveLength(before+1);
    expect(isProjectDocument(JSON.parse(JSON.stringify(fixed)))).toBe(true);
    expect(useEditor.getState().beginPlacementGesture('locked','move')).toBe(false);
    useEditor.getState().setTool('move');
    expect(useEditor.getState().tool).toBe('select');
    useEditor.getState().rotateSelectedComponent();
    useEditor.getState().flipSelectedComponent();
    useEditor.getState().unplaceSelectedComponent();
    expect(useEditor.getState().document.placements?.[0].locked).toBe(true);
    expect(useEditor.getState().document.placements).toHaveLength(1);
    expect(useEditor.getState().history).toHaveLength(before+1);
    useEditor.getState().setSelectedPlacementLocked(false);
    expect(useEditor.getState().document.placements?.[0].locked).toBe(false);
    useEditor.getState().undo();
    expect(useEditor.getState().document.placements?.[0].locked).toBe(true);
    useEditor.getState().redo();
    expect(useEditor.getState().document.placements?.[0].locked).toBe(false);
    useEditor.getState().unplaceSelectedComponent();
    expect(useEditor.getState().document.placements).toHaveLength(0);
  });

  it('previews only 90-degree rotations and commits one undoable change',()=>{
    const imported:KiCadImport={
      sourcePath:'demo.kicad_pro',schematicPath:'demo.kicad_sch',
      cliVersion:'10',netCount:0,sheets:[],
      components:[{id:'rotate',reference:'C4',value:'100uF',
        footprint:'Custom:Capacitor',libraryId:'Device:C',sheetPath:'/',pins:{}}],
    };
    useEditor.getState().importKiCad(imported);
    useEditor.getState().selectComponent('rotate');
    useEditor.getState().placeSelectedComponent({column:4,row:5});
    const base=useEditor.getState().document;
    const count=useEditor.getState().history.length;
    useEditor.getState().setTool('move');
    expect(useEditor.getState().beginPlacementGesture('rotate','rotate')).toBe(true);
    const movement=[12.5,38.75,45,79.25,118.5,134.5,180,225,268];
    for(const angle of movement) {
      const quarterTurn=snapYawQuarterTurn(angle);
      useEditor.getState().updatePlacementGesture({
        ...base.placements![0],rotationQuarterTurns:quarterTurn,
        rotationDeg:undefined,
      });
      const candidate=useEditor.getState().placementGesture?.candidate;
      expect(candidate?.rotationQuarterTurns).toBe(quarterTurn);
      expect(candidate?.rotationDeg).toBeUndefined();
      // The live model and ball read candidate rotation during dragging.
      expect([0,90,180,270]).toContain(candidate!.rotationQuarterTurns*90);
      expect(useEditor.getState().document).toBe(base);
      expect(useEditor.getState().history).toHaveLength(count);
    }
    expect(useEditor.getState().commitPlacementGesture()).toBe(true);
    expect(useEditor.getState().document.placements?.[0].rotationQuarterTurns).toBe(3);
    expect(useEditor.getState().document.placements?.[0].rotationDeg).toBeUndefined();
    expect(useEditor.getState().history).toHaveLength(count+1);
    expect(isProjectDocument(JSON.parse(JSON.stringify(useEditor.getState().document)))).toBe(true);
    useEditor.getState().undo();
    expect(useEditor.getState().document.placements?.[0].rotationQuarterTurns).toBe(0);
    useEditor.getState().redo();
    expect(useEditor.getState().document.placements?.[0].rotationQuarterTurns).toBe(3);
  });

  it('keeps browser drag preview transient until drop and cancels without creating history', () => {
    const imported: KiCadImport = {
      sourcePath:'test.kicad_pro',schematicPath:'test.kicad_sch',cliVersion:'10',
      netCount:0,sheets:[],
      components:[{id:'part',reference:'U1',value:'Module',
        footprint:'Custom:Part',libraryId:'Part:Module',sheetPath:'/',pins:{}}],
    };
    useEditor.getState().importKiCad(imported);
    const initial=useEditor.getState().document;
    const initialHistory=useEditor.getState().history.length;
    expect(useEditor.getState().beginPlacementGesture('part','browser')).toBe(true);
    useEditor.getState().updatePlacementGesture({
      componentId:'part',anchorHole:{column:5,row:6},
      rotationQuarterTurns:0,side:'top',
    });
    expect(useEditor.getState().placementGesture?.overBoard).toBe(true);
    expect(useEditor.getState().document).toBe(initial);
    expect(useEditor.getState().history).toHaveLength(initialHistory);
    useEditor.getState().cancelPlacementGesture();
    expect(useEditor.getState().document).toBe(initial);
    expect(useEditor.getState().history).toHaveLength(initialHistory);
    expect(useEditor.getState().placementGesture).toBeNull();

    useEditor.getState().beginPlacementGesture('part','browser');
    useEditor.getState().updatePlacementGesture({
      componentId:'part',anchorHole:{column:5,row:6},
      rotationQuarterTurns:0,side:'bottom',
    });
    expect(useEditor.getState().commitPlacementGesture()).toBe(true);
    expect(useEditor.getState().history).toHaveLength(initialHistory+1);
    expect(useEditor.getState().document.placements?.[0].side).toBe('bottom');
    expect(useEditor.getState().placementGesture).toBeNull();
    useEditor.getState().undo();
    expect(useEditor.getState().document.placements).toEqual([]);
  });

  it('cannot create a phantom Move mode by starting gizmo gestures from Select',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'test',schematicPath:'test',cliVersion:'10',netCount:0,sheets:[],
      components:[{id:'A',reference:'A',value:'Part',footprint:'Test:Part',
        libraryId:'Test:Part',sheetPath:'/',pins:{}}]};
    doc.placements=[{componentId:'A',anchorHole:{column:6,row:6},
      rotationQuarterTurns:0,side:'top'}];
    useEditor.getState().setDocument(doc);
    useEditor.getState().selectComponent('A');
    expect(useEditor.getState().beginPlacementGesture('A','move')).toBe(false);
    expect(useEditor.getState().beginPlacementGesture('A','rotate')).toBe(false);
    expect(useEditor.getState().editSession).toBeNull();
    expect(useEditor.getState().placementGesture).toBeNull();
    expect(useEditor.getState().tool).toBe('select');
    useEditor.getState().setTool('move');
    expect(useEditor.getState().beginPlacementGesture('A','move')).toBe(true);
    useEditor.getState().cancelPlacementGesture();
    expect(useEditor.getState().tool).toBe('move');
    expect(useEditor.getState().editSession?.kind).toBe('move');
    useEditor.getState().discardEditSession();
  });

  it('commits one history entry after multiple gizmo move updates',()=>{
    const imported: KiCadImport={
      sourcePath:'test.kicad_pro',schematicPath:'test.kicad_sch',cliVersion:'10',
      netCount:0,sheets:[],
      components:[{id:'part',reference:'J2',value:'Header',
        footprint:'Custom:Part',libraryId:'Conn:Header',sheetPath:'/',pins:{}}],
    };
    useEditor.getState().importKiCad(imported);
    useEditor.getState().selectComponent('part');
    useEditor.getState().placeSelectedComponent({column:2,row:3});
    const before=useEditor.getState().history.length;
    const original=useEditor.getState().document.placements![0];
    useEditor.getState().setTool('move');
    expect(useEditor.getState().beginPlacementGesture('part','move')).toBe(true);
    for (let column=4;column<=13;column++) {
      useEditor.getState().updatePlacementGesture({
        ...original,anchorHole:{column,row:4},
      });
    }
    expect(useEditor.getState().history).toHaveLength(before);
    expect(useEditor.getState().commitPlacementGesture()).toBe(true);
    expect(useEditor.getState().history).toHaveLength(before+1);
    expect(useEditor.getState().document.placements?.[0].anchorHole.column).toBe(13);
    useEditor.getState().undo();
    expect(useEditor.getState().document.placements?.[0]).toEqual(original);
    useEditor.getState().redo();
    expect(useEditor.getState().document.placements?.[0].anchorHole.column).toBe(13);
  });

  it('rejects invalid gesture drops without touching saved positions',()=>{
    const imported: KiCadImport={
      sourcePath:'test.kicad_pro',schematicPath:'test.kicad_sch',cliVersion:'10',
      netCount:0,sheets:[],
      components:[{id:'part',reference:'U9',value:'Controller',
        footprint:'Custom:Part',libraryId:'MCU:Part',sheetPath:'/',pins:{}}],
    };
    useEditor.getState().importKiCad(imported);
    const initial=useEditor.getState().document;
    expect(useEditor.getState().beginPlacementGesture('part','browser')).toBe(true);
    useEditor.getState().updatePlacementGesture(null);
    expect(useEditor.getState().commitPlacementGesture()).toBe(false);
    expect(useEditor.getState().document).toBe(initial);
    expect(useEditor.getState().placementGesture).toBeNull();
  });

  it('keeps movement exclusive until Space finishes the current component',()=>{
    const imported:KiCadImport={
      sourcePath:'test.kicad_pro',schematicPath:'test.kicad_sch',
      cliVersion:'10',netCount:0,sheets:[],
      components:[{id:'U',reference:'U3',value:'Driver',
        footprint:'Custom:Driver',libraryId:'Device:Driver',sheetPath:'/',pins:{}}],
    };
    useEditor.getState().importKiCad(imported);
    useEditor.getState().selectComponent('U');
    expect(useEditor.getState().tool).toBe('select');
    useEditor.getState().setTool('move');
    expect(useEditor.getState().tool).toBe('select'); // not yet placed
    useEditor.getState().placeSelectedComponent({column:4,row:7});
    useEditor.getState().setTool('move');
    expect(useEditor.getState().tool).toBe('move');
    useEditor.getState().clearSelection();
    expect(useEditor.getState().selectedComponentId).toBe('U');
    expect(useEditor.getState().tool).toBe('move');
    expect(useEditor.getState().notice).toContain('Accept or discard');
    useEditor.getState().finishCurrentMove();
    expect(useEditor.getState().tool).toBe('select');
    useEditor.getState().clearSelection();
    expect(useEditor.getState().selectedComponentId).toBeNull();
    expect(useEditor.getState().document.placements).toHaveLength(1);
  });

  it('does not select another component, board or wire during a move session',()=>{
    const imported:KiCadImport={
      sourcePath:'board.kicad_pro',schematicPath:'board.kicad_sch',
      cliVersion:'10',netCount:0,sheets:[],
      components:['A','B'].map(id=>({id,reference:id,value:'Part',
        footprint:'Custom:Part',libraryId:'Custom:Part',sheetPath:'/',pins:{}})),
    };
    useEditor.getState().importKiCad(imported);
    useEditor.getState().selectComponent('A');
    useEditor.getState().placeSelectedComponent({column:2,row:2});
    useEditor.getState().selectComponent('B');
    useEditor.getState().placeSelectedComponent({column:10,row:10});
    useEditor.getState().selectComponent('A');
    useEditor.getState().setTool('move');
    expect(useEditor.getState().tool).toBe('move');
    useEditor.getState().selectComponent('B');
    expect(useEditor.getState().selectedComponentId).toBe('A');
    expect(useEditor.getState().notice).toContain('Accept or discard Move mode');
    expect(useEditor.getState().beginPlacementGesture('B','browser')).toBe(false);
    expect(useEditor.getState().selectedComponentId).toBe('A');
    useEditor.getState().selectBoard();
    expect(useEditor.getState().selectedComponentId).toBe('A');
    expect(useEditor.getState().tool).toBe('move');
    useEditor.getState().finishCurrentMove();
    expect(useEditor.getState().tool).toBe('select');
    useEditor.getState().selectComponent('B');
    expect(useEditor.getState().selectedComponentId).toBe('B');
    useEditor.getState().setTool('move');
    expect(useEditor.getState().tool).toBe('move');
  });

  it('does not terminate a live drag when Space is pressed before pointer release',()=>{
    const imported:KiCadImport={
      sourcePath:'board.kicad_pro',schematicPath:'board.kicad_sch',
      cliVersion:'10',netCount:0,sheets:[],
      components:[{id:'A',reference:'A',value:'Part',footprint:'Custom:Part',
        libraryId:'Custom:Part',sheetPath:'/',pins:{}}],
    };
    useEditor.getState().importKiCad(imported);
    useEditor.getState().selectComponent('A');
    useEditor.getState().placeSelectedComponent({column:3,row:3});
    useEditor.getState().setTool('move');
    expect(useEditor.getState().beginPlacementGesture('A','move')).toBe(true);
    useEditor.getState().finishCurrentMove();
    expect(useEditor.getState().tool).toBe('move');
    expect(useEditor.getState().notice).toContain('Release');
    useEditor.getState().cancelPlacementGesture();
    useEditor.getState().finishCurrentMove();
    expect(useEditor.getState().tool).toBe('select');
  });

  it('commits exact off-board free coordinates and preserves them through undo/redo',()=>{
    const imported:KiCadImport={
      sourcePath:'test.kicad_pro',schematicPath:'test.kicad_sch',
      cliVersion:'10',netCount:0,sheets:[],
      components:[{id:'U',reference:'U4',value:'Driver',
        footprint:'Custom:Driver',libraryId:'Device:Driver',sheetPath:'/',pins:{}}],
    };
    useEditor.getState().importKiCad(imported);
    useEditor.getState().selectComponent('U');
    const base=useEditor.getState().history.length;
    expect(useEditor.getState().beginPlacementGesture('U','browser')).toBe(true);
    const free={
      componentId:'U',anchorHole:{column:0,row:0},
      freePositionMm:[96.75,-63.125] as [number,number],
      rotationQuarterTurns:2 as const,side:'bottom' as const,
    };
    useEditor.getState().updatePlacementGesture(free);
    expect(useEditor.getState().commitPlacementGesture()).toBe(true);
    expect(useEditor.getState().history).toHaveLength(base+1);
    expect(useEditor.getState().document.placements?.[0].freePositionMm).toEqual([96.75,-63.125]);
    expect(isProjectDocument(JSON.parse(JSON.stringify(useEditor.getState().document)))).toBe(true);
    useEditor.getState().undo();
    expect(useEditor.getState().document.placements).toHaveLength(0);
    useEditor.getState().redo();
    expect(useEditor.getState().document.placements?.[0].freePositionMm).toEqual([96.75,-63.125]);
  });

  it('rejects duplicated component placements or invalid hole anchors', () => {
    const document = createDocument();
    document.placements = [{
      componentId: 'a', anchorHole: { column: 1, row: 1 },
      rotationQuarterTurns: 0, side: 'top',
    }];
    expect(isProjectDocument(document)).toBe(true);
    document.placements.push({ ...document.placements[0] });
    expect(isProjectDocument(document)).toBe(false);
    document.placements.pop();
    document.placements[0].anchorHole.row = -1;
    expect(isProjectDocument(document)).toBe(false);
  });

  it('renames the project without mutating the previous document history', () => {
    const initial = useEditor.getState().document.name;
    useEditor.getState().renameProject('Test board');
    expect(useEditor.getState().document.name).toBe('Test board');
    useEditor.getState().undo();
    expect(useEditor.getState().document.name).toBe(initial);
  });
  it('creates a wire on a rotated secondary board in world coordinates and persists ownership',()=>{
    const doc=createDocument();
    const secondary={id:'board-secondary',name:'Second board',definition:{...doc.board},
      positionMm:[200,15] as [number,number],rotationQuarterTurns:1 as const};
    doc.boardInstances=[...doc.boardInstances!,secondary];
    useEditor.getState().setDocument(doc);
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire({column:18,row:27,boardId:secondary.id});
    const state=useEditor.getState();
    expect(state.document.wires).toHaveLength(1);
    const wire=state.document.wires[0];
    expect(wire.start).toEqual({kind:'boardHole',boardId:'board-secondary',
      hole:{column:18,row:27}});
    expect(wire.points[0]).toEqual([200,0.06,12.46]);
    expect(isProjectDocument(JSON.parse(JSON.stringify(state.document)))).toBe(true);
    useEditor.getState().undo();
    expect(useEditor.getState().document.wires).toHaveLength(0);
    useEditor.getState().redo();
    expect(useEditor.getState().document.wires[0].start.boardId).toBe('board-secondary');
  });

  it('does not allow creating a secondary-board wire from a nonexistent grid hole',()=>{
    const doc=createDocument();
    doc.boardInstances=[...doc.boardInstances!,{id:'board-secondary',name:'Small',
      definition:{...doc.board,columns:5,rows:5,outlineWidthMm:undefined,
        outlineDepthMm:undefined},positionMm:[200,0],rotationQuarterTurns:0}];
    useEditor.getState().setDocument(doc);
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire({column:18,row:27,boardId:'board-secondary'});
    expect(useEditor.getState().document.wires).toHaveLength(0);
    expect(useEditor.getState().notice).toContain('not on an available board');
  });

});
