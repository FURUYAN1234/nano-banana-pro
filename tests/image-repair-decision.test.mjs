import test from 'node:test';
import assert from 'node:assert/strict';
import {planImageRepairDecision,requestImageRepairDecision} from '../src/lib/image-repair-decision.js';
import {runPageImageQuality} from '../src/lib/image-quality-failsafe.js';
import {DEFAULT_OPENAI_STEP1_MODEL_ID,DEFAULT_OPENAI_SCENARIO_MODEL_ID,DEFAULT_OPENAI_STEP3_MODEL_ID,
  DEFAULT_OPENAI_STEP4_MODEL_ID} from '../src/lib/openai-model-routes.js';

const scenario = '[1コマ目]\n騎乗した隊員が手綱を握る。\n[2コマ目]\n実在の二階建て客車を描く。\n[3コマ目]\n小さく見える客車が再登場。\n[4コマ目]\n空の風景。';
const original = {base64Img:'original'};
const repaired = {base64Img:'repaired'};
const anatomy = {panel:1,type:'anatomy',subject:'肩と蹄',reason:'馬の胸を介さず人の腕につながる'};
const lettering = {panel:2,type:'bubble_order',subject:'吹き出し',reason:'読み順が逆'};
const keep = {status:'keep',decisions:[],repairs:[],repairSent:false};

function fixtures(settings={}) {
  const calls=[];
  const run=()=>runPageImageQuality({kind:'four-panel',count:4},{
    mode:'four-panel',originalCandidate:original,originalPrompt:'承認済み台本に従う。',
    allowRepair:true,
    reviewCandidate:async image=>{calls.push(`primary:${image.base64Img}`);return {pass:true,issues:[]};},
    decideRepair:async image=>{
      calls.push(`decision:${image.base64Img}`);
      return image===original?{status:'repair',decisions:[],repairs:[anatomy],repairSent:false}:keep;
    },
    generateRepairCandidate:async (prompt,source,started)=>{
      assert.equal(source,original);
      assert.match(prompt,/馬の胸を介さず人の腕につながる/);
      calls.push('edit');
      started?.();
      return repaired;
    },
    ...settings,
  });
  return {calls,run};
}

test('only STEP4 defaults to the registered GPT-6.3 Astra model',()=>{
  assert.equal(DEFAULT_OPENAI_STEP4_MODEL_ID,'gpt-6.3-astra');
  assert.deepEqual([DEFAULT_OPENAI_STEP1_MODEL_ID,DEFAULT_OPENAI_SCENARIO_MODEL_ID,DEFAULT_OPENAI_STEP3_MODEL_ID],
    Array(3).fill('gpt-6-luna'));
});

test('empty findings still check riding, actual train and small reappearance, with a separate reader concern',()=>{
  const targets=planImageRepairDecision({scenario,panelCount:4,concerns:[{panel:4,subject:'端',reason:'見切れを確認'}]});
  assert.deepEqual(targets.map(target=>target.panel),[1,2,3,4]);
  assert.match(targets[0].subject,/body/);
  assert.match(targets[1].subject,/geometry/);
  assert.match(targets[2].subject,/reappearance/);
  assert.equal(targets[3].kind,'concern');
});

test('independently observed bodies can route a panel to STEP4 without an authored warning',()=>{
  const targets=planImageRepairDecision({scenario:'[1コマ目] 海辺。',panelCount:1,panelEvidence:[{panel:1,bodyCount:2}]});
  assert.equal(targets[0].kind,'independent');
});

