import {Html} from '@react-three/drei';
import * as THREE from 'three';
import {Puzzle} from 'lucide-react';
import {Board} from './Board';
import {useEditor} from '../app/store';
import {assemblyBoards,PRIMARY_BOARD_ID,type BoardEdge} from '../domain/document';
import {BOARD_EDGE_SIDES,boardPhysicalSize} from '../domain/board-assembly';
import type {AssemblyDisplayStyle} from '../app/assembly-view-settings';

/** Physical board instances share one 3D workspace. The legacy editing grid
 * remains on the primary board until cross-board wiring is implemented. */
export function BoardsScene({displayStyle}:{displayStyle:AssemblyDisplayStyle}) {
  const document=useEditor(s=>s.document);
  const selected=useEditor(s=>s.selectedBoardId);
  const pending=useEditor(s=>s.pendingEdgeJoin);
  const select=useEditor(s=>s.selectBoard);
  const join=useEditor(s=>s.clickBoardEdge);
  const boardInstances=assemblyBoards(document);
  return <group>
    {boardInstances.map((instance,index)=>{
      const [width,depth]=boardPhysicalSize(instance.definition);
      const edges:Record<BoardEdge,[number,number,number]>={
        north:[0,1.4,-depth/2-2.5],
        south:[0,1.4,depth/2+2.5],
        east:[width/2+2.5,1.4,0],
        west:[-width/2-2.5,1.4,0],
      };
      const isPrimary=index===0||instance.id===PRIMARY_BOARD_ID;
      return <group key={instance.id}
        position={[instance.positionMm[0],0,instance.positionMm[1]]}
        rotation={[0,instance.rotationQuarterTurns*Math.PI/2,0]}>
        <Board definition={instance.definition} displayStyle={displayStyle}
          interactive={isPrimary} onSelect={()=>select(instance.id)}/>
        {selected===instance.id && <lineSegments position={[0,-instance.definition.thicknessMm/2,0]}
          raycast={()=>null}>
          <edgesGeometry args={[new THREE.BoxGeometry(width,instance.definition.thicknessMm+.25,depth)]}/>
          <lineBasicMaterial color="#3f87e8" depthTest={false}/>
        </lineSegments>}
        {BOARD_EDGE_SIDES.map(edge=><Html key={edge}
          position={edges[edge]} center distanceFactor={85}
          style={{pointerEvents:'auto'}}>
          <button type="button" className={
            'board-join-handle'+(pending?.boardId===instance.id&&pending.edge===edge?' pending':'')
          } title={pending
            ? pending.boardId===instance.id?'Cannot join a board to itself':'Join this edge to selected board'
            :'Start an edge-to-edge board join'}
            aria-label={`Join ${edge} edge of ${instance.definition.label}`}
            onClick={event=>{event.preventDefault();event.stopPropagation();join(instance.id,edge);}}>
            <Puzzle size={15}/>
          </button>
        </Html>)}
      </group>;
    })}
  </group>;
}
