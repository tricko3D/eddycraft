#!/usr/bin/env node
/**
 * Local replacement for the temporarily backed-up GitHub Actions workflow.
 * Run: npm run verify:local
 * Options: --frontend (skip Rust), --bundle (include Tauri installers).
 * Captures full output and a compact, shareable rundown without cloud minutes.
 */
import {spawn,spawnSync} from 'node:child_process';
import {createWriteStream,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const args=new Set(process.argv.slice(2));
const allowed=new Set(['--frontend','--bundle']);
const invalid=[...args].filter(arg=>!allowed.has(arg));
if(invalid.length){
  console.error('Unknown options: '+invalid.join(', '));
  console.error('Usage: npm run verify:local -- [--frontend] [--bundle]');
  process.exit(2);
}
if(!existsSync(join(root,'node_modules'))){
  console.error('Dependencies are missing. Run npm ci first.');
  process.exit(2);
}
const outputDir=join(root,'.verification');
mkdirSync(outputDir,{recursive:true});
const logPath=join(outputDir,'last-run.log');
const reportPath=join(outputDir,'report.md');
const stream=createWriteStream(logPath,{flags:'w'});
const started=new Date();
const options={
  frontendOnly:args.has('--frontend'),
  nativeBundle:args.has('--bundle'),
};
if(options.frontendOnly&&options.nativeBundle){
  console.error('--frontend and --bundle cannot be used together.');
  process.exit(2);
}
function log(text){
  process.stdout.write(text);
  stream.write(text);
}
const git=spawnSync('git',['rev-parse','--short','HEAD'],{
  cwd:root,encoding:'utf8',windowsHide:true,
});
const revision=git.status===0?git.stdout.trim():'unknown';
log('Protobo local verification\n');
log('Commit: '+revision+' | '+process.platform+' '+process.arch+
  ' | Node '+process.version+'\n');
log('Started: '+started.toISOString()+'\n');
log('Full log: .verification/last-run.log\n\n');

const commands=[
  ['Tooling self-tests','npm',['run','test:doctor']],
  ['TypeScript','npm',['run','typecheck']],
  ['Unit tests','npm',['test']],
  ['Frontend bundle','npm',['run','build']],
];
if(!options.frontendOnly)commands.push(
  // Tauri's generate_context! macro requires icon.png even for Rust unit tests.
  // The source project commits src-tauri/icon.svg, not generated icon files.
  // Prepare the normal Tauri assets before compiling either Rust crate.
  ['Generate Tauri icons','npm',['run','tauri:icon']],
  ['Routing core tests','cargo',['test','--manifest-path','routing-core/Cargo.toml']],
  ['Rust unit tests','cargo',['test','--manifest-path','src-tauri/Cargo.toml']],
);
if(options.nativeBundle){
  commands.push(['Native build prerequisites','npm',['run','doctor']]);
  const configs=process.platform==='darwin'
    ?['--config','src-tauri/tauri.ci.conf.json','--config',
      'src-tauri/tauri.macos.conf.json']
    :process.platform==='win32'
      ?['--config','src-tauri/tauri.ci.conf.json']:null;
  if(configs)commands.push([
    'Tauri installer','npm',['run','tauri:build','--',...configs],
  ]);
  else log('Native installer bundling is supported on macOS and Windows only.\n');
}

const results=[];
async function runStep([name,command,argv]){
  log('\n=== '+name+' ===\n$ '+command+' '+argv.join(' ')+'\n');
  const start=Date.now();
  const ok=await new Promise(resolve=>{
    let settled=false;
    const finish=(passed,error)=>{
      if(settled)return;
      settled=true;
      if(error)log('\n'+error+'\n');
      resolve(passed);
    };
    const child=spawn(command,argv,{
      cwd:root,env:{...process.env,FORCE_COLOR:'0'},
      shell:process.platform==='win32',windowsHide:true,
      stdio:['inherit','pipe','pipe'],
    });
    child.stdout.on('data',bytes=>{
      process.stdout.write(bytes);stream.write(bytes);
    });
    child.stderr.on('data',bytes=>{
      process.stderr.write(bytes);stream.write(bytes);
    });
    child.on('error',error=>finish(false,'Cannot start command: '+error.message));
    child.on('close',code=>finish(code===0,code===0?'':'Exit code: '+code));
  });
  const seconds=Math.round((Date.now()-start)/1000);
  results.push({name,ok,seconds,command:command+' '+argv.join(' ')});
  log((ok?'PASS':'FAIL')+' '+name+' ('+seconds+'s)\n');
}
for(const command of commands)await runStep(command);
const success=results.every(item=>item.ok);
const markdown=[
  '# Protobo local verification',
  '',
  '- Commit: `'+revision+'`',
  '- Platform: '+process.platform+' '+process.arch,
  '- Node: '+process.version,
  '- Date: '+started.toISOString(),
  '- Scope: '+(options.nativeBundle?'Frontend + Rust + native installer':
    options.frontendOnly?'Frontend':'Frontend + Rust'),
  '',
  '| Check | Result | Seconds |',
  '|---|---|---:|',
  ...results.map(item=>'| '+item.name+' | '+(item.ok?'PASS':'FAIL')+
    ' | '+item.seconds+' |'),
  '',
  '**Overall: '+(success?'PASS':'FAIL')+'**',
  '',
  'Failures: '+(results.filter(item=>!item.ok).map(item=>item.name).join(', ')||'none'),
  '',
  'Full command output is in `.verification/last-run.log`.',
  '',
].join('\n');
writeFileSync(reportPath,markdown,'utf8');
log('\n'+markdown+'\n');
log('Send .verification/report.md and, if anything failed, .verification/last-run.log.\n');
await new Promise(resolve=>stream.end(resolve));
process.exitCode=success?0:1;

