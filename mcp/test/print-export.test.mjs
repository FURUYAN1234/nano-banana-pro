import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {addPreciseInk} from '../../src/lib/precise-ink.js';
import path from 'node:path';
import os from 'node:os';
import {encode} from 'fast-png';
import {ProjectStore} from '../src/store.mjs';
import {JobQueue} from '../src/jobs.mjs';
import {PrintService,printService} from '../src/print-export.mjs';
import {startBridge} from '../src/bridge.mjs';
import {createLocalLayeredOutput} from '../../src/lib/local-layered-output.js';
import {printResultMessage} from '../../src/lib/manual-print.js';

async function setup(t){
  const root=await fs.mkdtemp(path.join(process.env.MANGA_MCP_TEST_ROOT||os.tmpdir(),'print-test-'));
  if(!process.env.MANGA_PRINT_KEEP)t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const store=await new ProjectStore(path.join(root,'work')).init();
  const jobs=await new JobQueue(store,{downloadsDirectory:root}).init();
  const data=new Uint8Array(320*480*4).fill(255);
  for(let j=144;j<191;j++)for(let i=122;i<125;i++)data.fill(0,4*(320*j+i),4*(320*j+i)+3);
  const png=Buffer.from(encode({width:320,height:480,data,channels:4}));
  const image=await store.assets.putDataUrl('data:image/png;base64,'+png.toString('base64'));
  const projectId=randomUUID();
  const adopted={id:'page',revision:1,snapshot:{accepted:true,generatedImage:image}};
  const project={id:projectId,pages:[adopted]};
  const save=()=>store.projectPath(projectId).then(file=>store.atomic(file,project));
  await save();
  return {store,jobs,png,root,projectId,adopted,save};
}

test('manual CLIP matches the original lettering, excluding new and non-erased captions',async t=>{
  const {store,jobs,projectId}=await setup(t);
  const svc=new PrintService(store,jobs);
  const row={x:.25,y:.25,w:.5,h:.42,text:'変更後',original:'変更前',size:32,confirmed:true};
  const dialogue=[row,{...row,newText:true},{...row,erase:false}];
  const options={mode:'editable',font:'游明朝',formats:['clip'],keepGlyphs:true};
  const {planId}=await svc.plan({projectId,pages:[{id:'page',dialogue,checked:true}],options});
  const [page]=svc.plans.get(planId).plan.pages;
  assert.deepEqual(page.lettering,[{text:'変更前'}]);
  assert.deepEqual(page.texts.with.map(r=>r.text),['変更後','変更後','変更後']);
});

test('panel print plans report the layer counts and reject mismatched or empty regions before publishing',async t=>{
  const {store,jobs,projectId}=await setup(t);
  const svc=new PrintService(store,jobs);
  const regions=[{x:0,y:0,width:320,height:240},{x:0,y:240,width:320,height:240}];
  const plan=(changes={},formats=['svg'])=>svc.plan({projectId,pages:[{id:'page',panelFolders:{
    width:320,height:480,regions,shared:[],...changes}}],options:{formats}});
  await assert.rejects(plan({width:319}),{code:'PRINT_PANEL'});
  await assert.rejects(plan({regions:[regions[0],regions[0]]}),{code:'PRINT_PANEL'});
  assert.equal(svc.plans.size,0);
  assert.deepEqual((await plan()).pages[0].panelFolders,{count:2,shared:0});
  assert.equal((await plan({width:319},['png'])).pages[0].panelFolders,undefined);
});

test('CLIP completion reports actual editable lines, including zero and partial separation',async t=>{
  const {store,jobs,projectId}=await setup(t);
  const svc=new PrintService(store,jobs,async(_,paths)=>{
    await fs.copyFile(...paths);
    return {nativeTexts:0};
  });
  const plan=await svc.plan({projectId,pages:[{id:'page',dialogue:[{text:'来た！'}]}],options:{formats:['clip']}});
  const job=await svc.start({...plan,requestId:randomUUID()});
  await svc.tail;
  const {result,state}=jobs.get(job.id);
  assert.equal(state,'completed');
  assert.deepEqual(result.files[0].lettering,{matched:0,total:1});
  assert.match(printResultMessage(result),/0件.*1件.*原画/);
  const message=matched=>printResultMessage({directory:'dir',files:[{lettering:{matched,total:7}}]});
  assert.match(message(6),/6件.*1件.*原画/);
  assert.match(message(7),/7件.*保存先/);
  assert.doesNotMatch(message(7),/原画/);
  assert.equal(printResultMessage({directory:'dir',files:[]}), '保存先　dir');
});

