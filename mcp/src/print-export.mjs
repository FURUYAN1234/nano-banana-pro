import {createHash,randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {createReadStream, promises as fs} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createClipRuntime} from './clip-converter.mjs';
import {resolveDownloadsDirectory} from './exports.mjs';
import {assertNoSecrets, assertSafeIdentifier} from '../../src/lib/mcp/contract.js';
import {planPrintExport,checkPrint,availablePrintFormats} from '../../src/lib/print-plan.js';
import {suggestPanelFrame} from '../../src/lib/panel-frame.js';
import {sanitizeGeneratedImageRecord,serializeGeneratedImageMetadata} from '../../src/lib/generated-image-metadata.js';
import {decode,encode} from 'fast-png';
import {panelMap} from '../../src/lib/panel-folders.js';
import {printDialogue,projectDialogue} from './print-dialogue.mjs';

const script=fileURLToPath(new URL('../clip/print_driver.py',import.meta.url));
const sha=value=>createHash('sha256').update(value).digest('hex');
const fingerprint=value=>sha(JSON.stringify(value));
const date=()=>new Date().toISOString();
const runtime=createClipRuntime();
const services=new WeakMap();
const maxInput=64*1024*1024;
const failure=(code,status=400)=>Object.assign(new Error(code),{code,status});

async function worker(task,paths,signal) {
  const python=await runtime(signal);
  if(!python) throw failure('CLIP_SETUP_REQUIRED',503);
  return new Promise((resolve,reject)=>{
    const child=execFile(python,['-I','-B',script,...paths],{windowsHide:true,timeout:600_000,signal,maxBuffer:512*1024},
      (error,stdout,stderr)=>{
        if(error) {
          const reason=stderr.trim().split('\n').at(-1);
          const codes={'text-overflow':'PRINT_OVERFLOW','font-unavailable':'PRINT_FONT','font-missing-glyph':'PRINT_GLYPH',
            'invalid-image':'PRINT_INPUT_SIZE','MemoryError':'PRINT_MEMORY','OSError':'PRINT_WRITE'};
          return reject(failure(codes[reason]||'PRINT_CONVERSION_FAILED',422));
        }
        try {resolve(JSON.parse(stdout));} catch {reject(failure('PRINT_READBACK'));}
      });
    child.stdin.on('error',()=>{ /* reported on child completion */ });
    child.stdin.end(JSON.stringify(task));
  });
}

async function fileHash(path) {
  const h=createHash('sha256');
  for await (const chunk of createReadStream(path)) h.update(chunk);
  return h.digest('hex');
}
function pngInfo(bytes) {
  checkPrint(bytes.length>32&&bytes.length<=maxInput&&bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'
    &&bytes.toString('ascii',12,16)==='IHDR','PRINT_PNG');
  return {width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20),sha256:sha(bytes)};
}

async function readBody(req,max) {
  const length=Number(req.headers['content-length']);
  checkPrint(!req.headers['content-encoding']&&Number.isSafeInteger(length)&&length>0&&length<=max,'PRINT_SIZE');
  const parts=[];
  let count=0;
  for await(const chunk of req.iterator({destroyOnReturn:false})) {
    count+=chunk.length;
    checkPrint(count<=max,'PRINT_SIZE');
    parts.push(chunk);
  }
  checkPrint(req.complete&&count===length,'PRINT_SIZE');
  return Buffer.concat(parts);
}
function layeredFormats(plan){
  return plan.formats.some(f=>f==='clip'||f==='svg'||(f==='psd'&&!plan.flatPsd));
}
function publicPlan({id,fingerprint,plan,refs}) {
  return {planId:id,fingerprint,logicalCount:plan.logicalCount,estimate:plan.estimate,formats:plan.formats,
    binding:plan.binding,start:plan.start,book:plan.book,color:plan.color,profile:plan.profile,
    tiffMarks:plan.tiffMarks,flatPsd:plan.flatPsd,production:Boolean(plan.production),
    variants:plan.variants,pages:plan.pages.map(({id,first,last,side,geometry,texts,panelFolders},i)=>({id,first,last,side,
      ...(panelFolders&&layeredFormats(plan)?{panelFolders:{count:panelFolders.regions.length,shared:panelFolders.shared?.length||0}}:{}),
      sha256:refs[i].image.sha256,revision:refs[i].revision,
      ...geometry,editableTextCount:plan.editable&&plan.formats.includes('clip')?texts.with?.filter(t=>t.text).length||0:0}))};
}

