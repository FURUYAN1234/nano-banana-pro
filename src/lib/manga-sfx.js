import { getScenarioPanelBlocks } from './scenario-validation.js';

// Plan lettering with the action, including scripts imported without a lettering pass.
export const SCENARIO_SFX_CONTRACT = `【擬音・描き文字の設計】
- 動き・衝撃・物音を読みやすくする場面では、音が決め手となる瞬間を選び、そのコマの演出行に短い日本語の描き文字を書く。接触の鋭さ、素材の擦れ、音の大小から字形・太さ・置き場所を決める。アクション選択の有無や画風にかかわらず、足音・着地・接触・道具の音など、その場面に実在する音源に合わせる。見せ場は力強く、日常の小さな音は控えめに。全コマへの追加や個数ノルマは設けない。
- 描く音は 演出: 接触点の横の余白に描き文字「ダッ」を配置 のように、正確な文字と音源・位置を明示する。台詞行や話者名として書かない。顔・手足の接触・台詞・吹き出しの尾を隠さず、カメラと画風を保つ。
- 「擬音なし」「無音」「静寂」「文字なし」の明示指定を最優先し、静かな間は残す。セリフなしは発話なしを意味し、場面に合う描き文字とは区別する。ドキュメンタリーでは事実にない音や出来事を追加しない。`;

export const MANGA_SFX_LETTERING_LOCK = 'SFX LETTERING: 擬音原文を音源横へ。never speech balloons or tails; preserve Camera/画風/顔/接触/台詞/尾/白溝。無音指定優先、捏造なし。';

export const hasScriptedSfx = source => /(?:描き文字|擬音|効果音|SFX)[^\n「」]{0,60}「[^「」]+」|「[^「」]+」[^\n「」]{0,20}(?:描き文字|擬音|効果音)/i.test(String(source))
  // Luna may abbreviate the planned lettering as a short katakana mark at a
  // concrete motion/sound source. Restrict this to an explicit staging line.
  || /^\s*演出\s*[:：][^\n]*(?:進行方向|動線|足元|シューズ|靴|接触|衝撃|息|音源)[^\n「」]{0,40}「[ァ-ヺー！？!?ッ…・]{1,12}」/m.test(String(source));

// Imported panels may describe the audible beat without specifying the lettering.
// Read staging prose only: a prop name, a line of dialogue or a camera note
// on its own is not a reason to letter a panel.
const audibleAction = /(?:物音|足音|羽音|摩擦音|音を(?:立て|たて|響か|鳴ら)|鳴り響|鳴ら[すし]|鳴っ|響[くい]|叩[くきい]|ぶつか[るりっ]|打ち付け|打ちつけ|踏み鳴ら|蹴[るりっ]|擦れ[るた]|こすれ[るた]|滑り込|滑らせ|はため[くきい]|羽ばた[くきい]|弾け[るた]|砕け[るた]|\b(?:slams?|clatters?|rattles?|rustles?|scrapes?|thuds?|snaps?|footsteps?)\b)/iu;
const quietDirection = /(?:無音|静寂|静かな間|(?:擬音|効果音|描き文字|文字)\s*(?:は|を)?\s*(?:なし|無し|禁止|入れない|描かない)|\b(?:no (?:sfx|sound effects|lettering)|in silence)\b)/iu;

const inkEffects = '(?:擬音|効果音|描き文字|文字|流線|集中線|速度線|スピード線|効果線|モーションブラー|残像)';
const omittedEffects = '(?:\\s*[・、,／/やと]\\s*' + inkEffects + ')*\\s*(?:は|を|も)?\\s*(?:なし|無し|禁止|入れない|描かない|加えない|使わない|省く)';
const omittedSfx = new RegExp('(?:擬音|効果音|描き文字|文字)' + omittedEffects, 'u');
const omittedLines = new RegExp('(?:流線|集中線|速度線|スピード線|効果線)' + omittedEffects, 'u');
const quietPanel = text => quietDirection.test(text) || omittedSfx.test(text);

