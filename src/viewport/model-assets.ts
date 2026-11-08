/** Transient native model resources. Geometry is NOT a source of truth for
 * component positions, and never belongs in the serialised .protocad file. */
import { invoke, isTauri } from '@tauri-apps/api/core';
import { reportAppEvent } from '../app/app-logging';
import {beginLoading} from '../app/loading-tasks';
import { create } from 'zustand';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Group } from 'three';
import type { KiCadImport, PhysicalFootprint } from '../domain/document';

export type ModelState = 'preparing' | 'ready' | 'partial' | 'missing' | 'failed';
export interface LoadedPart {
  index: number;
  cacheKey: string;
  scene: Group;
}
export interface ModelRecord {
  status: ModelState;
  parts: LoadedPart[];
  errors: string[];
  footprint?: PhysicalFootprint;
}
interface ModelStore {
  records: Record<string, ModelRecord>;
  setRecord: (id: string, record: ModelRecord) => void;
  reset: () => void;
}
export const useModelAssets = create<ModelStore>(set => ({
  records: {},
  setRecord: (id, record) => set(state => ({
    records: { ...state.records, [id]: record },
  })),
  reset: () => set({ records: {} }),
}));

interface NativePart { modelIndex: number; cacheKey: string }
interface NativeResult {
  status: string;
  models: NativePart[];
  errors: string[];
  footprint?: PhysicalFootprint | null;
}

const loader = new GLTFLoader();
const decoded = new Map<string, Promise<Group>>();
let generation = 0;
let pending: string[] = [];

/** A model may be used by many instances. Parse the GLB once and share its
 * geometries and materials, with independent scene clones at placement time. */
async function sceneFor(cacheKey: string): Promise<Group> {
  let promise = decoded.get(cacheKey);
  if (!promise) {
    promise = (async () => {
      const raw = await invoke<ArrayBuffer | Uint8Array>('read_cached_model', { cacheKey });
      const bytes = raw instanceof ArrayBuffer ? raw :
        new Uint8Array(raw).slice().buffer as ArrayBuffer;
      return await new Promise<Group>((resolve, reject) => {
        try { loader.parse(bytes, '', gltf => resolve(gltf.scene), reject); }
        catch (error) { reject(error); }
      });
    })();
    decoded.set(cacheKey, promise);
    promise.catch(() => { if (decoded.get(cacheKey) === promise) decoded.delete(cacheKey); });
  }
  return promise;
}

function isCurrent(id: number): boolean { return generation === id; }

export function prioritizeFootprint(footprint: string): void {
  const index = pending.indexOf(footprint);
  if (index > 0) {
    pending.splice(index, 1);
    pending.unshift(footprint);
  }
}

/** Called on every import and project open, not just after placement.
 * Requests are sequenced so native jobs do not trip each other's job lock.
 * A stale project's conversion cannot update the current project. */
