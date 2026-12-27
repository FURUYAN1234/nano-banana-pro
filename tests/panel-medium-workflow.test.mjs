import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createServer } from 'vite';
import { encode } from 'fast-png';
import { getImageContentHash } from '../src/lib/generated-image-metadata.js';
import { parse } from '@babel/parser';
import * as references from '../src/lib/openai-image-references.js';
import * as geminiReferences from '../src/lib/gemini-image-references.js';
import { firstPassContactAttachment } from '../src/lib/contact-layout-reference.js';
import { applyOpenAIImageEngineWatermark, resolveOpenAIImageOption } from '../src/lib/openai-image-settings.js';
import { ensureWebPromptTrailingNewline } from '../src/lib/web-prompt-chunks.js';
import { selectPanelMediumStyles } from '../src/lib/panel-medium-reference.js';
import { assertImagePromptBudget, normalizeImagePromptForMultipart, OPENAI_IMAGE_PROMPT_MAX_CHARS } from '../src/lib/image-prompt-budget.js';
import { GEMINI_IMAGE_INPUT_LIMIT, OPENAI_IMAGE_INPUT_LIMIT } from '../src/lib/image-input-budget.js';
import { prepareMangaBackgroundReferenceAsync } from '../src/lib/manga-background-reference.js';
import { readMangaBackgroundMode, setMangaBackgroundMode } from '../src/lib/render-options.js';
import { readInkFinish, setInkFinish } from '../src/lib/ink-finish.js';
import { applyMonochromeMangaPrintFinish, applyReferencedColorMangaInk, NORMAL_COLOR_G_PEN } from '../src/lib/manga-render-mode.js';
import { hasCharacterReferenceImages } from '../src/lib/reference-assets.js';
import { buildImageQualityRepairPrompt } from '../src/lib/image-quality-failsafe.js';
import { applyMangaActionBalance } from '../src/lib/manga-action-balance.js';
import { appendRoomViewNotes } from '../src/lib/room-view.js';
import * as bookPlan from '../src/lib/mcp/book-plan.js';

let server, prepareOpenAIMangaImagePrompt;
before(async()=>{
  server=await createServer({configFile:false,envFile:false,appType:'custom',logLevel:'silent',server:{middlewareMode:true,watch:null}});
  ({prepareOpenAIMangaImagePrompt}=await server.ssrLoadModule('/src/lib/openai-manga-prompt-transport.js'));
});
after(async()=>{await server?.close();});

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
    setDrawingPaperLine,drawingPaper:{profile:'original'},paperError:'',
    finalPrompt:'', readMangaBackgroundMode, setMangaBackgroundMode, readInkFinish, setInkFinish, normalizeImagePromptForMultipart,
    prepareOpenAIMangaImagePrompt, applyMonochromeMangaPrintFinish, applyReferencedColorMangaInk, applyMangaActionBalance, hasCharacterReferenceImages,
    OPENAI_IMAGE_PROMPT_MAX_CHARS, qualityMode:'four-panel', TextEncoder, recordDiagnostic:()=>{},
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
    colorMode: 'color', generationColorMode:'color', styleJson: null, punchlineType: 'Auto', activePunchlineType: 'Auto',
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

