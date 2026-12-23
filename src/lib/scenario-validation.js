import {readPageComposition} from './manga-page-composition.js';
import { extractDialogueOnly, extractEmotionStyle, normalizePanelStyleTags } from './panel-utils.js';
import { classifyCameraElevation, isFisheyeCamera } from './composition-variety.js';
import { STYLE_DRAWING_CONTRACTS } from './constants.js';
import { readBookPageMode } from './page-production-contract.js';

const PANEL_NUMBER_MAP = new Map(['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'].map((value, index) => [value, index + 1]));

export const getScenarioPanelCountRange = (scenarioMode = 'four-panel') => {
  const page = readBookPageMode(scenarioMode);
  if (page) return [page.panelCount, page.panelCount];
  if (scenarioMode === 'four-panel') return [4, 4];
  if (scenarioMode === 'experimental-manga') return [4, 8];
  throw new Error('Unknown scenario mode: ' + scenarioMode);
};

// Keep the raw topic intact: panel totals are mode settings, while story facts,
// quoted comics and directions for individual panels remain source material.
export const buildScenarioPanelCountInstruction = (scenarioMode = 'four-panel') => {
  const page = readBookPageMode(scenarioMode);
  if (page) return `【ページ固定のコマ数契約】この本のページは全${page.panelCount}コマ。1から${page.panelCount}まで欠番・重複なく記載し、監査・修正でもコマ数を保つ。原文の事実・全台詞・人物・画風・カメラ・演技とPageCompositionの指定を保持する。`;
  const [min, max] = getScenarioPanelCountRange(scenarioMode);
  return min === max
    ? '【モード固定のコマ数契約】四コマモードは常に全4コマ。自由入力による漫画全体の総コマ数の指定は無視し、モードを変更しない。コマ数指定に従わないことを要望不一致や修正理由にしない。1〜4コマの画風・カメラ・演技・台詞の個別指定は保持する。範囲外のコマ番号を理由にコマを追加しない。物語中の数値・引用・作中漫画のコマ数は削除・改変しない。'
    : '【モード固定のコマ数契約】実験的コマ割りは4〜8コマ。範囲内の総コマ数の指定があれば従い、未指定なら内容に合う必要数を選ぶ。決定済み台本の監査・修正ではそのコマ数を保つ。PageCompositionがあれば制作メタデータとして必ず保持し、大コマ・枠越え・タチキリの指定を削除・任意化しない。原文の物語・引用・数値と各コマの画風・カメラ・演技・台詞は保持する。';
};

const NO_DIALOGUE_RE = /^\s*(?:[-*]\s*)?(?:無言|(?:台詞|セリフ|せりふ)\s*[:：]?\s*(?:なし|無し)|(?:Dialogue\s*:\s*)?(?:none|no\s+dialogue|without\s+dialogue))\s*[。.!]?\s*$/im;

const hasExplicitSilence = panelText => NO_DIALOGUE_RE.test(panelText)
  || [...panelText.matchAll(/^\s*(?:状況|Action)\s*[:：]\s*([^\r\n]+)/gim)].some(([, action]) =>
    action.replace(/「[^」]*」|『[^』]*』|“[^”]*”|"(?:[^"\\]|\\.)*"/gu, '〈引用〉')
      .split(/[。！？]+|[.!?](?=\s|$)/u).some(sentence => NO_DIALOGUE_RE.test(sentence)));

const stripThoughtBlocks = (text) => String(text || '').replace(/<thought>[\s\S]*?<\/thought>/gi, '');

