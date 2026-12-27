/**
 * AIモデルフォールバックチェーンの構成情報と更新履歴
 * 
 * ※ 更新履歴への追加は、ユーザーが明示的に指示した場合のみ行う。
 *   通常のバグフィックスではモデル構成は変わらないため、更新履歴は追加しない。
 *   モデルの順番変更・統廃合・新規追加が「確定」した時点でのみ追記する。
 */

import {
  DEFAULT_OPENAI_STEP1_MODEL_ID,
  DEFAULT_OPENAI_SCENARIO_MODEL_ID,
  DEFAULT_OPENAI_STEP3_MODEL_ID,
  getOpenAIScenarioModelRoute,
  getOpenAIVisionModelRoute,
  OPENAI_SCENARIO_TEXT_MODEL_IDS,
  OPENAI_VISION_MODEL_IDS,
} from './openai-model-routes.js';
import {
  GEMINI_SCENARIO_MODEL_IDS,
  GEMINI_TEXT_MODEL_IDS,
  GEMINI_VISION_MODEL_IDS,
  GEMINI_IMAGE_MODEL_IDS,
} from './gemini-model-routes.js';
import {
  DEFAULT_OPENAI_IMAGE_QUALITY,
  OPENAI_IMAGE_OPTIONS,
  resolveOpenAIImageOption,
} from './openai-image-settings.js';

const OPENAI_MODEL_NOTES = {
  'gpt-6.2-astra': '画像解析・文章処理を手動選択・入力$8/出力$40 USD/MTok',
  'gpt-6.2-sol': '画像解析・文章処理を手動選択・入力$2/出力$10 USD/MTok',
  'gpt-6.1-sol': '画像解析・文章処理の選択肢・入力$2/出力$10 USD/MTok',
  'gpt-6.1-terra': '画像解析・文章処理の選択肢・入力$1/出力$5 USD/MTok',
  'gpt-6-astra': 'STEP2・STEP3で選択可能・物語構成と演出推論',
  'gpt-6-sol': '画像解析・文章処理・複雑な構成と料金のバランス',
  'gpt-5.6-sol': '画像解析・文章処理・高い構成力を重視',
  'gpt-5.6-terra': '画像解析・文章処理・品質と料金のバランス',
  'gpt-6-luna': '画像解析・文章処理・低コストの軽量モデル',
  'gpt-5.6-luna': '画像解析・文章処理・軽量フォールバック',
  'gpt-4.1': '高品質・1Mコンテキスト',
  'gpt-4.1-mini': 'コスト効率・高速',
  'gpt-4.1-nano': '最軽量・最速',
  'gpt-4o': '安定実績',
};

const describeOpenAITextRoute = (modelIds) => modelIds.map((id, index) => ({
  id,
  role: index === 0 ? 'Primary' : index === modelIds.length - 1 ? 'Fallback' : 'Backup',
  note: OPENAI_MODEL_NOTES[id] || '実行時のOpenAIルート',
}));

const describeOpenAISelection = (available, route) => [
  ...describeOpenAITextRoute(route),
  ...available.filter(id => !route.includes(id)).map(id => ({
    id, role: 'Selectable', note: `${OPENAI_MODEL_NOTES[id]}・手動選択可能（自動切替対象外）`,
  })),
];

const GEMINI_MODEL_NOTES = {
  'gemini-4-hydrogen': 'Gemini 4系・台本生成の第一候補',
  'gemini-helium': 'Gemini 4系・文章と画像解析の第一候補',
  'gemini-3.8-flash': '従来のFlash',
  'gemini-3.7-flash': '前世代GA・高性能Flash',
  'gemini-3.6-flash': '前世代GA・効率重視',
  'gemini-3.5-flash': '安定GA',
  'gemini-3.5-flash-lite': '低遅延・低コスト',
  'gemini-3.1-flash-lite': '互換フォールバック',
  'gemini-nano-banana-3': 'Nano Banana 3 漫画・イラスト生成用',
  'gemini-nano-banana-2.1': 'Nano Banana 2.1 4コマ漫画生成用',
};

const describeGeminiRoute = (modelIds) => modelIds.map((id, index) => ({
  id,
  role: index === 0 ? 'Primary' : index >= modelIds.length - 2 ? 'Fallback' : 'Backup',
  note: GEMINI_MODEL_NOTES[id] || '実行時のGeminiルート',
}));

