import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  buildOpenAIReferencePlan,
  appendOpenAIReferencePrompt,
  normalizeOpenAIImageDataUrl,
  getOpenAIPromptBodyBudget,
} from '../src/lib/openai-image-references.js';
import { buildOpenAIImageRequest } from '../src/lib/openai.js';
import { withoutMosaicRepair } from './helpers/mosaic-isolation.mjs';
import { restorePreSelectionContracts } from './helpers/prompt-policy-normalization.mjs';

// 非productionのrequest-shape用データ。生成画質の証拠には使用しない。
const image = text => `data:image/png;base64,${Buffer.from(text).toString('base64')}`;

// Preserve the previous manifest snapshots except for the two declared additions.
const withoutPanelRenderingPriority = text => restorePreSelectionContracts(text)
  .replace('M numbers identify STEP1 materials; Image numbers identify attachments in this request. A repair source has no M number. Resolve scenario material numbers through this mapping.\n', '')
  .replace(/ MATERIAL M\d+\./g, '')
  .replaceAll(" Identity means the individual's identifying traits and age. The selected panel rendering recipe determines face/eye construction and body stylization; preserve the reference drawing style only under an explicit reference-style lock in the approved prompt.", '')
  .replace('camera, panel medium and rendering recipe, output layout', 'camera, output layout');

