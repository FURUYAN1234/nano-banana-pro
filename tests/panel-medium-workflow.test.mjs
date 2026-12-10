import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parse } from '@babel/parser';
import * as references from '../src/lib/openai-image-references.js';
import * as geminiReferences from '../src/lib/gemini-image-references.js';
import { firstPassContactAttachment } from '../src/lib/contact-layout-reference.js';
import { applyOpenAIImageEngineWatermark, resolveOpenAIImageOption } from '../src/lib/openai-image-settings.js';
import { ensureWebPromptTrailingNewline } from '../src/lib/web-prompt-chunks.js';
import { selectPanelMediumStyles } from '../src/lib/panel-medium-reference.js';
import { assertImagePromptBudget } from '../src/lib/image-prompt-budget.js';
import { appendRoomViewNotes } from '../src/lib/room-view.js';
import * as bookPlan from '../src/lib/mcp/book-plan.js';

const workflow = readFileSync(new URL('../src/hooks/useMangaWorkflow.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const step4 = readFileSync(new URL('../src/components/Step4Panel.jsx', import.meta.url), 'utf8');
const nodes = source => {
  const found = [];
  function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (value.type) found.push(value);
    for (const [key, child] of Object.entries(value)) if (!['loc', 'comments', 'tokens'].includes(key)) visit(child);
  }
  visit(parse(source, { sourceType: 'module', plugins: ['jsx'] }));
  return found;
};
const workflowNodes = nodes(workflow);
const calls = name => workflowNodes.filter(node => node.type === 'CallExpression' && node.callee.name === name);
const assetGenerator=workflowNodes.find(node=>node.type==='VariableDeclarator'&&node.id.name==='generateMcpAssets');
const pagePlanners=()=>calls('buildOpenAIReferencePlan').filter(node=>node.start<assetGenerator.start||node.end>assetGenerator.end);
const evaluate = (source, node, context) => vm.runInNewContext(`(${source.slice(node.start, node.end)})`, context);
// Node cannot import Vite's ?inline PNG. Execute the actual exported function
// with its actual asset bytes, applying only that import's data-URL conversion.
const builtin = {};
const builtinUrl = new URL('../src/lib/builtin-panel-medium-reference.js', import.meta.url);
if (existsSync(builtinUrl)) {
  const source = readFileSync(builtinUrl, 'utf8');
  const syntax = nodes(source);
  const importScope={};
  for(const asset of syntax.filter(node=>node.type==='ImportDeclaration'&&node.source.value.endsWith('.png?inline'))){
    const bytes=readFileSync(new URL(asset.source.value.replace(/\?inline$/, ''),builtinUrl));
    importScope[asset.specifiers[0].local.name]=`data:image/png;base64,${bytes.toString('base64')}`;
  }
  const images=syntax.find(node=>node.type==='VariableDeclarator'&&node.id.name==='sampleImages');
  const declaration=syntax.find(node=>node.type==='FunctionDeclaration'&&node.id.name==='getBuiltinPanelMediumReference');
  builtin.getBuiltinPanelMediumReference=evaluate(source,declaration,{
    selectPanelMediumStyles,sampleImages:evaluate(source,images.init,importScope),
  });
}
const callback = (name, context) => {
  const declaration = workflowNodes.find(node => node.type === 'VariableDeclarator' && node.id.name === name);
  assert.ok(declaration, `production callback ${name} exists`);
  return evaluate(workflow, declaration.init, context);
};
const image = text => `data:image/png;base64,${Buffer.from(text).toString('base64')}`;
const scenario = styles => styles.map((style, i) => `[${i + 1}コマ目]\n[EMOTION: ${style}]\n[Camera: 上から]\n状況: 手紙を渡す。\nセリフなし`).join('\n');
const normal = scenario(['NORMAL', 'SKETCH', 'CHIBI_GAG', 'NORMAL']);
const mixed = scenario(['NORMAL', 'POP_ART', 'WATERCOLOR', 'GEKIGA', 'SKETCH', 'CHIBI_GAG']);
function setup(overrides = {}) {
  const plans = [];
  const images = [image('first character'), image('second character')];
  const context = {bookPageContextRef:{current:null},project:{settings:{colorMode:'color'}},
    firstPassContactAttachment, experimentalPrepared:null, showTitle:true,
    ...references, applyOpenAIImageEngineWatermark, resolveOpenAIImageOption, ensureWebPromptTrailingNewline, assertImagePromptBudget, appendRoomViewNotes,
    isExperimentalPage:()=>false, inferImageQualityMode:()=> 'single-image',
    getCurrentPromptProviderFamily:()=> 'chatgpt', PROMPT_PROVIDER_FAMILIES:{CHATGPT:'chatgpt'},
    getBuiltinPanelMediumReference: options => {
      assert.equal(typeof builtin.getBuiltinPanelMediumReference, 'function');
      return builtin.getBuiltinPanelMediumReference(options);
    },
    buildOpenAIReferencePlan: options => {
      const plan = references.buildOpenAIReferencePlan(options); plans.push(plan); return plan;
    },
    scenario: mixed, sourceScenario: mixed, currentScenario: mixed, generationScenario: mixed,
    colorMode: 'color', styleJson: null, punchlineType: 'Auto', activePunchlineType: 'Auto',
    resolvedPunchlineTypeRef: { current: 'Auto' }, isOpenAIEngine: true,
    images, imagesRef: { current: images }, referenceAssets: [], referenceAssetsRef: { current: [] },
    bg360Image: null, bg360Enabled: false, originalCandidate: null, repairSource: null,
    openAIImageQuality: 'sunburst-max', openAIImageSize: '2240x3168',
    referenceEditorError: '', experimentalEnabled: false, inferImageQualityMode: () => 'single-image',
    getCurrentPromptProviderFamily: () => 'chatgpt', PROMPT_PROVIDER_FAMILIES: { CHATGPT: 'chatgpt' },
    progressPhase: '', statCallback: () => {}, ...overrides,
  };
  context.isExperimentalPage = () => context.experimentalEnabled;
  return { context, plans };
}
const guideInputs = plan => plan.imageInputs.filter((_, i) => plan.referenceRoles?.[i] === 'style_reference');

test('OpenAI first-image requests keep the approved text and sheets without a contact drawing',async()=>{
  const sheet='data:image/png;base64,YQ==';
  const frames=[{x:.5,y:0,w:.5,h:1},{x:0,y:0,w:.5,h:1}];
  const link={panel:1,into:2,timing:'same_action',at:.5,part:'右手',contact:'箱'};
  const plan={count:2,layout:'free',composition:{layout:'free',frames,breakouts:[link]}};
  const h=setup({images:[sheet],getBuiltinPanelMediumReference:()=>null,
    experimentalPrepared:{plan,source:{panels:[{},{}]},approvedImagePrompt:'approved'},
    firstPassContactAttachment:()=>assert.fail('OpenAI must skip the contact drawing')});
  const captured=[];
  const halt=new Error('captured initial request');
  h.context.generateImageWithOpenAI=async(prompt,_status,options)=>{
    captured.push({prompt,images:[...options.imageInputs].map(ref=>ref.image_url)});
    throw halt;
  };
  for(const text of ['approved','edited']) {
    await assert.rejects(callback('generateImageCandidate',h.context)(text),err=>err===halt);
  }
  assert.deepEqual(captured,[{prompt:'approved',images:[sheet]},{prompt:'edited',images:[sheet]}]);
});

test('Gemini first-image requests preserve the character sheet without a contact drawing', async () => {
  const sheet = image('character sheet');
  const prepared = {plan:{count:6},prompt:'approved'};
  const halt = new Error('captured Gemini first request');
  const {context} = setup({
    isOpenAIEngine:false, experimentalPrepared:prepared, GEMINI_IMAGE_INPUT_LIMIT:14,
    imagesRef:{current:[sheet]}, bg360EnabledRef:{current:false},
    geminiBackgroundViews:{current:{views:[],cameras:[]}},
    getBuiltinPanelMediumReference:()=>null, additionalGeminiReferences:[],
    ...geminiReferences,
    firstPassContactAttachment:()=>assert.fail('Gemini must skip the contact drawing'),
    generateImageWithImagen:async(prompt,_status,images)=>{
      assert.equal(prompt,'approved');
      assert.deepEqual(images,[sheet]);
      throw halt;
    },
    currentGeminiImageOptions:{},
  });
  context.getGeminiPageReferences = callback('getGeminiPageReferences',context);
  await assert.rejects(callback('generateImageCandidate',context)('approved'),error=>error===halt);
});

test('background coordinates leave the same camera, effects and dialogue in the Web, native and API image prompts',async()=>{
  const layout='RoomLayout: {"id":"stage","anchors":[{"name":"ceiling lamp","center":[0,2,-3]}]}';
  const camera='[Camera: 背後の高所から望遠。次に左手前・床からの超広角アオリ、時計回り25度のダッチアングル。]';
  const acting='状況: 強パースで手が隣のコマに飛び出す。指先は鋭く、後ろの袖にモーションブラー。\n台詞: 「来た！」';
  const script=layout+'\n[1コマ目: 接近]\n'+camera+'\n'+acting+'\nRoomView: {"room":"stage","from":[0,0,0],"at":[0,0,-3],"hfov":110,"rollDeg":25}';
  for (const experimentalEnabled of [true,false]) {
    const h=setup({scenario:script,experimentalEnabled});
    const authored=camera+'\n'+acting;
    const result=callback('prepareFinalPrompt',h.context)(authored);
    assert.ok(result.includes(authored));
    assert.match(result,/P1: "ceiling lamp" right/);
    assert.doesNotMatch(result,/RoomLayout:|RoomView:/);
    assert.equal(callback('prepareWebCopyPrompt',h.context)(result),result);
    const halt=new Error('capture request');
    h.context.generateImageWithOpenAI=async function(prompt){assert.equal(prompt,result);throw halt;};
    await assert.rejects(callback('generateImageCandidate',h.context)(result),e=>e===halt);
  }
});

test('all real planner expressions use the same builtin guide with complete attachment budget', () => {
  const planners = pagePlanners();
  assert.equal(planners.length, 5, 'native budget, ordinary budget, Web copy, API, repair budget');
  const h = setup();
  const plans = planners.map(node => evaluate(workflow, node, h.context));
  assert.ok(plans.every(plan => guideInputs(plan).length === 3));
  assert.ok(plans.every(plan => guideInputs(plan)[0].image_url === guideInputs(plans[0])[0].image_url));
  assert.ok(plans.every(plan => plan.rolePrompt === plans[0].rolePrompt));
  h.context.referencePlan=plans[0];
  h.context.repairReferencePlan=plans[4];
  const budgets = calls('getOpenAIPromptBodyBudget').map(node => evaluate(workflow, node, h.context));
  assert.equal(budgets.length, 3);
  assert.deepEqual(budgets, Array(3).fill(references.getOpenAIPromptBodyBudget(plans[0])));
  assert.equal(budgets[0] + plans[0].rolePrompt.length + 2, 32000);
});

test('each production planner uses its current scenario instead of a stale display scenario', () => {
  const planners = pagePlanners();
  const scenarioNames = ['sourceScenario', 'currentScenario', 'sourceScenario', 'generationScenario', 'generationScenario'];
  for (const [index, name] of scenarioNames.entries()) {
    const h = setup({ scenario: normal, sourceScenario: normal, currentScenario: normal, generationScenario: normal, [name]: mixed });
    const plan = evaluate(workflow, planners[index], h.context);
    assert.equal(guideInputs(plan).length, 3, `${name} determines the current generation's media`);
  }
});

test('all actual call sites retain custom style, source-style lock and ordinary-media exclusions', () => {
  for (const overrides of [{ styleJson: { style_name: '利用者指定', reproduction_prompt: '指定描法' } },
    { punchlineType: 'SeriousDocumentary', activePunchlineType: 'SeriousDocumentary', resolvedPunchlineTypeRef: { current: 'SeriousDocumentary' } },
    { scenario: normal, sourceScenario: normal, currentScenario: normal, generationScenario: normal }]) {
    const h = setup(overrides);
    for (const node of pagePlanners()) {
      const plan = evaluate(workflow, node, h.context);
      assert.equal(guideInputs(plan).length, 0);
      assert.equal(plan.imageInputs.length, 2);
      assert.doesNotMatch(plan.rolePrompt, /STYLE ONLY/);
    }
  }
});

test('repair budget includes the actual source image and the same selected media as repair transport',()=>{
  for(const colorMode of ['color','monochrome']) {
    const originalCandidate={mimeType:'image/png',base64Img:'Yw=='};
    const h=setup({colorMode,originalCandidate,repairSource:originalCandidate});
    const planners=pagePlanners();
    const sent=evaluate(workflow,planners[3],h.context),budget=evaluate(workflow,planners[4],h.context);
    assert.equal(sent.rolePrompt,budget.rolePrompt);
    assert.deepEqual(sent.imageInputs,budget.imageInputs);
    assert.equal(budget.counts.original,1);
    const available=references.getOpenAIPromptBodyBudget(budget);
    assert.equal(references.appendOpenAIReferencePrompt('X'.repeat(available),sent).length,32000);
    assert.throws(()=>references.appendOpenAIReferencePrompt('X'.repeat(available+1),sent));
  }
});

test('actual Web callback and API callback send the same scoped guide without mutating authored prompt', async () => {
  const h = setup();
  const prompt = callback('prepareFinalPrompt', h.context)('Camera: 背後から望遠\nAction: 手紙を差し出す\nDialogue: 「受け取って。」');
  const copied = callback('prepareWebCopyPrompt', h.context)(prompt);
  const stoppedAtTransport = new Error('TEST_TRANSPORT_CAPTURE_NO_IMAGE_GENERATED');
  const sent = [];
  h.context.generateImageWithOpenAI = async (...args) => { sent.push(args); throw stoppedAtTransport; };
  await assert.rejects(callback('generateImageCandidate', h.context)(prompt), error => error === stoppedAtTransport);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], copied);
  assert.equal(sent[0][0].slice(0, prompt.length), prompt);
  assert.deepEqual(sent[0][2].imageInputs, h.plans[0].imageInputs);
  assert.equal(guideInputs(h.plans[0]).length, 3);
  assert.deepEqual([...copied.matchAll(/STYLE ONLY 描法見本 (POP_ART|WATERCOLOR|GEKIGA)/g)].map(m=>m[1]), ['POP_ART','WATERCOLOR','GEKIGA']);
});

