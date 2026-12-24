import { diagnosticFetch as fetch } from './diagnostics.js';
import { getApiWorkSignal } from './api-work-cancellation.js';
import {prepareVisionImageBatch} from './vision-image-input.js';
/**
 * OpenAI Chat Completions API Client for Nano Banana Pro
 * v1.2.1 - Dual Engine テキスト生成モジュール
 *
 * callThinkingGemini と同一のインターフェースを提供し、
 * ai-provider.js 経由で透過的に切り替え可能にする。
 *
 * 対応モデル: STEP2専用のGPT-6・GPT-5.6系 / GPT-4.1 / GPT-4o
 * 機能: テキスト生成、Vision（画像認識）
 */

import { getOpenAIApiKey } from './openai';
import { openAISources } from './sns-explanation.js';
import {createApiError, readApiJson, aggregateApiErrors, formatApiErrorDetails, getApiErrorInfo, shouldStopApiFallback, sanitizeErrorMessage} from './api-errors.js';
import {
    OPENAI_TEXT_MODEL_IDS,
    getOpenAIVisionModelRoute,
    getOpenAIScenarioCostEstimate,
    getOpenAIScenarioModelRoute,
} from './openai-model-routes.js';

const OPENAI_TEXT_TIMEOUT_MS = 600_000;
const OPENAI_NETWORK_RETRY_DELAY_MS = 400;
const usesReasoningModel = modelId => /^gpt-(?:6(?:\.\d+)?|5\.6)-/.test(modelId);
// 推論と本文は同じ上限を消費する。旧モデルの本文用8K枠を推論モデルへ流用しない。
// https://developers.openai.com/api/docs/guides/reasoning#allocating-space-for-reasoning
const IMAGE_QA_OUTPUT_LIMITS = Object.freeze({ 'gpt-4.1': 32768, 'gpt-4.1-mini': 32768, 'gpt-4o': 16384 });
const getTextOutputTokenLimit = (modelId, outputProfile) => {
    if (outputProfile !== undefined && outputProfile !== 'image-quality-review') throw new TypeError('Unsupported output profile');
    if (usesReasoningModel(modelId)) return 32768;
    return outputProfile === 'image-quality-review' ? IMAGE_QA_OUTPUT_LIMITS[modelId] ?? 8192 : 8192;
};

const getChatResponseFormat = responseFormat => {
    if (responseFormat === undefined) return undefined;
    if (responseFormat === 'json_object') return { type: 'json_object' };
    const reject = () => { throw new TypeError('Unsupported response format'); };
    const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
    const only = (value, keys) => Object.keys(value).every(key => keys.includes(key));
    const definition = responseFormat?.json_schema;
    if (!object(responseFormat) || responseFormat.type !== 'json_schema' || !only(responseFormat, ['type','json_schema'])
        || !object(definition) || !only(definition, ['name','schema','strict','description']) || definition.strict !== true
        || typeof definition.name !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(definition.name)
        || (definition.description !== undefined && typeof definition.description !== 'string')
        || definition.schema?.type !== 'object') reject();
    // A deliberately small strict-schema subset. Fail before transport rather
    // than silently loosening a closed object or accepting unknown keywords.
    const ancestors = new Set();
    const inspect = schema => {
        if (!object(schema) || ancestors.has(schema) || !only(schema, ['type','properties','required','additionalProperties','items','enum','description','minimum','maximum','minItems','maxItems'])) reject();
        ancestors.add(schema);
        const types = Array.isArray(schema.type) ? schema.type : [schema.type];
        if (!types.length || new Set(types).size !== types.length || types.some(type => !['object','array','string','number','integer','boolean','null'].includes(type))
            || types.filter(type => type !== 'null').length !== 1
            || (schema.description !== undefined && typeof schema.description !== 'string')) reject();
        if (types.includes('object')) {
            if (!object(schema.properties) || schema.additionalProperties !== false || !Array.isArray(schema.required)
                || schema.required.length !== Object.keys(schema.properties).length || new Set(schema.required).size !== schema.required.length
                || schema.required.some(key => typeof key !== 'string' || !Object.hasOwn(schema.properties,key))) reject();
            Object.values(schema.properties).forEach(inspect);
        } else if (['properties','required','additionalProperties'].some(key => Object.hasOwn(schema,key))) reject();
        if (types.includes('array')) inspect(schema.items);
        else if (['items','minItems','maxItems'].some(key => Object.hasOwn(schema,key))) reject();
        if (schema.enum !== undefined && (!Array.isArray(schema.enum) || !schema.enum.length || schema.enum.some(value =>
            !types.some(type => type === 'null' ? value === null : type === 'integer' ? Number.isInteger(value) : typeof value === type)))) reject();
        for (const key of ['minimum','maximum','minItems','maxItems']) {
            if (schema[key] !== undefined && (!Number.isFinite(schema[key])
                || (key.endsWith('Items') ? !Number.isInteger(schema[key]) || schema[key] < 0 : !types.some(type => ['number','integer'].includes(type))))) reject();
        }
        if (schema.minimum > schema.maximum || schema.minItems > schema.maxItems) reject();
        ancestors.delete(schema);
    };
    inspect(definition.schema);
    return responseFormat;
};

