#!/usr/bin/env node
/** Start the existing isolated GitHub Actions runner on Windows, macOS or WSL.
 * A push to dev queues verification. gh CLI can rerun the latest completed
 * dev run without touching source, changing revisions or publishing a release.
 */
import {spawn,spawnSync} from 'node:child_process';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const workflow='dev-docker-verify.yml';

export function runnerCommand(platform,action,projectRoot=root){
  if(!['run','start','stop','status'].includes(action))
    throw new Error('Usage: npm run ci:docker [-- start|stop|status|run]');
  const actual=action==='run'?'start':action;
  if(platform==='win32')
    return {command:'powershell.exe',args:['-NoProfile','-ExecutionPolicy','Bypass',
      '-File',resolve(projectRoot,'scripts/p9-runner.ps1'),actual]};
  return {command:'bash',args:[resolve(projectRoot,'scripts/p9-runner.sh'),actual]};
}

function requestDevRun(){
  const list=spawnSync('gh',['run','list','--repo','tricko3D/protocad',
    '--workflow',workflow,'--branch','dev','--limit','1',
    '--json','databaseId,status'],{cwd:root,encoding:'utf8',windowsHide:true});
  if(list.error||list.status!==0){
    console.warn('GitHub CLI is missing or not authenticated.');
    console.warn('A push to dev automatically queues Docker verification.');
    return;
  }
  let runs;
  try{runs=JSON.parse(list.stdout)}catch{
    console.warn('Could not read GitHub Actions runs. Starting runner.');
    return;
  }
  const latest=runs[0];
  if(!latest){
    console.warn('No dev verification found; the next dev push queues one.');
    return;
  }
  if(latest.status!=='completed'){
    console.log('Dev Docker verification already queued/running: '+latest.databaseId);
    return;
  }
  console.log('Requesting rerun of dev Docker verification '+latest.databaseId);
  const again=spawnSync('gh',['run','rerun',String(latest.databaseId),
    '--repo','tricko3D/protocad'],{cwd:root,stdio:'inherit',windowsHide:true});
  if(again.error||again.status!==0)
    console.warn('Rerun request failed; starting runner for any queued jobs.');
}

export function main(action=process.argv[2]??'run'){
  const plan=runnerCommand(process.platform,action);
  if(action==='run')requestDevRun();
  console.log('EddyCraft Docker runner: '+plan.command+' '+plan.args.at(-1));
  console.log('Actions: https://github.com/tricko3D/protocad/actions');
  const child=spawn(plan.command,plan.args,{cwd:root,stdio:'inherit',windowsHide:true});
  child.on('error',error=>{
    console.error('Unable to start Docker launcher: '+error.message);
    process.exitCode=1;
  });
  child.on('exit',(code,signal)=>{
    process.exitCode=code??(signal==='SIGINT'?0:1);
  });
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1]))
  main();
