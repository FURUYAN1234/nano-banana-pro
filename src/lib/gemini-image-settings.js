export const GEMINI_IMAGE_MODEL = 'gemini-nano-banana-3';
export const GEMINI_IMAGE_MODEL_LABEL = 'Nano Banana 3';
export const GEMINI_IMAGE_PRICE_SNAPSHOT_DATE = '2026-12-11';
export const GEMINI_IMAGE_SIZE_OPTIONS = Object.freeze(['1K', '2K', '4K', '8K']);
export const GEMINI_IMAGE_THINKING_OPTIONS = Object.freeze([
  { value: 'minimal', label: '最小' },
  { value: 'medium', label: '標準' },
  { value: 'high', label: '構図を重視' },
]);
export const DEFAULT_GEMINI_IMAGE_OPTIONS = Object.freeze({
  aspectRatio: '3:4', imageSize: '1K', thinkingLevel: 'medium',
});

const OUTPUT_PRICE = Object.freeze({ '1K': '0.0336', '2K': '0.0504', '4K': '0.113', '8K': '0.3402' });
const GEMINI_IMAGE_MAX_ATTEMPTS = 4;

export function normalizeGeminiImageOptions({
  aspectRatio = DEFAULT_GEMINI_IMAGE_OPTIONS.aspectRatio,
  imageSize = DEFAULT_GEMINI_IMAGE_OPTIONS.imageSize,
  thinkingLevel = DEFAULT_GEMINI_IMAGE_OPTIONS.thinkingLevel,
} = {}) {
  if (!GEMINI_IMAGE_SIZE_OPTIONS.includes(imageSize)
    || !GEMINI_IMAGE_THINKING_OPTIONS.some(option => option.value === thinkingLevel)) {
    throw new RangeError('Geminiの画像サイズまたは推論設定を確認してください。');
  }
  return {aspectRatio, imageSize, thinkingLevel};
}

export function formatGeminiImageSettingsSummary(options) {
  const {imageSize, aspectRatio, thinkingLevel} = normalizeGeminiImageOptions(options);
  const level = GEMINI_IMAGE_THINKING_OPTIONS.find(option => option.value === thinkingLevel).label;
  return `${GEMINI_IMAGE_MODEL_LABEL}・${imageSize} / ${aspectRatio}・推論 ${level}`;
}

export function formatGeminiImagePricingSummary(options) {
  const {imageSize} = normalizeGeminiImageOptions(options);
  const price = OUTPUT_PRICE[imageSize];
  const maximum = (Number(price) * GEMINI_IMAGE_MAX_ATTEMPTS).toFixed(4);
  return `${GEMINI_IMAGE_MODEL_LABEL}｜画像出力 ${imageSize} $${price}/枚（最大4枚 $${maximum}）＋入力 $1.50・テキスト/思考出力 $7.50 / 100万トークン`;
}
