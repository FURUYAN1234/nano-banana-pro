import { DRAFT_SPOKEN_ENDINGS } from './bubble-text.js';
import { isNativePageMode } from './page-production-contract.js';
import { FINAL_PANEL_ACTIVE_STAGING_SCENARIO_CONTRACT, SCENARIO_EXPRESSIVE_STAGING_CONTRACT } from './final-panel-staging.js';
import {
  SCENARIO_CAMERA_SEQUENCE_RULES,
  SCENARIO_GESTURE_VARIETY_RULES,
  SCENARIO_PROP_CAUSALITY_RULES,
  SCENARIO_SHOT_DESIGN_RULES
} from './composition-variety.js';
import { SCENARIO_FACIAL_ACTING_CONTRACT } from './facial-acting.js';
import { getEndingModePolicy } from './ending-mode-policy.js';
import { extractDialogueOnly, extractEmotionStyle, extractRawEmotionTag, getScriptedCamera } from './panel-utils.js';
import { getScenarioPanelBlocks, validateMangaScenario, assertScenarioPanelStructure } from './scenario-validation.js';
import { STYLE_DRAWING_CONTRACTS } from './constants.js';

const CATEGORY_DEFINITIONS = Object.freeze({
  expressions: {
    label: '表情',
    instruction: '場面の温度に合う反応を、指定Cameraから見える顔・頭・肩で具体化する。EMOTIONタグは必要な場合だけ変える'
  },
  body: {
    label: '身体',
    instruction: '姿勢、重心、手足の動き、間合いを具体化し、全身の誇張、のけぞり、跳躍、大きな身振りを場面に応じて積極的に使う。人物と手足の接続・本数、小道具の所有関係は保つ'
  },
  effects: {
    label: '演出',
    instruction: '物語から見せ場と静かな間を選び、光、影、集中線、効果音の密度と余白に落差を作る。全コマに効果を足さず、注視対象を邪魔する効果は減らす。明示した静かな間、場所、人物の身体構造は保つ'
  },
  background: {
    label: '背景',
    instruction: '既存のLocationと物語に必要な小道具、場所の形・明暗・奥行きを保ち、見せ場と静かな間に合わせて背景の密度を変える。被写界深度に応じて焦点から遠い背景はぼかしてよい。主役や手元は明瞭にし、遠景の形と空間の連続性を残す。静かなコマを白抜きにする既定は設けず、背景の細部とコントラストを抑える。看板や本などの未指定面にも、場所に自然な文字や標準案内を量を制限せず描いてよい。面全体を文字回避のために空白・灰色・ぼかし・ピクセル化・モザイク・検閲表示にしない。選択したコマは背景を大胆に省略してよい。描き込むコマと抽象コマの差を明記し、必要な小道具と接触は残す。人物の演技や画風は変更しない。全コマに同じ量の物や線を追加しない'
  },
  camera: {
    label: 'カメラ',
    instruction: '各コマの[Camera:]だけを編集し、物語の注視対象へ視線を導く。アオリは下側の面と見上げ、俯瞰は頭頂・天面と見下ろし、上下左右は撮影位置と重なり、寄り引きは被写体の占有範囲、望遠は遠い撮影位置と長い焦点距離による背景の大きさ・距離の圧縮で具体化する。肩越し・ボケ・人物サイズの変更だけで変化を済ませず、全コマをアイレベルへ揃えない。見せ場と静かな間、反応する相手の視線と手を保つ。全コマを極端な画角へ揃えず、明示された固定構図を保つ'
  },
  dialogue: {
    label: 'セリフ',
    instruction: '話者、発言数、事実関係を保ち、キャラクターらしさと間が伝わる文言へ書き換える'
  },
  gag: {
    label: 'ギャグ演出',
    instruction: '人物の欲望または矛盾を1コマ目で仕込み、2〜3コマ目で因果が読めるエスカレーションを作り、4コマ目で視覚的な反転または回収へ結ぶ。説明だけの無難なオチや全員が同じ反応をする平均化を避ける。セリフはdialogueも選択された場合だけ変える'
  }
});

const SERIOUS_DIRECTION_DEFINITION = Object.freeze({
  label: 'シリアス演出',
  instruction: '原文にある具体的な損失、代償、選択、行動、余韻の因果を4コマで強める。説教や抽象的な感情語だけで深刻さを作らず、沈黙、視線、ためらい、決断、その後に残る変化を画面で見せる。セリフはdialogueも選択された場合だけ変える。全4コマで既存の絵柄と通常頭身を維持し、ギャグ化、ちびキャラ化、コミカルなデフォルメを追加しない'
});