const defaultOpenAIImageOption = resolveOpenAIImageOption(DEFAULT_OPENAI_IMAGE_QUALITY);
const describeOpenAIImageRoute = () => [defaultOpenAIImageOption, ...OPENAI_IMAGE_OPTIONS].map(option => ({
  id: option.model,
  role: option.model === defaultOpenAIImageOption.model ? 'Default' : 'Selectable',
  note: option.model === defaultOpenAIImageOption.model
    ? `初期選択・${defaultOpenAIImageOption.quality}。失敗時の自動モデル切替なし`
    : '品質設定から明示選択',
})).filter((entry, index, entries) => entries.findIndex(({ id }) => id === entry.id) === index);

// OpenAI実行ルートを更新すれば、表示用Model Chainも同じ定義から組み立てられる。
export const FALLBACK_CHAIN_SOURCE_IDS = {
  'step1-gemini': GEMINI_VISION_MODEL_IDS,
  'step1-openai': OPENAI_VISION_MODEL_IDS,
  'step2-gemini': GEMINI_SCENARIO_MODEL_IDS,
  'step2-openai': OPENAI_SCENARIO_TEXT_MODEL_IDS,
  'step3-gemini': GEMINI_TEXT_MODEL_IDS,
  'step3-openai': OPENAI_SCENARIO_TEXT_MODEL_IDS,
  'step4-gemini': GEMINI_IMAGE_MODEL_IDS,
  'step4-openai': describeOpenAIImageRoute().map(({ id }) => id),
};