const extractResponsesOutputText = (response) => (
    (response.output || [])
        .filter((item) => item.type === 'message')
        .flatMap((item) => item.content || [])
        .filter((part) => part.type === 'output_text' && typeof part.text === 'string')
        .map((part) => part.text)
        .join('')
        .trim()
);

const readCompleteOpenAIText = (data, modelId, webSearch, onThinkingUpdate, outputTokenLimit, requireExplicitStop = false) => {
    const choice = data.choices?.[0];
    const finish = webSearch ? data.status : choice?.finish_reason;
    const reason = webSearch ? data.incomplete_details?.reason : null;
    const usage = data.usage;
    const tokenCount = value => Number.isInteger(value) && value >= 0 ? value : 'unknown';
    const outputTokens = tokenCount(usage?.output_tokens ?? usage?.completion_tokens);
    const reasoningTokens = tokenCount(usage?.output_tokens_details?.reasoning_tokens ?? usage?.completion_tokens_details?.reasoning_tokens);
    const diagnostics = sanitizeErrorMessage(`finish=${finish || 'unknown'}${reason ? `; reason=${reason}` : ''}; output_tokens=${outputTokens}; reasoning_tokens=${reasoningTokens}; limit=${outputTokenLimit}`);
    onThinkingUpdate?.(`> [RESPONSE] ${modelId}: ${diagnostics}`);

    const refusal = webSearch
        ? (data.output || []).flatMap(item => item.content || []).find(part => part.type === 'refusal')?.refusal
        : choice?.message?.refusal;
    const fail = (code, message) => { throw createApiError(`${message} (${diagnostics})`, {provider:'openai', model:modelId, code}); };
    if (refusal || finish === 'content_filter' || reason === 'content_filter') {
        fail('content_policy_violation', refusal || 'モデルが安全基準により生成を拒否しました。');
    }
    if (finish === 'length' || reason === 'max_output_tokens') {
        fail('OUTPUT_TOKEN_LIMIT', '推論・本文の生成が出力トークン上限で途中終了しました。未完成の本文は採用しません。');
    }
    const completed = webSearch ? 'completed' : 'stop';
    if ((requireExplicitStop || (webSearch && finish)) && finish !== completed) {
        fail('INCOMPLETE_RESPONSE', 'OpenAIの応答が完了していません。');
    }
    const content = webSearch ? data.output_text || extractResponsesOutputText(data) : choice?.message?.content;
    if (content != null && typeof content !== 'string') {
        fail('INVALID_RESPONSE', 'OpenAIの応答本文がテキストではありません。');
    }
    const text = (content || '').trim();
    if (!text) fail('EMPTY_RESPONSE', 'OpenAI returned no text output.');
    return text;
};

