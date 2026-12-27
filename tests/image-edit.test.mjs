import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { buildImageEditRequest, IMAGE_EDIT_INSTRUCTION_MAX_CHARS } from '../src/lib/image-edit.js';
import { OPENAI_IMAGE_PROMPT_MAX_CHARS } from '../src/lib/image-prompt-budget.js';
import { formatPageLayoutStatus } from '../src/lib/manga-page-layout.js';
import { beginApiWork } from '../src/lib/api-work-cancellation.js';
import { readRenderOptions, buildRenderOptionsContract } from '../src/lib/render-options.js';

const workflow = readFileSync(new URL('../src/hooks/useMangaWorkflow.js', import.meta.url), 'utf8');
const source = 'data:image/png;base64,c291cmNl';
test('an optional second image stays in role order for both providers, with a bounded instruction',()=>{
  const referenceImage='data:image/webp;base64,dGVzdA==';
  const req=buildImageEditRequest(source,'胸のマークだけ変更',{referenceImage});
  assert.deepEqual(req.referenceImages,[source,referenceImage]);
  assert.deepEqual(req.imageInputs.map(i=>i.image_url),req.referenceImages);
  assert.match(req.prompt,/Image 2 is a visual reference ONLY/);
  assert.throws(()=>buildImageEditRequest(source,'変更',{referenceImage:'https://example.invalid/in.jpg'}),/参考画像/);
  assert.throws(()=>buildImageEditRequest(source,'a'.repeat(IMAGE_EDIT_INSTRUCTION_MAX_CHARS),{referenceImage}),/上限|長|文字/);
});
test('monochrome whole-page edits retain the source drawing medium and enforce the real prompt budget', () => {
  const instruction='看板の文字だけ確認中に直す。';
  const mono=buildImageEditRequest(source,instruction,{colorMode:'monochrome'});
  assert.match(mono.prompt,/middle shadows=screentone; deepest shadows=solid black/);
  assert.match(mono.prompt,/Never substitute flat-gray paint/);
  assert.match(mono.prompt,/SCREENED SKIN BASE:.*(?:keep base in light|light keeps base)/);
  assert.ok(mono.prompt.includes(instruction));
  assert.equal(buildImageEditRequest(source,instruction,{colorMode:'color'}).prompt,buildImageEditRequest(source,instruction).prompt);
  assert.throws(()=>buildImageEditRequest(source,'あ'.repeat(IMAGE_EDIT_INSTRUCTION_MAX_CHARS),{colorMode:'monochrome'}),/上限|長|文字/);
  assert.throws(()=>buildImageEditRequest(source,instruction,{colorMode:'unknown'}),/カラー|白黒/);
});

test('edit budget reserves the fixed instructions and rejects one character over the API limit', () => {
  const instruction = 'あ'.repeat(IMAGE_EDIT_INSTRUCTION_MAX_CHARS);
  assert.equal(buildImageEditRequest(source, instruction).prompt.length, OPENAI_IMAGE_PROMPT_MAX_CHARS);
  assert.throws(() => buildImageEditRequest(source, instruction + 'い'), /上限|長|文字/);
});

test('edit request carries the source image and latest instruction without old scenario locks', () => {
  const request = buildImageEditRequest(source, '  台詞を「また明日！」に変更  ');
  assert.deepEqual(request.imageInputs, [{ image_url: source }]);
  assert.deepEqual(request.referenceImages, [source]);
  assert.ok(request.prompt.endsWith('台詞を「また明日！」に変更'));
  assert.match(request.prompt, /user instruction takes priority/i);
  assert.throws(() => buildImageEditRequest('', '修正'), /画像データ/);
  assert.throws(() => buildImageEditRequest(source, ' '), /入力/);
  assert.throws(() => buildImageEditRequest(source, 'x'.repeat(40000)), /上限|長|文字/);
});

test('a requested face repair preserves the shot and acting while rebuilding connected head geometry', () => {
  const prompt = buildImageEditRequest(source, '2コマ目右の人物の顔崩れだけ修正。').prompt;
  assert.match(prompt, /LOCAL ANATOMY REPAIR/);
  assert.match(prompt, /cranium, face, ear, jaw and neck/);
  assert.match(prompt, /head turn, gaze, expression/);
  assert.match(prompt, /perspective, foreshortening/);
  assert.match(prompt, /focus\/blur and linework/);
  assert.match(prompt, /only when requested/);
  assert.ok(prompt.endsWith('2コマ目右の人物の顔崩れだけ修正。'));
  const transformation = buildImageEditRequest(source, '顔を意図的な異形へ変える').prompt;
  assert.match(transformation, /user instruction takes priority/);
  assert.ok(transformation.endsWith('顔を意図的な異形へ変える'));
});

