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

test('STEP2 plans when information becomes visible without changing the shared template or output format', async () => {
  const server = await createServer({ appType: 'custom', logLevel: 'silent', server: { middlewareMode: true } });
  try {
    const { getScenarioPrompt } = await server.ssrLoadModule('/src/lib/prompts.js');
    const { buildScenarioDraftPrompt } = await server.ssrLoadModule('/src/lib/scenario-provider.js');
    const { requestSafeScenarioContent } = await server.ssrLoadModule('/src/lib/scenario-content-policy.js');
    for (const [scenarioMode, label] of scenarios) {
      const options = {
        scenarioMode,
        inputMode: 'manual',
        manualTopic: '整備士が金庫の異音を聞き、扉を開けてようやく中身に気づく。',
        customLocation: '',
        customOutfit: '',
        punchlineType: 'Auto',
      };
      const shared = getScenarioPrompt(options);
      const draft = buildScenarioDraftPrompt(options);
      let sent;
      await requestSafeScenarioContent({
        initialPrompt: draft,
        requestScenario: prompt => {
          sent = prompt;
          return options.manualTopic;
        },
      });
      assert.ok(sent.startsWith(shared), label);
      const addendum = sent.slice(draft.length);
      assert.match(addendum, /何をいつ知るか/, label);
      assert.match(addendum, /まだ見せない/, label);
      assert.match(addendum, /話の引きや見せ場が一読で強く伝わる方/, label);
      assert.match(addendum, /状況欄/, label);
      assert.match(addendum, /明示された開示順.*カメラ.*枠越え.*維持/, label);
    }
  } finally {
    await server.close();
  }
});