test('actual API callback rejects capacity overflow before transport and retains guide with 14 refs plus repair source', async () => {
  const sheets = Array.from({ length: 14 }, (_, i) => image(`sheet ${i}`));
  const source = { mimeType: 'image/png', base64Img: Buffer.from('source page').toString('base64') };
  const stoppedAtTransport = new Error('TEST_TRANSPORT_CAPTURE_NO_IMAGE_GENERATED');
  for (const extra of [false, true]) {
    let sent = null;
    const h = setup({ images: [...sheets, ...(extra ? [image('extra'), image('overflow')] : [])],
      generateImageWithOpenAI: async (...args) => { sent = args; throw stoppedAtTransport; } });
    const pending = callback('generateImageCandidate', h.context)('Camera: overhead', { repair: true, repairSource: source });
    if (extra) { await assert.rejects(pending, /16枚/); assert.equal(sent, null); }
    else { await assert.rejects(pending, error => error === stoppedAtTransport); assert.equal(sent[2].imageInputs.length, 16);
      assert.equal(h.plans[0].referenceRoles.at(-1), 'style_reference'); assert.equal(h.plans[0].referenceRoles[0], 'repair_source'); }
  }
});

test('actual initial-image callback finishes monochrome manga before layout while color and single-image outputs bypass it', async () => {
  for (const [colorMode,qualityMode,expected] of [['color','four-panel',0],['monochrome','four-panel',1],['monochrome','experimental-manga',1],['monochrome','single-image',0]]) {
    let finishes=0;
    const h=setup({colorMode,generationColorMode:colorMode,generationWorkTitle:null,qualityMode,workflowSource:{},metadataSettings:{},referenceContext:{},
      generateImageWithOpenAI:async()=>({base64Img:'YWJj',mimeType:'image/png'}),
      finalizeMonochromeCandidate:async(candidate,mode)=>{assert.equal(mode,'monochrome');finishes++;return {...candidate,base64Img:'ZGVm'};},
      normalizePageCandidate:async candidate=>candidate,formatPageLayoutStatus:()=>'',
    });
    const candidate=await callback('generateImageCandidate',h.context)('image prompt');
    assert.equal(finishes,expected,JSON.stringify({colorMode,qualityMode}));
    assert.equal(candidate.base64Img,expected?'ZGVm':'YWJj');
  }
});

