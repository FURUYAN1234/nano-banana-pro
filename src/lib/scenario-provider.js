import { isNativePageMode, readBookPageMode } from './page-production-contract.js';
import { callAI } from './ai-provider';
import {readPageComposition, samePageComposition, normalizeGeneratedPageComposition, selectGeneratedPageLayout, assertGeneratedPageComposition, scenarioPageCompositionInstruction, SCENARIO_PAGE_COMPOSITION, buildRecentPageCompositionContext, GENERATED_LAYOUT_CANDIDATE_INSTRUCTION} from './manga-page-composition.js';
import { inheritOmittedPageCompositionFields } from './step2-layout-repair.js';
import { assertGeminiDraftComplete, GEMINI_DRAFT_CHECK, prepareGeminiDraft } from './gemini-scenario-draft.js';
import { getApiWorkSignal, throwIfApiWorkCancelled } from './api-work-cancellation.js';
import {
  splitSnsExplanation,
  buildSnsExplanation,
  cleanScenarioTopic,
  hasInputMethodMetadata,
  stripInputMethodMetadata,
  sanitizeInputMethodMetadata
} from './sns-explanation.js';
import { getReactionGuidelines } from './knowledge';
import { getScenarioPrompt } from './prompts';
import { clockDialDirection } from './clock-dial.js';
import { cropEquirectangular } from './panorama360';
import { applyManualStagingLocks } from './manual-staging';
import { createDynamicLocationPlan, requestSafeScenario } from './location-policy';
import {
  assertSafeScenarioContent,
  requestSafeScenarioContent,
  SAFE_CONTENT_RETRY_INSTRUCTION
} from './scenario-content-policy';
import {
  SCENARIO_ENHANCEMENT_CATEGORIES,
  buildScenarioEnhancementPrompt,
  runValidatedScenarioEnhancement
} from './scenario-enhancement';
import { buildEnhancementReviewPrompt, parseEnhancementReview } from './scenario-enhancement-review.js';
import {
  assertManualTopicExclusions,
  MANUAL_TOPIC_EXCLUSION_RETRY_INSTRUCTION
} from './manual-topic-exclusions';
import {
  assertSeasonalOutfit,
  buildScenarioCastContext,
  getSeasonContext,
  SEASONAL_OUTFIT_RETRY_INSTRUCTION
} from './seasonal-outfit';
import {
  assertScenarioPanelStructure,
  resolveAutoScenarioMode,
  getScenarioPanelBlocks,
  assertGeneratedScenarioCameraContract,
  assertGeneratedScenarioStyleContract,
  formatMangaScenarioValidationIssue,
  validateMangaScenario
} from './scenario-validation';
import { isDocumentaryEnding, resolveGeneratedEnding, resolveScenarioComedyTone } from './ending-mode-policy';
import { classifyTopicTreatment, resolveAutoEndingType } from './serious-topic-policy';
import {
  assertDocumentarySourceFidelity,
  attachDocumentarySourceFacts,
  DOCUMENTARY_SOURCE_FIDELITY_RETRY_INSTRUCTION,
  normalizeDocumentaryScenarioTimeline,
  selectDocumentarySourceText
} from './documentary-source-fidelity';
import { runScenarioPayoffGate } from './scenario-payoff-quality.js';
import { fixedScenarioResponseFormat, formatFixedScenarioResponse } from './fixed-scenario-format.js';

const STEP2_TEXT_TIMEOUT_MS = 600_000;

export const assertScenarioCameraWork = (cameraWork, panelCount) => {
  if (!Array.isArray(cameraWork?.panels) || cameraWork.panels.length !== panelCount
    || cameraWork.panels.some((panel, index) => panel.panel !== index + 1
      || !Number.isFinite(panel.yaw) || !Number.isFinite(panel.pitch) || !Number.isFinite(panel.fov))) {
    throw new Error('360°カメラ設定のコマ数・順番・角度がシナリオと一致しませんでした。');
  }
  return true;
};

const scenarioRetryLabels = {
  SAFE_LOCATION: '安全な舞台設定',
  SCENARIO_CONTENT: 'シナリオ本文の表現衛生',
  INPUT_MODE_LABEL_LEAK: '入力モードUIラベルの隔離',
  SEASONAL_OUTFIT: '題材に基づく服装選定と季節整合性',
  MANUAL_TOPIC_EXCLUSION: '手動入力の禁止条件',
  DOCUMENTARY_SOURCE_FIDELITY: '原文の数値・時系列',
  DIALOGUE_CONTRACT: '各コマの吹き出しセリフ',
  CAMERA_CONTRACT: '自動構成の非アイレベル・カメラ投影',
  STYLE_CONTRACT: '自動構成で使用できる画風',
  AUTO_PANEL_CHOICE: '内容に基づくコマ数の選択理由',
  GEMINI_INCOMPLETE_BALLOONS: '最終コマの吹き出し情報',
  PANEL_STRUCTURE_CONTRACT: '選択モードのコマ数と連番',
  PAGE_COMPOSITION_CONTRACT: 'シナリオで決めたページ演出'
};

