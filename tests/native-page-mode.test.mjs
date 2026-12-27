import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createServer} from 'vite';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {displayableHistoryImage} from '../src/lib/generation-history.js';

const hook=await readFile(new URL('../src/hooks/useMangaWorkflow.js',import.meta.url),'utf8');
const app=await readFile(new URL('../src/App.jsx',import.meta.url),'utf8');

test('new sessions start in native free-page mode and preserve an explicit four-panel choice',()=>{
  const selection=app.match(/const \[experimentEnabled, setExperimentEnabled\] = useState\([^;]+;/)?.[0];
  assert.ok(selection);
  const initialize=new Function('useState',`${selection} return {enabled:experimentEnabled,setEnabled:setExperimentEnabled};`);
  let stored;
  const useState=initial=>{
    if(stored===undefined)stored=initial;
    return [stored,value=>{stored=value;}];
  };
  const initial=initialize(useState);
  assert.equal(initial.enabled,true);
  initial.setEnabled(false);
  assert.equal(initialize(useState).enabled,false,'ordinary rerenders retain a manual four-panel selection');
  assert.doesNotMatch(app,/<ExperimentalMangaPanel/);
  assert.match(app,/useMangaWorkflow\(\{experimentalEnabled:experimentEnabled,onAutoPageModeChange:setExperimentEnabled,embedProduction\}\)/);

  const gate=hook.match(/const isExperimentalPage = [^\r\n]+;/)?.[0];
  assert.ok(gate);
  const mode=new Function('requestedExperimentalEnabled','bookContext',`const pageModeRef={current:requestedExperimentalEnabled},bookPageContextRef={current:bookContext}; ${gate} return isExperimentalPage();`);
  assert.equal(mode(true),true);
  assert.equal(mode(false),false);
  assert.equal(mode(true,{kind:'illustration'}),false,'an illustration cover is not a comic page');
  assert.match(hook,/const pageModeRef = isOpenAIEngine \? openAIPageModeRef : geminiPageModeRef/);
  assert.doesNotMatch(app,/import ExperimentalMangaPanel/);
  assert.match(app,/experimentEnabled=\{nativePageModeEnabled\}/);

});

const start=hook.indexOf('const changePageMode = ');
const callback=hook.slice(start+'const changePageMode = '.length,hook.indexOf('\n  };',start)+4);
function modeState() {
  const state={punchlineType:'Auto',watermarkOverrides:{},isApiProcessing:false,experimentalEnabled:false,scenario:'four',originalScenario:'four-original',scenarioThought:'four audit',explanation:'four explanation',explanationNotice:'',mangaTitle:'four title',enhanceLog:'four edit',lockedLocation:'room',lockedOutfit:'coat',bg360CameraWork:null,bg360CroppedPanels:[],castListRef:{current:'cast'},colorMode:'color',showTitle:true,showBubblePeriods:true,showWatermarks:true,mosaicCopyrightedCharacters:true,selectedEngine:'openai',openAIImageQuality:'max',scenarioUsedModelRef:{current:'four-model'},usedModel:'four-model',imagesRef:{current:[]},referenceAssetsRef:{current:[]},bg360EnabledRef:{current:false},bg360ImageRef:{current:null},bg360Analysis:null,styleJson:{},getCurrentPromptProviderFamily:()=> 'chatgpt',inputMode:'manual',manualTopic:'original',promptAssemblyRunRef:{current:1,completedRun:1},resolvedPunchlineTypeRef:{current:'four-ending'},finalPrompt:'four-prompt',generatedImage:'four-image',generationHistory:[{img:'four-history'}],genLog:['four-image-log'],assembleThought:'four assembly',showStatus:()=>{},invalidatePromptAssembly:()=>{},scenarioRunEpochRef:{current:0}};
  const scope=new Proxy(state,{has:()=>true,get:(s,k)=>{if(k===Symbol.unscopables)return undefined;if(k in s)return s[k];if(/^set[A-Z]/.test(k))return v=>{s[k[3].toLowerCase()+k.slice(4)]=v;};if(k==='updateResolvedPunchlineType')return v=>{s.resolvedPunchlineTypeRef.current=v;};if(k in globalThis)return globalThis[k];throw Error('Missing dependency '+String(k));}});
  state.promptAssemblyRunRef.stage={sourceScenario:'four',promptBinding:'four-camera',plan:{rooms:[],shots:[]}};
  state.displayableHistoryImage=displayableHistoryImage;
  state.drawingPaper={profile:'original'};
  state.pageModeRef={current:false};
  state.isOpenAIEngine=true;
  state.cachedPageKey=native=>native?'experimental':'normal';
  state.isExperimentalPage=()=>state.pageModeRef.current;
  const cacheStart=hook.indexOf('const cacheCurrentPage = ');
  const cache=hook.slice(cacheStart+'const cacheCurrentPage = '.length,hook.indexOf('\n  };',cacheStart)+4);
  state.cacheCurrentPage=new Function('scope',`with(scope){return (${cache});}`)(scope);
  return {state,change:new Function('scope',`with(scope){return (${callback});}`)(scope)};
}
test('switching preserves separate scenarios, provenance and completed output for each mode',()=>{
  const {state,change}=modeState();assert.equal(change(true),true);state.experimentalEnabled=true;
  assert.equal(state.scenario,'');assert.equal(state.originalScenario,'');assert.equal(state.finalPrompt,'');assert.equal(state.promptAssemblyRunRef.stage,null);
  Object.assign(state,{scenario:'six',originalScenario:'six-original',scenarioThought:'six audit',finalPrompt:'six-prompt',generatedImage:'six-image',generationHistory:[{img:'six-history'}]});state.scenarioUsedModelRef.current='six-model';
  assert.equal(change(false),true);state.experimentalEnabled=false;
  assert.equal(state.scenario,'four');assert.equal(state.originalScenario,'four-original');assert.equal(state.scenarioThought,'four audit');assert.equal(state.scenarioUsedModelRef.current,'four-model');assert.equal(state.finalPrompt,'four-prompt');assert.equal(state.generatedImage,'four-image');assert.equal(state.promptAssemblyRunRef.stage.sourceScenario,'four');
  change(true);state.experimentalEnabled=true;assert.equal(state.scenario,'six');assert.equal(state.finalPrompt,'six-prompt');assert.equal(state.scenarioUsedModelRef.current,'six-model');
});
test('shared settings invalidate an old prompt without discarding either mode scenario or image',()=>{
  const {state,change}=modeState();change(true);state.experimentalEnabled=true;state.scenario='six';state.colorMode='monochrome';change(false);
  assert.equal(state.scenario,'four');assert.equal(state.finalPrompt,'');assert.equal(state.generatedImage,'four-image');assert.equal(state.promptAssemblyRunRef.stage,null);
});
test('busy mode cannot switch or discard work',()=>{const {state,change}=modeState();state.isApiProcessing=true;assert.equal(change(true),false);assert.equal(state.scenario,'four');});
test('title changes invalidate cached prompts while retaining each mode image and scenario',()=>{
  const {state,change}=modeState();change(true);state.experimentalEnabled=true;
  state.scenario='six';state.generatedImage='six-image';state.showTitle=false;
  change(false);state.experimentalEnabled=false;
  assert.equal(state.scenario,'four');assert.equal(state.finalPrompt,'');assert.equal(state.generatedImage,'four-image');
  change(true);assert.equal(state.scenario,'six');assert.equal(state.generatedImage,'six-image');
});
const server=await createServer({appType:'custom',logLevel:'silent',server:{middlewareMode:true}});
try {
  const {default:Step2}=await server.ssrLoadModule('/src/components/Step2Panel.jsx');
  const render = props => renderToStaticMarkup(React.createElement(Step2, {
    currentStep:2, inputMode:'manual', categories:[], targetDate:'2026-12-23',
    manualTopic:'', customLocation:'', customOutfit:'', punchlineType:'Auto', effectivePunchlineType:'Auto',
    scenario:'', originalScenario:'', onFullAutoPanelCountChange(){}, ...props,
  }));
  test('the active STEP2 selector offers auto and 4–8 panels without the retired switch',()=>{
    for (const isOpenAIEngine of [true,false]) for(const fullAutoPanelCount of [null,4,5,6,7,8]){
      const html=render({isOpenAIEngine,fullAutoPanelCount});
      const selector=html.match(/<select id="step2-auto-panel-count"[\s\S]*?<\/select>/)?.[0];
      assert.ok(selector);
      assert.deepEqual([...selector.matchAll(/<option value="(\d*)"/g)].map(m=>m[1]),['','4','5','6','7','8']);
      assert.ok(selector.includes('value="'+(fullAutoPanelCount??'')+'" selected=""'));
      assert.doesNotMatch(html,/experimental-manga-description|横長コマ.*レガシー/);
      assert.ok(html.indexOf(selector)<html.indexOf('シナリオ作成を実行'));
    }
  });
  test('STEP2 locks panel count when busy and respects the book page count',()=>{
    assert.match(render({isFullAutoPanelCountLocked:true}),/<select id="step2-auto-panel-count"[^>]*disabled/);
    assert.doesNotMatch(render({bookPanelCount:4}),/id="step2-auto-panel-count"/);
    assert.doesNotMatch(render({bookPageKind:'illustration'}),/id="step2-auto-panel-count"/);
  });
  test('STEP2 displays progress only during a request and leaves supplemental help closed',()=>{
    const idle=render({scenarioThought:'処理終了'});
    assert.doesNotMatch(idle,/処理終了|Neural Process/);
    assert.match(idle,/<details class="step-help"><summary>素材・画風・コマ割りの指定方法/);
    assert.match(render({isSearching:true,scenarioThought:'現在処理中'}),/現在処理中/);
  });
} finally {await server.close();}

test('a new STEP1 paper invalidates cached prompts but keeps the existing artwork',()=>{
  const {state,change}=modeState();change(true);state.experimentalEnabled=true;
  state.drawingPaper={profile:'a4'};change(false);
  assert.equal(state.finalPrompt,'');assert.equal(state.generatedImage,'four-image');
  assert.equal(state.scenario,'four');
});
