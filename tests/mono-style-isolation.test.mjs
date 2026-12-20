import { restoreHandInkBeforeLocal, restoreFocusBefore756 } from './helpers/prompt-policy-normalization.mjs';
import assert from 'node:assert/strict';
import test, { before, after } from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
import { FOCAL_DEPTH_HIERARCHY } from '../src/lib/shared-image-quality.js';
import { GEKIGA_FACE_CONSTRUCTION } from '../src/lib/constants.js';
import { buildActorMediumInstruction } from '../src/lib/panel-utils.js';
import { withoutMosaicRepair } from './helpers/mosaic-isolation.mjs';
import { restorePrePolicyContracts, restorePreSelectionContracts, restoreReviewedShotExecution, restoreReviewedActorMedium } from './helpers/prompt-policy-normalization.mjs';

// Retain the original isolation baseline; normalize only the authorized shared
// focus contract, independently covered by expressive-direction.test.mjs.
// Normalize only the authorized shared scale wording; the separate final-prompt
// regression checks its depth/occlusion/ground-plane and stylization safeguards.
const withoutScaleRepair = (value, context) => restorePrePolicyContracts(restorePreSelectionContracts(withoutMosaicRepair(restoreFocusBefore756(restoreHandInkBeforeLocal(value), { hierarchy: false })), context))
  .replaceAll('Keep required cast once; supporting cast: lower visual emphasis, never miniature bodies; scale follows depth, occlusion and ground plane; preserve scripted size differences and chibi', 'Keep required cast once; supporting cast smaller/lower contrast when Camera/Action permits, not equal portraits')
  .replaceAll('supporting cast: lower visual emphasis, never miniature bodies; scale follows depth, occlusion and ground plane; preserve scripted size differences and chibi', 'supporting cast smaller/lower contrast')
  .replaceAll('脇役縮小禁止。遠近・遮蔽・接地に整合。指定体格差・ちび保持。', 'support smaller/lower-contrast.');
const withoutFocusRepair = (value, context) => withoutScaleRepair(value, context).replaceAll(` ${FOCAL_DEPTH_HIERARCHY}`, '')
  .replaceAll('Rear=head/shoulders/weight;', 'Rear acting=head/shoulders/weight;')
  .replaceAll('Sharp story reactions/props/text. white/black planes', 'Sharp story reactions/props/text. Support/BG thin/quiet; white/black planes')
  .replaceAll('Keep setting/depth/light/identity/tones/gaze/diagonal/negative-space; no glow.',
    'Keep setting/depth/light/identity/tones and gaze/diagonal/negative-space flow; no glow over ink.')
  .replaceAll('crisp story focus; soften nonessential near/far planes in the panel medium; preserve required text and lighting.',
    'crisp foreground, softer background, lighting.');

