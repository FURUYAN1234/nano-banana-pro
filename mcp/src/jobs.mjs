import {mcpDiagnosticError} from '../../src/lib/mcp/diagnostics.js';
import {assertMcpApplyCommitted} from '../../src/lib/mcp/page-state.js';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { assertNoSecrets, assertSafeIdentifier, resolvePageAssetBindings, MangaControlError } from '../../src/lib/mcp/contract.js';
import { exportCompletedPage, readSavedPageVersion, writeProjectManifest } from './exports.mjs';
import { priorPrevizInputs } from './previz-files.mjs';
import {compactPageTransport,assertPageTransportBudget} from './page-transport.mjs';
import {AssetTransfer,ASSET_REFS_FEATURE} from './asset-transfer.mjs';
import {pageContentHash,pageGenerationMetadata,generationMetadataHash} from './store.mjs';
import {isPrintHalftonePng} from '../../src/lib/save-print-halftone.js';
import {shouldPreparePrintHalftone} from '../../src/lib/generated-image-save.js';

const semanticEdits = new Set(['topic','scenario','prompt','cast','recognition','reference_item','background','style_json','enhance_revert','history_select','panel_adopt']);
const BROWSER_HEARTBEAT_MAX_AGE_MS = 180_000;
const terminal = new Set(['completed', 'failed', 'cancelled', 'interrupted']);
const compareJobCreation = (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
export const REPAIR_DECISION_REVIEW_FEATURE = 'repair-decision-review-v1';
export class JobQueue {
  constructor(store,{downloadsDirectory}={}) { this.store = store; this.downloadsDirectory=downloadsDirectory;this.jobs = new Map(); this.tail = Promise.resolve(); this.client = null; }
  get connectedClient() {
    const client = this.client;
    return client && Date.now() - client.seenAt < BROWSER_HEARTBEAT_MAX_AGE_MS ? client : null;
  }
  exclusive(fn) { const p = this.tail.then(fn); this.tail = p.catch(() => {}); return p; }
  async init() {
    this.directory = await this.store.safeDirectory(path.join(this.store.root, 'jobs'));
    for (const name of await fs.readdir(this.directory)) {
      if (!/^[a-f0-9-]{36}\.json$/.test(name)) continue;
      const file = path.join(this.directory, name); await this.store.rejectLinkedFile(file);
      const job = JSON.parse(await fs.readFile(file, 'utf8'));
      assertNoSecrets(job);
      job.cancelRequested = Boolean(job.cancelRequested);
      if (job.operation === 'print_export' && ['running','cancelling','interrupted'].includes(job.state)) {
        job.state = 'interrupted';
        job.recoveryAcknowledged = true;
        job.error = {code:'PRINT_INTERRUPTED',message:'Resume the local print export with its original fingerprint.'};
        await this.save(job);
      } else if (['running', 'cancelling'].includes(job.state)) {
        job.state = job.executionStarted===false?'cancelled':'interrupted'; job.error = { code: job.executionStarted===false?'NOT_STARTED':'COMPLETION_UNKNOWN', message: 'The prior server ended while this dispatch was active. Unacknowledged work was not started; acknowledged unknown work is never automatically repeated.' }; await this.save(job);
      }
      this.jobs.set(job.id, job);
    }
    return this;
  }
  async save(job) { await this.store.atomic(path.join(this.directory, `${assertSafeIdentifier(job.id)}.json`), { ...job, cancelRequested: Boolean(job.cancelRequested) }); }
  list({ projectId, cursor, limit }) {
    const anchor = cursor ? this.jobs.get(assertSafeIdentifier(cursor)) : null;
    if (cursor && (!anchor || (projectId && anchor.projectId !== projectId))) {
      throw new MangaControlError('INVALID_JOB_CURSOR', 'Use nextCursor from manga_job_list with the same project filter.');
    }
    const eligible = [...this.jobs.values()].filter(job => (!projectId || job.projectId === projectId)
      && (!anchor || compareJobCreation(job, anchor) < 0)).sort(compareJobCreation);
    const page = eligible.slice(-limit);
    const items = page.map(job => ({
      id: job.id, projectId: job.projectId, pageId: job.pageId, operation: job.operation, state: job.state,
      createdAt: job.createdAt, updatedAt: job.updatedAt, cancelRequested: Boolean(job.cancelRequested),
      progress: typeof job.progress?.completedAsset === 'string' ? { completedAsset: job.progress.completedAsset.slice(0, 128) } : null,
      error: job.error ? { code: typeof job.error.code === 'string' ? job.error.code.slice(0, 128) : 'OPERATION_FAILED' } : null,
      hasResult: job.result != null,
    }));
    return { items, nextCursor: eligible.length > page.length ? page[0].id : null };
  }
  summary(job) {
    return { id: job.id, projectId: job.projectId, pageId: job.pageId, operation: job.operation, state: job.state,
      createdAt: job.createdAt, updatedAt: job.updatedAt, progress: job.progress ?? null, error: job.error ?? null,
      result: job.result ?? null, cancelRequested: Boolean(job.cancelRequested) };
  }
  get(id) { const job = this.jobs.get(assertSafeIdentifier(id)); if (!job) throw new MangaControlError('JOB_NOT_FOUND', 'Use a job identifier returned by manga_run.'); return job; }
  async submit({ projectId, pageId, operation, input = {}, expectedRevision, idempotencyKey }) {
    return this.exclusive(() => this.submitUnlocked({ projectId, pageId, operation, input, expectedRevision, idempotencyKey }));
  }
  async submitUnlocked({ projectId, pageId, operation, input = {}, expectedRevision, idempotencyKey }) {
    if(this.closing)throw new MangaControlError('SERVICE_STOPPING','This service is shutting down; no new work was submitted.');
    assertNoSecrets(input); assertSafeIdentifier(idempotencyKey);
      const requestHash = createHash('sha256').update(JSON.stringify({ projectId, pageId, operation, input, expectedRevision })).digest('hex');
      const keyHash = createHash('sha256').update(idempotencyKey).digest('hex');
      const existing = [...this.jobs.values()].find(j => j.keyHash === keyHash);
      if (existing) { if (existing.requestHash !== requestHash) throw new MangaControlError('IDEMPOTENCY_CONFLICT', 'This job request identifier was used with different input.'); return this.summary(existing); }
      const project = await this.store.get(projectId);
      if (project.revision !== expectedRevision) throw new MangaControlError('REVISION_CONFLICT', `Read current project revision ${project.revision} before dispatch.`);
      if (pageId && !project.pages.some(p => p.id === pageId)) throw new MangaControlError('PAGE_NOT_FOUND', 'Page does not belong to this project.');
      if (operation==='review_saved_pages') {
        const ids = input.pageIds, known = new Set(project.pages.map(page => page.id));
        if (pageId || !Array.isArray(ids) || !ids.length || ids.length !== new Set(ids).size || ids.some(id => !known.has(id))) {
          throw new MangaControlError('INVALID_REVIEW_PAGE_SELECTION','Set input.pageIds to unique saved pages belonging to the book.');
        }
        const concerns = input.reviewConcerns;
        if (concerns !== undefined && (!Array.isArray(concerns) || concerns.length > 32 || concerns.some(concern =>
          !concern || !ids.includes(concern.pageId) || !Number.isInteger(concern.panel) || concern.panel < 1 || concern.panel > 8
          || typeof concern.subject !== 'string' || !concern.subject.trim() || concern.subject.length > 160
          || typeof concern.reason !== 'string' || !concern.reason.trim() || concern.reason.length > 1000
          || Object.keys(concern).some(key => !['pageId', 'panel', 'subject', 'reason'].includes(key))))) {
          throw new MangaControlError('INVALID_REVIEW_CONCERNS', 'Provide up to 32 review concerns with a selected pageId, panel 1–8, subject and reason.');
        }
      }
      const now = new Date().toISOString(), job = { id: randomUUID(), projectId, pageId, operation, input,
        expectedRevision, keyHash, requestHash, state: this.client ? 'queued' : 'waiting_for_connection', createdAt: now, updatedAt: now };
      await this.save(job); this.jobs.set(job.id, job); return this.summary(job);
  }
  async connect(clientId, operations, features=[], { replaceIdleClientId } = {}) {
    return this.exclusive(async () => {
    if(this.closing)throw new MangaControlError('SERVICE_STOPPING','This service is shutting down; reconnect to the next healthy instance.');
    if (replaceIdleClientId !== undefined) {
      if (this.client && this.client.id !== replaceIdleClientId) throw new MangaControlError('HANDOVER_CLIENT_CHANGED', 'The paired application changed. Obtain a new pairing URL before switching.');
      const pending = [...this.jobs.values()].some(job => !terminal.has(job.state) || (job.state === 'interrupted' && !job.recoveryAcknowledged));
      if (pending) throw new MangaControlError('HANDOVER_BUSY', 'Finish pending work and resolve unknown results before switching applications.');
    } else if (this.connectedClient && this.client.id !== clientId) {
      throw new MangaControlError('BROWSER_ALREADY_CONNECTED', 'Disconnect the currently paired application or request an explicit idle handover.');
    }
    if (this.client && this.client.id !== clientId) {
      for (const job of this.jobs.values()) if (job.clientId === this.client.id && ['running', 'cancelling'].includes(job.state)) {
        job.state = job.executionStarted===false?'cancelled':'interrupted'; job.error = { code: job.executionStarted===false?'NOT_STARTED':'COMPLETION_UNKNOWN', message: 'The prior application connection expired. Inspect retained state and explicitly resume acknowledged unknown work; late results cannot replace another attempt.' }; await this.save(job);
      }
    }
    this.client = { id: clientId, operations, features, seenAt: Date.now() }; return { connected: true };
    });
  }
  heartbeat(clientId) {
    if (this.client?.id !== clientId) throw new MangaControlError('BROWSER_NOT_CONNECTED', 'Pair this application session again.');
    this.client.seenAt = Date.now();
    return { cancelJobIds: [...this.jobs.values()].filter(j => j.clientId === clientId && j.cancelRequested && !terminal.has(j.state)).map(j => j.id) };
  }
  async next(clientId) {
    return this.exclusive(async () => {
      if(this.closing)return {job:null};
      this.heartbeat(clientId);
      if ([...this.jobs.values()].some(j => ['running', 'cancelling'].includes(j.state))) return { job: null };
      const job = [...this.jobs.values()].find(j => ['queued', 'waiting_for_connection'].includes(j.state));
      if (!job) return { job: null };
      const unknown = [...this.jobs.values()].find(j => j.operation !== 'print_export' && j.state === 'interrupted' && !j.recoveryAcknowledged);
      if (unknown && !['read_state', 'apply_page'].includes(job.operation)) {
        job.state = 'waiting_for_recovery'; job.error = { code: 'COMPLETION_UNKNOWN', message: `Inspect interrupted job ${unknown.id} before explicitly resuming paid work.` }; await this.save(job); return { job: null };
      }
      if (!this.client.operations.includes(job.operation)) {
        job.state = 'failed'; job.error = { code: 'OPERATION_UNAVAILABLE', message: 'This connected application does not implement the requested operation. Update the current application; no API was called.' }; await this.save(job); return { job: null };
      }
      if (job.operation === 'review_saved_pages' && job.input.reviewConcerns?.length && !this.client.features.includes(REPAIR_DECISION_REVIEW_FEATURE)) {
        job.state = 'failed'; job.error = { code: 'OPERATION_UNAVAILABLE', message: 'The paired application does not support targeted review of saved pages. No API was called.' }; await this.save(job); return { job: null };
      }
      const project = await this.store.get(job.projectId);
      if (project.revision !== job.expectedRevision) {
        job.state = 'failed'; job.error = { code: 'REVISION_CONFLICT', message: 'Project changed before dispatch; no API was called.' }; await this.save(job); return { job: null };
      }
      const paidPanelInspection=job.operation==='edit_state' && job.input.action==='panel_inspect' && job.input.inspectMethod==='vision';
      if (paidPanelInspection || ['image', 'image_edit', 'generate_assets', 'render_book', 'review_saved_pages'].includes(job.operation)||job.operation==='edit_state'&&['panel_generate','panel_adopt'].includes(job.input.action)) {
        try { await this.store.assertApproved(job.projectId); }
        catch (error) { job.state = 'failed'; job.error = { code: error.code, message: error.message }; await this.save(job); return { job: null }; }
      }
      job.approvedPlanHash=project.approval?.hash;
      const page = project.pages.find(item => item.id === job.pageId);
      if(job.operation==='edit_state'&&semanticEdits.has(job.input.action)){
        if(['history_select','panel_adopt'].includes(job.input.action))job.contentBeforeExportSha=page?.export?.imageSha256;
        job.contentBefore=pageContentHash(page?.snapshot,job.contentBeforeExportSha,page?.export?.printHalftone);
      }
      job.state = 'running';job.executionStarted=false; job.clientId = clientId; job.attemptId = randomUUID(); job.updatedAt = new Date().toISOString(); await this.save(job);
      try {
      const bindings = Object.entries(resolvePageAssetBindings(project,page)).map(([slotId, binding]) => ({ slotId, ...binding }));
      const previous = page && project.pages.find(item => item.index === page.index - 1);
      const materialize = ['apply_page','recognition'].includes(job.operation);
      const signature=bindings.map(binding=>`${binding.slotId}:${binding.asset.id}:${binding.role}`).sort();
      const compact=materialize?compactPageTransport(project,page,signature,{recognitionReset:job.operation==='recognition'}):{};
      const transfer=this.client.features?.includes(ASSET_REFS_FEATURE)?new AssetTransfer(job.id,job.attemptId):null;
      const hydrate=value=>transfer?transfer.encode(value):this.store.assets.hydrate(value);
      let input=job.input;
      if(job.operation==='edit_state' && input.action==='history_select' && input.value==='saved_export'){
        const version=await readSavedPageVersion(this.store,project,page.id,input.historyId,{downloadsDirectory:this.downloadsDirectory});
        input={...input,savedVersion:await hydrate(version)};
      }
      if(materialize&&!transfer)assertPageTransportBudget({snapshot:compact.snapshot,recognition:compact.recognition,assets:bindings.map(binding=>binding.asset),previous:previous?.snapshot?.accepted!==false?previous?.snapshot?.generatedImage:undefined});
      return { job: { id: job.id, attemptId: job.attemptId, operation: job.operation, input,
        projectId: job.projectId, pageId: job.pageId, expectedRevision: job.expectedRevision,
        expectedScenario:page?.snapshot?.scenario??project.plan?.detail?.pages?.find(item=>item.pageId===page?.id)?.scenario??project.plan?.detail?.pages?.find(item=>item.pageId===page?.id)?.direction,
        project: { id: project.id, brief: project.brief, settings: project.settings, castBible: project.castBible, assetMode: project.assetMode, plan: project.plan, approval:Boolean(project.approval),
          assetSpecs: project.assetSpecs, assetBindings:project.assetBindings, ...(materialize?{recognition:await hydrate(compact.recognition)}:{}), pages: project.pages.map(({snapshot: _snapshot, ...meta})=>meta) },
        ...(materialize ? { page:page?{...page,snapshot:undefined}:page, snapshot: await hydrate(compact.snapshot), ...(compact.foreignSnapshotOmitted?{recognitionReset:{foreignSnapshotOmitted:true}}:{}),
          assets: await Promise.all(bindings.map(async binding => ({ ...binding, dataUrl: await hydrate(binding.asset) }))),
          continuityReferences: previous?.snapshot?.generatedImage && previous.snapshot.accepted !== false ? [{
            sourcePageId: previous.id, assetId: previous.snapshot.generatedImage.id, sha256: previous.snapshot.generatedImage.sha256,
            imageUrl: await hydrate(previous.snapshot.generatedImage), role: 'previous_page_continuity',
          }] : [] } : {}),
        ...(transfer?{assetTransfer:transfer.descriptor()}:{}),
      } };
      } catch(error) {
        job.state='failed';job.error={code:error.code??'DISPATCH_FAILED',message:error.message};job.updatedAt=new Date().toISOString();await this.save(job);throw error;
      }
    });
  }
  async complete(clientId, { jobId, attemptId, success, result, error, snapshot }) {
    return this.exclusive(async () => {
      const job = this.get(jobId);
      if (job.clientId !== clientId || job.attemptId !== attemptId || job.executionStarted!==true || !['running', 'cancelling'].includes(job.state)) throw new MangaControlError('STALE_RESULT', 'This result does not belong to an acknowledged active job attempt.');
      if (typeof success !== 'boolean') throw new MangaControlError('RESULT_REQUIRED', 'An explicit successful or failed action result is required.');
      assertNoSecrets(result); assertNoSecrets(snapshot);
      // Keep paid results even when an external edit makes their checkpoint stale.
      job.result = await this.store.assets.dehydrate(result&&typeof result==='object'&&!Array.isArray(result)?{...job.result,...result}:result??job.result??null);
      if(success&&job.operation==='apply_page'){
        try{assertMcpApplyCommitted(result,snapshot,job.projectId,job.pageId);}
        catch(failure){success=false;error={code:failure.code,message:failure.message};snapshot=undefined;job.result={applied:false};}
      }
      let checkpointRevision = job.expectedRevision;
      try {
      if(!job.cancelRequested&&success&&result?.recognition) {
        const checkpoint=await this.store.mutate(job.projectId,checkpointRevision,`recognition-${job.id}`,{jobId:job.id},p=>{
          p.recognition=result.recognition;
          if(!p.plan?.detail)p.castBible=result.recognition.castList;
        },{affectsPlan:false});checkpointRevision=checkpoint.revision;
      }
      if (!job.cancelRequested && snapshot && job.pageId) {
        snapshot=await this.store.assets.dehydrate(snapshot);
        const storedPage = (await this.store.get(job.projectId)).pages.find(page=>page.id===job.pageId);
        const saved = storedPage?.export;
        if (saved?.attemptId === job.attemptId && saved.jobId === job.id) {
          const shown = snapshot.generatedImage?.sha256;
          if (shown && shown !== saved.displaySha256 && shown !== saved.imageSha256) {
            throw new MangaControlError('DISPLAYED_PAGE_CHANGED','The displayed image changed after saving. The saved version is retained. Select the intended version from history.');
          }
          const checkpoint = storedPage.snapshot;
          snapshot = {...snapshot,generatedImage:saved.printHalftone||!shown ? checkpoint.generatedImage : snapshot.generatedImage,accepted:checkpoint.accepted};
        }
        const adoptedExport=['history_select','panel_adopt'].includes(job.input?.action)?job.result?.exports?.find(item=>item.pageId===job.pageId):undefined;
        const semanticEdit=Boolean(success&&job.operation==='edit_state'&&semanticEdits.has(job.input.action)
          &&job.contentBefore!==pageContentHash(snapshot,job.contentBeforeExportSha?adoptedExport?.image?.sha256:undefined,adoptedExport?.printHalftone));
        const checkpoint = await this.store.mutate(job.projectId, checkpointRevision, `checkpoint-${job.id}`, { jobId: job.id }, p => {
          const page = p.pages.find(x => x.id === job.pageId); page.snapshot = snapshot; page.revision += 1;
          if(semanticEdit){
            const savedAdoption=['history_select','panel_adopt'].includes(job.input.action)&&snapshot.accepted===true&&job.result?.exports?.some(item=>item.pageId===job.pageId);
            page.snapshot.accepted=Boolean(savedAdoption);
            for(const following of p.pages)if(following.index>page.index&&following.snapshot)following.snapshot.accepted=false;
          }
          if(['scenario','enhance'].includes(job.operation)&&p.plan?.detail?.pages) {
            const planned=p.plan.detail.pages.find(item=>item.pageId===job.pageId);if(planned)planned.scenario=snapshot.scenario;
          }
        }, { affectsPlan: ['scenario','enhance'].includes(job.operation)||semanticEdit, invalidateApproval:semanticEdit });
        checkpointRevision = checkpoint.revision;
      }
      if (!job.cancelRequested && success && result?.plan) {
        await this.store.setPlan({ ...result.plan, projectId: job.projectId, expectedRevision: checkpointRevision, idempotencyKey: `plan-${job.id}` }, {generated:true,engine:result.planEngine});
      }
      } catch (checkpointError) {
        job.state = job.cancelRequested ? 'cancelled' : 'failed';
        job.error = mcpDiagnosticError({code:checkpointError.code??'CHECKPOINT_FAILED',message:`${checkpointError.message} The action result is retained in this job; no automatic retry was made.`,diagnosticContext:checkpointError.diagnosticContext});
        job.updatedAt = new Date().toISOString(); await this.save(job); return this.summary(job);
      }
      job.state = job.cancelRequested||error?.code==='CANCELLED' ? 'cancelled' : success ? 'completed' : 'failed';
      job.error = error ? mcpDiagnosticError(error) : null;
      job.updatedAt = new Date().toISOString(); await this.save(job);
      return this.summary(job);
    });
  }
  async start(clientId,{jobId,attemptId}) {
    return this.exclusive(async()=>{
      const job=this.get(jobId);
      if(this.client?.id!==clientId||job.clientId!==clientId||job.attemptId!==attemptId||job.state!=='running'||job.cancelRequested)throw new MangaControlError('CANCELLED','The dispatch is no longer active; do not execute it.');
      job.executionStarted=true;await this.save(job);return {started:true};
    });
  }
  async checkpointAssets(clientId, {jobId,attemptId,assets}) {
    return this.exclusive(async()=>{
      const job=this.get(jobId);
      if(job.clientId!==clientId||job.attemptId!==attemptId||job.state!=='running'||job.operation!=='generate_assets') throw new MangaControlError('STALE_RESULT','Asset checkpoint does not belong to the active asset-generation attempt.');
      if(!Array.isArray(assets)||assets.length!==1) throw new MangaControlError('INVALID_ASSET_CHECKPOINT','Checkpoint each completed asset separately.');
      const item=assets[0], asset=await this.store.assets.putDataUrl(await this.store.assets.hydrate(item.dataUrl));
      job.result={...job.result,retainedAssets:[...(job.result?.retainedAssets||[]),{slotId:item.slotId,asset,role:item.role}]};
      await this.save(job);
      const saved=await this.store.mutate(job.projectId,job.expectedRevision,`asset-${job.id}-${item.slotId}`,{operation:'generated_asset',slotId:item.slotId,assetId:asset.id},p=>{
        const spec=p.assetSpecs.find(s=>s.id===item.slotId);
        if(!spec||!['character_sheet','prop','background'].includes(spec.role)||spec.role!==item.role) throw new MangaControlError('ASSET_SPEC_MISMATCH','Generated asset must fill an approved specification slot.');
        p.assetBindings[item.slotId]={asset,role:spec.role,specId:spec.id,specRevision:spec.revision,source:'generated',initialSlotFill:!p.assetBindings[item.slotId],model:item.model};
      });
      job.expectedRevision=saved.revision;job.progress={completedAsset:item.slotId};await this.save(job);
      const manifest=await writeProjectManifest(this.store,await this.store.get(job.projectId),{downloadsDirectory:this.downloadsDirectory});
      return {...saved,asset,...manifest};
    });
  }
  async checkpointPage(clientId,{jobId,attemptId,pageId,dataUrl,metadata,snapshot}) {
    return this.exclusive(async()=>{
      const job=this.get(jobId);
      if(job.clientId!==clientId||job.attemptId!==attemptId||job.state!=='running'||!(['image','image_edit','render_book'].includes(job.operation)||job.operation==='edit_state'&&['panel_adopt','history_select'].includes(job.input.action))
        ||job.pageId&&job.pageId!==pageId)throw new MangaControlError('STALE_RESULT','Page export does not belong to the active image attempt.');
      const project=await this.store.assertApproved(job.projectId);
      if(project.revision!==job.expectedRevision)throw new MangaControlError('REVISION_CONFLICT','Project changed while generating; retain this attempt before adopting it.');
      const page=project.pages.find(item=>item.id===pageId);
      if(!page)throw new MangaControlError('PAGE_NOT_FOUND','Page is not part of this project.');
      dataUrl=await this.store.assets.hydrate(dataUrl);
      const safeMetadata=await this.store.assets.dehydrate(metadata);
      const retainedSnapshot=await this.store.assets.dehydrate(snapshot);
      const generationContext=pageGenerationMetadata(retainedSnapshot)?.context;
      if(generationContext&&generationMetadataHash(generationContext)!==generationMetadataHash(safeMetadata))throw new MangaControlError('GENERATION_METADATA_MISMATCH','The page export metadata differs from its retained generation snapshot.');
      const displayed=retainedSnapshot?.generatedImage??await this.store.assets.dehydrate(dataUrl);
      const printHalftone=isPrintHalftonePng(dataUrl);
      if(!printHalftone&&shouldPreparePrintHalftone({metadataContext:safeMetadata})){
        throw new MangaControlError('PRINT_HALFTONE_REQUIRED','白黒漫画の保存には600dpi・1bit網点PNGが必要です。原画を保持して保存を停止しました。');
      }
      const restorePrevizAttemptId=job.operation==='edit_state'&&job.input.action==='history_select'&&job.input.value==='saved_export'
        ?job.input.historyId:undefined;
      const exported=await exportCompletedPage(this.store,project,page,{dataUrl,metadata:safeMetadata,sourceImage:printHalftone?displayed:undefined},{
        attemptId,jobId,downloadsDirectory:this.downloadsDirectory,deferManifest:true,requireAdoption:true,restorePrevizAttemptId,
        priorPrevizInputs:priorPrevizInputs(safeMetadata?.inputImages,retainedSnapshot?.generationHistory),
      });
      // The save checksum covers the deliverable. The original remains the editable image.
      const completedSnapshot={...retainedSnapshot,generatedImage:printHalftone?displayed:exported.image,accepted:true};
      const contentChanged=pageContentHash(page.snapshot,page.export?.imageSha256,page.export?.printHalftone)!==pageContentHash(completedSnapshot,page.export?.imageSha256?exported.image.sha256:undefined,printHalftone);
      job.result={...job.result,exports:[...(job.result?.exports||[]).filter(item=>item.pageId!==pageId),{pageId,...exported}]};await this.save(job);
      const saved=await this.store.mutate(job.projectId,job.expectedRevision,`page-${job.id}-${pageId}`,{operation:'completed_page',pageId,imageId:exported.image.id},p=>{
        const target=p.pages.find(item=>item.id===pageId);target.snapshot=completedSnapshot;target.revision+=1;
        if(contentChanged)for(const following of p.pages)if(following.index>target.index&&following.snapshot){following.snapshot.accepted=false;following.snapshot.finalPrompt='';following.snapshot.assembly={};}
        target.export={relativeDirectory:exported.relativeDirectory??`pages/${path.basename(exported.directory)}`,
          ...(exported.pngRelativePath?{pngRelativePath:exported.pngRelativePath}:{}),...(exported.jsonRelativePath?{jsonRelativePath:exported.jsonRelativePath}:{}),
          ...(exported.previz?{previz:exported.previz}:{}),
          ...(printHalftone?{printHalftone:true}:{}),
          imageSha256:exported.image.sha256,displaySha256:displayed.sha256,attemptId,jobId};
      },{affectsPlan:false});
      job.expectedRevision=Math.max(job.expectedRevision,saved.revision);await this.save(job);
      const manifest=await writeProjectManifest(this.store,await this.store.get(job.projectId),{downloadsDirectory:this.downloadsDirectory});
      return {...exported,...saved,...manifest};
    });
  }
  async browserPage(clientId,{jobId,attemptId,pageId}) {
    return this.exclusive(async()=>{
      const job=this.get(jobId);
      if(job.clientId!==clientId||job.attemptId!==attemptId||job.state!=='running'||!['render_book','review_saved_pages'].includes(job.operation))throw new MangaControlError('STALE_RESULT','Only the active book attempt may load its requested pages.');
      if(job.operation==='review_saved_pages'&&(!Array.isArray(job.input.pageIds)||!job.input.pageIds.includes(pageId)))throw new MangaControlError('INVALID_REVIEW_PAGE_SELECTION','Only the selected saved pages can be loaded.');
      const project=await this.store.assertApproved(job.projectId);
      if(project.revision!==job.expectedRevision||project.approval.hash!==job.approvedPlanHash)throw new MangaControlError('REVISION_CONFLICT','The approved project changed. Stop and inspect retained completed pages.');
      const page=project.pages.find(item=>item.id===pageId);if(!page)throw new MangaControlError('PAGE_NOT_FOUND','Unknown book page.');
      const previous=job.operation==='render_book'?project.pages.find(item=>item.index===page.index-1):undefined;
      if(previous&&!previous.snapshot?.accepted)throw new MangaControlError('PREVIOUS_PAGE_INCOMPLETE','Render pages in order; the prior page has not completed.');
      const bindings=Object.entries(resolvePageAssetBindings(project,page));
      let compact;
      if(job.operation==='review_saved_pages'||(page.snapshot?.accepted && page.export?.attemptId)){
        if(!page.snapshot?.accepted||!page.export?.attemptId)throw new MangaControlError('BOOK_FINAL_REVIEW_SOURCE_MISSING','This page has no accepted saved PNG.');
        const version=await readSavedPageVersion(this.store,project,page.id,page.export.attemptId,{downloadsDirectory:this.downloadsDirectory});
        if(version.image.sha256!==page.export.imageSha256)throw new MangaControlError('EXPORTED_PAGE_CHANGED','The saved PNG does not match the accepted page.');
        const displayed = page.snapshot.generatedImage?.sha256;
        if (page.export.displaySha256 && displayed !== page.export.displaySha256 && displayed !== version.image.sha256) {
          throw new MangaControlError('EXPORTED_PAGE_CHANGED','The accepted image differs from the saved selection. Select the intended version from history.');
        }
        if(page.export.printHalftone && version.sourceImage?.sha256!==page.export.displaySha256){
          throw new MangaControlError('EXPORTED_PAGE_CHANGED','The retained original differs from the accepted print export.');
        }
        compact={snapshot:{accepted:true,generatedImage:version.sourceImage??version.image}};
      } else {
        compact=compactPageTransport(project,page,bindings.map(([slotId,binding])=>`${slotId}:${binding.asset.id}:${binding.role}`).sort());
      }
      const transfer=this.client.features?.includes(ASSET_REFS_FEATURE)?new AssetTransfer(job.id,job.attemptId):null;
      const hydrate=value=>transfer?transfer.encode(value):this.store.assets.hydrate(value);
      if(!transfer)assertPageTransportBudget({snapshot:compact.snapshot,recognition:compact.recognition,assets:bindings.map(([,binding])=>binding.asset),previous:previous?.snapshot?.generatedImage});
      const reviewConcerns = (job.operation === 'review_saved_pages' ? job.input.reviewConcerns ?? [] : []).filter(concern => concern.pageId === pageId)
        .map(({ panel, subject, reason }) => ({ panel, subject, reason }));
      return {projectId:project.id,pageId,project:{...project,pages:project.pages.map(({snapshot:_snapshot,...meta})=>meta),requests:undefined,
          recognition:await hydrate(compact.recognition)},page:{...page,snapshot:undefined},snapshot:await hydrate(compact.snapshot),
        ...(reviewConcerns.length ? { reviewConcerns } : {}),
        expectedScenario:page.snapshot?.scenario??project.plan.detail.pages.find(item=>item.pageId===pageId)?.scenario??project.plan.detail.pages.find(item=>item.pageId===pageId)?.direction,
        assets:await Promise.all(bindings.map(async([slotId,binding])=>({slotId,...binding,dataUrl:await hydrate(binding.asset)}))),
        continuityReferences:previous?[{sourcePageId:previous.id,assetId:previous.snapshot.generatedImage.id,sha256:previous.snapshot.generatedImage.sha256,role:'previous_page_continuity',imageUrl:await hydrate(previous.snapshot.generatedImage)}]:[],...(transfer?{assetTransfer:transfer.descriptor()}: {})};
    });
  }
  async prepareShutdown(){return this.exclusive(async()=>{
    if(this.connectedClient||[...this.jobs.values()].some(j=>['running','cancelling'].includes(j.state)))throw new MangaControlError('SERVICE_BUSY','Disconnect the application and wait for active jobs before stopping/updating this service.');
    this.closing=true;
  });}
  async cancel(jobId) { return this.exclusive(async () => { const job = this.get(jobId); if (terminal.has(job.state)) return this.summary(job); job.cancelRequested = true; job.stopPrint?.(); job.state = ['running', 'cancelling'].includes(job.state) ? 'cancelling' : 'cancelled'; job.updatedAt = new Date().toISOString(); await this.save(job); return this.summary(job); }); }
  async resume(jobId, { expectedRevision, idempotencyKey, retryUnknown = false }) {
    return this.exclusive(async () => {
    const job = this.get(jobId);
    if (job.operation === 'print_export') throw new MangaControlError('PRINT_RESUME_REQUIRED', 'Use resume_print_export with the reviewed fingerprint. No generation is needed.');
    if (!['failed', 'cancelled', 'interrupted', 'waiting_for_recovery'].includes(job.state)) throw new MangaControlError('JOB_NOT_RESUMABLE', 'Only a stopped or failed job can be explicitly resumed.');
    if (job.state === 'interrupted' && !retryUnknown) throw new MangaControlError('COMPLETION_UNKNOWN', 'Inspect retained application/provider results first. Explicit retryUnknown may incur another charge.');
    const submitted = await this.submitUnlocked({ projectId: job.projectId, pageId: job.pageId, operation: job.operation,
      input: { ...job.input, resumeFromJobId: job.id }, expectedRevision, idempotencyKey });
    if (job.state === 'interrupted') { job.recoveryAcknowledged = true; await this.save(job); }
    return submitted;
    });
  }
  async resolveInterrupted(jobId, { resolution, recoveryJobId }) {
    return this.exclusive(async () => {
      const job = this.get(jobId);
    if (job.operation === 'print_export') throw new MangaControlError('PRINT_RESUME_REQUIRED', 'Use resume_print_export with the reviewed fingerprint.');
      if (job.state !== 'interrupted') throw new MangaControlError('JOB_NOT_INTERRUPTED', 'Only an interrupted unknown attempt needs this resolution.');
      if (resolution === 'use_retained_result') {
        const read = this.get(recoveryJobId);
        if (read.operation !== 'read_state' || read.state !== 'completed' || read.projectId !== job.projectId || read.pageId !== job.pageId
          || read.result?.recovery?.sourceJobId !== job.id || read.result.recovery.complete !== true) {
          throw new MangaControlError('RECOVERY_EVIDENCE_REQUIRED', 'First run read_state for the same page/attempt and verify an actually completed retained result.');
        }
        job.state = 'completed'; job.result = read.result.recovery.result; job.error = null;
      } else if (resolution === 'abandon') {
        job.state = 'cancelled'; job.error = { code: 'UNKNOWN_ATTEMPT_ABANDONED', message: 'The user chose not to retry this attempt; retained partial data is preserved.' };
      } else throw new MangaControlError('INVALID_RECOVERY', 'Choose use_retained_result or abandon; neither submits a paid request.');
      job.recoveryAcknowledged = true; job.updatedAt = new Date().toISOString(); await this.save(job);
      for (const waiting of this.jobs.values()) if (waiting.state === 'waiting_for_recovery') { waiting.state = 'queued'; waiting.error = null; await this.save(waiting); }
      return this.summary(job);
    });
  }
  async disconnect(clientId) {
    return this.exclusive(async () => {
    if (this.client?.id !== clientId) throw new MangaControlError('STALE_CLIENT', 'The prior browser cannot disconnect the current paired application.');
    for (const job of this.jobs.values()) if (job.clientId === clientId && ['running', 'cancelling'].includes(job.state)) {
      job.state = job.executionStarted===false?'cancelled':'interrupted'; job.error = job.executionStarted===false
        ?{code:'NOT_STARTED',message:'The application disconnected before acknowledging execution. No action was started.'}
        :{ code: 'BROWSER_DISCONNECTED', message: 'Completion is unknown. Inspect retained page state before explicitly resuming; no automatic repeat is made.' }; await this.save(job);
    }
    this.client = null;
    });
  }
}
