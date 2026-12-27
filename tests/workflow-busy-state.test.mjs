import { createMangaStageRecord } from '../src/lib/manga-stage.js';
import { hasCharacterReferenceImages, parseRecognitionEditorText } from '../src/lib/reference-assets.js';
import { resolveAutoScenarioMode } from '../src/lib/scenario-validation.js';
import { applyOpenAIImageEngineWatermark } from '../src/lib/openai-image-settings.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { beginApiWork, cancelApiWork } from '../src/lib/api-work-cancellation.js';
import { collectRecentScenarioOutcomes, collectRecentPageCompositions, getWorkflowStep } from '../src/lib/generation-history.js';
import * as scenarioHistory from '../src/lib/generation-history.js';
import { retryImagePolicyGeneration } from '../src/lib/image-policy-retry.js';
import { assertRenderOptions, buildRenderOptionsContract } from '../src/lib/render-options.js';
import { assertPrintableDialogue, DEFAULT_SHOW_BUBBLE_PERIODS } from '../src/lib/bubble-text.js';
import { assertPromptEndingModeConsistency } from '../src/lib/ending-mode-policy.js';
import { buildReferenceAssetContext } from '../src/lib/reference-assets.js';
import { DEFAULT_OPENAI_STEP1_MODEL_ID, DEFAULT_OPENAI_STEP3_MODEL_ID, DEFAULT_OPENAI_STEP4_MODEL_ID } from '../src/lib/openai-model-routes.js';
import { createManualTopicInput } from '../src/lib/manual-topic-input.js';
import { DEFAULT_GEMINI_IMAGE_OPTIONS } from '../src/lib/gemini-image-settings.js';

const source = await readFile(new URL('../src/hooks/useMangaWorkflow.js', import.meta.url), 'utf8');
const step2 = await readFile(new URL('../src/components/Step2Panel.jsx', import.meta.url), 'utf8');

test('serialized recognition import preserves a rejected draft, blocks assembly, and recovers with a valid profile or an empty clear',()=>{
  const {state,bind}=harness({parseRecognitionEditorText,recognitionPanorama:null,castList:'previous accepted character settings',scenario:'current complete scenario text'});
  const input=bind('setRecognitionText');
  const disabledExpression=source.match(/const isAssembleDisabled = ([^;]+);/)[1];
  const isDisabled=()=>new Function('s',`with(s){return ${disabledExpression};}`)(state);
  input('Topic: これは人物設定ではなく台本');
  assert.equal(state.recognitionDraft,'Topic: これは人物設定ではなく台本');
  assert.equal(state.castList,'previous accepted character settings');
  assert.match(state.referenceEditorError,/Story Maker/);assert.equal(isDisabled(),true);
  const profile='## 1. 葵\n外見: 黒い短髪\n服装: 青い作業着';
  input(profile);
  assert.equal(state.castList,profile);assert.equal(state.referenceEditorError,'');assert.equal(isDisabled(),false);
  input('');
  assert.equal(state.castList,'');assert.equal(state.referenceEditorError,'');assert.ok(isDisabled());
});

// Execute the production callbacks verbatim. Only React's state setters, time,
// and provider/UI dependencies are substituted; no lifecycle logic is copied.
function callback(name) {
  const marker = `const ${name} = `;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, name);
  return source.slice(start + marker.length, source.indexOf('\n  };', start) + 4);
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function harness(overrides = {}) {
  const state = {
    DEFAULT_OPENAI_STEP4_MODEL_ID, qualitySubmissionRef: { current: false },
    createMangaStageRecord, bookPageContextRef: { current: null },
    drawingPaper:{profile:'original'},paperError:'',paperBudget:0,
    displayableHistoryImage: scenarioHistory.displayableHistoryImage,
    mcpAcceptedImageRef: { current: '' },
    hasCharacterReferenceImages,
    referenceEditorError: '', isApiProcessing:false, colorMode:'color', castListRef:{current:'cast'}, bg360EnabledRef:{current:false}, bg360ImageRef:{current:null}, bg360CameraWork:null, bg360CroppedPanels:[], usedModel:null, explanation:'', explanationNotice:'', mangaTitle:'', lockedLocation:'', lockedOutfit:'', generatedImage:null, assembleThought:'', resolveAutoScenarioMode, onAutoPageModeChange: enabled => { state.experimentalEnabled = enabled; }, pageModeRef: {current: false}, DEFAULT_OPENAI_STEP1_MODEL_ID, DEFAULT_OPENAI_STEP3_MODEL_ID,
    buildReferenceAssetContext, referenceAssetsRef: { current: [] }, imagesRef: { current: [] },
    beginApiWork, cancelApiWork, is360Analyzing: false, isAnalyzingRef: { current: false }, analyzeThought: '',
    scenario: 'Original scenario with enough text for enhancement', castList: 'Reference cast with sufficient detail',
    originalScenario: '', scenarioThought: '', enhanceLog: '', genLog: [], finalPrompt: 'Original prompt',
    isSearching: false, isEnhancing: false, isGeneratingImage: false, isFixingPolicy: false,
    policyAutoRetrying: false, allowImageQualityRepair: true, is360CameraWorking: false, isFullAutoMode: false, isAborting: false,
    isAssembling: false, isAnalyzing: false, isInspectingPanels: false, experimentalEnabled: false,
    get scenarioMode() { return this.experimentalEnabled ? 'experimental-manga' : 'four-panel'; },
    scenarioRunEpochRef: { current: 0 }, promptAssemblyRunRef: { current: 0 }, getWorkflowStep,
    promptAssemblyAbortRef: { current: null }, fullAutoAbortRef: { current: false },
    isFullAutoModeRef: { current: false }, qualityRetryAbortRef: { current: false },
    fullAutoPanelCount: null, DEFAULT_GEMINI_IMAGE_OPTIONS, geminiPageModeRef:{current:false},
    resolvedPunchlineTypeRef: { current: '' }, scenarioUsedModelRef: { current: null },
    recentScenarioTextsRef: { current: [] }, generationHistory: [], collectRecentScenarioOutcomes, collectRecentPageCompositions,
    createScenarioSourceKey: async () => '', findScenarioSourceKey: (...args) => scenarioHistory.findScenarioSourceKey(...args),
    lastPolicyErrorRef: { current: '' }, isEndlessModeRef: { current: false },
    step2Ref: { current: null }, step3Ref: { current: null }, imageResultRef: { current: null },
    enhanceExpressions: true, enhanceBodyLang: false, enhanceEffects: false,
    enhanceBackgrounds: false, enhanceCameraWork: false, enhanceDialogue: false, enhanceGag: false,
    categories: [{ id: 'news', label: 'News', checked: true, keywords: 'news' }],
    get inputModeRef() { return { current: this.inputMode }; },
    inputMode: 'manual', manualTopic: 'A generic short scene', searchTopic: '', targetDate: '2026-10-02',
    customLocation: '', customOutfit: '', punchlineType: 'Auto',
    bg360Image: null, bg360Analysis: null, bg360Enabled: false, bg360ImageParts: [],
    styleJson: {}, scenarioModelId: 'unchanged', mosaicCopyrightedCharacters: true,
    isOpenAIEngine: true, applyOpenAIImageEngineWatermark, openAIImageQuality: 'sunburst-max', selectedEngine: 'chatgpt', policyErrorMsg: 'policy refusal', MAX_POLICY_RETRIES: 5,
    updateResolvedPunchlineType: () => {}, showStatus: () => {},
    validateMangaScenario: () => ({ ok: true }), formatGeneratedMangaTitle: title => title,
    translateApiError: error => error.message, console: { error: () => {} },
    assertPromptEndingModeConsistency: () => {}, assertPrintableDialogue: () => {}, assertRenderOptions: () => {},
    inferImageQualityMode: () => 'four-panel', collectCastNameEntries: () => [], showTitle: true, showWatermarks: true, showBubblePeriods: true, DEFAULT_SHOW_BUBBLE_PERIODS,
    watermarkOverrides: {}, readWatermarkTextPreference: () => ({}), setWatermarkOverrides() {}, customFooterTextFor: () => undefined,
    setInterval: () => 1, clearInterval: () => {}, setTimeout: fn => { fn(); return 1; },
    window: { scrollTo: () => {} }, document: { body: { scrollHeight: 1 } },
    getCurrentPromptProviderFamily: () => 'chatgpt', ...overrides,
  };
  state.generationHistoryRef = {current: state.generationHistory};
  state.pageModeRef.current = state.experimentalEnabled;
  state.isExperimentalPage = () => state.pageModeRef.current;
  state.cachedPageKey = native => (state.isOpenAIEngine ? '' : 'gemini-') + (native ? 'experimental' : 'normal');
  state.applyPageMode = enabled => {
    state.pageModeRef.current = enabled;
    if (state.isOpenAIEngine) state.onAutoPageModeChange(enabled);
    else state.geminiNativePageMode = enabled;
  };
  state.getScenarioMode = () => state.isExperimentalPage() ? 'experimental-manga' : 'four-panel';
  const scope = new Proxy(state, {
    has: () => true,
    get: (target, key) => {
      if (key === Symbol.unscopables) return undefined;
      if (key in target) return target[key];
      if (/^set[A-Z]/.test(key)) return value => {
        const prop = key[3].toLowerCase() + key.slice(4);
        target[prop] = typeof value === 'function' ? value(target[prop]) : value;
      };
      if (key in globalThis) return globalThis[key];
      throw new Error(`Missing test dependency: ${String(key)}`);
    },
  });
  const bind = name => (state[name] = new Function('scope', `with (scope) { return (${callback(name)}); }`)(scope));
  for (const name of ['cacheCurrentPage', 'finishScenarioTiming', 'invalidateScenarioRun', 'invalidatePromptAssembly',
    'invalidateScenarioOutput', 'setScenarioFromUser', 'setPunchlineType', 'assertImageGenerationPrompt', 'resetPageCaches',
    'startFullAutoMode']) {
    if (source.includes(`const ${name} = `)) bind(name);
  }
  return { state, bind };
}

