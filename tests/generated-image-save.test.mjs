import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareGeneratedImageSave, saveImageToChosenLocation, createFinalImageSaver, shouldPreparePrintHalftone } from '../src/lib/generated-image-save.js';
import { extractGeneratedImageMetadata, getImageContentHash } from '../src/lib/generated-image-metadata.js';
import { encodePrintHalftonePng } from '../src/lib/manga-print-halftone.js';
import { isPrintHalftonePng, preparePrintHalftone } from '../src/lib/save-print-halftone.js';
import { publicRepairDecision } from '../src/lib/image-repair-decision.js';
import { readFile } from 'node:fs/promises';
import {directoryFixture} from './fixtures/generated-image-directory.mjs';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import { addGenerationHistoryItem } from '../src/lib/generation-history.js';

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nKsAAAAASUVORK5CYII=';
const item = { id: 10, img: png, generatedAt: '2026-10-09T00:00:00Z', modelId: 'gpt-test', metadataContext: { provider: 'openai', scenario: '## タイトル：保存の検証', finalPrompt: 'test', inputImages: [], settings: { quality: 'high' } } };

test('prepared PNG retains generation snapshot and unique filename', async () => {
  const saved = await prepareGeneratedImageSave(item, 'test');
  const metadata = await extractGeneratedImageMetadata(saved.dataUrl);
  assert.ok(metadata);
  assert.match(saved.filename, /保存の検証/);
  assert.notEqual(saved.filename, (await prepareGeneratedImageSave(item, 'test')).filename);
});

test('both page modes embed their original prompt and panel count in the saved PNG', async () => {
  for (const count of [4, 5, 6, 7, 8]) {
    const pageKind = count === 4 ? 'four-panel' : 'experimental-manga';
    const snapshot = { ...item, metadataContext: { ...item.metadataContext,
      finalPrompt: `Generate exactly ${count} panels`, settings: { page_kind: pageKind, panel_count: count } } };
    const saved = await prepareGeneratedImageSave(snapshot, 'test');
    const metadata = await extractGeneratedImageMetadata(saved.dataUrl);
    assert.equal(metadata.settings.page_kind, pageKind);
    assert.equal(metadata.settings.panel_count, count);
    assert.equal(metadata.prompt.scenario, snapshot.metadataContext.scenario);
    assert.equal(metadata.prompt.final_sent_prompt, snapshot.metadataContext.finalPrompt);
    assert.equal(metadata.ai.model_id, item.modelId);
    assert.equal(metadata.generated_at, item.generatedAt);
    assert.equal(metadata.privacy.api_key_included, false);
  }
});

test('monochrome manga uses one shared print image for preview, manual PNG, automatic PNG and production data', async t => {
  const realWorker=globalThis.Worker;
  let conversions=0;
  const printBytes=encodePrintHalftonePng(Uint8Array.from([255,160,10,255]),2,2);
  globalThis.Worker=class {
    postMessage(source){assert.equal(source,png);conversions++;queueMicrotask(()=>this.onmessage({data:{bytes:printBytes}}));}
    terminate(){}
  };
  t.after(()=>{if(realWorker)globalThis.Worker=realWorker;else delete globalThis.Worker;});
  const manga={...item,metadataContext:{...item.metadataContext,settings:{page_kind:'four-panel',color_mode:'monochrome',panel_count:4}}};
  assert.equal(shouldPreparePrintHalftone(manga),true);
  const preview=preparePrintHalftone(manga.img);
  const received=[];
  const auto=createFinalImageSaver({localOutput:null,download:data=>received.push(data)});
  const manual=saveImageToChosenLocation({picker:null,embedProduction:false,
    prepare:()=>prepareGeneratedImageSave(manga,'test',undefined,undefined,{embedProduction:false}),download:data=>received.push(data)});
  await Promise.all([auto(manga,'test',()=>true),manual]);
  const displayed=await preview;
  assert.equal(received.length,2);
  assert.equal(conversions,1);
  assert.equal(manga.img,png);
  assert.ok(received.every(isPrintHalftonePng));
  assert.ok(received.includes(displayed));
  const saved=await prepareGeneratedImageSave(manga,'test');
  assert.equal(saved.savedPngSha256,await getImageContentHash(saved.dataUrl));
  assert.equal((await extractGeneratedImageMetadata(saved.dataUrl)).output.content_sha256,await getImageContentHash(displayed));
  assert.equal(await extractGeneratedImageMetadata(displayed),null);
  for(const settings of [{page_kind:'single-image',color_mode:'monochrome'},{page_kind:'four-panel',color_mode:'color'}]){
    const other={...manga,metadataContext:{...manga.metadataContext,settings}};
    assert.equal(shouldPreparePrintHalftone(other),false);
    assert.equal((await prepareGeneratedImageSave(other,'test',undefined,undefined,{embedProduction:false})).dataUrl,png);
  }
  assert.equal(conversions,1);
});

