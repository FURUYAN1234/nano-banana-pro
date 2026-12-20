import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ProjectStore, approvalHash } from '../src/store.mjs';
import { buildBookOutlineRequest, bookOutlineResponseFormat, parseBookOutline } from '../../src/lib/mcp/book-plan.js';
import {buildBookDetail} from '../../src/lib/mcp/book-detail.js';
import {assertAppliedMcpPage,PAGE_SETTING_TYPES,resolvePageSettings} from '../../src/lib/mcp/contract.js';

async function book(totalPages = 4, engine = 'openai') {
  const store = await new ProjectStore(await mkdtemp(path.join(tmpdir(), 'book-panels-'))).init();
  const project = await store.create({name:'Short book', totalPages, settings:{engine}}, 'book');
  return {store, project};
}
function outline(project, counts) {
  return {outline:{title:'A visit', synopsis:'A guest arrives', cast:[], assetSpecs:[],
    pages:project.pages.map((page,index)=>({pageId:page.id, beat:'A distinct story beat', direction:'At the door',
      panelCount:counts[index], panelCountReason:'Leave room for the silent reaction.'}))}};
}
const inputPages = project => JSON.parse(buildBookOutlineRequest(project).split('DATA:\n')[1]).pages;

test('the withdrawn 3D control is rejected in new MCP settings and safely dropped when reading a prototype book', async () => {
  const {store,project}=await book(1);
  assert.equal(Object.hasOwn(PAGE_SETTING_TYPES,'stage3D'),false);
  await assert.rejects(store.create({name:'Invalid setting',settings:{stage3D:true}},'test-stage'),
    {code:'INVALID_SETTINGS'});
  project.settings.stage3D=false;
  project.pages[0].settings={stage3D:true,backgroundMode:'detailed'};
  project.pages[0].snapshot={scenario:'Original scenario',settings:{stage3D:true,colorMode:'monochrome'}};
  project.plan={revision:1,outline:{},detail:{}};
  project.approval={hash:approvalHash(project),planRevision:1,userResponse:'OK'};
  const path=await store.projectPath(project.id);
  await store.atomic(path,project);
  const actual=await store.get(project.id);
  assert.equal(Object.hasOwn(actual.settings,'stage3D'),false);
  assert.deepEqual(actual.pages[0].settings,{backgroundMode:'detailed'});
  assert.deepEqual(actual.pages[0].snapshot,{scenario:'Original scenario',settings:{colorMode:'monochrome'}});
  assert.equal(actual.approval,null,'the obsolete approval must not be exposed as current');
  await assert.rejects(store.assertApproved(project.id),{code:'APPROVAL_REQUIRED'});
  assert.equal(JSON.parse(await readFile(path,'utf8')).pages[0].settings.stage3D,true,'reading must not write to the source project');
});