const result = { topic: 'Generic title', scenario: 'A complete generated scenario', usedModel: 'unchanged' };
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

function observeTopic({ state }) {
  const events = [];
  const input = createManualTopicInput({ initialValue: state.manualTopic, setValue: value => { state.manualTopic = value; }, record: (_event, row) => events.push(row) });
  input.observeScenario(state.scenario);
  const definition = source.match(/const setManualTopic = ([^\n]+);/)[1];
  state.setManualTopic = new Function('manualTopicInput', `return ${definition}`)(input);
  state.manualTopicInput = input;
  return events;
}

test('production generation, enhancement and scenario editing retain the independent topic without input-change records', async () => {
  const workflow = harness({ generateScenario: async () => result,
    enhanceScenarioText: async () => ({ text: 'Enhanced accepted scenario', validation: { ok: true } }) });
  const { state, bind } = workflow, original = state.manualTopic, events = observeTopic(workflow);
  await bind('generateScenarioFromNews')();
  assert.match(state.scenario, /complete generated scenario/);
  assert.equal(state.manualTopic, original);
  await bind('enhanceScenario')();
  assert.equal(state.scenario, 'Enhanced accepted scenario');
  state.setScenarioFromUser('A manually pasted completed scenario');
  assert.equal(state.manualTopic, original);
  assert.equal(events.length, 0);
});

test('production STEP3 failure, retry and success do not copy the scenario into the topic', async () => {
  let calls = 0;
  const workflow = harness({ experimentalEnabled: true, assertImageInputBudget() {}, normalizePromptProviderFamily: value => value,
    prepareFinalPrompt: value => value,
    prepareExperimentalManga: async input => {
      calls++;
      if (calls === 1) throw Object.assign(new Error('layout failure'), { code: 'EXPERIMENTAL_PLAN_INVALID' });
      return { source: { scenario: input.scenario }, prompt: 'Accepted image prompt', plan: { count: 5, reason: 'Five source scenes retained' }, omittedEffectPanels: [], restoredCameraPanels: [] };
    } });
  const { state, bind } = workflow, original = state.manualTopic, events = observeTopic(workflow);
  const directions = [];
  state.experimentalInput = scenario => { directions.push(state.manualTopic); return { scenario, userDirection: state.manualTopic }; };
  const assemble = bind('assemblePrompt');
  assert.equal(await assemble(), null);
  assert.equal(state.manualTopic, original);
  assert.equal(await assemble(), 'Accepted image prompt');
  assert.equal(state.manualTopic, original);
  assert.deepEqual(directions, [original, original]);
  assert.equal(events.length, 0);
});

test('the production API entry flushes pending topic typing before capturing invocation data', () => {
  const workflow = harness(), { state, bind } = workflow, events = observeTopic(workflow);
  state.startApiWork = (_operation, metadata) => { assert.equal(events.length, 1); return metadata; };
  state.setManualTopic('updated request', { reason: 'typing', source: 'textarea', fieldId: 'manual-topic-input', targetId: 'manual-topic-input', inputType: 'insertText', trusted: true });
  assert.equal(events.length, 0);
  const invocation = bind('beginApiWork')('step3');
  assert.equal(events[0].flushReason, 'next-step');
  assert.equal(invocation.failureContext.userTopic, 'updated request');
  assert.equal(invocation.failureContext.scenario, state.scenario);
});

test('successive full-auto steps diagnose only the inputs of the current work', async () => {
  const inputs = [];
  const captured = new Error('captured before contacting a provider');
  const workflow = harness({
    assertImageInputBudget() {},
    scenario: 'First work', finalPrompt: 'First image prompt',
    inputMode: 'manual', manualTopic: 'First work topic', inputModeRef: { current: 'news' },
    startApiWork(operation, metadata) {
      inputs.push([operation, metadata.inputMode, metadata.failureContext]);
      throw captured;
    },
  });
  const { bind } = workflow;
  observeTopic(workflow);
  bind('beginApiWork');
  await assert.rejects(bind('generateScenarioFromNews')(undefined, 'news'), err => err === captured);
  await assert.rejects(bind('assemblePrompt')(true, 'Second work'), err => err === captured);
  await assert.rejects(bind('generateImageOnce')(true, 'Second image prompt', { sourceScenario: 'Second work' }), err => err === captured);
  assert.deepEqual(inputs.map(([step, mode, ctx]) => [step, mode, ctx.scenario, ctx.finalPrompt, ctx.userTopic]), [
    ['step2', 'news', '', '', ''],
    ['step3', 'news', 'Second work', '', ''],
    ['step4', 'news', 'Second work', 'Second image prompt', ''],
  ]);
});

