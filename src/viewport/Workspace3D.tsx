import {componentWorldMeshes} from '../domain/mesh-collisions';
import {placementExtent} from '../domain/placement-validation';
import {PlacementDimensions} from './PlacementDimensions';
import {BuildGuideSolderTarget} from './BuildGuideSolderTarget';
import {SharedWireTwists} from './SharedWireTwists';
import {buildJointKey, type deriveBuildSource} from '../domain/build-guide/source';
import {TWIST_PREVIEW_OFFSET_Y_MM} from '../domain/build-guide/twist-animation';
import {assemblyDemoBoardAngle, componentDemoFrame} from '../domain/build-guide/component-animation';
import {INITIAL_CAD_CAMERA} from '../domain/build-guide/reference-mark';
import type {BuildAccessFinding} from '../domain/build-guide/access';
import {BuildAccessOverlay} from './BuildAccessOverlay';
import {buildGuideSolderSites, type BuildProjection} from './build-guide-scene';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Canvas, events as fiberEvents, useThree, useFrame } from '@react-three/fiber';
import { GizmoHelper, GizmoViewport, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import {convertCameraProjection,resizeOrthographicCamera,
  type CameraProjection} from './camera-projection';
import { BoardsScene } from './BoardsScene';
import {viewportPalette} from './viewport-theme';
import {BuildGuideWirePreparation, type WirePreparationPreview} from './BuildGuideWirePreparation';
import { BuildGuideBridge, BuildGuideTwistBundle, BuildGuideWireInsertion, BuildGuideSolder, BuildGuideWires, Wires, type BridgePreview, type WireInsertionPreview } from './Wires';
import {AutoRoutePreview} from './AutoRoutePreview';
import type {PhysicalWire} from '../wiring/model/wire';
import { ElectricalOverlay } from './ElectricalOverlay';
import {visibleCadIntersections,cadCandidates,selectionKey,
  type CadSelection} from '../cad-interaction/selection-resolver';
import {CadPickContext,type CadPick} from '../cad-interaction/pick-context';
import {cycleOverlap,selectOverlapIndex,type OverlapCycle} from '../cad-interaction/overlap-cycler';
import {keepOverlapOpen} from '../cad-interaction/overlap-proximity';
import {OverlapPicker} from '../cad-interaction/OverlapPicker';
import {SCISSORS_CURSOR} from '../wiring/ui/scissors-cursor';
import {PENCIL_CURSOR} from '../wiring/ui/pencil-cursor';
import { PlacedComponents } from './PlacedComponents';
import {ViewportErrorBoundary} from './ViewportErrorBoundary';
import {CAD_AXIS_LABELS,CAD_AXIS_COLORS} from './cad-axis-labels';
import {beginLoading,type LoadingSession} from '../app/loading-tasks';
import {finishProjectLoad,placedModelReadiness,
  projectLoadAssets,projectLoadEpoch} from '../app/project-load-lifecycle';
import {useModelAssets} from './model-assets';
import {assemblyBoards, type BoardInstance, type BoardHole} from '../domain/document';
import {boardPhysicalSize,boardWorldSize} from '../domain/board-assembly';
import {componentObstacles} from '../wiring/editor/component-obstacles';
import {cameraMouseButtons,CAMERA_ORBIT} from './camera-navigation';
import {guideSolderTargetVisible,guidePanPose} from './guide-camera-pan';
import {cameraGridY,cameraUpY,reflectCameraHeight,
  cameraFacingSide,type CameraViewSide} from './camera-view-side';
import { useEditor } from '../app/store';
import type {BoardProjection} from '../domain/placement-validation';
import {boardHoleWorld} from '../domain/geometry/board-frames';
import {projectRayToBoard} from '../domain/geometry/board-projector';
import type { NavigationInput } from '../app/navigation-input';
import type { AssemblyDisplayStyle, AssemblyVisibility } from '../app/assembly-view-settings';

export type ViewPreset = 'isometric' | 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right';

export interface CameraCommand {
  preset: ViewPreset;
  revision: number;
  /** When provided, focus this world-space point without changing orbit orientation. */
  focus?: [number, number, number];
  accessCamera?: readonly [number, number, number];
  guideFrame?: {overview: readonly (readonly [number,number,number])[]; detail: readonly (readonly [number,number,number])[]; closeUp?: boolean; direction?: readonly [number,number,number]; quick?: boolean; preserveAngle?: boolean;
    /** Stay at current zoom when a solder pad is visible from its working face. */
    panIfVisible?:{point:readonly [number,number,number];normalY:-1|1};};
  onSettled?: () => void;
}

export type BoardProjector = (clientX:number,clientY:number)=>BoardProjection|null;

interface Workspace3DProps {
  darkMode: boolean;
  routePreview?: readonly PhysicalWire[];
  build?: BuildProjection;
  assemblyDemoTime?: number;
  wirePreparation?: WirePreparationPreview;
  wireInsertion?: WireInsertionPreview;
  twistPreview?: {wires: readonly PhysicalWire[]; jointKey:string; time:number};
  solderTarget?: {board: BoardInstance; hole: BoardHole; showDimensions:boolean};
  bridgePreview?: BridgePreview;
  dimensionPart?: ReturnType<typeof deriveBuildSource>['components'][number];
  buildFinding?: BuildAccessFinding;
  referenceReplay?: number;
  referenceMark?: 'animate' | 'fixed';
  visibility: AssemblyVisibility;
  displayStyle: AssemblyDisplayStyle;
  projection:CameraProjection;
  viewSide:CameraViewSide;
  onFacingSideChange:(side:CameraViewSide)=>void;
  cameraCommand: CameraCommand;
  navigationInput: NavigationInput;
  onComponentMenu?: (id: string, x: number, y: number) => void;
  onProjector?: (fn:BoardProjector|null)=>void;
}

const CAMERA_DISTANCE = 105;

const CAMERA_POSITIONS: Record<ViewPreset, readonly [number, number, number]> = {
  isometric: INITIAL_CAD_CAMERA,
  top: [0.01, CAMERA_DISTANCE, 0],
  bottom: [0.01, -CAMERA_DISTANCE, 0],
  front: [0, 12, CAMERA_DISTANCE],
  back: [0, 12, -CAMERA_DISTANCE],
  left: [-CAMERA_DISTANCE, 12, 0],
  right: [CAMERA_DISTANCE, 12, 0],
};

/**
 * OrbitControls caches the camera-up quaternion at construction time.
 * Unmount the old controller, switch the camera normal, then mount a fresh
 * controller. Simply mutating camera.up on an existing OrbitControls does NOT
 * change its underlying polar reference frame.
 *
 * The orbit target is tracked on each controls change, preserving an arbitrary
 * pan target and zoom distance when swapping the physical face considered up.
 */
function SideAwareOrbitControls({side,topDown,projection,navigationInput,enabled,zoomEnabled,guided}:{
  side:CameraViewSide;topDown:boolean;projection:CameraProjection;
  navigationInput:NavigationInput;enabled:boolean;zoomEnabled:boolean;guided:boolean;
}) {
  const {camera,invalidate}=useThree();
  const [preparedKey,setPreparedKey]=useState<string|null>(null);
  const controllerKey=side+(topDown?':top':':orbit')+':'+projection;
  const previousSide=useRef(side);
  const target=useRef(new THREE.Vector3());
  const orbitRef=useRef<ComponentRef<typeof OrbitControls>>(null);

  useLayoutEffect(()=>{
    if(previousSide.current!==side && !guided){
      camera.position.y=reflectCameraHeight(camera.position.y,target.current.y);
    }
    // A top-down direction is parallel to the normal Y-up vector.
    // Give plan view a stable -Z screen-up direction instead of a pole roll.
    camera.up.set(0,topDown?0:cameraUpY(side),topDown?-1:0);
    camera.lookAt(target.current);
    camera.updateMatrixWorld();
    previousSide.current=side;
    // A new OrbitControls must be constructed after the up-axis changes.
    setPreparedKey(controllerKey);
    invalidate();
  },[side,topDown,controllerKey,camera,invalidate,guided]);

  if(preparedKey!==controllerKey)return null;
  return <OrbitControls key={controllerKey} ref={orbitRef}
    enabled={enabled} enableZoom={zoomEnabled}
    makeDefault
    target={[target.current.x,target.current.y,target.current.z]}
    onChange={()=>{if(orbitRef.current)target.current.copy(orbitRef.current.target);}}
    mouseButtons={cameraMouseButtons(navigationInput)}
    zoomSpeed={-1}
    minDistance={0.18}
    maxDistance={260}
    maxZoom={240}
    {...CAMERA_ORBIT}
  />;
}

/** React Three Fiber uses the active camera for rendering and raycasts.
 * Switch the actual projection while matching the apparent scene size at
 * the OrbitControls target, preserving camera direction and pan focus. */
function ProjectionController({projection}:{projection:CameraProjection}){
  const {camera,controls,set,size,invalidate}=useThree();
  useLayoutEffect(()=>{
    if((projection==='perspective' && camera instanceof THREE.PerspectiveCamera) ||
       (projection==='orthographic' && camera instanceof THREE.OrthographicCamera))
      return;
    if(!(camera instanceof THREE.PerspectiveCamera ||
         camera instanceof THREE.OrthographicCamera))return;
    const target=(controls as unknown as {target?:THREE.Vector3}|null)?.target?.clone()
      ??new THREE.Vector3();
    const next=convertCameraProjection(camera,target,
      size.width/Math.max(1,size.height),projection);
    set({camera:next});
    invalidate();
  },[projection,camera,controls,size.width,size.height,set,invalidate]);
  useLayoutEffect(()=>{
    if(!(camera instanceof THREE.OrthographicCamera))return;
    resizeOrthographicCamera(camera,size.width/Math.max(1,size.height));
    invalidate();
  },[camera,size.width,size.height,invalidate]);
  return null;
}

function CameraController({ command }: { command: CameraCommand }) {
  const { camera, controls, invalidate, size } = useThree();
  const handledRevision=useRef<number|null>(null);
  const guideController=useRef<typeof controls>(null);
  const animate=useRef<((delta:number)=>void)|null>(null);
  const onFramingInterrupted=useRef<(() => void)|undefined>(undefined);
  useFrame((_,delta)=>animate.current?.(delta));
  useEffect(()=>{
    const orbit=controls as unknown as THREE.EventDispatcher<{start: object}> | null;
    const interrupt=()=>{
      if (!animate.current) return;
      animate.current=null;
      onFramingInterrupted.current?.();
    };
    orbit?.addEventListener('start',interrupt);
    return ()=>orbit?.removeEventListener('start',interrupt);
  },[controls]);

  useEffect(() => {
    // Remounting OrbitControls when the normal flips must not reset the camera
    // back to the last preset, otherwise the face toggle cannot preserve view.
    const framingGuide=Boolean(command.guideFrame && !command.focus);
    if (!framingGuide) animate.current=null;
    const positionedFocus=Boolean(command.focus && command.accessCamera);
    const needsControls=framingGuide || positionedFocus;
    if (needsControls && !controls) return;
    if (handledRevision.current===command.revision &&
      (!needsControls || guideController.current===controls)) return;
    handledRevision.current=command.revision;
    guideController.current=needsControls ? controls : null;
    const orbit = controls as unknown as { target: THREE.Vector3; update: () => void } | null;
    const target = command.focus ? new THREE.Vector3(...command.focus) : new THREE.Vector3();
    if (command.guideFrame && !command.focus && orbit) {
      const {overview,detail,closeUp,direction:heading,quick,preserveAngle,panIfVisible}=command.guideFrame;
      // When the solder pad is already on-screen, gently move the existing
      // camera and orbit point together, without zooming out or orbiting.
      if(panIfVisible&&guideSolderTargetVisible(camera,panIfVisible.point,panIfVisible.normalY)){
        const destination=new THREE.Vector3(...panIfVisible.point);
        const initialTarget=orbit.target.clone();
        const initialCamera=camera.position.clone();
        let elapsed=0;
        onFramingInterrupted.current=command.onSettled;
        animate.current=(delta)=>{
          elapsed+=Math.min(delta,0.05);
          const pose=guidePanPose(initialCamera,initialTarget,destination,elapsed/0.46);
          orbit.target.copy(pose.target);
          camera.position.copy(pose.camera);
          orbit.update();
          invalidate();
          if(elapsed>=0.46){
            animate.current=null;
            command.onSettled?.();
          }
        };
        invalidate();
        return;
      }
      const aspect=Math.max(0.01,size.width/Math.max(1,size.height));
      const boundsFor=(points:typeof overview)=>new THREE.Box3().setFromPoints(
        points.map(point=>new THREE.Vector3(...point)));
      const overviewBounds=boundsFor(overview);
      const detailBounds=boundsFor(detail.length ? detail : overview);
      const overviewCenter=overviewBounds.getCenter(new THREE.Vector3());
      detailBounds.getCenter(target);
      const extent=detailBounds.getSize(new THREE.Vector3());
      const overviewSize=overviewBounds.getSize(new THREE.Vector3());
      const finalHeight=closeUp ? Math.max(7,Math.hypot(extent.x,extent.y,extent.z)+4,
        (Math.hypot(extent.x,extent.y,extent.z)+4)/aspect) :
        Math.max(24,extent.z+16,(extent.x+30)/aspect,extent.y+20);
      const wideHeight=Math.max(finalHeight,overviewSize.z*1.35,overviewSize.x*1.35/aspect);
      const startTarget=orbit.target.clone();
      const startOffset=camera.position.clone().sub(startTarget);
      const fromDirection=startOffset.clone().normalize();
      const toDirection=preserveAngle ? fromDirection : (heading ? new THREE.Vector3(...heading) :
        new THREE.Vector3(0,command.preset==='bottom'?-1:1,0.12)).normalize();
      const rotation=new THREE.Quaternion().setFromUnitVectors(fromDirection,toDirection);
      const turn=new THREE.Quaternion();
      const direction=new THREE.Vector3();
      const ortho=camera instanceof THREE.OrthographicCamera ? camera : null;
      const fovFactor=camera instanceof THREE.PerspectiveCamera
        ? 2*Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()/2)) : 1;
      const startHeight=ortho ? (ortho.top-ortho.bottom)/ortho.zoom : startOffset.length()*fovFactor;
      const ease=(t:number)=>{const x=THREE.MathUtils.clamp(t,0,1);return x*x*(3-2*x);};
      let elapsed=0;
      onFramingInterrupted.current=command.onSettled;
      animate.current=(delta)=>{
        elapsed+=Math.min(delta,0.05);
        const reset=quick ? 0 : ease(elapsed/0.32);
        const rotate=quick ? ease(elapsed/0.4) : ease((elapsed-0.32)/0.48);
        const zoom=quick ? rotate : ease((elapsed-0.8)/0.42);
        orbit.target.copy(startTarget).lerp(overviewCenter,reset).lerp(target,zoom);
        const height=THREE.MathUtils.lerp(THREE.MathUtils.lerp(startHeight,wideHeight,reset),finalHeight,zoom);
        direction.copy(fromDirection).applyQuaternion(turn.identity().slerp(rotation,rotate));
        camera.position.copy(orbit.target).addScaledVector(direction,ortho ? startOffset.length() :
          Math.min(260,height/fovFactor));
        if (ortho) {
          ortho.zoom=(ortho.top-ortho.bottom)/height;
          ortho.updateProjectionMatrix();
        }
        orbit.update();
        invalidate();
        if (elapsed>=(quick ? 0.4 : 1.22)) {
          animate.current=null;
          command.onSettled?.();
        }
      };
      invalidate();
      return;
    } else if (command.focus && command.accessCamera) {
      camera.position.set(...command.accessCamera);
    } else if (command.focus) {
      const offset = camera.position.clone()
        .sub(orbit?.target ?? new THREE.Vector3());
      if (offset.lengthSq() < 1) offset.set(...CAMERA_POSITIONS[command.preset]);
      offset.setLength(Math.min(offset.length(), 48));
      camera.position.copy(target).add(offset);
    } else {
      const [x, y, z] = CAMERA_POSITIONS[command.preset];
      camera.position.set(x, y, z);
    }
    // SideAwareOrbitControls owns camera.up for the selected view normal.
    if (orbit) {
      orbit.target.copy(target);
      orbit.update();
    } else {
      camera.lookAt(target);
    }
    invalidate();
  }, [command, camera, controls, invalidate, size]);

  return null;
}

