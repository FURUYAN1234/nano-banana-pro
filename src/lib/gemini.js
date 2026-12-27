import { diagnosticFetch as fetch } from './diagnostics.js';
import { geminiApiBaseUrl } from './gemini-endpoint.js';
import { getApiWorkSignal } from './api-work-cancellation.js';
import { clearApiSession, getApiCredential, setApiSession } from './api-session.js';
import { geminiSources } from './sns-explanation.js';
import { GEMINI_SCENARIO_MODEL_IDS, GEMINI_TEXT_MODEL_IDS, GEMINI_VISION_MODEL_IDS } from './gemini-model-routes.js';
import {createApiError, readApiJson, aggregateApiErrors, formatApiErrorDetails, shouldStopApiFallback} from './api-errors.js';

/**
 * Gemini API Client for Nano Banana Pro (Thinking Mode Edition)
 * (自動モデル探索機能は廃止され、指定された静的フォールバックリストを厳密に遵守します。)
 * 接続エラー時の「Account Model Diagnosis」は、エラーログ出力のための診断専用です。
 */

const GEMINI_BASE_URL = geminiApiBaseUrl();
const GEMINI_TEXT_TIMEOUT_MS = 600_000;
// Gemini counts thinking and structured scene observations against the same limit.
const GEMINI_IMAGE_QA_OUTPUT_TOKENS = 24_576;

export const setApiKey = (key) => {
    if (key) setApiSession('gemini', key);
    else clearApiSession('gemini');
};

export const getApiKey = () => {
    return getApiCredential('gemini');
};

const GEMINI_SAFETY_SETTINGS = [
    { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
    { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
    { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
    { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
];

export const postGeminiGenerateContent = async (modelId, requestBody, timeoutMs = GEMINI_TEXT_TIMEOUT_MS, signal) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const response = await fetch(`${GEMINI_BASE_URL}/v1beta/models/${modelId}:generateContent`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": getApiKey()
            },
            body: JSON.stringify({
                ...requestBody,
                safetySettings: GEMINI_SAFETY_SETTINGS
            }),
            signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
        });
        return await readApiJson(response, {provider:'gemini', model:modelId});
    } catch (e) {
        if (signal?.aborted) throw createApiError('処理を中断しました。', {provider:'gemini', model:modelId, code:'CANCELLED'});
        if (controller.signal.aborted || e.name === 'AbortError') {
            throw createApiError(`Timeout awaiting response from ${modelId} (${timeoutMs / 1000}s limit)`, {provider:'gemini', model:modelId, code:'TIMEOUT'});
        }
        throw e;
    } finally {
        clearTimeout(timeoutId);
    }
};

const extractTextParts = (parts, includeThought = false) => parts
    .filter(part => typeof part.text === 'string' && (includeThought ? part.thought : !part.thought))
    .map(part => part.text)
    .join('');

function buildGeminiImagePart(part) {
    if (typeof part !== 'string') return part;
    const match = part.match(/^data:(image\/[a-z\d.+-]+);base64,([\s\S]+)$/i);
    const data = match?.[2].replace(/\s+/g, '');
    if (!data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length % 4 !== 0) {
        throw createApiError('Geminiへ渡す画像データを読み取れませんでした。', {provider:'gemini', code:'INVALID_IMAGE_INPUT'});
    }
    return { inlineData: { mimeType: match[1].toLowerCase(), data } };
}

/**
 * Diagnostic Function: Fetches the ACTUAL list of models available to this API key.
 * This effectively "solves" the guessing game.
 */
export const diagnoseConnection = async () => {
    if (!getApiKey()) return "API Key not set.";
    try {
        console.log("[Diagnostic] Fetching available models...");
        const response = await fetch(`${GEMINI_BASE_URL}/v1beta/models`, {
            headers: { "x-goog-api-key": getApiKey() }
        });
        const data = await response.json();

        if (data.error) {
            return `API Error: ${data.error.message}`;
        }

        if (!data.models) {
            return "No models returned by API.";
        }

        // Filter for relevant models to keep log clean
        const relevantModels = data.models
            .map(m => m.name.replace("models/", ""))
            .filter(name => name.includes("gemini"));

        return `Available Models: ${relevantModels.join(", ")}`;
    } catch (e) {
        return `Diagnostic Failed: ${e.message}`;
    }
};

/**
 * Robustly calls the Gemini API with Auto-Discovery on failure.
 */