test('both production API callbacks append a local stage only in a free numbered slot on the initial manga request',async()=>{
  const width=20, height=44;
  const bytes=encode({width,height,channels:1,data:new Uint8Array(width*height).fill(190)});
  const guide=`data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
  const stage={rooms:[{id:'studio',anchors:[{name:'bench',center:[0,.5,0],size:[1,1,1]}]}],
    shots:[2,3].map(num=>({num,view:{room:'studio',from:[num-2,2,4],at:[0,1,0],hfov:35,rollDeg:25}}))};
  const stageSheet={dataUrl:guide,room:'studio',panels:[2,3],width,height,
    frames:[{num:2,x:0,y:0,width:20,height:20},{num:3,x:0,y:24,width:20,height:20}]};
  const sheet=image('character sheet');
  const prompt='Camera: 左上から望遠、ダッチ25度。\nAction: 片腕が隣の枠を越え、袖だけブラー。\nDialogue: 「あぶない！」';
  for (const isOpenAIEngine of [false,true]) {
    const capacity=isOpenAIEngine?OPENAI_IMAGE_INPUT_LIMIT:GEMINI_IMAGE_INPUT_LIMIT;
    for (const mode of ['stage','full','near-limit','stale','single-image','repair']) {
      if (mode==='near-limit'&&!isOpenAIEngine) continue;
      const submitted=mode==='near-limit'?prompt.padEnd(OPENAI_IMAGE_PROMPT_MAX_CHARS,'X'):prompt;
      const images=mode==='full'?Array.from({length:capacity},(_,index)=>image(`approved material ${index}`)):[sheet];
      const repairSource=mode==='repair'?{base64Img:'cmVwYWly',mimeType:'image/png'}:null;
      const expectedStage=mode==='stage';
      let rendered=0, actualPrompt, actualImages;
      const progress=[],logs=[];
      let transportPreviz;
      const capture=async(text,inputs)=>{
        transportPreviz=progress.at(-1);
        actualPrompt=text;
        actualImages=Array.from(inputs);
        return {base64Img:'YWJj',mimeType:'image/png'};
      };
      const {context}=setup({
        isOpenAIEngine,images,getBuiltinPanelMediumReference:()=>null,statCallback:line=>logs.push(line),
        qualityMode:mode==='single-image'?'single-image':'experimental-manga',
        OPENAI_IMAGE_PROMPT_MAX_CHARS,OPENAI_IMAGE_INPUT_LIMIT,GEMINI_IMAGE_INPUT_LIMIT,getImageContentHash,
        prepareMangaBackgroundReferenceAsync:(read,count,limit,options)=>prepareMangaBackgroundReferenceAsync(read,count,limit,{
          ...options,render:async(plan,{onProgress})=>{
            assert.equal(plan,stage);rendered++;
            onProgress({completed:1,total:2});
            return stageSheet;
          },
        }),
        buildGeminiImageApiPrompt:geminiReferences.buildGeminiImageApiPrompt,
        getGeminiPageReferences:(_text,{repairSource:source})=>geminiReferences.buildGeminiPageReferences({
          characterImages:images,repairSource:source?`data:${source.mimeType};base64,${source.base64Img}`:null,
        }),
        additionalGeminiReferences:[],currentGeminiImageOptions:{},
        generationWorkTitle:null,workflowSource:{},metadataSettings:{},referenceContext:{},
        inspectImageDimensions:async()=>({width:2,height:3}),readRenderOptions:()=>({}),geminiCoverBleed:null,
        normalizeGeminiMangaPageCandidate:async candidate=>({...candidate,pageLayout:{}}),formatPageLayoutStatus:()=>'',
        generateImageWithOpenAI:(text,_log,options)=>capture(text,options.imageInputs.map(input=>input.image_url)),
        generateImageWithImagen:(text,_log,inputs)=>capture(text,inputs),
      });
      const candidate=await callback('generateImageCandidate',context)(submitted,{
        repair:mode==='repair',repairSource,readBackgroundStage:()=>mode==='stale'?null:stage,
        onBackgroundProgress:value=>progress.push(value),
      });
      assert.ok(actualPrompt.includes(submitted));
      assert.equal(progress.at(-1),transportPreviz,'the API response keeps the submitted preview visible through decoding');
      assert.ok(!progress.filter(entry=>entry?.state==='preparing').some(entry=>entry.dataUrl));
      assert.deepEqual(actualImages.filter(value=>images.includes(value)),images);
      assert.equal(candidate.metadataContext.finalPrompt,actualPrompt);
      assert.deepEqual(Array.from(candidate.metadataContext.inputImages,entry=>entry.dataUrl),actualImages);
      if (expectedStage) {
        assert.equal(actualImages.at(-1),guide);
        assert.equal(transportPreviz.state,'attached');
        assert.equal(transportPreviz.dataUrl,actualImages.at(-1));
        assert.deepEqual(transportPreviz.panels.map(panel=>panel.num),[2,3]);
        assert.ok(progress.some(value=>value?.state==='preparing' && value.completed===1));
        assert.deepEqual(logs.filter(line=>line.startsWith('[プレビズ]')), [
          '[プレビズ] 背景プレビズの作成を開始しました。','[プレビズ] 2コマを作成。使用コマ 2・3',
        ]);
        const {role,previz}=candidate.metadataContext.inputImages.at(-1);
        assert.equal(role,'background_3d_reference');
        assert.equal(previz.image.sha256,await getImageContentHash(guide));
        assert.deepEqual(previz.panels.map(panel=>panel.num),[2,3]);
        assert.match(actualPrompt,/same camera, horizon and vanishing points for characters and setting; match perspective and ground contact/);
        assert.match(actualPrompt,/Image 2: 3D background positions\/depth only; top to bottom P2, P3.*Script camera, composition, action, blur and frame crossings prevail/);
      } else {
        assert.equal(transportPreviz,null);
        assert.ok(!progress.some(value=>value?.state==='attached'));
        if (mode==='near-limit') assert.deepEqual(logs.filter(line=>line.startsWith('[プレビズ]')), [
          '[プレビズ] 背景プレビズの作成を開始しました。','[プレビズ] 2コマを作成。今回は添付しません。',
        ]);
        else {
          assert.ok(!progress.some(value=>value?.state==='preparing'));
          assert.ok(!logs.some(line=>line.startsWith('[プレビズ]')));
        }
        assert.ok(!actualImages.includes(guide));
        assert.doesNotMatch(actualPrompt,/3D background positions/);
      }
      assert.equal(rendered,expectedStage||mode==='near-limit'?1:0,`${isOpenAIEngine} ${mode}`);
    }
  }
});

test('actual API callbacks preserve the approved monochrome page and add one shared print finish', async()=>{
  const prompt='[ MONOCHROME THREE-TONE MANUSCRIPT LOCK ]\nCamera: 左後方の高所から望遠、ダッチ18度。\nAction: 左脚は枠越え。動く上着の輪郭だけをブラー。\nDialogue: 「いくよ！」';
  const approved=applyMonochromeMangaPrintFinish(prompt);
  assert.notEqual(approved,prompt);
  for(const isOpenAIEngine of [false,true]) for(const qualityMode of ['four-panel','experimental-manga','single-image']){
    const halt=new Error('captured image transport');
    const capture=async actual=>{assert.equal(actual,qualityMode==='single-image'?prompt:approved);throw halt;};
    const {context}=setup({isOpenAIEngine,qualityMode,colorMode:'monochrome',generationColorMode:'monochrome',
      getGeminiPageReferences:()=>({referenceImages:[]}),additionalGeminiReferences:[],currentGeminiImageOptions:{},
      generateImageWithOpenAI:capture,generateImageWithImagen:capture});
    await assert.rejects(callback('generateImageCandidate',context)(prompt),error=>error===halt);
  }
});

test('both real send callbacks keep action balance after the provider-specific preparation without changing Web copy',async()=>{
  const action='一歩踏み込み、先へ駆け出す。';
  const actions=['札を置く。',action,'静かな会話。','室内で待つ。'];
  const generationScenario=actions.map((text,i)=>`[${i+1}コマ目]\n状況: ${text}\nナギ「大丈夫！」`).join('\n');
  const halt=new Error('captured drawing transport');
  for(const isOpenAIEngine of [true,false])for(const qualityMode of ['four-panel','experimental-manga']){
    const native=qualityMode==='experimental-manga';
    const frames=actions.map((text,i)=>native
      ? `[PAGE FRAME P${i+1} | FULL WIDTH]\nCamera: アオリ; Style: NORMAL; Action: ${text}\nDialogue: 「発話${i+1}」\n[END PAGE FRAME P${i+1}]`
      : `## Panel ${i+1}\nCamera: アオリ\nAction (visual only): ${text}\nDialogue: 「発話${i+1}」`);
    const prompt=`[MANGA BACKGROUND: AUTO] Optional scenery.\n${'色や配置を固定。'.repeat(950)}\n${frames.join('\n')}`;
    const capture=async text=>{
      assert.match(text,/^ACTION BALANCE（非印字）: 描き文字可=P2; 絵のみ=なし。/m);
      for(const frame of frames)assert.ok(text.includes(frame));
      throw halt;
    };
    const {context}=setup({isOpenAIEngine,qualityMode,generationScenario,
      additionalGeminiReferences:[],currentGeminiImageOptions:{},getGeminiPageReferences:()=>({referenceImages:[]}),
      generateImageWithOpenAI:capture,generateImageWithImagen:capture});
    assert.equal(callback('prepareWebCopyPrompt',context)(prompt),prompt);
    await assert.rejects(callback('generateImageCandidate',context)(prompt),error=>error===halt);
  }
});