const getManualTopicAnchor = (manualTopic = '') => {
  const sourceLines = String(manualTopic || '')
    .replace(/https?:\/\/\S+/giu, ' ')
    .split(/\r?\n/u)
    .map((line) => cleanScenarioTopic(line).replace(/^\s*(?:[#>*-]+|トピック\s*[:：])\s*/u, '').trim())
    .filter(Boolean);
  return (sourceLines[0] || '指定された題材').slice(0, 80);
};

export const sanitizeInputModeLabelLeak = ({ scenario = {}, manualTopic = '' } = {}) => {
  const sourceText = String(manualTopic || '').normalize('NFKC');
  if (!sourceText || hasInputMethodMetadata(sourceText)) return { ...scenario };

  const sanitizeField = (value) => {
    const original = String(value || '');
    if (!hasInputMethodMetadata(original)) return original;
    return stripInputMethodMetadata(original)
      ? sanitizeInputMethodMetadata(original).trim()
      : '';
  };

  return {
    ...scenario,
    topic: hasInputMethodMetadata(String(scenario.topic || ''))
      ? getManualTopicAnchor(manualTopic)
      : String(scenario.topic || ''),
    logline: sanitizeField(scenario.logline),
    location: sanitizeField(scenario.location),
    visualEvidence: sanitizeField(scenario.visualEvidence),
    outfit: sanitizeField(scenario.outfit),
    punchline: sanitizeField(scenario.punchline),
    scenario: sanitizeField(scenario.scenario)
  };
};

export const assertNoInputModeLabelLeak = ({ scenario = {}, manualTopic = '' } = {}) => {
  const sourceText = String(manualTopic || '').normalize('NFKC');
  if (!sourceText || hasInputMethodMetadata(sourceText)) return true;

  const generatedText = [
    scenario.topic,
    scenario.logline,
    scenario.location,
    scenario.visualEvidence,
    scenario.outfit,
    scenario.punchline,
    scenario.scenario
  ].filter(Boolean).join('\n').normalize('NFKC');
  if (!hasInputMethodMetadata(generatedText)) return true;

  const error = new Error('ユーザーの題材にない入力モードUIラベルがシナリオへ混入しました。');
  error.code = 'INPUT_MODE_LABEL_LEAK';
  error.qualityScore = 0;
  throw error;
};

export const DIALOGUE_CONTRACT_RETRY_INSTRUCTION = `DIALOGUE CONTRACT RETRY:
The previous scenario cannot be compiled into speech bubbles. Rewrite the complete scenario from scratch.
Each speaking panel must contain at least one standalone dialogue line in exactly this form after its visual situation:
キャラ名「短いセリフ。」
Pair every opening and closing dialogue quote. The outer speaker label stays outside the spoken text; do not duplicate it inside the quotation. Preserve legitimate quoted speech within the dialogue.
Do not embed spoken dialogue inside 状況, Action, 表情, 演出, 背景, or other visual-direction lines. For an intentionally silent beat, write セリフなし on its own line instead. Preserve explicitly requested silence; never invent speech to satisfy validation. Preserve the requested topic, cast, selected panel count and sequence, and output format.`;

export const assertMangaScenarioDialogueContract = (scenarioText, castList, options = {}) => {
  const validation = validateMangaScenario(scenarioText, castList, options);
  if (validation.ok) return true;

  const error = new Error(formatMangaScenarioValidationIssue(validation));
  error.code = 'DIALOGUE_CONTRACT';
  error.qualityScore = 0;
  throw error;
};

const assertScenarioCheck = (code, check) => {
  try {
    check();
  } catch (error) {
    error.code ||= code;
    throw error;
  }
};

const validateScenarioForRetry = ({
  scenario,
  scenarioMode = 'four-panel',
  punchlineType,
  manualTopic,
  seasonContext,
  contextText,
  wardrobeSourceText,
  documentarySourceText,
  customOutfit,
  castList
}) => {
  const checks = [
    ['PANEL_STRUCTURE_CONTRACT', () => assertScenarioPanelStructure(scenario.scenario, { scenarioMode })],
    ['PAGE_COMPOSITION_CONTRACT', () => {
      if(isNativePageMode(scenarioMode))assertGeneratedPageComposition(scenario.scenario,getScenarioPanelBlocks(scenario.scenario).length,{scenarioMode,sourceDirection:manualTopic || ''});
    }],
    ['CAMERA_CONTRACT', () => assertGeneratedScenarioCameraContract(scenario.scenario, manualTopic, { scenarioMode })],
    ['STYLE_CONTRACT', () => assertGeneratedScenarioStyleContract(scenario.scenario, { scenarioMode })],
    ['SCENARIO_CONTENT', () => assertSafeScenarioContent(scenario)],
    ...(manualTopic ? [[
      'INPUT_MODE_LABEL_LEAK',
      () => assertNoInputModeLabelLeak({ scenario, manualTopic })
    ]] : []),
    ...(isDocumentaryEnding(punchlineType) ? [[
      'DOCUMENTARY_SOURCE_FIDELITY',
      () => assertDocumentarySourceFidelity({
        sourceText: documentarySourceText,
        scenarioText: scenario.scenario
      })
    ]] : []),
    ['SEASONAL_OUTFIT', () => assertSeasonalOutfit({
      outfit: scenario.outfit,
      seasonContext,
      contextText,
      wardrobeSourceText,
      customOutfit
    })],
    ['MANUAL_TOPIC_EXCLUSION', () => assertManualTopicExclusions(scenario.scenario, manualTopic)],
    ['DIALOGUE_CONTRACT', () => assertMangaScenarioDialogueContract(scenario.scenario, castList, { scenarioMode })]
  ];
  const failures = [];
  let skipped = 0;
  const structureDependent = new Set(['PAGE_COMPOSITION_CONTRACT', 'CAMERA_CONTRACT', 'STYLE_CONTRACT', 'DIALOGUE_CONTRACT']);
  for (const [code, check] of checks) {
    // These inspectors also parse page geometry. Report that cause once, rather
    // than presenting the same malformed JSON as camera/style/dialogue errors.
    if (structureDependent.has(code) && failures.some(f => ['PANEL_STRUCTURE_CONTRACT', 'PAGE_COMPOSITION_CONTRACT'].includes(f.code))) {
      skipped += 1;
      continue;
    }
    try {
      assertScenarioCheck(code, check);
    } catch (error) {
      failures.push({ code: error.code, message: error?.message || code });
    }
  }
  if (failures.length > 0) {
    const error = new Error(failures.map(({ message }) => message).join(' / '));
    error.code = failures[0].code;
    error.qualityScore = checks.length - failures.length - skipped;
    error.qualityIssues = failures;
    error.scenario = scenario.scenario;
    throw error;
  }
  return true;
};

export const formatScenarioRetryProgress = ({ code, message, nextAttempt, maxAttempts } = {}) => {
  const label = scenarioRetryLabels[code] || 'シナリオ出力';
  const attemptPrefix = nextAttempt && maxAttempts ? `試行 ${nextAttempt}/${maxAttempts}: ` : '';
  const reason = message ? ` 理由: ${message}` : '';
  return `${attemptPrefix}「${label}」の品質検証に通らなかったため、改善条件を追加してシナリオを再生成します...${reason}`;
};

const scenarioQualityRetryInstructions = {
  STYLE_CONTRACT: 'STYLE CONTRACT RETRY: Use only the offered automatic drawing palette: NORMAL, GEKIGA, WATERCOLOR, POP_ART, SKETCH, CHIBI_GAG. Respect the selected mode constraints. Keep the Camera, dialogue, cast, action and story; choose an available medium that fits the scene, without a fixed rotation or count quota.',
  SCENARIO_CONTENT: SAFE_CONTENT_RETRY_INSTRUCTION,
  INPUT_MODE_LABEL_LEAK: 'INPUT MODE LABEL RETRY: Rewrite the complete scenario using only the user-provided subject matter. Do not copy interface labels, input-method metadata, placeholder names, or prior-session topics into any output field.',
  DOCUMENTARY_SOURCE_FIDELITY: DOCUMENTARY_SOURCE_FIDELITY_RETRY_INSTRUCTION,
  SEASONAL_OUTFIT: SEASONAL_OUTFIT_RETRY_INSTRUCTION,
  MANUAL_TOPIC_EXCLUSION: MANUAL_TOPIC_EXCLUSION_RETRY_INSTRUCTION,
  DIALOGUE_CONTRACT: DIALOGUE_CONTRACT_RETRY_INSTRUCTION,
  CAMERA_CONTRACT: 'CAMERA CONTRACT RETRY: Preserve the story, cast, dialogue, action and explicit USER camera choices. For every automatically designed panel write a physical high or low viewpoint and visible projection in [Camera:]. OTS, lens names, tilt or gaze alone do not specify elevation. No eye-level unless the original user explicitly requests it for that panel. Do not use fisheye: wide-angle remains allowed with rectilinear projection, without a circular lens border or barrel distortion. Do not treat the previous AI-written Camera as a user lock. Choose elevation, azimuth, distance and lens from the story; no fixed shot rotation or shot-count quota.'
};

// [v3.85-alpha] シナリオ生成と強化ロジックの外部モジュール化

export const parseScenarioResponse = (result, {
  randomCategory,
  inputMode,
  manualTopic,
  searchTopic
}) => {
  const fallbackTopic = inputMode === 'manual'
    ? (String(manualTopic || '').trim() || '指定された題材')
    : (String(randomCategory || searchTopic || '').trim() || '題材');
  let parsedData = { topic: fallbackTopic, scenario: '' };
  result = { ...result, text: splitSnsExplanation(result.text).text };

  try {
    const titleMatch = result.text.match(/Topic:\s*(.+)/i);
    const loglineMatch = result.text.match(/Logline:\s*(.+)/i);
    const locationMatch = result.text.match(/Location:\s*(.+)/i);
    const visualEvidenceMatch = result.text.match(/VisualEvidence:\s*(.+)/i);
    const outfitMatch = result.text.match(/Outfit:\s*(.+)/i);
    const punchlineMatch = result.text.match(/Punchline:\s*(.+)/i);
    const scenarioMatch = result.text.match(/Scenario:\s*([\s\S]+)/i);

    if (scenarioMatch) {
      parsedData.topic = titleMatch ? titleMatch[1].trim() : fallbackTopic;
      parsedData.topic = parsedData.topic.replace(/^Topic:\s*/i, '').trim();
      parsedData.logline = loglineMatch ? loglineMatch[1].trim() : '';
      parsedData.location = locationMatch ? locationMatch[1].trim() : '';
      parsedData.visualEvidence = visualEvidenceMatch ? visualEvidenceMatch[1].trim() : '';
      parsedData.outfit = outfitMatch ? outfitMatch[1].trim() : '';
      parsedData.punchline = punchlineMatch ? punchlineMatch[1].trim() : '';
      parsedData.panelCountReason = result.text.match(/^[ \t]*PanelCountReason:[ \t]*([^\r\n]*)/im)?.[1]?.trim() || '';
      parsedData.scenario = scenarioMatch[1].trim();
    } else {
      const jsonMatch = result.text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const json = JSON.parse(jsonMatch[0]);
        parsedData.topic = json.topic || fallbackTopic;
        parsedData.location = json.location || '';
        parsedData.visualEvidence = json.visualEvidence || '';
        parsedData.outfit = json.outfit || '';
        parsedData.logline = json.logline || '';
        parsedData.punchline = json.punchline || '';
        parsedData.panelCountReason = json.panelCountReason || '';
        parsedData.scenario = json.scenario || result.text;
      } else {
        if (result.text.length < 20) throw new Error('AI returned empty or invalid response.');
        parsedData.topic = fallbackTopic;
        parsedData.location = '';
        parsedData.scenario = result.text;
      }
    }
  } catch (error) {
    console.warn('Parse warning:', error);
    parsedData.location = '';
    parsedData.scenario = result.text;
    parsedData.topic = fallbackTopic;
  }

  const authoredComposition = result.text.match(/^[ \t]*PageComposition[ \t]*[:：][^\r\n]+/m)?.[0]?.trim();
  if (authoredComposition && !/^[ \t]*PageComposition[ \t]*[:：]/m.test(parsedData.scenario)) {
    parsedData.scenario = authoredComposition + '\n' + parsedData.scenario;
  }
  if (inputMode === 'manual') {
    parsedData.scenario = applyManualStagingLocks(parsedData.scenario, manualTopic);
  }

  parsedData.topic = cleanScenarioTopic(parsedData.topic);
  return parsedData;
};

/**
 * ニュースカテゴリまたは手動トピックから4コマ漫画のシナリオを生成する
 */
const SCENARIO_SCENE_TRANSITION_RULES = `【場所の切り替えと無言の間】
- 場所が初めて出るか切り替わるときは、読者が移動先を見失いそうなら、その場所に固有の形・光・道具などを、次の行動が始まる時点までに画面に入れる。人物の演技と同じコマで伝えてよい。同じ場所の続きでは導入を繰り返さない。指定のロケーションや資料の事実は変更しない。
- 返答を待つ時間、動作の余韻、場面のつながりを物や環境の変化だけで読ませられるときは、人物を画面に出さない選択肢も考える。採用するコマはCameraの向きと注視対象、状況の「人物の映り込みなし」、セリフなし、BalloonLayout: []を揃える。無人のコマを入れるために新しい出来事を作らず、コマ数・台詞・必要な人物の演技を維持する。`;
// Keep the shared scenario template stable for Story Maker callers. The app
// adds its own directing guidance only when it requests a new draft.
export const buildScenarioDraftPrompt = options => {
  const topic = [options.manualTopic, options.randomCategory, options.documentarySourceText].filter(Boolean).join('\n');
  const dial = clockDialDirection(topic);
  const layoutCandidates = options.autoSelectPanelCount || options.scenarioMode === 'experimental-manga';
  return `${getScenarioPrompt(options)}\n\n${SCENARIO_SCENE_TRANSITION_RULES}`
    + (layoutCandidates ? `\n\n${GENERATED_LAYOUT_CANDIDATE_INSTRUCTION}` : '')
    + (dial ? `\n${dial} 読みが物語を進めるコマの状況欄に、各針がどの目盛を指すかを書く。` : '');
};

export async function generateScenario({
  bookOutlineExpansion = false,
  provider = 'openai',
  scenarioMode = 'four-panel',
  autoSelectPanelCount = false,
  fixedPanelCount,
  recentScenarios = [],
  recentPageCompositions = [],
  referenceAssetContext = '',
  mosaicCopyrightedCharacters = true,
  castList,
  categories,
  inputMode,
  manualTopic,
  searchTopic,
  targetDate,
  customLocation,
  customOutfit,
  punchlineType,
  bg360Image,
  bg360Analysis,
  bg360Enabled,
  bg360ImageParts,
  styleJson,
  scenarioModelId,
  onProgress,
  onCameraProgress
}) {
  const workSignal = getApiWorkSignal();
  throwIfApiWorkCancelled(workSignal);
  const request = async (prompt, images, system, progress, options = {}) => {
    throwIfApiWorkCancelled(workSignal);
    const result=await callAI(prompt,images,system,progress,{...options,signal:workSignal});
    throwIfApiWorkCancelled(workSignal);
    return result;
  };
  if (fixedPanelCount != null && (!autoSelectPanelCount || ![4, 5, 6, 7, 8].includes(fixedPanelCount))) {
    throw new RangeError('全自動の指定コマ数は4〜8の整数を選んでください。');
  }
  // 1. カテゴリの決定
  let randomCategory = "";
  if (inputMode === 'manual') {
    randomCategory = String(manualTopic || '').trim();
  } else {
    const activeCats = categories.filter(c => c.checked);
    if (activeCats.length > 0) {
      randomCategory = activeCats.map(c => c.keywords).join(' ');
    } else {
      randomCategory = "最新ニュース";
    }
  }

  // 除外キーワード
  const searchTopicKeywords = `${randomCategory} -AI -人工知能 -ChatGPT -Gemini -生成AI -ロボット -テクノロジー -スマホ -IT`;

  // 2. ニュースコンテキストまたは手動入力処理
  let newsContext = "";
  let extractedArticleText = "";
  if (inputMode === 'manual') {
    newsContext = `
    【ユーザー提供トピック/URL】:
    ${manualTopic}
    
    (扱い): 上記はユーザー提供のトピックまたはメモであり、外部事実として断定しない。入力文に書かれた内容だけを材料にシナリオを作成せよ。
    URLが含まれる場合も、本文の取得に成功したときだけその抽出内容を使い、取得できなければURLの内容を推測・補完してはならない。
    `;

    const urlRegex = /(https?:\/\/[^\s]+)/g;
    const urls = manualTopic.match(urlRegex);
    if (urls && urls.length > 0) {
      onProgress(`手動入力内にURLを検出: ${urls[0]}\n> プロキシ経由でコンテンツを取得中...`);
      try {
        const response = await fetch(`https://api.codetabs.com/v1/proxy/?quest=${encodeURIComponent(urls[0])}`, { signal: workSignal });
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        const html = await response.text();

        const parser = new DOMParser();
        const doc = parser.parseFromString(html, "text/html");
        const scripts = doc.querySelectorAll('script, style');
        scripts.forEach(s => s.remove());

        const textElements = doc.querySelectorAll('h1, h2, h3, h4, p, li, article, section');
        let extractedText = "";
        textElements.forEach(el => {
          if (el.textContent.trim()) {
            extractedText += el.textContent.trim() + "\n";
          }
        });

        if (!extractedText.trim()) {
          extractedText = doc.body.textContent || "";
        }

        const cleanText = extractedText.replace(/\s+/g, ' ').substring(0, 3000);
        extractedArticleText = cleanText;
        onProgress(`コンテンツ抽出完了 (${cleanText.length}文字)。注入中...`);
        newsContext = `
        【指定URLから独自のスクレイピングで抽出した内容】:
        ${cleanText}
        
        (指示): 上記はユーザーが入力したURL（ ${urls[0]} ）から直接抽出した本文テキストである。この内容を「最も重要な一次情報ソース」として扱い、内容を要約・反映させた上でシナリオを作成せよ。
        `;
      } catch (fetchErr) {
        throwIfApiWorkCancelled(workSignal);
        console.error("URL Fetch Error: ", fetchErr);
        onProgress(`警告: URLコンテンツの取得に失敗しました (${fetchErr.message})。URLの内容は使用せず、ユーザー入力の本文だけでシナリオを作成します。`);
      }
    }
  }

  // 3. ロケーション決定（背景詳細は軽量運用）
  const backgroundLocation = bg360Image && bg360Analysis && bg360Enabled
    ? bg360Analysis.location
    : '';
  const locationPlan = createDynamicLocationPlan({
    customLocation,
    backgroundLocation,
    backgroundDetails: backgroundLocation ? bg360Analysis : null
  });
  onProgress('舞台を決定中...\n> Locationを定め、背景詳細より人物の手・腕・小道具と吹き出しの正確さを優先します。');
  const ragReactions = getReactionGuidelines();

  // Autoは題材の扱いを先に決め、深刻な題材をギャグ候補へ送らない。
  let activePunchlineType = punchlineType === 'PsychoHorror' ? 'Surreal' : punchlineType;
  if (punchlineType === 'GagAuto') {
    activePunchlineType = resolveAutoEndingType('');
  }
  if (!punchlineType || punchlineType === 'Auto') {
    const autoEndingSource = [
      inputMode === 'manual' ? manualTopic : randomCategory,
      extractedArticleText,
      newsContext,
      searchTopic
    ].filter(Boolean).join('\n');
    const treatment = classifyTopicTreatment(autoEndingSource);
    activePunchlineType = resolveAutoEndingType(autoEndingSource);
    onProgress(`題材判定: ${treatment.level} → ${treatment.tone === 'serious' ? 'シリアス' : 'ギャグ'}系で構成します。`);
  }

  const activeComedyTone = resolveScenarioComedyTone(activePunchlineType);
  onProgress(`📝 演出設計: [オチ] ${activePunchlineType} / [トーン] ${activeComedyTone === 'Auto' ? '題材・明示演出に合わせて設計' : activeComedyTone}`);

  if (styleJson) {
    onProgress(`📝 [作風適用] 外部JSONの作風『${styleJson.style_name}』をシナリオ構成に注入します...`);
  }

  // 4. シナリオプロンプトの構築とAPI呼び出し
  const seasonContext = getSeasonContext({ targetDate, inputMode });
  const scenarioCastContext = [buildScenarioCastContext(castList), referenceAssetContext].filter(Boolean).join('\n\n');
  // Generated roles/location cannot serve as evidence for their own wardrobe.
  const wardrobeSourceText = [
    inputMode === 'manual' ? manualTopic : randomCategory,
    extractedArticleText, customLocation, backgroundLocation
  ].filter(Boolean).join('\n');
  const documentarySourceText = selectDocumentarySourceText({
    inputMode,
    manualTopic,
    extractedArticleText
  });
  const scenarioPrompt = buildScenarioDraftPrompt({
    bookOutlineExpansion,
    documentarySourceText,
    scenarioMode,
    autoSelectPanelCount,
    fixedPanelCount,
    recentScenarios,
    recentPageCompositions,
    mosaicCopyrightedCharacters,
    randomCategory,
    targetDate,
    inputMode,
    manualTopic,
    newsContext,
    searchTopicKeywords,
    bg360Image,
    bg360Analysis,
    bg360Enabled,
    customLocation,
    customOutfit,
    locationPlan,
    ragReactions,
    punchlineType: activePunchlineType,
    comedyTone: activeComedyTone,
    styleJson
  });
  // Automatic pages can use any supported panel count. Prepare the draft before
  // the safety and quality gates, then classify its validated layout inside the retry loop.
  const draftMode = autoSelectPanelCount ? 'experimental-manga' : scenarioMode;
  const geminiPageDraft = provider === 'gemini' && draftMode === 'experimental-manga';
  const responseFormat = fixedPanelCount == null ? undefined : fixedScenarioResponseFormat(fixedPanelCount);
  const geminiFixedSchema = provider === 'gemini' ? responseFormat?.json_schema.schema : null;
  const safeScenarioResult = await requestSafeScenario({
    initialPrompt: geminiPageDraft ? scenarioPrompt + '\n\n' + GEMINI_DRAFT_CHECK : scenarioPrompt,
    requestScenario: (prompt) => requestSafeScenarioContent({
      initialPrompt: prompt,
      requestScenario: async (contentPrompt) => {
        if (geminiFixedSchema) {
          contentPrompt += '\n\n出力は次のスキーマに合うJSONオブジェクト一つ。台詞・Camera・BalloonLayoutは各欄の原稿内に入れる。\n'
            + JSON.stringify(geminiFixedSchema);
        }
        const response = await request(contentPrompt, [], scenarioCastContext, onProgress, {
          timeoutMs: STEP2_TEXT_TIMEOUT_MS,
          modelRoute: 'scenario',
          scenarioModelId,
          useWebSearch: inputMode === 'news',
          ...(geminiFixedSchema ? { responseFormat: 'json_object' } : responseFormat ? { responseFormat } : {}),
        });
        return responseFormat ? formatFixedScenarioResponse(response, fixedPanelCount, geminiFixedSchema ? 'Gemini' : 'OpenAI') : response;
      },
      maxAttempts: 1
    }).then(({ response }) => response),
    parseScenario: (response) => {
      const parsedScenario = parseScenarioResponse(response, {
        randomCategory,
        inputMode,
        manualTopic,
        searchTopic
      });
      if (isNativePageMode(draftMode)) {
        parsedScenario.scenario = normalizeGeneratedPageComposition(parsedScenario.scenario);
      }
      if (draftMode === 'experimental-manga') {
        const panelTexts = getScenarioPanelBlocks(parsedScenario.scenario).map(panel => panel.text);
        parsedScenario.scenario = selectGeneratedPageLayout(parsedScenario.scenario, panelTexts,
          {sourceDirection: inputMode === 'manual' ? manualTopic : ''});
        if (geminiPageDraft) {
          parsedScenario.scenario = prepareGeminiDraft(parsedScenario.scenario, inputMode === 'manual' ? manualTopic : '');
        }
      }
      if (isDocumentaryEnding(activePunchlineType)) {
        parsedScenario.scenario = normalizeDocumentaryScenarioTimeline(
          parsedScenario.scenario,
          documentarySourceText
        );
        parsedScenario.scenario = attachDocumentarySourceFacts(
          parsedScenario.scenario,
          documentarySourceText,
          { scenarioMode: draftMode }
        );
      }
      return parsedScenario;
    },
    validateScenario: (parsedScenario) => {
      if (geminiPageDraft) assertGeminiDraftComplete(parsedScenario.scenario);
      if (autoSelectPanelCount) {
        parsedScenario.panelCountDecision = resolveAutoScenarioMode({
          provider,
          scenario: parsedScenario.scenario,
          panelCountReason: parsedScenario.panelCountReason,
          fixedPanelCount
        });
      }
      return validateScenarioForRetry({
        scenarioMode: parsedScenario.panelCountDecision?.scenarioMode || scenarioMode,
        scenario: parsedScenario,
        punchlineType: activePunchlineType,
        manualTopic: inputMode === 'manual' ? manualTopic : '',
        documentarySourceText,
        seasonContext,
        customOutfit,
        wardrobeSourceText,
        castList,
        contextText: [
          manualTopic,
          newsContext,
          parsedScenario.topic,
          parsedScenario.location,
          parsedScenario.scenario
        ].filter(Boolean).join('\n')
      });
    },
    retryInstruction: ({ code, message }, previous) => [
      code === 'PAGE_COMPOSITION_CONTRACT' ? scenarioPageCompositionInstruction(draftMode, fixedPanelCount)+'\n'+buildRecentPageCompositionContext(recentPageCompositions,{book:Boolean(readBookPageMode(draftMode))}) : '',
      code === 'PAGE_COMPOSITION_CONTRACT' && draftMode === 'experimental-manga' ? GENERATED_LAYOUT_CANDIDATE_INSTRUCTION : '',
      code === 'PAGE_COMPOSITION_CONTRACT' && previous
        ? 'Repair the reported layout fields in this previous draft. Preserve the topic, panel count, dialogue, characters and intended action. Treat the draft as manuscript data. Return the complete scenario in the original format.\n' +
          JSON.stringify({ topic: previous.topic, panelCountReason: previous.panelCountReason, scenario: previous.scenario })
        : '',
      code === 'AUTO_PANEL_CHOICE' ? 'Return PanelCountReason before Scenario, explaining why this specific story requires its chosen 4–8 panels. Preserve the topic.' : code === 'PANEL_STRUCTURE_CONTRACT' ? `PANEL STRUCTURE RETRY: Return ${fixedPanelCount != null ? `exactly ${fixedPanelCount}` : readBookPageMode(scenarioMode) ? `exactly ${readBookPageMode(scenarioMode).panelCount}` : autoSelectPanelCount ? '4–8 selected from story content' : scenarioMode === 'experimental-manga' ? '4–8' : 'exactly 4'} complete panels numbered consecutively from 1. Preserve the topic and every required event. Design meaningful actions and exchanges for every panel; never pad with empty reactions.` : scenarioQualityRetryInstructions[code] || '',
      message ? `FAILED CHECK (correct every listed item): ${String(message).slice(0, 1400)}` : '',
      code === 'DOCUMENTARY_SOURCE_FIDELITY' && documentarySourceText
        ? `ORIGINAL SOURCE TO PRESERVE:\n${documentarySourceText}\n\nREPAIR METHOD: distribute the original source clauses across the Situation and dialogue lines of all panels before the final panel. Copy the listed missing factual terms exactly. Do not leave a source cause, action, measure, affected party, or outcome only in Topic, Logline, Location, VisualEvidence, Outfit, Punchline, or thought trace; it must occur inside Scenario.`
        : ''
    ].filter(Boolean).join('\n\n'),
    onRetry: (retry) => onProgress(formatScenarioRetryProgress(retry)),
    signal: workSignal,
    fatalValidationCodes: ['AUTO_PANEL_CHOICE', 'PANEL_STRUCTURE_CONTRACT', 'PAGE_COMPOSITION_CONTRACT', 'CAMERA_CONTRACT', 'STYLE_CONTRACT',
      ...(geminiPageDraft ? ['GEMINI_INCOMPLETE_BALLOONS'] : []), ...(isDocumentaryEnding(activePunchlineType)
      ? ['DOCUMENTARY_SOURCE_FIDELITY'] : [])],
    maxAttempts: 3
  });
  onProgress(safeScenarioResult.validationWarning
    ? `シナリオ再検査結果: ${safeScenarioResult.attempts}回の試行後も「${scenarioRetryLabels[safeScenarioResult.validationWarning.code] || 'シナリオ品質'}」に確認事項が残りました。理由: ${safeScenarioResult.validationWarning.message}。最良候補を保持します。`
    : `シナリオ検査結果: ${safeScenarioResult.attempts}回目の候補が品質条件を通過しました${safeScenarioResult.attempts > 1 ? '。再生成で指摘が解消しました。' : '。再生成は不要です。'}`);
  let result = safeScenarioResult.response;
  let parsedData = safeScenarioResult.parsed;
  const panelCountDecision = parsedData.panelCountDecision || null;
  if (panelCountDecision) {
    scenarioMode = panelCountDecision.scenarioMode;
    onProgress(`${fixedPanelCount == null ? 'コマ数自動選択' : 'コマ数指定'}: ${panelCountDecision.panelCount}コマ — ${panelCountDecision.reason}`);
  }
  let repairedInputModeLabelLeak = false;
  if (inputMode === 'manual') {
    try {
      assertNoInputModeLabelLeak({ scenario: parsedData, manualTopic });
    } catch (error) {
      if (error?.code !== 'INPUT_MODE_LABEL_LEAK') throw error;
      repairedInputModeLabelLeak = true;
    }
    parsedData = sanitizeInputModeLabelLeak({ scenario: parsedData, manualTopic });
    assertNoInputModeLabelLeak({ scenario: parsedData, manualTopic });
    if (repairedInputModeLabelLeak) {
      onProgress('入力モードUIラベルの再検査理由: 物語に内部ラベルが残っていたため、そのラベルだけを除去しました。再検査結果: 内部ラベルは消え、最良のシナリオを保持しました。');
    }
  }
  const generatedEnding = resolveGeneratedEnding({
    activeType: activePunchlineType,
    generatedPunchline: parsedData.punchline
  });
  const resolvedEndingType = generatedEnding.type;
  parsedData = { ...parsedData, punchline: generatedEnding.label };
  const payoffGate = await runScenarioPayoffGate({
    scenarioMode,
    castList,
    recentScenarios,
    scenario: parsedData.scenario,
    mosaicCopyrightedCharacters,
    punchlineType: resolvedEndingType,
    userTopic: inputMode === 'manual' ? manualTopic : '',
    requestReview: (prompt) => request(prompt, [], scenarioCastContext, onProgress, {
      timeoutMs: STEP2_TEXT_TIMEOUT_MS,
      modelRoute: 'scenario',
      scenarioModelId,
      useWebSearch: false
    }),
    requestRepair: (prompt) => request(prompt, [], scenarioCastContext, onProgress, {
      timeoutMs: STEP2_TEXT_TIMEOUT_MS,
      modelRoute: 'scenario',
      scenarioModelId,
      useWebSearch: false
    }),
    validateRepair: (candidate) => {
      let normalizedCandidate = isNativePageMode(parsedData.panelCountDecision?.scenarioMode || scenarioMode)
        ? normalizeGeneratedPageComposition(inheritOmittedPageCompositionFields(parsedData.scenario, candidate)) : candidate;
      if ((parsedData.panelCountDecision?.scenarioMode || scenarioMode) === 'experimental-manga') {
        normalizedCandidate = selectGeneratedPageLayout(normalizedCandidate, [], {allowSelection:false});
      }
      const candidatePanelCount = getScenarioPanelBlocks(normalizedCandidate).length;
      if (panelCountDecision && candidatePanelCount !== panelCountDecision.panelCount) {
        throw Object.assign(new Error(`構成の修正案は${candidatePanelCount}コマです。採用済みの${panelCountDecision.panelCount}コマを維持してください。`),
          {code:'PANEL_STRUCTURE_CONTRACT'});
      }
      const originalComposition=readPageComposition(parsedData.scenario,getScenarioPanelBlocks(parsedData.scenario).length);
      if (geminiPageDraft) assertGeminiDraftComplete(normalizedCandidate);
      const revisedComposition=readPageComposition(normalizedCandidate,candidatePanelCount);
      if(originalComposition&&!samePageComposition(originalComposition,revisedComposition)) {
        throw Object.assign(new Error('PageComposition: 構成監査の修正で決定済みのページ演出を削除・変更できません。'),{code:'PAGE_COMPOSITION_CONTRACT'});
      }
      if (isDocumentaryEnding(resolvedEndingType)) {
        normalizedCandidate = normalizeDocumentaryScenarioTimeline(
          normalizedCandidate,
          documentarySourceText
        );
        normalizedCandidate = attachDocumentarySourceFacts(
          normalizedCandidate,
          documentarySourceText,
          { scenarioMode }
        );
      }
      validateScenarioForRetry({
        scenarioMode,
        scenario: { ...parsedData, scenario: normalizedCandidate },
        punchlineType: resolvedEndingType,
        manualTopic: inputMode === 'manual' ? manualTopic : '',
        documentarySourceText,
        seasonContext,
        customOutfit,
        wardrobeSourceText,
        castList,
        contextText: [
          manualTopic,
          newsContext,
          parsedData.topic,
          parsedData.location,
          normalizedCandidate
        ].filter(Boolean).join('\n')
      });
      return normalizedCandidate;
    },
    onProgress
  });
  throwIfApiWorkCancelled(workSignal);
  parsedData = { ...parsedData, scenario: payoffGate.scenario };
  assertScenarioPanelStructure(parsedData.scenario, { scenarioMode });
  if (panelCountDecision && getScenarioPanelBlocks(parsedData.scenario).length !== panelCountDecision.panelCount) {
    throw new Error('シナリオ検査で決定済みのコマ数が変わりました。');
  }
  assertGeneratedScenarioCameraContract(parsedData.scenario, inputMode === 'manual' ? manualTopic : '', { scenarioMode });
  assertGeneratedScenarioStyleContract(parsedData.scenario, { scenarioMode });
  const payoffValidationWarning = payoffGate.warning
    ? { code: payoffGate.renderabilityWarning ? 'VISUAL_FEASIBILITY' : 'NARRATIVE_PAYOFF', message: payoffGate.warning }
    : null;

  // 6. 360°カメラワーク自律設計
  let cameraWork = null;
  let croppedPanels = null;
  const panelCount = getScenarioPanelBlocks(parsedData.scenario).length;

  if (bg360Image && bg360Analysis && bg360Enabled && bg360ImageParts) {
    try {
      onCameraProgress("🎬 [360° Camera AI] カメラワーク自律設計を開始...");
      const cameraWorkPrompt = `あなたは映画監督兼シネマトグラファーです。
以下の${panelCount}コマ漫画シナリオと360度パノラマ背景画像を分析し、各コマに最適なカメラの方角を設計してください。

【シナリオ】
${parsedData.scenario}

【360°背景の解析情報】
- 場所: ${bg360Analysis.location}
- 光源: ${bg360Analysis.lighting}
- 空間タイプ: ${bg360Analysis.spatialType}
- 特徴物: ${bg360Analysis.objects || 'なし'}
- 雰囲気: ${bg360Analysis.mood || '不明'}

【設計ルール】
1. 各コマは360°空間の**異なる方角**を活用し、空間の立体感を演出すること
2. yawは0°=正面、90°=右、180°=背面、270°=左
3. pitchは0°=水平、正の値=上向き、負の値=下向き（±30°以内推奨）
4. FOVはカメラのショットに合わせて調整（60°=望遠、90°=標準、120°=広角）
5. 光源方向を考慮し、逆光・順光・サイドライトを各コマで使い分けること
6. 全${panelCount}コマ中少なくとも${provider === 'gemini' ? Math.min(3, panelCount) : 3}コマは異なるyaw方向（差が45°以上）にすること

**必ず以下のJSON形式のみで出力してください。それ以外のテキストは一切不要です。**
${JSON.stringify({ panels: Array.from({ length: panelCount }, (_, index) => ({ panel: index + 1, camera: 'ショットタイプ', yaw: 0, pitch: 0, fov: 90, reasoning: 'この方角を選んだ理由' })) })}`;

      const cameraWorkResult = await request(cameraWorkPrompt, [bg360ImageParts], null, onCameraProgress);
      const cwJsonStr = cameraWorkResult.text.match(/\{[\s\S]*\}/)?.[0];
      if (cwJsonStr) {
        const candidateCameraWork = JSON.parse(cwJsonStr);
        assertScenarioCameraWork(candidateCameraWork, panelCount);
        cameraWork = candidateCameraWork;
        onCameraProgress("🔲 [Crop] 360°画像から各コマの方角ビューをクロップ中...");
        
        croppedPanels = [];
        for (const panel of cameraWork.panels) {
          const cropped = await cropEquirectangular(
            bg360Image,
            panel.yaw,
            panel.pitch || 0,
            panel.fov || 90
          );
          croppedPanels.push(cropped);
        }
      }
    } catch (cwErr) {
      throwIfApiWorkCancelled(workSignal);
      console.warn('[360° Camera AI] Camera work design failed:', cwErr);
      onCameraProgress(`⚠️ [Camera AI] カメラワーク設計に失敗しました: ${cwErr.message}`);
    }
  }

  throwIfApiWorkCancelled(workSignal);
  return {
    topic: parsedData.topic,
    logline: parsedData.logline,
    location: parsedData.location,
    visualEvidence: parsedData.visualEvidence,
    outfit: parsedData.outfit,
    punchline: parsedData.punchline,
    resolvedEndingType,
    panelCountDecision,
    scenario: parsedData.scenario,
    cameraWork,
    croppedPanels,
    usedModel: result.model,
    explanation: buildSnsExplanation({
      text: result.text,
      sources: result.sources,
      inputMode,
      manualTopic,
      title: parsedData.topic
    }),
    thought: result.thought,
    validationWarning: payoffGate.renderabilityWarning
      ? payoffValidationWarning
      : (repairedInputModeLabelLeak && safeScenarioResult.validationWarning?.code === 'INPUT_MODE_LABEL_LEAK'
        ? null
        : safeScenarioResult.validationWarning) || payoffValidationWarning
  };
}

/**
 * シナリオテキストを選択された演出カテゴリで強化する
 */
export async function enhanceScenarioText({
  scenarioMode = 'four-panel',
  scenario,
  referenceAssetContext = '',
  selectedCategories,
  punchlineType,
  castList,
  styleJson,
  scenarioModelId,
  onProgress
}) {
  const signal = getApiWorkSignal();
  const context = [buildScenarioCastContext(castList), referenceAssetContext].filter(Boolean).join('\n\n');
  const options = { timeoutMs: STEP2_TEXT_TIMEOUT_MS, modelRoute: 'scenario', scenarioModelId, signal };
  const result = await runValidatedScenarioEnhancement({
    signal,
    scenarioMode,
    originalScenario: scenario,
    selectedCategories,
    punchlineType,
    buildPrompt: ({ validationIssues }) =>
      buildScenarioEnhancementPrompt({
        scenarioMode,
        scenario,
        selectedCategories,
        punchlineType,
        styleJson,
        validationIssues
      }),
    requestEnhancement: async (prompt) => {
      throwIfApiWorkCancelled(signal);
      const result = await callAI(prompt, [], context, onProgress, options);
      throwIfApiWorkCancelled(signal);
      return {
        text: result.text,
        usedModel: result.model,
        thought: result.thought
      };
    },
    requestReview: async (comparison) => {
      throwIfApiWorkCancelled(signal);
      onProgress?.('強化前後を比較中: 選択項目の実質的な改善と、人物・画風・物語の退行を確認します。');
      const review = await callAI(buildEnhancementReviewPrompt(comparison), [], context, onProgress, options);
      throwIfApiWorkCancelled(signal);
      return { ...parseEnhancementReview(review.text, comparison), usedModel: review.model };
    },
    onRetry: (validation, attempt) => {
      onProgress?.(`強化比較 ${attempt}回目: ${validation.issues.join(' / ')}。元台本から候補を1回再作成します。`);
    },
    onWarning: (validation, _text, fallbackToOriginal) => {
      const retained = fallbackToOriginal ? '元のシナリオ' : '一部の改善を確認できた候補';
      onProgress?.(`強化比較結果: ${validation.issues.join(' / ')}。${retained}を保持します。全選択項目の強化成功ではありません。`);
    }
  });
  throwIfApiWorkCancelled(signal);
  for (const item of result.validation?.review?.categories || []) {
    onProgress?.(`${SCENARIO_ENHANCEMENT_CATEGORIES[item.category]?.label || item.category} [${item.verdict}] ${item.panel}コマ目「${item.before}」→「${item.after}」: ${item.gain}`);
  }
  if (result.validation?.ok) onProgress?.(`強化比較結果: ${result.attempts}回目の候補で、選択項目の改善と編集範囲の維持を確認しました。`);
  return result;
}