export const callThinkingGemini = async (prompt, images = null, systemInstruction = null, onThinkingUpdate, options = {}) => {
    options = { ...options, signal: getApiWorkSignal(options.signal) };
    if (options.responseFormat !== undefined && options.responseFormat !== 'json_object') throw new TypeError('Unsupported response format');
    if (options.responseJsonSchema && options.responseFormat !== 'json_object') throw new TypeError('A Gemini JSON schema requires json_object output');
    if (!getApiKey()) throw createApiError("API Key is not set.", {provider:'gemini', code:'KEY_NOT_CONFIGURED'});
    const timeoutMs = options.timeoutMs ?? GEMINI_TEXT_TIMEOUT_MS;
    const searchRequired = options.useWebSearch === true;
    if (searchRequired && images?.length) {
        throw new Error('Web Search が必要な処理では画像入力を同時に送信できません。');
    }
    const imageParts = Array.isArray(images) ? images.map(buildGeminiImagePart) : [];

    // 画像の有無に応じてモデルリストを動的に選択
    if (options.fixedVisionModel && (!images?.length || !GEMINI_VISION_MODEL_IDS.includes(options.fixedVisionModel))) {
        throw createApiError('選択した画像査読モデルは利用できません。', {provider:'gemini',code:'INVALID_REVIEW_MODEL'});
    }
    const MODEL_IDS = options.fixedVisionModel ? [options.fixedVisionModel]
        : images?.length ? GEMINI_VISION_MODEL_IDS
        : options.modelRoute === 'scenario' ? GEMINI_SCENARIO_MODEL_IDS : GEMINI_TEXT_MODEL_IDS;

    const failures = [];
    let attemptIndex = 0;
    for (const modelId of MODEL_IDS) {
        if (options.signal?.aborted) throw createApiError('処理を中断しました。', {provider:'gemini', model:modelId, code:'CANCELLED'});
        attemptIndex++;
        try {
            console.log(`[Gemini] Attempting connection with ${modelId} (v1beta)...`);
            if (onThinkingUpdate) {
                if (attemptIndex === 1) {
                    onThinkingUpdate(`> [API] ${modelId} と交信を開始しました...`);
                } else {
                    onThinkingUpdate(`> [API] 代替モデル ${modelId} で再解析を開始します... (${attemptIndex}/${MODEL_IDS.length})`);
                    if (images && images.length > 0) {
                        onThinkingUpdate(`> [API] ${images.length}枚の画像データを再送信中...`);
                    }
                }
                onThinkingUpdate(`> [API] このモデルの応答待ち上限: ${timeoutMs / 1000}秒`);
            }

            // [v1.6.0 Fix] "One Big Prompt" Strategy
            // Some models (like 2.5 Flash) fail with "No response candidates" when using systemInstruction on v1beta.
            // We merge the system instruction into the user prompt to guarantee it gets processed.
            let finalPromptParts = [];

            if (systemInstruction) {
                finalPromptParts.push({ text: `[SYSTEM_INSTRUCTION_START]\n${systemInstruction}\n[SYSTEM_INSTRUCTION_END]\n\n` });
            }

            finalPromptParts.push(...imageParts);

            finalPromptParts.push({ text: prompt });

            const hydrogenScript = modelId === 'gemini-4-hydrogen' && options.modelRoute === 'scenario'
                && options.outputProfile !== 'image-quality-review';
            const result = await postGeminiGenerateContent(modelId, {
                contents: [{ role: "user", parts: finalPromptParts }],
                ...(searchRequired ? { tools: [{ googleSearch: {} }] } : {}),
                generationConfig: {
                    // Hydrogen counts reasoning and the final script against the same cap.
                    maxOutputTokens: options.outputProfile === 'image-quality-review' ? GEMINI_IMAGE_QA_OUTPUT_TOKENS
                        : hydrogenScript ? 24576 : 8192,
                    ...(hydrogenScript ? { thinkingConfig: { thinkingLevel: 'LOW' } } : {}),
                    ...(options.responseFormat === 'json_object' ? { responseMimeType: 'application/json' } : {}),
                    ...(options.responseJsonSchema ? { responseJsonSchema: options.responseJsonSchema } : {}) }
            }, timeoutMs, options.signal);

            const response = result;
            const candidates = response.candidates || [];

            if (!candidates.length) {
                // [v1.6.1 Debug] Check for Prompt Feedback (Safety Block at Request Level)
                if (response.promptFeedback) {
                    if (response.promptFeedback.blockReason) {
                        throw createApiError(`Blocked by Safety Filter: ${response.promptFeedback.blockReason}`, {code:'content_policy_violation'});
                    }
                }
                throw createApiError('No response candidates.', {code:'EMPTY_RESPONSE'});
            }

            const candidate = candidates[0];
            const sources = geminiSources(candidate);
            if (searchRequired && sources.length === 0) {
                throw new Error('Grounding の出典を確認できませんでした。');
            }
            const responseParts = candidate.content?.parts || [];
            const finalOutput = extractTextParts(responseParts, false);
            const thought = extractTextParts(responseParts, true);

            if (!finalOutput) {
                const reason = candidate.finishReason || "UNKNOWN";
                throw createApiError(`Empty response (FinishReason: ${reason}).`, {code:/SAFETY|PROHIBITED|BLOCKLIST/.test(reason) ? 'content_policy_violation' : 'EMPTY_RESPONSE'});
            }

            if (onThinkingUpdate) onThinkingUpdate(`> [API] 生成完了：高品質な日本語成果物を構築しました。`);

            return {
                text: finalOutput,
                sources,
                thought: thought || "通常処理が完了しました。",
                model: modelId, // [v1.7.0] Return the successful model ID for UI display
                ...(options.fixedVisionModel ? {responseModel:response.modelVersion ?? null} : {}),
                ...(options.responseFormat === 'json_object' ? {
                    finishReason: candidate.finishReason,
                    usage: {
                        prompt_tokens: response.usageMetadata?.promptTokenCount,
                        completion_tokens: response.usageMetadata?.candidatesTokenCount,
                        total_tokens: response.usageMetadata?.totalTokenCount,
                    },
                } : {}),
            };

        } catch (err) {
            const message = String(err.message ?? '').replace(/data:image\/[a-z\d.+-]+;base64,[A-Za-z0-9+/=]+/gi, '[画像データ省略]');
            const failure = createApiError(message, {provider:'gemini', model:modelId, status:err.status, code:err.code, name:err.name});
            failures.push(failure);
            console.warn(formatApiErrorDetails(failure));
            if (onThinkingUpdate) onThinkingUpdate(`> [API] 試行失敗: ${formatApiErrorDetails(failure)}`);
            if (options.fixedVisionModel || shouldStopApiFallback(failure) || (options.responseJsonSchema && failure.status === 400)) throw failure;
        }
    }

    // A model-list response cannot diagnose a failed generation request.
    // Preserve the actual failures instead of replacing them with that response.
    throw aggregateApiErrors('gemini', failures);
};
