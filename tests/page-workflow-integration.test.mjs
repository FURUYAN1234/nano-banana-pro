import { hasCharacterReferenceImages } from '../src/lib/reference-assets.js';
import assert from 'node:assert/strict';
test('Gemini rejects a native page without its prepared page contract', async () => {
  const {createServer}=await import('vite');
  const server=await createServer({appType:'custom',logLevel:'silent',server:{middlewareMode:true,hmr:false}});
  try {
    const {resolvePageWorkflow}=await server.ssrLoadModule('/src/lib/page-workflow.js');
    assert.throws(() => resolvePageWorkflow({experimentalEnabled:true,input:{providerFamily:'gemini'},prompt:''}), /STEP3/);
  } finally {await server.close();}
});
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createServer} from 'vite';
const reviewServer=await createServer({appType:'custom',logLevel:'silent',server:{middlewareMode:true,hmr:false}});
let experimentalRepairIssues;
try { ({experimentalRepairIssues}=await reviewServer.ssrLoadModule('/src/lib/experimental-manga.js')); }
finally { await reviewServer.close(); }
import { displayableHistoryImage, getWorkflowStep } from '../src/lib/generation-history.js';
import { selectPanelMediumStyles } from '../src/lib/panel-medium-reference.js';
import { assertImagePromptBudget } from '../src/lib/image-prompt-budget.js';

const source=await readFile(new URL('../src/hooks/useMangaWorkflow.js',import.meta.url),'utf8');
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
const providerResolver=source.match(/const getCurrentPromptProviderFamily = [\s\S]+?;\r?\n/)[0];
const noGuideForScenario=options=>{
  assert.deepEqual(selectPanelMediumStyles(options),[],'these fixtures must not reserve a technique guide');
  return null;
};

for (const isOpenAIEngine of [false,true]) for (const status of ['pass','warning','unverified']) {
  test(`shared experimental QA retains observations and validation diagnostics: ${isOpenAIEngine?'OpenAI':'Gemini'} ${status}`,async()=>{
    const body=source.slice(source.indexOf('const reviewImageCandidate = async'))
      .match(/if\(experimentalPrepared\) \{([\s\S]*?)\r?\n        \}\r?\n        progressPhase/)[1];
    const review={status,observedCount:status==='unverified'?null:6,readingOrder:'pass',camera:'pass',style:'pass',story:'pass',anatomy:status==='warning'?'fail':'pass',pageText:'pass',issues:status==='pass'?[]:['人物の重複を検出'],
      corrections:status==='warning'?[{type:'anatomy',panel:1,subject:'人物',observed:'腕が三本見える',expected:'両肩から二本の腕',correction:'余分な腕を除去する',materialImpact:'material',impactReason:'人物の動作が成立しない'}]:[],
      validationErrors:status==='unverified'?['evidence[2].camera: missing or too short']:[],
      pageEvidence:'実画像で確認した題字と左右のクレジット',
      ...(status==='unverified'?{}:{wardrobe_observation:{status:status==='warning'?'fail':'pass',evidence:'同じ人物の見える服の形と色を確認した。',issues:[]}}),
      evidence:[{panel:1,dialogue:['本当に、ここ？'],camera:'頭頂部と机の天板が見える',
        style:'人物の顔も透明な水彩で描かれている',story:'右側の人物が窓を開いている',anatomy:'人物の腕は両肩から連続している'}]};
    const candidate={},progress=[],log=[],requests=[];
    const reviewContext=status==='pass'?undefined:{candidateLabel:status==='warning'?'以前の画像':'今回の画像'};
    const scope={bookPageContextRef:{current:null},candidate,experimentalRepairIssues,experimentalPrepared:{plan:{count:6},source:{}},generationScenario:'scenario',candidatePrompt:'edited final',
      resolveFinalPromptReviewContract:(prepared,prompt)=>{assert.equal(prompt,'edited final');return prepared;},
      experimentalInput:()=>({}),buildExperimentalReviewPrompt:()=>'',reviewExperimentalImage:async(input,request)=>{
        assert.equal(input.reviewContext,reviewContext,'the caller forwards optional candidate context without inventing a review deadline');
        assert.equal(input.useStructuredOutput,isOpenAIEngine,'only the OpenAI route receives strict structured-output options');
        input.onPhaseProgress('inventory: 応答待ち');
        await request('JSON',[],undefined,{responseFormat:'json_object'});return {review,requests:1};},
      validateExperimentalReview:x=>x,onReviewProgress:value=>progress.push(value),signal:undefined,reviewContext,isOpenAIEngine,
      reviewRequest:(...args)=>requests.push(args),statCallback:value=>log.push(value),progressPhase:''};
    const result=await new AsyncFunction(...Object.keys(scope),body)(...Object.values(scope));
    assert.equal(result.pass,status==='pass');
    assert.equal(candidate.experimentalReview,review);
    assert.equal(requests.length,1);
    assert.equal(requests[0][4].responseFormat,'json_object');
    assert.equal(requests[0][4].outputProfile,'image-quality-review');
    assert.equal(requests[0][4].timeoutMs,undefined,'provider response limits are not replaced by a cumulative QA timeout');
    assert.ok(log.includes('[QUALITY QA] inventory: 応答待ち'));
    const expectedLabel=reviewContext?.candidateLabel?`${reviewContext.candidateLabel}の検査`:'今回の候補の検査';
    assert.ok(log.some(line=>line.startsWith(`[${expectedLabel} / 1コマの観察]`)), 'new and previous observations must identify their own image');
    if(reviewContext)assert.equal(log.some(line=>line.startsWith('[今回の候補の検査 /')),false);
    const observed=Object.values(result.observations).join('\n');
    for(const value of [review.pageEvidence,...Object.values(review.evidence[0]).filter(v=>typeof v==='string'),'本当に、ここ？',...review.validationErrors]) {
      assert.ok(observed.includes(value),`lost observation: ${value}`);
    }
    assert.deepEqual(progress.at(-1),result);
    if(review.wardrobe_observation) {
      assert.deepEqual(JSON.parse(result.observations['衣装の観察']),review.wardrobe_observation);
      assert.ok(log.includes(`[${expectedLabel} / 衣装の観察] ${JSON.stringify(review.wardrobe_observation)}`), 'wardrobe evidence must stay attached to its own candidate before selection');
    } else assert.equal(Object.hasOwn(result.observations,'衣装の観察'),false,'missing wardrobe evidence must not be invented');
    const verdict=JSON.parse(result.observations['検査の項目別判定']);
    assert.equal(verdict.observedCount,review.observedCount);
    assert.equal(verdict.status,status);
    assert.equal(verdict.anatomy,review.anatomy);
    assert.ok(log.join('\n').includes('本当に、ここ？'),'each candidate observation must survive later selection of an older image');
    if(status==='warning')assert.notEqual(result.issues[0].type,'unverified');
    if(status==='unverified')assert.equal(result.issues[0].type,'unverified');
  });
}

