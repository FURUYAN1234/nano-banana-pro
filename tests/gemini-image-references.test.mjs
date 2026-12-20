import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildGeminiPageReferences, buildGeminiReferencePlan, buildGeminiImageApiPrompt} from '../src/lib/gemini-image-references.js';
import {generateImageWithImagen} from '../src/lib/imagen.js';
import {setApiKey} from '../src/lib/gemini.js';
import {getApiErrorInfo} from '../src/lib/api-errors.js';
import {extractDialogueOnly} from '../src/lib/panel-utils.js';

const workflow = readFileSync(new URL('../src/hooks/useMangaWorkflow.js', import.meta.url), 'utf8');

test('missing Gemini image retains response evidence without inventing a parameter error or running account diagnostics', async () => {
  const savedFetch = globalThis.fetch;
  let calls = 0;
  setApiKey('test-only-gemini-key');
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({status: 'completed', steps: []}));
  };
  try {
    await assert.rejects(generateImageWithImagen('approved', () => {}), error => {
      assert.equal(error.code, 'NO_IMAGE_OUTPUT');
      assert.equal(error.provider, 'Gemini');
      assert.equal(error.status, 200);
      assert.match(error.message, /completed/);
      assert.equal(getApiErrorInfo(error).kind, 'empty_image');
      assert.doesNotMatch(getApiErrorInfo(error).label, /パラメータ|認証|安全基準/);
      return true;
    });
    assert.equal(calls, 1);
    assert.doesNotMatch(workflow, /invalid_request[^\n]+Unexpected response format from Gemini/);
  } finally {
    globalThis.fetch = savedFetch;
    setApiKey('');
  }
});

test('Gemini page attachments map each of six camera crops to the image and scene numbers', () => {
  const sheet = image('sheet');
  const crops = Array.from({length:6}, (_, index) => image(`view-${index + 1}`));
  const referencePlan = buildGeminiPageReferences({
    characterImages: [sheet], panorama: image('panorama'), views: crops, frameCount: 6,
    mediumReference: [{imageUrl:image('media'),style:'GEKIGA'}],
  });
  assert.deepEqual(referencePlan.referenceImages, [sheet, ...crops, image('media')]);
  assert.match(referencePlan.rolePrompt, /Image 7: BACKGROUND VIEW for scene 6, MATERIAL M2/);
  assert.match(referencePlan.rolePrompt, /Image 8: STYLE ONLY/);
  assert.equal(referencePlan.referenceRoles[7], 'style_reference');
  const full = Array.from({length:13}, (_, index) => image(`required-${index}`));
  assert.throws(() => buildGeminiPageReferences({
    characterImages: full, panorama: image('panorama'), repairSource: image('old-page'),
  }), /最大14枚/);
  const repairPlan = buildGeminiPageReferences({
    characterImages: full.slice(0, 12), panorama: image('panorama'), views: crops, frameCount:6, repairSource:image('old-page'),
  });
  assert.equal(repairPlan.referenceImages[0], image('old-page'));
  assert.equal(repairPlan.referenceRoles[0], 'repair_source');
  assert.equal(repairPlan.referenceImages.at(-1), image('panorama'));
  assert.equal(repairPlan.referenceRoles.at(-1), 'background_reference');
});

// 非productionの入力構造テスト。画質や実API成功の証拠ではない。
const image = text => `data:image/png;base64,${Buffer.from(text).toString('base64')}`;

test('all character sheets precede four background crops with matching role indices', () => {
  const sheets = [image('sheet-a'), image('sheet-b')];
  const crops = [1, 2, 3, 4].map(n => image(`background-${n}`));
  const plan = buildGeminiReferencePlan({characterImages: sheets, referenceImages: crops, backgroundReferences: true});
  assert.deepEqual(plan.referenceImages, [...sheets, ...crops]);
  assert.deepEqual(plan.counts, {character: 2, other: 4});
  assert.match(plan.rolePrompt, /Image 1: CHARACTER REFERENCE/);
  assert.match(plan.rolePrompt, /Image 2: CHARACTER REFERENCE/);
  assert.match(plan.rolePrompt, /Image 3: BACKGROUND REFERENCE for panel 1/);
  assert.match(plan.rolePrompt, /Image 6: BACKGROUND REFERENCE for panel 4/);
  assert.match(plan.rolePrompt, /Do not copy sheet layout/);
});

test('without enabled crops the character sheets are still sent', () => {
  const sheets = [image('sheet')];
  assert.deepEqual(buildGeminiReferencePlan({characterImages: sheets}).referenceImages, sheets);
});

test('explicit references including an empty override do not replace character sheets', () => {
  const sheet = image('sheet');
  const additional = image('additional');
  const plan = buildGeminiReferencePlan({characterImages: [sheet], referenceImages: [additional]});
  assert.deepEqual(plan.referenceImages, [sheet, additional]);
  assert.match(plan.rolePrompt, /Image 2: ADDITIONAL REFERENCE/);
  assert.deepEqual(buildGeminiReferencePlan({characterImages: [sheet], referenceImages: []}).referenceImages, [sheet]);
});

