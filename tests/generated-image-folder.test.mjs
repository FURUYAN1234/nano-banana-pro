import test from 'node:test';import assert from 'node:assert/strict';import {promises as fs} from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';
import {directoryFixture} from './fixtures/generated-image-directory.mjs';
import {prepareGeneratedImageSave,saveGeneratedImagePair,saveImageToChosenLocation,saveImageWithPreviz,createFinalImageSaver,buildGeneratedImageArchive} from '../src/lib/generated-image-save.js';
import {extractScenarioTitle} from '../src/lib/scenario-title.js';
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nKsAAAAASUVORK5CYII=';
const source=(scenario='Topic: 風まかせ便')=>({id:1,img:png,modelId:'fixture',metadataContext:{provider:'openai',scenario,finalPrompt:'Generation-time prompt',inputImages:[],settings:{show_title:false}}});
const prepared=()=>({dataUrl:png,filename:'作品_001ページ.png',jsonFilename:'作品_001ページ.json',jsonText:'{"original":true}',folderName:'作品_20261116_120000'});
test('manual single-file retry reuses the immutable PNG after a write failure', async () => {
  let writes = 0, preparations = 0;
  const {root, handle} = await directoryFixture({failWrite: async () => {
    if (++writes === 1) throw Error('disk full');
  }});
  const item = source(), saved = prepared();
  const options = {
    source: item, filename: saved.filename,
    picker: opts => handle.getFileHandle(opts.suggestedName, {create:true}),
    prepare: async () => { preparations++; return saved; },
  };
  await assert.rejects(saveImageToChosenLocation(options), /disk full/);
  assert.equal(await saveImageToChosenLocation(options), 'saved');
  assert.equal(preparations, 1);
  assert.deepEqual(await fs.readdir(root), [saved.filename]);
  assert.deepEqual(await fs.readFile(path.join(root, saved.filename)), Buffer.from(png.split(',')[1], 'base64'));
});
test('long unsafe Unicode titles keep timestamp and collision suffix in folder and ZIP names',async()=>{const saved=await prepareGeneratedImageSave(source('Topic: <>:/\\?*'+ '絵😀'.repeat(90)),'test');assert.match(saved.folderName,/_\d{8}_\d{6}_[a-f0-9]{8}$/);assert.doesNotMatch(saved.folderName,/[<>:"/\\|?*]/);assert.equal(buildGeneratedImageArchive(saved).filename,saved.folderName+'.zip');const {root,handle}=await directoryFixture();assert.equal(await saveGeneratedImagePair(saved,{directoryHandle:handle}),'saved');assert.deepEqual(await fs.readdir(root),[saved.folderName]);assert.equal((await fs.readdir(path.join(root,saved.folderName))).length,2);});
test('owned book titles name title-less body history without inventing generation metadata',async()=>{const scenario='PageComposition: {"layout":"free"}\n1コマ目',item=source(scenario),before=structuredClone(item.metadataContext);item.saveWorkTitle='風まかせ便';const saved=await prepareGeneratedImageSave(item,'test');assert.match(saved.filename,/風まかせ便_001ページ_/);assert.deepEqual(item.metadataContext,before);const contextItem=source(scenario);contextItem.metadataContext.workTitle='生成時の作品名';const pending=prepareGeneratedImageSave(contextItem,'test');contextItem.metadataContext.workTitle='後から変更';assert.match((await pending).filename,/生成時の作品名_001ページ_/);});
test('all shared title formats produce generation-time work names even when printed titles are off',async()=>{for(const text of ['Topic: 風まかせ便','Title: 風まかせ便','## タイトル：風まかせ便','風まかせ便\n1コマ目']){const item=source(text),pending=prepareGeneratedImageSave(item,'test');item.metadataContext.scenario='Topic: Later edit';const saved=await pending;assert.equal(saved.title,extractScenarioTitle(text));assert.match(saved.filename,/風まかせ便_001ページ_/);assert.equal(saved.savedPngSha256,createHash('sha256').update(Buffer.from(saved.dataUrl.split(',')[1],'base64')).digest('hex'));}});
test('isolated real file writes keep PNG/JSON together and never overwrite a colliding work folder',async()=>{const {root,handle}=await directoryFixture(),a=prepared(),b=prepared();assert.equal(await saveGeneratedImagePair(a,{directoryHandle:handle}),'saved');assert.equal(await saveGeneratedImagePair(b,{directoryHandle:handle}),'saved');const dirs=await fs.readdir(root);assert.deepEqual(dirs,['作品_20261116_120000','作品_20261116_120000_02']);for(const dir of dirs){assert.equal((await fs.readdir(path.join(root,dir))).length,2);assert.equal(await fs.readFile(path.join(root,dir,a.jsonFilename),'utf8'),a.jsonText);assert.deepEqual(await fs.readFile(path.join(root,dir,a.filename)),Buffer.from(png.split(',')[1],'base64'));}});
test('half-write failure retries the same snapshot and folder without rewriting the confirmed PNG',async()=>{let first=true,jsonWrites=0,pngWrites=0;const {root,handle}=await directoryFixture({failWrite:async name=>{if(name.endsWith('.png'))pngWrites++;else{jsonWrites++;if(first){first=false;throw Error('disk full');}}}}),saved=prepared();await assert.rejects(saveGeneratedImagePair(saved,{directoryHandle:handle}),/disk full/);assert.equal(await saveGeneratedImagePair(saved,{directoryHandle:handle}),'saved');assert.equal(pngWrites,1);assert.equal(jsonWrites,2);assert.equal((await fs.readdir(root)).length,1);});
test('cancelled initial picker saves nothing; permission-less mode packages one exact UTF8 folder ZIP',async()=>{let calls=0;assert.equal(await saveImageToChosenLocation({picker:async()=>{throw new DOMException('cancel','AbortError');},prepare:async()=>{throw Error('must not prepare');},download:()=>calls++}),'cancelled');const saved=prepared(),archive=buildGeneratedImageArchive(saved),bytes=new Uint8Array(await archive.blob.arrayBuffer());let offset=0;const entries=[];while(new DataView(bytes.buffer,bytes.byteOffset+offset).getUint32(0,true)===0x04034b50){const v=new DataView(bytes.buffer,bytes.byteOffset+offset),n=v.getUint16(26,true),size=v.getUint32(18,true),name=new TextDecoder().decode(bytes.slice(offset+30,offset+30+n));entries.push({name,bytes:bytes.slice(offset+30+n,offset+30+n+size)});offset+=30+n+size;}assert.equal(entries.length,2);assert.equal(entries[0].name,`${saved.folderName}/${saved.filename}`);assert.deepEqual(entries[0].bytes,Uint8Array.from(Buffer.from(png.split(',')[1],'base64')));assert.equal(new TextDecoder().decode(entries[1].bytes),saved.jsonText);assert.equal(await saveGeneratedImagePair(saved,{directoryHandle:{queryPermission:async()=> 'denied'},download:async(blob,name)=>{calls++;assert.equal(blob.type,'application/zip');assert.match(name,/\.zip$/);}}),'requested');assert.equal(calls,1);});
test('concurrent dedupe, failed ZIP retry and reused id with another image remain distinct',async()=>{let attempts=0,prepares=0;const save=createFinalImageSaver({prepare:async()=>{prepares++;return prepared();},write:(saved,config)=>saveGeneratedImagePair(saved,{...config,directoryHandle:null}),download:()=>{if(++attempts===1)return false;}}),a=source();await assert.rejects(save(a,'test',()=>true));assert.deepEqual(await Promise.all([save(a,'test',()=>true),save(a,'test',()=>true)]),['requested','requested']);assert.equal(prepares,1);assert.equal(await save(a,'test',()=>true),'duplicate');assert.equal(await save({...a,img:a.img+'different'},'test',()=>true),'requested');assert.equal(prepares,2);});
test('stale asynchronous preparation never creates a directory or ZIP',async()=>{let release,current=true,calls=0;const save=createFinalImageSaver({prepare:()=>new Promise(r=>{release=r;}),download:()=>calls++});const p=save(source(),'test',()=>current);current=false;release(prepared());assert.equal(await p,'stale');assert.equal(calls,0);});

const previewFixture=()=>({
  dataUrl:png,
  record:{format:1,kind:'manga_3d_previz',image:{mimeType:'image/png',width:1,height:1},panels:[{num:1},{num:2}]},
});
const peekStoredZip=async blob=>{
  const bytes=new Uint8Array(await blob.arrayBuffer());
  const entries=new Map();
  const view=new DataView(bytes.buffer);
  let offset=0;
  while(view.getUint32(offset,true)===0x04034b50){
    const size=view.getUint32(offset+18,true),nameLength=view.getUint16(offset+26,true);
    const base=offset+30+nameLength;
    const name=new TextDecoder().decode(bytes.subarray(offset+30,base));
    entries.set(name,bytes.slice(base,base+size));
    offset=base+size;
  }
  assert.equal(view.getUint32(offset,true),0x02014b50);
  return entries;
};

test('manual previz download needs no new picker and writes a single ZIP containing the manuscript and the dedicated scene files',async t=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'window');
  Object.defineProperty(globalThis,'window',{configurable:true,value:{showDirectoryPicker:()=>assert.fail('must not open a new directory picker')}});
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'window',previous);else delete globalThis.window;});
  const saved=prepared();
  const previz=previewFixture();
  const expected=Buffer.from(png.split(',')[1],'base64');
  let calls=0;
  const status=await saveImageWithPreviz({prepare:async()=>saved,previz,directoryHandle:null,download:async(blob,name)=>{
    calls++;
    assert.equal(name,saved.folderName+'.zip');
    assert.equal(blob.type,'application/zip');
    const entries=await peekStoredZip(blob);
    assert.deepEqual([...entries.keys()],[saved.filename,'プレビズ/参照.png','プレビズ/配置.json']);
    assert.deepEqual(Buffer.from(entries.get(saved.filename)),expected);
    assert.deepEqual(Buffer.from(entries.get('プレビズ/参照.png')),expected);
    assert.deepEqual(JSON.parse(new TextDecoder().decode(entries.get('プレビズ/配置.json'))),
      {...previz.record,image:{...previz.record.image,sha256:createHash('sha256').update(expected).digest('hex')}});
  }});
  assert.equal(status,'requested');
  assert.equal(calls,1);
  assert.equal(previz.record.image.sha256,undefined);
});