function modeHarness() {
  const body=source.match(/const changePageMode = ([\s\S]+?);\r?\n  \/\/ --- Step 3/)[1];
  const state={bookPageContextRef:{current:null},isApiProcessing:false,experimentalEnabled:false,scenario:'normal scenario',inputMode:'manual',manualTopic:'original request',
    originalScenario:'normal original',scenarioThought:'normal thought',explanation:'normal explanation',explanationNotice:'normal notice',mangaTitle:'normal title',
    enhanceLog:'normal enhancement',lockedLocation:'normal location',lockedOutfit:'normal outfit',bg360CameraWork:{panels:[]},bg360CroppedPanels:['normal crop'],usedModel:'normal model',
    punchlineType:'Auto',resolvedPunchlineTypeRef:{current:'Surreal'},scenarioRunEpochRef:{current:0},
    castListRef:{current:'original cast'},colorMode:'color',showWatermarks:true,showTitle:true,showBubblePeriods:true,mosaicCopyrightedCharacters:true,
    selectedEngine:'chatgpt',openAIImageQuality:'max',scenarioUsedModelRef:{current:'model'},
    imagesRef:{current:[]},referenceAssetsRef:{current:[]},bg360EnabledRef:{current:false},bg360ImageRef:{current:null},
    bg360Analysis:null,styleJson:{},getCurrentPromptProviderFamily:()=> 'chatgpt',
    promptAssemblyRunRef:{current:4,completedRun:4},finalPrompt:'normal prompt',generatedImage:'normal image',
    generationHistory:[{image:'normal image',workflowSource:{promptAssemblyRun:4,finalPrompt:'normal prompt'}}],genLog:['normal log'],assembleThought:'normal assembly'};
  state.displayableHistoryImage=displayableHistoryImage;
  state.pageModeRef={current:false};
  state.isExperimentalPage=()=>state.pageModeRef.current;
  state.invalidatePromptAssembly=()=>{state.promptAssemblyRunRef.current++;};
  state.updateResolvedPunchlineType=value=>{state.resolvedPunchlineTypeRef.current=value;};
  const scope=new Proxy(state,{has:()=>true,get:(target,key)=>{
    if(key===Symbol.unscopables)return undefined;
    if(key in target)return target[key];
    if(/^set[A-Z]/.test(key))return value=>{const prop=key[3].toLowerCase()+key.slice(4);target[prop]=typeof value==='function'?value(target[prop]):value;};
    return globalThis[key];
  }});
  state.isOpenAIEngine=true;
  state.cachedPageKey=native=>native?'experimental':'normal';
  const cache=source.match(/const cacheCurrentPage = ([\s\S]+?\r?\n  });/)[1];
  state.cacheCurrentPage=new Function('scope',`with(scope){return (${cache});}`)(scope);
  const change=new Function('scope',`with(scope){return (${body});}`)(scope);
  return {state,change};
}