export function printService(store,jobs) {
  if(!services.has(jobs))services.set(jobs,new PrintService(store,jobs));
  return services.get(jobs);
}

export class PrintService {
  constructor(store,jobs,convert=worker) {
    this.store=store;
    this.jobs=jobs;
    this.convert=convert;
    this.plans=new Map();
    this.tail=Promise.resolve();
    this.controllers=new Map();
  }
  async manual(req,session,action) {
    if(action==='fonts'&&req.method==='GET') return {fonts:await this.convert({action:'fonts'},[],session.abort.signal)};
    checkPrint(req.method==='POST','PRINT_METHOD');
    session.printOwner??=randomUUID();
    session.sources??=new Map();
    const scope=session.printOwner;
    if(action==='ink') {
      checkPrint(req.headers['content-type']==='application/vnd.furu.clip-layers','PRINT_REQUEST');
      checkPrint(!session.inkActive,'PRINT_BUSY');
      session.inkActive=true;
      const stop=new AbortController();
      const cancel=()=>stop.abort();
      req.once('aborted',cancel);
      let temp;
      try {
        const data=await readBody(req,maxInput);
        temp=await fs.mkdtemp(join(this.store.root,'ink-'));
        const input=join(temp,'layers.bin'),result=join(temp,'lines.json');
        await fs.writeFile(input,data,{flag:'wx',mode:0o600});
        await this.convert({action:'ink'},[input,result],AbortSignal.any([stop.signal,session.abort.signal]));
        checkPrint((await fs.stat(result)).size<=32*1024*1024,'PRINT_SIZE');
        return JSON.parse(await fs.readFile(result,'utf8'));
      } finally {
        session.inkActive=false;
        req.removeListener('aborted',cancel);
        if(temp)await fs.rm(temp,{recursive:true,force:true});
      }
    }
    if(action==='source') {
      checkPrint(req.headers['content-type']==='image/png'&&session.sources.size<9999,'PRINT_PNG');
      const bytes=await readBody(req,maxInput);
      const info=pngInfo(bytes);
      const ref=await this.store.assets.putDataUrl('data:image/png;base64,'+bytes.toString('base64'));
      session.sources.set(info.sha256,ref);
      return info;
    }
    checkPrint(req.headers['content-type']==='application/json','PRINT_REQUEST');
    let body;
    try {body=JSON.parse((await readBody(req,3*1024*1024)).toString('utf8'));}
    catch {throw failure('PRINT_REQUEST');}
    assertNoSecrets(body);
    if(action==='plan')return this.plan(body,scope,session.sources);
    if(action==='start')return this.start(body,scope);
    const job=this.jobs.get(body.jobId);
    checkPrint(job.printOwner===scope,'PRINT_SESSION');
    if(action==='status')return this.jobs.summary(job);
    if(action==='cancel')return this.jobs.cancel(job.id);
    if(action==='resume')return this.resume(body,scope);
    throw failure('PRINT_REQUEST');
  }

  async orderedPages(projectId) {
    const project=await this.store.get(assertSafeIdentifier(projectId));
    const pages=[...project.pages].sort((a,b)=>a.index-b.index);
    checkPrint(pages.length>0&&pages.every((p,i)=>p.index===i+1),'PRINT_ORDER');
    return pages;
  }