// 内容・資格情報を記録せず、待機がHTTP応答前か本文受信中かを区別する。
const createRequestTiming = (modelId, onThinkingUpdate) => {
    const startedAt = performance.now();
    let stage = 'awaiting_response';
    return (event, nextStage = stage) => {
        stage = nextStage;
        const details = `stage=${stage}; elapsed_ms=${Math.max(0, Math.round(performance.now() - startedAt))}`;
        onThinkingUpdate?.(`> [TIMING] ${sanitizeErrorMessage(modelId)}: ${event}; ${details}`);
        return details;
    };
};

const requestOpenAIWebSearch = async ({ modelId, prompt, systemInstruction, timeoutMs, apiKey, signal, onThinkingUpdate, outputTokenLimit, jsonSchema }) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const reportTiming = createRequestTiming(modelId, onThinkingUpdate);
    try {
        const input = [];
        if (systemInstruction) {
            input.push({ role: 'developer', content: systemInstruction });
        }
        input.push({ role: 'user', content: prompt });

        reportTiming('送信開始');
        const response = await fetch('https://api.openai.com/v1/responses', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
            },
            body: JSON.stringify({
                model: modelId,
                input,
                tools: [{ type: 'web_search' }],
                max_output_tokens: outputTokenLimit,
                ...(jsonSchema ? { text: { format: { type: 'json_schema', ...jsonSchema } } } : {}),
            }),
            signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
        });
        reportTiming('HTTP応答受信', 'receiving_body');
        const data = await readApiJson(response, {provider:'openai', model:modelId});
        reportTiming('本文受信完了', 'completed');

        const text = readCompleteOpenAIText(data, modelId, true, onThinkingUpdate, outputTokenLimit, Boolean(jsonSchema));
        return { text, sources: openAISources(data), usage: data.usage };
    } catch (error) {
        if (signal?.aborted) throw createApiError('処理を中断しました。', {provider:'openai', model:modelId, code:'CANCELLED'});
        if (controller.signal.aborted || error.name === 'AbortError') {
            const timing = reportTiming('TIMEOUT');
            throw createApiError(`Timeout awaiting web search from ${modelId} (${timeoutMs / 1000}s limit; ${timing})`, {provider:'openai', model:modelId, code:'TIMEOUT'});
        }
        throw error;
    } finally {
        clearTimeout(timeoutId);
    }
};

// The local relay can buffer SSE. Require the same terminal markers for
// buffered and direct transfers before passing text to the calling parser.
async function readChatStream(response, modelId) {
    const incomplete = () => { throw createApiError('分割応答が不完全です。', {provider:'openai', model:modelId, code:'INCOMPLETE_RESPONSE'}); };
    const message = {role:'assistant', content:''};
    let finish, usage, done = false;
    for (const line of (await response.text()).split(/\r?\n/)) {
        if (!line.startsWith('data:')) continue;
        if (done) incomplete();
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') { done = true; continue; }
        let part;
        try { part = JSON.parse(payload); } catch { incomplete(); }
        if (part?.error || !Array.isArray(part?.choices)) incomplete();
        if (part.usage) usage = part.usage;
        for (const choice of part.choices) {
            if (choice?.index !== 0 || finish) incomplete();
            const delta = choice.delta;
            if (delta?.content != null) {
                if (typeof delta.content !== 'string') incomplete();
                message.content += delta.content;
            }
            if (delta?.refusal) message.refusal = (message.refusal || '') + delta.refusal;
            if (choice.finish_reason) finish = choice.finish_reason;
        }
    }
    if (!done || !['stop','length','content_filter'].includes(finish)) incomplete();
    return {choices:[{index:0, message, finish_reason:finish}], usage};
}

