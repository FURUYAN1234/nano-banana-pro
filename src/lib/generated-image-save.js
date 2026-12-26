import { downloadImageDataUrl, selectGenerationMetadataContext } from './generation-history.js';
import { buildGeneratedImageMetadata, embedGeneratedImageMetadata, serializeGeneratedImageMetadata, getImageContentHash, stripGeneratedPngMetadata } from './generated-image-metadata.js';
import { extractScenarioTitle } from './scenario-title.js';
import { getLocalLayeredOutput } from './local-layered-output.js';
import { isMonochromePrompt } from './manga-render-mode.js';
import { preparePrintHalftone } from './save-print-halftone.js';

export const downloadGeneratedImageJson = (text,filename,documentObject=document) => {
  const url=URL.createObjectURL(new Blob([text],{type:'application/json;charset=utf-8'}));
  const anchor=documentObject.createElement('a');anchor.href=url;anchor.download=filename;
  try{documentObject.body.appendChild(anchor);anchor.click();}
  finally{if(anchor.parentNode)anchor.parentNode.removeChild(anchor);setTimeout(()=>URL.revokeObjectURL(url),60_000);}
};
const requestDownload=async(download,...args)=>{if(await download(...args)===false)throw new Error('ブラウザーがダウンロード要求を受け付けませんでした。');};

export const convertImageDataUrlToPng = (dataUrl) => {
  if (/^data:image\/png;base64,/i.test(dataUrl || '')) return Promise.resolve(dataUrl);
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d');
      if (!context) return reject(new Error('PNG保存用の画像処理を開始できませんでした。'));
      context.drawImage(image, 0, 0);
      resolve(canvas.toDataURL('image/png'));
    };
    image.onerror = () => reject(new Error('PNG保存用の画像を読み取れませんでした。'));
    image.src = dataUrl;
  });
};

export function createGeneratedImageNames(item) {
  const context = selectGenerationMetadataContext(item);
  const title = safeSaveName(context.workTitle || item?.saveWorkTitle || extractScenarioTitle(context.scenario), 48);
  const now = new Date();
  const pad = value => String(value).padStart(2, '0');
  const timestamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const suffix = `${timestamp}_${crypto.randomUUID().slice(0, 8)}`;
  return { title, folderName: `${title}_${suffix}`, filename: `${title}_001ページ_${suffix}.png` };
}