for (const startStep of [3, 4]) {
  test(`full-auto resumes manual progress at STEP${startStep} without replacing its input or earlier output`, async () => {
    const calls = [];
    const {state, bind} = harness({ finalPrompt: startStep === 4 ? 'Completed manual prompt' : '',
      generateScenarioFromNews: async () => { calls.push(2); return 'Unwanted replacement scenario'; },
      assemblePrompt: async (_skip, text) => { calls.push([3, text]); return 'Resumed prompt'; },
      regenerateImage: async (_skip, prompt, options) => { calls.push([4, prompt, options.sourceScenario]); return true; },
    });
    const before = [state.scenario, state.inputMode, state.manualTopic, state.categories];
    await bind('runFullAuto')({resume: true});
    assert.deepEqual(calls, startStep === 3
      ? [[3, before[0]], [4, 'Resumed prompt', before[0]]]
      : [[4, 'Completed manual prompt', before[0]]]);
    assert.deepEqual([state.scenario, state.inputMode, state.manualTopic, state.categories], before);
    assert.equal(state.isFullAutoMode, false);
  });
}

test('full-auto retries interrupted STEP3 even when an older prepared prompt and image remain', async () => {
  const calls = [];
  const {state, bind} = harness({ isAssembling: true, generatedImage: 'Previous image',
    generateScenarioFromNews: async () => { calls.push(2); return 'Wrong scenario'; },
    assemblePrompt: async () => { calls.push(3); return 'New prompt'; },
    regenerateImage: async () => { calls.push(4); return true; },
  });
  bind('stopApiProcessing')();
  await bind('runFullAuto')({resume: true});
  assert.deepEqual(calls, [3, 4]);
  assert.equal(state.generatedImage, 'Previous image');
});

test('full-auto retries a stopped manual STEP2 with its selected input mode and panel mode', async () => {
  const calls = [];
  const {state, bind} = harness({ scenario: '', finalPrompt: '', isSearching: true,
    generateScenarioFromNews: async (categories, mode, options) => {
      calls.push([2, categories, mode, options.autoSelectPanelCount]); return 'Same topic scenario';
    },
    assemblePrompt: async () => 'Same topic prompt', regenerateImage: async () => true,
  });
  const before = [state.inputMode, state.manualTopic, state.categories];
  bind('stopApiProcessing')();
  await bind('runFullAuto')({resume: true});
  assert.deepEqual(calls, [[2, before[2], 'manual', false]]);
  assert.deepEqual([state.inputMode, state.manualTopic, state.categories], before);
});

test('full-auto cannot start another generation while a manual API request is still active', async () => {
  for (const operation of ['isSearching', 'isInspectingPanels']) {
    const {state, bind} = harness({[operation]: true});
    await bind('handleFullAutoToggle')();
    assert.notEqual(state.isFullAutoMode, true);
    assert.equal(state.triggerFullAuto, undefined);
    assert.equal(state[operation], true);
  }
});

test('arming during STEP1 waits for the in-flight recognition without starting a second request', async () => {
  const {state, bind} = harness({isAnalyzing:true, castList:'', processFiles:assert.fail});
  await bind('handleFullAutoToggle')();
  assert.equal(state.isFullAutoModeRef.current,true);
  assert.equal(state.triggerFullAuto,undefined);
  assert.equal(state.isAnalyzing,true);
});

test('turning off repeat between completed works cancels the next STEP2', async () => {
  let next;
  const {state, bind} = harness({isEndlessModeRef:{current:true},
    generateScenarioFromNews:async()=> 'first script', assemblePrompt:async()=> 'first prompt',
    regenerateImage:async()=>true, setTimeout:(fn,ms)=>{if(ms===2000)next=fn;else fn();return 1;},
  });
  await bind('runFullAuto')();
  assert.equal(typeof next,'function');
  state.isEndlessModeRef.current=false;
  next();
  assert.equal(state.triggerFullAuto,undefined);
  assert.equal(state.isFullAutoMode,false);
});

test('full-auto resumes interrupted STEP1 with the retained files before any downstream work', async () => {
  const files = [{name:'retained-reference.png'}], calls = [];
  const {state, bind} = harness({castList:'',isAnalyzing:true,
    processFiles:async (...args)=>{calls.push(args);},
  });
  state.scenarioRunEpochRef.analysisFiles = files;
  bind('stopApiProcessing')();
  await bind('handleFullAutoToggle')();
  assert.deepEqual(calls, [[files,{continueFullAuto:true}]]);
  assert.equal(state.isFullAutoModeRef.current,true);
  assert.equal(state.triggerFullAuto,undefined);
});

test('a completed current image starts a new full-auto work, while an interrupted image rerun resumes STEP4', async () => {
  for (const interrupted of [false,true]) {
    const calls=[];
    const {state,bind}=harness({generatedImage:'completed image',
      promptAssemblyRunRef:{current:3,completedRun:3},
      generationHistory:[{img:'completed image',workflowSource:{promptAssemblyRun:3,finalPrompt:'Original prompt'}}],
      generateScenarioFromNews:async()=>{calls.push(2);return 'next work';},
      assemblePrompt:async()=>{calls.push(3);return 'next prompt';},
      regenerateImage:async()=>{calls.push(4);return true;},
    });
    if (interrupted) { state.isGeneratingImage=true; bind('stopApiProcessing')(); }
    await bind('runFullAuto')({resume:true});
    assert.deepEqual(calls,interrupted?[4]:[2,3,4]);
  }
});

test('a stopped full-auto STEP2 keeps its selected news categories and automatic panel selection', async () => {
  const calls=[];
  const {state,bind}=harness({scenario:'',finalPrompt:'',isSearching:true,isFullAutoMode:true,inputMode:'news',
    generateScenarioFromNews:async(categories,mode,options)=>{calls.push([categories,mode,options.autoSelectPanelCount]);return 'same news';},
    assemblePrompt:async()=> 'prompt',regenerateImage:async()=>true,
  });
  state.isFullAutoModeRef.current=true;
  const categories=state.categories;
  bind('stopApiProcessing')();
  await bind('runFullAuto')({resume:true});
  assert.deepEqual(calls,[[categories,'news',true]]);
});