const GAG_DOCUMENTARY_DIRECTION_DEFINITION = Object.freeze({
  label: 'ギャグ・ドキュメンタリー演出',
  instruction: '事実、数値、時系列、因果関係を変えず、1〜3コマ目は取材対象の事実と行動を具体的に積み上げ、4コマ目で登場人物の反応または事実から自然に生じる回収を作る。新しい事件、発言、受賞、失敗を捏造しない。説明だけの無難なオチを避け、事実そのものの矛盾、落差、意外性を画面で見せる。セリフはdialogueも選択された場合だけ変える'
});

const SERIOUS_DOCUMENTARY_DIRECTION_DEFINITION = Object.freeze({
  label: 'シリアス・ドキュメンタリー演出',
  instruction: '事実、数値、時系列、因果関係を変えず、原文にある具体的な損失、代償、選択、行動、余韻を4コマで強める。新しい事件や発言を捏造せず、説教や抽象的な感情語だけに頼らない。セリフはdialogueも選択された場合だけ変える。全4コマで既存の絵柄と通常頭身を維持し、ギャグ化、ちびキャラ化、コミカルなデフォルメを追加しない'
});

const SERIOUS_GESTURE_VARIETY_RULES = `
             - **【シリアスな身体演技・ジェスチャー多様化】**:
               * キャラクター参照画像に写るポーズは顔・髪・衣装・体格の同一性資料であり、定番動作ではない。参照ポーズを各コマのActionとして反復しない。
               * 全4コマで参照画像と同じ絵柄・顔設計・通常頭身を維持する。緊張、抑制、視線、重心移動、環境への働きかけ、動作後の余韻で演出差を作り、ちびキャラ、コミカルな身体変形、絵柄変更を使わない。
               * 各Actionでは動作の直前・最中・直後、支持脚または着座面、重心、左右の手の役割、接触対象を具体化する。顔、重要な手、小道具が重ならない非対称のシルエットを作る。
               * 明示された動作、静かな間、人物の同一性、台詞、小道具の所有・向き、手足の接続・本数を保ち、原文の深刻さを別の出来事へ置き換えない。`;

const getCategoryDefinitions = (punchlineType) => {
  const policy = getEndingModePolicy(punchlineType);
  const serious = policy.endingTone === 'serious';
  if (policy.documentary) {
    return Object.freeze({
      ...CATEGORY_DEFINITIONS,
      gag: serious
        ? SERIOUS_DOCUMENTARY_DIRECTION_DEFINITION
        : GAG_DOCUMENTARY_DIRECTION_DEFINITION
    });
  }
  return serious
    ? Object.freeze({ ...CATEGORY_DEFINITIONS, gag: SERIOUS_DIRECTION_DEFINITION })
    : CATEGORY_DEFINITIONS;
};

const METADATA_FIELDS = Object.freeze([
  { key: 'title', label: 'タイトル / Topic', prefixes: ['## タイトル:', 'Topic:'] },
  { key: 'logline', label: 'Logline', prefixes: ['Logline:'] },
  { key: 'location', label: 'Location', prefixes: ['Location:'] },
  { key: 'outfit', label: 'Outfit', prefixes: ['Outfit:'] },
  { key: 'punchline', label: 'Punchline', prefixes: ['Punchline:'] }
]);

const CALM_TONE_RE = /静寂|静か|淡々|無表情|抑制|乾いた|シュール|間\b/g;
const ESCALATION_RE = /限界突破|暴走|絶叫|怒り狂|爆発的|激しく|超絶|オーラが.*裂|雷鳴|衝撃波|完全崩壊/g;
const ANATOMY_ESCALATION_RE = /(?:指|腕|脚|関節|眼球|目玉|骨格).{0,10}(?:分裂|増殖|飛び出|破裂)|(?:人体|体型|身体).{0,10}(?:崩壊|変形)|首.{0,8}(?:S字|ねじれ)|異形|クリーチャー/g;
const DIALOGUE_SOFTENING_RE = /もしかしたら|かもしれない|かもね|なんだか|気がする|こういうのも/g;
const BACKGROUND_CLAUSE_RE = /[^。！？\n]*(?:背景|壁|床|天井|空間|照明|スポットライト|景色|室内|屋外|建物|空調)[^。！？\n]*[。！？]?/g;
const BACKGROUND_MUTATION_RE = /背景.{0,24}(?:変形|変化|歪|崩|爆発|追加)|(?:壁|床|天井|空間|建物|部屋).{0,24}(?:波打|ねじれ|渦巻|崩|割れ|変形|消失)/g;

