import {getGeometry,planPrintExport} from './print-plan.js';
import {detectPanelFrame} from './panel-frame.js';
import {downloadPrint} from './browser-print.js';
import {prepareGeneratedImageProductionMetadata} from './generated-image-save.js';

export function printResultMessage({directory,files=[]}) {
  const lines=files.find(file=>file.lettering)?.lettering;
  const path='保存先　'+directory;
  if(!lines)return path;
  const {matched,total}=lines;
  const remainder=total-matched;
  return 'CLIPの台詞'+total+'件のうち'+matched+'件を編集用文字に分離しました。'
    +(remainder?'残り'+remainder+'件は原画と台本を照らし合わせてください。':'')+'　'+path;
}

async function png(source,signal) {
  if(!/^(data:image\/(png|jpeg|webp);base64,|blob:)/i.test(source))throw new Error('ローカルの原稿を選択してください。');
  const data=await (await fetch(source,{signal})).blob();
  if(data.type==='image/png')return data;
  const img=await createImageBitmap(data);
  try {
    const canvas=new OffscreenCanvas(img.width,img.height);
    canvas.getContext('2d').drawImage(img,0,0);
    return await canvas.convertToBlob({type:'image/png'});
  } finally {img.close();}
}

// Manual export renders the placement chosen for this page. The skill API
// still requires its own verified frame and aspect-ratio decisions.
export function pageForPrint(page,geometry) {
  const alignment=geometry?.alignment;
  return alignment?{...page,panelFrame:alignment.rect,panelConfirmed:true,stretchApproved:alignment.distorted}:page;
}

export async function preparePrintPage(page,settings) {
  if(!page.width||!page.height){
    const bitmap=await createImageBitmap(await (await fetch(page.img)).blob());
    page={...page,width:bitmap.width,height:bitmap.height};
    bitmap.close();
  }
  let geometry=getGeometry(settings,page);
  if(geometry.alignment&&!page.panelFrame){
    const found=await detectPanelFrame(page.img);
    if(!found)throw Object.assign(new Error('外枠を検出できません。「用紙・配置・書き出し設定を変更」で原画をドラッグして囲むか、数値で範囲を指定してください。'),{code:'PRINT_AUTO_FRAME'});
    page={...page,...found};
    geometry=getGeometry(settings,page);
  }
  const input=pageForPrint(page,geometry);
  return {input,preview:planPrintExport([input],settings)};
}

// Retry a lost response with the same request ID. A change to the image or
// its settings always starts a separate plan.
export async function writePrintFiles({page,settings,output,attempt,signal,notify,productionItem,appVersion}) {
  const call=(name,body)=>output.print(name,body,signal);
  if(!attempt.plan){
    notify('原稿を照合中…');
    const {input,preview}=await preparePrintPage(page,settings);
    const {img,...values}=input;
    const source=await png(img,signal);
    let production;
    if(productionItem){
      const dataUrl=img.startsWith('data:image/png;base64,')?img:await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result);
        reader.onerror=()=>reject(reader.error);
        reader.readAsDataURL(source);
      });
      production=await prepareGeneratedImageProductionMetadata({...productionItem,img:dataUrl},appVersion,signal);
    }
    signal.throwIfAborted();
    if(!output){
      const name=await downloadPrint(preview,()=>source,signal,()=>notify('原稿を作成中…'),production);
      return 'ダウンロードを開始しました。'+name;
    }
    const info=await call('source',source);
    const plan=await call('plan',{pages:[{...values,...info}],options:settings,production});
    if(production&&!plan.production)throw Object.assign(new Error('制作情報JSONを保存するにはWindows版を更新して起動し直してください。'),{code:'PRINT_PRODUCTION'});
    attempt.plan=plan;
  }
  const {planId,fingerprint}=attempt.plan;
  const previous=attempt.job;
  const resume=['failed','interrupted','cancelled'].includes(previous?.state);
  notify('原稿を保存中…');
  attempt.job=await call(resume?'resume':'start',{planId,fingerprint,requestId:attempt.requestId,jobId:previous?.id});
  while(['running','cancelling'].includes(attempt.job.state)){
    await new Promise(resolve=>setTimeout(resolve,900));
    signal.throwIfAborted();
    const jobId=attempt.job.id;
    try{
      attempt.job=await call('status',{jobId});
    }catch(error){
      // A broken connection while reading a receipt does not mean the write failed.
      if(!(error instanceof TypeError)||signal.aborted)throw error;
      notify('保存先を再確認中…');
      await new Promise(resolve=>setTimeout(resolve,1200));
      signal.throwIfAborted();
      attempt.job=await call('status',{jobId});
    }
  }
  const result=attempt.job;
  if(result.state==='completed'&&result.result?.directory)return printResultMessage(result.result);
  if(result.state==='cancelled')throw new Error('保存を中止しました。');
  throw Object.assign(new Error('保存に失敗しました。'),{code:result.error?.code});
}