function setup(overrides = {}) {
  let displayed = source;
  let history = [{ id: 1, img: source }];
  let busy = false;
  const calls = [];
  const normalizations = [];
  const monoFinishes = [];
  const saves = [];
  const context = { experimentalEnabled:false,
    beginApiWork,
    readRenderOptions, finalPrompt: '', scenario: '', bookPageContextRef: { current: null },
    generatedImage: source, generationHistory: history, isGeneratingImage: false,
    isSearching: false, isAssembling: false, isEnhancing: false, isFullAutoMode: false,
    isFixingPolicy: false, isAnalyzing: false, is360CameraWorking: false,
    imageEditRunRef: { current: null }, scenarioRunEpochRef: { current: 1 }, stagePlanningRef: { current: false },
    isOpenAIEngine: true, colorMode: 'color', openAIImageQuality: 'high', openAIImageSize: '1024x1536',
    geminiImageOptions: {imageSize:'2K',aspectRatio:'3:4',thinkingLevel:'medium'},
    formatPageLayoutStatus,
    autoSaveFinalImage: async (item, isCurrent) => { if (!isCurrent()) return false; saves.push(item); return true; },
    buildImageEditRequest: (image, instruction) => {
      if (!image || !instruction.trim()) throw new Error('invalid input');
      return { prompt: instruction.trim(), imageInputs: [{ image_url: image }], referenceImages: [image] };
    },
    generateImageWithOpenAI: (...args) => new Promise((resolve, reject) => calls.push({ args, resolve, reject })),
    generateImageWithImagen: (...args) => new Promise((resolve, reject) => calls.push({ args, resolve, reject })),
    finalizeMonochromeCandidate: async (candidate, mode) => { monoFinishes.push(mode); return candidate; },
    normalizeGeminiMangaPageCandidate: async candidate => ({...candidate,pageLayout:{applied:true,layout:{width:794,height:1123}}}),
    normalizePageCandidate: async candidate => {
      normalizations.push(candidate);
      return {
        ...candidate,
        base64Img: 'bm9ybWFsaXplZA==',
        mimeType: 'image/png',
        originalImage: `data:${candidate.mimeType};base64,${candidate.base64Img}`,
        pageLayout: { applied: true, mode: 'normalized', layout: { width: 848, height: 1200 } },
      };
    },
    setIsGeneratingImage: v => { busy = v; }, setIsGenerationError: () => {},
    setGeneratedImage: v => { displayed = v; }, setIsFallbackUsed: () => {},
    setImageQualityNeedsRepair: () => {}, setOpenAIImageVerificationWarning: () => {},
    setGenLog: () => {}, showStatus: () => {}, translateApiError: e => e.message,
    setGenerationHistory: update => { history = update(history); },
    addGenerationHistoryItem: (items, item) => [item, ...items].slice(0, 10),
    Date, setInterval: () => 1, clearInterval: () => {},
    ...overrides,
  };
  context.isExperimentalPage = () => context.experimentalEnabled;
  const start = workflow.indexOf('const editGeneratedImage =');
  assert.notEqual(start, -1, 'manual edit handler must exist');
  const end = workflow.indexOf('// --- Step 4: Image Generation ---', start);
  vm.runInNewContext(workflow.slice(start, end) + '\nglobalThis.edit = editGeneratedImage;', context);
  return { context, calls, normalizations, monoFinishes, saves, state: () => ({ displayed, history, busy }) };
}

test('whole edit preserves the displayed page count and monochrome mode across a different current mode', async () => {
  const h=setup();
  h.state().history[0].metadataContext={settings:{panel_count:6,color_mode:'monochrome',outside_panel_pixels_unchanged:true}};
  const pending=h.context.edit('文字だけ変更');
  h.calls[0].resolve({base64Img:'ZWRpdA==',mimeType:'image/png',usedModel:'gpt-test'});
  assert.equal(await pending,true);
  assert.equal(h.normalizations.length,0,'a six-panel source must not enter four-panel normalization');
  assert.deepEqual(h.monoFinishes,['monochrome'],'finish follows the source image mode, not the current selector');
  const settings=h.state().history[0].metadataContext.settings;
  assert.equal(settings.panel_count,6);
  assert.equal(settings.color_mode,'monochrome');
  assert.equal(settings.outside_panel_pixels_unchanged,undefined,'whole edits must not inherit a panel-only pixel guarantee');
});

for (const sourceMode of [undefined, 'monochrome']) {
  test(`Gemini edits a six-panel ${sourceMode ?? 'legacy'} page with its source mode and native layout`, async () => {
    const h = setup({ isOpenAIEngine: false, buildImageEditRequest });
    const colorMode = sourceMode ?? 'color';
    h.state().history[0].metadataContext = {
      settings: { panel_count: 6, page_kind: 'experimental-manga', color_mode: sourceMode },
    };
    const pending = h.context.edit('文字だけ変更');
    assert.equal(h.calls.length, 1);
    assert.deepEqual({...h.calls[0].args[3]}, {imageSize:'2K',aspectRatio:'3:4',thinkingLevel:'medium',colorMode});
    assert.deepEqual(h.calls[0].args[2],[source]);
    assert.equal(/SCREENED SKIN BASE/.test(h.calls[0].args[0]),sourceMode==='monochrome');
    const imageRequest={requestedModel:'gemini-nano-banana-3',imageSize:'2K',aspectRatio:'3:4',thinkingLevel:'medium'};
    h.calls[0].resolve({base64Img:'ZWRpdA==',mimeType:'image/png',usedModel:'gemini-nano-banana-3',imageRequest});
    assert.equal(await pending, true);
    assert.equal(h.normalizations.length, 0);
    assert.deepEqual(h.monoFinishes,sourceMode==='monochrome' ? ['monochrome'] : []);
    assert.deepEqual(h.state().history[0].pageLayout.layout, {width:794,height:1123});
    const settings=h.state().history[0].metadataContext.settings;
    assert.deepEqual(settings.gemini_image_request,imageRequest);
    assert.equal(settings.panel_count, 6);
    assert.equal(settings.color_mode,colorMode);
    assert.notEqual(h.state().displayed, source);
  });
}

