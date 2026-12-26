import {buildStoredArchive,downloadGeneratedImageArchive} from './generated-image-save.js';
import {serializeGeneratedImageMetadata} from './generated-image-metadata.js';

export async function downloadPrint(plan,read,signal,progress,production){
  const worker=new Worker(new URL('./print-raster.worker.js',import.meta.url),{type:'module'});
  const entries=[];
  let bytes=0;
  try{
    for(const page of plan.pages){
      signal.throwIfAborted();
      progress(page.index+1);
      const source=await read(page.index);
      const files=await new Promise((resolve,reject)=>{
        signal.throwIfAborted();
        const abort=()=>reject(signal.reason);
        const fail=()=>reject(Error('印刷用画像を処理できません。用紙寸法や空きメモリを確認してください。'));
        signal.addEventListener('abort',abort,{once:true});
        worker.onerror=fail;
        worker.onmessage=({data})=>{
          signal.removeEventListener('abort',abort);
          if(data.error)fail();
          else resolve(data.files);
        };
        worker.postMessage({source,geometry:page.geometry,color:plan.color,formats:plan.formats,tiffMarks:plan.tiffMarks});
      });
      for(const [extension,data] of files){
        bytes+=data.length;
        if(bytes>512*1024*1024)throw Error('ブラウザーでは一度に512MBまでです。ページを分けるかWindows版で保存してください。');
        entries.push([plan.profile+'-'+String(page.first).padStart(4,'0')+'.'+extension,data]);
      }
    }
    signal.throwIfAborted();
    if(production){
      const json=new TextEncoder().encode(serializeGeneratedImageMetadata(production));
      if(bytes+json.length>512*1024*1024)throw Error('制作情報を含めるとZIPの上限を超えます。保存形式を減らしてください。');
      entries.push(['production-page0001.json',json]);
    }
    const [name,data]=entries[0];
    const {blob,filename}=entries.length>1?buildStoredArchive(entries,'manga-'+plan.profile):
      {blob:new Blob([data],{type:name.endsWith('.tif')?'image/tiff':'image/png'}),filename:name};
    downloadGeneratedImageArchive(blob,filename);
    return filename;
  }finally{worker.terminate();}
}