test('actual API callbacks reinforce pressure ink only for the compiled Normal color recipe with character sheets',async()=>{
  const normal=`FRAME MEDIUM P1 — NORMAL: ${NORMAL_COLOR_G_PEN} 固有色を保つ。`;
  const watercolor='FRAME MEDIUM P2 — WATERCOLOR: 透明水彩を優先。';
  const action='Camera: 左後方からアオリ、広角。\nAction: 袖だけにブラー。手を枠越え。\nDialogue: 「いくよ！」';
  const authored=`Dialogue: 「${NORMAL_COLOR_G_PEN}」`;
  const prompt=`[PAGE FRAME P1 | x=0]\n${normal}\n${action}\n${authored}\n[END PAGE FRAME P1]\n${watercolor}`;
  const sheet=image('character sheet');
  const halt=new Error('captured drawing transport');
  for(const isOpenAIEngine of [true,false]){
    for(const variant of ['character','four-panel','prop','text-only','monochrome','single-image','repair','manual']){
      const ordinary=variant==='four-panel';
      const requested=variant==='manual'?action:ordinary?prompt.replace(normal,`NORMAL PANEL RENDERING: ${NORMAL_COLOR_G_PEN}`):prompt;
      const marks=variant==='character'||ordinary;
      const colorMode=variant==='monochrome'?'monochrome':'color';
      const images=variant==='text-only'?[]:[sheet];
      const referenceAssets=variant==='prop'?[{image:sheet,items:[{kind:'prop',name:'時計'}]}]:[];
      const capture=async text=>{
        assert.equal(text.startsWith('COLOR G-PEN（通常カラーコマのみ'),marks,variant);
        assert.ok(text.includes(action));
        if(variant!=='manual'){
          assert.ok(text.includes(watercolor));
          assert.ok(text.includes(authored));
        }
        if(marks) {
          assert.match(text,/設定画の顔立ち・固有色・衣装は保ち、細い主線は継承しない/);
          if(isOpenAIEngine)assert.match(text,/明るい袖・手にも短く太く入り極細へ抜く墨線。袖口・膝裏・接触側に小さな楔形の黒/);
          else assert.match(text,/袖口・重なりの裏・上まぶた・髪の根元に墨溜まりと楔形の黒ベタ/);
          assert.match(text,/明示画風・参照描法固定、Camera・演技・枠越え優先/);
          assert.ok(!text.includes(`NORMAL: ${NORMAL_COLOR_G_PEN}`));
          assert.ok(!text.includes(`NORMAL PANEL RENDERING: ${NORMAL_COLOR_G_PEN}`));
        }
        throw halt;
      };
      const {context}=setup({isOpenAIEngine,images,imagesRef:{current:images},referenceAssetsRef:{current:referenceAssets},
        colorMode,generationColorMode:colorMode,qualityMode:variant==='single-image'?'single-image':ordinary?'four-panel':'experimental-manga',
        getBuiltinPanelMediumReference:()=>null,additionalGeminiReferences:[],currentGeminiImageOptions:{},
        buildGeminiImageApiPrompt:geminiReferences.buildGeminiImageApiPrompt,
        getGeminiPageReferences:()=>geminiReferences.buildGeminiPageReferences({characterImages:images,referenceAssets}),
        generateImageWithOpenAI:capture,generateImageWithImagen:capture});
      assert.equal(callback('prepareWebCopyPrompt',context)(requested),requested);
      await assert.rejects(callback('generateImageCandidate',context)(requested,{repair:variant==='repair'}),error=>error===halt);
    }
  }
});