/** Camera framing belongs to deliberate board layout commands, not to
 * document Undo/Redo. A restored board must not pan or zoom the viewport. */
function FitAssemblyBoards(){
  const project=useEditor(s=>s.document);
  const frameRevision=useEditor(s=>s.assemblyFrameRevision);
  const {camera,controls,size,invalidate}=useThree();
  const boards=assemblyBoards(project);
  const layout=boards.map(board=>{
    const [width,depth]=boardWorldSize(board);
    return {id:board.id,x:board.positionMm[0],z:board.positionMm[1],
      width,depth,rotation:board.rotationQuarterTurns};
  });
  // The project identifier frames newly opened projects; the revision
  // advances only for explicit Add/Rotate/Resize/Join actions in the store.
  // Undo and Redo restore geometry without changing camera or controls.
  const signature=project.id+':'+frameRevision;
  const lastSignature=useRef<string|null>(null);
  useEffect(()=>{
    if(lastSignature.current===signature)return;
    lastSignature.current=signature;
    if(!layout.length||!size.width||!size.height)return;
    const bounds=new THREE.Box3();
    for(const board of layout){
      bounds.expandByPoint(new THREE.Vector3(
        board.x-board.width/2,-8,board.z-board.depth/2));
      bounds.expandByPoint(new THREE.Vector3(
        board.x+board.width/2,38,board.z+board.depth/2));
    }
    const center=bounds.getCenter(new THREE.Vector3());
    const diagonal=bounds.getSize(new THREE.Vector3());
    const radius=Math.max(15,diagonal.length()/2);
    const orbit=controls as unknown as {
      target?:THREE.Vector3;update?:()=>void;
    }|null;
    const direction=camera.position.clone().sub(orbit?.target??new THREE.Vector3());
    if(direction.lengthSq()<1)direction.set(62,75,74);
    if(camera instanceof THREE.PerspectiveCamera){
      const vfov=THREE.MathUtils.degToRad(camera.fov);
      const hfov=2*Math.atan(Math.tan(vfov/2)*size.width/size.height);
      const distance=radius/Math.sin(Math.min(hfov,vfov)/2)*1.22;
      camera.position.copy(center).add(direction.setLength(distance));
    }else if(camera instanceof THREE.OrthographicCamera){
      const viewWidth=camera.right-camera.left;
      const viewHeight=camera.top-camera.bottom;
      camera.zoom=Math.min(viewWidth/(diagonal.x*1.30),
        viewHeight/(Math.max(diagonal.z,diagonal.y)*1.30));
      camera.position.copy(center).add(direction.setLength(Math.max(100,radius*2)));
      camera.updateProjectionMatrix();
    }
    if(orbit?.target){orbit.target.copy(center);orbit.update?.();}
    else camera.lookAt(center);
    camera.updateMatrixWorld();
    invalidate();
  },[signature,controls,camera,size.width,size.height,invalidate]);
  return null;
}

