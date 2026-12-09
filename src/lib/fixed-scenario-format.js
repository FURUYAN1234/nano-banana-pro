import { getScenarioPanelBlocks } from './scenario-validation.js';

const metadataLabels = {
  topic: 'Topic', logline: 'Logline', location: 'Location', visualEvidence: 'VisualEvidence',
  outfit: 'Outfit', punchline: 'Punchline',
};
const metadataKeys = Object.keys(metadataLabels);
const draftKeys = ['thought', 'snsExplanation', ...metadataKeys, 'pageComposition', 'panels'];
const panelKeys = ['heading', 'script'];
const panelSlots = count => Array.from({ length: count }, (_, index) => `panel_${index + 1}`);
const string = { type: 'string' };
const object = properties => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false,
});

export function fixedScenarioResponseFormat(panelCount) {
  const panel = object({
    heading: { ...string, description: 'コマ番号や括弧を含めない短いコマ名。' },
    script: { ...string, description: 'この1コマの画風、Camera、BalloonLayout、状況、演出、台詞。コマ見出しを含めない。' },
  });
  return {
    type: 'json_schema',
    json_schema: {
      name: `manga_fixed_${panelCount}_panel_scenario`, strict: true,
      schema: object({
        thought: string, snsExplanation: string,
        ...Object.fromEntries(metadataKeys.map(key => [key, string])),
        pageComposition: { ...string, description: 'PageCompositionの既存形式のJSON文字列。行頭ラベルを含めない。' },
        panels: object(Object.fromEntries(panelSlots(panelCount).map(key => [key, panel]))),
      }),
    },
  };
}

const hasOnlyKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const singleLine = text => text.replace(/[\r\n]+/g, ' ').trim();

const invalidResponse = (message) => Object.assign(new Error(message), {
  code: 'STRUCTURED_SCENARIO_INVALID', diagnosticContext: { stage: 'step2_fixed_panel_response', validationError: message },
});

// The model supplies content for each slot. The app owns the structural headings.
export function formatFixedScenarioResponse(response, panelCount, provider = 'OpenAI') {
  let draft;
  try { draft = JSON.parse(response.text); }
  catch { throw invalidResponse(`${provider}から指定された形式の台本を受信できませんでした。`); }

  const slots = panelSlots(panelCount);
  if (!hasOnlyKeys(draft, draftKeys) || !hasOnlyKeys(draft.panels, slots)
    || draftKeys.some(key => key !== 'panels' && typeof draft[key] !== 'string')) {
    throw invalidResponse(`${provider}の台本応答に指定した${panelCount}個のコマ欄がそろっていません。`);
  }
  const panels = slots.map((slot, index) => {
    const panel = draft.panels[slot];
    if (!hasOnlyKeys(panel, panelKeys) || panelKeys.some(key => typeof panel[key] !== 'string' || !panel[key].trim())
      || getScenarioPanelBlocks(panel.script).length) {
      throw invalidResponse(`${provider}の台本応答で${index + 1}コマ目の欄を読み取れませんでした。`);
    }
    const heading = singleLine(panel.heading).replaceAll('[', '［').replaceAll(']', '］');
    return `[${index + 1}コマ目: ${heading}]\n${panel.script.trim()}`;
  });
  const manuscript = panels.join('\n\n');
  if (getScenarioPanelBlocks(manuscript).length !== panelCount) {
    throw invalidResponse('台本内の記号がコマの区切りと干渉しています。');
  }
  const composition = singleLine(draft.pageComposition).replace(/^PageComposition\s*[:：]\s*/i, '');
  const explanation = draft.snsExplanation.trim();
  const text = [
    ...(explanation ? ['[SNS_EXPLANATION]', explanation, '[/SNS_EXPLANATION]'] : []),
    ...metadataKeys.filter(key => draft[key].trim()).map(key => `${metadataLabels[key]}: ${singleLine(draft[key])}`),
    'Scenario:',
    ...(composition ? [`PageComposition: ${composition}`] : []),
    manuscript,
  ].join('\n');
  const thought = [response.thought, draft.thought.trim()].filter(Boolean).join('\n\n');
  return { ...response, text, thought };
}