test('decides normal mounted occlusion and harmful fusion separately, using only the active provider',async()=>{
  let count=0;
  const result=await requestImageRepairDecision({candidate:original,scenario,castList:'',panelCount:4,provider:'gemini',modelId:'gpt-6.3-astra',
    request:async(_prompt,parts,_system,options)=>{
      count++;
      assert.deepEqual(parts,['data:image/png;base64,original']);
      assert.equal(options.expectedProvider,'gemini');
      assert.equal(options.fixedVisionModel,'gemini-3.8-flash');
      const result=[
        {id:1,decision:'repair',type:'anatomy',subject:'肩と蹄',evidence:'人の袖口が馬の胴を通らず蹄へ連続',reason:'人の腕の構造が破綻'},
        {id:2,decision:'keep',evidence:'二列の客窓と扉が指定型式と一致',reason:'型式の連続性を確認'},
        {id:3,decision:'keep',evidence:'遠景の車体に同じ上下の窓列',reason:'縮小でも車両を識別可能'},
      ];
      return {text:JSON.stringify({decisions:result}),finishReason:'STOP',responseModel:'gemini-3.8-flash-test'};
    }});
  assert.equal(count,1);
  assert.deepEqual(result.decisions.map(item=>item.decision),['repair','keep','keep']);
  assert.deepEqual(result.repairs.map(item=>item.type),['anatomy']);
  assert.equal(result.responseModel,'gemini-3.8-flash-test');
});

test('broken output, missing script, and cancellation preserve an unverified verdict and avoid retries',async()=>{
  for (const [source,signal,request,expected] of [
    [scenario,null,async()=>({text:'{"decisions":[]}',responseModel:'gpt-6.3-astra-test'}),'INVALID_OR_FAILED_RESPONSE'],
    ['',null,()=>assert.fail('must not request'), 'MISSING_SCENARIO'],
    [scenario,AbortSignal.abort(),()=>assert.fail('must not request'),'CANCELLED'],
  ]) {
    const result=await requestImageRepairDecision({candidate:original,scenario:source,panelCount:4,provider:'openai',issues:[anatomy],request,signal});
    assert.equal(result.status,'unverified');
    assert.equal(result.errorCode,expected);
    assert.equal(result.repairSent,false);
    assert.equal(result.requestedModel,'gpt-6.3-astra');
  }
});

test('a missed defect triggers exactly one edit and both checks on the corrected image',async()=>{
  const {run,calls}=fixtures();
  const result=await run();
  assert.deepEqual(calls,['primary:original','decision:original','edit','primary:repaired','decision:repaired']);
  assert.equal(result.candidate,repaired);
  assert.equal(result.repairDecision.repairSent,true);
  assert.equal(result.finalReview.pass,true);
});

test('a false positive protected by independent evidence does not authorize an edit',async()=>{
  const {run,calls}=fixtures({
    reviewCandidate:async()=>({pass:false,issues:[lettering]}),
    decideRepair:async()=>keep,
    generateRepairCandidate:()=>assert.fail('do not edit a valid page'),
  });
  const result=await run();
  assert.deepEqual(calls,[]);
  assert.equal(result.candidate,original);
  assert.equal(result.finalReview.pass,true);
});

test('an unverified or degraded repaired image leaves the original visible and both candidates recoverable',async()=>{
  const {run,calls}=fixtures({reviewCandidate:async image=>image===original?{pass:true,issues:[]}
    :{pass:false,issues:[lettering]}});
  const result=await run();
  assert.deepEqual(calls,['decision:original','edit','decision:repaired']);
  assert.equal(result.candidate,original);
  assert.equal(result.stopReason,'repair_not_verified');
  assert.deepEqual(result.candidates.map(entry=>entry.candidate),[original,repaired]);
});

test('automatic repair OFF and primary transport failure do not start the additional check',async()=>{
  for(const options of [{allowRepair:false}, {reviewCandidate:async()=>({requestFailed:true,pass:false,issues:[]})},
    {reviewCandidate:async()=>{throw new TypeError('Simulated Fetch failure');}}]) {
    const {run}=fixtures({...options,decideRepair:()=>assert.fail('no review submission'),generateRepairCandidate:()=>assert.fail('no edit')});
    assert.equal((await run()).candidate,original);
  }
});

test('saved-image recheck can report a repair without starting an image edit',async()=>{
  const {run,calls}=fixtures({allowRepair:false,reviewOnly:true,
    generateRepairCandidate:()=>assert.fail('a reinspection cannot edit a saved source')});
  const result=await run();
  assert.deepEqual(calls,['primary:original','decision:original']);
  assert.equal(result.candidate,original);
  assert.equal(result.repairDecision.repairSent,false);
  assert.equal(result.finalReview.pass,false);
});