export const requestOpenAIChatCompletion = async ({modelId, messages, apiKey, timeoutMs, signal, onThinkingUpdate, outputTokenLimit = getTextOutputTokenLimit(modelId), responseFormat, outputProfile, streamText = false, retryNetwork = false}) => {
    const responseFormatConfig = getChatResponseFormat(responseFormat);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const reportTiming = createRequestTiming(modelId, onThinkingUpdate);
    try {
        const usesModernChatParameters = usesReasoningModel(modelId);
        // A multi-panel pixel census is more demanding than ordinary text work.
        // Keep the selected model and all non-QA defaults; no effort downgrade
        // or fallback is used when this documented Luna setting is unavailable.
        const reasoningEffort = outputProfile === 'image-quality-review' && modelId === 'gpt-6-luna' ? 'high' : null;
        if (reasoningEffort) onThinkingUpdate?.(`> [API] 画像品質検査: reasoning_effort=${reasoningEffort}`);
        const requestSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
        const send = () => fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}`},
            body: JSON.stringify({
                model: modelId,
                messages,
                ...(responseFormatConfig ? { response_format: responseFormatConfig } : {}),
                ...(outputProfile === 'image-quality-review' || streamText ? {stream:true, stream_options:{include_usage:true}} : {}),
                ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
                ...(usesModernChatParameters
                    ? {max_completion_tokens: outputTokenLimit}
                    : {temperature: 0.7, max_tokens: outputTokenLimit}),
            }),
            signal: requestSignal,
        });
        reportTiming('送信開始');
        let response;
        try {
            response = await send();
        } catch (error) {
            if (!retryNetwork || requestSignal.aborted || error?.name !== 'TypeError'
                || getApiErrorInfo(error).kind !== 'network') throw error;
            onThinkingUpdate?.('> [API] HTTP応答前に通信が途切れました。同じモデルで1回再試行します。');
            await new Promise(resolve => setTimeout(resolve, OPENAI_NETWORK_RETRY_DELAY_MS));
            requestSignal.throwIfAborted();
            reportTiming('再送信開始');
            response = await send();
        }
        reportTiming('HTTP応答受信', 'receiving_body');
        const data = response.ok && response.headers?.get('content-type')?.includes('text/event-stream')
            ? await readChatStream(response, modelId)
            : await readApiJson(response, {provider:'openai', model:modelId});
        reportTiming('本文受信完了', 'completed');
        return {response, data};
    } catch (error) {
        if (signal?.aborted) throw createApiError('処理を中断しました。', {provider:'openai', model:modelId, code:'CANCELLED'});
        if (controller.signal.aborted || error?.name === 'AbortError') {
            const timing = reportTiming('TIMEOUT');
            throw createApiError(`Timeout awaiting response from ${modelId} (${timeoutMs / 1000}s limit; ${timing})`, {provider:'openai', model:modelId, code:'TIMEOUT'});
        }
        throw error;
    } finally {
        clearTimeout(timeoutId);
    }
};

/**
 * OpenAI Chat Completions APIを呼び出す
 * callThinkingGemini と同一のシグネチャ:
 *   (prompt, images, systemInstruction, onThinkingUpdate) => { text, thought, model }
 */
export const callOpenAIText = async (prompt, images = null, systemInstruction = null, onThinkingUpdate, options = {}) => {
    options = { ...options, signal: getApiWorkSignal(options.signal) };
    const responseFormat = getChatResponseFormat(options.responseFormat);
    if (responseFormat?.type === 'json_object' && options.useWebSearch === true && !images?.length) {
        throw new TypeError('JSON response format is not supported by the Web Search route');
    }
    const apiKey = getOpenAIApiKey();
    if (!apiKey) throw createApiError("OpenAI APIキーが設定されていません。", {provider:'openai', code:'KEY_NOT_CONFIGURED'});
    const timeoutMs = options.timeoutMs ?? OPENAI_TEXT_TIMEOUT_MS;

    // Vision、STEP2専用のシナリオ、その他テキストを明確に分離する。
    const vision = Boolean(images?.length);
    const visionRoute = vision ? getOpenAIVisionModelRoute(options.visionModelId) : [];
    if (options.fixedVisionModel && (!vision || getOpenAIVisionModelRoute(options.fixedVisionModel)[0] !== options.fixedVisionModel)) {
        throw createApiError('選択した画像査読モデルは利用できません。', {provider:'openai',code:'INVALID_REVIEW_MODEL'});
    }
    const MODEL_IDS = options.fixedVisionModel ? [options.fixedVisionModel] : vision
        ? visionRoute
        : options.modelRoute === 'scenario'
            ? getOpenAIScenarioModelRoute(options.scenarioModelId)
            : OPENAI_TEXT_MODEL_IDS;
    const useWebSearch = options.useWebSearch === true && (!images || images.length === 0);
    const isFixedScenarioRoute = options.modelRoute === 'scenario'
        && MODEL_IDS[0] === options.scenarioModelId;
    const reportTokenUsage = (modelId, usage) => {
        const costEstimate = getOpenAIScenarioCostEstimate(modelId, usage);
        if (costEstimate && onThinkingUpdate) {
            onThinkingUpdate(`> [COST] 入力 ${costEstimate.inputTokens.toLocaleString()} / 出力 ${costEstimate.outputTokens.toLocaleString()} tokens、Standardトークン料金の参考額 ${costEstimate.estimatedUsd.toFixed(6)} USD`);
        }
        return costEstimate;
    };

    if (isFixedScenarioRoute && onThinkingUpdate) {
        onThinkingUpdate(`> [MODEL] 固定開始モデル: ${MODEL_IDS[0]}（${MODEL_IDS.length > 1 ? '失敗時は下位モデルへフォールバック' : '失敗時は別モデルへ自動切替せず停止'}）`);
    }

    const failures = [];
    if(images?.length){const prepared=await prepareVisionImageBatch(images,{signal:options.signal,onProgress:onThinkingUpdate||(()=>{})});images=prepared.images;}
    let attemptIndex = 0;
    for (const modelId of MODEL_IDS) {
        if (options.signal?.aborted) throw createApiError('処理を中断しました。', {provider:'openai', model:modelId, code:'CANCELLED'});
        const outputTokenLimit = getTextOutputTokenLimit(modelId, options.outputProfile);
        attemptIndex++;
        try {
            const usesModernChatParameters = usesReasoningModel(modelId);
            console.log(`[OpenAI] Attempting connection with ${modelId}...`);
            if (onThinkingUpdate) {
                if (attemptIndex === 1) {
                    onThinkingUpdate(`> [API] OpenAI ${modelId}${useWebSearch ? ' Web Search' : ''} と交信を開始しました...`);
                } else {
                    onThinkingUpdate(`> [API] 代替モデル ${modelId} で再解析を開始します... (${attemptIndex}/${MODEL_IDS.length})`);
                }
                onThinkingUpdate(`> [API] このモデルの応答待ち上限: ${timeoutMs / 1000}秒`);
                onThinkingUpdate(`> [API] 出力上限: ${outputTokenLimit.toLocaleString()} tokens${usesModernChatParameters ? '（推論と本文の合計）' : ''}`);
            }

            if (useWebSearch) {
                const finalOutput = await requestOpenAIWebSearch({
                    modelId,
                    prompt,
                    systemInstruction,
                    timeoutMs,
                    apiKey,
                    signal: options.signal,
                    onThinkingUpdate,
                    outputTokenLimit,
                    jsonSchema: responseFormat?.json_schema,
                });
                if (onThinkingUpdate) onThinkingUpdate('> [API] OpenAI Web Searchでニュースを確認し、シナリオを生成しました。');
                if (onThinkingUpdate) onThinkingUpdate(`> [MODEL] 最終採用モデル: ${modelId}`);
                const costEstimate = reportTokenUsage(modelId, finalOutput.usage);
                return {
                    text: finalOutput.text,
                    sources: finalOutput.sources,
                    thought: `OpenAI ${modelId} Web Search による処理が完了しました。`,
                    model: modelId,
                    usage: finalOutput.usage,
                    costEstimate
                };
            }

            // メッセージ構築
            const messages = [];

            // システムインストラクション
            if (systemInstruction) {
                messages.push({
                    role: usesModernChatParameters ? "developer" : "system",
                    content: systemInstruction
                });
            }

            // ユーザーメッセージ（テキスト + 画像）
            const userContent = [];

            // 画像パーツの変換: Gemini形式 → OpenAI形式
            if (images && Array.isArray(images) && images.length > 0) {
                for (const img of images) {
                    if (img.inlineData) {
                        // Gemini形式: { inlineData: { data: base64, mimeType: "image/jpeg" } }
                        userContent.push({
                            type: "image_url",
                            image_url: {
                                url: `data:${img.inlineData.mimeType};base64,${img.inlineData.data}`,
                                detail: "high"
                            }
                        });
                    } else if (typeof img === 'string' && img.startsWith('data:image/')) {
                        // 直接Base64文字列が渡された場合
                        userContent.push({
                            type: "image_url",
                            image_url: {
                                url: img,
                                detail: "high"
                            }
                        });
                    }
                }
                if (userContent.length > 0 && onThinkingUpdate) {
                    onThinkingUpdate(`> [API] 画像データを OpenAI Vision 形式に変換して送信中...`);
                }
            }

            // テキストプロンプト
            userContent.push({
                type: "text",
                text: prompt
            });

            messages.push({
                role: "user",
                content: userContent.length === 1 ? prompt : userContent
            });

            const {data} = await requestOpenAIChatCompletion({
                modelId, messages, apiKey, timeoutMs, signal:options.signal, onThinkingUpdate,
                outputTokenLimit, responseFormat:options.responseFormat, outputProfile:options.outputProfile,
                streamText: !vision && modelId === 'gpt-6-luna', retryNetwork: attemptIndex === 1 && options.outputProfile === undefined,
            });

            const choice = data.choices?.[0];

            const finalOutput = readCompleteOpenAIText(data, modelId, false, onThinkingUpdate, outputTokenLimit,
                options.responseFormat?.type === 'json_schema');

            if (onThinkingUpdate) onThinkingUpdate(`> [API] 応答の受信が完了しました。`);
            if (onThinkingUpdate) onThinkingUpdate(`> [MODEL] 最終採用モデル: ${modelId}`);
            const costEstimate = reportTokenUsage(modelId, data.usage);

            return {
                text: finalOutput,
                thought: `OpenAI ${modelId} による処理が完了しました。`,
                model: modelId,
                ...(options.fixedVisionModel ? {responseModel:data.model ?? null} : {}),
                usage: data.usage,
                finishReason: choice.finish_reason,
                costEstimate
            };

        } catch (err) {
            const failure = createApiError(err.message, {provider:'openai', model:modelId, status:err.status, code:err.code, name:err.name});
            failures.push(failure);
            console.warn(formatApiErrorDetails(failure));
            if (onThinkingUpdate) onThinkingUpdate(`> [API] 試行失敗: ${formatApiErrorDetails(failure)}`);
            if (options.fixedVisionModel || shouldStopApiFallback(failure)
                || (options.responseFormat?.type === 'json_schema' && failure.code === 'INCOMPLETE_RESPONSE')) throw failure;
        }
    }

    // 全モデル失敗
    if (onThinkingUpdate) onThinkingUpdate("> [API] 全モデルとの通信に失敗しました。");
    throw aggregateApiErrors('openai', failures);
};
