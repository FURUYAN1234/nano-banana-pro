import { diagnosticFetch as fetch } from './diagnostics.js';
import { geminiApiBaseUrl } from './gemini-endpoint.js';
import { getApiWorkSignal, throwIfApiWorkCancelled } from './api-work-cancellation.js';
import { getApiKey } from './gemini.js';
import { createApiError, readApiJson } from './api-errors.js';
import { DEFAULT_GEMINI_IMAGE_OPTIONS, GEMINI_IMAGE_MODEL, normalizeGeminiImageOptions } from './gemini-image-settings.js';
import { assertApiImageInputCount } from './image-input-budget.js';

const GEMINI_BASE_URL = geminiApiBaseUrl();
const GEMINI_IMAGE_TIMEOUT_MS = 600_000;
const BASE64_IMAGE = /^[A-Za-z0-9+/]+={0,2}$/;
const IMAGE_SIGNATURES = { 'image/jpeg': '/9j/', 'image/png': 'iVBORw0KGgo' };
const isBase64Image = data => typeof data === 'string' && data.length % 4 === 0 && BASE64_IMAGE.test(data);

export function buildGeminiImageGenerationConfig({
  aspectRatio = DEFAULT_GEMINI_IMAGE_OPTIONS.aspectRatio,
  imageSize = DEFAULT_GEMINI_IMAGE_OPTIONS.imageSize,
  colorMode,
} = {}) {
  const monochrome = colorMode === 'monochrome';
  return {
    type: 'image',
    mime_type: monochrome ? 'image/png' : 'image/jpeg',
    aspect_ratio: aspectRatio,
    image_size: imageSize,
    ...(monochrome ? { background: 'opaque' } : {}),
  };
}

function makeImageInput(image) {
  if (typeof image !== 'string' || !image.trim()) throw new TypeError('参照画像のデータが空です。');
  const dataUrl = image.match(/^data:(image\/[a-z\d.+-]+);base64,([\s\S]+)$/i);
  const mime_type = dataUrl?.[1].toLowerCase() ?? 'image/png';
  const data = (dataUrl?.[2] ?? image).replace(/\s+/g, '');
  if (!isBase64Image(data)) throw new TypeError('参照画像をBase64として読み取れませんでした。');
  return { type: 'image', mime_type, data };
}

// The narrative illustration flow requests one image from a completed interaction.
export async function generateImageWithImagen(prompt, onStatusUpdate, referenceImages = [], imageOptions = {}) {
  if (!Array.isArray(referenceImages)) throw new TypeError('Gemini参照画像は配列で指定してください。');
  if (typeof prompt !== 'string' || !prompt.trim()) throw new TypeError('画像生成の指示が空です。');
  assertApiImageInputCount('gemini', referenceImages.length);
  const workSignal = getApiWorkSignal(imageOptions.signal);
  throwIfApiWorkCancelled(workSignal);
  const key = getApiKey();
  if (!key) throw new Error('API Key is not set.');

  const options = normalizeGeminiImageOptions(imageOptions);
  const responseFormat = buildGeminiImageGenerationConfig({ ...options, colorMode: imageOptions.colorMode });
  const details = {provider: 'Gemini', model: GEMINI_IMAGE_MODEL};
  const imageInputs = referenceImages.map(makeImageInput);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_IMAGE_TIMEOUT_MS);
  if (imageInputs.length) onStatusUpdate?.(`[REF] ${imageInputs.length}枚の参照画像を添付してマルチモーダル生成を実行`);
  try {
    imageOptions.onRequestStart?.();
    const response = await fetch(`${GEMINI_BASE_URL}/v1beta/interactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        model: GEMINI_IMAGE_MODEL,
        input: [{type: 'text', text: prompt}, ...imageInputs],
        response_format: responseFormat,
        generation_config: {thinking_level: options.thinkingLevel},
      }),
      signal: AbortSignal.any([controller.signal, workSignal]),
    });
    const data = await readApiJson(response, details);
    throwIfApiWorkCancelled(workSignal);
    const finalParts = Array.isArray(data.steps) ? data.steps
      .filter(step => step.type === 'model_output')
      .flatMap(step => Array.isArray(step.content) ? step.content : []) : [];
    const images = finalParts.filter(part => part.type === 'image' && part.thought !== true);
    if (data.status !== 'completed' || images.length !== 1) {
      const blocked = /(?:safety|prohibited|blocklist)/i.test(String(data.status));
      throw createApiError(`Geminiから完成画像1枚を受信できませんでした。状態: ${data.status || '不明'}、最終画像: ${images.length}枚。`, {
        ...details, status: response.status, code: blocked ? 'content_policy_violation' : 'NO_IMAGE_OUTPUT',
      });
    }
    const { mime_type: mimeType, data: base64Img } = images[0];
    if (!IMAGE_SIGNATURES[mimeType] || !isBase64Image(base64Img) || !base64Img.startsWith(IMAGE_SIGNATURES[mimeType])) {
      throw createApiError('Geminiの完成画像を読み取れませんでした。', {...details, status: response.status, code: 'INVALID_IMAGE_OUTPUT'});
    }
    if (responseFormat.mime_type === 'image/png' && mimeType !== 'image/png') {
      throw createApiError('白黒漫画のPNGを要求しましたが、GeminiからJPEGが返りました。', {...details, status: response.status, code: 'INVALID_IMAGE_OUTPUT'});
    }
    const responseModel = data.modelVersion ?? data.model;
    if (responseModel && (typeof responseModel !== 'string' || responseModel.replace(/^models\//, '') !== GEMINI_IMAGE_MODEL)) {
      throw createApiError('Geminiの応答モデルが指定したモデルと一致しません。', {...details, code: 'IMAGE_MODEL_MISMATCH'});
    }
    onStatusUpdate?.(`[INFO] Geminiの完成画像を受信 (${mimeType})`);
    return {
      base64Img, mimeType, usedModel: GEMINI_IMAGE_MODEL,
      imageRequest: {
        interactionId: data.id || undefined, requestedModel: GEMINI_IMAGE_MODEL, responseModel, ...options,
        requestedMimeType: responseFormat.mime_type, responseMimeType: mimeType,
      },
    };
  } catch (error) {
    throwIfApiWorkCancelled(workSignal);
    if (controller.signal.aborted) throw createApiError('Geminiの画像生成が10分で時間切れになりました。', {...details, code: 'TIMEOUT'});
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