  async inspect({projectId}) {
    const pages=[];
    for(const p of await this.orderedPages(projectId)) {
      const image=p.snapshot?.generatedImage;
      const item={id:p.id,index:p.index,revision:p.revision,accepted:p.snapshot?.accepted===true};
      pages.push(item);
      if(!item.accepted||!image?.__mangaAsset||image.mimeType!=='image/png') {item.error='PRINT_ADOPTION';continue;}
      const {width,height,sha256}=image;
      Object.assign(item,{width,height,sha256});
      if(p.export?.printHalftone&&p.export.imageSha256===sha256) {item.error='PRINT_ORIGINAL_MISSING';continue;}
      if(!(width>0&&height>0&&width<=16384&&height<=16384&&width*height<=32e6&&image.bytes<=maxInput)){
        item.error='PRINT_INPUT_SIZE';continue;
      }
      const data=await this.store.assets.readBytes(image);
      checkPrint(pngInfo(data).sha256===sha256,'PRINT_SOURCE');
      const png=decode(data);
      // Palette and high bit-depth sources can still be framed by hand.
      item.proposal=null;
      if(png.depth!==8||png.palette)continue;
      const rgba=png.channels===4?png.data:new Uint8Array(width*height*4);
      if(png.channels!==4)for(let i=0,k=0;i<rgba.length;i+=4,k+=png.channels){
        rgba[i]=png.data[k];
        rgba[i+1]=png.channels===3?png.data[k+1]:rgba[i];
        rgba[i+2]=png.channels===3?png.data[k+2]:rgba[i];
        rgba[i+3]=png.channels===2?png.data[k+1]:255;
      }
      item.proposal=suggestPanelFrame({width,height,data:rgba});
    }
    return {pages};
  }

  async projectRefs(projectId,pages,all=false) {
    const project=await this.store.get(assertSafeIdentifier(projectId));
    if(all)checkPrint(project.pages.length===pages.length&&
      project.pages.every(p=>pages[p.index-1]?.id===p.id),'PRINT_STALE');
    return pages.map(({id})=>{
      const page=project.pages.find(p=>p.id===id);
      const image=page?.snapshot?.generatedImage;
      checkPrint(page?.snapshot?.accepted===true&&image?.__mangaAsset&&image.mimeType==='image/png','PRINT_ADOPTION');
      checkPrint(!page.export?.printHalftone||page.export.imageSha256!==image.sha256,'PRINT_ORIGINAL_MISSING');
      return {image,revision:page.revision,attemptId:page.export?.attemptId??null};
    });
  }

  async plan({projectId,pages,options={},production},owner=null,sources) {
    const all=!owner&&pages==='all';
    if(all) {
      pages=(await this.orderedPages(projectId)).map(({id})=>({id}));
    }
    checkPrint(Array.isArray(pages)&&pages.length&&pages.length<=9999&&pages.every(p=>p&&typeof p.id==='string'),'PRINT_PAGES');
    if(!owner){
      // Skill exports default to the full set even for a single accepted page.
      // A request for a specific subset or an award profile takes precedence.
      const formats=options.formats===undefined?availablePrintFormats(options.profile,true):options.formats;
      options={book:pages.length>1&&Array.isArray(formats)&&formats.includes('clip'),...options,formats};
    }
    const refs=owner?pages.map(p=>({image:sources.get(p.sha256)})):await this.projectRefs(projectId,pages,all);
    const inputs=pages.map((p,i)=>{
      const ref=refs[i].image;
      checkPrint(ref&&(!p.sha256||p.sha256===ref.sha256),'PRINT_SOURCE');
      return {...p,width:ref.width,height:ref.height};
    });
    const plan=planPrintExport(inputs,options);
    if(layeredFormats(plan))for(const page of plan.pages){
      if(!page.panelFolders)continue;
      const {width,height}=inputs[page.index];
      try{panelMap(page.panelFolders,width,height);}
      catch{checkPrint(false,'PRINT_PANEL');}
    }
    if(plan.formats.includes('clip')&&plan.variants.includes('with')){
      const snapshots=owner?null:new Map((await this.store.get(projectId)).pages.map(p=>[p.id,p.snapshot]));
      for(const page of plan.pages){
        const rows=inputs[page.index].dialogue;
        const expected=plan.editable
          ? (rows??[]).filter(r=>r.erase!==false&&!r.newText).map(r=>({text:r.original??r.text}))
          : rows?.length?rows.map(row=>({text:row.conflict?row.prompt:row.text,
            exactOnly:Boolean(row.conflict||row.exactOnly)})):snapshots?projectDialogue(snapshots.get(page.id)):[];
        checkPrint(expected.length<=256&&expected.every(r=>typeof r.text==='string'&&r.text.length<=2000),'PRINT_TEXT');
        page.lettering=expected.filter(r=>r.text.trim()&&r.text.length<=400);
      }
    }
    if(production!=null){
      checkPrint(owner&&refs.length===1,'PRINT_PRODUCTION');
      try{plan.production=sanitizeGeneratedImageRecord(production);}
      catch{throw failure('PRINT_PRODUCTION');}
      checkPrint(plan.production.output.content_sha256===refs[0].image.sha256&&
        plan.production.output.mime_type==='image/png'&&plan.production.output.byte_length===refs[0].image.bytes,'PRINT_PRODUCTION');
    }
    if(all)plan.all=true;
    const content={projectId:owner?null:projectId,refs,plan};
    const record={...content,id:randomUUID(),owner,fingerprint:fingerprint(content)};
    if(this.plans.size>=128)this.plans.delete(this.plans.keys().next().value);
    this.plans.set(record.id,record);
    return publicPlan(record);
  }