// These break the edit contract or produce an unsafe/structurally unusable scenario.
// Missing a requested enhancement is a quality deficit, not a reason to discard an
// otherwise safe candidate and block the image-generation workflow.
const HARD_ENHANCEMENT_ISSUE_CODES = new Set([
  'output_too_short',
  'metadata_changed',
  'panel_structure_changed',
  'speaker_sequence_changed',
  'dialogue_changed_without_selection',
  'camera_changed_without_selection',
  'emotion_changed_without_selection',
  'emotion_outside_automatic_palette',
  'background_changed_without_selection',
  'situation_changed_without_selection',
  'effects_changed_without_selection',
  'tone_escalation',
  'anatomy_escalation',
  'serious_style_switch',
  'semantic_regression',
  'enhancement_review_unverified'
]);

const normalizeText = (value) =>
  String(value || '')
    .replace(/<thought>[\s\S]*?<\/thought>/gi, '')
    .replace(/\r\n?/g, '\n')
    .trim();

const unique = (values) => [...new Set(values)];

const extractMatches = (text, regex) => {
  const source = normalizeText(text);
  regex.lastIndex = 0;
  return [...source.matchAll(regex)].map((match) => match[0].trim()).filter(Boolean);
};

const extractMetadata = (scenario) => {
  const lines = normalizeText(scenario).split('\n');
  return Object.fromEntries(
    METADATA_FIELDS.map((field) => {
      const line = lines.find((candidate) => {
        const normalizedLine = candidate.trim().toLowerCase();
        return field.prefixes.some((prefix) =>
          normalizedLine.startsWith(prefix.toLowerCase())
        );
      });
      return [field.key, line?.trim() || ''];
    })
  );
};

const extractPanelHeaders = (scenario) => getScenarioPanelBlocks(scenario).map(panel => panel.header);

const panelEmotions = (scenario) =>
  getScenarioPanelBlocks(scenario).map(panel => extractRawEmotionTag(panel.text));

const extractDialogue = (scenario) => getScenarioPanelBlocks(scenario)
  .filter((panel) => panel.found)
  .flatMap((panel) => extractDialogueOnly(panel.text, '', { asEntries: true }).map(({ speaker, text }) => ({
      panel: panel.num,
      speaker,
      text,
      full: `${panel.num}:${speaker}:${text}`
  })));

const extractSituationLines = (scenario) =>
  extractMatches(scenario, /^\s*状況(?:演出)?:\s*.*$/gmu);

const extractReactionLines = (scenario) =>
  [
    ...extractMatches(scenario, /^\s*（リアクション:\s*.*）\s*$/gmu),
    ...extractSituationLines(scenario).flatMap(line => line.split(/[。！？]/u)
      .filter(clause => /眉|まぶた|瞼|目(?:を|が|は|の)|口(?:元|を|が|は)|表情|笑|涙|泣|後頭部|視線|肩の緊張/u.test(clause)))
  ];

const extractEffectLines = (scenario) =>
  extractMatches(scenario, /^\s*(?:SFX|SE|効果音|音響|BGM)\s*[:：]\s*.*$/gmi);

const extractBackgroundClauses = (scenario) =>
  unique(extractMatches(scenario, BACKGROUND_CLAUSE_RE));

const arraysEqual = (left, right) =>
  left.length === right.length && left.every((value, index) => value === right[index]);

const addIssue = (issues, issueCodes, code, message) => {
  if (!issueCodes.includes(code)) issueCodes.push(code);
  if (!issues.includes(message)) issues.push(message);
};

const hasHardEnhancementIssue = (validation) =>
  validation.issueCodes.some((code) => HARD_ENHANCEMENT_ISSUE_CODES.has(code));

const scoreEnhancementCandidate = (validation) => (
  validation.improvedCategories.length * 1000 - validation.issueCodes.length * 100
);

const substantiveText = (text) => normalizeText(text).normalize('NFKC').replace(/[\p{P}\p{S}\s]/gu, '');

