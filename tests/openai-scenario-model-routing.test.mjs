import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {OPENAI_TEXT_MODEL_IDS, OPENAI_VISION_MODEL_IDS} from '../src/lib/openai-model-routes.js';

test('fixed helper and vision routes use maintained models without retired GPT-4 fallbacks', () => {
  for (const route of [OPENAI_TEXT_MODEL_IDS, OPENAI_VISION_MODEL_IDS]) {
    assert.ok(route.includes('gpt-6-luna'));
    assert.ok(route.every(id => !/^gpt-4/.test(id)));
  }
  assert.equal(OPENAI_TEXT_MODEL_IDS[0], 'gpt-6.1-sol');
  assert.ok(OPENAI_VISION_MODEL_IDS.includes('gpt-6.2-astra') && OPENAI_VISION_MODEL_IDS.includes('gpt-6.2-sol'));
});

test('only STEP2 generation and enhancement request the dedicated scenario route', async () => {
  const source = await readFile(new URL('../src/lib/scenario-provider.js', import.meta.url), 'utf8');

  assert.match(
    source,
    /request\(contentPrompt, \[\], scenarioCastContext, onProgress, \{[\s\S]*?timeoutMs: STEP2_TEXT_TIMEOUT_MS,[\s\S]*?modelRoute: 'scenario',[\s\S]*?scenarioModelId,[\s\S]*?useWebSearch: inputMode === 'news'[\s\S]*?\}\)/
  );
  assert.match(source, /callAI\(prompt,images,system,progress,\{\.\.\.options,signal:workSignal\}\)/);
  assert.match(
    source,
    /const options = \{ timeoutMs: STEP2_TEXT_TIMEOUT_MS, modelRoute: 'scenario', scenarioModelId, signal \}/
  );
  assert.match(source, /callAI\(prompt, \[\], context, onProgress, options\)/);
  assert.match(source, /callAI\(buildEnhancementReviewPrompt\(comparison\), \[\], context, onProgress, options\)/);
  assert.match(source, /request\(cameraWorkPrompt, \[bg360ImageParts\], null, onCameraProgress\)/);
});

test('news-category scenarios request web search only through the active OpenAI provider route', async () => {
  const source = await readFile(new URL('../src/lib/scenario-provider.js', import.meta.url), 'utf8');

  assert.match(source, /useWebSearch: inputMode === 'news'/);
  assert.doesNotMatch(source, /callThinkingGemini\(/);
  assert.doesNotMatch(source, /googleSearch/);
});

test('the OpenAI text client tries GPT-6 before stable text fallbacks only for the scenario route', async () => {
  const [source, routeSource] = await Promise.all([
    readFile(new URL('../src/lib/openai-text.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/lib/openai-model-routes.js', import.meta.url), 'utf8'),
  ]);

  assert.match(routeSource, /openai-scenario-models\.json/);
  assert.match(routeSource, /OPENAI_SCENARIO_TEXT_MODEL_IDS = OPENAI_SCENARIO_MODEL_OPTIONS\.map/);
  assert.match(source, /options\.modelRoute === 'scenario'\s*\? getOpenAIScenarioModelRoute\(options\.scenarioModelId\)/);
  assert.doesNotMatch(routeSource, /OPENAI_VISION_MODEL_IDS = \[\s*'gpt-(?:5\.6|6-astra)'/);
});

test('the text client starts a fixed STEP2 selection and only uses its lower fallbacks', async () => {
  const source = await readFile(new URL('../src/lib/openai-text.js', import.meta.url), 'utf8');

  assert.match(source, /getOpenAIScenarioModelRoute/);
  assert.match(source, /options\.modelRoute === 'scenario'\s*\? getOpenAIScenarioModelRoute\(options\.scenarioModelId\)/);
});

test('the text router follows the connected API session after a Vite update', async () => {
  const source = await readFile(new URL('../src/lib/ai-provider.js', import.meta.url), 'utf8');

  assert.match(source, /import \{ getApiSessionSnapshot \} from '\.\/api-session';/);
  assert.match(source, /const session = getApiSessionSnapshot\(\);/);
  assert.match(source, /session\.credentialPresent \? session\.provider : activeEngine/);
  assert.match(source, /const effectiveEngine = getActiveEngine\(\);/);
});
