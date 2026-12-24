import test from 'node:test';
import assert from 'node:assert/strict';
import {planImageRepairDecision,requestImageRepairDecision} from '../src/lib/image-repair-decision.js';
import {buildImageQualityRepairPrompt,runPageImageQuality} from '../src/lib/image-quality-failsafe.js';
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
    request:async(prompt,parts,_system,options)=>{
      count++;
      assert.deepEqual(parts,['data:image/png;base64,original']);
      assert.equal(options.expectedProvider,'gemini');
      assert.equal(options.fixedVisionModel,'gemini-3.8-flash');
      assert.match(prompt,/exactly 3 decisions: one per supplied target ID/);
      const schema=options.responseJsonSchema.properties.decisions;
      assert.equal(schema.minItems,3);
      assert.equal(schema.maxItems,3);
      assert.deepEqual(schema.items.properties.id,{type:'integer',minimum:1,maximum:3});
      const result=[
        {id:'3',decision:'keep',evidence:'遠景の車体に同じ上下の窓列',reason:'縮小でも車両を識別可能'},
        {id:'1',decision:'repair',type:'anatomy',subject:'肩と蹄',evidence:'人の袖口が馬の胴を通らず蹄へ連続',reason:'人の腕の構造が破綻'},
        {id:2,decision:'keep',evidence:'二列の客窓と扉が指定型式と一致',reason:'型式の連続性を確認'},
      ];
      return {text:JSON.stringify({decisions:result}),finishReason:'STOP',responseModel:'gemini-3.8-flash-test'};
    }});
  assert.equal(count,1);
  assert.deepEqual(result.decisions.map(item=>item.id),[1,2,3]);
  assert.deepEqual(result.decisions.map(item=>item.decision),['repair','keep','keep']);
  assert.deepEqual(result.repairs.map(item=>item.type),['anatomy']);
  assert.equal(result.responseModel,'gemini-3.8-flash-test');
});

