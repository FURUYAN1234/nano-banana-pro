import assert from 'node:assert/strict';
import test from 'node:test';
import {createServer} from 'vite';
import fs from 'node:fs/promises';
const server=await createServer({appType:'custom',logLevel:'silent',server:{middlewareMode:true}});
try {
 const m=await server.ssrLoadModule('/src/lib/experimental-manga.js');
 const {applyPageComposition}=await server.ssrLoadModule('/src/lib/manga-page-composition.js');
 const fixture=JSON.parse(await fs.readFile(new URL('./fixtures/experimental-news-budget.json',import.meta.url),'utf8'));
 const input={...fixture,enabled:true,colorMode:'monochrome',providerFamily:'chatgpt',showWatermarks:true,mosaicCopyrightedCharacters:true,promptMaxChars:28880};
 const source=m.readExperimentalSource(input);
 const makePlan=()=>applyPageComposition({count:source.panels.length,layout:'free',reason:'元の演出を保持する回帰',panels:source.panels.map(p=>({sourcePanel:p.id,kind:'anchor',camera:p.camera,action:p.text.match(/^状況:\s*(.+)$/m)[1],dialogueIds:p.dialogueIds,breakout:null}))},source);
 test('six mixed-media monochrome scenes preserve source acting within reference-reserved budget',async()=>{
  const plan=makePlan();let calls=0;
  const prepared=await m.prepareExperimentalManga(input,async()=>{calls++;return JSON.stringify(plan);});
  assert.equal(calls,1);assert.ok(prepared.prompt.length<=28880);
  for(const p of plan.panels){assert.ok(prepared.prompt.includes(p.camera));assert.ok(prepared.prompt.includes(p.action));}
  for(const d of source.dialogue)assert.ok(prepared.prompt.includes(JSON.stringify(d.text)));
  assert.deepEqual(prepared.plan.composition,source.composition);
  assert.match(prepared.prompt,/SHARED FRAME MEDIUM RECIPE GEKIGA:.*narrow eye openings/);assert.match(prepared.prompt,/PANEL EDGE CONTINUITY LOCK/);
 });
 test('rewritten planner staging fits without requiring exact source paragraph duplication',async()=>{
  const plan=makePlan();
  for(const p of plan.panels)p.action=p.action.replace('。','。'+p.camera);
  const authoredCompilerPhrase='Physical shots retain recognizable setting anchors and depth; scripted abstract beats may omit scenery, never story evidence. Simplify nonessential detail; keep focal actions and required reactions readable.';
  plan.panels[0].action+=authoredCompilerPhrase;
  const prepared=await m.prepareExperimentalManga(input,async()=>JSON.stringify(plan));
  assert.ok(prepared.prompt.length<=28880);
  for(const p of plan.panels)assert.ok(prepared.prompt.includes(p.camera));
  assert.ok(!prepared.prompt.includes(authoredCompilerPhrase),'planner-only paraphrase must not become authored truth');
  for(const original of source.panels)assert.ok(prepared.prompt.includes(original.text.match(/^状況:\s*(.+)$/m)[1]));
  for(const d of source.dialogue)assert.ok(prepared.prompt.includes(JSON.stringify(d.text)));
 });
 test('color overflow compacts compiler text without clipping physical shots or panel content',async()=>{
  const color={...input,colorMode:'color',imageReferenceCount:4,hasCharacterReferences:true};
  const colorSource=m.readExperimentalSource(color);
  const plan=makePlan();
  const normal=m.buildExperimentalImagePrompt(plan,colorSource,{...color,promptMaxChars:32000});
  const cap=normal.length-520;
  const prepared=await m.prepareExperimentalManga({...color,promptMaxChars:cap},async()=>JSON.stringify(plan));
  const multipart=prepared.prompt.replace(/\r\n|\r|\n/g,'\r\n');
  assert.ok(multipart.length<=cap);
  assert.match(prepared.prompt,/仰俯角=下面\/上面/);
  assert.match(prepared.prompt,/局所|輪郭だけにブラー/);
  assert.deepEqual(prepared.plan.composition,colorSource.composition);
  for(const p of plan.panels){assert.ok(prepared.prompt.includes(p.camera));assert.ok(prepared.prompt.includes(p.action));}
  for(const d of colorSource.dialogue)assert.ok(prepared.prompt.includes(JSON.stringify(d.text)));
 });
 test('Gemini book pages keep long authored text and folio directions without the OpenAI default cap',async()=>{
  const extra='夕暮れの窓の向こうを描く独立した追加指定。'.repeat(2000);
  const long={...input,promptMaxChars:undefined,colorMode:'color',providerFamily:'gemini',
   scenario:input.scenario.replace(/^状況:/m,'状況: '+extra),
   bookPresentation:{presentation:{},pageIndex:0,pageNumber:true,displayPageNumber:1,showTitle:true}};
  const longSource=m.readExperimentalSource(long);
  const plan=applyPageComposition({...makePlan(),panels:longSource.panels.map(p=>({sourcePanel:p.id,kind:'anchor',camera:p.camera,action:p.text.match(/^状況:\s*(.+)$/m)[1],dialogueIds:p.dialogueIds,breakout:null}))},longSource);
  const prepared=await m.prepareExperimentalManga(long,async()=>JSON.stringify(plan));
  assert.ok(prepared.prompt.length>32000);
  assert.ok(prepared.prompt.includes(extra));
  for(const p of plan.panels)assert.ok(prepared.prompt.includes(p.camera));
  for(const d of longSource.dialogue)assert.ok(prepared.prompt.includes(JSON.stringify(d.text)));
  await assert.rejects(m.prepareExperimentalManga({...long,promptMaxChars:32000},async()=>JSON.stringify(plan)), {code:'IMAGE_PROMPT_BUDGET'});
 });
 test('unshareable authored overflow still rejects without clipping or paid replanning',async()=>{
  const extra='独立した追加指定。'.repeat(4000);
  const oversized={...input,scenario:input.scenario.replace(/^状況:/m,'状況: '+extra)};
  const oversizedSource=m.readExperimentalSource(oversized);
  const plan=applyPageComposition({...makePlan(),panels:oversizedSource.panels.map(p=>({sourcePanel:p.id,kind:'anchor',camera:p.camera,action:p.text.match(/^状況:\s*(.+)$/m)[1],dialogueIds:p.dialogueIds,breakout:null}))},oversizedSource);let calls=0;
  await assert.rejects(m.prepareExperimentalManga(oversized,async()=>{calls++;return JSON.stringify(plan);}),error=>{
   assert.equal(error.code,'IMAGE_PROMPT_BUDGET');assert.ok(error.diagnosticContext.finalPrompt.includes(extra));
   assert.equal(error.diagnosticContext.scenario,oversized.scenario);return true;
  });
  assert.equal(calls,1);
 });
}finally{await server.close();}