  async check(record) {
    if(record.projectId) {
      const refs=await this.projectRefs(record.projectId,record.plan.pages,record.plan.all);
      checkPrint(fingerprint(refs)===fingerprint(record.refs),'PRINT_STALE');
    }
  }

  async start({planId,fingerprint:hash,requestId},owner=null) {
    const record=this.plans.get(planId);
    const request=sha('print/'+(owner||'mcp')+'/'+assertSafeIdentifier(requestId));
    return this.jobs.exclusive(async()=>{
      const prior=[...this.jobs.jobs.values()].find(j=>j.printRequest===request);
      if(prior) {
        checkPrint(prior.printHash===hash,'PRINT_CONFLICT');
        return this.jobs.summary(prior);
      }
      checkPrint(record&&record.owner===owner&&record.fingerprint===hash,'PRINT_STALE');
      await this.check(record);
      const job={id:randomUUID(),operation:'print_export',projectId:record.projectId,
        createdAt:date(),printOwner:owner,printRequest:request,printHash:hash,printFiles:[]};
      const root=await this.store.safeDirectory(join(this.store.root,'print-plans'));
      await this.store.atomic(join(root,job.id+'.json'),record);
      return this.enqueue(job,record);
    });
  }
  async resume({jobId,fingerprint:hash},owner=null) {
    return this.jobs.exclusive(async()=>{
      const job=this.jobs.get(jobId);
      checkPrint(job.operation==='print_export'&&job.printOwner===owner&&job.printHash===hash,'PRINT_STALE');
      if(job.state==='completed')return this.jobs.summary(job);
      checkPrint(['interrupted','failed','cancelled'].includes(job.state),'PRINT_BUSY');
      const root=await this.store.safeDirectory(join(this.store.root,'print-plans'));
      const file=join(root,job.id+'.json');
      await this.store.rejectLinkedFile(file);
      const {plan,projectId,refs}=JSON.parse(await fs.readFile(file,'utf8'));
      const record={projectId,refs,plan};
      checkPrint(fingerprint(record)===hash,'PRINT_STALE');
      await this.check(record);
      return this.enqueue(job,record);
    });
  }
  async enqueue(job,record) {
    checkPrint(!this.jobs.closing,'PRINT_BUSY');
    Object.assign(job,{updatedAt:date(),state:'running',cancelRequested:false,error:null,executionStarted:true,
      recoveryResolution:'local-print',progress:{phase:'queued',total:record.plan.pages.length}});
    await this.jobs.save(job);
    this.jobs.jobs.set(job.id,job);
    const controller=new AbortController();
    this.controllers.set(job.id,controller);
    job.stopPrint=()=>controller.abort();
    Object.defineProperty(job,'stopPrint',{enumerable:false});
    const run=async()=>{
      try {
        job.result=await this.export(job,record,controller.signal);
        job.state='completed';
      } catch(e) {
        job.state=job.cancelRequested?'cancelled':'failed';
        const code=/^(PRINT_[A-Z_]+|CLIP_SETUP_REQUIRED)$/.test(e.code)?e.code:'PRINT_WRITE';
        job.error={code:job.cancelRequested?'PRINT_CANCELLED':code,message:'Local print export stopped.'};
      } finally {
        this.controllers.delete(job.id);
        delete job.stopPrint;
        job.updatedAt=date();
        await this.jobs.save(job);
      }
    };
    this.tail=this.tail.then(run,run);
    this.tail.catch(()=>{ /* a failed journal write remains visible as incomplete on restart */ });
    return this.jobs.summary(job);
  }