test('broken output, missing script, and cancellation preserve an unverified verdict and avoid retries',async()=>{
  for (const [source,signal,request,expected] of [
    [scenario,null,async()=>({text:'{"decisions":[]}',responseModel:'gpt-6.3-astra-test'}),'REPAIR_DECISION_COUNT_MISMATCH'],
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

test('unusable review responses retain every target unverified with a reason-specific diagnostic',async()=>{
  const entries=[1,2,3].map(id=>({id,decision:'keep',evidence:'窓の輪郭を画像内で確認',reason:'台本の物体を識別'}));
  for (const [code,response] of [
    ['REPAIR_DECISION_INCOMPLETE',{finishReason:'MAX_TOKENS',text:JSON.stringify({decisions:entries})}],
    ['REPAIR_DECISION_JSON_INVALID',{text:'{"decisions":['}],
    ['REPAIR_DECISION_SHAPE_INVALID',{text:'null'}],
    ['REPAIR_DECISION_ID_MISMATCH',{decisions:[entries[0],{...entries[1],id:'1'},entries[2]]}],
    ['REPAIR_DECISION_ID_MISMATCH',{decisions:[{...entries[0],id:'01'},...entries.slice(1)]}],
    ['REPAIR_DECISION_ID_MISMATCH',{decisions:[{...entries[0],id:4},...entries.slice(1)]}],
    ['REPAIR_DECISION_VERDICT_INVALID',{decisions:[{...entries[0],decision:'fixed'},...entries.slice(1)]}],
    ['REPAIR_DECISION_EVIDENCE_MISSING',{decisions:[{...entries[0],evidence:' '},...entries.slice(1)]}],
    ['REPAIR_DECISION_EVIDENCE_MISSING',{decisions:[{...entries[0],decision:'unverified',reason:null},...entries.slice(1)]}],
    ['REPAIR_DECISION_TYPE_INVALID',{decisions:[{...entries[0],decision:'repair',type:'style'},...entries.slice(1)]}],
  ]) {
    const result=await requestImageRepairDecision({candidate:original,scenario,panelCount:4,provider:'gemini',
      request:async()=>({responseModel:'gemini-3.8-flash',...('text' in response?response:{text:JSON.stringify(response)})})});
    assert.equal(result.errorCode,code);
    assert.equal(result.status,'unverified');
    assert.deepEqual(result.decisions.map(({id,decision})=>[id,decision]),[[1,'unverified'],[2,'unverified'],[3,'unverified']]);
    assert.equal(result.repairs,undefined);
    assert.equal(result.repairSent,false);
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


const crossingScenario = 'PageComposition: '+JSON.stringify({
  layout:'two_columns',reason:'隣のコマへ前腕の動きが続く',heroPanels:[],bleed:[],
  breakouts:[{panel:1,into:2,part:'ユウの前腕と指先',timing:'separate_moment'}],
})+'\n[1コマ目]\nユウが腕を伸ばす。\n[2コマ目]\n部屋の別時点。\n[3コマ目]\n待機。\n[4コマ目]\n作業。\n[5コマ目]\n片付け。';
const objectIssue={panel:2,type:'prop_ownership',subject:'unowned floating object',reason:'Remove the detached object.'};
const edgeObject={id:1,decision:'repair',evidence:'A detached surface projects into the lower-right corner of panel 2.',
  reason:'Remove the stray object.'};
const sourceCheck={sourcePanel:1,edge:'right',verdict:'separate',
  sourceEvidence:'From the sleeve, the same arm ends at the top of the shared gutter.',
  receivingEvidence:'The lower object has its own contour with paper between it and the source silhouette.'};
const atEdge=(checks,location=['right'])=>({action:'remove_isolated_object',location,crossings:checks});

async function decideCrossing({issue=objectIssue,evidence=edgeObject,provider='gemini',script=crossingScenario}={}) {
  return requestImageRepairDecision({candidate:original,scenario:script,panelCount:5,issues:[issue],provider,
    request:async(prompt,_parts,_system,options)=>{
      if (script===crossingScenario) {
        assert.match(prompt,/"sourcePanel":1,"receivingPanel":2,"edge":"right"/);
        assert.match(prompt,/trace the visible contour from the source panel across the actual gutter/);
        assert.match(prompt,/OBJECT_REMOVAL: and one valid JSON object/);
        if (provider==='gemini') {
          const shape=options.responseJsonSchema.properties.decisions.items;
          assert.deepEqual(Object.keys(shape.properties),['id','decision','type','subject','evidence','reason']);
        }
      }
      return {text:JSON.stringify({decisions:[evidence]})};
    }});
}

test('an isolated-object deletion at a receiving edge is unverified without visible evidence on both sides',async()=>{
  const ambiguous=[
    edgeObject,
    {...edgeObject,objectRemoval:atEdge([{...sourceCheck,sourceEvidence:''}])},
    {...edgeObject,objectRemoval:atEdge([{...sourceCheck,sourcePanel:3}])},
    {...edgeObject,objectRemoval:atEdge([{...sourceCheck,verdict:'connected'}])},
    {...edgeObject,evidence:'An isolated object, with its location still unclear.',objectRemoval:atEdge([],['unknown'])},
  ];
  for (const evidence of ambiguous) {
    const result=await decideCrossing({evidence});
    assert.equal(result.status,'unverified');
    assert.equal(result.decisions[0].decision,'unverified');
    assert.match(result.decisions[0].reason,/送りコマと受けコマ/);
    assert.deepEqual(result.repairs,[]);
    assert.equal(result.repairSent,false);
  }
  const malformed=await decideCrossing({evidence:{...edgeObject,evidence:edgeObject.evidence+'\nOBJECT_REMOVAL: {broken'}});
  assert.equal(malformed.status,'unverified');
  assert.equal(malformed.decisions[0].evidence,edgeObject.evidence);
  const saved=await decideCrossing({issue:{...objectIssue,type:'saved_page_finding'},evidence:{...edgeObject,type:'object_geometry'}});
  assert.equal(saved.status,'unverified','saved review uses the authored crossing with no pageLayout');
});

test('a confirmed separate object, another edge, and direct body, lettering, or object defects still qualify',async()=>{
  const encoded=edgeObject.evidence+'\nOBJECT_REMOVAL: '+JSON.stringify(atEdge([sourceCheck]));
  const gemini=await decideCrossing({evidence:{...edgeObject,evidence:encoded}});
  assert.equal(gemini.status,'repair');
  assert.equal(gemini.decisions[0].evidence,edgeObject.evidence);
  const checks=[
    {evidence:{...edgeObject,objectRemoval:atEdge([sourceCheck])}},
    {evidence:{...edgeObject,evidence:'A stray isolated object touches the left-hand edge of the receiver.'}},
    {evidence:{...edgeObject,evidence:'A loose object sits within the interior of the receiver.',objectRemoval:atEdge([],['interior'])}},
    {issue:{...objectIssue,panel:3}},
    {issue:{...objectIssue,type:'anatomy'},evidence:{...edgeObject,reason:'Restore the missing right elbow between the sleeve and hand.'}},
    {issue:{...objectIssue,type:'bubble_order'},evidence:{...edgeObject,reason:'Restore the intended bubble order.'}},
    {issue:{...objectIssue,type:'object_geometry'},evidence:{...edgeObject,reason:'Restore the single straight table leg.'}},
    {issue:{...objectIssue,type:'prop_ownership'},evidence:{...edgeObject,reason:'Connect the prop to its clearly visible holder.'}},
    {script:crossingScenario.slice(crossingScenario.indexOf('\n')+1)},
  ];
  for (const input of checks) {
    const result=await decideCrossing({...input,provider:'openai'});
    assert.equal(result.status,'repair',JSON.stringify(input));
    assert.equal(result.repairs.length,1);
  }
});

test('the normal image-quality workflow keeps the original when the only issue is an unverified crossing removal',async()=>{
  const {run}=fixtures({
    reviewCandidate:async()=>({pass:false,issues:[objectIssue]}),
    decideRepair:async()=>decideCrossing(),
    generateRepairCandidate:()=>assert.fail('never send an edit based only on an unverified crossing'),
  });
  const result=await run();
  assert.equal(result.candidate,original);
  assert.equal(result.stopReason,'unverified');
  assert.equal(result.repairDecision.repairSent,false);
  assert.equal(result.finalReview.pass,false);
});



test('an uncertain crossing removal does not discard a separate genuine repair',async()=>{
  const spoken={...lettering,panel:5};
  const result=await requestImageRepairDecision({candidate:original,scenario:crossingScenario,panelCount:5,
    issues:[objectIssue,spoken],provider:'gemini',
    request:async()=>({text:JSON.stringify({decisions:[edgeObject,{
      id:2,decision:'repair',evidence:'The left balloon is numbered before the right balloon in this same frame.',
      reason:'Restore the scripted right-to-left speech sequence.',
    }]})})});
  assert.equal(result.status,'repair');
  assert.deepEqual(result.decisions.map(({decision})=>decision),['unverified','repair']);
  assert.deepEqual(result.repairs.map(({panel,type})=>({panel,type})),[{panel:5,type:'bubble_order'}]);
});
test('a named figure over an inset is inspected even without a shared gutter or prior findings',async()=>{
  const composition={layout:'free',frames:[
    {x:.55,y:.02,w:.43,h:.19},{x:.04,y:.02,w:.46,h:.19},{x:.04,y:.24,w:.94,h:.72},
    {x:.60,y:.29,w:.36,h:.28,insetOf:3},{x:.64,y:.62,w:.30,h:.30,insetOf:3}],
    reason:'大きな演技と反応を同時に見せる。',heroPanels:[3],breakouts:[],bleed:[],
    foregrounds:[{panel:3,character:'ユウ',over:[4],placement:'肩と胴が小コマの左辺を越える。'}]};
  const script='PageComposition: '+JSON.stringify(composition)+'\n'+
    [1,2,3,4,5].map(n=>'['+n+'コマ目]\n'+(n===3?'ユウが走る。':'静かな室内。')).join('\n');
  const opts={candidate:original,scenario:script,panelCount:5,castList:'',issues:[],provider:'openai'};
  const targets=planImageRepairDecision(opts);
  assert.equal(targets.length,1);
  assert.equal(targets[0].panel,3);
  assert.match(targets[0].subject,/ユウ.*P3.*P4/);
  const mixed=planImageRepairDecision({...opts,scenario:script.replace('ユウが走る','ユウが手綱を握る')});
  assert.ok(mixed.some(t=>t.panel===3&&!t.crossing));
  assert.deepEqual(mixed.filter(t=>t.crossing).map(t=>t.crossing.receiver),[4]);
  for(const decision of ['keep','repair','unverified']){
    const result=await requestImageRepairDecision({...opts,request:async prompt=>{
      assert.match(prompt,/uninterrupted border/);
      assert.match(prompt,/preserve a continuous crossing/i);
      return {text:JSON.stringify({decisions:[{id:1,decision,type:'story_integrity',
        evidence:'Observed border and clothing.',reason:'Observed staging.'}]})};
    }});
    assert.equal(result.status,decision);
    if(decision!=='repair'){assert.deepEqual(result.repairs,[]);continue;}
    assert.equal(result.repairs[0].receivingInset,4);
    for(const flags of [{},{compact:true},{compact:true,concise:true}]){
      const prompt=buildImageQualityRepairPrompt({...flags,issues:result.repairs,sourceMode:'source-image',panelCount:5});
      assert.match(prompt,/INSET EDGE OVERRIDE P4/);
      assert.match(prompt,/P3のユウ/);
      assert.doesNotMatch(prompt,/the original page geometry|元の構図\/枠を保持/);
    }
  }
});

test('an authored foreground across two regular frames can move only their facing edges',async()=>{
  const layout={layout:'free',frames:[
    {x:.55,y:.02,w:.43,h:.19},{x:.04,y:.02,w:.46,h:.19},{x:.30,y:.24,w:.68,h:.71},
    {x:.03,y:.30,w:.25,h:.29},{x:.03,y:.62,w:.25,h:.33}],
    reason:'前景と反応を重ねる。',heroPanels:[3],breakouts:[],bleed:[],
    foregrounds:[{panel:3,character:'ユウ',over:[4],placement:'肩と胴を左隣の右辺に重ねる。'}]};
  const scenario='PageComposition: '+JSON.stringify(layout)+'\n'+
    [1,2,3,4,5].map(n=>'['+n+'コマ目]\n'+(n===3?'ユウが走る。':'静かな室内。')).join('\n');
  const result=await requestImageRepairDecision({candidate:original,scenario,panelCount:5,castList:'',issues:[],provider:'openai',
    request:async()=>({text:JSON.stringify({decisions:[{id:1,decision:'repair',type:'story_integrity',
      evidence:'Only a balloon covers the border.',reason:'The full shoulder is within P3.'}]})})});
  assert.equal(result.status,'repair');
  assert.equal(result.repairs[0].subject,'foreground:P3:P4');
  for(const flags of [{},{compact:true},{compact:true,concise:true}]){
    const build=issues=>buildImageQualityRepairPrompt({...flags,issues,sourceMode:'source-image',panelCount:5});
    const prompt=build(result.repairs);
    assert.match(prompt,/FOREGROUND EDGE P3→P4/);
    assert.match(prompt,/人物と手持ちの道具を一緒に/);
    assert.match(prompt,/白溝と二本の枠線/);
    assert.doesNotMatch(prompt,/moving only the indicated|smallest coherent edit|指摘箇所だけ最小限|枠の辺と溝だけ移動可|姿勢を保ち、指定した二コマの向かい合う辺と白溝だけ/);
    assert.doesNotMatch(prompt,/the panel rectangles and reading order|元の構図\/枠を保持|数\/コマ配置\/読順|INSET EDGE OVERRIDE/);
    for(const change of [{type:'anatomy'},{panel:2},{subject:'foreground:P3:P6'},{subject:'foreground:P3:P3'},{subject:'hero:P3'}]){
      assert.doesNotMatch(build([{...result.repairs[0],...change}]),/FOREGROUND EDGE/);
    }
  }
  const reported={type:'page_composition',panel:3,subject:'foreground:P3',reason:'Only the prop overlaps.',correction:'Preserve the catch.'};
  const same=await requestImageRepairDecision({candidate:original,scenario,panelCount:5,castList:'',issues:[reported],provider:'openai',
    request:async()=>({text:JSON.stringify({decisions:[
      {id:1,decision:'keep',type:'story_integrity',evidence:'Duplicate of finding 2.',reason:'Handled separately.'},
      {id:2,decision:'repair',type:'page_composition',subject:'foreground:P3 自由記述のP5',evidence:'Only the prop overlaps.',reason:'Move the edge.'}
    ]})})});
  assert.equal(same.repairs[0].receivingPanel,4);
  assert.equal(same.repairs[0].subject,'foreground:P3:P4');
  assert.match(buildImageQualityRepairPrompt({issues:same.repairs,sourceMode:'source-image',panelCount:5}),/FOREGROUND EDGE P3→P4/);
});
