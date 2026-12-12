// Walks every non-test .ts/.tsx file under src/ with the TypeScript compiler API.
// Reports: function sizes, any / as-cast / non-null / ts-ignore counts.
import ts from 'typescript';
import fs from 'node:fs';
import path from 'node:path';
const root = process.argv[2] ?? 'src';
const files = [];
(function walk(d){ for (const e of fs.readdirSync(d,{withFileTypes:true})) {
  const p = path.join(d,e.name);
  if (e.isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(e.name)) files.push(p);
}})(root);
const fns = []; const counts = {prod:{any:0,as:0,asUnknown:0,nonNull:0,tsIgnore:0,tsExpectError:0,eslintDisable:0},test:{any:0,as:0,asUnknown:0,nonNull:0,tsIgnore:0,tsExpectError:0,eslintDisable:0}};
const perFile = {};
for (const f of files) {
  const text = fs.readFileSync(f,'utf8');
  const isTest = /\.test\.tsx?$/.test(f);
  const c = counts[isTest?'test':'prod'];
  c.tsIgnore += (text.match(/@ts-ignore/g)||[]).length;
  c.tsExpectError += (text.match(/@ts-expect-error/g)||[]).length;
  c.eslintDisable += (text.match(/eslint-disable/g)||[]).length;
  const sf = ts.createSourceFile(f,text,ts.ScriptTarget.Latest,true,f.endsWith('x')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
  const pf = perFile[f] = {any:0,as:0,nonNull:0};
  const line = n => sf.getLineAndCharacterOfPosition(n).line+1;
  function nameOf(n){
    if (n.name && n.name.getText) return n.name.getText(sf);
    const p = n.parent;
    if (p && ts.isVariableDeclaration(p)) return p.name.getText(sf);
    if (p && ts.isPropertyAssignment(p)) return p.name.getText(sf);
    if (p && ts.isPropertyDeclaration?.(p)) return p.name.getText(sf);
    return '<anonymous>';
  }
  function visit(n, depth){
    if (n.kind === ts.SyntaxKind.AnyKeyword) { c.any++; pf.any++; }
    if (ts.isAsExpression(n)) { if (n.type.kind !== ts.SyntaxKind.ConstKeyword && n.type.getText(sf)!=='const') { c.as++; pf.as++; if (n.type.kind===ts.SyntaxKind.UnknownKeyword) c.asUnknown++; } }
    if (ts.isNonNullExpression(n)) { c.nonNull++; pf.nonNull++; }
    if (!isTest && (ts.isFunctionDeclaration(n)||ts.isArrowFunction(n)||ts.isFunctionExpression(n)||ts.isMethodDeclaration(n))) {
      const s=line(n.getStart(sf)), e=line(n.getEnd());
      const nm=nameOf(n);
      const component = /^[A-Z]/.test(nm) && f.endsWith('.tsx');
      if (e-s+1 >= 40) fns.push({file:f,name:nm,start:s,end:e,lines:e-s+1,component,nested:depth>0});
    }
    const isFn = ts.isFunctionLike(n);
    ts.forEachChild(n, k=>visit(k, depth + (isFn?1:0)));
  }
  visit(sf,0);
}
fns.sort((a,b)=>b.lines-a.lines);
const out = {counts, files: files.length,
  topFunctions: fns.slice(0,40),
  componentsOver300: fns.filter(f=>f.component&&f.lines>300),
  functionsOver80: fns.filter(f=>f.lines>80),
  topFilesByCasts: Object.entries(perFile).sort((a,b)=>(b[1].as+b[1].nonNull+b[1].any)-(a[1].as+a[1].nonNull+a[1].any)).slice(0,12)};
console.log(JSON.stringify(out,null,1));