test('OpenAI referenced color states the approved visual slope after compaction without moving the action or the seam',()=>{
  const frame=(panel,rect,style='NORMAL')=>[
    `[PAGE FRAME P${panel} | RIGHT]`,`rect=${JSON.stringify(rect)}; source beat=${panel}; kind=anchor;`,
    `Camera: ダッチアングル。; Style: ${style}; Action: 左脚を越境し袖の輪郭をブラー。`,
    `FRAME MEDIUM P${panel} — ${style}: ${style==='NORMAL'?NORMAL_COLOR_G_PEN:'透明水彩。'}`,
    `Dialogue: 「${panel}コマの台詞」`,`[END PAGE FRAME P${panel}]`,
  ].join('\n');
  const prompt=[
    'AUTHORED PAGE COMPOSITION: layout=free; hero scenes=P3. Story emphasis: 境界。 非印字。大小の場面でページを構成し、主役を縮めず、境界と輪郭を自然に調整。',
    'PAGE PLAN layout=free: rectは漫画領域内の正規化座標。台詞・演技・主役の大きさを保つ自然な境界調整を許容。数値差のために人物を縮めない。',
    'PAGE FOREGROUND F1: 左脚, owned by P3, extends into P4 across P3.bottom.',
    frame(2,{x:0,y:0,w:1,h:.2},'WATERCOLOR'),
    frame(3,{x:0,y:.2,w:1,h:.4,corners:[[0,0],[1,0],[1,.5],[0,1]]}),
    frame(4,{x:0,y:.4,w:1,h:.6,corners:[[0,1/3],[1,0],[1,1],[0,1]]}),
  ].join('\n');
  const sent=applyReferencedColorMangaInk(prompt);
  assert.match(sent,/^指定コマ境界（非印字）: P3下辺・P4上辺は右上がり。その白溝もcornersどおり。該当辺を水平化しない。絵のダッチ角とは別。/);
  assert.doesNotMatch(sent,/自然な境界調整を許容/);
  assert.match(sent,/主役を縮めず、指定斜辺を保持/);
  const protectedLines=/^(?:rect=|Camera:|Dialogue:|PAGE FOREGROUND|FRAME MEDIUM P2 — WATERCOLOR:)[^\r\n]+/gm;
  assert.deepEqual(sent.match(protectedLines),prompt.match(protectedLines));
  const figure=prompt.replace('PAGE FOREGROUND F1: 左脚, owned by P3, extends into P4 across P3.bottom.',
    'PAGE DOMINANT FIGURE F1: ユウ, source=P3, overlapping P4. P3.bottom → P4.top。腕と袖を大きく重ねる。');
  const layered=applyReferencedColorMangaInk(figure);
  assert.match(layered,/P3下辺・P4上辺は右上がり/);
  assert.match(layered,/自然な境界調整を許容/);
  assert.match(layered,/前景の背後だけ枠線と白溝を中断/);
  assert.doesNotMatch(layered,/その白溝もcornersどおり/);
  assert.deepEqual(layered.match(protectedLines),figure.match(protectedLines));
  assert.equal(applyReferencedColorMangaInk(layered),layered);
  assert.equal(applyReferencedColorMangaInk(sent),sent);
  const gemini=applyReferencedColorMangaInk(prompt,{gemini:true});
  assert.doesNotMatch(gemini,/指定コマ境界（非印字）|明るい袖・手にも短く太く入り/);
  assert.match(gemini,/自然な境界調整を許容/);
  assert.doesNotMatch(applyReferencedColorMangaInk(frame(1,{x:0,y:0,w:1,h:1})),/指定コマ境界（非印字）/);
});