test('manual prompt stays unchanged as prefix and an empty plan adds nothing', () => {
  const prompt = '  手動台詞「そのまま。」\r\nCamera: overhead\n';
  assert.equal(buildGeminiImageApiPrompt(prompt, buildGeminiReferencePlan()), prompt);
  const plan = buildGeminiReferencePlan({characterImages: [image('sheet')]});
  assert.ok(buildGeminiImageApiPrompt(prompt, plan).startsWith(prompt));
});

test('Gemini API prompt rewrites printable bubble routing tokens into natural placement directions', () => {
  const prompt = `## Panel 2
Dialogue (verbatim bubbles): TEXT (PRINT VALUES ONLY): B1="現物配当で一冊！" [RIGHTMOST]; B2="持ってくの!?" [LEFTMOST]. BUBBLE SLOTS: B1 x=67%; B2 x=33%. TAIL TIP LOCK: B1=>[ミク] mouth/head; B2=>[リン] mouth/head.
Action: ミクが本を取る。`;
  const result = buildGeminiImageApiPrompt(prompt, buildGeminiReferencePlan());
  assert.match(result, /right (?:side|edge)[^\n]*"現物配当で一冊！"[^\n]*ミク/i);
  assert.match(result, /left (?:side|edge)[^\n]*"持ってくの!\?"[^\n]*リン/i);
  assert.match(result, /Action: ミクが本を取る。/);
  assert.doesNotMatch(result, /\bB\d+\b|x=\d+%|RIGHTMOST|LEFTMOST|BUBBLE SLOTS|TAIL TIP LOCK|PRINT VALUES ONLY/);
});

test('invalid references fail explicitly without dropping images', () => {
  assert.throws(() => buildGeminiReferencePlan({characterImages: null}), /配列/);
  assert.throws(() => buildGeminiReferencePlan({characterImages: ['']}), /画像/);
  assert.throws(() => buildGeminiReferencePlan({referenceImages: [null]}), /画像/);
});

test('real Gemini request builder sends character and background bytes in manifest order', async () => {
  const savedFetch = globalThis.fetch;
  const calls = [];
  const sheet = image('sheet');
  const bg = 'data:image/jpeg;base64,Ymc=';
  const plan = buildGeminiReferencePlan({characterImages: [sheet], referenceImages: [bg], backgroundReferences: true});
  setApiKey('test-only-gemini-key');
  globalThis.fetch = async (url, options) => {
    calls.push({url, body: JSON.parse(options.body)});
    return new Response(JSON.stringify({id:'image-receipt', status:'completed', steps: [
      {type: 'thought', content: [{type: 'image', data: '/9j/AAAAAA==', mime_type: 'image/jpeg'}]},
      {type: 'model_output', content: [{type: 'image', data: '/9j/2Q==', mime_type: 'image/jpeg'}]},
    ]}));
  };
  try {
    const result = await generateImageWithImagen(buildGeminiImageApiPrompt('approved', plan), () => {}, plan.referenceImages);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].url.endsWith('/v1beta/interactions'));
    assert.equal(calls[0].body.model, 'gemini-nano-banana-3');
    assert.deepEqual(calls[0].body.input.slice(1), [
      {type: 'image', mime_type: 'image/png', data: sheet.split(',')[1]},
      {type: 'image', mime_type: 'image/jpeg', data: 'Ymc='},
    ]);
    assert.match(calls[0].body.input[0].text, /^approved\n\n\[API IMAGE REFERENCE ROLES\]/);
    assert.equal(calls[0].body.response_format.aspect_ratio, '3:4');
    assert.equal(result.base64Img, '/9j/2Q==');
    assert.equal(result.imageRequest.interactionId, 'image-receipt');
    assert.deepEqual(calls[0].body.generation_config, {thinking_level:'medium'});
    assert.equal(result.usedModel, 'gemini-nano-banana-3');
  } finally {
    globalThis.fetch = savedFetch;
    setApiKey('');
  }
});

