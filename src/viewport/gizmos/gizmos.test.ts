import {describe,expect,it} from 'vitest';
import {gizmoScreenScale,orthographicWorldPerPixel,
  perspectiveWorldPerPixel} from './screen-size';
import {prioritizeEditorIntersections} from './viewport-picking';
import {GIZMO_HIT_PRIORITY,GIZMO_PIXELS} from './gizmo-theme';
describe('shared gizmo screen sizing and hit priority',()=>{
  it('keeps target screen size for single and grouped pivots across zoom',()=>{
    for(const radius of [2,8,30,125]){
      for(const distance of [40,100,300]){
        const wpp=perspectiveWorldPerPixel(distance,45,1,900);
        const scale=gizmoScreenScale(wpp,radius,GIZMO_PIXELS.component);
        expect(radius*scale/wpp).toBeCloseTo(GIZMO_PIXELS.component);
      }
    }
  });
  it('doubles the component gizmo without resizing wire handles',()=>{
    expect(GIZMO_PIXELS.component).toBe(112);
    expect(GIZMO_PIXELS.wire).toBe(29);
  });
  it('shares the same sizing rule for wire and component handles',()=>{
    const wpp=orthographicWorldPerPixel(50,-50,2,1000);
    for(const [radius,pixels] of [[5,56],[2.6,29]])
      expect(radius*gizmoScreenScale(wpp,radius,pixels)/wpp).toBeCloseTo(pixels);
  });
  it('only a real gizmo hit precedes an occluding mesh',()=>{
    const mesh={distance:1,object:{userData:{}}};
    const handle={distance:12,object:{userData:{editorPickPriority:GIZMO_HIT_PRIORITY}}};
    expect(prioritizeEditorIntersections([mesh,handle])[0]).toBe(handle);
    expect(prioritizeEditorIntersections([mesh])[0]).toBe(mesh);
  });
});
