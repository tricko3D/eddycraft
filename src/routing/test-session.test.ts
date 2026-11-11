import {describe,expect,it} from 'vitest';
import {createDocument} from '../domain/document';
import {buildNativeRequest} from './native-autorouter';
import {DEFAULT_ROUTE_SETTINGS} from './routing-model';
import {captureRoutingRun,sessionReport} from './test-session';

describe('portable routing test sessions',()=>{
  it('preserves the exact input after the current document or settings change',()=>{
    const document=createDocument();
    const settings={...DEFAULT_ROUTE_SETTINGS};
    const {request,missingContacts}=buildNativeRequest(document,settings,[],7);
    const run=captureRoutingRun(document,settings,request,missingContacts,[]);
    const original=JSON.stringify(run);
    document.name='Changed after the run';
    settings.maxLevels=1;
    request.settings.maxLevels=1;
    expect(JSON.stringify(run)).toBe(original);
  });
  it('exports cancelled and failed runs even when there are no candidates',()=>{
    const document=createDocument();
    const {request,missingContacts}=buildNativeRequest(document,DEFAULT_ROUTE_SETTINGS,[],1);
    const cancelled=captureRoutingRun(document,DEFAULT_ROUTE_SETTINGS,request,missingContacts,[]);
    cancelled.status='cancelled';
    const failed=captureRoutingRun(document,DEFAULT_ROUTE_SETTINGS,{...request,requestId:2},[],[]);
    failed.status='failed';failed.error='Native failure';
    const report=sessionReport([cancelled,failed],'No alternatives appeared',document,null);
    expect(report.runs.map(r=>r.status)).toEqual(['cancelled','failed']);
    expect(report.runs[1].error).toBe('Native failure');
    expect(report.runs.every(r=>r.candidates.length===0)).toBe(true);
    expect(report.notes).toBe('No alternatives appeared');
    expect(report.currentDocument).toBe(document);
  });
});