test('stopped full-auto assembly cannot advance or unlock a newer resumed run when its late result arrives', async () => {
  const old=deferred(),latest=deferred(),images=[];
  let requests=0;
  const {state,bind}=harness({finalPrompt:'',
    assemblePrompt:()=>{state.isAssembling=true;return ++requests===1?old.promise:latest.promise;},
    regenerateImage:async(_skip,prompt)=>{images.push(prompt);return true;},
  });
  const run=bind('runFullAuto');
  const a=run({resume:true}); await flush();
  bind('stopApiProcessing')();
  const b=run({resume:true}); await flush();
  old.resolve('stale prompt'); await a;
  assert.deepEqual(images,[]); assert.equal(state.isFullAutoMode,true);
  latest.resolve('resumed prompt'); await b;
  assert.deepEqual(images,['resumed prompt']); assert.equal(state.isFullAutoMode,false);
});

test('changing the scenario clears the interrupted-stage marker and invalidates its old prompt', () => {
  const {state}=harness();
  state.scenarioRunEpochRef.resume={step:2,autoSelectPanelCount:true};
  state.setScenarioFromUser('User supplied replacement scenario');
  assert.equal(state.scenarioRunEpochRef.resume,null);
  assert.equal(state.finalPrompt,'');
  assert.equal(state.scenario,'User supplied replacement scenario');
});

test('stopping full-auto STEP2 before its request preserves the chosen panel setting on resume', async () => {
 for (const fixedPanelCount of [null, 6]) {
  const timers=[], calls=[];
  const {state,bind}=harness({scenario:'',finalPrompt:'',
    fullAutoPanelCount: fixedPanelCount,
    setTimeout:fn=>{timers.push(fn);return 1;},
    generateScenarioFromNews:async(categories,mode,options)=>{calls.push([categories,mode,options]);return 'scenario';},
    assemblePrompt:async()=> 'prompt',regenerateImage:async()=>true,
  });
  const run=bind('runFullAuto');
  const old=run();
  const selected=state.categories;
  bind('stopApiProcessing')();
  state.fullAutoPanelCount = 8;
  state.setTimeout=fn=>fn();
  await run({resume:true});
  timers[0](); await old;
  assert.deepEqual(calls,[[selected,'news',{autoSelectPanelCount:true,fixedPanelCount}]]);
 }
});

test('the full-auto trigger resumes once, then the endless-loop trigger explicitly starts a new work', async () => {
  const calls=[]; let queued, nextRun;
  const {state,bind}=harness({isEndlessModeRef:{current:true},
    generateScenarioFromNews:async()=>{calls.push(2);return 'next scenario';},
    assemblePrompt:async()=>{calls.push(3);return 'next prompt';},
    regenerateImage:async()=>{calls.push(4);if(calls.length>1)state.isEndlessModeRef.current=false;return true;},
    setTimeout:(fn,ms)=>{if(ms===2000)queued=fn;else fn();return 1;},
  });
  const run=bind('runFullAuto');
  const triggerBody=source.match(/if \(triggerFullAuto > 0 && !fullAutoAbortRef.current\) \{[\s\S]*?\n    \}/)[0];
  const trigger=()=>new Function('triggerFullAuto','fullAutoAbortRef','scenarioRunEpochRef','isEndlessModeRef','runFullAuto',triggerBody)(
    1,state.fullAutoAbortRef,state.scenarioRunEpochRef,state.isEndlessModeRef,options=>{nextRun=run(options);});
  trigger(); await nextRun;
  assert.deepEqual(calls,[4]); assert.equal(typeof queued,'function');
  queued(); trigger(); await nextRun;
  assert.deepEqual(calls,[4,2,3,4]);
  assert.equal(state.isFullAutoMode,false);
});

for (const experimentalEnabled of [false, true]) {
  test(`full-auto keeps ${experimentalEnabled ? 'native 5–8' : 'four-panel'} mode across normal STEP2, STEP3 and STEP4`, async () => {
    const calls=[];
    const generatedScenario=Array.from({length:experimentalEnabled?8:4},(_,i)=>`[${i+1}コマ目]\n状況: 次の札を動かす。\nA「次です。」`).join('\n');
    const {state,bind}=harness({experimentalEnabled,
      generateScenario:async input=>{calls.push(['provider',input.scenarioMode,input.inputMode]);return {...result,scenario:generatedScenario,panelCountDecision:{reason:'導入から結果まで必要な展開を過不足なく伝える'}};},
      validateMangaScenario:(_scenario,_cast,options)=>{calls.push(['validate',options.scenarioMode]);return {ok:true,structuralValid:true};},
      assemblePrompt:async(_skip,scenario)=>{calls.push(['step3',scenario]);return 'assembled current prompt';},
      regenerateImage:async(_skip,prompt,options)=>{calls.push(['step4',prompt,options.sourceScenario]);return true;},
    });
    bind('generateScenarioFromNews');
    await bind('runFullAuto')();
    const mode=experimentalEnabled?'experimental-manga':'four-panel';
    assert.deepEqual(calls,[['provider',mode,'news'],['validate',mode],['step3',state.scenario],['step4','assembled current prompt',state.scenario]]);
    assert.ok(state.scenario.includes(generatedScenario));
    assert.equal(state.isFullAutoMode,false);
    assert.equal(state.isSearching,false);
  });
}

for (const outcome of ['success', 'failure']) {
  test(`editing the scenario releases enhancement; stale ${outcome} cannot relock or overwrite it`, async () => {
    const request = deferred();
    const { state, bind } = harness({ enhanceScenarioText: () => request.promise });
    const enhance = bind('enhanceScenario');
    const pending = enhance();
    assert.equal(state.isEnhancing, true);
    state.setScenarioFromUser('User replacement scenario with enough text');
    assert.equal(state.isEnhancing, false);
    if (outcome === 'success') request.resolve({ text: 'Obsolete enhancement', validation: { ok: true } });
    else request.reject(new Error('Obsolete provider failure'));
    await pending;
    assert.equal(state.isEnhancing, false);
    assert.equal(state.scenario, 'User replacement scenario with enough text');
  });
}

test('force stop releases every STEP and full-auto/loop mode without clearing saved inputs or image', () => {
  for (const mode of ['isAnalyzing', 'isInspectingPanels', 'isSearching', 'isAssembling', 'isGeneratingImage', 'isFixingPolicy', 'isFullAutoMode']) {
    const { state, bind } = harness({ [mode]: true, generatedImage: 'best image', isEndlessMode: true });
    state.isFullAutoModeRef.current = true;
    state.isEndlessModeRef.current = true;
    const before = [state.castList, state.scenario, state.finalPrompt, state.generatedImage];
    bind('stopApiProcessing')();
    assert.deepEqual([state.castList, state.scenario, state.finalPrompt, state.generatedImage], before);
    assert.equal(state.scenarioRunEpochRef.current, 1);
    assert.equal(state.fullAutoAbortRef.current, true);
    assert.equal(state.isFullAutoModeRef.current, false);
    assert.equal(state.isEndlessModeRef.current, false);
    for (const flag of ['isAnalyzing', 'isInspectingPanels', 'is360Analyzing', 'isSearching', 'isAssembling', 'isGeneratingImage', 'isFixingPolicy', 'isFullAutoMode', 'isEndlessMode']) {
      assert.equal(state[flag], false, `${mode}: ${flag}`);
    }
    beginApiWork();
  }
});

