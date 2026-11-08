/** Selection-specific actions, independent of React, menus and toolbars. */
export interface ActionContext {
  mode:'idle'|'component-move'|'wire-edit'|'board-join';
  selection:'none'|'assembly'|'board'|'wire'|'hole'|'component'|'components';
  placed:boolean; locked:boolean; movable:boolean; linked:boolean;
  /** Current placement face; mixed means the selected group spans both faces. */
  side?:'top'|'bottom'|'mixed';
}
export interface ContextAction {id:string;label:string;separatorBefore?:boolean}
const a=(id:string,label:string,separatorBefore=false):ContextAction=>
  separatorBefore?{id,label,separatorBefore}:{id,label};

export function contextActions(c:ActionContext):ContextAction[] {
  if(c.mode==='component-move'){
    const canFlip=(c.selection==='component'&&c.placed&&!c.locked&&c.movable)
      ||(c.selection==='components'&&c.movable);
    const flip=canFlip?[a('flip-selected',c.side==='bottom'
      ?'Flip to Component Side':c.side==='mixed'
        ?'Flip to Opposite Sides':'Flip to Solder Side')]:[];
    return [...flip,a('accept-edit','Accept',canFlip),a('discard-edit','Discard')];
  }
  if(c.mode!=='idle')return [a('accept-edit','Accept changes'),a('discard-edit','Discard changes')];
  switch(c.selection){
    case 'components':
      return c.movable?[a('move-component','Move group'),a('group-flip','Flip group'),
        a('unplace-component','Unplace group')]:[];
    case 'component':
      return !c.placed?[a('place-selected','Place component')]:[
        ...(!c.locked?[a('move-component','Move component'),a('unplace-component','Unplace component')]:[]),
        a('toggle-lock',c.locked?'Unlock component':'Lock component'),
        a('view-3d-model','Inspect 3D model')];
    case 'wire':return [a('wire','Wiring from selected wire'),a('delete-wire','Delete wire')];
    case 'hole':return [a('wire','Wiring from selected hole')];
    case 'board':return [a('rename-board','Rename board'),a('board-library','Change board type'),a('rotate-board','Rotate board 90°')];
    case 'assembly':return [a('rename-assembly','Rename assembly'),a('new','New Project'),a('open','Open Existing Project')];
    default:return [a('wire','Wiring'),...(c.linked?[a('place-all','Place All')]:[])];
  }
}