  async export(job,record,signal) {
    const {plan,refs}=record;
    const downloads=this.jobs.downloadsDirectory||await resolveDownloadsDirectory();
    await this.store.rejectLinkedFile(downloads);
    const root=await fs.realpath(downloads);
    const temp=join(root,'.print-'+job.id);
    const final=join(root,'Manga-'+job.id);
    const check=()=>{signal.throwIfAborted();checkPrint(!job.cancelRequested,'PRINT_CANCELLED');};
    check();
    await this.check(record);
    await this.store.rejectLinkedFile(temp);
    await this.store.rejectLinkedFile(final);
    const files=new Map(job.printFiles.map(file=>[file.path,file]));
    const result=()=>({directory:final,files:[...files.values()],logicalCount:plan.logicalCount});
    if(await fs.stat(final).catch(()=>null)) {
      checkPrint(job.printCommitting&&files.size>0,'PRINT_CHANGED');
      for(const f of files.values()) {
        const path=join(final,f.path);
        await this.store.rejectLinkedFile(path);
        checkPrint(await fileHash(path)===f.sha256,'PRINT_CHANGED');
      }
      return result();
    }
    await fs.mkdir(temp,{recursive:true,mode:0o700});
    const space=await fs.statfs(root);
    if(space.blocks>0&&space.bavail*space.bsize<Math.min(plan.estimate,512*1024*1024))throw failure('PRINT_SPACE');
    const expected=new Set();
    // The converter may be killed in the middle of a two-phase page write.
    // Keep scratch files out of the tree that will be moved to the user.
    const scratch=await fs.mkdtemp(join(root,'.print-work-'+job.id+'-'));
    try {
    const produce=async(group,name,action,task,source,lineCount=0)=>{
      check();
      const folder=join(temp,group),rel=group+'/'+name,path=join(folder,name);
      expected.add(rel);
      await this.store.rejectLinkedFile(temp);
      await this.store.rejectLinkedFile(folder);
      await fs.mkdir(folder,{recursive:true,mode:0o700});
      await this.store.rejectLinkedFile(path);
      const old=files.get(rel);
      if(old&&await fileHash(path).catch(()=>null)===old.sha256)return;
      let lettering;
      const exists=await fs.stat(path).catch(()=>null);
      if(exists) {
        // Do not delete something edited while the job was stopped.
        checkPrint(exists.isFile(),'PRINT_CHANGED');
        const recovery=await fs.mkdtemp(join(root,'.print-recovered-'+job.id+'-'));
        await fs.rename(path,join(recovery,name));
      }
      if(action==='production'){
        const bytes=Buffer.from(serializeGeneratedImageMetadata(task));
        await fs.writeFile(path,bytes,{flag:'wx',mode:0o600,signal});
        checkPrint(await fileHash(path)===sha(bytes),'PRINT_READBACK');
      } else if(action==='book') {
        await this.convert({action,...task},[folder],signal);
      } else {
        const output=join(scratch,name);
        const stats=await this.convert({action,...task},[source,output],signal);
        if(lineCount){
          const count=stats?.nativeTexts;
          checkPrint(Number.isInteger(count)&&count>=0&&count<=lineCount,'PRINT_READBACK');
          lettering={matched:count,total:lineCount};
        }
        check();
        await this.store.rejectLinkedFile(output);
        await fs.copyFile(output,path,fs.constants.COPYFILE_EXCL);
        await fs.unlink(output);
      }
      check();
      await this.store.rejectLinkedFile(path);
      const stat=await fs.stat(path);
      checkPrint(stat.isFile()&&stat.size>0,'PRINT_READBACK');
      files.set(rel,{path:rel,bytes:stat.size,sha256:await fileHash(path),...(lettering?{lettering}:{})});
      job.printFiles=[...files.values()];
      job.updatedAt=date();
      await this.jobs.save(job);
    };
    const input=join(scratch,'input.png');
    await this.store.rejectLinkedFile(input);
    for(const page of plan.pages) {
      check();
      job.progress={phase:'page',page:page.first,total:plan.logicalCount};
      await this.jobs.save(job);
      const bytes=await this.store.assets.readBytes(refs[page.index].image);
      const info=pngInfo(bytes);
      checkPrint(info.sha256===refs[page.index].image.sha256,'PRINT_STALE');
      await this.store.rejectLinkedFile(input);
      await fs.rm(input,{force:true});
      await fs.writeFile(input,bytes,{flag:'wx',mode:0o600,signal});
      try {
        for(const variant of plan.variants)for(const format of plan.formats) {
          const editable=plan.editable&&format==='clip'&&variant==='with';
          const options={...page.geometry,color:plan.color,editable,keepGlyphs:editable&&plan.keepGlyphs,
            tiffMarks:format==='tif'&&plan.tiffMarks,flatPsd:format==='psd'&&plan.flatPsd,
            binding:plan.binding,start:plan.book?plan.start:page.side,
            ...(plan.book?{pageIndex:page.first-1}:{})};
          if(page.panelFolders && (format==='clip'||format==='svg'||(format==='psd'&&!plan.flatPsd))){
            const {map,width,height}=panelMap(page.panelFolders,info.width,info.height);
            const encoded=encode({width,height,depth:8,channels:1,data:map});
            checkPrint(encoded.length<2*1024*1024,'PRINT_PANEL');
            options.panelMap=Buffer.from(encoded).toString('base64');
          }
          if(format==='clip'&&variant==='with'&&page.lettering?.length){
            options.balloons=await printDialogue(bytes,page.lettering,signal);
            if(!editable)job.progress.lettering={matched:options.balloons.length,total:page.lettering.length};
          }
          const name='page'+String(page.index+1).padStart(4,'0')+'.'+format;
          await produce(variant+'-'+format,name,'page',{options,texts:page.texts[variant]},input,
            options.balloons&&!editable?page.lettering.length:0);
        }
      } finally {await fs.rm(input,{force:true});}
    }
    if(plan.book) {
      job.progress={phase:'book',total:plan.logicalCount};
      const {dpi,frame,paperWidth,paperHeight}=plan.pages[0].geometry;
      const pages=plan.pages.map(({index,geometry:{width,height,spread}})=>({
        file:'page'+String(index+1).padStart(4,'0')+'.clip',width,height,spread}));
      for(const variant of plan.variants)await produce(variant+'-clip','book.cmc','book',
        {pages,options:{dpi,frame,paperWidth,paperHeight,color:plan.color,binding:plan.binding,start:plan.start}});
    }
    if(plan.production)await produce('production','page0001.json','production',plan.production);
    // Never commit intermediate/source files or unknown user-added material.
    for(const entry of await fs.readdir(temp,{withFileTypes:true})) {
      checkPrint(entry.isDirectory()&&[...expected].some(p=>p.startsWith(entry.name+'/')),'PRINT_CHANGED');
      for(const f of await fs.readdir(join(temp,entry.name),{withFileTypes:true}))
        checkPrint(f.isFile()&&expected.has(entry.name+'/'+f.name),'PRINT_CHANGED');
    }
    for(const f of files.values()) {
      check();
      checkPrint(expected.has(f.path)&&await fileHash(join(temp,f.path))===f.sha256,'PRINT_CHANGED');
    }
    checkPrint(files.size===expected.size,'PRINT_READBACK');
    await this.check(record);
    job.printCommitting=true;
    job.progress={phase:'committing',total:plan.logicalCount};
    await this.jobs.save(job);
    check();
    await fs.rename(temp,final);
    return result();
    } finally {
      await fs.rm(scratch,{recursive:true,force:true,maxRetries:3});
    }
  }
}
