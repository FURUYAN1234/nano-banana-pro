import { diagnosticFetch as fetch } from './diagnostics.js';
import { createApiError } from './api-errors.js';
import { getApiWorkSignal, throwIfApiWorkCancelled } from './api-work-cancellation.js';
// ※ OpenAIの画像生成はフォールバック配列を持たず、最高品質の単一モデルを直接指定します。
import { clearApiSession, getApiCredential, setApiSession } from './api-session.js';
import { assertPrintableDialogue } from './bubble-text.js';
import { OPENAI_IMAGE_PROMPT_MAX_CHARS, assertImagePromptBudget, normalizeImagePromptForMultipart } from './image-prompt-budget.js';

import { resolveOpenAIImageOption, normalizeOpenAIImageSize } from './openai-image-settings.js';
import {OPENAI_IMAGE_INPUT_LIMIT, normalizeOpenAIImageUpload, usesOpenAIImageMultipart} from './openai-image-references.js';
const OPENAI_IMAGE_TIMEOUT_MS = 600000;
const OPENAI_IMAGE_TIMEOUT_SECONDS = OPENAI_IMAGE_TIMEOUT_MS / 1000;

export const buildOpenAIImageRequestBody = (prompt, { stream = true, quality, size } = {}) => ({
  model: resolveOpenAIImageOption(quality).model,
  prompt: assertPrintableDialogue(prompt),
  n: 1,
  size: normalizeOpenAIImageSize(size),
  quality: resolveOpenAIImageOption(quality).quality,
  output_format: "png",
  moderation: "low",
  ...(stream ? { stream: true, partial_images: 1 } : {}),
});

export function buildOpenAIImageRequest(prompt, {quality, size, stream = true, imageInputs = [], panelEdit = false} = {}) {
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('画像生成プロンプトが空です。');
  if (prompt.length > OPENAI_IMAGE_PROMPT_MAX_CHARS) throw new Error('参照説明を含む画像生成プロンプトが32,000文字を超えています。本文を確認してください。');
  if (!Array.isArray(imageInputs)) throw new Error('OpenAI参照画像は配列で指定してください。');
  if (imageInputs.length > OPENAI_IMAGE_INPUT_LIMIT) throw new Error('OpenAI画像入力は元画像を含めて最大16枚です。');
  const images = imageInputs.map((item, i) => ({
    image_url: normalizeOpenAIImageUpload(item?.image_url, `送信画像${i + 1}`),
  }));
  const isEdit = images.length > 0;
  if (typeof panelEdit !== 'boolean' || (panelEdit && images.length !== 1)) {
    throw new Error('コマ修正は対象コマの画像1枚だけを指定してください。');
  }
  return {
    url: `https://api.openai.com/v1/images/${isEdit ? 'edits' : 'generations'}`,
    body: {...buildOpenAIImageRequestBody(prompt, {quality, size, stream}),
      ...(panelEdit ? {size: 'auto'} : {}), ...(isEdit ? {images} : {})},
    isEdit,
  };
}