const categoryChanged = (category, original, candidate) => {
  switch (category) {
    case 'expressions':
      return (
        !arraysEqual(original.emotions, candidate.emotions) ||
        !arraysEqual(original.reactions, candidate.reactions)
      );
    case 'body':
      return (
        !arraysEqual(original.situations, candidate.situations) ||
        !arraysEqual(original.reactions, candidate.reactions)
      );
    case 'effects':
      return (
        !arraysEqual(original.effects, candidate.effects) ||
        !arraysEqual(original.situations, candidate.situations)
      );
    case 'background':
      return !arraysEqual(original.backgroundClauses, candidate.backgroundClauses);
    case 'camera':
      return !arraysEqual(original.cameras, candidate.cameras);
    case 'dialogue':
      return !arraysEqual(
        original.dialogue.map((entry) => entry.text),
        candidate.dialogue.map((entry) => entry.text)
      );
    case 'gag':
      return (
        !arraysEqual(original.situations, candidate.situations) ||
        !arraysEqual(original.reactions, candidate.reactions)
      );
    default:
      return false;
  }
};

const inspectScenario = (scenario) => ({
  text: normalizeText(scenario),
  metadata: extractMetadata(scenario),
  panelHeaders: extractPanelHeaders(scenario),
  emotions: panelEmotions(scenario),
  cameras: getScenarioPanelBlocks(scenario).map((panel) => panel.found ? getScriptedCamera(panel.text) : ''),
  dialogue: extractDialogue(scenario),
  situations: extractSituationLines(scenario),
  reactions: extractReactionLines(scenario),
  effects: extractEffectLines(scenario),
  backgroundClauses: extractBackgroundClauses(scenario),
  backgroundMutations: extractMatches(scenario, BACKGROUND_MUTATION_RE)
});

export const SCENARIO_ENHANCEMENT_CATEGORIES = CATEGORY_DEFINITIONS;

export const normalizeEnhancementCategories = (selectedCategories = []) =>
  unique(selectedCategories.filter((category) => CATEGORY_DEFINITIONS[category]));

