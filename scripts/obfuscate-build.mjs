#!/usr/bin/env node
/** Obfuscate first-party production JS only, after TS compilation and Vite. */
import JavaScriptObfuscator from 'javascript-obfuscator';
import {readdirSync,readFileSync,writeFileSync,statSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

export const BUNDLE_MARKER='/* eddycraft-obfuscated-v1 */';
const OPTIONS={
  target:'browser',compact:true,identifierNamesGenerator:'hexadecimal',
  renameGlobals:false,renameProperties:false,controlFlowFlattening:false,
  deadCodeInjection:false,debugProtection:false,disableConsoleOutput:false,
  selfDefending:false,splitStrings:false,numbersToExpressions:false,
  transformObjectKeys:false,stringArray:true,stringArrayThreshold:0.22,
  stringArrayCallsTransform:false,stringArrayEncoding:[],sourceMap:false,
};

export function obfuscateJavaScript(source){
  const protectedCode=JavaScriptObfuscator.obfuscate(source,OPTIONS).getObfuscatedCode();
  if(!protectedCode.trim())throw Error('Obfuscator returned empty code');
  return BUNDLE_MARKER+'\n'+protectedCode;
}

export function obfuscateProductionBuild(root){
  const assets=join(root,'dist','assets');
  const files=readdirSync(assets)
    .filter(name=>name.endsWith('.js')&&!/^vendor(?:-|\.js$)/.test(name));
  if(!files.length)throw Error('Release blocked: no first-party JavaScript chunks');
  for(const name of files){
    const path=join(assets,name);
    if(!statSync(path).isFile())throw Error('Expected regular JS file: '+path);
    const original=readFileSync(path,'utf8');
    if(original.startsWith(BUNDLE_MARKER))throw Error('Already obfuscated: '+name);
    const result=obfuscateJavaScript(original);
    writeFileSync(path,result);
    console.log('Obfuscated first-party bundle:',name,original.length,'->',result.length);
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  obfuscateProductionBuild(resolve(dirname(fileURLToPath(import.meta.url)),'..'));
}
