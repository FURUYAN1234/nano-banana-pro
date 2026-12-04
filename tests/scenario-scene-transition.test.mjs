import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'vite';

const scenarios = [
  ['four-panel', 'usual four-panel mode'],
  ['experimental-manga', 'variable panels'],
  ['book-page-5-continue', 'MCP continuation page'],
];

test('STEP2 prompts consider a readable scene entry and an unoccupied beat without forcing either', async () => {
  const server = await createServer({ appType: 'custom', logLevel: 'silent', server: { middlewareMode: true } });
  try {
    const { getScenarioPrompt } = await server.ssrLoadModule('/src/lib/prompts.js');
    const { buildScenarioDraftPrompt } = await server.ssrLoadModule('/src/lib/scenario-provider.js');
    for (const [scenarioMode, label] of scenarios) {
      const options = {
        scenarioMode,
        inputMode: 'manual',
        manualTopic: '閉館後の分館で返却を済ませた二人が、橋のたもとで翌日の約束をする。',
        punchlineType: 'Auto',
        customLocation: '',
        customOutfit: '',
      };
      const shared = getScenarioPrompt(options);
      const prompt = buildScenarioDraftPrompt(options);
      assert.ok(!shared.includes('場所の切り替えと無言の間'), label);
      assert.ok(prompt.startsWith(shared), label);
      assert.match(prompt, /場所の切り替えと無言の間/, label);
      assert.match(prompt, /同じ場所の続きでは導入を繰り返さない/, label);
      assert.match(prompt, /人物を画面に出さない選択肢/, label);
      assert.match(prompt, /コマ数・台詞・必要な人物の演技を維持/, label);
    }
  } finally {
    await server.close();
  }
});