// This is the accepted COLOR state immediately before the mono-only change,
// not the earlier pre-color-repair baseline. Update only after explicit approval.
const baseline = JSON.parse(readFileSync(new URL('./fixtures/mono-style-isolation-baseline.json', import.meta.url), 'utf8'));
const scenario = readFileSync(new URL(`./fixtures/${baseline.scenarioFixture}`, import.meta.url), 'utf8');
const sha256 = (value, context) => createHash('sha256').update(restoreFocusBefore756(withoutFocusRepair(value, context))).digest('hex');
let server, buildMangaPrompt;
before(async () => {
  server = await createServer({ appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
  ({ buildMangaPrompt } = await server.ssrLoadModule('/src/lib/prompt-assembler.js'));
});
after(async () => { await server?.close(); });

function scenarioFor(input) {
  let panel = 0;
  let text = scenario.replace(/\[EMOTION:\s*[^\]]+\]/g, () => `[EMOTION: ${input.emotions[panel++]}]`);
  assert.equal(panel, 4);
  if (input.ending) text = text.replace(/^Punchline:.*$/m, `Punchline: ${input.ending}`);
  return text;
}

test('mono isolation covers every GEKIGA panel position, other styles, both budgets and the reference exception', () => {
  assert.equal(sha256(scenario), baseline.scenarioSha256, 'the baseline scenario itself must not silently change');
  assert.equal(baseline.records.length, 32);
  for (let position = 0; position < 4; position++) {
    const input = baseline.cases.find(value => value.name === `gekiga-panel-${position + 1}`);
    assert.equal(input.emotions[position], 'GEKIGA');
    assert.deepEqual([...input.emotions].sort(), ['CHIBI_GAG', 'GEKIGA', 'NORMAL', 'WATERCOLOR']);
    for (const providerFamily of ['chatgpt', 'gemini']) {
      for (const colorMode of providerFamily === 'chatgpt' ? ['color'] : ['color', 'monochrome']) {
        for (const budget of [24000, 32000]) {
          assert.ok(baseline.records.some(record => record.case === input.name && record.providerFamily === providerFamily
            && record.colorMode === colorMode && record.promptMaxChars === budget));
        }
      }
    }
  }
  assert.equal(baseline.cases.find(value => value.name === 'reference-style-exception').ending, 'SeriousDocumentary');
});

test('shared-contract normalization never masks a changed rendering recipe or user action', () => {
  const input = baseline.cases.find(value => value.name === 'gekiga-panel-1');
  const prompt = buildMangaPrompt({ ...baseline.options, scenario: scenarioFor(input), providerFamily: 'chatgpt', colorMode: 'color', promptMaxChars: 32000 });
  const recipe = prompt.match(/^Style: .+$/m)?.[0];
  const normalInk = prompt.match(/^NORMAL PANEL RENDERING: .+$/m)?.[0];
  const action = prompt.match(/^Action \(visual only\):.+$/m)?.[0];
  assert.ok(recipe && normalInk && action);
  assert.match(normalInk, /強いGペンタッチ/);
  assert.ok(withoutFocusRepair(prompt).includes(withoutFocusRepair(recipe)));
  assert.ok(withoutFocusRepair(prompt).includes(action));
  for (const unchanged of [recipe, normalInk, action]) {
    assert.notEqual(sha256(prompt.replace(unchanged, `${unchanged} UNAUTHORIZED CHANGE`)), sha256(prompt));
  }
});

test('approved v6.8.9 media deltas preserve unknown changes and user content', () => {
  const mapping = JSON.parse(readFileSync(new URL('./fixtures/selection-shared-contract-normalization.json', import.meta.url), 'utf8'));
  const entries = mapping.entries.filter(entry => entry.name.startsWith('MEDIA_689_'));
  assert.equal(entries.length, 10);
  for (const entry of entries) {
    const context = { providerFamily: entry.providerFamily, colorMode: entry.colorMode };
    const wrap = text => `USER ACTION unchanged\n${text}\nUSER CAMERA unchanged`;
    const expected = restorePreSelectionContracts(wrap(entry.previous), context);
    assert.equal(restorePreSelectionContracts(wrap(entry.current), context), expected, entry.name);
    const altered = entry.current.replace(/\S+/, 'UNAUTHORIZED_CHANGE');
    assert.notEqual(restorePreSelectionContracts(wrap(altered), context), expected, entry.name);
    assert.notEqual(restorePreSelectionContracts(wrap(entry.current + ' UNAUTHORIZED_CHANGE'), context), expected, entry.name);
    assert.match(restorePreSelectionContracts(wrap(entry.current), context), /USER ACTION unchanged/);
    assert.match(restorePreSelectionContracts(wrap(entry.current), context), /USER CAMERA unchanged/);
    if (entry.providerFamily) {
      assert.notEqual(restorePreSelectionContracts(wrap(entry.current), { ...context, providerFamily: 'gemini' }), expected);
      assert.notEqual(restorePreSelectionContracts(wrap(entry.current), { ...context, colorMode: 'color' }), expected);
    }
  }
});

test('actor-medium normalization is exact and preserves unknown recipe changes and user content', () => {
  const mapping = JSON.parse(readFileSync(new URL('./fixtures/selection-shared-contract-normalization.json', import.meta.url), 'utf8'));
  const entries = mapping.entries.filter(entry => /^(?:ACTOR_MEDIUM_|GEKIGA_FACE_|PANEL_NORMAL_)/.test(entry.name));
  assert.equal(entries.length, 21);
  for (const entry of entries) {
    assert.equal(restorePreSelectionContracts(entry.current), entry.previous, entry.name);
    const altered = entry.current.replace(/\S+/, 'UNAUTHORIZED_RECIPE');
    assert.notEqual(altered, entry.current);
    assert.equal(restorePreSelectionContracts(altered), altered, entry.name);
    const before = `Style: USER RECIPE\nAction (visual only): USER ACTION\n${entry.current}\nCamera: USER CAMERA`;
    assert.equal(restorePreSelectionContracts(before), before.replace(entry.current, entry.previous), entry.name);
    if (Object.hasOwn(entry, 'compactPrevious')) {
      const compact = `TYPE: title verified\n${entry.current}\nCamera: USER CAMERA`;
      assert.equal(restorePreSelectionContracts(compact), compact.replace(entry.current, entry.compactPrevious), entry.name);
      assert.equal(restorePreSelectionContracts(compact.replace(entry.current, altered)), compact.replace(entry.current, altered), entry.name);
    }
  }
});

test('new actor construction normalization recognizes only reviewed complete lines', () => {
  for (const mode of ['color', 'monochrome']) for (const style of ['POP_ART', 'WATERCOLOR', 'GEKIGA']) {
    const line = buildActorMediumInstruction(style, mode);
    assert.ok(line);
    const scope = mode === 'color' ? `PANEL STYLE LOCK: ${style};\n` : '';
    assert.equal(restoreReviewedActorMedium(line), mode === 'color' ? line : '');
    const wrapped = `${scope}Action (visual only): USER ACTION\n${line}\nCamera: USER CAMERA`;
    assert.equal(restoreReviewedActorMedium(wrapped), `${scope}Action (visual only): USER ACTION\nCamera: USER CAMERA`);
    for (const unknown of [line + ' UNAUTHORIZED', line.replace('ACTOR MEDIUM', 'UNKNOWN MEDIUM'),
      `Action (visual only): ${line}`, `Camera: ${line}`, `Dialogue: "${line}"`]) {
      assert.equal(restoreReviewedActorMedium(unknown), unknown);
      assert.equal(restoreReviewedActorMedium(scope + unknown), scope + unknown);
    }
    assert.notEqual(sha256(wrapped.replace('USER ACTION', 'CHANGED ACTION')), sha256(wrapped));
    assert.notEqual(sha256(wrapped.replace('USER CAMERA', 'CHANGED CAMERA')), sha256(wrapped));
  }
});

for (const record of baseline.records) {
  test(`color isolation and revised mono contract: ${record.providerFamily}/${record.colorMode}/${record.case}/${record.promptMaxChars}`, () => {
    const input = baseline.cases.find(value => value.name === record.case);
    const prompt = buildMangaPrompt({ ...baseline.options, scenario: scenarioFor(input),
      providerFamily: record.providerFamily, colorMode: record.colorMode, promptMaxChars: record.promptMaxChars });
    if (record.colorMode === 'color') {
      assert.equal(sha256(prompt), record.sha256, 'a non-target color prompt byte changed');
      assert.equal(Buffer.byteLength(withoutFocusRepair(prompt)), record.utf8Bytes);
      assert.equal(withoutFocusRepair(prompt).length, record.characters);
    } else {
      assert.match(prompt, /TONE PLACEMENT:.*lit light skin.*paper white/);
      assert.match(prompt, /middle shadows=screentone; deepest shadows=solid black/);
      assert.match(prompt, /SCREENED SKIN BASE:/);
      assert.match(prompt, /NEUTRAL INK: R=G=B/);
      for (const [,camera] of scenarioFor(input).matchAll(/\[Camera: ([^\]]+)\]/g)) assert.ok(prompt.includes(camera), camera);
      for (const [,dialogue] of scenarioFor(input).matchAll(/「([^」]+)」/g)) assert.ok(prompt.includes(dialogue), dialogue);
      assert.equal((prompt.match(/^## Panel \d+/gm) || []).length, 4);
      if (record.providerFamily === 'chatgpt') assert.ok(prompt.length <= record.promptMaxChars);
    }
    if (input.ending) assert.match(prompt, /REFERENCE-SHEET/);
  });
}

test('OpenAI monochrome keeps neighboring NORMAL, WATERCOLOR and CHIBI media separate after the shared ink revision', () => {
  assert.equal(baseline.nonTargetPanels.length, 8);
  for (const record of baseline.nonTargetPanels) {
    const input = baseline.cases.find(value => value.name === record.case);
    const prompt = buildMangaPrompt({ ...baseline.options, scenario: scenarioFor(input),
      providerFamily: 'chatgpt', colorMode: 'monochrome', promptMaxChars: record.promptMaxChars });
    // Restore only reviewed shot sharing before separating panels, so the
    // exact per-panel style hash retains each shared clause's original scope.
    const panels = restoreReviewedShotExecution(prompt).split(/^## Panel \d+\s*$/m).slice(1);
    assert.equal(panels.length, 4);
    assert.equal(record.panels.length, 3);
    for (const panel of record.panels) {
      const normalized = withoutFocusRepair(panels[panel.panel - 1], { providerFamily: 'chatgpt', colorMode: 'monochrome' });
      const style = input.emotions[panel.panel - 1];
      const medium = { WATERCOLOR: /watercolor|水彩|ink wash/i, CHIBI_GAG: /chibi|deformed|ちび|頭身/i }[style];
      if (style === 'NORMAL') assert.match(prompt, /G-PEN INK DIRECTION: NORMAL default/);
      else { assert.ok(medium); assert.match(normalized, medium); }
      const localPanel = normalized.split('\nSTRICT SCRIPT LOCK:')[0];
      assert.ok(!localPanel.includes(GEKIGA_FACE_CONSTRUCTION), 'GEKIGA anatomy must not leak into another panel');
      assert.match(normalized, /Action \(visual only\):/);
      assert.match(normalized, /Camera:/);
      assert.match(prompt, /PROMPT PRIORITY:.*Camera/);
      assert.match(prompt, /CROSS-PANEL WARDROBE TONE LOCK:/);
      assert.match(prompt, /glasses/);
    }
  }
});

test('only the OpenAI monochrome GEKIGA panel receives structural ink and facial reconstruction', () => {
  for (const input of baseline.cases.filter(value => !value.ending)) {
    for (const promptMaxChars of [24000, 32000]) {
      const prompt = buildMangaPrompt({ ...baseline.options, scenario: scenarioFor(input),
        providerFamily: 'chatgpt', colorMode: 'monochrome', promptMaxChars });
      const panels = prompt.split(/^## Panel \d+\s*$/m).slice(1);
      const gekiga = panels[input.emotions.indexOf('GEKIGA')];
      assert.ok(gekiga.includes(GEKIGA_FACE_CONSTRUCTION));
      assert.doesNotMatch(gekiga, /large solid-black shadow planes/i);
      assert.match(gekiga, /fine dense directional crosshatching ON faces\/hands.*primary/i);
      assert.match(gekiga, /solid black.*local.*secondary/i);
      assert.match(gekiga, /same identity/i);
      assert.match(gekiga, /(?:not|do not retain)[^\n.]*anime/i);
      assert.match(gekiga, /scripted emotion\/gaze\/pose\/Camera/i);
      assert.ok(prompt.length <= promptMaxChars);
    }
  }
});

test('OpenAI monochrome GEKIGA reserves lit light skin without stripping necessary tone roles', () => {
  for (const input of baseline.cases.filter(value => !value.ending)) {
    const prompt = buildMangaPrompt({ ...baseline.options, scenario: scenarioFor(input),
      providerFamily: 'chatgpt', colorMode: 'monochrome', promptMaxChars: 24000 });
    const panels = prompt.split(/^## Panel \d+\s*$/m).slice(1);
    const gekiga = panels[input.emotions.indexOf('GEKIGA')];
    // Assert the actual assembled panel, where the rendering rule reaches the API.
    assert.match(gekiga, /白肌の明部は墨線の間を無地白/);
    assert.match(gekiga, /灰色・網点の下地なし/);
    assert.match(gekiga, /光源に沿う局所影、褐色肌、衣服のトーンは残す/);
    assert.match(gekiga, /crosshatching ON faces\/hands is primary/);
    assert.doesNotMatch(gekiga, /Keep[^\n]*skin\/material tones/);
  }
});