test('print journal isolates stale plans, idempotency, cancellation, resume and external edits',async t=>{
  const {store,jobs,projectId,adopted,save}=await setup(t);
  let calls=0;
  const svc=new PrintService(store,jobs,async(_,paths)=>{
    calls++;
    if(calls===2)throw Error('injected write failure');
    await fs.copyFile(...paths);
  });
  const input={projectId,pages:[{id:'page'}],options:{formats:['clip','psd']}};
  const plan=await svc.plan(input);
  const request={...plan,requestId:randomUUID()};
  const job=await svc.start(request);
  await svc.tail;
  assert.equal(jobs.get(job.id).state,'failed');
  assert.equal((await svc.start(request)).id,job.id);
  const resume={jobId:job.id,fingerprint:plan.fingerprint};
  await svc.resume(resume);
  await svc.tail;
  const done=jobs.get(job.id);
  assert.equal(done.state,'completed');
  assert.equal(calls,3);
  const first=path.join(done.result.directory,done.result.files[0].path);
  await fs.writeFile(first,'external changes');
  await svc.resume(resume);
  assert.equal(await fs.readFile(first,'utf8'),'external changes');
  const next=await svc.start({...request,requestId:randomUUID()});
  await jobs.cancel(next.id);
  await svc.tail;
  assert.equal(jobs.get(next.id).state,'cancelled');
  adopted.revision++; await save();
  await assert.rejects(svc.start({...request,requestId:randomUUID()}),{code:'PRINT_STALE'});
  await assert.rejects(svc.resume({...resume,jobId:next.id}),{code:'PRINT_STALE'});
  await assert.rejects(svc.plan({...input,pages:[{id:'wrong'}]}),{code:'PRINT_ADOPTION'});
});

async function twoPages(store) {
  const project=await store.create({name:'Book proof',totalPages:2},randomUUID());
  for(const page of project.pages){
    const data=new Uint8Array(320*480*4).fill(255);
    for(let y=30;y<450;y++)for(let x=20;x<300;x++)
      if(x<22||x>=298||y<32||y>=448||(x>=50&&x<50+page.index*20&&y>=150&&y<178))
        data.fill(0,4*(320*y+x),4*(320*y+x)+3);
    const png=Buffer.from(encode({width:320,height:480,data,channels:4}));
    const image=await store.assets.putDataUrl('data:image/png;base64,'+png.toString('base64'));
    page.snapshot={accepted:true,generatedImage:image};
  }
  // Persist out of order to verify the export follows the reading order.
  const save=()=>store.projectPath(project.id).then(file=>store.atomic(file,{...project,pages:[...project.pages].reverse()}));
  await save();
  return {project,save};
}

test('all means an ordered complete book, never a subset or stale order',async t=>{
  const {store,jobs}=await setup(t);
  const {project,save}=await twoPages(store);
  const svc=new PrintService(store,jobs);
  const args={projectId:project.id,pages:'all'};
  const plan=await svc.plan(args);
  assert.equal(plan.book,true);
  assert.deepEqual(plan.formats,['png','tif','svg','psd','clip']);
  const one=await svc.plan({projectId:project.id,pages:[{id:project.pages[0].id}]});
  assert.equal(one.book,false);
  assert.deepEqual(one.formats,plan.formats);
  const award=await svc.plan({projectId:project.id,pages:project.pages.map(p=>({id:p.id,checked:true,panelConfirmed:true,stretchApproved:true})),options:{profile:'shincomi'}});
  assert.deepEqual(award.formats,['psd','tif']);
  assert.equal(award.book,false);
  assert.deepEqual(plan.pages.map(p=>p.id),project.pages.map(p=>p.id));
  assert.equal((await svc.plan({...args,options:{formats:['psd']}})).book,false);
  const {pages}=await svc.inspect(args);
  assert.deepEqual(pages[1].proposal,{panelFrame:{x:20,y:30,w:280,h:420},strokePx:2});
  project.pages[1].snapshot.accepted=false;
  await save();
  await assert.rejects(svc.plan(args),{code:'PRINT_ADOPTION'});
  assert.equal((await svc.inspect(args)).pages[1].error,'PRINT_ADOPTION');
  project.pages[1].snapshot.accepted=true;
  project.pages[1].index=1;
  await save();
  await assert.rejects(svc.plan(args),{code:'PRINT_ORDER'});
  project.pages[0].index=2;
  await save();
  await assert.rejects(svc.start({...plan,requestId:randomUUID()}),{code:'PRINT_STALE'});
});