test('manual previz writes the subfolder, verifies all files and retries the same save after interruption',async()=>{
  const saved=prepared(),previz=previewFixture(),item=source();
  let mainWrites=0,sceneWrites=0,preparations=0;
  const {root,handle}=await directoryFixture({failWrite:async name=>{
    if(name===saved.filename) mainWrites++;
    if(name==='配置.json'&&++sceneWrites===1) throw Error('fixture write interrupted');
  }});
  const options={ source:item,previz,directoryHandle:handle,
    prepare:async()=>{preparations++;return saved;},download:()=>assert.fail('folder expected') };
  await assert.rejects(saveImageWithPreviz(options),/fixture write interrupted/);
  assert.equal(await saveImageWithPreviz(options),'saved');
  assert.equal(preparations,1);
  assert.equal(mainWrites,1);
  assert.equal(sceneWrites,2);
  assert.deepEqual(await fs.readdir(root),[saved.folderName]);
  assert.deepEqual((await fs.readdir(path.join(root,saved.folderName))).sort(),[saved.filename,'プレビズ'].sort());
  const dir=path.join(root,saved.folderName,'プレビズ');
  assert.deepEqual((await fs.readdir(dir)).sort(),['参照.png','配置.json'].sort());
  assert.deepEqual(await fs.readFile(path.join(dir,'参照.png')),Buffer.from(png.split(',')[1],'base64'));
  const record=JSON.parse(await fs.readFile(path.join(dir,'配置.json'),'utf8'));
  assert.deepEqual(record.panels,previz.record.panels);
});

test('manual previz does not write unconfirmed data or start a save after cancellation',async()=>{
  const previz=previewFixture();
  let prepared=0;
  const controller=new AbortController();
  controller.abort();
  await assert.rejects(saveImageWithPreviz({previz,directoryHandle:null,signal:controller.signal,
    prepare:async()=>{prepared++;}}),{name:'AbortError'});
  assert.equal(prepared,0);
  previz.record.image.sha256='a'.repeat(64);
  await assert.rejects(saveImageWithPreviz({previz,prepare:async()=>({
    filename:'page.png',folderName:'work',dataUrl:png,
  }),directoryHandle:null,download:()=>assert.fail('unverified stage must never be exported')}),/一致しません/);
});