test('App passes the selected guide to Web export without displaying an unsolicited portrait preview', () => {
  const appNodes = nodes(app);
  const panel = appNodes.find(node => node.type === 'JSXOpeningElement' && node.name.name === 'Step4Panel');
  const prop = panel.attributes.find(node => node.name?.name === 'mediumReference');
  assert.ok(prop?.value?.expression, 'Step4 receives the authoritative selected guide');
  const h = setup({ isOpenAIImageMode: true, enableChatGPTMode: true });
  const selected = evaluate(app, prop.value.expression, h.context);
  assert.ok(selected?.every(sample=>sample.imageUrl));
  const elements = nodes(step4).filter(node => node.type === 'JSXOpeningElement');
  const anchor = elements.find(node => node.name.name === 'a' && node.attributes.some(attr => attr.name?.name === 'download' && attr.value?.expression?.type === 'TemplateLiteral' && attr.value.expression.quasis[0].value.raw === 'nano-panel-'));
  const preview = elements.find(node => node.name.name === 'img' && node.attributes.some(attr => attr.name?.name === 'alt' && attr.value?.value === 'コマの描法見本'));
  assert.ok(anchor, 'existing export area provides the exact guide file');
  assert.equal(preview, undefined, 'Web instructions must not insert the bundled portrait image into STEP4');
  for (const [element, attribute] of [[anchor, 'href']]) {
    const expression = element.attributes.find(attr => attr.name?.name === attribute)?.value?.expression;
    assert.ok(expression);
    assert.equal(evaluate(step4, expression, { imageUrl: selected[0].imageUrl }), selected[0].imageUrl);
  }
  for (const overrides of [{ styleJson: { style_name: '固定' } }, { scenario: normal }]) {
    assert.equal(evaluate(app, prop.value.expression, setup({ isOpenAIImageMode: true, enableChatGPTMode: true, ...overrides }).context), null);
  }
  const syntax = nodes(step4);
  const provider = syntax.find(node => node.type === 'VariableDeclarator' && node.id.name === 'isChatGPTWebGuide');
  const exportGuard = syntax.find(node => node.type === 'LogicalExpression' && node.operator === '&&'
    && node.right.start <= anchor.start && node.right.end >= anchor.end
    && step4.slice(node.left.start, node.left.end).includes('isChatGPTWebGuide'));
  assert.ok(exportGuard, 'guide download is inside the existing ChatGPT export guard');
  for (const [isOpenAIImageMode, enableChatGPTMode, expected] of [[false, false, false], [false, true, true], [true, false, true]]) {
    const isChatGPTWebGuide = evaluate(step4, provider.init, { isOpenAIImageMode, enableChatGPTMode });
    assert.equal(Boolean(evaluate(step4, exportGuard.left, { isChatGPTWebGuide, finalPrompt: 'ready' })), expected);
    assert.equal(Boolean(evaluate(step4, exportGuard.left, { isChatGPTWebGuide, finalPrompt: '' })), false);
  }
});