export function shouldPreparePrintHalftone(item) {
  const {settings,finalPrompt}=selectGenerationMetadataContext(item);
  const kind=settings?.page_kind;
  if(kind && kind!=='four-panel' && kind!=='experimental-manga') return false;
  const isManga=Boolean(kind) || Number.isInteger(settings?.panel_count) && settings.panel_count>1
    || /^(?:\[PAGE FRAME P\d+ \||## Panel \d+\s*$)/m.test(finalPrompt??'');
  const color=settings?.color_mode??settings?.colorMode;
  return isManga && (color==='monochrome' || color==null && isMonochromePrompt(finalPrompt));
}

async function prepareImageAndProductionRecord(item, appVersion, signal, preparePng = convertImageDataUrlToPng) {
  signal?.throwIfAborted();
  if (!item?.img) throw new Error('保存する生成画像がありません。');
  const original=selectGenerationMetadataContext(item);
  // Capture editable records before PNG conversion/hashing yields. Immutable
  // image strings can be shared without cloning their large encoded bytes.
  const context={...original,settings:structuredClone(original.settings??{}),referenceContext:structuredClone(original.referenceContext??null),
    inputImages:(original.inputImages??[]).map(({role,dataUrl,sourcePageId,assetId})=>({role,dataUrl,sourcePageId,assetId}))};
  const generation={img:item.img,id:item.id,generatedAt:item.generatedAt,modelId:item.modelId,fallbackOccurred:item.fallbackOccurred===true};
  const png = await preparePng(generation.img);
  signal?.throwIfAborted();
  const historyDate = new Date(generation.id ?? NaN);
  const metadata = await buildGeneratedImageMetadata({
    appVersion, generatedAt: generation.generatedAt || (Number.isFinite(historyDate.getTime()) ? historyDate.toISOString() : null),
    provider: context.provider, modelId: generation.modelId || 'unknown',
    workflowMode: 'api_image_generation', humanOversightLevel: 'prompt_guided',
    scenario: context.scenario, finalPrompt: context.finalPrompt,
    fallbackOccurred: generation.fallbackOccurred, inputImages: context.inputImages,
    outputImage: png, settings: context.settings, referenceContext: context.referenceContext, reuseEmbeddedPng: true,
  });
  signal?.throwIfAborted();
  return {png, metadata};
}

export async function prepareGeneratedImageProductionMetadata(item, appVersion, signal) {
  return (await prepareImageAndProductionRecord(item, appVersion, signal)).metadata;
}

export const prepareGeneratedImageSave = async (item, appVersion, names = createGeneratedImageNames(item), signal, {embedProduction = true} = {}) => {
  const preparePng=shouldPreparePrintHalftone(item)?async source=>{
    try{return await preparePrintHalftone(source);}
    catch(cause){throw new Error('白黒漫画の600dpi・1bit網点PNGを作成できませんでした。'+(cause?.message||''),{cause});}
  }:convertImageDataUrlToPng;
  const {png, metadata} = await prepareImageAndProductionRecord(item, appVersion, signal, preparePng);
  const { title, folderName, filename } = names;
  signal?.throwIfAborted();
  const dataUrl=embedProduction ? embedGeneratedImageMetadata(png,metadata) : stripGeneratedPngMetadata(png);
  return {dataUrl,filename,folderName,title,embedProduction,savedPngSha256:await getImageContentHash(dataUrl),
    jsonText:serializeGeneratedImageMetadata(metadata),jsonFilename:filename.replace(/\.png$/i,'.json')};
};

const safeSaveName=(value,max=70)=>Array.from(String(value||'無題').normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim().replace(/[. ]+$/g,'')).slice(0,max).join('')||'無題';
let configuredDirectory=import.meta.hot?.data?.saveDirectory||null;
if(import.meta.hot)import.meta.hot.dispose(data=>{data.saveDirectory=configuredDirectory;});
export const getGeneratedImageSaveDestination=()=>({mode:configuredDirectory?'folder':'zip',name:configuredDirectory?.name||'',supported:typeof window!=='undefined'&&typeof window.showDirectoryPicker==='function'});
export const selectGeneratedImageDirectory=async(picker=typeof window!=='undefined'&&window.showDirectoryPicker?window.showDirectoryPicker.bind(window):null)=>{
 if(!picker)return {mode:'zip'};
 try{const handle=await picker({id:'super-furu-manga-output',mode:'readwrite'});configuredDirectory=handle;return {mode:'folder',name:handle.name};}catch(error){if(error?.name==='AbortError')return {mode:'cancelled'};throw error;}
};
const bytesOf=dataUrl=>Uint8Array.from(atob(dataUrl.split(',')[1]),c=>c.charCodeAt(0));
const equalBytes=(a,b)=>a.length===b.length&&a.every((value,index)=>value===b[index]);
const pairEntries=saved=>{
 if(!saved?.jsonText||!saved.jsonFilename||!saved.filename)throw new Error('PNGとJSONの保存用データが揃っていません。');
 for(const name of [saved.filename,saved.jsonFilename])if(/[\\/:*?"<>|\x00-\x1f]/.test(name)||name.endsWith('.'))throw new Error('保存ファイル名が不正です。');
 if(saved.filename.replace(/\.png$/i,'')!==saved.jsonFilename.replace(/\.json$/i,''))throw new Error('PNGとJSONのファイル名が一致しません。');
 return [[saved.filename,bytesOf(saved.dataUrl)],[saved.jsonFilename,new TextEncoder().encode(saved.jsonText)]];
};
const saveFolderName = saved => safeSaveName(saved.folderName || saved.filename.replace(/\.png$/i,''),140);
// ZIP STORE keeps the output PNGs byte-identical.
export function buildStoredArchive(entries, basename) {
 const chunks=[],central=[];let offset=0;
 const crc=bytes=>{let c=0xffffffff;for(const byte of bytes){c^=byte;for(let bit=0;bit<8;bit++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;};
 for(const [file,bytes] of entries){const name=new TextEncoder().encode(file),header=new Uint8Array(30+name.length),view=new DataView(header.buffer),sum=crc(bytes);view.setUint32(0,0x04034b50,true);view.setUint16(4,20,true);view.setUint16(6,0x800,true);view.setUint32(14,sum,true);view.setUint32(18,bytes.length,true);view.setUint32(22,bytes.length,true);view.setUint16(26,name.length,true);header.set(name,30);chunks.push(header,bytes);
  const record=new Uint8Array(46+name.length),r=new DataView(record.buffer);r.setUint32(0,0x02014b50,true);r.setUint16(4,20,true);r.setUint16(6,20,true);r.setUint16(8,0x800,true);r.setUint32(16,sum,true);r.setUint32(20,bytes.length,true);r.setUint32(24,bytes.length,true);r.setUint16(28,name.length,true);r.setUint32(42,offset,true);record.set(name,46);central.push(record);offset+=header.length+bytes.length;
 }
 const end=new Uint8Array(22),v=new DataView(end.buffer),size=central.reduce((n,c)=>n+c.length,0);v.setUint32(0,0x06054b50,true);v.setUint16(8,entries.length,true);v.setUint16(10,entries.length,true);v.setUint32(12,size,true);v.setUint32(16,offset,true);return {blob:new Blob([...chunks,...central,end],{type:'application/zip'}),filename:basename+'.zip'};
}
export function buildGeneratedImageArchive(saved) {
  const folder=saveFolderName(saved);
  const entries=pairEntries(saved).map(([name,bytes])=>[`${folder}/${name}`,bytes]);
  return buildStoredArchive(entries,folder);
}
export const downloadGeneratedImageArchive=(blob,filename,documentObject=document)=>{
 const url=URL.createObjectURL(blob),anchor=documentObject.createElement('a');anchor.href=url;anchor.download=filename;
 try{documentObject.body.appendChild(anchor);anchor.click();}finally{anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),60_000);}
};
const locations=new WeakMap();
const directoryQueues=new WeakMap();
const failedSnapshots=new Map();
const retainFailed=(source,saved)=>{if(source===undefined)return;failedSnapshots.set(source,saved);if(failedSnapshots.size>20)failedSnapshots.delete(failedSnapshots.keys().next().value);};
const granted=async handle=>{try{return handle&&await handle.queryPermission({mode:'readwrite'})==='granted';}catch{return false;}};
const notFound=error=>error?.name==='NotFoundError';
const saveEntries = async (saved, entries, archiveForEntries, {
 directoryHandle=configuredDirectory,download=downloadGeneratedImageArchive,isCurrent=()=>true,
}={}) => {
 if(!isCurrent())return 'stale';
 if(!await granted(directoryHandle)){
  const archive=archiveForEntries();
  if(!isCurrent())return 'stale';
  await requestDownload(download,archive.blob,archive.filename);
  return 'requested';
 }
 let location=locations.get(saved);
 const sameParent=location&&(location.parent===directoryHandle||await location.parent.isSameEntry?.(directoryHandle));
 if(!sameParent){
  const base=saveFolderName(saved);
  for(let i=1;;i++){
   const name=base+(i===1?'':`_${String(i).padStart(2,'0')}`);
   try{await directoryHandle.getDirectoryHandle(name);continue;}catch(error){if(!notFound(error))throw error;}
   if(!isCurrent())return 'stale';
   const handle=await directoryHandle.getDirectoryHandle(name,{create:true});
   location={parent:directoryHandle,handle,owned:new Set(),written:new Set()};
   locations.set(saved,location);
   break;
  }
 }
 for(const [relative,bytes] of entries){
  if(!isCurrent())return 'stale';
  const path=relative.split('/');
  const name=path.pop();
  let directory=location.handle;
  for(const component of path)directory=await directory.getDirectoryHandle(component,{create:true});
  let file;
  try{
   file=await directory.getFileHandle(name);
   if(!location.owned.has(relative))throw new Error('同名ファイルが存在します。既存のファイルは上書きしません。');
  }catch(error){
   if(!notFound(error))throw error;
   if(!isCurrent())return 'stale';
   file=await directory.getFileHandle(name,{create:true});
   location.owned.add(relative);
  }
  if(location.written.has(relative)){
   if(!equalBytes(new Uint8Array(await(await file.getFile()).arrayBuffer()),bytes))
    throw new Error('保存済みファイルが変更されています。上書きせず停止しました。');
   continue;
  }
  if(!isCurrent())return 'stale';
  const stream=await file.createWritable();
  try{
   await stream.write(new Blob([bytes]));
   if(!isCurrent()){await stream.abort();return 'stale';}
   await stream.close();
  }catch(error){await stream.abort().catch(()=>{});throw error;}
  if(!equalBytes(new Uint8Array(await(await file.getFile()).arrayBuffer()),bytes))
   throw new Error('保存したファイルの内容を確認できませんでした。');
  location.written.add(relative);
 }
 return 'saved';
};
const saveEntriesInOrder=async(saved,entries,archive,options={})=>{
 const directoryHandle=options.directoryHandle===undefined?configuredDirectory:options.directoryHandle;
 const run=()=>saveEntries(saved,entries,archive,{...options,directoryHandle});
 if(!directoryHandle)return run();
 const work=(directoryQueues.get(directoryHandle)||Promise.resolve()).catch(()=>{}).then(run);
 directoryQueues.set(directoryHandle,work);
 try{return await work;}finally{if(directoryQueues.get(directoryHandle)===work)directoryQueues.delete(directoryHandle);}
};
export const saveGeneratedImagePair=(saved,options={})=>
 saveEntriesInOrder(saved,pairEntries(saved),()=>buildGeneratedImageArchive(saved),options);

const failedPrevizSnapshots = new Map();
export const hasConfiguredPrevizDirectory = () => Boolean(configuredDirectory);
export async function saveImageWithPreviz({
 prepare,previz,source,signal,embedProduction=true,directoryHandle=configuredDirectory,download,
}) {
 signal?.throwIfAborted();
 if(!previz?.dataUrl?.startsWith('data:image/png;base64,') || !previz.record)
  throw new Error('作画に使用したプレビズの保存データがありません。');
 const retained=failedPrevizSnapshots.get(source);
 let saved=retained?.previz.dataUrl===previz.dataUrl && retained.embedProduction===embedProduction ? retained.saved : null;
 saved ||= await waitForPngPreparation(prepare,signal);
 if(!saved.filename||/[\\/:*?"<>|\x00-\x1f]/.test(saved.filename)||!/\.png$/i.test(saved.filename))
  throw new Error('原稿の保存ファイル名が不正です。');
 const sha256=await getImageContentHash(previz.dataUrl);
 if(previz.record.image?.sha256 && previz.record.image.sha256!==sha256)
  throw new Error('保存するプレビズの画像と配置データが一致しません。');
 const record={...previz.record,image:{...previz.record.image,sha256}};
 const entries=[
  [saved.filename,bytesOf(saved.dataUrl)],
  ['プレビズ/参照.png',bytesOf(previz.dataUrl)],
  ['プレビズ/配置.json',new TextEncoder().encode(JSON.stringify(record,null,2)+'\n')],
 ];
 try{
  const status=await saveEntriesInOrder(saved,entries,()=>buildStoredArchive(entries,saveFolderName(saved)),{
   directoryHandle,download,isCurrent:()=>!signal?.aborted,
  });
  signal?.throwIfAborted();
  failedPrevizSnapshots.delete(source);
  return status;
 }catch(error){
  if(source!==undefined){
   failedPrevizSnapshots.set(source,{saved,previz,embedProduction});
   if(failedPrevizSnapshots.size>20)failedPrevizSnapshots.delete(failedPrevizSnapshots.keys().next().value);
  }
  throw error;
 }
}

export async function requestGeneratedPng(saved, {
  download = downloadImageDataUrl, isCurrent = () => true, localOutput = getLocalLayeredOutput(), signal, onSaved,
} = {}) {
  if (!isCurrent()) return 'stale';
  signal?.throwIfAborted();
  if (localOutput) {
    const file = new Blob([bytesOf(saved.dataUrl)], {type: 'image/png'});
    const receipt = await localOutput.save('png', saved, {file, filename: saved.filename, embedProduction: saved.embedProduction}, signal ?? new AbortController().signal);
    if (!receipt || receipt.sha256 !== saved.savedPngSha256) {
      throw new Error('WindowsのダウンロードフォルダーへのPNG保存を確認できませんでした。');
    }
    onSaved?.(receipt);
    return 'saved';
  }
  await requestDownload(download, saved.dataUrl, saved.filename);
  return 'requested';
}

// Only explicit final selection calls this; showing/history selection never saves.
export const createFinalImageSaver=({prepare=prepareGeneratedImageSave,write=requestGeneratedPng,download=downloadImageDataUrl,localOutput}={})=>{
 const pending=new Map(),retained=new Map(),completed=new Set(),identities=new Map();
 return async(item,version,isCurrent,signal,embedProduction=true)=>{
  if(!isCurrent())return 'stale';let key=identities.get(item.id);if(!key||key.img!==item.img||key.embedProduction!==embedProduction){key={id:item.id,img:item.img,embedProduction};identities.set(item.id,key);}
  if(completed.has(key))return 'duplicate';if(pending.has(key))return pending.get(key);
  const operation=(async()=>{let saved=retained.get(key);if(!saved){saved=await prepare(item,version,undefined,signal,{embedProduction});if(!isCurrent())return 'stale';retained.set(key,saved);if(retained.size>20)retained.delete(retained.keys().next().value);}let status;try{status=await write(saved,{download,isCurrent,localOutput,signal});}catch(error){retainFailed(item,saved);throw error;}if(status==='stale'||!isCurrent())return 'stale';completed.add(key);retained.delete(key);failedSnapshots.delete(item);if(completed.size>20)completed.delete(completed.values().next().value);return status;})();
  pending.set(key,operation);try{return await operation;}finally{pending.delete(key);if(identities.size>30)for(const [id,value] of identities){if(!pending.has(value)&&!retained.has(value))identities.delete(id);if(identities.size<=30)break;}}
 };
};
async function waitForPngPreparation(prepare, signal) {
  if (!signal) return prepare();
  signal.throwIfAborted();
  let abort;
  const cancelled = new Promise((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
  });
  try { return await Promise.race([prepare(), cancelled]); }
  finally { signal.removeEventListener('abort', abort); }
}

export async function saveImageToChosenLocation({
  prepare, source, filename, signal, embedProduction = true, picker = globalThis.window?.showSaveFilePicker?.bind(window), download = downloadImageDataUrl,
}) {
  signal?.throwIfAborted();
  let saved = failedSnapshots.get(source);
  if (saved && (saved.embedProduction ?? true) !== embedProduction) saved = undefined;
  let handle;
  if (picker) {
    try {
      // Open the picker during the click. Preparing a full-size PNG can consume user activation.
      handle = await picker({
        id: 'super-furu-manga-png', startIn: 'downloads', suggestedName: saved?.filename || filename || '漫画.png',
        types: [{ description: 'PNG画像', accept: { 'image/png': ['.png'] } }],
      });
    } catch (error) {
      if (error?.name === 'AbortError') return 'cancelled';
      throw error;
    }
  }
  signal?.throwIfAborted();
  saved ||= await waitForPngPreparation(prepare, signal);
  try {
    signal?.throwIfAborted();
    if (handle) {
      const bytes = bytesOf(saved.dataUrl);
      const stream = await handle.createWritable();
      let abortingWrite;
      const abortWrite = () => (abortingWrite ??= stream.abort().catch(() => {}));
      signal?.addEventListener('abort', abortWrite, {once: true});
      try {
        signal?.throwIfAborted();
        await stream.write(new Blob([bytes], { type: 'image/png' }));
        signal?.throwIfAborted();
        signal?.removeEventListener('abort', abortWrite);
        await stream.close();
      } catch (error) {
        await abortWrite();
        signal?.throwIfAborted();
        throw error;
      } finally {
        signal?.removeEventListener('abort', abortWrite);
      }
      if (!equalBytes(new Uint8Array(await (await handle.getFile()).arrayBuffer()), bytes)) {
        throw new Error('保存したPNGの内容が一致しません。もう一度保存してください。');
      }
    } else {
      const status = await requestGeneratedPng(saved, { download, signal });
      failedSnapshots.delete(source);
      return status;
    }
    failedSnapshots.delete(source);
    return 'saved';
  } catch (error) {
    retainFailed(source, saved);
    throw error;
  }
}