// 現在のフォールバックチェーン構成（各STEPごとに分離して定義）
export const FALLBACK_CHAINS = [
  {
    id: 'step1-gemini',
    step: 'STEP 1',
    label: 'キャラクター解析（画像認識）',
    description: 'キャラクターシート画像をAIが読み取り、髪色・髪型・メガネの有無・性格などをテキストデータとして抽出する。※注記: 現在のアプリのAPIは、最新APIの対応状況や安定稼働を考慮し、あえて古い世代のモデルをPrimaryに設定している場合があります。',
    provider: 'Gemini',
    sourceFile: 'src/lib/gemini.js',
    models: describeGeminiRoute(FALLBACK_CHAIN_SOURCE_IDS['step1-gemini'])
  },
  {
    id: 'step1-openai',
    step: 'STEP 1',
    label: 'キャラクター解析（画像認識）',
    description: 'キャラクターシート画像をAIが読み取り、髪色・髪型・メガネの有無・性格などをテキストデータとして抽出する。※注記: 現在のアプリのAPIは、最新APIの対応状況や安定稼働を考慮し、あえて古い世代のモデルをPrimaryに設定している場合があります。',
    provider: 'OpenAI',
    sourceFile: 'src/lib/openai-text.js',
    models: describeOpenAITextRoute(getOpenAIVisionModelRoute(DEFAULT_OPENAI_STEP1_MODEL_ID))
  },
  {
    id: 'step2-gemini',
    step: 'STEP 2',
    label: 'シナリオ生成（ストーリー構築）',
    description: 'ユーザーが入力したテーマやキーワードから、4コマ漫画のシナリオ（起承転結・セリフ・感情タグ・カメラワーク）を自動生成する。Web検索によるリアルタイムニュース取得にも対応。※注記: 現在のアプリのAPIは、最新APIの対応状況や安定稼働を考慮し、あえて古い世代のモデルをPrimaryに設定している場合があります。',
    provider: 'Gemini',
    sourceFile: 'src/lib/gemini.js',
    models: describeGeminiRoute(FALLBACK_CHAIN_SOURCE_IDS['step2-gemini'])
  },
  {
    id: 'step2-openai',
    step: 'STEP 2',
    label: 'シナリオ生成（ストーリー構築）',
    description: 'ユーザーが入力したテーマやキーワードから、4コマ漫画のシナリオ（起承転結・セリフ・感情タグ・カメラワーク）を自動生成する。※注記: 現在のアプリのAPIは、最新APIの対応状況や安定稼働を考慮し、あえて古い世代のモデルをPrimaryに設定している場合があります。',
    provider: 'OpenAI',
    sourceFile: 'src/lib/openai-text.js',
    models: describeOpenAISelection(OPENAI_SCENARIO_TEXT_MODEL_IDS, getOpenAIScenarioModelRoute())
  },
  {
    id: 'step3-gemini',
    step: 'STEP 3',
    label: 'プロンプト組立（画像指示文の構築）',
    description: 'シナリオのセリフ・感情・カメラアングルを解析し、画像生成AIに渡す超詳細なプロンプト（英語の指示文）を自動構築する。キャラクターの配置ルールやクローン防止ロジックもここで適用。※注記: 現在のアプリのAPIは、最新APIの対応状況や安定稼働を考慮し、あえて古い世代のモデルをPrimaryに設定している場合があります。',
    provider: 'Gemini',
    sourceFile: 'src/lib/gemini.js',
    models: describeGeminiRoute(FALLBACK_CHAIN_SOURCE_IDS['step3-gemini'])
  },
  {
    id: 'step3-openai',
    step: 'STEP 3',
    label: 'プロンプト組立（画像指示文の構築）',
    description: 'シナリオのセリフ・感情・カメラアングルを解析し、画像生成AIに渡す超詳細なプロンプト（英語の指示文）を自動構築する。キャラクターの配置ルールやクローン防止ロジックもここで適用。※注記: 現在のアプリのAPIは、最新APIの対応状況や安定稼働を考慮し、あえて古い世代のモデルをPrimaryに設定している場合があります。',
    provider: 'OpenAI',
    sourceFile: 'src/lib/openai-text.js',
    models: describeOpenAITextRoute(getOpenAIScenarioModelRoute(DEFAULT_OPENAI_STEP3_MODEL_ID))
  },
  {
    id: 'step4-gemini',
    step: 'STEP 4',
    label: '4コマ漫画画像生成',
    description: '組み立てたプロンプトとキャラクターシート参照画像をAIに渡し、4コマ漫画の画像を1枚生成する。フキダシ・背景・カメラワーク・感情演出を含む完成画像が出力される。※注記: 現在のアプリのAPIは、最新APIの対応状況や安定稼働を考慮し、あえて古い世代のモデルをPrimaryに設定している場合があります。',
    provider: 'Gemini',
    sourceFile: 'src/lib/imagen.js',
    models: describeGeminiRoute(FALLBACK_CHAIN_SOURCE_IDS['step4-gemini'])
  },
  {
    id: 'step4-openai',
    step: 'STEP 4',
    label: '4コマ漫画画像生成',
    description: '組み立てたプロンプトをChatGPTに渡し、4コマ漫画の画像を1枚生成する。フキダシ・背景・カメラワーク・感情演出を含む完成画像が出力される。※注記: 現在のアプリのAPIは、最新APIの対応状況や安定稼働を考慮し、あえて古い世代のモデルをPrimaryに設定している場合があります。',
    provider: 'OpenAI',
    sourceFile: 'src/lib/openai-image-settings.js',
    models: describeOpenAIImageRoute()
  }
];

// 更新履歴データ（新しい順に並べる。上に積み上がる方式。）
// ※ ユーザーの明示的な指示があった場合のみ、ここにエントリを追加する。
//   通常のバグフィックスでは追加しない。
//   date は必ず 'YYYY-MM-DD HH:MM JST' 形式で日時を記録すること。
export const getFallbackChains = (selection = {}) => {
  const {
    analysisModelId = DEFAULT_OPENAI_STEP1_MODEL_ID,
    scenarioModelId = DEFAULT_OPENAI_SCENARIO_MODEL_ID,
    promptModelId = DEFAULT_OPENAI_STEP3_MODEL_ID,
  } = typeof selection === 'string' ? { scenarioModelId: selection } : selection;
  const routes = {
    'step1-openai': getOpenAIVisionModelRoute(analysisModelId),
    'step2-openai': getOpenAIScenarioModelRoute(scenarioModelId),
    'step3-openai': getOpenAIScenarioModelRoute(promptModelId),
  };
  return FALLBACK_CHAINS.map(chain => {
    const route = routes[chain.id];
    if (!route) return chain;
    return {
      ...chain,
      description: `${chain.step}の選択モデルから表示順に実行。Selectableは自動切替の対象外で、制作前に手動選択できます。`,
      models: describeOpenAISelection(FALLBACK_CHAIN_SOURCE_IDS[chain.id], route),
    };
  });
};

