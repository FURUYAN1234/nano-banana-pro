import { frameGeminiInput } from './balloon-edit-frame.js';
import { generateImageWithOpenAI } from './openai.js';
import { generateImageWithImagen } from './imagen.js';
import { OPENAI_IMAGE_SIZE_OPTIONS, resolveOpenAIImageOption } from './openai-image-settings.js';
import { GEMINI_IMAGE_MODEL } from './gemini-image-settings.js';

function asDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('編集用PNGを読み取れませんでした。'));
    reader.readAsDataURL(blob);
  });
}

export function balloonRemovalInstruction({ width, height, regions }, nativeMask) {
  const locations = regions.map(({ x, y, w, h }, i) =>
    `${i + 1}. x=${x}, y=${y}, width=${w}, height=${h} px`);
  return [
    '漫画原稿の絵を復元する画像編集。入力を構図・画風・色の見本として用い、元と同じページを出力する。',
    `キャンバス幅 ${width} px、高さ ${height} px。出力は1ページ、クロップ0 px、回転0度。原点は左上、xは右向き、yは下向き。`,
    `消すフキダシは${regions.length}個。以下は紙面上の外接矩形で、実際に編集する形はしっぽを含むマスクに従う。`,
    ...locations,
    nativeMask ? '編集範囲は添付PNGマスクの透明部。' : '第2画像は位置を示すマスク。白が編集範囲、黒が保持範囲。第1画像を編集する。',
    '該当する白地、囲み線、しっぽ、台詞をすべて消し、下に隠れていた絵を周囲から自然につなぐ。',
    '各コマに新たに描く顔・頭・人物は0人。マスクの縁まで既に見えている人物の髪や衣服は同じ人の輪郭として延長し、既に見える顔を繰り返さない。',
    '縁に人物の続きが見えない箇所は、そのコマの壁、床、空、網点など、境界から読み取れる背景だけで埋める。隠れた人物や小道具を想像して追加しない。',
    '境界に続く髪・服・建物の線、網点の大きさ・間隔、集中線の向き、光の連続性を合わせる。フキダシの跡や文字の残像を残さない。',
    '人物・ポーズ・コマ枠・題字・看板や機器に印刷された文字・擬音・クレジットは原稿の位置と表記を保つ。'
  ].join('\n');
}

// The worker handles pixels. Provider credentials stay in the app's existing API session.
export async function editBalloonBackground(input, { provider, quality, signal }) {
  const framed = provider === 'gemini' ? await frameGeminiInput(input) : input;
  const source = await asDataUrl(framed.source);
  signal.throwIfAborted();
  const openAI = provider === 'openai';
  const prompt = balloonRemovalInstruction(framed, openAI);
  const options = openAI ? resolveOpenAIImageOption(quality) : null;
  const sourceSize = `${input.width}x${input.height}`;
  const size = OPENAI_IMAGE_SIZE_OPTIONS.some(item => item.value === sourceSize) ? sourceSize : 'auto';
  const response = openAI
    ? await generateImageWithOpenAI(prompt, () => {}, {
      quality, size, signal, imageInputs: [{ image_url: source }], editMask: input.mask
    })
    : await generateImageWithImagen(prompt, () => {}, [source, await asDataUrl(framed.guide)], { signal, aspectRatio: framed.aspectRatio });
  signal.throwIfAborted();
  if (response.usedModel !== (options?.model ?? GEMINI_IMAGE_MODEL)) {
    throw new Error('画像編集の応答モデルが選択したモデルと一致しません。');
  }
  if (!response.base64Img) throw new Error('フキダシを除いた画像を受信できませんでした。');
  const binary = atob(response.base64Img.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const edited = new Blob([bytes], { type: response.mimeType || 'image/png' });
  return {
    image: openAI ? edited : await framed.restore(edited),
    model: response.usedModel,
    quality: options?.quality,
    requestId: response.requestId
  };
}