function response(project,counts) {
  const plan=outline(project,counts);
  plan.outline.panelDecisions=plan.outline.pages.filter((_,i)=>inputPages(project)[i].panelCount==='auto')
    .map(({pageId,panelCountReason,panelCount})=>({pageId,panelCountReason,panelCount}));
  return plan;
}
test('new OpenAI book allocates beats before counts, preserving explicit four and a one-scene cover', async () => {
  const {store,project}=await book();
  assert.deepEqual(project.pages.map(p=>p.panelCount), [null,null,null,null]);
  const base={projectId:project.id};
  await store.updatePage({...base,pageId:project.pages[1].id,expectedRevision:1,idempotencyKey:'four',panelCount:4});
  await store.updatePage({...base,pageId:project.pages[3].id,expectedRevision:2,idempotencyKey:'cover',kind:'illustration',panelCount:1});
  const draft=await store.get(project.id);
  assert.deepEqual(inputPages(draft).map(p=>p.panelCount), ['auto',4,'auto',1]);
  const schema=bookOutlineResponseFormat(draft).json_schema.schema.properties.outline;
  assert.deepEqual(schema.required.slice(-2),['pages','panelDecisions']);
  assert.ok(schema.properties.panelDecisions.items.required.includes('panelCount'));
  assert.equal(schema.properties.pages.items.properties.panelCount,undefined);
  const proposed=response(draft,[1,4,8,1]);
  for(const counts of [[0,4,8,1],[1,3,8,1],[1,4,9,1],[1,4,8,2]]){
    assert.throws(()=>parseBookOutline(JSON.stringify(response(draft,counts)),draft),{code:'PLAN_INVALID'});
  }
  delete proposed.outline.panelDecisions[0].panelCountReason;
  assert.throws(()=>parseBookOutline(JSON.stringify(proposed),draft),{code:'PLAN_INVALID'});
  const reordered=response(draft,[1,4,8,1]);reordered.outline.panelDecisions.reverse();
  assert.throws(()=>parseBookOutline(JSON.stringify(reordered),draft),{code:'PLAN_INVALID'});
  const plan=parseBookOutline(JSON.stringify(response(draft,[1,4,8,1])),draft);
  await store.setPlan({...base,expectedRevision:3,idempotencyKey:'generated',...plan},{generated:true});
  const saved=await store.get(project.id);
  assert.deepEqual(saved.pages.map(p=>p.panelCount),[1,4,8,1]);
  assert.deepEqual(inputPages(saved).map(p=>p.panelCount),['auto',4,'auto',1]);
  const repeated=parseBookOutline(JSON.stringify(response(saved,[4,4,4,1])),saved);
  assert.equal(repeated.outline.pages[0].panelCount,4);
});
test('supplied numbered scripts and explicit counts survive subsequent planning and approval',async()=>{
  const {store,project}=await book(2);
  const base={projectId:project.id}, [a,b]=project.pages;
  const pages=[{pageId:a.id,scenario:'[1コマ目]\nA\n[2コマ目]\nB'}, {pageId:b.id,panelCount:4,scenario:'Original four-panel script'}];
  await store.setPlan({...base,expectedRevision:1,idempotencyKey:'import',outline:'Original outline',detail:{pages}});
  const saved=await store.get(project.id);
  assert.deepEqual(saved.pages.map(p=>p.panelCount),[2,4]);
  assert.deepEqual(saved.plan.detail.pages,pages);
  assert.deepEqual(inputPages(saved).map(p=>p.panelCount),[2,4]);
  await store.requestApproval({...base,expectedRevision:2,idempotencyKey:'approved',action:'record_user_response',planRevision:saved.plan.revision,planHash:approvalHash(saved),decision:'approve',userResponse:'Approved fixture'});
  await assert.rejects(store.setPlan({...base,expectedRevision:3,idempotencyKey:'bad',...outline(saved,[3,4])},{generated:true}),{code:'PLAN_INVALID'});
  assert.deepEqual((await store.assertApproved(project.id)).plan.detail.pages,pages);
});
test('legacy fixed counts survive and new Gemini books can choose 1–8 panels',async()=>{
  for(const engine of ['openai','gemini']){
    const {project}=await book(1,engine);
    assert.deepEqual(project.pages.map(p=>p.panelCount),[4]);
  }
  const {project: gemini} = await book(2, 'gemini');
  assert.deepEqual(gemini.pages.map(p => p.panelCount), [null,null]);
  assert.deepEqual(inputPages(gemini).map(p => p.panelCount), ['auto','auto']);
  assert.equal(bookOutlineResponseFormat(gemini, 'gemini'), 'json_object');
  const parsed = parseBookOutline(JSON.stringify(response(gemini,[1,8])), gemini);
  assert.deepEqual(parsed.outline.pages.map(page => page.panelCount), [1,8]);
  const {project}=await book(2);
  const legacy={...project,pages:project.pages.map(({panelCountMode,...page})=>({...page,panelCount:4}))};
  assert.deepEqual(inputPages(legacy).map(p=>p.panelCount),[4,4]);
  assert.equal(bookOutlineResponseFormat(legacy).json_schema.schema.properties.outline.properties.pages.items.properties.panelCount,undefined);
});

test('both providers pause unresolved book page generation until the outline is complete',()=>{
  const page={id:'p1',kind:'comic',settings:{},panelCountMode:'auto',panelCount:null};
  const job={operation:'scenario',projectId:'book',pageId:'p1',project:{settings:{},pages:[page,{...page,id:'p2'}]}};
  const state=engine=>({settings:{engine},bookPageContext:{projectId:'book',pageId:'p1',kind:'comic',panelCount:null,presentation:{},appliedSettings:resolvePageSettings(job.project.settings,page.settings),appliedEngine:engine,assetSignature:[]}});
  assert.throws(()=>assertAppliedMcpPage(job,state('gemini')),error=>error.code==='PANEL_COUNT_PENDING');
  assert.throws(()=>assertAppliedMcpPage(job,state('openai')),{code:'PANEL_COUNT_PENDING'});
  assert.doesNotThrow(()=>assertAppliedMcpPage({...job,operation:'recognition'},state('openai')));
});

test('a supplied panel sequence survives outline expansion with its original text and layout',async()=>{
  const {store,project}=await book(2);
  const base={projectId:project.id};
  const scripts=project.pages.map(page=>({pageId:page.id,scenario:'[1コマ目]\n無言。\n[2コマ目]\n同じ場面の余韻。',panelCount:2}));
  const pageBeats=project.pages.map(page=>({pageId:page.id,beat:'静かな対面',direction:'手の動き'}));
  await store.setPlan({...base,expectedRevision:1,idempotencyKey:'import',outline:{pages:pageBeats},detail:{pages:scripts},castBible:'A short-haired station keeper in a blue work coat.'});
  const saved=await store.get(project.id);
  const result=await buildBookDetail(saved,()=>{throw Error('Supplied pages must not call the generator')});
  assert.deepEqual(result.detail.pages.map(p=>p.scenario),scripts.map(p=>p.scenario));
  await store.updatePage({...base,pageId:saved.pages[0].id,expectedRevision:saved.revision,idempotencyKey:'back-to-auto',panelCount:'auto'});
  const reset=await store.get(project.id);
  assert.deepEqual(inputPages(reset).map(p=>p.panelCount),['auto',2]);
  assert.equal(reset.pages[0].suppliedScript,undefined);
  await assert.rejects(buildBookDetail(reset,()=>{throw Error('Unresolved page reached the generator')}),{code:'PANEL_COUNT_PENDING'});
});