// A saved direction or dialogue can quote a heading inside its own line.
const createPanelHeaderRegex = () => /^[^\S\r\n]*(?:#{1,6}[ \t]+)?(?:\*\*)?(\[[ \t]*([0-9０-９一二三四五六七八九十]+)[ \t]*(?:コマ目|こま目)[^\]\r\n]*\])/gmu;

const normalizePanelNumber = (value) => {
  const normalized = String(value).normalize('NFKC');
  return /^[0-9]+$/.test(normalized) ? Number(normalized) : PANEL_NUMBER_MAP.get(normalized) || null;
};

const findPanelHeaders = (text) => [...text.matchAll(createPanelHeaderRegex())]
  .map((match) => ({
    num: normalizePanelNumber(match[2]),
    numberText: match[2],
    index: match.index,
    header: match[1]
  }));

const NO_DIALOGUE_PLACEHOLDER = '(Characters interact without dialogue in this panel)';

const hasSpeechBubbleDialogue = (panelText, castList) =>
  extractDialogueOnly(panelText, castList) !== NO_DIALOGUE_PLACEHOLDER;

// Room coordinates are production metadata. Keep the saved script intact while parsing acting and speech.
export const stripRoomViewMetadata = text => String(text).replace(/^[ \t]*Room(?:Layout|View):[^\r\n]*(?:\r?\n|$)/gm, '');

export const getScenarioPanelBlocks = (scenarioText, {includeRoomData = false} = {}) => {
  const source = stripThoughtBlocks(scenarioText);
  const text = includeRoomData ? source : stripRoomViewMetadata(source);
  const matches = findPanelHeaders(text);
  return matches.map((match, index) => ({
    num: match.num,
    found: true,
    header: match.header,
    text: normalizePanelStyleTags(text.slice(match.index, matches[index + 1]?.index ?? text.length).trim())
  }));
};

const inspectPanelStructure = (scenarioText, scenarioMode, composition, planMissingLayout = false) => {
  const headers = findPanelHeaders(stripThoughtBlocks(scenarioText));
  const panelCountRange = getScenarioPanelCountRange(scenarioMode);
  const structuralValid = headers.length >= panelCountRange[0] && headers.length <= panelCountRange[1]
    && headers.every((header, index) => header.num === index + 1)
    && (scenarioMode !== 'experimental-manga' || headers.length !== 4 || planMissingLayout
      || Boolean(composition === undefined ? readPageComposition(scenarioText, 4) : composition));
  const expectedCount = Math.min(panelCountRange[1], Math.max(panelCountRange[0], headers.length));
  return {
    structuralValid,
    panelCountRange,
    invalidPanelSequence: structuralValid ? [] : headers.map(header => header.numberText),
    missingPanels: Array.from({ length: expectedCount }, (_, index) => index + 1)
      .filter(num => !headers.some(header => header.num === num))
  };
};

export const assertScenarioPanelStructure = (scenarioText, { scenarioMode = 'four-panel' } = {}) => {
  const structure = inspectPanelStructure(scenarioText, scenarioMode);
  if (structure.structuralValid) { readPageComposition(scenarioText, getScenarioPanelBlocks(scenarioText).length); return true; }
  const range = structure.panelCountRange.join('–');
  const error = new Error('コマ見出しは選択モードの ' + range + ' コマを1から欠番・重複なしの順番で記載してください。');
  error.code = 'PANEL_STRUCTURE_CONTRACT';
  error.scenario = String(scenarioText || '');
  error.qualityScore = 0;
  throw error;
};

// 自動選択の根拠と実際の台本を同じ境界で検証する。推測や既定値で補完しない。
export const resolveAutoScenarioMode = ({ scenario, panelCountReason, fixedPanelCount, provider } = {}) => {
  const panelCount = getScenarioPanelBlocks(scenario).length;
  if (fixedPanelCount != null && panelCount !== fixedPanelCount) {
    const error = new Error(`指定は全${fixedPanelCount}コマですが、台本に${panelCount}コマあります。`);
    error.code = 'PANEL_STRUCTURE_CONTRACT';
    throw error;
  }
  const reason = fixedPanelCount != null ? '利用者の指定'
    : typeof panelCountReason === 'string' ? panelCountReason.trim() : '';
  if (!reason) {
    const error = new Error('内容に基づくコマ数の選択理由がありません。');
    error.code = 'AUTO_PANEL_CHOICE';
    throw error;
  }
  const scenarioMode = provider !== 'gemini' && panelCount === 4 && !readPageComposition(scenario,panelCount) ? 'four-panel' : 'experimental-manga';
  assertScenarioPanelStructure(scenario, { scenarioMode });
  return { scenarioMode, panelCount, reason };
};

export const userRequestsEyeLevel = (userTopic, panelNumber) => {
  const source = String(userTopic || '').normalize('NFKC');
  const negated = /禁止|しない|使わない|用いない|避け|不可|ではなく|でなく|以外|\b(?:not|never|no|avoid)\b/i;
  const userPanel = getScenarioPanelBlocks(source).find(panel => panel.num === panelNumber && panel.found);
  const explicitCamera = userPanel?.text.match(/\[Camera\s*[:：]\s*([^\]]+)\]/i)?.[1];
  if (explicitCamera && !negated.test(explicitCamera) && classifyCameraElevation(explicitCamera) === 'eye') return true;
  const panelNumbers = sentence => [...sentence.matchAll(/([1-8一二三四五六七八])\s*コマ目|(?<![\p{L}\p{N}])P\s*([1-8])(?!\d)/giu)]
    .map(match => normalizePanelNumber(match[1] || match[2]));
  return source.split('\n').some(line => {
    const sentences = line.split(/[。！？、，,;；]/u).map(sentence => sentence.trim()).filter(Boolean);
    return sentences.some((sentence, index) => {
      if (!/(?:アイレベル(?:で|に|の)|eye[ -]level\s+(?:shot|view|camera)|(?:目線(?:の)?高さ|目の高さ)(?:で(?:撮|映|捉|望遠|広角)|の(?:望遠|広角|視点|カメラ|画角|ショット)))/i.test(sentence)
        || negated.test(sentence)) return false;
      const panels = panelNumbers(sentence);
      if (panels.length) return panels.includes(panelNumber);
      if (/全コマ|各コマ|\b(?:all|every) panels?\b/i.test(sentence)) return true;
      // A page outline can put the medium and Camera in neighboring sentences.
      // Bind that Camera only to the immediately preceding numbered panel on the same line.
      const prior = sentences[index - 1] || '';
      if (/^(?:(?:第\s*)?[1-8一二三四五六七八]\s*コマ目|P\s*[1-8](?!\d))/iu.test(prior)) {
        const assigned = panelNumbers(prior);
        return assigned.length === 1 && assigned[0] === panelNumber && !negated.test(prior);
      }
      return /カメラ(?:は|を)/u.test(sentence);
    });
  });
};

