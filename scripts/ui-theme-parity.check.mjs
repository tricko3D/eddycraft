import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const css=source('src/styles.css');
const theme=source('src/app/theme-preferences.ts');
const app=source('src/app/App.tsx');

function luminance(hex){
  const values=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)
    .map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  return values.reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
}
function contrast(fg,bg){
  const [high,low]=[luminance(fg),luminance(bg)].sort((a,b)=>b-a);
  return (high+.05)/(low+.05);
}

test('dark-green typography and CTA buttons meet WCAG AA across warm graphite',()=>{
  const surfaces=['#3d3b38','#4a4742','#46433e','#383632','#3b3835'];
  for(const bg of surfaces){
    assert.ok(contrast('#a6d2b0',bg)>=4.5,'green text on '+bg);
    assert.ok(contrast('#b8e2c1',bg)>=4.5,'hover text on '+bg);
  }
  for(const bg of ['#456e52','#3c674a']){
    assert.ok(contrast('#f5f2eb',bg)>=4.5,'CTA text on '+bg);
  }
  assert.ok(css.includes('--surface: light-dark(#ffffff, #3d3b38)'));
  assert.ok(css.includes('--accent-ink: light-dark(#087851, #a6d2b0)'));
});
test('routing results have green CTA, selected outline and key metrics in dark mode',()=>{
  for(const key of [
    ':root[data-theme="dark"] .route-primary,',
    ':root[data-theme="dark"] .route-manager-actions .route-primary,',
    ':root[data-theme="dark"] .route-results-footer .route-primary',
    ':root[data-theme="dark"] .route-result-card.selected,',
    ':root[data-theme="dark"] .route-result-measures b,',
    ':root[data-theme="dark"] .route-add-budget,',
  ])assert.ok(css.includes(key),'Missing dark routing style: '+key);
  assert.ok(css.includes('border-color:var(--accent);'));
  assert.ok(css.includes('background:#456e52;'));
  assert.ok(css.includes('color:var(--accent-ink);'));
});
test('editor dialogs and overlap picker use theme tokens instead of fixed light UI',()=>{
  for(const [path,token] of [
    ['src/app/DiscardChangesDialog.tsx','var(--dialog-backdrop)'],
    ['src/app/SaveMergeReviewDialog.tsx','var(--confirm-action-bg)'],
    ['src/cad-interaction/OverlapPicker.tsx','var(--accent-ink)'],
  ]){
    const s=source(path);
    assert.ok(s.includes(token),path+' is not theme-aware');
    assert.ok(!s.includes("background:'#fff'"),path+' still has an inline white surface');
    assert.ok(!s.includes("'#1c63d5'"),path+' still has blue actions');
  }
  assert.ok(css.includes('.cad-overlap-option:focus-visible'));
  assert.ok(css.includes('--dialog-backdrop: light-dark('));
});
test('secondary WebGL canvases and thumbnails track the selected theme',()=>{
  assert.ok(source('src/app/BoardLibraryDialog.tsx').includes("darkMode?'#2b2927':'#f1f4f8'"));
  assert.ok(source('src/app/ModelPreviewModal.tsx').includes("darkMode?'#2b2927':'#eef1f6'"));
  const thumbnails=source('src/app/ComponentSnapshots.tsx');
  assert.ok(thumbnails.includes("darkMode?'#2b2927':'#edf2f7'"));
  assert.ok(thumbnails.includes("darkMode?'dark:':'light:'"));
  assert.ok(source('src/app/PlaceAllDialog.tsx').includes('darkMode={darkMode}'));
  assert.ok(app.includes('<PlaceAllDialog darkMode={isDarkTheme}'));
  assert.ok(app.includes('<BoardLibraryDialog darkMode={isDarkTheme}'));
  assert.ok(app.includes('<ModelPreviewModal darkMode={isDarkTheme}'));
});
test('global theme also updates native browser theme tint and preserves CAD materials',()=>{
  assert.ok(theme.includes("resolved==='dark'?'#34322f':'#f7f8fa'"));
  assert.ok(css.includes('.net-pin-dot.missing'));
  assert.ok(css.includes('.route-result-status.partial'));
  assert.ok(!css.includes('background:#202225;'));
});