export const buildScenarioEnhancementPrompt = ({
  scenarioMode = 'four-panel',
  scenario,
  selectedCategories = [],
  styleJson = null,
  validationIssues = [],
  punchlineType = null
}) => {
  const panelCount = getScenarioPanelBlocks(scenario).length;
  const panelRule = (rule) => isNativePageMode(scenarioMode) ? String(rule)
    .replaceAll('1〜3コマ目', '最終コマより前の各コマ').replaceAll('2〜3コマ目', '中盤の各コマ')
    .replaceAll('4コマ目', '最終コマ').replaceAll('4コマ', panelCount + 'コマ') : rule;
  const selected = normalizeEnhancementCategories(selectedCategories);
  const categoryDefinitions = getCategoryDefinitions(punchlineType);
  const serious = getEndingModePolicy(punchlineType).endingTone === 'serious';
  const locked = Object.keys(categoryDefinitions).filter((category) => !selected.includes(category));
  const selectedInstructions = selected
    .map(
      (category) =>
        `- ${categoryDefinitions[category].label}: ${panelRule(categoryDefinitions[category].instruction)}`
    )
    .join('\n');
  const lockedLabels = locked.map((category) => categoryDefinitions[category].label).join('、');
  const dialogueRule = selected.includes('dialogue')
    ? `- ${DRAFT_SPOKEN_ENDINGS}
- セリフ強化では、人物固有の口調、応答の間、伝わる意味のいずれかを具体的に改善する。同義語や句読点だけの置換を改善とみなさない。話者の順序と人数は変えない
- 変更が不要なセリフまで一律に言い換えない。短く口語的に保ち、セリフ全体を元の約1.5倍以内に収める
- 最終コマのオチは元より冗長にせず、「もしかしたら」「かもしれない」「気がする」など弱い婉曲表現を新たに足さない`
    : '- セリフは未選択なので、明示された発話・音読の本文と話者を一字一句変更しない。ト書き内の引用や比喩は発話として数えない';
  const backgroundRule = selected.includes('background')
    ? '- 背景は選択済み。Locationを変えず、背景情報だけを具体化する'
    : '- 背景は未選択なので、背景・壁・床・天井・照明・空間構造の記述を変更しない';
  const facialActingRule = selected.includes('expressions')
    ? `\n${SCENARIO_FACIAL_ACTING_CONTRACT}`
    : '';
  const styleSelectionRule = selected.includes('expressions') || selected.includes('gag')
    ? `- 選択カテゴリとモードがEMOTION変更を許す場合、新しく選ぶ画風は ${Object.entries(STYLE_DRAWING_CONTRACTS).filter(([, contract]) => contract.automatic).map(([style]) => style).join(', ')} のみ。内容に合わせて選び、種類数・頻度のノルマや巡回を設けない。同じコマで変更しない元の明示画風は、この一覧外でも保持する。`
    : '';
  const styleBlock = styleJson
    ? `\n【作風情報】\n選択カテゴリの編集範囲内だけで参照する。元のLogline、Punchline、静けさやテンポを上書きしない。\n- 作風名: ${styleJson.style_name || ''}\n- 詳細: ${styleJson.reproduction_prompt || ''}\n${styleJson.anti_patterns ? `- 禁止: ${styleJson.anti_patterns}` : ''}\n`
    : '';
  const retryBlock = validationIssues.length
    ? `\n【前回出力の検証エラー】\n${validationIssues.map((issue) => `- ${issue}`).join('\n')}\nこのエラーをすべて解消して再出力すること。\n`
    : '';

  const narrativeModeRule = serious
    ? '- シリアス結末モードとして原文の因果、深刻さ、余韻を保つ。表情・視線・身体演技・カメラ・構図・照明は強化してよいが、ギャグ化、ちびキャラ化、コミカルなデフォルメを追加しない'
    : '- 元シナリオのギャグの種類と強さを保ち、別の笑いや事件へ置き換えない';
  const gestureVarietyRules = serious ? SERIOUS_GESTURE_VARIETY_RULES : SCENARIO_GESTURE_VARIETY_RULES;

  return `あなたは${panelCount}コマ漫画の編集者です。元シナリオを、選択されたカテゴリだけ部分編集してください。

【最優先の編集契約】
- タイトル、Logline、Location、Outfit、Punchline、登場人物、話者順、${panelCount}コマ構造をそのまま保つ
- ト書きの服装も確定済みOutfitに合わせ、キャラシートの参考衣装を復活させない。参考衣装に合わせるために舞台や役割を変更しない
- LoglineとPunchlineが示す物語の温度、静けさ、テンポを最優先し、派手さを目的に反転させない
${narrativeModeRule}
${getEndingModePolicy(punchlineType).guidance ? `- 選択した結末の意味を保つ: ${getEndingModePolicy(punchlineType).guidance}` : ''}
${styleSelectionRule}
- 選択されていないカテゴリは変更しない。未選択: ${lockedLabels || 'なし'}
- 全身の誇張や強い遠近法は許可する。手足の接続・本数と小道具の所有・向きを保ち、部位の増殖、身体崩壊、ボディホラーを新たに加えない
- 「MAX」「限界」「極端に」など強度語の機械的な足し算ではなく、具体性と読みやすさを上げる
- 人物の顔・髪・衣装・身体の描き込み、各コマの指定画風と描画密度を保つ。背景や文字の読みやすさを理由に人物まで簡素化しない。演技は人物ごとの違いと場面の強弱を保ち、無難な同じ姿勢へ揃えない
- 元にない事件、設定、キャラクター、場所、建造物を追加しない
${dialogueRule}
${backgroundRule}
${SCENARIO_PROP_CAUSALITY_RULES}
${facialActingRule}
${SCENARIO_EXPRESSIVE_STAGING_CONTRACT}
${panelRule(FINAL_PANEL_ACTIVE_STAGING_SCENARIO_CONTRACT)}
${panelRule(gestureVarietyRules)}
${selected.includes('camera') ? panelRule(SCENARIO_CAMERA_SEQUENCE_RULES) : ''}
${selected.includes('camera') && selected.includes('body') ? panelRule(SCENARIO_SHOT_DESIGN_RULES) : ''}

【選択されたカテゴリ — 実質的な改善を目指す】
${selectedInstructions || '- なし'}
- 改善する意味のある箇所だけを編集する。元が十分に良い項目は無理に改変しない。文字数増加や単なる言い換えを成果とせず、編集前後の読み手への効果を比較してから出力する
${styleBlock}${retryBlock}
【出力形式】
- 元と同じ見出し・タグ形式のシナリオ本文だけを返す
- 解説、採点、前置き、<thought>タグを出力しない

【元のシナリオ】
${scenario}`;
};