test('final save waits for preparation, rejects stale completion and deduplicates concurrent calls', async () => {
  let finish, current = true;
  const calls = [];
  const saver = createFinalImageSaver({ prepare: () => new Promise(resolve => { finish = resolve; }), download: (...args) => calls.push(args) });
  const pending = saver(item, 'test', () => current);
  const duplicate = saver(item, 'test', () => current);
  assert.equal(calls.length, 0);
  current = false; finish({ dataUrl: png, filename: 'a.png', jsonText: '{}', jsonFilename: 'a.json' });
  assert.equal(await pending, 'stale'); assert.equal(await duplicate, 'stale');
  assert.equal(calls.length, 0);
  current = true;
  const next = saver(item, 'test', () => current);
  finish({ dataUrl: png, filename: 'a.png', jsonText: '{}', jsonFilename: 'a.json' });
  assert.equal(await next, 'requested');
  assert.equal(await saver(item, 'test', () => current), 'duplicate');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], [png, 'a.png']);
});

test('save picker opens before asynchronous preparation; cancellation never downloads', async () => {
  const order = [];
  const prepare = async () => { order.push('prepare'); return { dataUrl: png, filename: 'a.png', jsonText: '{}', jsonFilename: 'a.json' }; };
  const {root,handle}=await directoryFixture();
  const picker=async options=>{
    order.push('picker');
    assert.equal(options.startIn, 'downloads');
    assert.equal(options.suggestedName, 'a.png');
    return handle.getFileHandle(options.suggestedName, {create:true});
  };
  assert.equal(await saveImageToChosenLocation({prepare,picker,filename:'a.png'}),'saved');
  assert.deepEqual(order,['picker','prepare']);
  assert.deepEqual(await fs.readdir(root), ['a.png']);
  assert.deepEqual(await fs.readFile(path.join(root, 'a.png')), Buffer.from(png.split(',')[1], 'base64'));
  let downloaded = false;
  assert.equal(await saveImageToChosenLocation({ prepare, picker: () => Promise.reject(new DOMException('cancel', 'AbortError')), download: () => { downloaded = true; } }), 'cancelled');
  assert.equal(downloaded, false);
});

test('unsupported picker uses download; preparation failure preserves error without download', async () => {
  const calls = [];
  assert.equal(await saveImageToChosenLocation({ picker: null, prepare: async () => ({ dataUrl: png, filename: 'a.png', jsonText: '{}', jsonFilename: 'a.json' }), download: (...args) => calls.push(args) }), 'requested');
  const saver = createFinalImageSaver({ prepare: async () => { throw new Error('encode failed'); }, download: () => calls.push('bad') });
  await assert.rejects(saver(item, 'test', () => true), /encode failed/);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], [png, 'a.png']);
});