test('a new STEP2 owns all busy state and stale enhancement completion cannot unlock its successor', async () => {
  const old = deferred(), current = deferred(), scenarioRequest = deferred();
  let calls = 0;
  const { state, bind } = harness({
    enhanceScenarioText: () => ++calls === 1 ? old.promise : current.promise,
    generateScenario: () => scenarioRequest.promise,
  });
  const enhance = bind('enhanceScenario'), generate = bind('generateScenarioFromNews');
  const stale = enhance();
  Object.assign(state, { isGeneratingImage: true, isFixingPolicy: true, policyAutoRetrying: true, is360CameraWorking: true });
  const generation = generate();
  assert.equal(state.isSearching, true);
  for (const flag of ['isEnhancing', 'isGeneratingImage', 'isFixingPolicy', 'policyAutoRetrying', 'is360CameraWorking']) {
    assert.equal(state[flag], false, flag);
  }
  scenarioRequest.resolve(result);
  await generation;
  const latest = enhance();
  old.resolve({ text: 'stale', validation: { ok: true } });
  await stale;
  assert.equal(state.isEnhancing, true, 'stale finally must leave the new enhancement busy');
  current.reject(new Error('current failure'));
  await latest;
  assert.equal(state.isEnhancing, false);
});

for (const outcome of ['complete', 'failed', 'cancelled']) {
  test(`STEP2 records precise ${outcome} elapsed time without relying on timer ticks`, async () => {
    const request = deferred();
    let now = 1000;
    const { state, bind } = harness({ Date: { now: () => now }, generateScenario: () => request.promise });
    const pending = bind('generateScenarioFromNews')();
    await flush();
    state.scenarioThought += '\n> ⏳ AI応答を待機中... (120秒経過)';
    now = 126432;
    if (outcome === 'cancelled') state.setScenarioFromUser('replacement');
    else if (outcome === 'complete') request.resolve(result);
    else request.reject(new Error('upstream failure'));
    if (outcome === 'cancelled') { now = 500000; request.resolve(result); }
    await pending;
    assert.match(state.scenarioThought, /125\.432秒/);
    assert.match(state.scenarioThought.split('\n').at(-1), /\[STEP2 TIME\].*125\.432秒/);
    assert.doesNotMatch(state.scenarioThought, /AI応答を待機中/);
    assert.match(state.scenarioThought, new RegExp({ complete: '完了', failed: '失敗', cancelled: '中断' }[outcome]));
    assert.equal(state.isSearching, false);
  });
}

test('stale STEP2 success/failure cannot replace newer timing or release newer loading state', async () => {
  for (const failed of [false, true]) {
    const first = deferred(), second = deferred();
    let calls = 0, now = 0;
    const { state, bind } = harness({ Date: { now: () => now }, generateScenario: () => ++calls === 1 ? first.promise : second.promise });
    const generate = bind('generateScenarioFromNews');
    const old = generate();
    await flush();
    now = 1000;
    state.setScenarioFromUser('replacement');
    const latest = generate();
    await flush();
    now = 3000;
    if (failed) first.reject(new Error('obsolete failure')); else first.resolve(result);
    await old;
    assert.equal(state.isSearching, true);
    assert.doesNotMatch(state.scenarioThought, /\[STEP2 TIME\]/);
    now = 4500;
    second.resolve(result);
    await latest;
    assert.equal(state.isSearching, false);
    assert.match(state.scenarioThought, /3\.500秒/);
  }
});

test('hard reset clears both story-history sources and stale STEP2 cannot restore them', async () => {
  const request = deferred();
  let providerInput;
  const { state, bind } = harness({
    recentScenarioTextsRef: { current: ['[4コマ目: 結]\n状況: 箱を開くと贈り物が現れる。'] },
    generationHistory: [{ metadataContext: { scenario: '[4コマ目: 結]\n状況: 探していた鍵は手元にあった。' } }],
    resetScenarioModelId: () => {}, DEFAULT_CATEGORIES: [], readWatermarkPreference: () => false,
    generateScenario: input => { providerInput = input; return request.promise; },
  });
  const pending = bind('generateScenarioFromNews')();
  await flush();
  assert.equal(providerInput.recentScenarios.length, 2, 'both existing history sources reach STEP2');

  bind('hardReset')();
  assert.deepEqual(state.recentScenarioTextsRef.current, []);
  assert.deepEqual(state.generationHistory, []);

  request.resolve(result);
  assert.equal(await pending, null, 'the generation invalidated by reset is discarded');
  assert.equal(state.scenario, '');
  assert.deepEqual(state.recentScenarioTextsRef.current, []);
  assert.deepEqual(state.generationHistory, []);
});

test('STEP2 retains source provenance and excludes a same-input rerun from current, session and image history', async () => {
  const sourceKey = `manual:sha256:${'a'.repeat(64)}`;
  const differentKey = `manual:sha256:${'b'.repeat(64)}`;
  const same = '[4コマ目: 結]\n状況: 二人で支えて風鈴を直す。';
  const other = '[4コマ目: 結]\n状況: 別の原案で二人が風鈴を直す。';
  const unknown = '[4コマ目: 結]\n状況: 古い原案で二人が風鈴を直す。';
  const inputs = [];
  const { state, bind } = harness({
    scenario: same, createScenarioSourceKey: async () => sourceKey,
    recentScenarioTextsRef: { current: [{ scenario: same, sourceKey }, { scenario: other, sourceKey: differentKey }, unknown] },
    generationHistory: [{ metadataContext: { scenario: same, settings: { scenario_source_key: sourceKey } } }],
    generateScenario: async input => { inputs.push(input); return { ...result, scenario: same }; },
  });
  const generate = bind('generateScenarioFromNews');
  await generate();
  assert.deepEqual(inputs[0].recentScenarios.map(item => item.outcome), ['状況: 別の原案で二人が風鈴を直す。', '状況: 古い原案で二人が風鈴を直す。']);
  assert.deepEqual(state.recentScenarioTextsRef.current[0], { scenario: state.scenario, sourceKey });
  await generate();
  assert.deepEqual(inputs[1].recentScenarios, inputs[0].recentScenarios, 'the newly current scenario does not bypass provenance filtering');
  state.createScenarioSourceKey = async () => differentKey;
  await generate();
  assert.ok(inputs[2].recentScenarios.some(item => item.outcome === '状況: 二人で支えて風鈴を直す。'), 'a different input still compares the previous plot');
});

test('STEP2 cannot start a provider after source hashing is invalidated by a user edit', async () => {
  const key = deferred();
  let calls = 0;
  const { state, bind } = harness({
    createScenarioSourceKey: () => key.promise,
    generateScenario: async () => { calls++; return result; },
  });
  const pending = bind('generateScenarioFromNews')();
  state.setScenarioFromUser('User replacement');
  key.resolve(`manual:sha256:${'a'.repeat(64)}`);
  assert.equal(await pending, null);
  assert.equal(calls, 0, 'invalidated preflight must not start a provider');
  assert.equal(state.scenario, 'User replacement');
});

