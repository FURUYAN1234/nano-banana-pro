import test from 'node:test';
import assert from 'node:assert/strict';
import {writePrintFiles} from '../src/lib/manual-print.js';

test('a lost status response checks the same export without writing it twice',async()=>{
  const calls=[];
  const output={async print(action,args){
    calls.push([action,args.jobId]);
    if(action==='start')return {id:'book-1',state:'running'};
    if(calls.length===2)throw new TypeError('fetch failed');
    return {id:'book-1',state:'completed',result:{directory:'C:/Downloads/Manga-book-1'}};
  }};
  const message=await writePrintFiles({output,attempt:{requestId:'one',plan:{}},
    signal:new AbortController().signal,notify(){}});
  assert.equal(message,'保存先　C:/Downloads/Manga-book-1');
  assert.deepEqual(calls,[['start',undefined],['status','book-1'],['status','book-1']]);
});
test('a rejected status request is never retried as a network interruption',async()=>{
  let checks=0;
  const output={async print(action){
    if(action==='start')return {id:'book-1',state:'running'};
    checks++;throw Object.assign(new Error('denied'),{code:'DENIED'});
  }};
  await assert.rejects(writePrintFiles({output,attempt:{requestId:'one',plan:{}},
    signal:new AbortController().signal,notify(){}}),{code:'DENIED'});
  assert.equal(checks,1);
});