export const validateScenarioEnhancement = ({
  scenarioMode = 'four-panel',
  originalScenario,
  candidateScenario,
  selectedCategories = [],
  punchlineType = null
}) => {
  const selected = normalizeEnhancementCategories(selectedCategories);
  const categoryDefinitions = getCategoryDefinitions(punchlineType);
  const serious = getEndingModePolicy(punchlineType).endingTone === 'serious';
  const original = inspectScenario(originalScenario);
  const candidate = inspectScenario(candidateScenario);
  const issues = [];
  const issueCodes = [];

  if (!candidate.text || candidate.text.length < 50) {
    addIssue(issues, issueCodes, 'output_too_short', '強化後のシナリオが短すぎます');
  }
  if (candidate.text === original.text) {
    addIssue(issues, issueCodes, 'scenario_unchanged', 'シナリオ全体が変更されていません');
  } else if (substantiveText(candidate.text) === substantiveText(original.text)) {
    addIssue(issues, issueCodes, 'formatting_only', '表記だけの変更で、内容の改善を確認できません');
  }

  for (const field of METADATA_FIELDS) {
    if (candidate.metadata[field.key] !== original.metadata[field.key]) {
      addIssue(
        issues,
        issueCodes,
        'metadata_changed',
        `${field.label}は変更できません`
      );
    }
  }

  if (!arraysEqual(original.panelHeaders, candidate.panelHeaders)
    || !validateMangaScenario(originalScenario, '', { scenarioMode }).structuralValid
    || !validateMangaScenario(candidateScenario, '', { scenarioMode }).structuralValid) {
    addIssue(issues, issueCodes, 'panel_structure_changed', '選択モードのコマ数または見出し構造が変わっています');
  }

  const originalSpeakers = original.dialogue.map((entry) => `${entry.panel}:${entry.speaker}`);
  const candidateSpeakers = candidate.dialogue.map((entry) => `${entry.panel}:${entry.speaker}`);
  if (!arraysEqual(originalSpeakers, candidateSpeakers)) {
    addIssue(issues, issueCodes, 'speaker_sequence_changed', '話者またはセリフ数が変わっています');
  }

  if (selected.includes('dialogue')) {
    if (!categoryChanged('dialogue', original, candidate)) {
      addIssue(
        issues,
        issueCodes,
        'dialogue_unchanged',
        'セリフ強化を選択したのにセリフが変更されていません'
      );
    }

    const originalDialogueLength = original.dialogue.reduce(
      (total, entry) => total + entry.text.length,
      0
    );
    const candidateDialogueLength = candidate.dialogue.reduce(
      (total, entry) => total + entry.text.length,
      0
    );
    const dialogueLengthLimit = Math.max(
      originalDialogueLength + 12,
      Math.ceil(originalDialogueLength * 1.6)
    );
    if (candidateDialogueLength > dialogueLengthLimit) {
      addIssue(
        issues,
        issueCodes,
        'dialogue_overexpanded',
        'セリフ全体が説明的に長くなりすぎています'
      );
    }

    const originalPunchline = original.dialogue.at(-1)?.text || '';
    const candidatePunchline = candidate.dialogue.at(-1)?.text || '';
    const punchlineLengthLimit = Math.max(
      originalPunchline.length + 6,
      Math.ceil(originalPunchline.length * 1.5)
    );
    if (candidatePunchline.length > punchlineLengthLimit) {
      addIssue(
        issues,
        issueCodes,
        'punchline_overexpanded',
        '最終コマのオチのセリフが冗長になっています'
      );
    }

    const originalSoftening = new Set(extractMatches(originalPunchline, DIALOGUE_SOFTENING_RE));
    const newSoftening = extractMatches(candidatePunchline, DIALOGUE_SOFTENING_RE).filter(
      (term) => !originalSoftening.has(term)
    );
    if (newSoftening.length) {
      addIssue(
        issues,
        issueCodes,
        'punchline_softened',
        '最終コマのオチに弱い婉曲表現が追加されています'
      );
    }
  } else if (!arraysEqual(
    original.dialogue.map((entry) => entry.full),
    candidate.dialogue.map((entry) => entry.full)
  )) {
    addIssue(
      issues,
      issueCodes,
      'dialogue_changed_without_selection',
      'セリフ未選択なのにセリフが変更されています'
    );
  }

  if (!selected.includes('camera') && !arraysEqual(original.cameras, candidate.cameras)) {
    addIssue(
      issues,
      issueCodes,
      'camera_changed_without_selection',
      'カメラ未選択なのにCameraタグが変更されています'
    );
  }

  const situationMayChange = ['expressions', 'body', 'effects', 'background', 'gag']
    .some((category) => selected.includes(category));
  if (!situationMayChange && !arraysEqual(original.situations, candidate.situations)) {
    addIssue(issues, issueCodes, 'situation_changed_without_selection', '状況未選択なのに場面の動作や背景が変更されています');
  }
  if (!selected.includes('effects') && !selected.includes('gag') && !arraysEqual(original.effects, candidate.effects)) {
    addIssue(issues, issueCodes, 'effects_changed_without_selection', '演出未選択なのに効果音や音響が変更されています');
  }

  const emotionMayChange = selected.includes('expressions') || selected.includes('gag');
  if (!emotionMayChange && !arraysEqual(original.emotions, candidate.emotions)) {
    addIssue(
      issues,
      issueCodes,
      'emotion_changed_without_selection',
      '表情未選択なのにEMOTIONタグが変更されています'
    );
  }
  const originalPanels = getScenarioPanelBlocks(originalScenario);
  for (const panel of getScenarioPanelBlocks(candidateScenario)) {
    const originalPanel = originalPanels.find(entry => entry.num === panel.num);
    if (extractRawEmotionTag(originalPanel?.text) !== extractRawEmotionTag(panel.text)
      && !STYLE_DRAWING_CONTRACTS[extractEmotionStyle(panel.text)]?.automatic) {
      addIssue(issues, issueCodes, 'emotion_outside_automatic_palette', `${panel.num}コマ目: 変更するEMOTIONは自動候補の画風から選び、未変更の明示画風は保持してください`);
    }
  }

  if (
    !selected.includes('background') &&
    !arraysEqual(original.backgroundMutations, candidate.backgroundMutations)
  ) {
    addIssue(
      issues,
      issueCodes,
      'background_changed_without_selection',
      '背景未選択なのに環境描写が変更されています'
    );
  }

  for (const category of selected) {
    if (!categoryChanged(category, original, candidate)) {
      addIssue(
        issues,
        issueCodes,
        `${category}_unchanged`,
        `${categoryDefinitions[category].label}を選択したのに対象箇所が変更されていません`
      );
    }
  }

  const originalLogline = original.metadata.logline || '';
  if (CALM_TONE_RE.test(originalLogline)) {
    CALM_TONE_RE.lastIndex = 0;
    const originalEscalations = new Set(extractMatches(original.text, ESCALATION_RE));
    const newEscalations = extractMatches(candidate.text, ESCALATION_RE).filter(
      (term) => !originalEscalations.has(term)
    );
    if (newEscalations.length) {
      addIssue(
        issues,
        issueCodes,
        'tone_escalation',
        '元の静かなトーンに反する過剰な激化表現が追加されています'
      );
    }
  }

  const originalAnatomy = new Set(extractMatches(original.text, ANATOMY_ESCALATION_RE));
  const newAnatomy = extractMatches(candidate.text, ANATOMY_ESCALATION_RE).filter(
    (term) => !originalAnatomy.has(term)
  );
  if (newAnatomy.length) {
    addIssue(
      issues,
      issueCodes,
      'anatomy_escalation',
      '元にない人体変形または身体崩壊が追加されています'
    );
  }

  if (serious && getScenarioPanelBlocks(candidateScenario).some(({ text }) =>
    extractEmotionStyle(text) === 'CHIBI_GAG' || /CHIBI(?:_GAG)?|COMEDY/i.test(extractRawEmotionTag(text)))) {
    addIssue(
      issues,
      issueCodes,
      'serious_style_switch',
      'シリアス結末モードではCHIBI・COMEDY系の絵柄変更タグを追加できません'
    );
  }

  return {
    ok: issueCodes.length === 0,
    issueCodes,
    issues,
    changedCategories: selected.filter((category) => categoryChanged(category, original, candidate))
  };
};