for (const mode of ['new-work', 'full-auto', 'endless']) {
  test(`STEP2 ${mode} keeps history comparison even when the manual topic matches`, async () => {
    const sourceKey = `manual:sha256:${'a'.repeat(64)}`;
    const same = '[4コマ目: 結]\n状況: 二人で支えて風鈴を直す。';
    let input;
    const { bind } = harness({
      scenario: mode === 'new-work' ? '' : same, createScenarioSourceKey: async () => sourceKey,
      isFullAutoModeRef: { current: mode === 'full-auto' }, isEndlessModeRef: { current: mode === 'endless' },
      recentScenarioTextsRef: { current: [{ scenario: same, sourceKey }] },
      generateScenario: async value => { input = value; return result; },
    });
    await bind('generateScenarioFromNews')();
    assert.deepEqual(input.recentScenarios.map(item => item.outcome), ['状況: 二人で支えて風鈴を直す。']);
  });
}

test('full-auto releases its own mode when an unexpected downstream error escapes', async () => {
  const { state, bind } = harness({
    generateScenarioFromNews: async () => 'generated scenario',
    assemblePrompt: async () => { throw new Error('unexpected assembly error'); },
  });
  await bind('runFullAuto')();
  assert.equal(state.isFullAutoMode, false);
  assert.equal(state.fullAutoStep, 0);
  assert.equal(state.isAborting, false);
});

test('obsolete full-auto cannot run STEP3 or release a newer full-auto run', async () => {
  const old = deferred(), latest = deferred();
  let calls = 0, assemblies = 0;
  const { state, bind } = harness({
    generateScenarioFromNews: () => ++calls === 1 ? old.promise : latest.promise,
    assemblePrompt: async () => { assemblies++; return null; },
  });
  const run = bind('runFullAuto');
  const a = run();
  await flush();
  const b = run();
  await flush();
  old.resolve('old scenario');
  await a;
  assert.equal(assemblies, 0);
  assert.equal(state.isFullAutoMode, true);
  latest.resolve('new scenario');
  await b;
  assert.equal(assemblies, 1);
  assert.equal(state.isFullAutoMode, false);
});

test('STEP2 disabled state agrees with the analysis overlay', () => {
  const condition = step2.match(/onClick=\{generateScenarioFromNews\}\s+disabled=\{([^}]+)\}/)[1];
  const disabled = new Function('isSearching', 'currentStep', 'isAnalyzing', `return (${condition});`);
  assert.equal(disabled(false, 1, false), true);
  assert.equal(disabled(false, 2, true), true);
  assert.equal(disabled(false, 2, false), false);
  assert.equal(disabled(true, 3, false), true);
});

for (const failed of [false, true]) {
  test(`late manual policy ${failed ? 'failure' : 'success'} cannot unlock or overwrite a newer request`, async () => {
    const old = deferred(), latest = deferred();
    let calls = 0;
    const { state, bind } = harness({ fixPolicyViolation: () => ++calls === 1 ? old.promise : latest.promise });
    const repair = bind('regenerateSafePrompt');
    const a = repair();
    assert.equal(state.isFixingPolicy, true);
    state.setScenarioFromUser('replacement');
    assert.equal(state.isFixingPolicy, false);
    state.finalPrompt = 'Current prompt';
    const b = repair();
    if (failed) old.reject(new Error('old failure'));
    else old.resolve({ success: true, modifiedPrompt: 'Old prompt' });
    await a;
    assert.equal(state.isFixingPolicy, true);
    assert.equal(state.finalPrompt, 'Current prompt');
    latest.resolve({ success: true, modifiedPrompt: 'New prompt' });
    await b;
    assert.equal(state.isFixingPolicy, false);
    assert.equal(state.finalPrompt, 'New prompt');
  });
}

test('obsolete image generation cannot initiate a paid policy retry for the new scenario', async () => {
  const request = deferred();
  const { state, bind } = harness({
    generateImageOnce: () => request.promise,
    runPolicyAutoRetries: () => assert.fail('obsolete generation must not start another retry'),
  });
  const pending = bind('regenerateImage')();
  assert.equal(state.qualitySubmissionRef.current,true);
  state.setScenarioFromUser('replacement');
  state.lastPolicyErrorRef.current = 'An unrelated current error';
  request.resolve(false);
  assert.equal(await pending, false);
  assert.equal(state.qualitySubmissionRef.current,false);
});

for (const mode of ['disabled', 'review-only', 'experimental']) {
  test(`${mode} image generation cannot automatically enter the paid policy repair path`, async () => {
    const { state, bind } = harness({
      allowImageQualityRepair: mode !== 'disabled', experimentalEnabled: mode === 'experimental',
      generateImageOnce: async (_skip, _prompt, options) => {
        assert.equal(options.suppressPolicyChoice, false);
        state.lastPolicyErrorRef.current = 'Safety refusal';
        return false;
      },
      runPolicyAutoRetries: () => assert.fail('automatic paid repair is disabled'),
    });
    assert.equal(await bind('regenerateImage')(false, null, { reviewOnly: mode === 'review-only' }), false);
    assert.equal(state.lastPolicyErrorRef.current, 'Safety refusal');
  });

  test(`${mode} policy entry rejects direct calls before prompt repair or image generation`, async () => {
    let repairs = 0, generations = 0;
    const { state, bind } = harness({
      allowImageQualityRepair: mode !== 'disabled', experimentalEnabled: mode === 'experimental',
      retryImagePolicyGeneration,
      fixPolicyViolation: async () => { repairs++; return { success: true, modifiedPrompt: 'Unapproved changed prompt' }; },
      generateImageOnce: async () => { generations++; return true; },
    });
    assert.equal(await bind('runPolicyAutoRetries')({
      initialPrompt: 'Original prompt', initialPolicyError: 'Safety refusal',
      generationOptions: { reviewOnly: mode === 'review-only' },
    }), false);
    assert.equal(repairs, 0);
    assert.equal(generations, 0);
    assert.equal(state.finalPrompt, 'Original prompt');
    assert.equal(state.policyAutoRetrying, false);
    assert.equal(state.isFixingPolicy, false);
    assert.doesNotMatch(state.genLog.join('\n'), /修正に失敗/);
  });

  test(`${mode} policy-attempt image callback cannot bypass the automatic repair guard`, async () => {
    const { state, bind } = harness({ allowImageQualityRepair: mode !== 'disabled', experimentalEnabled: mode === 'experimental' });
    assert.equal(await bind('generateImageOnce')(true, 'Unapproved changed prompt', {
      policyAttempt: 1, reviewOnly: mode === 'review-only',
    }), false);
    assert.equal(state.finalPrompt, 'Original prompt');
    assert.equal(state.isGeneratingImage, false);
    assert.deepEqual(state.genLog, []);
  });
}

