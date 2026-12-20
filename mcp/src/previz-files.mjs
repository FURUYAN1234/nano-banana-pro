import {promises as fs} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {assertNoSecrets,MangaControlError} from '../../src/lib/mcp/contract.js';
import {selectMangaPrevizExport} from '../../src/lib/manga-previz-export.js';

export const previzDirectory = 'プレビズ';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const safePngName = value => typeof value === 'string' && value.endsWith('.png') && !/[<>:"/\\|?*\x00-\x1f]/.test(value);
const changed = cause => new MangaControlError('EXPORTED_PREVIZ_CHANGED','Saved 3D background reference PNG or camera JSON differs from its recorded version.',{cause});

export function describePreviz(pngName,{png,json}) {
 if (!safePngName(pngName)) throw new MangaControlError('EXPORT_STATE_INVALID','Unsafe 3D background reference filename.');
 return {
  pngRelativePath:`${previzDirectory}/${pngName}`,
  jsonRelativePath:`${previzDirectory}/${pngName.slice(0,-4)}.json`,
  pngSha256:sha(png),
  jsonSha256:sha(json),
 };
}

export function matchesPreviz(left,right) {
 return !left&&!right || Boolean(left&&right&&Object.keys(left).length===4&&Object.keys(right).length===4&&
  left.pngRelativePath===right.pngRelativePath&&left.jsonRelativePath===right.jsonRelativePath&&
  left.pngSha256===right.pngSha256&&left.jsonSha256===right.jsonSha256);
}

export async function readVerifiedPreviz(store,book,pngName,receipt) {
 if (!receipt) return null;
 if (!safePngName(pngName)||!validHash(receipt.pngSha256)||!validHash(receipt.jsonSha256)||
     receipt.pngRelativePath!==`${previzDirectory}/${pngName}`||
     receipt.jsonRelativePath!==`${previzDirectory}/${pngName.slice(0,-4)}.json`) throw changed();
 const folder=path.join(book,previzDirectory);
 try {
  await store.rejectLinkedFile(folder);
  const read = async (extension,maxBytes) => {
   const file=path.join(folder,pngName.slice(0,-4)+extension);
   await store.rejectLinkedFile(file);
   const stat=await fs.stat(file);
   if(!stat.isFile()||stat.size>maxBytes)throw changed();
   return fs.readFile(file);
  };
  const [png,json]=await Promise.all([read('.png',50_000_000),read('.json',128_000)]);
  if (!matchesPreviz(receipt,describePreviz(pngName,{png,json}))) throw changed();
  const record=JSON.parse(json);
  const selected=selectMangaPrevizExport([{role:'background_3d_reference',dataUrl:`data:image/png;base64,${png.toString('base64')}`,previz:record}]);
  if (!selected||!isDeepStrictEqual(selected.record,record)||record.image.sha256!==receipt.pngSha256) throw changed();
  assertNoSecrets(record);
  return {png,json};
 } catch (cause) {
  if (cause.code==='EXPORTED_PREVIZ_CHANGED') throw cause;
  throw changed(cause);
 }
}

export async function preparePreviz(store,inputImages) {
 const selected=selectMangaPrevizExport(inputImages);
 if (!selected) return null;
 const image=selected.assetRef??await store.assets.dehydrate(selected.dataUrl);
 const recorded=selected.record.image;
 if (image?.mimeType!=='image/png'||image.width!==recorded.width||image.height!==recorded.height||
     recorded.sha256&&recorded.sha256!==image.sha256) {
  throw new MangaControlError('EXPORT_PREVIZ_INVALID','The 3D background reference must match the submitted PNG.');
 }
 assertNoSecrets(selected.record);
 const record={...selected.record,image:{...recorded,sha256:image.sha256}};
 return {png:await store.assets.readBytes(image),json:Buffer.from(JSON.stringify(record,null,2)+'\n','utf8')};
}

// A repair inherits only the exact initial image named as its repair source.
// Ignore any stage in unrelated history or in the editable page setup.
export function priorPrevizInputs(inputImages,history) {
 const source=inputImages?.find(entry=>entry.role==='repair_source')?.dataUrl;
 if (!source?.sha256) return null;
 return history?.find(entry=>entry.img?.sha256===source.sha256)?.metadataContext?.inputImages??null;
}