/** Bridges R3F's live camera ray to the pure per-board projection solver.
 * All board faces are tested before falling back to off-board staging. */
function BoardProjectionBridge({ onProjector }: {
  onProjector?: (fn:BoardProjector|null)=>void;
}) {
  const { camera, gl } = useThree();
  const doc = useEditor(state=>state.document);
  const preferredId=useEditor(state=>state.selectedBoardId);
  const project = useCallback<BoardProjector>((clientX,clientY) => {
    const rect = gl.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height
      || clientX<rect.left || clientX>rect.right
      || clientY<rect.top || clientY>rect.bottom) return null;
    const pointer = new THREE.Vector2(
      (clientX-rect.left)/rect.width*2-1,
      1-(clientY-rect.top)/rect.height*2,
    );
    const caster=new THREE.Raycaster();
    caster.setFromCamera(pointer,camera);
    return projectRayToBoard(doc,
      [caster.ray.origin.x,caster.ray.origin.y,caster.ray.origin.z],
      [caster.ray.direction.x,caster.ray.direction.y,caster.ray.direction.z],
      preferredId);
  },[camera,gl,doc,preferredId]);
  useEffect(()=>{
    onProjector?.(project);
    return ()=>onProjector?.(null);
  },[onProjector,project]);
  return null;
}