export function allowsPanelSpeedLines(panel, context = '') {
  const omitted = text => omittedLines.test(text) || /\b(?:no|without) (?:speed|motion|action) lines\b/iu.test(text);
  return !omitted(panel) && !String(context).split(/\r?\n/u).some(line =>
    /^\s*(?:(?:指示|演出|Direction)\s*[:：]\s*)?(?:全(?:編|コマ|ページ)|作品全体|ページ全体|速度線|流線|no speed lines)/iu.test(line) && omitted(line));
}

export function buildMangaSfxLettering(source, { actionClimax = false } = {}) {
  const panels = getScenarioPanelBlocks(source);
  if (!panels.length) return hasScriptedSfx(source) && !quietPanel(source) ? MANGA_SFX_LETTERING_LOCK : '';
  const header = String(source).split(panels[0].header)[0];
  const pageWideSilence = header.split(/\r?\n/u).some(line =>
    /^(?:\s*(?:演出|指示|Direction)\s*[:：])?\s*(?:全(?:編|コマ|ページ)|作品全体|ページ全体|擬音なし|文字なし|no sfx)/iu.test(line)
    && quietPanel(line));
  if (pageWideSilence) return '';
  if (panels.some(({text}) => hasScriptedSfx(text) && !quietPanel(text))) return MANGA_SFX_LETTERING_LOCK;
  const audiblePanels = panels.filter(({text}) => {
    const staging = [...text.matchAll(/^\s*(?:状況(?:演出)?|演出|動作|Action)\s*[:：]\s*([^\r\n]+)/gmi)]
      .map(match => match[1].replace(/「[^」]*」/gu, ''));
    return !quietPanel(text) && staging.some(line => audibleAction.test(line) || (actionClimax && /踏み込|踏み切|蹴り出/u.test(line)));
  });
  if (!audiblePanels.length) return '';
  const targets = audiblePanels.map(panel => 'P' + panel.num).join('・');
  return `SFX LETTERING: ${targets}で音源が明らかな見せ場に短い和文の描き文字を音源横へ。音の強弱を字形に。無音・文字なし・印字限定と静かな間を優先。資料外の音は足さず、台詞・吹き出し・白溝・顔・接点を避ける。`;
}

export function applyScriptedSfxPolicy(prompt, source) {
  const lettering = buildMangaSfxLettering(source);
  if (!lettering) return prompt;
  // This exact reminder is already covered by SCENE LETTERING plus the
  // verbatim Dialogue/metadata contract. Spend only its duplicate space on SFX.
  if (prompt.includes('SCENE LETTERING:') && prompt.includes('Only Dialogue')) {
    prompt = prompt.replace('- Scripted surface text exact; unscripted never becomes bubble/narration/metadata.\n', '');
  }
  return prompt
    .replace('- Explicit scripted handwriting/signage/label/print/screen/board stays exact. Unscripted in-scene lettering is freely allowed on physical surfaces, but it never becomes a speech bubble, narration, prompt label or metadata.', '- 物上の指定文字は原文通り。その他の場所に合う自然な文字も可。台詞/ナレーション/プロンプトラベル/メタデータへ変換しない。')
    .replace('Draw ONLY the specified title, speech-bubble dialogue, and watermarks. Do NOT draw random labels, SFX, captions, or extra text.', 'Draw specified title, dialogue, watermarks, motivated SFX and scene text; no invented labels or speech.')
    .replace('(Action ambience words, SFX names, mood words, aura names, and emotion labels are NOT visible lettering: 2.8)', '(Unscripted ambience, mood/aura names and emotion labels are NOT visible lettering: 2.8)')
    .replace('Quoted ambience, SFX names, mood words, aura names, emotion labels, and narration terms in Visual Action are NOT visible text.', 'Unscripted ambience, mood/aura names, emotion labels and narration are NOT visible text; motivated SFX are lettering.')
    .replaceAll('unless this action explicitly says handwriting, signage, board text, label text, or screen text', 'unless explicitly scripted as SFX/drawn lettering or physical scene text')
    + '\n' + lettering;
}