for(const changed of ['unchanged','scenario','cast','color','watermark','references','provider','direction','ending']) {
  test(`mode restore ${changed}: preserve history and restore only matching prompt inputs`,()=>{
    const {state,change}=modeHarness();
    change(true);state.experimentalEnabled=true;
    state.finalPrompt='experimental prompt';state.generatedImage='experimental image';
    state.generationHistory=[{image:'experimental image'}];
    if(changed==='scenario')state.scenario='new scenario';
    if(changed==='cast')state.castListRef.current='new cast';
    if(changed==='color')state.colorMode='monochrome';
    if(changed==='watermark')state.showWatermarks=false;
    if(changed==='references')state.imagesRef.current=['new reference'];
    if(changed==='provider')state.selectedEngine='gemini';
    if(changed==='direction')state.manualTopic='new page direction';
    if(changed==='ending')state.punchlineType='SeriousDocumentary';
    change(false);
    assert.equal(state.finalPrompt,['unchanged','scenario'].includes(changed)?'normal prompt':'');
     assert.equal(state.scenario,'normal scenario','the other mode owns its own scenario');
     if(changed==='ending')assert.equal(state.resolvedPunchlineTypeRef.current,'','old resolved ending must not override the new selector');
    assert.equal(state.generatedImage,'normal image');
    assert.deepEqual(state.generationHistory,[{image:'normal image',workflowSource:{promptAssemblyRun:4,finalPrompt:'normal prompt'}}]);
    assert.equal(state.promptAssemblyRunRef.pages.experimental.generatedImage,'experimental image');
  });
}

test('mode round trips restore each scenario, metadata, prepared page and completed image provenance',()=>{
  const {state,change}=modeHarness();
  assert.equal(change(true),true);state.experimentalEnabled=true;
  assert.equal(state.scenario,'');
  assert.equal(state.finalPrompt,'');
  assert.equal(state.generatedImage,null);
  Object.assign(state,{scenario:'native 8 scenario',originalScenario:'native original',scenarioThought:'native thought',explanation:'native explanation',
    mangaTitle:'native title',lockedLocation:'native location',lockedOutfit:'native outfit',bg360CroppedPanels:['native crop'],
    finalPrompt:'native prompt',generatedImage:'native image',generationHistory:[{image:'native image',workflowSource:{promptAssemblyRun:6,finalPrompt:'native prompt'}}]});
  const prepared={plan:{count:8},signature:'native source'};
  state.promptAssemblyRunRef.current=6;state.promptAssemblyRunRef.completedRun=6;state.promptAssemblyRunRef.experimentalPrepared=prepared;
  assert.equal(change(false),true);state.experimentalEnabled=false;
  assert.equal(state.scenario,'normal scenario');
  assert.equal(state.mangaTitle,'normal title');
  assert.equal(state.explanation,'normal explanation');
  assert.deepEqual(state.bg360CroppedPanels,['normal crop']);
  assert.equal(state.promptAssemblyRunRef.completedRun,4);
  assert.equal(getWorkflowStep({castList:'cast',scenario:state.scenario,finalPrompt:state.finalPrompt,generatedImage:state.generatedImage,
    promptAssemblyRun:state.promptAssemblyRunRef.completedRun,imageSource:state.generationHistory[0].workflowSource}),5);
  assert.equal(change(true),true);state.experimentalEnabled=true;
  assert.equal(state.scenario,'native 8 scenario');
  assert.equal(state.mangaTitle,'native title');
  assert.equal(state.explanation,'native explanation');
  assert.deepEqual(state.bg360CroppedPanels,['native crop']);
  assert.equal(state.promptAssemblyRunRef.experimentalPrepared,prepared);
  assert.equal(state.promptAssemblyRunRef.completedRun,6);
  assert.equal(getWorkflowStep({castList:'cast',scenario:state.scenario,finalPrompt:state.finalPrompt,generatedImage:state.generatedImage,
    promptAssemblyRun:state.promptAssemblyRunRef.completedRun,imageSource:state.generationHistory[0].workflowSource}),5);
});