export const runValidatedScenarioEnhancement = async ({
  scenarioMode = 'four-panel',
  originalScenario,
  selectedCategories = [],
  punchlineType = null,
  buildPrompt,
  requestEnhancement,
  requestReview,
  signal,
  maxAttempts = 2,
  onRetry,
  onWarning
}) => {
  assertScenarioPanelStructure(originalScenario, { scenarioMode });
  if (typeof requestReview !== 'function') throw new TypeError('強化前後を比較するAPI検査が必要です');
  let validationIssues = [];
  let lastResult = null;
  let bestSafeCandidate = null;
  let laterRequestError = null;
  let lastValidation = null;
  let attempts = 0;
  const checkCancelled = () => signal?.throwIfAborted();
  const rethrowCancellation = (error) => {
    checkCancelled();
    if (error?.code === 'CANCELLED' || error?.name === 'AbortError') throw error;
  };

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    checkCancelled();
    attempts = attempt;
    const prompt = buildPrompt({ attempt, validationIssues });
    let result;
    try {
      result = await requestEnhancement(prompt, attempt);
      checkCancelled();
    } catch (error) {
      rethrowCancellation(error);
      if (!bestSafeCandidate) throw error;
      laterRequestError = error;
      break;
    }
    const text = normalizeText(result?.text);
    const validation = validateScenarioEnhancement({
      scenarioMode,
      originalScenario,
      candidateScenario: text,
      selectedCategories,
      punchlineType
    });
    validation.improvedCategories = [];
    if (!hasHardEnhancementIssue(validation)
      && !validation.issueCodes.includes('scenario_unchanged') && !validation.issueCodes.includes('formatting_only')) {
      try {
        const review = await requestReview({ originalScenario, candidateScenario: text, selectedCategories, punchlineType }, attempt);
        checkCancelled();
        validation.review = review;
        validation.improvedCategories = review.categories.filter(item => item.verdict === 'improved').map(item => item.category);
        for (const item of review.categories) {
          if (item.verdict !== 'improved') addIssue(validation.issues, validation.issueCodes,
            item.verdict === 'regressed' ? 'semantic_regression' : `semantic_${item.category}_${item.verdict}`,
            `${SCENARIO_ENHANCEMENT_CATEGORIES[item.category].label}: ${item.gain}`);
        }
        for (const regression of review.regressions) addIssue(validation.issues, validation.issueCodes,
          'semantic_regression', `${regression.panel}コマ目: ${regression.reason}`);
      } catch (error) {
        rethrowCancellation(error);
        addIssue(validation.issues, validation.issueCodes, 'enhancement_review_unverified', `強化比較が未完了です: ${error.message}`);
      }
    }
    validation.ok = validation.issueCodes.length === 0;

    if (validation.ok) {
      return {
        ...result,
        text,
        attempts: attempt,
        validation
      };
    }

    if (!hasHardEnhancementIssue(validation) && validation.improvedCategories.length > 0
      && !validation.review.categories.some(item => item.verdict === 'uncertain')) {
      const score = scoreEnhancementCandidate(validation);
      if (!bestSafeCandidate || score > bestSafeCandidate.score) {
        bestSafeCandidate = { result, text, validation, score };
      }
    }

    lastResult = result;
    lastValidation = validation;
    validationIssues = [...validation.issueCodes, ...validation.issues];
    if (attempt < maxAttempts) onRetry?.(validation, attempt);
  }

  if (bestSafeCandidate) {
    const retainedOriginal = bestSafeCandidate.text === normalizeText(originalScenario);
    onWarning?.(bestSafeCandidate.validation, bestSafeCandidate.text, retainedOriginal);
    return {
      ...bestSafeCandidate.result,
      text: bestSafeCandidate.text,
      attempts,
      validation: bestSafeCandidate.validation,
      validationWarning: true,
      fallbackToOriginal: retainedOriginal,
      warningMessage: laterRequestError
        ? `後続の改善候補を取得できないため、履歴内の最良候補を保持しました: ${laterRequestError.message}`
        : '品質検証を全項目通過した候補がないため、履歴内の最良候補を保持しました。'
    };
  }

  // Every generated candidate breached a non-negotiable editing contract. Keep the
  // known-safe original so the user can continue to STEP3/STEP4 rather than lose work.
  const originalText = normalizeText(originalScenario);
  const originalValidation = validateScenarioEnhancement({
    scenarioMode,
    originalScenario,
    candidateScenario: originalText,
    selectedCategories,
    punchlineType
  });
  onWarning?.(lastValidation || originalValidation, originalText, true);
  return {
    ...lastResult,
    text: originalText,
    attempts,
    validation: originalValidation,
    rejectedValidation: lastValidation,
    validationWarning: true,
    fallbackToOriginal: true,
    warningMessage: '編集条件を守り実質的な改善を確認できた候補がないため、元のシナリオを保持しました。'
  };
};