// Only the original user input can grant an eye-level exception. Generated
// Camera text is not user authority. Imported/manual scenarios keep their own
// contract; this guard belongs to the automatic scenario-generation boundary.
export const assertGeneratedScenarioCameraContract = (scenarioText, userTopic = '', options = {}) => {
  assertScenarioPanelStructure(scenarioText, options);
  const invalid = getScenarioPanelBlocks(scenarioText).flatMap(panel => {
    const camera = panel.text.match(/\[Camera\s*[:：]\s*([^\]]+)\]/i)?.[1] || '';
    const elevation = classifyCameraElevation(camera);
    const reasons = [];
    if (!panel.found || !camera) reasons.push('Camera指定がありません');
    else if (elevation === 'eye' && !userRequestsEyeLevel(userTopic, panel.num)) reasons.push('本人の明示指定がないアイレベルです');
    else if (elevation !== 'high' && elevation !== 'low' && elevation !== 'eye') reasons.push('俯瞰またはアオリの撮影位置・投影を確認できません（肩越し・レンズ名だけでは高さになりません）');
    if (isFisheyeCamera(camera)) reasons.push('肯定の魚眼指定があります（広角は通常の直線投影で指定してください）');
    return reasons.length ? [{num:panel.num,reasons}] : [];
  });
  if (!invalid.length) return true;
  const error = new Error(invalid.map(panel => `${panel.num}コマ目: ${panel.reasons.join('。')}`).join('。'));
  error.code = 'CAMERA_CONTRACT';
  error.scenario = String(scenarioText || '');
  error.qualityScore = getScenarioPanelBlocks(scenarioText).length - invalid.length;
  throw error;
};

export const assertGeneratedScenarioStyleContract = (scenarioText, options = {}) => {
  assertScenarioPanelStructure(scenarioText, options);
  const invalid = getScenarioPanelBlocks(scenarioText).filter(panel =>
    STYLE_DRAWING_CONTRACTS[extractEmotionStyle(panel.text)]?.automatic === false);
  if (!invalid.length) return true;
  const error = new Error(`${invalid.map(panel => panel.num).join('・')}コマ目: 自動生成の選択対象外の画風です。許可された既存の描法から場面に合うものを選び、Camera・演技・台詞を保持してください。`);
  error.code = 'STYLE_CONTRACT';
  error.scenario = String(scenarioText || '');
  error.qualityScore = getScenarioPanelBlocks(scenarioText).length - invalid.length;
  throw error;
};

export const validateMangaScenario = (scenarioText, castList = '', { scenarioMode = 'four-panel', planMissingLayout = false } = {}) => {
  const panels = getScenarioPanelBlocks(scenarioText);
  let composition = null, compositionError = null;
  try { composition = readPageComposition(scenarioText, panels.length); } catch(error) { compositionError = error.message; }
  const structure = inspectPanelStructure(scenarioText, scenarioMode, composition, planMissingLayout && !compositionError);
  const invalidDialogue = [];
  const hasDialogue = new Map(panels.filter(panel => panel.found).map(panel => {
    try {
      return [panel.num, hasSpeechBubbleDialogue(panel.text, castList)];
    } catch (error) {
      if (error.code !== 'DIALOGUE_SYNTAX') throw error;
      invalidDialogue.push({ panel: panel.num, message: error.message });
      return [panel.num, false];
    }
  }));

  const panelsMissingDialogue = [];
  const silentPanels = [];
  for (const panel of panels) {
    if (panel.found && !hasDialogue.get(panel.num)) {
      (hasExplicitSilence(panel.text) ? silentPanels : panelsMissingDialogue).push(panel.num);
    }
  }

  return {
    ok: !compositionError && structure.structuralValid && panelsMissingDialogue.length === 0 && invalidDialogue.length === 0,
    scenarioMode,
    compositionError,
    ...structure,
    invalidDialogue,
    panelsMissingDialogue,
    silentPanels,
    panels
  };
};

export const formatMangaScenarioValidationIssue = (validation) => {
  const issues = [];
  if (validation.compositionError) issues.push(validation.compositionError);
  if (validation.structuralValid === false || validation.invalidPanelSequence?.length) {
    const range = validation.panelCountRange || [4, 4];
    issues.push(`panel headers must appear exactly once in order 1 through N (${range[0]}–${range[1]} panels); found: ${validation.invalidPanelSequence.join(', ') || 'none'}`);
  }
  for (const issue of validation.invalidDialogue || []) {
    issues.push(`${issue.panel}コマ目: ${issue.message}`);
  }
  if (validation.missingPanels.length) {
    issues.push(`missing panel(s): ${validation.missingPanels.join(', ')}`);
  }
  if (validation.panelsMissingDialogue.length) {
    issues.push(`panel(s) without speech-bubble dialogue: ${validation.panelsMissingDialogue.join(', ')}`);
  }
  return issues.join('; ') || 'unknown scenario validation error';
};
