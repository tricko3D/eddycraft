import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const css=readFileSync(new URL('../src/styles.css',import.meta.url),'utf8');
const viewport=readFileSync(new URL('../src/viewport/viewport-theme.ts',import.meta.url),'utf8');
const app=readFileSync(new URL('../src/app/App.tsx',import.meta.url),'utf8');

const swatches={
  shell:'#34322f',
  panel:'#3d3b38',
  alternative:'#383632',
  elevated:'#4a4742',
  edge:'#5b5650',
  text:'#eeeae3',
  muted:'#c6bfb5',
  viewport:'#2b2927',
  gridMajor:'#4f4c46',
  gridMinor:'#373530',
};
function channels(hex){
  return [1,3,5].map(index=>parseInt(hex.slice(index,index+2),16));
}
function luminance(hex){
  const [r,g,b]=channels(hex).map(channel=>channel/255)
    .map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b;
}
function contrast(a,b){
  const values=[luminance(a),luminance(b)].sort((a,b)=>b-a);
  return (values[0]+.05)/(values[1]+.05);
}
test('warm graphite colors are neutral with a controlled warm bias',()=>{
  for(const [role,color] of Object.entries(swatches)){
    const [r,g,b]=channels(color);
    assert.ok(r>=g&&g>=b,role+' must be warm-neutral, not blue/green-tinted');
    assert.ok(r-b<=18,role+' must remain graphite, not brown');
  }
  assert.ok(contrast(swatches.text,swatches.panel)>=7,'primary text contrast');
  assert.ok(contrast(swatches.muted,swatches.panel)>=4.5,'secondary text contrast');
  assert.ok(luminance(swatches.viewport)<luminance(swatches.panel),'workspace is deeper than panels');
  assert.ok(luminance(swatches.gridMinor)>luminance(swatches.viewport),'grid remains visible');
  assert.ok(luminance(swatches.gridMajor)>luminance(swatches.gridMinor),'major grid is distinguishable');
});
test('warm dark tokens and matching Three.js background remain synchronized',()=>{
  for(const [name,color] of Object.entries({
    '--app':swatches.shell,'--surface':swatches.panel,'--surface-alt':swatches.alternative,
    '--surface-strong':swatches.elevated,'--edge':swatches.edge,
    '--text':swatches.text,'--muted':swatches.muted,
  })){
    assert.ok(css.includes(name+': light-dark('),name+' should define light and dark colors');
    const value=css.match(new RegExp(name+'\\s*:\\s*light-dark\\([^,]+,\\s*(#[0-9a-f]+)\\)','i'));
    assert.equal(value?.[1]?.toLowerCase(),color,name);
  }
  assert.ok(viewport.includes("background: '"+swatches.viewport+"'"));
  assert.ok(viewport.includes("gridMajor: '"+swatches.gridMajor+"'"));
  assert.ok(viewport.includes("gridMinor: '"+swatches.gridMinor+"'"));
  assert.ok(css.includes('background:'+swatches.viewport+';'));
});
test('the CAD tool strip has visible functional group labels',()=>{
  assert.ok(css.includes('.command-group-caption'));
  assert.ok(app.includes('className="command-group-caption"'));
  assert.ok(app.includes("title: 'Tools'"));
  assert.ok(app.includes("title: 'Wire edits'"));
});