export function prepareProjectModels(source: KiCadImport, selected: string | null, placed: string[]): () => void {
  const myGeneration = ++generation;
  useModelAssets.getState().reset();
  const unique = Array.from(new Set(source.components.map(c => c.footprint).filter(Boolean)));
  const preferred = new Set<string>([
    ...(selected ? source.components.filter(c => c.id === selected).map(c => c.footprint) : []),
    ...source.components.filter(c => placed.includes(c.id)).map(c => c.footprint),
  ]);
  pending = [
    ...unique.filter(id => preferred.has(id)),
    ...unique.filter(id => !preferred.has(id)),
  ];
  if (!isTauri()) return () => { if (isCurrent(myGeneration)) ++generation; };
  const loading=unique.length?beginLoading('Preparing 3D component assets',
    {total:unique.length,priority:2}):null;
  let completed=0;
  void (async () => {
    try {
    while (isCurrent(myGeneration) && pending.length > 0) {
      const id = pending.shift()!;
      useModelAssets.getState().setRecord(id, { status: 'preparing', parts: [], errors: [] });
      try {
        const result = await invoke<NativeResult>('prepare_component_model', {
          footprint: id, projectPath: source.sourcePath,
        });
        if (!isCurrent(myGeneration)) return;
        if (result.status === 'busy') {
          pending.push(id);
          await new Promise(resolve => setTimeout(resolve, 3000));
          continue;
        }
        const parts: LoadedPart[] = [];
        const errors = [...(result.errors ?? [])];
        for (const part of result.models ?? []) {
          try {
            const scene = await sceneFor(part.cacheKey);
            if (!isCurrent(myGeneration)) return;
            parts.push({ index: part.modelIndex, cacheKey: part.cacheKey, scene });
          } catch (error) {
            reportAppEvent('ERROR', 'kicad-model-decoder', `${id}: ${String(error)}`);
            errors.push(String(error));
          }
        }
        if (!isCurrent(myGeneration)) return;
        const status: ModelState = errors.length
          ? (parts.length ? 'partial' : 'failed')
          : parts.length ? 'ready' : 'missing';
        useModelAssets.getState().setRecord(id, {
          status, parts, errors,
          footprint: result.footprint ?? source.footprints?.[id],
        });
      } catch (error) {
        if (!isCurrent(myGeneration)) return;
        reportAppEvent('ERROR', 'kicad-model-preparation', `${id}: ${String(error)}`);
        useModelAssets.getState().setRecord(id, {
          status: 'failed', parts: [], errors: [String(error)],
        });
      }
      if(isCurrent(myGeneration))loading?.progress(++completed,unique.length);
    }
    } finally {
      loading?.finish();
    }
  })();
  return () => {
    if (isCurrent(myGeneration)) ++generation;
    pending = [];
    loading?.finish();
  };
}

export function clearModelResources(): void {
  ++generation;
  pending = [];
  decoded.clear();
  useModelAssets.getState().reset();
}

/** Explicit retry for a single failed or missing footprint. Existing records
 * and decoded models are retained. A retry is never a full-project reload. */
const retrying=new Set<string>();
export async function retryProjectModel(source:KiCadImport, footprint:string):Promise<void> {
  if(!isTauri()||retrying.has(footprint))return;
  const epoch=generation;
  retrying.add(footprint);
  const loading=beginLoading('Loading 3D component model',{priority:5});
  useModelAssets.getState().setRecord(footprint,{status:'preparing',parts:[],errors:[]});
  try {
    let result:NativeResult|null=null;
    for(let attempt=0;attempt<4;attempt++){
      result=await invoke<NativeResult>('prepare_component_model',{
        footprint,projectPath:source.sourcePath,
      });
      if(!isCurrent(epoch))return;
      if(result.status!=='busy')break;
      await new Promise(resolve=>setTimeout(resolve,1500));
    }
    if(!result||result.status==='busy')throw new Error('Model converter is busy; retry after current conversion');
    const parts:LoadedPart[]=[];
    const errors=[...(result.errors??[])];
    for(const part of result.models??[]){
      try {
        const scene=await sceneFor(part.cacheKey);
        if(!isCurrent(epoch))return;
        parts.push({index:part.modelIndex,cacheKey:part.cacheKey,scene});
      }catch(error){
        errors.push(String(error));
        reportAppEvent('ERROR','kicad-model-retry-decode',`${footprint}: ${String(error)}`);
      }
    }
    if(isCurrent(epoch))useModelAssets.getState().setRecord(footprint,{
      status:errors.length?(parts.length?'partial':'failed'):parts.length?'ready':'missing',
      parts,errors,footprint:result.footprint??source.footprints?.[footprint],
    });
  }catch(error){
    reportAppEvent('ERROR','kicad-model-retry',`${footprint}: ${String(error)}`);
    if(isCurrent(epoch))useModelAssets.getState().setRecord(footprint,{
      status:'failed',parts:[],errors:[String(error)],
    });
  }finally{retrying.delete(footprint);loading.finish();}
}