test('all actual planners and App pass the selected guide for native monochrome without changing material ownership',()=>{
 const h=setup({colorMode:'monochrome'});
 for(const node of pagePlanners()){
  const plan=evaluate(workflow,node,h.context);
  assert.equal(guideInputs(plan).length,3);
  assert.equal(plan.imageInputs.length,5);
  assert.deepEqual(plan.referenceRoles,['character_reference','character_reference','style_reference','style_reference','style_reference']);
  const role=plan.rolePrompt.split('\n').find(line=>line.startsWith('Image 3:'));
  assert.match(role,/STYLE ONLY/);assert.match(plan.rolePrompt,/描法見本の共通条件.*紙白/);assert.doesNotMatch(role,/MATERIAL M|pigment washes|painted edges/);
 }
 const panel=nodes(app).find(node=>node.type==='JSXOpeningElement'&&node.name.name==='Step4Panel');
 const prop=panel.attributes.find(node=>node.name?.name==='mediumReference');
 const selected=evaluate(app,prop.value.expression,h.context);
 assert.deepEqual([...selected].map(sample=>sample.style),['POP_ART','WATERCOLOR','GEKIGA']);
 assert.ok(selected.every(sample=>sample.imageUrl.startsWith('data:image/png;base64,')));
});

test('new original-asset planner is separate from page references and does not inherit page media or identity sheets',()=>{
 const asset=calls('buildOpenAIReferencePlan').find(node=>node.start>=assetGenerator.start&&node.end<=assetGenerator.end);assert.ok(asset);
 const plan=evaluate(workflow,asset,setup().context);assert.equal(plan.imageInputs.length,0);assert.equal(pagePlanners().length,5);assert.equal(calls('buildOpenAIReferencePlan').length,6);
});

