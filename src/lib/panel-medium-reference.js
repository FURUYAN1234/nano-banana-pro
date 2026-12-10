import { getScenarioPanelBlocks } from './scenario-validation.js';
import { extractEmotionStyle } from './panel-utils.js';
import { getEndingModePolicy, resolveScenarioEndingType } from './ending-mode-policy.js';

const SUPPORTED_MEDIA = Object.freeze(['POP_ART', 'WATERCOLOR', 'GEKIGA']);

// This is a rendering aid, never a STEP1 material or an override of an authored style.
export function selectPanelMediumStyles({ scenario = '', colorMode = 'color', preserveReferenceStyle = false,
  styleJson = null, punchlineType } = {}) {
  if (!['color','monochrome'].includes(colorMode) || preserveReferenceStyle || styleJson
    || getEndingModePolicy(punchlineType).preserveReferenceStyle
    || getEndingModePolicy(resolveScenarioEndingType(scenario, punchlineType)).preserveReferenceStyle) return [];
  return [...new Set(getScenarioPanelBlocks(scenario).map(panel => extractEmotionStyle(panel.text)))]
    .filter(style => SUPPORTED_MEDIA.includes(style));
}

export function buildPanelMediumReferenceInstruction(style, colorMode = 'color', compact = false) {
  if (!SUPPORTED_MEDIA.includes(style)) {
    throw new Error('描法参照の画風はPOP_ART・WATERCOLOR・GEKIGAのいずれかを指定してください。');
  }
  if (compact) return `STYLE ONLY 描法見本 ${style}。この画風が明示されたコマだけに適用。M番号なし。`;
  return `STYLE ONLY 描法見本 ${style}。人物参照/STEP1素材/修復・編集元ではなくM番号なし。`
    + 'この画風が明示されたコマだけに適用する。'
    + (colorMode==='monochrome'
      ? '見える顔/髪の輪郭の強弱・ハッチ・網点・紙白の抜きだけ借用。彩色・色被り・paint washは借りない。承認済み人物の同一性と本文の肌/素材の割当トーン・白紙/黒ベタを優先。'
      : '見える顔/髪の処理を含む輪郭の強弱・ハッチ・網点・pigment washes/painted edgesの描法だけを借用。')
    + '見本の顔/同一性/識別特徴/髪型・色/服/ポーズ/Camera/構図/背景/小物/文字は複製しない。'
    + (colorMode==='monochrome'
      ? '同一性の資料は承認済みプロンプトと人物参照のみ。衣装形状/肌・素材の基底トーン/ポーズ/Camera/Action/表情/台詞/可視人物/コマ数/配置/各コマの媒体を保持。色は保持しない。見本人物/ラベルやこの指示文を描画しない。'
      : '同一性の資料は承認済みプロンプトと人物参照のみ。指定の衣装/固有色/ポーズ/Camera/Action/表情/台詞/可視人物/コマ数/配置/各コマの媒体を保持。見本人物/ラベルやこの指示文を描画しない。');
}

export function buildPanelMediumSharedInstruction(colorMode) {
  return '描法見本の共通条件：人物参照/STEP1素材/修復・編集元ではなくM番号なし。'
    + '顔や髪の描線、輪郭の強弱、ハッチ、網点など指定コマの描法だけを借用。'
    + (colorMode === 'monochrome'
      ? '紙白・黒ベタと承認済みの肌/素材トーンを守り、見本の彩色や洗いを借りない。'
      : '色のにじみ・顔料で描いた輪郭は描法にのみ使用し、固有色は台本・人物参照に従う。')
    + '同一性・衣装・ポーズ・Camera・Action・台詞・人物数・コマ割りを維持し、見本の人物・髪・背景・小物・文字は複製しない。';
}
