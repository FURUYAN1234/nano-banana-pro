import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {encode} from 'fast-png';
import {ProjectStore,approvalHash} from '../src/store.mjs';
import {JobQueue} from '../src/jobs.mjs';
import {readMcpSaveStatus} from '../src/save-status.mjs';
import {exportCompletedPage,migrateLegacyExports,readPortableProject,readSavedPageVersion,reexportAcceptedPages} from '../src/exports.mjs';
import {createMangaPrevizRecord} from '../../src/lib/manga-previz-export.js';

const toUrl=bytes=>'data:image/png;base64,'+Buffer.from(bytes).toString('base64');
const fixturePng=(width,height,tone)=>Buffer.from(encode({width,height,data:new Uint8Array(width*height*4).fill(tone)}));
const pageImage=toUrl(fixturePng(4,4,255)),png=fixturePng(12,22,240);
const room={id:'奥の部屋',anchors:[{name:'棚',center:[0,1,0],size:[3,2,1]}]};
const shots=[1,2].map(num=>({num,view:{room:room.id,from:[num,2,4],at:[0,1,0],hfov:65,rollDeg:8}}));
const frames=shots.map(({num})=>({num,x:0,y:(num-1)*12,width:12,height:10}));
const stage={role:'background_3d_reference',dataUrl:toUrl(png),previz:createMangaPrevizRecord({rooms:[room],shots}, {
 dataUrl:toUrl(png),room:room.id,panels:[1,2],frames,width:12,height:22,
})};