test('character reference identity defers construction to the selected panel recipe unless reference style is explicitly locked', () => {
  for (const colorMode of ['color', 'monochrome']) {
    for (const repair of [false, true]) {
      const plan = buildOpenAIReferencePlan({ colorMode, characterImages: [image('sheet')],
        backgroundImage: image('background'), backgroundEnabled: true,
        ...(repair ? { originalCandidate: { base64Img: 'Yw==', mimeType: 'image/png' } } : {}) });
      const character = plan.rolePrompt.split('\n').find(line => line.includes('CHARACTER REFERENCE'));
      assert.match(character, /identity and canonical clothing unless the approved prompt explicitly overrides clothing/);
      assert.match(character, /Identity means the individual's identifying traits/);
      assert.match(character, /identifying traits and age/);
      assert.match(character, /selected panel rendering recipe determines face\/eye construction and body stylization/);
      assert.match(character, /preserve the reference drawing style only under an explicit reference-style lock in the approved prompt/);
      assert.match(plan.rolePrompt, /approved prompt determines.*panel medium and rendering recipe/);
      const background = plan.rolePrompt.split('\n').find(line => line.includes('BACKGROUND REFERENCE'));
      assert.doesNotMatch(background, /face\/eye|body stylization|reference-style lock/);
      if (repair) {
        const original = plan.rolePrompt.split('\n').find(line => line.includes('SOURCE IMAGE TO EDIT'));
        assert.match(original, /Preserve its already-correct content; change only the specified defects/);
        assert.doesNotMatch(original, /face\/eye|body stylization|reference-style lock/);
      }
    }
  }
});

test('recognized character materials retain rendering priority through color, monochrome, compact and repair manifests', () => {
  const sheet = image('recognized sheet');
  const background = image('recognized room');
  const prop = image('recognized object');
  const referenceAssets = [
    { image: sheet, items: [{ kind: 'character', name: '人物A', description: '眼鏡と短い髪' }] },
    { image: background, items: [{ kind: 'background', name: '室内', description: '窓のある部屋' }] },
    { image: prop, items: [{ kind: 'prop', name: '箱', description: '四角い箱' }] },
  ];
  for (const colorMode of ['color', 'monochrome']) for (const compact of [false, true]) for (const repair of [false, true]) {
    const plan = buildOpenAIReferencePlan({ colorMode, compact, referenceAssets,
      characterImages: [sheet, background, prop],
      ...(repair ? { originalCandidate: { base64Img: 'Yw==', mimeType: 'image/png' } } : {}) });
    const rules = plan.rolePrompt.split('\n').find(line => line.startsWith('CHARACTER REFERENCE.'));
    if (compact && repair) {
      assert.match(rules, /識別特徴・年齢・標準衣装/);
      assert.match(rules, /明示Outfit\/同一場面で確立した服を優先/);
      assert.match(rules, /後の省略で参照服へ戻さない/);
      assert.match(rules, /コマ限定指定と着替えを保持/);
      assert.match(rules, /顔\/目の構築と頭身は指定コマの描法に従い、参照描法固定は明示時だけ/);
    } else {
      assert.match(rules, /identity and canonical clothing unless the approved prompt explicitly overrides clothing/);
      assert.match(rules, /identifying traits and age/);
      assert.match(rules, /selected panel rendering recipe determines face\/eye construction and body stylization/);
      assert.match(rules, /preserve the reference drawing style only under an explicit reference-style lock in the approved prompt/);
    }
    for (const role of ['BACKGROUND REFERENCE.', 'PROP REFERENCE.']) {
      for (const line of plan.rolePrompt.split('\n').filter(line => line.includes(role))) {
        assert.doesNotMatch(line, /face\/eye|body stylization|reference-style lock|canonical clothing/);
      }
    }
    assert.deepEqual(plan.imageInputs.slice(repair ? 1 : 0).map(item => item.image_url), [sheet, background, prop]);
    if (colorMode === 'monochrome') assert.match(rules, /native black ink, white paper and assigned screens; ignore source hues/);
  }
});

test('recognized background and prop batches do not acquire character rendering rules', () => {
  const background = image('background-only');
  const prop = image('prop-only');
  const referenceAssets = [
    { image: background, items: [{ kind: 'background', name: '廊下', description: '長い廊下' }] },
    { image: prop, items: [{ kind: 'prop', name: '椅子', description: '木の椅子' }] },
  ];
  for (const colorMode of ['color', 'monochrome']) for (const compact of [false, true]) {
    const plan = buildOpenAIReferencePlan({ colorMode, compact, characterImages: [background, prop], referenceAssets });
    assert.doesNotMatch(plan.rolePrompt, /CHARACTER REFERENCE|face\/eye|body stylization|reference-style lock|canonical clothing/);
    assert.deepEqual(plan.referenceRoles, ['background_reference', 'prop_reference']);
    assert.match(plan.rolePrompt, /BACKGROUND REFERENCE.*environment geometry/);
    assert.match(plan.rolePrompt, /PROP REFERENCE.*object design/);
  }
});

test('only initial OpenAI monochrome requests retain the manuscript finish followed by ink economy, even without references', async () => {
  const { MONOCHROME_INK_ECONOMY } = await import('../src/lib/manga-render-mode.js');
  const finish = '最終仕上げ：漫画雑誌の墨一色原稿として、白地・黒ベタ・網点で描く。白い肌の明部と未指定の紙面は無地の白。面全体の灰色塗りや一様な網点を除く。指定された局所ブラーは動く輪郭に沿う墨線と紙白で描く。指定素材・褐色肌・光源に沿う影の網点は保持する。各コマの指定画風、劇画の墨線・ベタ・カケアミを保ち、色は一切残さない。';
  for (const count of [0, 2, 16]) {
    const characterImages = Array.from({ length: count }, (_, i) => image(`ref ${i}`));
    const plan = buildOpenAIReferencePlan({ characterImages, colorMode: 'monochrome' });
    const finalDirections = `${finish}\n\n${MONOCHROME_INK_ECONOMY}`;
    assert.ok(plan.rolePrompt.endsWith(finalDirections));
    assert.equal(plan.rolePrompt.split(finish).length, 2);
    assert.deepEqual(plan.imageInputs, characterImages.map(image_url => ({ image_url })));
    if (!count) assert.equal(plan.rolePrompt, finalDirections);
    const body = '文'.repeat(getOpenAIPromptBodyBudget(plan));
    const copied = appendOpenAIReferencePrompt(body, plan);
    assert.equal(copied.length, 32000);
    assert.ok(copied.endsWith(finalDirections));
    assert.equal(buildOpenAIImageRequest(copied, { imageInputs: plan.imageInputs }).body.prompt, copied);
    assert.throws(() => appendOpenAIReferencePrompt(`${body}文`, plan), /上限/);
    assert.doesNotMatch(buildOpenAIReferencePlan({ characterImages, colorMode: 'color' }).rolePrompt, /最終仕上げ/);
  }
  const repair = buildOpenAIReferencePlan({ colorMode: 'monochrome', characterImages: [image('a')],
    backgroundImage: image('b'), backgroundEnabled: true, originalCandidate: { base64Img: 'Yw==', mimeType: 'image/png' } });
  assert.doesNotMatch(repair.rolePrompt, /最終仕上げ/);
  assert.equal(createHash('sha256').update(JSON.stringify({ ...repair, rolePrompt: withoutPanelRenderingPriority(withoutMosaicRepair(repair.rolePrompt)) })).digest('hex'), '4f92da4002dc395e8a7e9609a99200faf893a406264a90d3ca67e52cb3c2fc5f');
});

test('color reference plans retain initial, background and repair manifests except for declared panel rendering priority', () => {
  const characterImages = [image('a')];
  const backgroundImage = image('b');
  const originalCandidate = { base64Img: 'Yw==', mimeType: 'image/png' };
  const cases = [
    [{ characterImages }, 'a7ed9b23abf306b666d2cbbd6546cee49a8a54bdef1ba2ebf8223cd3d56791c0'],
    [{ characterImages, backgroundImage, backgroundEnabled: true }, 'b07db470222d00451d804fdcf23f1b750d0291e4cad3a5cbc400cece9c2b9cff'],
    [{ characterImages, backgroundImage, backgroundEnabled: true, originalCandidate }, '9bbd8e6d2edad15d4041c1a67e39076f4dae620631d70b4af34ae7823a2b58fd'],
  ];
  for (const [options, expected] of cases) {
    const before = buildOpenAIReferencePlan(options);
    for (const colorMode of ['color', undefined]) {
      const plan = buildOpenAIReferencePlan({ ...options, colorMode });
      assert.deepEqual(plan, before);
      assert.equal(createHash('sha256').update(JSON.stringify({ ...plan, rolePrompt: withoutPanelRenderingPriority(withoutMosaicRepair(plan.rolePrompt)) })).digest('hex'), expected);
    }
  }
});

test('monochrome references preserve source bytes and identity while excluding reference palette and painted lighting', () => {
  const options = { characterImages: [image('sheet')], backgroundImage: image('background'), backgroundEnabled: true,
    originalCandidate: { base64Img: 'Yw==', mimeType: 'image/png' } };
  const color = buildOpenAIReferencePlan(options);
  const mono = buildOpenAIReferencePlan({ ...options, colorMode: 'monochrome' });
  assert.deepEqual(mono.imageInputs, color.imageInputs, 'references are not filtered or recolored');
  assert.deepEqual(mono.counts, color.counts);
  const role = name => mono.rolePrompt.split('\n').find(line => line.includes(name));
  assert.match(role('CHARACTER REFERENCE'), /identity and canonical clothing/);
  assert.match(role('CHARACTER REFERENCE'), /source hues or tints/);
  assert.match(role('CHARACTER REFERENCE'), /hair\/outfit boundaries.*black\/white\/assigned screens/);
  assert.match(role('BACKGROUND REFERENCE'), /geometry.*light direction/);
  assert.match(role('BACKGROUND REFERENCE'), /native black ink.*white paper.*assigned screens/);
  assert.match(role('SOURCE IMAGE TO EDIT'), /already-correct content/);
  assert.match(role('SOURCE IMAGE TO EDIT'), /required monochrome medium/);
  assert.match(role('SOURCE IMAGE TO EDIT'), /source hues or tints/);
  assert.doesNotMatch(color.rolePrompt, /required monochrome medium|source hues or tints/);
});

test('monochrome reference headroom is reserved identically for Web copy and API at the full input limit', () => {
  const plan = buildOpenAIReferencePlan({ colorMode: 'monochrome', characterImages: Array.from({ length: 15 }, (_, i) => image(`sheet ${i}`)),
    backgroundImage: image('background'), backgroundEnabled: true });
  const available = getOpenAIPromptBodyBudget(plan);
  const body = '本文'.repeat(Math.floor(available / 2)).padEnd(available, '。');
  const copied = appendOpenAIReferencePrompt(body, plan);
  assert.equal(copied.length, 32000);
  assert.equal(copied.slice(0, available), body);
  assert.equal(buildOpenAIImageRequest(copied, { imageInputs: plan.imageInputs }).body.prompt, copied);
  assert.throws(() => appendOpenAIReferencePrompt(`${body}。`, plan), /上限/);
  assert.ok(plan.rolePrompt.length > buildOpenAIReferencePlan({ characterImages: [image('sheet')] }).rolePrompt.length);
});

test('workflow reserves, copies and sends the same selected reference medium', () => {
  const source = readFileSync(new URL('../src/hooks/useMangaWorkflow.js', import.meta.url), 'utf8');
  const plans = [...source.matchAll(/buildOpenAIReferencePlan\(\{([\s\S]*?)\}\)/g)];
  assert.equal(plans.length, 6); // five page paths plus the separate new-original-asset planner
  for (const [, options] of plans) assert.match(options, /\bcolorMode\b/);
  assert.match(source,/const repairSourcePrompt = !isOpenAIEngine[\s\S]*?\? applyReferencedColorMangaInk\(currentPrompt,\{gemini:true\}\) : currentPrompt;[\s\S]*?repairPromptSource: stripImageReferenceManifest\(repairSourcePrompt\)/);
  assert.match(source,/repairPromptMaxChars: isOpenAIEngine \? getOpenAIPromptBodyBudget\(repairReferencePlan\)/);
});

test('character sheets precede the active panorama and have separate roles', () => {
  const a = image('sheet-a');
  const b = image('sheet-b');
  const bg = image('panorama');
  const plan = buildOpenAIReferencePlan({
    characterImages: [a, b], backgroundImage: bg, backgroundEnabled: true,
  });
  assert.deepEqual(plan.imageInputs, [a, b, bg].map(image_url => ({image_url})));
  assert.deepEqual(plan.counts, {character: 2, background: 1, original: 0});
  assert.match(plan.rolePrompt, /Image 1: CHARACTER REFERENCE/);
  assert.match(plan.rolePrompt, /Image 3: BACKGROUND REFERENCE/);
});

test('repair prepends the actual original before the unchanged reference order', () => {
  const a = image('sheet-a');
  const plan = buildOpenAIReferencePlan({
    characterImages: [a],
    originalCandidate: {base64Img: Buffer.from('original').toString('base64'), mimeType: 'image/png'},
  });
  assert.equal(plan.imageInputs[0].image_url, image('original'));
  assert.equal(plan.imageInputs[1].image_url, a);
  assert.match(plan.rolePrompt, /Image 1: SOURCE IMAGE TO EDIT/);
});

test('disabled background never leaks into a request', () => {
  const plan = buildOpenAIReferencePlan({backgroundImage: image('old-bg'), backgroundEnabled: false});
  assert.equal(plan.imageInputs.length, 0);
});

test('manual prompt is retained exactly as the prefix, and empty plan changes nothing', () => {
  const text = '  手動台詞「そのまま。」\r\nCamera: overhead\n';
  const empty = buildOpenAIReferencePlan({});
  assert.equal(appendOpenAIReferencePrompt(text, empty), text);
  const plan = buildOpenAIReferencePlan({characterImages: [image('a')]});
  assert.equal(appendOpenAIReferencePrompt(text, plan).slice(0, text.length), text);
});

test('duplicate identical character inputs are removed without reordering', () => {
  const a = image('a');
  const b = image('b');
  const plan = buildOpenAIReferencePlan({characterImages: [a, a, b]});
  assert.deepEqual(plan.imageInputs, [a, b].map(image_url => ({image_url})));
});

test('over-limit initial and repair requests fail without silent truncation', () => {
  const sheets = Array.from({length: 16}, (_, i) => image(`sheet-${i}`));
  assert.equal(buildOpenAIReferencePlan({characterImages: sheets}).imageInputs.length, 16);
  assert.throws(() => buildOpenAIReferencePlan({characterImages: [...sheets, image('17')]}), /16枚/);
  assert.throws(() => buildOpenAIReferencePlan({
    characterImages: sheets,
    originalCandidate: {base64Img: 'eA==', mimeType: 'image/png'},
  }), /16枚/);
});

test('conflicting roles and unsupported inputs fail explicitly', () => {
  const a = image('same');
  assert.throws(() => buildOpenAIReferencePlan({characterImages: [a], backgroundImage: a, backgroundEnabled: true}), /用途/);
  for (const value of ['', 'https://example.com/a.png', 'data:image/svg+xml;base64,YQ==', 'data:image/png;base64,%%%']) {
    assert.throws(() => normalizeOpenAIImageDataUrl(value), /画像/);
  }
  assert.throws(() => buildOpenAIReferencePlan({characterImages: 'not-an-array'}), /配列/);
});

test('normalizes supported MIME types and whitespace without changing image bytes', () => {
  assert.equal(normalizeOpenAIImageDataUrl(' DATA:IMAGE/PNG;BASE64,Y Q==\n '), image('a'));
  for (const mime of ['jpeg', 'webp']) {
    const input = `data:image/${mime};base64,YQ==`;
    assert.equal(normalizeOpenAIImageDataUrl(input), input);
  }
});

test('rejects oversized and empty original inputs without echoing their data', () => {
  const oversized = `data:image/png;base64,${'A'.repeat(20971520)}`;
  assert.throws(() => normalizeOpenAIImageDataUrl(oversized), error => {
    assert.match(error.message, /上限/);
    assert.doesNotMatch(error.message, /data:image|AAAA/);
    return true;
  });
  assert.throws(() => buildOpenAIReferencePlan({originalCandidate: {base64Img: '', mimeType: 'image/png'}}), /修復元画像/);
});