/** Bound picking to the actual 3D assembly rather than the camera's
 * entire 1000 mm viewing frustum. The radius follows the camera orbit and
 * grows with connected boards, wires, and loaded component envelopes, so
 * legitimate off-axis or elevated geometry stays selectable.
 */
function VisibleSceneRayBounds(){
  const project=useEditor(s=>s.document);
  const records=useModelAssets(s=>s.records);
  const sphere=useMemo(()=>{
    const bounds=new THREE.Box3();
    for(const board of assemblyBoards(project)){
      const [width,depth]=boardPhysicalSize(board.definition);
      const radial=Math.hypot(width,depth)/2+4;
      const x=board.positionMm[0],z=board.positionMm[1];
      bounds.expandByPoint(new THREE.Vector3(
        x-radial,-board.definition.thicknessMm-12,z-radial));
      bounds.expandByPoint(new THREE.Vector3(x+radial,70,z+radial));
    }
    for(const wire of project.wires)for(const point of wire.points)
      bounds.expandByPoint(new THREE.Vector3(...point));
    for(const obstacle of componentObstacles(project)){
      bounds.expandByPoint(new THREE.Vector3(...obstacle.min));
      bounds.expandByPoint(new THREE.Vector3(...obstacle.max));
    }
    if(bounds.isEmpty())bounds.setFromCenterAndSize(
      new THREE.Vector3(),new THREE.Vector3(20,20,20));
    return bounds.getBoundingSphere(new THREE.Sphere());
  },[project,records]);
  useFrame(({camera,raycaster})=>{
    const cameraFar=camera instanceof THREE.PerspectiveCamera||
      camera instanceof THREE.OrthographicCamera?camera.far:1000;
    raycaster.far=Math.min(cameraFar,
      Math.max(50,camera.position.distanceTo(sphere.center)+sphere.radius+12));
  });
  return null;
}

