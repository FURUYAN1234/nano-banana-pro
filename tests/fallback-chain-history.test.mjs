import test from 'node:test';
import assert from 'node:assert/strict';

import { getFallbackChains, FALLBACK_CHAINS, FALLBACK_CHAIN_SOURCE_IDS } from '../src/lib/fallback-chain-history.js';
import {
  OPENAI_SCENARIO_TEXT_MODEL_IDS,
  OPENAI_VISION_MODEL_IDS,
} from '../src/lib/openai-model-routes.js';
import {
  GEMINI_SCENARIO_MODEL_IDS,
  GEMINI_TEXT_MODEL_IDS,
  GEMINI_VISION_MODEL_IDS,
  GEMINI_IMAGE_MODEL_IDS,
} from '../src/lib/gemini-model-routes.js';
import {
  DEFAULT_OPENAI_IMAGE_QUALITY,
  OPENAI_IMAGE_OPTIONS,
  OPENAI_IMAGE_MODEL,
  resolveOpenAIImageOption,
} from '../src/lib/openai-image-settings.js';

const chainModels = (id) => {
  const chain = FALLBACK_CHAINS.find((candidate) => candidate.id === id);
  assert.ok(chain, `missing fallback-chain snapshot: ${id}`);
  return chain.models.map(({ id: modelId }) => modelId);
};

test('Gemini image route, metadata default and Model Chain share Nano Banana 3 without legacy fallback', async () => {
  const { GEMINI_IMAGE_MODEL } = await import('../src/lib/gemini-image-settings.js');
  assert.equal(GEMINI_IMAGE_MODEL, 'gemini-nano-banana-3');
  assert.deepEqual(GEMINI_IMAGE_MODEL_IDS, [GEMINI_IMAGE_MODEL]);
  assert.deepEqual(chainModels('step4-gemini'), [GEMINI_IMAGE_MODEL]);
  assert.match(FALLBACK_CHAINS.find(c => c.id === 'step4-gemini').models[0].note, /Nano Banana 3/);
});

test('the STEP2 OpenAI snapshot starts with the active scenario route', () => {
  assert.strictEqual(FALLBACK_CHAIN_SOURCE_IDS['step2-openai'], OPENAI_SCENARIO_TEXT_MODEL_IDS);
  const snapshot=FALLBACK_CHAINS.find(chain=>chain.id==='step2-openai').models;
  assert.deepEqual(snapshot.filter(m=>m.role==='Selectable').map(m=>m.id),['gpt-6.3-astra','gpt-6.2-astra','gpt-6.2-sol']);
  assert.deepEqual(snapshot.filter(m=>m.role!=='Selectable').map(m=>m.id),OPENAI_SCENARIO_TEXT_MODEL_IDS.filter(id=>!['gpt-6.3-astra','gpt-6.2-astra','gpt-6.2-sol'].includes(id)));
});

test('the STEP1 and STEP3 OpenAI chains use their active routes', () => {
  assert.strictEqual(FALLBACK_CHAIN_SOURCE_IDS['step1-openai'], OPENAI_VISION_MODEL_IDS);
  assert.strictEqual(FALLBACK_CHAIN_SOURCE_IDS['step3-openai'], OPENAI_SCENARIO_TEXT_MODEL_IDS);
  assert.deepEqual(chainModels('step1-openai'), ['gpt-6-luna', 'gpt-5.6-luna']);
  assert.deepEqual(chainModels('step3-openai'), ['gpt-6-luna', 'gpt-5.6-luna']);
});

test('the Gemini Model Chain entries use their active routes', () => {
  assert.strictEqual(FALLBACK_CHAIN_SOURCE_IDS['step1-gemini'], GEMINI_VISION_MODEL_IDS);
  assert.strictEqual(FALLBACK_CHAIN_SOURCE_IDS['step2-gemini'], GEMINI_SCENARIO_MODEL_IDS);
  assert.strictEqual(FALLBACK_CHAIN_SOURCE_IDS['step3-gemini'], GEMINI_TEXT_MODEL_IDS);
  assert.strictEqual(FALLBACK_CHAIN_SOURCE_IDS['step4-gemini'], GEMINI_IMAGE_MODEL_IDS);
  assert.deepEqual(chainModels('step1-gemini'), GEMINI_VISION_MODEL_IDS);
  assert.deepEqual(chainModels('step2-gemini'), GEMINI_SCENARIO_MODEL_IDS);
  assert.deepEqual(chainModels('step3-gemini'), GEMINI_TEXT_MODEL_IDS);
  assert.deepEqual(chainModels('step4-gemini'), GEMINI_IMAGE_MODEL_IDS);
});

test('the STEP4 OpenAI snapshot distinguishes its default model from selectable alternatives', () => {
  const chain = FALLBACK_CHAINS.find((candidate) => candidate.id === 'step4-openai');
  assert.deepEqual(chain.models.map(({ id }) => id), [...new Set([resolveOpenAIImageOption(DEFAULT_OPENAI_IMAGE_QUALITY), ...OPENAI_IMAGE_OPTIONS].map(x => x.model))]);
  assert.equal(chain.models.find(x => x.id === resolveOpenAIImageOption(DEFAULT_OPENAI_IMAGE_QUALITY).model).role, 'Default');
  assert.equal(chain.models.find(x => x.id === OPENAI_IMAGE_MODEL).role, 'Selectable');
  assert.equal(chain.models.some(x => x.role === 'Fallback'), false);
  assert.deepEqual(FALLBACK_CHAIN_SOURCE_IDS['step4-openai'], chain.models.map(({ id }) => id));
});

for (const selected of ['gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6-astra', 'gpt-6-luna']) {
  test(`Model Chain reflects selection ${selected} without changing other routes`, async () => {
    const {getOpenAIScenarioModelRoute}=await import('../src/lib/openai-model-routes.js');
    const chains=getFallbackChains(selected);
    assert.deepEqual(chains.find(c=>c.id==='step2-openai').models.filter(m=>m.role!=='Selectable').map(m=>m.id),getOpenAIScenarioModelRoute(selected));
    assert.equal(chains.find(c=>c.id==='step2-openai').models[0].role,'Primary');
    assert.equal(chains.find(c=>c.id==='step1-openai').models[0].id,'gpt-6-luna');
    assert.equal(chains.find(c=>c.id==='step3-openai').models[0].id,'gpt-6-luna');
  });
}

test('Astra stays visible as selectable when Sol 6.1 is primary', () => {
  const models=getFallbackChains('gpt-6.1-sol').find(c=>c.id==='step2-openai').models;
  assert.equal(models.find(m=>m.id==='gpt-6-astra').role,'Selectable');
  assert.equal(models[0].id,'gpt-6.1-sol');
});

test('Terra 6.1 is selectable in every OpenAI step but never escalates to Sol', () => {
  const chains=getFallbackChains({analysisModelId:'gpt-6.1-terra',scenarioModelId:'gpt-6.1-terra',promptModelId:'gpt-6.1-terra'});
  for (const id of ['step1-openai','step2-openai','step3-openai']) {
    const models=chains.find(c=>c.id===id).models;
    assert.equal(models[0].id,'gpt-6.1-terra');
    assert.ok(models.find(m=>m.id==='gpt-6.1-sol'&&m.role==='Selectable'));
    assert.ok(!models.some(m=>m.id==='gpt-6.1-sol'&&m.role!=='Selectable'));
  }
});