test('Gemini prioritizes authored shared edges and localized effects without rewriting the manga or the OpenAI path',()=>{
  const corners='SLANTED FRAME P3: follow the four comic-area vertices: [[0.46,0.24],[1,0.24],[1,0.68],[0.5248,0.68]].';
  const crossing='指定枠越え P3.left → P4.right: 踏み出した靴を共有辺の奥へ通す。';
  const motion='MOTION TRAIL: use directional streaks and, only for a moving prop, transparent trails.';
  const diagonal='DIAGONAL FRAME: use a mildly slanted frame edge inside its allocated rectangle, preserving the reading slot.';
  const header=`AUTHORED PAGE COMPOSITION: layout=free; hero scenes=P3. Story emphasis: 昼休みの一瞬。\n${corners}\n${crossing}\nPAGE PLAN layout=free: 台詞・演技・主役の大きさを保つ自然な境界調整を許容。\n`;
  const frame=(n,style,action,ink,crossingRule='')=>`[PAGE FRAME P${n} | RIGHT]\nrect={"x":0.46,"y":0.24,"w":0.54,"h":0.44}; source beat=${n}; kind=anchor;\nCamera: 床からのアオリ; Style: ${style}; Action: ${action}\nFRAME MEDIUM P${n} — ${style}: ${ink}\nDialogue: 「変えない ${n}」\n${crossingRule}[END PAGE FRAME P${n}]`;
  const prompt=header+[
    frame(3,'NORMAL','右脚を踏み出し、コマ枠を越えて右側へ。モーションブラーなし。',NORMAL_COLOR_G_PEN,
      'CROSSING EDGE: P3.left -> P4.right. 指定部位そのものをこの共有辺へ配置。\n'),
    'Source beat 4 (facts only, not a panel layout):\n状況: 左の袖の後ろ縁にだけ、敏捷さを示す短い半透明のモーションブラーが描かれる。',
    frame(4,'NORMAL','左腕を素早く曲げる。',`LOCAL ACTORS ONLY; incoming foreground keeps its SOURCE MEDIUM and source Camera. ${NORMAL_COLOR_G_PEN} ALL ACTORS.`),
    frame(5,'WATERCOLOR','静かに受け取る。','透明水彩。'),
    `Applies only to P3, P5: ${diagonal}`,
    `Applies only to P3, P4, P5: ${motion}`,
  ].join('\n');
  const sent=applyReferencedColorMangaInk(prompt,{gemini:true});
  const protectedLines=/^(?:Dialogue:|Camera:|rect=|SLANTED FRAME|指定枠越え|状況:|FRAME MEDIUM P5).+/gm;
  assert.deepEqual(sent.match(protectedLines),prompt.match(protectedLines));
  assert.ok(sent.indexOf(crossing)<sent.indexOf('COLOR G-PEN（通常カラー'));
  assert.match(sent,/FRAME MEDIUM P3 — NORMAL:[^\n]*楔形の黒ベタ/);
  assert.match(sent,/FRAME MEDIUM P4 — NORMAL:[^\n]*指定の動く輪郭だけ短く流し/);
  assert.match(sent,/CROSSING EDGE: P3\.left -> P4\.right\.[^\n]*身体の左右と演技はActionを保つ/);
  assert.doesNotMatch(sent,/FRAME MEDIUM P4 — NORMAL:[^\n]*ALL ACTORS/);
  assert.match(sent,/Applies only to P5: DIAGONAL FRAME/);
  assert.match(sent,/Applies only to P3, P5: MOTION TRAIL/);
  assert.ok(!sent.includes('Applies only to P3, P4, P5: MOTION TRAIL'));
  assert.equal(applyReferencedColorMangaInk(sent,{gemini:true}),sent);
  const gentle=frame(5,'NORMAL','無言で待つ。',NORMAL_COLOR_G_PEN)+`\nApplies only to P5: ${diagonal}\nApplies only to P5: ${motion}`;
  const gentleSent=applyReferencedColorMangaInk(gentle,{gemini:true});
  assert.ok(gentleSent.includes(`Applies only to P5: ${diagonal}\nApplies only to P5: ${motion}`));
  assert.doesNotMatch(gentleSent,/FRAME MEDIUM P5[^\n]*(?:楔形|指定の動く輪郭)/);
  const soft=frame(5,'NORMAL','袖後ろ縁にのみ短い半透明の軌跡が走る。',NORMAL_COLOR_G_PEN)+`\nApplies only to P5: ${motion}`;
  const softSent=applyReferencedColorMangaInk(soft,{gemini:true});
  assert.match(softSent,/FRAME MEDIUM P5[^\n]*指定の動く輪郭/);
  assert.doesNotMatch(softSent,/Applies only to P5: MOTION TRAIL/);
  const allWatercolor=frame(1,'WATERCOLOR','顔を上げる。','薄い輪郭と水彩。');
  assert.equal(applyReferencedColorMangaInk(allWatercolor,{gemini:true}),allWatercolor);
  const openai=applyReferencedColorMangaInk(prompt);
  assert.ok(openai.startsWith('COLOR G-PEN'));
  assert.ok(openai.includes(`Applies only to P3, P4, P5: ${motion}`));
  const repair=buildImageQualityRepairPrompt({originalPrompt:sent,mode:'experimental-manga',panelCount:3,sourceMode:'source-image',
    issues:[{type:'camera_geometry',panel:4,subject:'camera',reason:'Observed camera differs from scripted angle.'}]});
  assert.ok(repair.includes(crossing));
  assert.ok(repair.includes(corners));
  assert.ok(repair.includes('Dialogue: 「変えない 4」'));
  assert.match(repair,/FRAME MEDIUM P4 — NORMAL:[^\n]*指定の動く輪郭だけ短く流し/);
});

test('background coordinates leave the same camera, effects and dialogue in the Web, native and API image prompts',async()=>{
  const layout='RoomLayout: {"id":"stage","anchors":[{"name":"ceiling lamp","center":[0,2,-3]}]}';
  const camera='[Camera: 左手前の床から仰角15度の超広角アオリ、時計回り25度のダッチアングル。]';
  const acting='状況: 強パースで手が隣のコマに飛び出す。指先は鋭く、後ろの袖にモーションブラー。\n台詞: 「来た！」';
  const script=layout+'\n[1コマ目: 接近]\n'+camera+'\n'+acting+'\nRoomView: {"room":"stage","from":[0,0.3,0],"at":[0,1,-3],"hfov":110,"rollDeg":25}';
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
import {setDrawingPaperLine} from '../src/lib/drawing-paper.js';