test('production final-selection block saves accepted snapshot before continuing, never stopped or unchanged review images', async () => {
  const source = await readFile(new URL('../src/hooks/useMangaWorkflow.js', import.meta.url), 'utf8');
  const start = source.indexOf('      const acceptedImageStr =');
  const end = source.indexOf('    } catch (error)', start);
  assert.ok(start > 0 && end > start);
  const block = source.slice(start, end);
  for (const mode of ['manual', 'full-auto', 'endless', 'stopped', 'review', 'stale', 'save-failed', 'review-timeout', 'repaired', 'experimental-repaired']) {
    const downloaded = [], history = [];
    let release;
    const current = { value: true };
    const save = createFinalImageSaver({ prepare: () => new Promise(resolve => { release = resolve; }), download: (...args) => downloaded.push(args) });
    const candidate = { base64Img: png.split(',')[1], mimeType: 'image/png', modelId: 'gpt-test', generatedAt: item.generatedAt, metadataContext: item.metadataContext };
    const repaired = mode.endsWith('repaired');
    const decision = repaired ? {
      status:'repair',requestedModel:'gpt-6.3-astra',responseModel:'gpt-6.3-astra',
      decisions:[{panel:2,subject:'吹き出し',decision:'repair',evidence:'右の吹き出しが返答を先に表示',reason:'話者の順が逆'}],
      repairSent:true,
    } : null;
    const verification = repaired ? {
      status:'keep',requestedModel:decision.requestedModel,responseModel:decision.responseModel,
      decisions:[{panel:2,subject:'吹き出し',decision:'keep',evidence:'右の発話に左の吹き出しが応答',reason:'読順を確認'}],
      repairSent:false,
    } : null;
    const originalCandidate = repaired ? { ...candidate, base64Img: 'b3JpZ2luYWw=', modelId: 'gpt-original' } : candidate;
    const finalImageStr = `data:image/png;base64,${originalCandidate.base64Img}`;
    let autoMode = true, endlessMode = true;
    const ctx = { originalCandidate, finalImageStr, previousExperimental: null, originalExperimental: { review: null },
      isOpenAIEngine: true,
      publicRepairDecision,
      lettering:{report:{applied:false}},preLetteringCandidate:candidate,
      experimentalPrepared: mode === 'experimental-repaired' ? { plan: { panelCount: 6 }, groupId: 'test-group' } : null, qualityBudget:{exhausted:mode === 'review-timeout'},
      setIsFullAutoMode: value => {autoMode=value;}, setIsEndlessMode: value => {endlessMode=value;},
      generatedMimeType: 'image/png', generatedModelId: 'gpt-test',
      qualityOutcome: { candidate, originalReview: { pass: false }, candidates: [{ candidate }], canContinue: mode !== 'stopped', validationWarning: false, attempts: 1,
        repairDecision:decision, repairVerification:verification },
      qualityResult: { pass: true, issues: [] }, generationOptions: { reviewExisting: mode === 'review' },
      generatedImage: repaired ? finalImageStr : png, GEMINI_IMAGE_MODEL: 'gemini-test',
      addGenerationHistoryItem, setGenerationHistory: fn => history.push(...fn([])),
      setGeneratedImage() {}, setIsGenerationError() {}, setIsFallbackUsed() {}, setGenLog() {}, showStatus() {}, statCallback() {},
      scenarioRunEpochRef: { current: 1 }, qualityRunEpoch: 1, qualityRetryAbortRef: { current: false },
      fullAutoAbortRef: { current: false }, isFullAutoMode: ['full-auto', 'endless'].includes(mode),
      isFullAutoModeRef: { current: autoMode }, isEndlessModeRef: { current: endlessMode },
      autoSaveFinalImage: async (snapshot, isCurrent) => {
        if (mode === 'save-failed') return false;
        const result = await save(snapshot, 'test', () => current.value && isCurrent());
        return result !== 'stale';
      },
    };
    const execute = new Function(...Object.keys(ctx), `return (async () => {${block}})()`);
    let finished = false;
    const pending = execute(...Object.values(ctx)).then(value => { finished = true; return value; });
    if (release) {
      assert.equal(finished, false, mode);
      if (mode === 'stale') current.value = false;
      release({ dataUrl: png, filename: 'test.png', jsonText: '{}', jsonFilename: 'test.json' });
    }
    const result = await pending;
    assert.equal(downloaded.length, ['manual', 'full-auto', 'endless', 'review-timeout', 'repaired', 'experimental-repaired'].includes(mode) ? 1 : 0, mode);
    assert.equal(result, !['stopped', 'stale', 'save-failed', 'review-timeout'].includes(mode), mode);
    const accepted=history.find(entry=>entry.img===png);
    assert.deepEqual(accepted.metadataContext, {
      ...item.metadataContext,
      settings:{...item.metadataContext.settings,...(repaired?{repair_decision:decision,repair_verification:verification}:{})},
    });
    assert.deepEqual(item.metadataContext.settings,{quality:'high'},'adding a decision must not mutate the original API request snapshot');
    assert.equal(history[0].generatedAt, item.generatedAt, 'review must preserve the time recorded when the image was generated');
    assert.equal(history.length, repaired ? 2 : 1, mode);
    if (repaired) {
      const retained = history.find(entry => entry.img === finalImageStr);
      assert.ok(retained, mode);
      assert.equal(retained.modelId, 'gpt-original');
      assert.equal(retained.selected, false);
      assert.equal(retained.qualityPass, false);
      assert.equal(accepted.selected, true);
      const saved=await prepareGeneratedImageSave(accepted,'test');
      const embedded=await extractGeneratedImageMetadata(saved.dataUrl);
      assert.deepEqual(embedded.settings.repair_decision,decision);
      assert.deepEqual(embedded.settings.repair_verification,verification);
      assert.equal(embedded.prompt.final_sent_prompt,item.metadataContext.finalPrompt);
      assert.equal(embedded.generated_at,item.generatedAt);
    }
    if(mode === 'review-timeout') {
      assert.equal(ctx.fullAutoAbortRef.current,true);
      assert.equal(autoMode,false); assert.equal(endlessMode,false);
      assert.equal(ctx.isFullAutoModeRef.current,false);
      assert.equal(ctx.isEndlessModeRef.current,false);
    }
  }
});