test('mode cannot change during active API work and leaves current draft and completed image intact',()=>{
  const {state,change}=modeHarness();
  state.isApiProcessing=true;
  assert.equal(change(true),false);
  assert.equal(state.scenario,'normal scenario');
  assert.equal(state.generatedImage,'normal image');
  assert.equal(state.promptAssemblyRunRef.completedRun,4);
  assert.equal(state.promptAssemblyRunRef.pages,undefined);
});

test('full-auto passes the newly generated scenario through shared STEP3 and STEP4',async()=>{
  const body=source.match(/if \(startStep <= 3\) \{([\s\S]*?const step4ok = await regenerateImage\([^;]+;)/)[0];
  const calls=[];
  const scope={bookPageContextRef:{current:null},startStep:3,generatedPrompt:'',step3Ref:{current:null},generatedScenario:'new scenario',getCurrentPromptProviderFamily:()=> 'chatgpt',
    promptAssemblyRunRef:{current:1},
    assemblePrompt:async(...args)=>{calls.push(['step3',...args]);return 'new prompt';},
    regenerateImage:async(...args)=>{calls.push(['step4',...args]);return true;},
    isCurrent:()=>true,fullAutoAbortRef:{current:false},setFullAutoStep:()=>{},
    window:{scrollTo:()=>{}},document:{body:{scrollHeight:100}},setTimeout:fn=>fn()};
  await new AsyncFunction(...Object.keys(scope),body)(...Object.values(scope));
  assert.deepEqual(calls,[['step3',true,'new scenario','chatgpt'],['step4',true,'new prompt',{sourceScenario:'new scenario'}]]);
  calls.length=0;
  scope.assemblePrompt=async(...args)=>{
    calls.push(['step3',...args]);
    Object.assign(scope.promptAssemblyRunRef,{completedRun:1,completedScenario:'layout-only repaired scenario'});
    return 'new prompt';
  };
  await new AsyncFunction(...Object.keys(scope),body)(...Object.values(scope));
  assert.equal(calls.at(-1)[3].sourceScenario,'layout-only repaired scenario');
});

test('experimental preparation takes current cast and actual scenario model from shared workflow refs',()=>{
  const body=source.match(/const experimentalInput = ([\s\S]+?);\r?\n  const changePageMode/)[1];
  const scope={bookPageContextRef:{current:null},hasCharacterReferenceImages,getScenarioMode:()=> 'experimental-manga',scenario:'old scenario',castList:'old cast',castListRef:{current:'current cast'},inputModeRef:{current:'manual'},manualTopic:'完成ページは5〜8コマで、無言の間を残す',
    colorMode:'color',mosaicCopyrightedCharacters:false,showWatermarks:true,showTitle:true,showBubblePeriods:true,isOpenAIEngine:true,customFooterTextFor:()=>undefined,
    PROMPT_PROVIDER_FAMILIES:{CHATGPT:'chatgpt',GEMINI:'gemini'},GEMINI_IMAGE_MODEL:'gemini-nano-banana-pro',GEMINI_IMAGE_REPAIR_PROMPT_MAX_CHARS:65000,
    getBuiltinPanelMediumReference:noGuideForScenario,styleJson:null,punchlineType:'Auto',
    formatOpenAIImageEngineName:()=> 'image model',openAIImageQuality:'max',scenarioModelId:'selected',
    scenarioUsedModelRef:{current:'actual'},OPENAI_SCENARIO_MODEL_OPTIONS:[{id:'selected',label:'selected model'},{id:'actual',label:'actual model'}],
    referenceAssetsRef:{current:[]},imagesRef:{current:[]},bg360Enabled:false,bg360Analysis:null,bg360Image:null,
    buildReferenceAssetContext:()=>'',buildOpenAIReferencePlan:()=>({rolePrompt:'',imageInputs:[]}),getOpenAIPromptBodyBudget:()=>32000,paperBudget:0,
    summarizeExperimentalLayouts:x=>x,generationHistory:[{experimentalPlan:{id:"stale"}}],generationHistoryRef:{current:[{experimentalPlan:{id:"current"}}]}};
  const input=new Function(...Object.keys(scope),`${providerResolver} return (${body})`)(...Object.values(scope))('new scenario');
  assert.deepEqual(input.recentLayouts,[{plan:{id:'current'}}], 'same-run STEP3 reads the selected mode history, not its stale render closure');
  assert.equal(input.scenario,'new scenario');
  assert.equal(input.providerFamily,'chatgpt','the real resolver passes the selected OpenAI family to native preparation');
  assert.equal(input.castList,'current cast');
  assert.equal(input.imageReferenceCount,0);
  assert.equal(input.scenarioModelLabel,'actual model');
  assert.equal(input.userDirection,scope.manualTopic);
  scope.inputModeRef.current='news';
  const newsInput=new Function(...Object.keys(scope),`${providerResolver} return (${body})`)(...Object.values(scope))('new scenario');
  assert.equal(newsInput.userDirection,'','news mode must not reuse an old manual request');
  scope.isOpenAIEngine=false;
  const geminiInput=new Function(...Object.keys(scope),`${providerResolver} return (${body})`)(...Object.values(scope))('gemini scenario');
  assert.equal(geminiInput.providerFamily,'gemini','Gemini must not inherit OpenAI-only native prompt normalization');
  assert.equal(geminiInput.scenario,'gemini scenario');
  assert.equal(geminiInput.promptMaxChars,undefined,'Gemini assembly uses the ordinary prompt budget');
  assert.doesNotThrow(()=>assertImagePromptBudget('normal generation',geminiInput.promptMaxChars));
});

for (const colorMode of ['color','monochrome']) {
  test('experimental STEP3 reserves transport references once: '+colorMode,async()=>{
    const {buildOpenAIReferencePlan,getOpenAIPromptBodyBudget,appendOpenAIReferencePrompt}=await import('../src/lib/openai-image-references.js');
    const {buildReferenceAssetContext,buildWebReferencePlan}=await import('../src/lib/reference-assets.js');
    const source=await readFile(new URL('../src/hooks/useMangaWorkflow.js',import.meta.url),'utf8');
    const body=source.match(/const experimentalInput = ([\s\S]+?);\r?\n  const changePageMode/)[1];
    const images=['data:image/png;base64,YQ==','data:image/png;base64,Yg=='];
    const scope={bookPageContextRef:{current:null},hasCharacterReferenceImages,getScenarioMode:()=> 'experimental-manga',scenario:'source',castListRef:{current:'cast'},colorMode,mosaicCopyrightedCharacters:false,showWatermarks:true,showTitle:true,showBubblePeriods:true,customFooterTextFor:()=>undefined,
      inputModeRef:{current:'manual'},manualTopic:'retain detailed source',isOpenAIEngine:true,formatOpenAIImageEngineName:()=> 'ChatGPT Images 2.5',openAIImageQuality:'high',
      PROMPT_PROVIDER_FAMILIES:{CHATGPT:'chatgpt',GEMINI:'gemini'},
      getBuiltinPanelMediumReference:noGuideForScenario,styleJson:null,punchlineType:'Auto',
      GEMINI_IMAGE_MODEL:'gemini',OPENAI_SCENARIO_MODEL_OPTIONS:[],scenarioUsedModelRef:{current:'gpt-6-luna'},
      buildReferenceAssetContext,buildWebReferencePlan,buildOpenAIReferencePlan,getOpenAIPromptBodyBudget,paperBudget:0,
      referenceAssetsRef:{current:[]},imagesRef:{current:images},bg360Enabled:false,bg360Analysis:null,bg360Image:null,
      summarizeExperimentalLayouts:()=>[],generationHistory:[],generationHistoryRef:{current:[]}};
    const input=new Function(...Object.keys(scope),providerResolver+'return ('+body+')();')(...Object.values(scope));
    assert.equal(input.providerFamily,'chatgpt');
    const refs=buildOpenAIReferencePlan({compact:true,characterImages:images,colorMode});
    assert.equal(input.imageReferenceCount,refs.imageInputs.length);
    assert.equal(input.promptMaxChars,getOpenAIPromptBodyBudget(refs));
    assert.equal(input.referenceContext,buildReferenceAssetContext([],images,{purpose:'image',panorama:null}));
    assert.ok(!input.referenceContext.includes('[IMAGE REFERENCE ROLES]'),'transport appends the authoritative role map for both API and Web');
    const bodyPrompt='あ'.repeat(input.promptMaxChars);
    assert.equal(appendOpenAIReferencePrompt(bodyPrompt,refs).length,32000);
    assert.throws(()=>appendOpenAIReferencePrompt(bodyPrompt+'い',refs),/上限/);
  });
}

test('workflow configuration does not install a second review or candidate comparison callback',()=>{
 assert.match(source,/await runPageImageQuality\(/);
 for(const callback of ['compareCandidates','reviewCriticalCamera','analyzeFailure']) {
   assert.doesNotMatch(source,new RegExp('\\b'+callback+'\\s*:'));
 }
 assert.doesNotMatch(source,/selectExperimentalCandidate\(/);
});