/** Report that the renderer has produced two frames after a fresh Canvas mount.
 * Unlike a timeout, this cannot claim the viewport is ready before drawing.
 */
function ViewportReady({onReady}:{onReady:()=>void}) {
  const frames=useRef(0);
  useFrame(()=>{
    if(frames.current++===1)onReady();
  });
  return null;
}

/** Observe the camera after OrbitControls and presets update its pose.
 * React state is set only when the displayed face changes. */
function CameraFaceObserver({onFacingChange}:{
  onFacingChange:(side:CameraViewSide)=>void;
}){
  const last=useRef<CameraViewSide>('component');
  useFrame(({camera,controls})=>{
    const targetY=(controls as {target?:THREE.Vector3}|null)?.target?.y??0;
    const next=cameraFacingSide(camera.position.y,targetY,last.current);
    if(next!==last.current){
      last.current=next;
      onFacingChange(next);
    }
  });
  return null;
}

function Scene({ darkMode, visibility, displayStyle, projection, cameraCommand, navigationInput, viewSide,
  onViewportReady, viewportEpoch, onComponentMenu, onProjector,zoomLocked,routePreview,build,assemblyDemoTime,wirePreparation,wireInsertion,twistPreview,solderTarget,bridgePreview,dimensionPart,buildFinding,referenceMark,referenceReplay,onFacingChange }:
  Omit<Workspace3DProps,'onFacingSideChange'> & {
    onViewportReady:()=>void;viewportEpoch:string;zoomLocked:boolean;
    onFacingChange:(side:CameraViewSide)=>void}) {
  const manipulating = useEditor(state => Boolean(state.placementGesture));
  const wireHandleDragging=useEditor(state=>state.wireHandleDragging);
  const reviewingWireVertices=useEditor(state=>Boolean(state.saveMergeReview));
  const routingDocument=useEditor(state=>state.document);
  const palette=viewportPalette(darkMode);
  const demo=assemblyDemoTime===undefined?undefined:build?.preview;
  const frame=demo?componentDemoFrame(demo.kind,assemblyDemoTime!):undefined;
  const boardAngle=demo ? assemblyDemoBoardAngle(demo.kind,assemblyDemoTime!,Boolean(dimensionPart)) : 0;
  const dimensionBoard=dimensionPart?.board;
  const jointLead=dimensionPart?.leads.find(({attachment:{hole}})=>
    dimensionBoard && buildJointKey(dimensionBoard.id,hole,'bottom')===demo?.jointKey);
  const dimensionRecord = useModelAssets(state => dimensionPart?.component
    ? state.records[dimensionPart.component.footprint] : undefined);
  const outline = useMemo(() => {
    if (!dimensionBoard || !dimensionPart) return undefined;
    const part = dimensionPart.component;
    const model = part && dimensionRecord ? componentWorldMeshes(routingDocument,
      dimensionPart.placement, {[part.footprint]: dimensionRecord}, 'board') : null;
    if (model) {
      const bounds=new THREE.Box3();
      const vertex=new THREE.Vector3();
      for (const {geometry,matrix} of model.meshes) {
        const position=geometry.getAttribute('position');
        for (let i=0;i<position.count;i++)
          bounds.expandByPoint(vertex.fromBufferAttribute(position,i).applyMatrix4(matrix));
      }
      if (!bounds.isEmpty()) return {left:bounds.min.x,right:bounds.max.x,top:bounds.min.z,bottom:bounds.max.z};
    }
    if (dimensionPart.footprint)
      return placementExtent(dimensionBoard.definition,dimensionPart.placement,dimensionPart.footprint);
  }, [routingDocument,dimensionBoard,dimensionPart,dimensionRecord]);
  const dimensionTarget = demo?.kind==='solder' ? jointLead?.attachment.hole : outline;
  const bridgeCompleted = Boolean(bridgePreview && build?.completedBridges.has(bridgePreview.id));
  const solderSites = useMemo(()=>build && visibility.solder
    ? buildGuideSolderSites(routingDocument,build,visibility)
    : [],[routingDocument,build,visibility]);
  const previewSolder=build && demo?.jointKey && frame?.solderAmount && visibility.solder &&
    !build.completedSolderJointIds.has(demo.jointKey)
    ? buildGuideSolderSites(routingDocument,{...build,completedSolderJointIds:new Set([demo.jointKey])},visibility) : [];
  return (
    <>
      <color attach="background" args={[palette.background]} />
      <ambientLight intensity={1.8} />
      <hemisphereLight args={['#ffffff', '#a3a9b2', 1.0]} />
      <directionalLight position={[30, 55, 35]} intensity={2.5} />
      <directionalLight position={[-25, 18, -15]} intensity={0.8} />
      {!wirePreparation && visibility.grid && <gridHelper args={[250, 100, palette.gridMajor, palette.gridMinor]}
        position={[0,cameraGridY(viewSide),0]} />}
      {wirePreparation ? <BuildGuideWirePreparation preview={wirePreparation} displayStyle={displayStyle}/> :
      <group rotation={[boardAngle,0,0]}>
      {visibility.board && <BoardsScene displayStyle={displayStyle} showCopper={visibility.copper} showHoles={visibility.holes} readOnly={Boolean(build)} referenceMark={referenceMark} referenceReplay={referenceReplay}/>}
      {build ? <>
        {(visibility.wires || visibility.solder) && <BuildGuideWires project={routingDocument} build={build}
          displayStyle={displayStyle} showWires={visibility.wires} showSolder={visibility.solder}/>}
        {visibility.solder && (visibility.wires || visibility.components) &&
          <BuildGuideSolder sites={solderSites} displayStyle={displayStyle}
            unconfirmedIds={build.unconfirmed.solderJointIds}/>}
        {previewSolder.length>0 && <BuildGuideSolder sites={previewSolder} displayStyle={displayStyle}
          amount={frame?.solderAmount}/>}
        {previewSolder.length>0 && assemblyDemoTime!==undefined && assemblyDemoTime<0.94 &&
          previewSolder.map(({board,hole})=>{
            const [x,,z]=boardHoleWorld(board,hole);
            const lift=5*Math.min(1,Math.abs(assemblyDemoTime-0.55)*2);
            return <mesh key={board.id} position={[x+1,-board.definition.thicknessMm-2-lift,z]}
              rotation={[0,0,0.5]} raycast={()=>null}>
              <coneGeometry args={[0.45,3.8,12]}/>
              <meshStandardMaterial color="#79848c" roughness={0.45}/>
            </mesh>;
          })}
      </> : <>
        {(visibility.wires||reviewingWireVertices) &&
          <Wires displayStyle={displayStyle} showSolder={visibility.solder}/>}
        <ElectricalOverlay showAirwires={visibility.airwires} previewWires={routePreview}/>
      </>}
      {!build && routePreview?.length ? <AutoRoutePreview project={routingDocument}
        wires={routePreview}/> : null}
      {(visibility.components || visibility.footprintComponentSide ||
        visibility.footprintSolderSide) && <PlacedComponents
          displayStyle={displayStyle} showComponents={visibility.components}
          showSolder={visibility.solder}
          showFootprintComponentSide={visibility.footprintComponentSide}
          showFootprintSolderSide={visibility.footprintSolderSide}
          installedIds={build?.installedComponentIds} unconfirmedIds={build?.unconfirmed.componentIds}
          buildPart={demo?.componentId && frame && !build?.installedComponentIds.has(demo.componentId)
            ? {id:demo.componentId,offsetMm:frame.offsetMm} : undefined} onComponentMenu={onComponentMenu}/>}
      {build && visibility.wires && twistPreview && <>
        <BuildGuideTwistBundle project={routingDocument} wires={twistPreview.wires}
          displayStyle={displayStyle}/>
        <SharedWireTwists wires={twistPreview.wires}
          displayStyle={displayStyle} time={twistPreview.time}
          offsetY={TWIST_PREVIEW_OFFSET_Y_MM}
          showSite={anchor=>buildJointKey(anchor.boardId,anchor.hole,anchor.face)===twistPreview.jointKey}/>
      </>}
      {build && solderTarget && <BuildGuideSolderTarget
        board={solderTarget.board} hole={solderTarget.hole}/>}
      {build && visibility.board && solderTarget?.showDimensions && <PlacementDimensions
        board={solderTarget.board} target={solderTarget.hole} bottom nearestEdges compactLabels/>}
      {build && wireInsertion && visibility.wires && <BuildGuideWireInsertion preview={wireInsertion}
        build={build} displayStyle={displayStyle} showBoard={visibility.board}/>}
      {build && bridgePreview && <>
        <BuildGuideBridge preview={bridgePreview} displayStyle={displayStyle}
          showSolder={visibility.solder} showWires={visibility.wires}
          completed={bridgeCompleted} completedSolderJointIds={build.completedSolderJointIds}/>
        {visibility.board && <PlacementDimensions board={bridgePreview.board}
          target={bridgePreview.holes[0]} bottom nearestEdges compactLabels/>}
      </>}
      {visibility.board && dimensionBoard && dimensionPart && dimensionTarget &&
        (demo?.kind==='align' || demo?.kind==='install-component' || jointLead) &&
        <PlacementDimensions board={dimensionBoard}
          target={dimensionTarget}
          edgePins={demo?.kind==='solder' ? undefined : dimensionPart.leads.map(lead=>({
            hole:lead.attachment.hole,padNumber:lead.padNumber,
          }))}
          bottom={demo?.kind==='solder' || dimensionPart.placement.side==='bottom'}
          pinLabel={demo?.kind==='solder' && jointLead ? `Pin ${jointLead.padNumber}` : undefined}/>}
      </group>}
      {build && buildFinding && <BuildAccessOverlay project={routingDocument}
        finding={buildFinding} visibility={visibility}/>}
      <ProjectionController projection={projection}/>
      <SideAwareOrbitControls guided={Boolean(cameraCommand.accessCamera || (cameraCommand.guideFrame && !cameraCommand.focus))} side={viewSide} topDown={cameraCommand.preset==='top'}
        projection={projection} navigationInput={navigationInput}
        enabled={Boolean(build)||(!manipulating && !wireHandleDragging)} zoomEnabled={!zoomLocked}/>
      <CameraController command={cameraCommand} />
      <CameraFaceObserver onFacingChange={onFacingChange}/>
      <FitAssemblyBoards/>
      <BoardProjectionBridge onProjector={onProjector}/>
      {!build && <VisibleSceneRayBounds/>}
      <GizmoHelper alignment="bottom-right" margin={[68, 68]}>
        <group userData={{editorPickPriority:150}}>
          <GizmoViewport axisColors={CAD_AXIS_COLORS}
            labels={CAD_AXIS_LABELS} labelColor="#ffffff" />
        </group>
      </GizmoHelper>
      <ViewportReady key={viewportEpoch} onReady={onViewportReady}/>
    </>
  );
}

