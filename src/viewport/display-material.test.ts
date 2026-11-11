import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import {
  FEATURE_EDGE_ANGLE_DEG,featureEdgesFor,makeDisplayMaterial,
} from './display-material';

describe('CAD-style 3D material modes',()=>{
  it('reuses base shaded materials and leaves the loaded GLB unchanged',()=>{
    const base=new THREE.MeshStandardMaterial({color:'#e05a37',roughness:0.7});
    const normal=makeDisplayMaterial(base,'shaded');
    expect(normal).toBe(base);
    const preview=makeDisplayMaterial(base,'shaded',{preview:true});
    expect(preview).not.toBe(base);
    expect(preview.opacity).toBeLessThan(1);
    expect(base.transparent).toBe(false);
    expect(base.opacity).toBe(1);
    expect((base.color).getHexString()).toBe('e05a37');
    preview.dispose();base.dispose();
  });
  it('highlights selected models by tinting existing materials, not geometry',()=>{
    const base=new THREE.MeshStandardMaterial({color:'#64748b',roughness:0.7});
    const selected=makeDisplayMaterial(base,'shaded',{selected:true})
      as THREE.MeshStandardMaterial;
    expect(selected).not.toBe(base);
    expect(selected.color.getHexString()).not.toBe(base.color.getHexString());
    expect(selected.emissive.getHex()).not.toBe(base.emissive.getHex());
    expect(base.color.getHexString()).toBe('64748b');
    expect(base.emissive.getHex()).toBe(0);
    const moving=makeDisplayMaterial(base,'shaded',{selected:true,preview:true})
      as THREE.MeshStandardMaterial;
    expect(moving.transparent).toBe(true);
    expect(moving.color.getHexString()).not.toBe(base.color.getHexString());
    moving.dispose();selected.dispose();base.dispose();
  });
  it('uses flat lighting-independent surfaces for Unshaded',()=>{
    const source=new THREE.MeshStandardMaterial({color:'#429565'});
    const flat=makeDisplayMaterial(source,'unshaded');
    expect(flat).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect((flat as THREE.MeshBasicMaterial).color.getHexString()).toBe('429565');
    expect((flat as THREE.MeshBasicMaterial).wireframe).toBe(false);
    flat.dispose();source.dispose();
  });
  it('renders full triangle-wireframe without modifying the imported material',()=>{
    const source=new THREE.MeshStandardMaterial({color:'#ee9944'});
    const wireframe=makeDisplayMaterial(source,'wireframe') as THREE.MeshBasicMaterial;
    expect(wireframe.wireframe).toBe(true);
    expect(source.wireframe).toBe(false);
    wireframe.dispose();source.dispose();
  });
  it('makes GLB bodies transparent without making source assets transparent',()=>{
    const source=new THREE.MeshStandardMaterial({color:'#778899'});
    const glass=makeDisplayMaterial(source,'transparent-edges');
    expect(glass.transparent).toBe(true);
    expect(glass.depthWrite).toBe(false);
    expect(glass.opacity).toBeLessThanOrEqual(0.23);
    expect(source.transparent).toBe(false);
    expect(source.depthWrite).toBe(true);
    glass.dispose();source.dispose();
  });
  it('caches actual feature edges instead of displaying tessellation seams',()=>{
    expect(FEATURE_EDGE_ANGLE_DEG).toBeGreaterThanOrEqual(25);
    const tessellated=new THREE.BoxGeometry(8,8,8,12,12,12);
    const a=featureEdgesFor(tessellated);
    const b=featureEdgesFor(tessellated);
    expect(a).toBe(b);
    const edges=a.getAttribute('position').count/2;
    const triangles=(tessellated.index?.count??0)/3;
    expect(edges).toBeGreaterThan(0);
    expect(edges).toBeLessThan(triangles/10);
    const separate=new THREE.BoxGeometry(8,8,8,12,12,12);
    expect(featureEdgesFor(separate)).not.toBe(a);
    // Render asset cache owns feature edges for the lifetime of the GLB.
    tessellated.dispose();separate.dispose();
  });
});
