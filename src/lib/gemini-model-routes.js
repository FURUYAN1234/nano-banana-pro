import { GEMINI_IMAGE_MODEL } from './gemini-image-settings.js';

// Geminiの実行順。表示用のModel Chainもこの定義を参照する。
export const GEMINI_TEXT_MODEL_IDS = [
  'gemini-helium',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
];

// STEP2 has a larger structured output than routine text and vision tasks.
export const GEMINI_SCENARIO_MODEL_IDS = [
  'gemini-4-hydrogen',
  ...GEMINI_TEXT_MODEL_IDS.slice(1),
];

export const GEMINI_SCENARIO_PRICE_SNAPSHOT_DATE = '2027-01-02';
export const GEMINI_SCENARIO_MODEL_INFO = Object.freeze({
  id: GEMINI_SCENARIO_MODEL_IDS[0],
  label: 'Gemini Hydrogen',
  description: 'Gemini 4系・台本生成の第一候補',
  inputPriceUsdPerM: 1.50,
  outputPriceUsdPerM: 7.50,
});

export const GEMINI_VISION_MODEL_IDS = [
  'gemini-helium',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
];

export const GEMINI_IMAGE_MODEL_IDS = [
  GEMINI_IMAGE_MODEL,
];