export function Workspace3D({ darkMode, visibility, displayStyle, projection,viewSide,onFacingSideChange,
  cameraCommand, navigationInput, onComponentMenu, onProjector,routePreview,build,assemblyDemoTime,wirePreparation,wireInsertion,twistPreview,solderTarget,bridgePreview,dimensionPart,buildFinding,referenceMark,referenceReplay }: Workspace3DProps) {
  const preferWires=useEditor(state=>state.tool==='wire');
  const preferredWireId=useEditor(state=>state.tool==='wire'
    ?state.activeWireId??state.selectedWireId:null);
  const lastCandidates=useRef<CadSelection[]>([]);
  const overlapRef=useRef<OverlapCycle|null>(null);
  const overlapPopupRef=useRef<HTMLDivElement|null>(null);
  const [overlap,setOverlap]=useState<OverlapCycle|null>(null);
  const dismissOverlap=useCallback(()=>{
    overlapRef.current=null;
    setOverlap(null);
  },[]);
  useEffect(()=>{if(build)dismissOverlap();},[build,dismissOverlap]);
  const applySemanticSelection=useCallback((target:CadSelection,beginWire:boolean)=>{
    const editor=useEditor.getState();
    if(target.kind==='component')editor.selectComponent(target.id);
    else if(target.kind==='wire'){
      if(target.vertexIndex!==undefined)editor.selectWireVertex(target.id,target.vertexIndex);
      else editor.selectWire(target.id,target.segmentIndex);
    }
    else if(beginWire && editor.tool==='wire')editor.startWire(target.hole);
    else editor.selectHole(target.hole);
  },[]);
  const onSemanticPick=useCallback<CadPick>((target,event,additive=false)=>{
    if(build)return;
    if(additive&&target.kind==='component'){
      dismissOverlap();
      useEditor.getState().toggleComponentSelection(target.id);
      return;
    }
    if(additive&&target.kind==='wire'&&useEditor.getState().tool==='wire'){
      dismissOverlap();
      if(target.vertexIndex!==undefined)
        useEditor.getState().selectWireVertex(target.id,target.vertexIndex,true);
      else useEditor.getState().selectWire(target.id,target.segmentIndex,true);
      return;
    }
    const current=lastCandidates.current;
    // A segment can receive R3F's click although the same wire's terminal
    // is also in the frontmost candidate set. Select the terminal directly.
    if(useEditor.getState().tool==='select'&&target.kind==='wire'){
      const endpoint=current.find(candidate=>candidate.kind==='wire'&&
        candidate.id===target.id&&candidate.vertexIndex!==undefined);
      if(endpoint){
        dismissOverlap();
        applySemanticSelection(endpoint,true);
        return;
      }
    }
    const matches=current.some(item=>selectionKey(item)===selectionKey(target));
    // In Wire mode, a single physical wire wins over an overlapping pad
    // or component immediately. Keep the picker only for two or more wires.
    if(preferWires&&target.kind==='wire'&&
      new Set(current.filter(item=>item.kind==='wire').map(item=>item.id)).size<=1){
      dismissOverlap();
      applySemanticSelection(target,true);
      return;
    }
    // Only a true overlap at this click location opens the ephemeral selector.
    // Selection is applied immediately, never staged until another click.
    if(matches&&current.length>1){
      const next:OverlapCycle={candidates:current,index:0,x:event.clientX,y:event.clientY};
      overlapRef.current=next;
      setOverlap(next);
      applySemanticSelection(current[0],false);
      return;
    }
    dismissOverlap();
    applySemanticSelection(target,true);
  },[applySemanticSelection,dismissOverlap,preferWires,build]);
  const hoverOverlap=useCallback((index:number)=>{
    const current=overlapRef.current;
    if(!current)return;
    const next=selectOverlapIndex(current,index);
    if(next===current)return;
    overlapRef.current=next;
    setOverlap(next);
    applySemanticSelection(next.candidates[next.index],false);
  },[applySemanticSelection]);
  const activateOverlap=useCallback((index:number)=>{
    const candidate=overlapRef.current?.candidates[index];
    if(candidate){
      hoverOverlap(index);
      // Clicking a destination in the interactive popup has exactly the
      // same routing semantics as clicking the underlying physical pad.
      applySemanticSelection(candidate,true);
    }
    dismissOverlap();
  },[hoverOverlap,dismissOverlap,applySemanticSelection]);
  useEffect(()=>{
    const dismissForShortcut=(event:KeyboardEvent)=>{
      if(event.key.toLowerCase()==='w'&&!event.ctrlKey&&!event.metaKey&&!event.altKey)
        dismissOverlap();
    };
    const dismissForBlur=()=>dismissOverlap();
    const dismissForMovement=(event:PointerEvent)=>{
      const current=overlapRef.current;
      if(!current)return;
      const popup=overlapPopupRef.current?.getBoundingClientRect();
      // The menu may mount one frame after the click. Do not close it while
      // its first DOM measurement is pending.
      if(!popup)return;
      if(!keepOverlapOpen({x:event.clientX,y:event.clientY},
        {x:current.x,y:current.y},popup))dismissOverlap();
    };
    window.addEventListener('keydown',dismissForShortcut,true);
    window.addEventListener('pointermove',dismissForMovement,true);
    window.addEventListener('blur',dismissForBlur);
    return ()=>{
      window.removeEventListener('keydown',dismissForShortcut,true);
      window.removeEventListener('pointermove',dismissForMovement,true);
      window.removeEventListener('blur',dismissForBlur);
    };
  },[dismissOverlap]);
  const scissorsActive=useEditor(state=>state.wireCutMode);
  const pencilActive=useEditor(state=>state.wireVertexMode);
  const project=useEditor(state=>state.document);
  const models=useModelAssets(state=>state.records);
  const activeProjectEpoch=projectLoadEpoch(project);
  // Hold a completed loading epoch stable so completing an open does not
  // itself remount the frame gate and flash another loading overlay.
  const lastProjectEpoch=useRef(0);
  if(activeProjectEpoch)lastProjectEpoch.current=activeProjectEpoch;
  const viewportEpoch=`${project.id}:${cameraCommand.revision}:${viewSide}:${lastProjectEpoch.current}`;
  const {done:readyModels,total:placedModels}=placedModelReadiness(project,models);
  const [renderedEpoch,setRenderedEpoch]=useState('');
  const loadingRef=useRef<LoadingSession|null>(null);
  useEffect(()=>{
    const session=beginLoading('Preparing 3D viewport',{priority:5,blocking:true});
    loadingRef.current=session;
    return ()=>{
      session.finish();
      if(loadingRef.current===session)loadingRef.current=null;
    };
  },[viewportEpoch]);
  const onViewportReady=useCallback((epoch:string)=>{
    if(epoch!==viewportEpoch)return;
    loadingRef.current?.finish();
    loadingRef.current=null;
    setRenderedEpoch(epoch);
  },[viewportEpoch]);
  useEffect(()=>{
    if(!activeProjectEpoch)return;
    projectLoadAssets(project,readyModels,placedModels);
    if(renderedEpoch!==viewportEpoch||readyModels<placedModels)return;
    // These two frames follow the model-store React commit. Without this
    // fence, the loading UI can vanish before the actual scene is painted.
    let second=0;
    const first=requestAnimationFrame(()=>{
      second=requestAnimationFrame(()=>finishProjectLoad(project));
    });
    return ()=>{
      cancelAnimationFrame(first);
      if(second)cancelAnimationFrame(second);
    };
  },[activeProjectEpoch,project,readyModels,placedModels,renderedEpoch,viewportEpoch]);
  const handleProjector = useCallback((fn:BoardProjector|null) => {
    onProjector?.(fn);
  },[onProjector]);
  return (
    <div className="cad-canvas"
      onWheelCapture={event=>{
        const current=overlapRef.current;
        if(build||!current)return;
        event.preventDefault();
        event.stopPropagation();
        const next=cycleOverlap(current,event.deltaY);
        if(next===current)return;
        overlapRef.current=next;
        setOverlap(next);
        applySemanticSelection(next.candidates[next.index],false);
      }}>
      <CadPickContext.Provider value={onSemanticPick}>
      <ViewportErrorBoundary>
      <Canvas
        style={{cursor:build?undefined:scissorsActive?SCISSORS_CURSOR:
          pencilActive?PENCIL_CURSOR:undefined}}
        events={state=>({...fiberEvents(state),
          filter:hits=>{
            if (build) return hits;
            const visible=visibleCadIntersections(hits,preferWires,preferredWireId);
            lastCandidates.current=cadCandidates(visible,preferWires,preferredWireId);
            return visible;
          },
        })}
        camera={{ position: [...INITIAL_CAD_CAMERA], fov: 45, near: 0.01, far: 1000 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        dpr={[1, 2]}
        onPointerMissed={() => {dismissOverlap();if(!build)useEditor.getState().clearSelection();}}
        onCreated={({ gl }) => { gl.outputColorSpace = THREE.SRGBColorSpace; }}
      >
        <Scene darkMode={darkMode} visibility={visibility} displayStyle={displayStyle}
          projection={projection}
          cameraCommand={cameraCommand} navigationInput={navigationInput} viewSide={viewSide}
          onFacingChange={onFacingSideChange}
          onViewportReady={()=>onViewportReady(viewportEpoch)}
          viewportEpoch={viewportEpoch} zoomLocked={!build&&Boolean(overlap)}
          onComponentMenu={onComponentMenu}
          onProjector={build?undefined:handleProjector} routePreview={routePreview} build={build} assemblyDemoTime={assemblyDemoTime} wirePreparation={wirePreparation} wireInsertion={wireInsertion} twistPreview={twistPreview} solderTarget={solderTarget} bridgePreview={bridgePreview} dimensionPart={dimensionPart} buildFinding={buildFinding} referenceMark={referenceMark} referenceReplay={referenceReplay} />
      </Canvas>
      </ViewportErrorBoundary>
      {!build&&overlap&&<OverlapPicker state={overlap} project={project}
        popupRef={overlapPopupRef} onHover={hoverOverlap}
        onActivate={activateOverlap}/>}
      </CadPickContext.Provider>
    </div>
  );
}