async function generateOpenAIImageEdit(request, selectedOption, apiKey, statCallback, workSignal, editMask, onRequestStart) {
  if (editMask && (!(editMask instanceof Blob) || editMask.type !== 'image/png' || !editMask.size || request.body.images.length !== 1)) {
    throw new Error('領域を指定する画像編集には同寸のPNGマスクと元画像1枚が必要です。');
  }
  const multipart = Boolean(editMask) || usesOpenAIImageMultipart(request.body.images);
  const prompt = multipart ? assertImagePromptBudget(normalizeImagePromptForMultipart(request.body.prompt)) : request.body.prompt;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OPENAI_IMAGE_TIMEOUT_MS);
  const signal = AbortSignal.any([controller.signal, workSignal]);
  try {
    let body;
    if (multipart) {
      body = new FormData();
      for (const [name, value] of Object.entries(request.body)) {
        if (name !== 'images') body.append(name, name === 'prompt' ? prompt : String(value));
      }
      request.body.images.forEach(({image_url}, index) => {
        const comma = image_url.indexOf(',');
        const mime = image_url.slice(5, image_url.indexOf(';'));
        const binary = atob(image_url.slice(comma + 1));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        body.append('image[]', new Blob([bytes], {type: mime}), `image-${index + 1}.${mime.slice(6)}`);
      });
      if (editMask) body.append('mask', editMask, 'balloons-mask.png');
      statCallback('[OpenAI] 高解像度の元画像を、縮小・再圧縮せずファイル形式で送信します。');
    } else body = JSON.stringify(request.body);
    throwIfApiWorkCancelled(workSignal);
    onRequestStart?.();
    const response = await fetch(request.url, {
      method: 'POST',
      headers: {...(!multipart ? {'Content-Type': 'application/json'} : {}), 'Authorization': `Bearer ${apiKey}`},
      body,
      signal,
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      const message = String(data.error?.message || response.statusText)
        .replace(/data:image\/[^\s"']+/g, '[image data omitted]');
      throw new Error(`OpenAI API Error: ${response.status} ${message}`);
    }
    const contentType = response.headers?.get?.('content-type') || '';
    let base64Img;
    if (contentType.includes('text/event-stream')) {
      base64Img = await readOpenAIImageStream(response, statCallback, {eventPrefix: 'image_edit', signal});
    } else {
      const data = await response.json();
      base64Img = data.data?.[0]?.b64_json;
    }
    throwIfApiWorkCancelled(workSignal);
    if (typeof base64Img !== 'string' || !base64Img.trim()) throw new Error('OpenAI画像編集の応答に完成画像データが含まれていませんでした。');
    statCallback('[OpenAI] 参照画像を使った画像生成が完了しました。');
    const requestId = response.headers?.get?.('x-request-id');
    return {base64Img, mimeType: 'image/png', usedModel: selectedOption.model, ...(requestId ? {requestId} : {})};
  } catch (error) {
    throwIfApiWorkCancelled(workSignal);
    if (controller.signal.aborted || error?.name === 'AbortError') {
      throw new Error(`API Time out (${OPENAI_IMAGE_TIMEOUT_SECONDS}秒経過)。画像編集の完了を確認できませんでした。`);
    }
    // Provider errors may echo input data. Never return credentials or image data to UI logs.
    const message = String(error?.message || 'OpenAI画像編集でエラーが発生しました。')
      .split(apiKey).join('[credential omitted]')
      .replace(/data:image\/[^\s"'<>]+/gi, '[image data omitted]')
      .replace(/\bsk-[A-Za-z0-9_-]+/g, '[credential omitted]');
    const safeError = new Error(message);
    if (error?.name === 'TypeError' || error?.name === 'SyntaxError') safeError.name = error.name;
    throw safeError;
  } finally {
    clearTimeout(timer);
  }
}

const isBrowserStreamFetchFailure = (error) => (
  error?.name === 'TypeError'
  && /failed to fetch|networkerror|load failed/i.test(error?.message || '')
);

export const setOpenAIApiKey = (key) => {
    if (key) setApiSession('openai', key);
    else clearApiSession('openai');
};

export const getOpenAIApiKey = () => {
    return getApiCredential('openai');
};

export const readOpenAIImageStream = async (
  response,
  statCallback = () => {},
  {eventPrefix = 'image_generation', signal} = {},
) => {
  throwIfApiWorkCancelled(signal);
  if (!response.body || typeof response.body.getReader !== 'function') {
    throw new Error('OpenAI画像ストリームを読み取れませんでした。');
  }
  const reader = response.body.getReader();
  // fetchの中断伝播だけに依存せず、待機中のread自体を解除する。
  const cancelReader = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', cancelReader, {once:true});
  const decoder = new TextDecoder();
  let buffer = '';
  let finalImage = '';

  const processEvent = rawEvent => {
    const data = rawEvent.split(/\r?\n/)
      .filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).trimStart()).join('\n').trim();
    if (!data || data === '[DONE]') return;
    let event;
    try {
      event = JSON.parse(data);
    } catch {
      throw new Error('OpenAI画像ストリームの応答形式が不正です。');
    }
    if (event?.type === 'error' || event?.error) {
      const message = String(event.error?.message || event.message || 'OpenAI画像生成ストリームでエラーが発生しました。');
      throw createApiError(message.replace(/data:image\/[^\s"']+/g, '[image data omitted]'), {
        provider: 'openai', code: event.error?.code ?? event.code,
      });
    }
    if (event?.type === `${eventPrefix}.partial_image`) {
      statCallback(`[OpenAI] 途中画像を受信しました (${Number(event.partial_image_index || 0) + 1})。最終画像を待機中...`);
    }
    if (event?.type === `${eventPrefix}.completed` && event.b64_json) {
      if (typeof event.b64_json !== 'string' || !event.b64_json.trim()) {
        throw new Error('OpenAI画像編集の完成画像データが不正です。');
      }
      finalImage = event.b64_json;
    }
  };

  try {
    while (true) {
      const chunk = await reader.read();
      throwIfApiWorkCancelled(signal);
      buffer += decoder.decode(chunk.value || new Uint8Array(), {stream: !chunk.done});
      let boundary = buffer.match(/\r?\n\r?\n/);
      while (boundary) {
        processEvent(buffer.slice(0, boundary.index));
        buffer = buffer.slice(boundary.index + boundary[0].length);
        boundary = buffer.match(/\r?\n\r?\n/);
      }
      if (chunk.done) break;
    }
    throwIfApiWorkCancelled(signal);
    if (buffer.trim()) processEvent(buffer);
    if (!finalImage) throw new Error('OpenAI画像ストリームに最終画像データが含まれていませんでした。');
    return finalImage;
  } finally {
    signal?.removeEventListener('abort', cancelReader);
    reader.releaseLock();
  }
};

export const generateImageWithOpenAI = async (prompt, statCallback, options = {}) => {
  const workSignal = getApiWorkSignal(options.signal);
  throwIfApiWorkCancelled(workSignal);
  const selectedOption = resolveOpenAIImageOption(options.quality);
  const quality = selectedOption.value;
  statCallback(`[OpenAI] ${selectedOption.label} にリクエストを送信中...`);
  
  const apiKey = getOpenAIApiKey();
  if (!apiKey) {
    throw new Error("OpenAI APIキーが設定されていません。");
  }

  const promptLength = prompt?.length || 0;
  if (promptLength > OPENAI_IMAGE_PROMPT_MAX_CHARS) {
    throw new Error(`OpenAI画像生成プロンプトが長すぎます（${promptLength.toLocaleString()}文字 / 上限${OPENAI_IMAGE_PROMPT_MAX_CHARS.toLocaleString()}文字）。プロンプトを短くしてから再実行してください。`);
  }
  if (promptLength > OPENAI_IMAGE_PROMPT_MAX_CHARS * 0.9) {
    statCallback(`[WARN] OpenAI画像生成プロンプトが上限に近づいています（${promptLength.toLocaleString()} / ${OPENAI_IMAGE_PROMPT_MAX_CHARS.toLocaleString()}文字）`);
  }

  const request = buildOpenAIImageRequest(prompt, {
    quality,
    size: options.size,
    panelEdit: options.panelEdit,
    imageInputs: options.imageInputs ?? [],
  });
  if (request.isEdit) {
    // For an imported canvas outside the manga size presets, keep the input aspect.
    if (options.editMask && options.size === 'auto') request.body.size = 'auto';
    return generateOpenAIImageEdit(request, selectedOption, apiKey, statCallback, workSignal, options.editMask, options.onRequestStart);
  }
  if (options.onRequestStart) throw new Error('自動修正に必要な元画像を送信できません。');

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? OPENAI_IMAGE_TIMEOUT_MS;
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs); // Covers headers and the complete body.

  const fetchImage = (stream) => fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`
    },
    body: JSON.stringify(buildOpenAIImageRequestBody(prompt, { stream, quality, size: options.size })),
    signal: AbortSignal.any([controller.signal, workSignal])
  });

  try {
    let response;
    try {
      response = await fetchImage(true);
    } catch (error) {
      throwIfApiWorkCancelled(workSignal);
      if (controller.signal.aborted) throw error;
      if (!isBrowserStreamFetchFailure(error)) throw error;
      statCallback('[WARN] 画像ストリーム接続に失敗したため、通常応答で1回再試行します...');
      response = await fetchImage(false);
    }

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const message = String(errorData.error?.message || response.statusText)
        .split(apiKey).join('[credential omitted]')
        .replace(/data:image\/[^\s"'<>]+/gi, '[image data omitted]');
      throw new Error(`OpenAI API Error: ${response.status} ${message}`);
    }

    const contentType = response.headers?.get?.('content-type') || '';
    if (contentType.includes('text/event-stream')) {
      const base64Img = await readOpenAIImageStream(response, statCallback, {signal:AbortSignal.any([controller.signal, workSignal])});
      throwIfApiWorkCancelled(workSignal);
      statCallback("[OpenAI] 画像の生成に成功しました。");
      return {base64Img, mimeType: 'image/png', usedModel: selectedOption.model};
    }

    const data = await response.json();
    throwIfApiWorkCancelled(workSignal);
    const base64Img = data.data?.[0]?.b64_json;
    if (typeof base64Img !== 'string' || !base64Img.trim()) {
      throw new Error('APIレスポンスに画像データが含まれていませんでした。');
    }
    statCallback("[OpenAI] 画像の生成に成功しました。");
    return {base64Img, mimeType: 'image/png', usedModel: selectedOption.model};
  } catch (error) {
    throwIfApiWorkCancelled(workSignal);
    if (controller.signal.aborted || error?.name === 'AbortError') {
      throw new Error(`API Time out (${Math.ceil(timeoutMs / 1000)}秒経過による強制切断)。画像生成の完了を確認できませんでした。`);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
};