export const FALLBACK_CHAIN_HISTORY = [
  {
    version: 'v8.0.5', date: '2026-11-18 09:50 JST',
    note: 'GPT-6.2 Astra・Solを画像解析、台本、描画指示の手動選択に追加。選択中のモデルに合わせて検査と参考料金を表示。',
    changes: [
      { step: 'STEP1–3 (OpenAI)', action: '選択肢', detail: '既定はGPT-6 Luna。GPT-6.2は明示選択で利用できます。' },
      { step: 'OpenAI', action: '料金', detail: 'キャッシュ読取、30分書込、長文に対応したStandardトークン料金を表示。' },
    ],
  },
  {
    version: 'v7.0.8', date: '2026-10-15',
    note: 'OpenAIの終了予定モデルを現行ルートから除外。画像解析・STEP3・STEP2の表示と実行定義を同期。',
    changes: [
      { step: 'STEP 1 / STEP 3 (OpenAI)', action: '移行', detail: 'GPT-6.1 Solから現行のSol/Terra/Lunaへ。STEP2の選択モデルは独立して維持。' },
    ],
  },
  {
    version: 'v6.9.2', date: '2026-10-07',
    note: 'Gemini画像生成をNano Banana 2.1へ更新。Model Chain・保存画像のモデル情報・参考料金を同期。',
    changes: [
      { step: 'STEP 4 (Gemini)', action: '更新', detail: 'gemini-nano-banana-2.1 / Interactions API / 1K・3:4。旧画像モデルへの自動切替なし。' },
    ],
  },
  // ↑ 新しいエントリはここに追加する（降順）
  {
    version: 'v6.7.4', date: '2026-09-30 22:06 JST',
    note: 'GPT-6.1 Solを追加。表示・コピー内容をSTEP2の選択中モデルの実行経路へ連動。',
    changes: [
      { step: 'STEP 2 (OpenAI)', action: '初期モデル', detail: '公開版はgpt-6.1-sol。Astraは明示選択可能。ローカル開発版はLunaを維持。' },
      { step: 'STEP 2 (OpenAI)', action: '互換性', detail: '6.1系を推論モデルとして判定し、現行の送信パラメーターと32,768トークン枠を使用。' },
    ],
  },
  {
    version: 'v6.5.9',
    date: '2026-09-25 14:51 JST',
    note: 'デプロイ前の公式情報照合に合わせ、Gemini文章・Visionの実行経路とModel Chain表示を更新。',
    changes: [
      { step: 'STEP 1-3 (Gemini)', action: '更新', detail: 'gemini-3.8-flash → 3.7-flash → 3.6-flash → 3.5-flash → 3.5-flash-lite → 3.1-flash-lite' },
      { step: 'STEP 2 (Gemini)', action: '料金', detail: '2026-09-25時点のGemini 3.8 Flash導入価格 $0.75 / $3.75 USD/MTokを表示' },
      { step: 'API互換', action: '更新', detail: 'Gemini 3.8で非推奨のtemperature送信を除去し、maxOutputTokensだけを送信' },
    ]
  },
  {
    version: 'v6.2.5',
    date: '2026-09-16 07:08 JST',
    note: 'Geminiを含む全API実行経路とModel Chain表示を連動化。',
    changes: [
      { step: 'STEP 1-4 (Gemini)', action: '同期', detail: '通常・Vision・画像生成の実行配列から画面表示を組み立てる' },
      { step: 'pre-deploy', action: '検証', detail: 'OpenAIとGeminiの実行経路と表示の同期契約に失敗するとリリースを停止' },
    ]
  },
  {
    version: 'v6.2.4',
    date: '2026-09-16 06:50 JST',
    note: 'OpenAI実行経路を唯一の定義にし、Model Chain表示とpre-deploy検査を連動化。',
    changes: [
      { step: 'STEP 1-3 (OpenAI)', action: '同期', detail: '通常・シナリオ・Visionの実行配列から画面表示を組み立てる' },
      { step: 'STEP 4 (OpenAI)', action: '同期', detail: '画像設定の初期選択・明示選択・代替選択から画面表示を組み立てる' },
      { step: 'pre-deploy', action: '検証', detail: '実行経路と表示の同期契約に失敗するとリリースを停止' },
    ]
  },
  {
    version: 'v6.2.3',
    date: '2026-09-16 00:00 JST',
    note: '実行時ルートに合わせて、表示用スナップショットと事前点検の対象を同期。',
    changes: [
      { step: 'STEP 2 (OpenAI)', action: '構成', detail: 'gpt-6-astra → gpt-5.6-sol → gpt-4.1 → gpt-4.1-mini → gpt-4.1-nano → gpt-4o' },
      { step: 'STEP 4 (OpenAI)', action: '構成', detail: 'Sunburstを認証済み時の初期選択、Flareを明示選択、gpt-image-2を2.5利用不可時の初期選択として表示' },
    ]
  },
  {
    version: 'v4.7.1',
    date: '2026-06-19 17:26 JST',
    note: 'Nano Banana 2とChatGPT Images 2.0の実検証結果に合わせ、STEP4画像生成の正しい送信設定と制限事項を履歴へ明記。',
    changes: [
      { step: 'STEP 4 (Gemini)', action: '構成', detail: 'gemini-3.1-flash-image（Nano Banana 2）固定。preview系へのロールバックなし' },
      { step: 'STEP 4 (Gemini)', action: '設定', detail: 'REST v1beta / responseModalities=["TEXT","IMAGE"] のみ。imageConfigは送信しない' },
      { step: 'STEP 4 (OpenAI)', action: '構成', detail: 'gpt-image-2 固定。1024x1792 / high / output_format=png / 600秒タイムアウト' },
      { step: 'STEP 3-4', action: '安全対策', detail: '4コマ見出しと各コマ1つ以上の「」付きセリフを検証し、不完全シナリオの画像生成を停止' },
      { step: '品質注記', action: '仕様', detail: '画像内文字はモデルがピクセルとして描画するため、完全な文字一致は保証されない' },
    ]
  },
  {
    version: 'v4.7.0',
    date: '2026-06-19 15:37 JST',
    note: 'Gemini画像生成モデルをpreview廃止予定に合わせて現行GA構成へ更新し、OpenAI画像生成の送信前ガードを追加。',
    changes: [
      { step: 'STEP 4 (Gemini)', action: '構成', detail: 'gemini-3.1-flash-image（Nano Banana 2）固定' },
      { step: 'STEP 4 (Gemini)', action: '設定', detail: 'REST v1beta / responseModalities=["TEXT","IMAGE"] のみ（imageConfigなし）' },
      { step: 'STEP 4 (OpenAI)', action: '安全対策', detail: 'gpt-image-2 プロンプト32,000文字上限チェック / output_format=png' },
    ]
  },
  {
    version: 'v4.5.2',
    date: '2026-05-30 11:09 JST',
    note: '初期スナップショット（フォールバックチェーン ビューア導入時点の構成）',
    changes: [
      { step: 'STEP 1 (Gemini)', action: '構成', detail: 'gemini-3.5-flash → 2.5-flash → 2.5-pro → flash-latest → pro-latest' },
      { step: 'STEP 1 (OpenAI)', action: '構成', detail: 'gpt-4.1 → 4o → 4.1-mini' },
      { step: 'STEP 2 (Gemini)', action: '構成', detail: 'gemini-3.5-flash → 2.5-flash → 2.5-pro → flash-latest → pro-latest' },
      { step: 'STEP 2 (OpenAI)', action: '構成', detail: 'gpt-4.1 → 4.1-mini → 4.1-nano → 4o' },
      { step: 'STEP 3 (Gemini)', action: '構成', detail: 'gemini-3.5-flash → 2.5-flash → 2.5-pro → flash-latest → pro-latest' },
      { step: 'STEP 3 (OpenAI)', action: '構成', detail: 'gpt-4.1 → 4.1-mini → 4.1-nano → 4o' },
      { step: 'STEP 4 (Gemini)', action: '構成', detail: 'gemini-3.1-flash-image-preview → 2.5-flash-image' },
      { step: 'STEP 4 (OpenAI)', action: '構成', detail: 'gpt-image-2（単一）' },
    ]
  }
];