test('book production skill through real MCP stdio saves the whole book and publisher editions', {
  skip:process.env.MANGA_PRINT_REAL!=='1',timeout:600000,
},async t=>{
  const {store,root}=await setup(t);
  const {project}=await twoPages(store);
  const projectId=project.id;
  const transport=new StdioClientTransport({command:process.execPath,
    args:[fileURLToPath(new URL('../src/server.mjs',import.meta.url)),'--workspace',store.root,'--downloads',root],
    env:Object.fromEntries(['LOCALAPPDATA','TEMP','TMP','SystemRoot','USERPROFILE','PATH']
      .filter(k=>process.env[k]).map(k=>[k,process.env[k]])),stderr:'pipe'});
  const client=new Client({name:'book-export-test',version:'1'});
  await client.connect(transport);
  t.after(()=>client.close());
  async function call(name,args={}){
    const answer=await client.callTool({name,arguments:args});
    assert.ok(!answer.isError,JSON.stringify(answer.structuredContent?.error));
    return answer.structuredContent;
  }
  const tools=(await client.listTools()).tools.map(t=>t.name);
  for(const name of ['inspect_print_pages','plan_print_export','start_print_export','resume_print_export'])
    assert.ok(tools.includes(name));
  const skill=await client.readResource({uri:'manga://skills/book-production'});
  assert.match(skill.contents[0].text,/plan_print_export/);
  const caps=await call('manga_capabilities');
  assert.ok(caps.printExport.profiles.find(p=>p.id==='shogakukan-a'));
  const {pages}=await call('inspect_print_pages',{projectId});
  assert.deepEqual(pages.map(p=>p.id),project.pages.map(p=>p.id));
  const sources=pages.map(({id,sha256,proposal})=>({id,sha256,...proposal,panelConfirmed:true}));
  const solo=await call('plan_print_export',{projectId,pages:[{id:pages[0].id,sha256:pages[0].sha256}]});
  assert.deepEqual(solo.formats,['png','tif','svg','psd','clip']);
  assert.equal(solo.book,false);
  const soloArgs={planId:solo.planId,fingerprint:solo.fingerprint,requestId:randomUUID()};
  let single=await call('start_print_export',soloArgs);
  console.log('Single job',single.id,root);
  while(['running','cancelling'].includes(single.state)){
    await new Promise(resolve=>setTimeout(resolve,400));
    single=await call('manga_job_get',{jobId:single.id});
  }
  assert.equal(single.state,'completed',JSON.stringify(single.error));
  assert.equal(single.result.files.length,5);
  for(const format of solo.formats){
    const name='with-'+format+'/page0001.'+format;
    const file=single.result.files.find(f=>f.path===name);
    assert.ok(file);
    const bytes=await fs.readFile(path.join(single.result.directory,name));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),file.sha256);
  }
  console.log('Single verified',single.result.directory,5);
  if(process.env.MANGA_PRINT_LARGE==='1'){
    const blocked=await client.callTool({name:'plan_print_export',arguments:{
      projectId,pages:sources,options:{profile:'a4',formats:['png','tif']},
    }});
    assert.ok(blocked.isError);
    assert.equal(blocked.structuredContent.error.code,'PRINT_STRETCH');
  }
  for(const edition of [{pages:'all'},...(process.env.MANGA_PRINT_LARGE==='1'?[{
    pages:sources,options:{profile:'shogakukan-a',book:true,color:'mono',formats:['clip','psd','tif','png','svg']},
  },{
    // The test art has a 280x420 panel frame. A4 uses 150x220 mm, not 180x270.
    pages:sources.map(page=>({...page,stretchApproved:true})),options:{profile:'a4',book:true,color:'mono',formats:['clip','tif','png']},
  }]:[])]){
    const plan=await call('plan_print_export',{projectId,...edition});
    assert.deepEqual(plan.pages.map(p=>p.sha256),pages.map(p=>p.sha256));
    assert.equal(plan.logicalCount,2);
    assert.equal(plan.book,true);
    if(plan.profile==='a4')for(const page of plan.pages){
      assert.equal(page.width,4961);
      assert.equal(page.height,7016);
      assert.ok(Math.abs(page.alignment.stretch-2.26092)<.0001);
    }
    const args={planId:plan.planId,fingerprint:plan.fingerprint,requestId:randomUUID()};
    let job=await call('start_print_export',args);
    console.log('Book job',job.id,plan.profile,root);
  // Poll using the same job ID throughout, including final readback.
    while(['running','cancelling'].includes(job.state)){
      await new Promise(resolve=>setTimeout(resolve,400));
      job=await call('manga_job_get',{jobId:job.id});
    }
    assert.equal(job.state,'completed',JSON.stringify(job.error));
    assert.equal((await call('start_print_export',args)).id,job.id);
    assert.equal(job.result.files.length,plan.formats.length*2+1);
    for(const name of ['with-clip/page0001.clip','with-clip/page0002.clip','with-clip/book.cmc'])
      assert.ok(job.result.files.some(f=>f.path===name));
    for(const file of job.result.files){
      const bytes=await fs.readFile(path.join(job.result.directory,file.path));
      assert.equal(createHash('sha256').update(bytes).digest('hex'),file.sha256);
    }
    console.log('Book verified',job.result.directory,job.result.files.length);
  }
});

