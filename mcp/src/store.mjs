import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { assertSafeIdentifier, assertNoSecrets, normalizePageSettingPatch, resolvePageSettings, validateBookPresentation, DEFAULT_PAGE_SETTINGS, MangaControlError } from '../../src/lib/mcp/contract.js';
import { AssetStore } from './assets.mjs';
import { isBookPanelCount, outlinePanelCount, validateOutlinePanelCount } from '../../src/lib/mcp/book-panel-count.js';
import { getScenarioPanelBlocks } from '../../src/lib/scenario-validation.js';

const clone = value => structuredClone(value);
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const requireRevision = (project, expected) => {
  if (project.revision !== expected) throw new MangaControlError('REVISION_CONFLICT', `Expected revision ${expected}; current revision is ${project.revision}. Read the project again.`);
};
// Reviewer selection can change API costs and is included in approvalHash,
// but it does not change existing page content or invalidate saved PNGs.
const contentSettings = ({ repairDecisionModelId: _reviewer, ...settings } = {}) => settings;
const applySettingPatch = (target, patch) => {
  if (patch.backgroundMode !== undefined) delete target.backgroundSimplification;
  Object.assign(target, patch);
};
const semanticPlan = project => ({
  brief: project.brief, assetMode: project.assetMode, settings: project.settings, userEditRevision: project.userEditRevision ?? 0,
  castBible: project.castBible, assetSpecs: project.assetSpecs, assetAssignments: project.assetAssignments ?? {},
  // Only first generated fills of approved specification slots are runtime data.
  // Arbitrary/manual bindings always participate in approval invalidation.
  externalBindings: Object.fromEntries(Object.entries(project.assetBindings ?? {}).filter(([, b]) =>
    !(b.source === 'generated' && b.initialSlotFill === true && project.assetSpecs.some(s => s.id === b.specId && s.revision === b.specRevision)))),
  plan: project.plan ? { outline: project.plan.outline, detail: project.plan.detail } : null,
  pages: project.pages.map(p => ({ id: p.id, kind: p.kind, panelCount: p.panelCount, panelCountMode:p.panelCountMode, suppliedScript:p.suppliedScript, settings: p.settings, presentation: p.presentation, assetOverrides: p.assetOverrides })),
});
export function approvalHash(project) { return hash(semanticPlan(project)); }
// Export receipts, selection flags and diagnostics do not change approved
// content. Callers normalize image data URLs to immutable references first.
export function pageGenerationMetadata(snapshot){
 const selected=snapshot?.generationHistory?.find(item=>item.selected===true)
  ??snapshot?.generationHistory?.find(item=>item.img?.sha256&&item.img.sha256===snapshot.generatedImage?.sha256);
 return selected?{context:selected.metadataContext??null,modelId:selected.modelId??null,generatedAt:selected.generatedAt??null}:null;
}
export function generationMetadataHash(metadata){return hash(canonical(metadata??null));}
export function pageContentHash(snapshot,verifiedExportSha,retainOriginal=false){
 const state=snapshot??{},content={};
 for(const key of ['scenario','originalScenario','finalPrompt','castList','manualTopic','lockedLocation','lockedOutfit','mangaTitle','explanation'])content[key]=state[key]??'';
 for(const key of ['images','referenceAssets'])content[key]=state[key]??[];
 for(const key of ['generatedImage','styleJson','bg360Image','bg360Analysis','bg360ImageParts','bg360CameraWork','bg360CroppedPanels'])content[key]=state[key]??null;
 content.bg360Enabled=state.bg360Enabled??false;content.settings=contentSettings(state.settings??{});
 if(verifiedExportSha)content.generatedImage={verifiedExportSha,...(retainOriginal?{originalImageSha:state.generatedImage?.sha256??null}:{})};
 content.generationMetadata=pageGenerationMetadata(state);
 return hash(canonical(content));
}