test('MCP checkpoints archive only submitted previz, with reusable geometry and independently verified history',async t=>{
 const root=await fs.mkdtemp(path.join(process.env.MANGA_MCP_TEST_ROOT??tmpdir(),'manga-previz-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const store=await new ProjectStore(path.join(root,'workspace')).init();
 const downloadsDirectory=path.join(root,'Downloads');
 await fs.mkdir(downloadsDirectory);
 const jobs=await new JobQueue(store,{downloadsDirectory}).init();
 await jobs.connect('browser',['image','edit_state']);
 let project=await store.create({name:'Fixture',totalPages:1},'previz-project');
 const pageId=project.pages[0].id,scenario='APPROVED SCRIPT CONTENT';
 await store.setPlan({projectId:project.id,expectedRevision:project.revision,idempotencyKey:'previz-plan',outline:'Fixture',detail:{pages:[{pageId,scenario}]}});
 project=await store.get(project.id);
 await store.requestApproval({projectId:project.id,expectedRevision:project.revision,idempotencyKey:'previz-approval',
  action:'record_user_response',decision:'approve',userResponse:'Fixture approval',planHash:approvalHash(project),planRevision:project.plan.revision});
 project=await store.get(project.id);
 const submit=async(operation,key,input)=>{
  await jobs.submit({projectId:project.id,pageId,expectedRevision:project.revision,operation,idempotencyKey:key,input});
  return (await jobs.next('browser')).job;
 };
 const save=async(job,metadata,snapshot,image=pageImage)=>{
  const payload={jobId:job.id,attemptId:job.attemptId,pageId,dataUrl:image,metadata,snapshot};
  await jobs.start('browser',payload);
  const receipt=await jobs.checkpointPage('browser',payload);
  await jobs.complete('browser',{jobId:job.id,attemptId:job.attemptId,success:true,snapshot});
  project=await store.get(project.id);
  return receipt;
 };
 const metadata={scenario,finalPrompt:'Retained page',inputImages:[{...stage,previz:{...stage.previz,script:scenario,glb:'raw model data'} }]};
 const unused=await exportCompletedPage(store,project,project.pages[0],{dataUrl:pageImage,metadata:{scenario,inputImages:[]}},
  {attemptId:'unused',downloadsDirectory});
 assert.equal(unused.previz,undefined);
 await assert.rejects(fs.stat(path.join(unused.directory,'プレビズ')),{code:'ENOENT'});

 const first=await submit('image','image-with-previz',{});
 const firstReceipt=await save(first,metadata,{scenario,generatedImage:pageImage,generationHistory:[{img:pageImage,selected:true,metadataContext:metadata}]});
 assert.deepEqual(await fs.readFile(path.join(firstReceipt.directory,firstReceipt.previz.pngRelativePath)),png);
 assert.equal(path.basename(firstReceipt.previz.pngRelativePath),path.basename(firstReceipt.pngPath));
 const cameraFile=path.join(firstReceipt.directory,firstReceipt.previz.jsonRelativePath);
 const savedCamera=await fs.readFile(cameraFile);
 const camera=JSON.parse(savedCamera);
 assert.deepEqual(camera.roomLayout,room);
 assert.deepEqual(camera.panels.map(panel=>panel.roomView),shots.map(shot=>shot.view));
 assert.equal(camera.image.sha256,firstReceipt.previz.pngSha256);
 assert.doesNotMatch(savedCamera.toString(),/APPROVED SCRIPT CONTENT|raw model data|data:image/);
 const sidecar=JSON.parse(await fs.readFile(firstReceipt.jsonPath,'utf8'));
 assert.equal(sidecar.metadata.inputImages[0].previz,undefined);
 assert.equal(sidecar.metadata.inputImages[0].dataUrl,undefined);
 assert.deepEqual(sidecar.previz,firstReceipt.previz);

 const repairedImage=toUrl(fixturePng(4,4,170));
 const repairMetadata={scenario,inputImages:[{role:'repair_source',dataUrl:pageImage}]};
 const repaired=await submit('image','image-repaired',{});
 const patched=await save(repaired,repairMetadata,{scenario,generatedImage:repairedImage,generationHistory:[
  {img:pageImage,metadataContext:metadata},{img:repairedImage,selected:true,metadataContext:repairMetadata},
 ]},repairedImage);
 assert.equal(patched.previz.pngSha256,firstReceipt.previz.pngSha256);
 assert.notEqual(patched.previz.pngRelativePath,firstReceipt.previz.pngRelativePath);
 const repairedBeforeRestore=await readSavedPageVersion(store,project,pageId,repaired.attemptId,{downloadsDirectory});
 assert.equal(repairedBeforeRestore.previz.jsonSha256,firstReceipt.previz.jsonSha256);

 const history=await submit('edit_state','restore-previz',{action:'history_select',value:'saved_export',historyId:first.attemptId});
 const previous=history.input.savedVersion;
 const reverted=await save(history,previous.metadata,{scenario,generatedImage:previous.image,
  generationHistory:[{img:previous.image,selected:true,metadataContext:previous.metadata}]},previous.image);
 assert.equal(reverted.previz.pngSha256,firstReceipt.previz.pngSha256);
 assert.deepEqual(await fs.readFile(path.join(reverted.directory,reverted.previz.jsonRelativePath)),savedCamera);
 const status=await readMcpSaveStatus(store,project,{jobs,downloadsDirectory});
 assert.equal(status.verification.status,'verified');
 assert.equal(status.previz.pages[0].status,'verified');
 const copied=await readPortableProject(store,reverted.manifestPath);
 assert.equal(copied.id,project.id);
 const migrationDir=path.join(root,'Migration');
 await fs.mkdir(migrationDir);
 const migrated=await migrateLegacyExports(store,project,{sourceDirectory:reverted.directory,downloadsDirectory:migrationDir,dryRun:false});
 assert.ok(migrated.results.some(item=>item.previz?.pngSha256===firstReceipt.previz.pngSha256));
 const canonicalDir=path.join(root,'Canonical');
 await fs.mkdir(canonicalDir);
 const canonical=await reexportAcceptedPages(store,project,{downloadsDirectory:canonicalDir,dryRun:false});
 assert.deepEqual(await fs.readFile(path.join(canonical.results[0].directory,canonical.results[0].previz.jsonRelativePath)),savedCamera);

 const verifyActive=()=>readSavedPageVersion(store,project,pageId,history.attemptId,{downloadsDirectory});
 const activePng=path.join(reverted.directory,reverted.previz.pngRelativePath);
 await fs.writeFile(activePng,fixturePng(12,22,128));
 await assert.rejects(verifyActive(),{code:'EXPORTED_PREVIZ_CHANGED'});
 await fs.writeFile(activePng,png);
 const activeReceipt=await fs.readFile(reverted.jsonPath);
 const forged=JSON.parse(activeReceipt);
 forged.previz.pngRelativePath='../unrelated.png';
 await fs.writeFile(reverted.jsonPath,JSON.stringify(forged));
 await assert.rejects(verifyActive(),{code:'EXPORTED_PREVIZ_CHANGED'});
 await fs.writeFile(reverted.jsonPath,activeReceipt);
 const activeCamera=path.join(reverted.directory,reverted.previz.jsonRelativePath);
 await fs.writeFile(activeCamera,Buffer.concat([savedCamera,Buffer.from(' ')]));
 assert.equal((await readMcpSaveStatus(store,project,{jobs,downloadsDirectory})).verification.status,'failed');
 await assert.rejects(verifyActive(),{code:'EXPORTED_PREVIZ_CHANGED'});
 await assert.rejects(readPortableProject(store,reverted.manifestPath),{code:'EXPORTED_PREVIZ_CHANGED'});
});