test('individual, prop, background and explicitly grouped asset specifications reach both providers in isolation', async () => {
  const cast = [
    { id: 'lantern', name: 'Lamp', description: 'Three bronze ribs and a blue glass eye.' },
    { id: 'collector', name: 'Reed', description: 'Copper curls and an indigo coat.' },
  ];
  const specs = [
    { id: 'lantern', role: 'character_sheet', description: 'Only the small living lantern, seen from two angles.' },
    { id: 'case', role: 'prop', description: 'A white case with a brass latch.' },
    { id: 'hall', role: 'background', description: 'An empty vaulted hall of white tile.' },
    { id: 'pair', role: 'character_sheet', description: 'Lamp and Reed together, side by side to compare their heights.' },
  ];
  for (const engine of ['openai', 'gemini']) {
    const prompts = [];
    const generate = async prompt => { prompts.push(prompt); return { base64Img: 'aW1n' }; };
    const project = { settings: {engine}, assetSpecs: specs, castBible: 'UNRELATED_CAST_TEXT: Reed, Lamp and their neighbors.',
      plan: {outline: {cast}, detail: {castBible:'UNRELATED_DETAIL_CAST_TEXT'}} };
    const run = evaluate(workflow, assetGenerator.init, {
      ...setup().context, apiKey: 'fixture', isApiProcessing: false, effectiveEngine: engine, isOpenAIEngine: engine === 'openai',
      buildBookAssetPrompt: bookPlan.buildBookAssetPrompt, assertImagePromptBudget, openAIImageQuality: 'low', openAIImageSize: 'auto',
      generateImageWithOpenAI: generate, generateImageWithImagen: generate, getApiWorkSignal: () => ({aborted:false}),
      beginApiWork() {}, setIsGeneratingImage() {}, setMcpGeneratedAssets() {}, setGenLog() {},
    });
    await run(project, {onAsset: async () => {}});
    assert.equal(prompts.length, specs.length);
    prompts.forEach((prompt, index) => { assert.ok(prompt.includes(specs[index].description)); assert.doesNotMatch(prompt, /UNRELATED_|SHARED CAST DATA/); });
    assert.match(prompts[0], /Three bronze ribs/);
    for (const prompt of prompts.slice(0, 3)) assert.doesNotMatch(prompt, /Reed|Copper curls/);
    for (const prompt of prompts.slice(1, 3)) assert.doesNotMatch(prompt, /Lamp|bronze ribs/);
    assert.match(prompts[3], /Lamp and Reed together/);
    assert.doesNotMatch(prompts[3], /SAME person/);
  }
});