test('Gemini transport preserves source-authorized offscreen voice without introducing a visible mouth', () => {
  const cast = '## 甲\n## 乙';
  const source = '[Camera: 乙の後ろ姿を広角で捉える]\n状況: 乙が窓際に立つ。甲は画面外にいる。\n甲「こちらだよ。」\n乙「今行く。」';
  const camera = 'Camera: 乙の後ろ姿を広角で捉える';
  const action = 'Action: 乙が窓際に立つ。甲は画面外にいる。';
  const plan = buildGeminiReferencePlan({characterImages: [image('offscreen-sheet')]});
  for (const compactMetadata of [false, true]) {
    const dialogue = extractDialogueOnly(source, cast, {forImagePrompt: true, compactMetadata});
    const marker = dialogue.split('\n').find(line => line.startsWith('OFFSCREEN VOICE:'));
    assert.ok(marker, 'the source compiler explicitly authorizes the edge endpoint');
    const result = buildGeminiImageApiPrompt(`## Panel 1\n${camera}\n${action}\nDialogue: ${dialogue}`, plan);
    assert.ok(result.includes(marker), 'transport preserves the exact source-authorized exception');
    assert.ok(result.includes(camera));
    assert.ok(result.includes(action));
    assert.match(result, /print exactly "こちらだよ。"/);
    assert.match(result, /print exactly "今行く。"/);
    assert.match(result, /Its tail tip touches 乙's mouth or head silhouette\./);
    assert.doesNotMatch(result, /Its tail tip touches 甲's mouth or head silhouette\./);
    assert.ok(result.endsWith(plan.rolePrompt));
  }
});

test('Gemini transport accepts large final image data without growing the regex stack', async () => {
  const savedFetch = globalThis.fetch;
  const data = '/9j/' + 'A'.repeat(12_000_000);
  setApiKey('test-only-gemini-key');
  globalThis.fetch = async () => new Response(JSON.stringify({status: 'completed', steps: [
    {type: 'model_output', content: [{type: 'image', data, mime_type: 'image/jpeg'}]},
  ]}));
  try {
    const result = await generateImageWithImagen('approved', undefined, [], {imageSize:'8K'});
    assert.equal(result.base64Img.length, data.length);
    assert.equal(result.imageRequest.imageSize, '8K');
  } finally {
    globalThis.fetch = savedFetch;
    setApiKey('');
  }
});

test('monochrome generation and repair request opaque PNG at the selected size and preserve reference bytes', async t => {
  const calls = [];
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4XmP4DwABAQEAJwnd2gAAAABJRU5ErkJggg==';
  const repairSource = 'data:image/jpeg;base64,/9j/2Q==';
  const images = [
    {mime_type:'image/png', data:png},
    {mime_type:'image/png', data:png},
    {mime_type:'image/jpeg', data:'/9j/2Q=='},
    {mime_type:'image/png', data:'/9j/2Q=='},
    {mime_type:'image/jpeg', data:'/9j/2Q=='},
  ];
  t.after(() => setApiKey(''));
  setApiKey('test-only-gemini-key');
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({url, method:options.method, body:JSON.parse(options.body)});
    return new Response(JSON.stringify({
      status: 'completed', modelVersion:'models/gemini-nano-banana-3',
      steps: [{type:'model_output', content:[{type:'image', ...images[calls.length - 1]}]}],
    }));
  });
  const options = {colorMode:'monochrome', aspectRatio:'3:4', imageSize:'8K', thinkingLevel:'high'};
  const first = await generateImageWithImagen('approved story', undefined, [], options);
  assert.equal(first.base64Img, png);
  assert.equal(first.mimeType, 'image/png');
  assert.equal(first.imageRequest.requestedMimeType, 'image/png');
  assert.equal(first.imageRequest.responseMimeType, 'image/png');
  assert.equal(first.imageRequest.imageSize, '8K');
  assert.ok(calls[0].url.endsWith('/v1beta/interactions'));
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(calls[0].body, {
    model:'gemini-nano-banana-3', input:[{type:'text', text:'approved story'}],
    response_format:{type:'image', mime_type:'image/png', aspect_ratio:'3:4', image_size:'8K', background:'opaque'},
    generation_config:{thinking_level:'high'},
  });

  const repair = await generateImageWithImagen('ink repair', undefined, [repairSource], {...options, imageSize:'2K'});
  assert.equal(repair.imageRequest.imageSize, '2K');
  assert.equal(calls[1].body.response_format.background, 'opaque');
  assert.deepEqual(calls[1].body.input, [
    {type:'text', text:'ink repair'}, {type:'image', mime_type:'image/jpeg', data:'/9j/2Q=='},
  ]);
  await assert.rejects(generateImageWithImagen('approved story', undefined, [], options), {
    code:'INVALID_IMAGE_OUTPUT', status:200, message:/PNG.*JPEG/,
  });
  await assert.rejects(generateImageWithImagen('approved story', undefined, [], options), {
    code:'INVALID_IMAGE_OUTPUT', status:200, message:/読み取れません/,
  });

  const color = await generateImageWithImagen('color story', undefined, [], {...options, colorMode:'color'});
  assert.equal(color.mimeType, 'image/jpeg');
  assert.deepEqual(calls[4].body.response_format, {type:'image', mime_type:'image/jpeg', aspect_ratio:'3:4', image_size:'8K'});
});

test('Gemini transport keeps ordinary and partial visible speakers on their physical tail endpoints', () => {
  const cast = '## 甲\n## 乙';
  for (const visibility of [
    '甲は画面内にいる。',
    '甲の顔は画面外だが手は画面内に見える。',
  ]) {
    const source = `状況: 乙が窓際に立つ。${visibility}\n甲「画面外という言葉だよ。」\n乙「今行く。」`;
    const dialogue = extractDialogueOnly(source, cast, {forImagePrompt: true});
    const result = buildGeminiImageApiPrompt(`## Panel 1\nDialogue: ${dialogue}`, buildGeminiReferencePlan());
    assert.doesNotMatch(result, /^OFFSCREEN VOICE:/m);
    assert.match(result, /Its tail tip touches 甲's mouth or head silhouette\./);
    assert.match(result, /Its tail tip touches 乙's mouth or head silhouette\./);
    assert.match(result, /print exactly "画面外という言葉だよ。"/);
  }
});
