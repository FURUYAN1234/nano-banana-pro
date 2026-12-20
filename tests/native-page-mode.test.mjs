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
  const {default:Panel}=await server.ssrLoadModule('/src/components/ExperimentalMangaPanel.jsx');
  test('native mode describes whole-page figures and free composition even with four beats',()=>{
    const html=renderToStaticMarkup(React.createElement(Panel,{enabled:true,currentStep:2,onModeChange:()=>{}}));
    assert.match(html,/ページ大の人物と複数の小コマ/);
    assert.match(html,/右側は4コマでも自由なコマ割り/);
    assert.match(html,/シナリオのコマ数・順序・カメラ・画風・台詞を保ち/);
  });
  test('mode switch is available before STEP2 and explains native scenario creation in both states',()=>{
    for(const enabled of [false,true]) {
      const html=renderToStaticMarkup(React.createElement(Panel,{enabled,currentStep:2,onModeChange:()=>{}}));
      assert.match(html,/role="switch"/);assert.match(html,/最初から4～8コマ/);assert.doesNotMatch(html,/元の4コマ台本|保存していた4コマ用プロンプトへ戻り/);
    }
    assert.equal(renderToStaticMarkup(React.createElement(Panel,{currentStep:1})), '');
  });
  test('mode switch labels the selected panel count and moves a fixed white thumb across a changing track',()=>{
    const modes=[];
    for(const enabled of [false,true]) {
      const changes=[];
      const element=Panel({enabled,currentStep:2,onModeChange:value=>changes.push(value)});
      const button=React.Children.toArray(element.props.children).find(child=>child.type==='button');
      const track=React.Children.toArray(button.props.children).find(child=>child.props?.['aria-hidden']==='true');
      const thumb=track.props.children;
      const html=renderToStaticMarkup(element);
      assert.match(html,enabled?/<strong>4～8コマ生成<\/strong>/:/<strong>4コマ生成（横長コマ）レガシー<\/strong>/);
      assert.doesNotMatch(html,/ON|OFF|実験的コマ割り/);
      assert.equal(button.props['aria-label'],'コマ数切り替え');
      assert.equal(button.props['aria-checked'],enabled);
      assert.equal(button.props['aria-describedby'],'experimental-manga-description');
      assert.ok(button.props.style.minHeight>=44,'the switch keeps a usable click target');
      assert.equal(track.props.style.flexShrink,0,'the track cannot collapse beside its label');
      assert.equal(thumb.props.style.width,thumb.props.style.height,'the thumb remains circular');
      assert.equal(thumb.props.style.background,'#fff','only the track changes color');
      button.props.onClick();
      assert.deepEqual(changes,[!enabled]);
      modes.push({track:track.props.style,thumb:thumb.props.style});
    }
    assert.equal(modes[0].track.background,'#38bdf8','four-panel mode uses a light-blue track');
    assert.equal(modes[1].track.background,'#059669','free-page mode retains the green track');
    assert.notEqual(modes[0].thumb.transform,modes[1].thumb.transform);
    for(const enabled of [false,true]) {
      const html=renderToStaticMarkup(React.createElement(Panel,{enabled,currentStep:2,normalBusy:true}));
      assert.match(html,/<button[^>]*disabled=""/,'busy generation must still disable the switch');
    }
  });
  test('App places the switch before STEP2 rather than wrapping STEP3',async()=>{
    const app=await readFile(new URL('../src/App.jsx',import.meta.url),'utf8');
    assert.ok(app.indexOf('<ExperimentalMangaPanel')<app.indexOf('<Step2Panel'));
    assert.doesNotMatch(app,/<\/ExperimentalMangaPanel>/);
  });
} finally {await server.close();}