test('enabled QA never starts paid policy repair automatically after refusal', async () => {
  let generations = 0;
  const {state,bind}=harness({
    fixPolicyViolation:()=>assert.fail('automatic policy repair is prohibited'),
    runPolicyAutoRetries:()=>assert.fail('explicit policy action required'),
    generateImageOnce:async(_skip,_prompt,options)=>{
      generations++;
      assert.equal(options.suppressPolicyChoice,false);
      state.lastPolicyErrorRef.current='Safety refusal';
      return false;
    },
  });
  assert.equal(await bind('regenerateImage')(),false);
  assert.equal(generations,1);
  assert.equal(state.finalPrompt,'Original prompt');
  assert.equal(state.policyAutoRetrying,false);
  assert.equal(state.isFixingPolicy,false);
});

for (const valid of [false, true]) {
  test(`${valid ? 'valid' : 'broken'} policy render contract is checked before adopting or sending the revised prompt`, async () => {
    const original = `${buildRenderOptionsContract()}\nOriginal approved scene`;
    const revised = `${buildRenderOptionsContract({ mosaicCopyrightedCharacters: valid })}\nCompliant revised scene`;
    let generations = 0;
    const { state, bind } = harness({
      finalPrompt: original, assertRenderOptions, retryImagePolicyGeneration,
      fixPolicyViolation: async () => ({ success: true, modifiedPrompt: revised }),
      generateImageOnce: async (_skip, prompt) => {
        generations++;
        assert.equal(prompt, revised);
        return true;
      },
    });
    assert.equal(await bind('runPolicyAutoRetries')({ initialPrompt: original, initialPolicyError: 'Safety refusal' }), valid);
    assert.equal(generations, valid ? 1 : 0);
    assert.equal(state.finalPrompt, valid ? revised : original);
    assert.deepEqual(state.policyPromptHistory, valid ? [original, revised] : [original]);
    if (!valid) assert.match(state.genLog.join('\n'), /モザイク／ウオーターマークの設定が指示文と一致しません/);
  });
}

for (const violation of [
  { name: 'dialogue', original: 'Dialogue TEXT (PRINT VALUES ONLY): B1="Valid words"', revised: 'Dialogue TEXT (PRINT VALUES ONLY): B1=""', expected: /吹き出しの本文/ },
  { name: 'ending mode', original: 'SERIOUS DOCUMENTARY INTENT: scene\nREFERENCE-SHEET ART-STYLE LOCK (ABSOLUTE — ALL FOUR PANELS)', revised: 'COMEDY INTENT: changed mode', punchlineType: 'SeriousDocumentary', expected: /シリアス結末と最終プロンプトが一致しません/ },
]) {
  test(`policy repair cannot bypass the shared ${violation.name} validator`, async () => {
    const original = `${buildRenderOptionsContract()}\n${violation.original}`;
    let generations = 0;
    const { state, bind } = harness({
      finalPrompt: original, punchlineType: violation.punchlineType || 'Auto',
      assertRenderOptions, assertPrintableDialogue, assertPromptEndingModeConsistency, retryImagePolicyGeneration,
      fixPolicyViolation: async () => ({ success: true, modifiedPrompt: `${buildRenderOptionsContract()}\n${violation.revised}` }),
      generateImageOnce: async () => { generations++; return true; },
    });
    assert.equal(await bind('runPolicyAutoRetries')({ initialPrompt: original, initialPolicyError: 'Safety refusal' }), false);
    assert.equal(generations, 0);
    assert.equal(state.finalPrompt, original);
    assert.deepEqual(state.policyPromptHistory, [original]);
    assert.match(state.genLog.join('\n'), violation.expected);
  });
}

test('explicit policy repair rejects an invalid proposal without another paid attempt', async () => {
  const original=buildRenderOptionsContract()+'\nApproved scene';
  let repairs=0,generations=0;
  const {state,bind}=harness({finalPrompt:original,assertRenderOptions,retryImagePolicyGeneration,
    fixPolicyViolation:async()=>{repairs++;return {success:true,modifiedPrompt:buildRenderOptionsContract({mosaicCopyrightedCharacters:false})+'\nInvalid scene'};},
    generateImageOnce:async()=>{generations++;return true;},
  });
  assert.equal(await bind('runPolicyAutoRetries')({initialPrompt:original,initialPolicyError:'Safety refusal'}),false);
  assert.equal(repairs,1);
  assert.equal(generations,0);
  assert.equal(state.finalPrompt,original);
  assert.deepEqual(state.policyPromptHistory,[original]);
  assert.match(state.genLog.join('\n'),/モザイク／ウオーターマークの設定/);
});

for (const cancellation of ['obsolete', 'stop']) {
  test(`${cancellation} policy repair cannot generate an image after prompt repair resolves`, async () => {
    const request = deferred();
    const { state, bind } = harness({
      retryImagePolicyGeneration,
      fixPolicyViolation: () => request.promise,
      generateImageOnce: () => assert.fail('cancelled prompt repair must not generate an image'),
    });
    const pending = bind('runPolicyAutoRetries')({ initialPrompt: 'Original prompt', initialPolicyError: 'Safety refusal' });
    assert.equal(state.isFixingPolicy, true);
    if (cancellation === 'obsolete') state.setScenarioFromUser('Replacement scenario');
    else state.qualityRetryAbortRef.current = true;
    request.resolve({ success: true, modifiedPrompt: 'Obsolete revised prompt' });
    assert.equal(await pending, false);
    assert.equal(state.finalPrompt, cancellation === 'obsolete' ? '' : 'Original prompt');
    assert.equal(state.policyAutoRetrying, false);
  });
}

test('invalid STEP2 input leaves the existing generation and run ownership intact', async () => {
  const { state, bind } = harness({ manualTopic: '', isGeneratingImage: true, alert: () => {} });
  await bind('generateScenarioFromNews')();
  assert.equal(state.scenarioRunEpochRef.current, 0);
  assert.equal(state.isGeneratingImage, true);
  assert.equal(state.finalPrompt, 'Original prompt');
});