export class ProjectStore {
  constructor(workspace) {
    if (!workspace) throw new MangaControlError('WORKSPACE_REQUIRED', 'Configure an explicit private MCP workspace directory.');
    this.workspace = path.resolve(workspace); this.tail = Promise.resolve();
  }
  async safeDirectory(directory) {
    try { if ((await fs.lstat(directory)).isSymbolicLink()) throw new MangaControlError('PATH_REJECTED', 'Linked project directories are not allowed.'); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
    await fs.mkdir(directory, { recursive: true });
    const real = await fs.realpath(directory);
    if (!real.startsWith(this.root + path.sep)) throw new MangaControlError('PATH_REJECTED', 'Project paths must remain in the configured workspace.');
    return real;
  }
  async rejectLinkedFile(file) {
    try { if ((await fs.lstat(file)).isSymbolicLink()) throw new MangaControlError('PATH_REJECTED', 'Linked project files are not allowed.'); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
  async init() {
    await fs.mkdir(this.workspace, { recursive: true }); this.root = await fs.realpath(this.workspace);
    await this.safeDirectory(path.join(this.root, 'projects')); this.assets = new AssetStore(this); return this;
  }
  exclusive(fn) { const p = this.tail.then(fn); this.tail = p.catch(() => {}); return p; }
  async projectPath(id) {
    assertSafeIdentifier(id);
    await this.safeDirectory(path.join(this.root, 'projects'));
    const real = await this.safeDirectory(path.join(this.root, 'projects', id));
    const file = path.join(real, 'project.json'); await this.rejectLinkedFile(file); return file;
  }
  async atomic(file, value) {
    assertNoSecrets(value);
    const stored = await this.assets.dehydrate(value);
    await this.rejectLinkedFile(file);
    const temporary = `${file}.${randomUUID()}.tmp`;
    const handle = await fs.open(temporary, 'wx', 0o600);
    try { await handle.writeFile(JSON.stringify(stored, null, 2) + '\n'); await handle.sync(); }
    finally { await handle.close(); }
    for (let attempt = 0; ; attempt += 1) {
      try { await this.rejectLinkedFile(file); await fs.rename(temporary, file); return; }
      catch (error) {
        if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt === 5) throw error;
        await new Promise(resolve => setTimeout(resolve, 20 * (2 ** attempt)));
      }
    }
  }
  async get(id) {
    const project = JSON.parse(await fs.readFile(await this.projectPath(id), 'utf8'));
    assertNoSecrets(project);
    // Local prototypes stored this UI toggle. Remove it from the read model so
    // saved work can still be loaded under the current settings contract.
    let removed = false;
    const removeStageToggle = settings => {
      if (!settings || !Object.hasOwn(settings,'stage3D')) return;
      delete settings.stage3D;
      removed = true;
    };
    removeStageToggle(project.settings);
    for (const page of project.pages ?? []) {
      removeStageToggle(page.settings);
      removeStageToggle(page.snapshot?.settings);
    }
    if (removed && project.approval && project.approval.hash !== approvalHash(project)) project.approval = null;
    return project;
  }
  async list() {
    const rows = [];
    for (const item of await fs.readdir(path.join(this.root, 'projects'), { withFileTypes: true })) {
      if (!item.isDirectory()) continue;
      try { const p = await this.get(item.name); rows.push({ id: p.id, name: p.name, revision: p.revision, totalPages: p.pages.length, updatedAt: p.updatedAt }); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    return rows;
  }
  async create(input, idempotencyKey) {
    assertNoSecrets(input); assertSafeIdentifier(idempotencyKey);
    const settings = resolvePageSettings(DEFAULT_PAGE_SETTINGS, input.settings);
    return this.exclusive(async () => {
      const registryFile = path.join(this.root, 'requests.json');
      await this.rejectLinkedFile(registryFile);
      let registry = {}; try { registry = JSON.parse(await fs.readFile(registryFile, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      const requestId = hash(idempotencyKey), fingerprint = hash(input);
      if (registry[requestId]) {
        if (registry[requestId].fingerprint !== fingerprint) throw new MangaControlError('IDEMPOTENCY_CONFLICT', 'This request identifier was already used with different input.');
        return this.get(registry[requestId].projectId);
      }
      const now = new Date().toISOString(), id = randomUUID(), total = input.totalPages ?? 1;
      if (!Number.isInteger(total) || total < 1 || total > 50) throw new MangaControlError('INVALID_PAGE_COUNT', 'totalPages includes the cover and must be between 1 and 50.');
      const panelDefaults = total > 1
        ? {panelCountMode:'auto',panelCount:null} : {panelCount:4};
      const project = { format: 1, id, name: input.name, brief: input.brief ?? '', revision: 1, createdAt: now, updatedAt: now,
        assetMode: input.assetMode ?? null, settings,
        castBible: '', assetSpecs: [], assetAssignments: {}, assetBindings: {}, plan: null, approval: null, requests: {},
        pages: Array.from({ length: total }, (_, i) => ({ id: randomUUID(), index: i + 1, revision: 1, kind: 'comic', ...panelDefaults, settings: {}, presentation: {}, assetOverrides: {}, snapshot: null })) };
      await this.atomic(await this.projectPath(id), project);
      registry[requestId] = { fingerprint, projectId: id }; await this.atomic(registryFile, registry); return clone(project);
    });
  }
  async mutate(id, expectedRevision, idempotencyKey, payload, apply, { affectsPlan = true, invalidateApproval = false } = {}) {
    assertSafeIdentifier(idempotencyKey); assertNoSecrets(payload);
    return this.exclusive(async () => {
      const p = await this.get(id), requestId = hash(idempotencyKey), fingerprint = hash(payload);
      if (p.requests[requestId]) {
        if (p.requests[requestId].fingerprint !== fingerprint) throw new MangaControlError('IDEMPOTENCY_CONFLICT', 'The request identifier belongs to different input.');
        return clone(p.requests[requestId].result);
      }
      requireRevision(p, expectedRevision); const before = approvalHash(p); await apply(p);
      if (invalidateApproval) p.userEditRevision = (p.userEditRevision ?? 0) + 1;
      if (affectsPlan && approvalHash(p) !== before) {
        p.approval = null;
        if (p.plan) p.plan.revision += 1;
      }
      p.revision += 1; p.updatedAt = new Date().toISOString();
      const result = { projectId: p.id, revision: p.revision, planHash: approvalHash(p), planRevision: p.plan?.revision ?? 0 };
      p.requests[requestId] = { fingerprint, result };
      await this.atomic(await this.projectPath(id), p); return clone(result);
    });
  }
  async validateSaveOwner(projectId, ownerProjectId) {
    assertSafeIdentifier(ownerProjectId);
    const visited=new Set([projectId]);let current=ownerProjectId;
    while(current){
      if(visited.has(current))throw new MangaControlError('SAVE_OWNER_CYCLE','Save ownership must not contain a cycle.');
      visited.add(current);const owner=await this.get(current);
      if(owner.id!==current)throw new MangaControlError('SAVE_OWNER_INVALID','Save owner identity does not match its workspace project.');
      current=owner.saveOwnerProjectId;
    }
  }
  setSaveOwner({projectId,ownerProjectId,expectedRevision,idempotencyKey}) {
    return this.mutate(projectId,expectedRevision,idempotencyKey,{operation:'set_save_owner',ownerProjectId},async p=>{
      if(p.id!==projectId)throw new MangaControlError('SAVE_OWNER_INVALID','Material project identity does not match its workspace project.');
      if(p.saveOwnerProjectId&&p.saveOwnerProjectId!==ownerProjectId)throw new MangaControlError('SAVE_OWNER_CONFLICT','A material project already belongs to another work.');
      await this.validateSaveOwner(projectId,ownerProjectId);p.saveOwnerProjectId=ownerProjectId;
    },{affectsPlan:false});
  }
  updatePage({ projectId, pageId, expectedRevision, idempotencyKey, settings = {}, panelCount, kind, presentation }) {
    const patch = normalizePageSettingPatch(settings);
    if(presentation!==undefined)validateBookPresentation(presentation);
    if (panelCount !== undefined && panelCount !== 'auto' && !isBookPanelCount(panelCount)) throw new MangaControlError('INVALID_PANEL_COUNT', 'Choose auto or a fixed count from 1 to 8.');
    if (kind !== undefined && !['comic', 'illustration'].includes(kind)) throw new MangaControlError('INVALID_PAGE_KIND', 'Choose comic or illustration.');
    return this.mutate(projectId, expectedRevision, idempotencyKey, { operation: 'page_update', pageId, settings, panelCount, kind, presentation }, p => {
      const page = p.pages.find(item => item.id === pageId); if (!page) throw new MangaControlError('PAGE_NOT_FOUND', 'Read the project to obtain its page identifier.');
      const previousCount=page.panelCount, previousKind=page.kind;
      const before=JSON.stringify([contentSettings(page.settings),page.panelCount,page.panelCountMode,page.kind,page.presentation]);
      applySettingPatch(page.settings, patch);
      resolvePageSettings(p.settings,page.settings);
      if (kind !== undefined) page.kind = kind;
      if (panelCount === 'auto') {
        if (p.pages.length < 2 || page.kind !== 'comic')
          throw new MangaControlError('INVALID_PANEL_COUNT','Automatic counts require a multi-page comic.');
        page.panelCountMode='auto';
        page.panelCount=null;
      } else if (panelCount !== undefined) {
        page.panelCount=panelCount;
        page.panelCountMode='fixed';
      }
      if (presentation !== undefined) page.presentation = clone(presentation);
      if(page.kind==='illustration'&&page.panelCount!==1)throw new MangaControlError('ILLUSTRATION_PANEL_COUNT','An illustration cover has one scene; set panelCount=1 explicitly.');
      if(page.presentation.coverLayout==='illustration'&&page.kind!=='illustration'||page.presentation.coverLayout==='hero_top'&&page.kind!=='comic')throw new MangaControlError('PRESENTATION_KIND_MISMATCH','Use illustration presentation for an illustration cover, or hero_top for a comic page.');
      if(before!==JSON.stringify([contentSettings(page.settings),page.panelCount,page.panelCountMode,page.kind,page.presentation])){
        for(const affected of p.pages)if(affected.index>=page.index&&affected.snapshot){affected.snapshot.accepted=false;affected.snapshot.finalPrompt='';affected.snapshot.assembly={};}
        if(previousCount!==page.panelCount||previousKind!==page.kind){
          delete page.suppliedScript;
          if(p.plan)p.plan.detail=null;
        }
      }
      page.revision += 1;
    });
  }
  updateProject({ projectId, expectedRevision, idempotencyKey, name, brief, assetMode, settings = {} }) {
    const patch = normalizePageSettingPatch(settings);
    if (assetMode !== undefined && !['user_supplied', 'ai_generated'].includes(assetMode)) throw new MangaControlError('INVALID_ASSET_MODE', 'Choose user_supplied or ai_generated.');
    return this.mutate(projectId, expectedRevision, idempotencyKey, { operation: 'project_update', name, brief, assetMode, settings }, p => {
      const previous=JSON.stringify({brief:p.brief,assetMode:p.assetMode,settings:contentSettings(p.settings)});
      if (name !== undefined) p.name = name;
      if (brief !== undefined) p.brief = brief;
      if (assetMode !== undefined) p.assetMode = assetMode;
      applySettingPatch(p.settings, patch);
      for (const page of p.pages) resolvePageSettings(p.settings,page.settings);
      if(previous!==JSON.stringify({brief:p.brief,assetMode:p.assetMode,settings:contentSettings(p.settings)}))for(const page of p.pages)if(page.snapshot){page.snapshot.accepted=false;page.snapshot.finalPrompt='';page.snapshot.assembly={};}
    });
  }
  setPlan({ projectId, expectedRevision, idempotencyKey, outline, detail, castBible, assetSpecs }, {generated=false, engine} = {}) {
    return this.mutate(projectId, expectedRevision, idempotencyKey, { operation: 'plan', outline, detail, castBible, assetSpecs }, p => {
      const previous = { plan: clone(p.plan), castBible: p.castBible, assetSpecs: clone(p.assetSpecs) };
      const changedOutline = outline !== undefined && JSON.stringify(canonical(outline)) !== JSON.stringify(canonical(p.plan?.outline));
      const changedDetail = detail !== undefined && JSON.stringify(canonical(detail)) !== JSON.stringify(canonical(p.plan?.detail));
      if (Array.isArray(outline?.pages) && (generated ? detail === undefined : changedOutline)) {
        for (const proposal of outline.pages) {
          const page=p.pages.find(item=>item.id===proposal.pageId);
          if (!page) throw new MangaControlError('PLAN_INVALID','The outline refers to an unknown page.');
          if (generated) validateOutlinePanelCount(outlinePanelCount(p,page,engine),proposal);
          if (proposal.panelCount !== undefined) {
            if (!isBookPanelCount(proposal.panelCount) || (page.kind==='illustration' && proposal.panelCount!==1))
              throw new MangaControlError('PLAN_INVALID','Invalid outline panel count.');
            if (!generated && page.panelCountMode==='fixed' && page.panelCount!==proposal.panelCount)
              throw new MangaControlError('PLAN_INVALID','The supplied layout conflicts with an explicit page count.');
            if (page.panelCount!==proposal.panelCount) page.revision++;
            page.panelCount=proposal.panelCount;
            if (!generated && page.panelCountMode==='auto') page.panelCountMode='fixed';
          }
        }
      }
      if (!generated && changedDetail && Array.isArray(detail?.pages)) {
        const suppliedIds=new Set(detail.pages.map(entry=>entry.pageId));
        if (suppliedIds.size!==detail.pages.length)
          throw new MangaControlError('PLAN_INVALID','Each supplied script page must appear once.');
        for(const page of p.pages) if (!suppliedIds.has(page.id)) delete page.suppliedScript;
        for (const entry of detail.pages) {
          const page=p.pages.find(item=>item.id===entry.pageId);
          if (!page) throw new MangaControlError('PLAN_INVALID','The script refers to an unknown page.');
          const blocks=getScenarioPanelBlocks(entry.scenario);
          const count=entry.panelCount ?? (blocks.length || (Array.isArray(entry.panels) ? entry.panels.length : undefined));
          if (typeof entry.scenario==='string' && entry.scenario.trim()) page.suppliedScript=clone(entry);
          if (count===undefined) continue;
          if (!isBookPanelCount(count) || (blocks.length && (blocks.length!==count || blocks.some((block,i)=>block.num!==i+1))))
            throw new MangaControlError('PLAN_INVALID','The supplied panel headings and count must agree in reading order.');
          if (Array.isArray(entry.panels) && entry.panels.length!==count)
            throw new MangaControlError('PLAN_INVALID','The supplied panels and count must agree.');
          if ((page.kind==='illustration' && count!==1) || (page.panelCountMode==='fixed' && page.panelCount!==count))
            throw new MangaControlError('PLAN_INVALID','The supplied script conflicts with an explicit page count.');
          if (page.panelCount!==count) page.revision++;
          page.panelCount=count;
          if (page.panelCountMode!=='fixed') page.panelCountMode='script';
        }
      }
      p.plan = { revision: (p.plan?.revision ?? 0), outline: outline ?? p.plan?.outline ?? '',
        detail: detail !== undefined ? detail : changedOutline ? null : p.plan?.detail ?? null };
      if (castBible !== undefined) p.castBible = castBible;
      if (assetSpecs !== undefined) p.assetSpecs = clone(assetSpecs);
      const changed = JSON.stringify(canonical({ outline: previous.plan?.outline, detail: previous.plan?.detail, castBible: previous.castBible, assetSpecs: previous.assetSpecs }))
        !== JSON.stringify(canonical({ outline: p.plan.outline, detail: p.plan.detail, castBible: p.castBible, assetSpecs: p.assetSpecs }));
      if (changed && p.pages.some(page => page.snapshot || page.export)) {
        // Keep prior drafts and immutable image references recoverable, outside
        // active page state and without copying the archive into itself.
        (p.planHistory ??= []).push({ ...previous, projectRevision: p.revision, archivedAt: new Date().toISOString(),
          pages: p.pages.map(page => ({ pageId: page.id, revision: page.revision, snapshot: clone(page.snapshot), ...(page.export ? { export: clone(page.export) } : {}) })) });
        for (const page of p.pages) {
          if (page.snapshot) {
            const retained = {};
            for (const key of ['images', 'referenceAssets', 'castList', 'styleJson', 'bg360Enabled', 'bg360Image', 'bg360Analysis', 'bg360ImageParts'])
              if (page.snapshot[key] !== undefined) retained[key] = page.snapshot[key];
            if (previous.castBible !== p.castBible || previous.plan?.detail?.castBible !== p.plan.detail?.castBible)
              retained.castList = p.castBible || p.plan.detail?.castBible || '';
            page.snapshot = retained;
          }
          delete page.export;
          page.revision += 1;
        }
      }
    });
  }
  requestApproval({ projectId, expectedRevision, idempotencyKey, action, planHash, planRevision, userResponse, decision }) {
    return this.mutate(projectId, expectedRevision, idempotencyKey, { operation: 'approval', action, planHash, planRevision, userResponse, decision }, p => {
      if (!p.plan?.detail) throw new MangaControlError('PLAN_REQUIRED', 'Generate and present a detailed plan before requesting approval.');
      if (action === 'record_user_response') {
        if (!userResponse?.trim()) throw new MangaControlError('USER_RESPONSE_REQUIRED', 'Only record approval after the user has explicitly responded to this detailed plan.');
        if (planHash !== approvalHash(p) || planRevision !== p.plan.revision) throw new MangaControlError('APPROVAL_STALE', 'The plan or settings changed. Present the latest detailed plan for approval.');
        if (!['approve', 'reject'].includes(decision)) throw new MangaControlError('DECISION_REQUIRED', 'Record the user’s explicit approve or reject decision; a nonempty response alone is not approval.');
        p.approvalResponse = { decision, userResponse, planHash, planRevision, recordedAt: new Date().toISOString() };
        p.approval = decision === 'approve' ? { hash: planHash, planRevision, userResponse, approvedAt: new Date().toISOString() } : null;
      } else if (action !== 'request') throw new MangaControlError('INVALID_APPROVAL_ACTION', 'Choose request or record_user_response.');
    }, { affectsPlan: false });
  }
  async assertApproved(projectId) {
    const p = await this.get(projectId);
    if (!p.approval || p.approval.hash !== approvalHash(p) || p.approval.planRevision !== p.plan?.revision) throw new MangaControlError('APPROVAL_REQUIRED', 'Present the current detailed plan and obtain the user’s OK before paid page generation.');
    return p;
  }
}