test('Windows manual session exports files and EX book from local images', {skip:process.env.MANGA_PRINT_REAL!=='1',timeout:360000}, async t=>{
  const {store,jobs,png,root}=await setup(t);
  const serviceToken=randomUUID();
  const bridge=await startBridge({store,jobs,appRoot:'.',distDirectory:'dist',port:0,mcpHttp:{token:serviceToken}});
  t.after(()=>bridge.close());
  const {url}=await (await fetch(bridge.origin+'/service/manual-page',{method:'POST',headers:{Authorization:'Bearer '+serviceToken}})).json();
  const browser={crypto:globalThis.crypto,location:new URL(url),history:{replaceState(){}},fetch:(s,o)=>fetch(bridge.origin+s,{...o,headers:{...o.headers,Origin:bridge.origin}})};
  const out=createLocalLayeredOutput(browser);
  const call=(action,arg)=>out.print(action,arg,AbortSignal.timeout(180000));
  const {fonts}=await call('fonts');
  assert.ok(fonts.includes('游明朝'));
  const source=await call('source',new Blob([png],{type:'image/png'}));
  const row={x:.25,y:.25,w:.5,h:.42,text:'試験',original:'試験',size:32,confirmed:true};
  const pages=['first','next'].map(id=>({...source,id,dialogue:[row],checked:true}));
  const options={mode:'editable',font:'游明朝',formats:['clip','psd','tif'],variant:'both',book:true,keepGlyphs:true};
  const plan=await call('plan',{pages,options});
  const job=await call('start',{...plan,requestId:randomUUID()});
  await printService(store,jobs).tail;
  const done=await call('status',{jobId:job.id});
  assert.equal(done.state,'completed',JSON.stringify(done.error));
  assert.equal(done.result.files.length,14);
  console.log(root,done.result.directory,done.result.files.length);
  for(const file of done.result.files) {
    const bytes=await fs.readFile(path.join(done.result.directory,file.path));
    if(file.path.startsWith('without-'))assert.ok(!bytes.includes(Buffer.from('試験')));
  }
  if(process.env.MANGA_PRINT_INK) {
    const input=await fs.readFile(process.env.MANGA_PRINT_INK);
    const ink=await call('ink',new Blob([input],{type:'application/vnd.furu.clip-layers'}));
    assert.ok(ink.paths.length>0);
    const {width:w,height:h}=ink;
    const base=new Blob(['<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'">',
      '<g id="art-raster" inkscape:groupmode="layer"><image xlink:href="data:image/png;base64,'+png.toString('base64')+'"/></g>',
      '<g id="art-vector" inkscape:groupmode="layer"></g><g id="balloons" inkscape:groupmode="layer"></g></svg>'],{type:'image/svg+xml'});
    const file=await addPreciseInk(base,ink);
    const receipt=await out.save('svg','ink',{filename:'ink-proof.svg',file,embedProduction:false},AbortSignal.timeout(30000));
    const saved=await fs.readFile(path.join(root,receipt.filename),'utf8');
    assert.equal(saved,await file.text());
    assert.equal(saved.split('data-ink-center=').length-1,ink.paths.length);
    console.log('high precision strokes',ink.paths.length);
  }
});