test('manual edit sends the displayed image once and retains its history', async () => {
  const h = setup();
  const pending = h.context.edit('帽子の色を変更');
  assert.equal(h.state().busy, true);
  assert.equal(await h.context.edit('duplicate'), false);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].args[2].imageInputs[0].image_url, source);
  h.calls[0].resolve({ base64Img: 'ZWRpdA==', mimeType: 'image/png', usedModel: 'gpt-test' });
  assert.equal(await pending, true);
  assert.equal(h.normalizations.length, 1);
  assert.equal(h.normalizations[0].base64Img, 'ZWRpdA==');
  assert.equal(h.state().displayed, 'data:image/png;base64,bm9ybWFsaXplZA==');
  assert.equal(h.state().history[1].img, source);
  assert.equal(h.state().history[0].originalImage, 'data:image/png;base64,ZWRpdA==');
  assert.equal(h.state().history[0].pageLayout.applied, true);
  assert.equal(h.state().history[0].qualityPass, false);
  assert.equal(h.saves.length, 1);
  assert.equal(h.saves[0], h.state().history[0]);
  assert.equal(h.state().busy, false);
  assert.deepEqual(h.monoFinishes,[],'color must bypass monochrome pixel processing');
});

test('whole edit normalization follows the source title option rather than the current prompt', async () => {
  const h = setup({ finalPrompt: buildRenderOptionsContract({ showTitle: true }) });
  h.state().history[0].metadataContext = { finalPrompt: buildRenderOptionsContract({ showTitle: false }) };
  const pending = h.context.edit('小物だけ修正');
  h.calls[0].resolve({ base64Img: 'ZWRpdA==', mimeType: 'image/png', usedModel: 'gpt-test' });
  assert.equal(await pending, true);
  assert.equal(h.normalizations[0].renderOptions.showTitle, false);
});

test('a whole-page image edit keeps the saved source scenario, or the current approved book scenario', async () => {
  const cases = [
    { sourceScenario: '画像生成時の台本', context: { scenario: '別の表示中の台本' }, expected: '画像生成時の台本' },
    { sourceScenario: '', context: { scenario: '現在の書籍ページ台本', bookPageContextRef: { current: { pageId: 'p1' } } }, expected: '現在の書籍ページ台本' },
    { sourceScenario: '', context: { scenario: '別の表示中の台本' }, expected: '' },
  ];
  for (const {sourceScenario,context,expected} of cases) {
    const h = setup(context);
    h.state().history[0].metadataContext = { scenario: sourceScenario };
    const pending = h.context.edit('画像内の誤字だけ修正');
    h.calls[0].resolve({base64Img:'ZWRpdA==',mimeType:'image/png',usedModel:'gpt-test'});
    assert.equal(await pending,true);
    assert.equal(h.saves[0].metadataContext.scenario,expected);
    assert.equal(h.saves[0].metadataContext.settings.quality_review,'not_run');
  }
});

test('Gemini receives the same source image and failure keeps the image and history', async () => {
  const h = setup({ isOpenAIEngine: false });
  const pending = h.context.edit('表情を変える');
  assert.equal(h.calls[0].args[2][0], source);
  h.calls[0].reject(new Error('HTTP 429'));
  assert.equal(await pending, false);
  assert.equal(h.state().displayed, source);
  assert.equal(h.state().history.length, 1);
  assert.equal(h.saves.length, 0);
  assert.equal(h.state().busy, false);
});

test('stale edit cannot publish after scenario reset', async () => {
  const h = setup();
  const pending = h.context.edit('変更');
  h.context.scenarioRunEpochRef.current++;
  h.calls[0].resolve({ base64Img: 'ZWRpdA==', mimeType: 'image/png' });
  assert.equal(await pending, false);
  assert.equal(h.state().displayed, source);
  assert.equal(h.state().history.length, 1);
});

test('missing image, blank instruction and active generation never call a provider', async () => {
  for (const overrides of [{ generatedImage: '' }, { isGeneratingImage: true }, { isFullAutoMode: true }]) {
    const h = setup(overrides);
    assert.equal(await h.context.edit('修正'), false);
    assert.equal(h.calls.length, 0);
  }
  const h = setup();
  assert.equal(await h.context.edit('  '), false);
  assert.equal(h.calls.length, 0);
});