for (const selectedNative of [false,true]) {
 test('full-auto adopts content-selected mode before STEP3/4, initial native='+selectedNative, async () => {
  const count=selectedNative?4:6, calls=[];
  const generated=Array.from({length:count},(_,i)=>'['+(i+1)+'コマ目]\n状況: 札を動かす。\nA「次です。」').join('\n');
  const {state,bind}=harness({experimentalEnabled:selectedNative,
   generateScenario:async input=>{assert.equal(input.autoSelectPanelCount,true);return {...result,scenario:generated,panelCountDecision:{reason:'必要な行動と判断を順に伝える'}};},
   assemblePrompt:async()=>{calls.push(state.getScenarioMode());return 'new prompt';},
   regenerateImage:async()=>{calls.push(state.getScenarioMode());return true;},
  });
  bind('generateScenarioFromNews');await bind('runFullAuto')();
  const expected=count===4?'four-panel':'experimental-manga';
  assert.deepEqual(calls,[expected,expected]);
  assert.equal(state.experimentalEnabled,!selectedNative);
  assert.equal(state.pageModeRef.current,!selectedNative);
 });
}
for (const fullAuto of [false,true]) {
 test('manual STEP2 cannot opt into content selection, auto flag='+fullAuto,async()=>{
  let input;const {state,bind}=harness({experimentalEnabled:true,
   generateScenario:async value=>{input=value;return result;},
  });
  await bind('generateScenarioFromNews')(undefined,undefined,{autoSelectPanelCount:fullAuto});
  assert.equal(input.autoSelectPanelCount,false);
  assert.equal(state.experimentalEnabled,true);
 });
}
test('Gemini full-auto adopts the selected six-scene mode while preserving the OpenAI setting',async()=>{
 const scenario=Array.from({length:6},(_,i)=>`[${i+1}コマ目]\n状況: 時計を確認する。\n葵「次へ。」`).join('\n');
 const calls=[]; let input;
 const {state,bind}=harness({isOpenAIEngine:false,experimentalEnabled:false,
  generateScenario:async value=>{input=value;return {...result,scenario,panelCountDecision:{selectedCount:6,reason:'反応を別のコマに置く'}};},
  assemblePrompt:async()=>{calls.push(state.getScenarioMode());return 'prompt';},
  regenerateImage:async()=>{calls.push(state.getScenarioMode());return true;},
 });
 bind('generateScenarioFromNews');await bind('runFullAuto')();
 assert.equal(input.autoSelectPanelCount,true);
 assert.equal(input.provider,'gemini');
 assert.deepEqual(calls,['experimental-manga','experimental-manga']);
 assert.equal(state.geminiNativePageMode,true);
 assert.equal(state.experimentalEnabled,false);
});
test('late auto selection cannot replace mode after stop',async()=>{
 const pending=deferred();const {state,bind}=harness({experimentalEnabled:false,
  generateScenario:()=>pending.promise,assemblePrompt:async()=>assert.fail('stale assembly'),
 });
 bind('generateScenarioFromNews');const work=bind('runFullAuto')();await flush();
 bind('stopApiProcessing')();
 pending.resolve({...result,scenario:'obsolete',panelCountDecision:{reason:'obsolete'}});
 await work;assert.equal(state.experimentalEnabled,false);assert.equal(state.pageModeRef.current,false);
});

for (const initialMode of [false,true]) {
  test('automatic mode choice preserves separate histories: '+initialMode, async()=>{
    const nextMode=!initialMode;
    const outgoing=[{img:'previous outgoing image'}];
    const incoming=[{img:'previous incoming image'}];
    const chosenScenario=Array.from({length:nextMode?6:4},(_,i)=>`[${i+1}コマ目]
状況: 必要な出来事を順に描く。
A「次へ。」`).join('\n');
    const {state,bind}=harness({experimentalEnabled:initialMode,generationHistory:outgoing,
      promptAssemblyRunRef:{current:0,pages:{[nextMode?'experimental':'normal']:{generationHistory:incoming}}},
      generateScenario:async()=>({...result,scenario:chosenScenario,panelCountDecision:{reason:'内容を省略せず最小のコマ数で描く'}}),
      assemblePrompt:async()=> 'new prompt',
      regenerateImage:async()=>{assert.deepEqual(state.generationHistory,incoming);assert.deepEqual(state.generationHistoryRef.current,incoming);state.generationHistory=[...state.generationHistory,{img:'new image'}];return true;},
    });
    bind('generateScenarioFromNews');
    await bind('runFullAuto')();
    assert.deepEqual(state.promptAssemblyRunRef.pages[initialMode?'experimental':'normal'].generationHistory,outgoing);
    assert.equal(state.promptAssemblyRunRef.pages[initialMode?'experimental':'normal'].scenario,'Original scenario with enough text for enhancement');
    assert.deepEqual(state.generationHistory,[...incoming,{img:'new image'}]);
    bind('changePageMode')(initialMode);
    assert.deepEqual(state.generationHistory,outgoing);
  });
}

for (const outcome of ['success', 'partial', 'retained', 'short', 'error']) {
  test(`settled enhancement ${outcome} retains lifecycle evidence for open downstream view, including revert`, async () => {
    const pending = deferred();
    const { state, bind } = harness({ enhanceScenarioText: () => pending.promise });
    const original = state.scenario;
    const running = bind('enhanceScenario')();
    assert.equal(state.isEnhancing, true);
    assert.ok(state.enhanceLog);
    if (outcome === 'error') pending.reject(new Error('provider failed'));
    else pending.resolve({ text: outcome === 'short' ? '' : 'Enhanced scenario containing enough complete content',
      validation: { ok: outcome !== 'partial' }, validationWarning: outcome === 'partial',
      fallbackToOriginal: outcome === 'retained' });
    await running;
    assert.equal(state.isEnhancing, false);
    assert.ok(state.enhanceLog, 'every completion including error has stable lifecycle evidence');
    if (['retained', 'short', 'error'].includes(outcome)) assert.equal(state.scenario, original);
    bind('revertScenario')();
    assert.equal(state.scenario, original);
    assert.ok(state.enhanceLog);
  });
}

test('rejected non-comic stays at STEP4, keeps evidence, and resume retries STEP4 instead of a new work',async()=>{
 const photo='data:image/png;base64,unrelated';const valid='data:image/png;base64,prior-comic';const calls=[];
 const {state,bind}=harness({generatedImage:photo,mcpAcceptedImageRef:{current:photo},isFullAutoMode:true,isEndlessMode:true,
  finalPrompt:'Approved complete five-scene manga instructions',
  generationHistory:[{img:photo,selected:true,workflowSource:{promptAssemblyRun:7,finalPrompt:'Approved complete five-scene manga instructions'}},{img:valid,selected:true,workflowSource:{promptAssemblyRun:6,finalPrompt:'old'}}],
  generateScenarioFromNews:async()=>{calls.push('WRONG NEW SCENARIO');return 'new';},assemblePrompt:async()=>{calls.push('WRONG STEP3');return 'new';},
  regenerateImage:async()=>{calls.push(4);return false;}});
 state.promptAssemblyRunRef.completedRun=7;
 const before=[state.scenario,state.finalPrompt,state.manualTopic];
 assert.equal(bind('rejectNonComicOutput')(photo,{nonComicOutput:true,issues:[{type:'story_integrity',reason:'single unrelated photograph'}]}),true);
 assert.equal(state.generatedImage,'');assert.equal(state.mcpAcceptedImageRef.current,'');
 assert.equal(state.isGenerationError,true);assert.equal(state.imageQualityNeedsRepair,false);
 assert.equal(state.isFullAutoMode,false);assert.equal(state.isEndlessMode,false);assert.equal(state.scenarioRunEpochRef.resume.step,4);
 const rejected=state.generationHistory.find(x=>x.img===photo);assert.equal(rejected.qualityPass,false);assert.equal(rejected.selected,false);assert.equal(rejected.workflowSource,null);
 assert.equal(state.generationHistory.find(x=>x.img===valid).selected,true);
 assert.equal(getWorkflowStep({castList:state.castList,scenario:state.scenario,finalPrompt:state.finalPrompt,generatedImage:photo,promptAssemblyRun:7,imageSource:rejected.workflowSource}),4);
 await bind('runFullAuto')({resume:true});assert.deepEqual(calls,[4]);assert.deepEqual([state.scenario,state.finalPrompt,state.manualTopic],before);
});
