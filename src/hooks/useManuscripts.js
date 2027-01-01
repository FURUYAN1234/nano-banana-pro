import {useState,useRef} from 'react';
import {availablePrintFormats,reconcileDialogue} from '../lib/print-plan.js';
import {getLocalLayeredOutput} from '../lib/local-layered-output.js';
import {selectGenerationMetadataContext,isRejectedGeneration} from '../lib/generation-history.js';
import {getScenarioPanelBlocks} from '../lib/scenario-validation.js';
import {extractDialogueOnly} from '../lib/panel-utils.js';
import {readBubbleTextValues} from '../lib/bubble-text.js';
import {writePrintFiles} from '../lib/manual-print.js';
import {changePaper,defaultPageFit,resetPlacement} from '../lib/manuscript-selection.js';

export function pageFrom(item,castList) {
  const meta=selectGenerationMetadataContext(item);
  const script=getScenarioPanelBlocks(meta?.scenario||'').flatMap(p=>extractDialogueOnly(p.text,castList||'',{asEntries:true}));
  const dialogue=reconcileDialogue(script,readBubbleTextValues(meta?.finalPrompt||'')).map(row=>({
    ...row,original:row.text,size:32,vertical:true,erase:true,
  }));
  return {id:String(item.id??crypto.randomUUID()),img:item.img,dialogue,name:item.name||meta?.scenario?.match(/^Title:\s*(.+)$/m)?.[1]};
}

// The paper at the beginning is a default. A change in STEP4 belongs to
// the displayed image only, and never affects the next drawing request.
export function useManuscripts(source,castList,history,{drawingPaper:base,changeDrawingPaper:setBase,paperError}) {
  const [choices,choose]=useState(()=>new Map());
  const [editing,edit]=useState(null);
  const [progress,setProgress]=useState(null);
  const attempt=useRef(null);
  const displayed=history.find(item=>item.img===source);
  const key=displayed?.id??source;
  const originalPaper=displayed?.workflowSource?.drawingPaper??base;
  const selected=choices.get(key);
  const output=getLocalLayeredOutput();
  const settings=selected?.settings||{...originalPaper,formats:availablePrintFormats(originalPaper.profile,Boolean(output))};
  const defaults={
    settings:base,
    error:paperError,
    paper:profile=>setBase(changePaper(base,profile)),
    update:patch=>setBase({...base,...patch}),
  };
  function remember(settings,page){
    // Retain only settings for live history entries. Never keep the large PNG
    // alive through the saved dialogue boxes after its history entry is gone.
    const live=new Set(history.map(item=>item.id));
    const next=new Map([...choices].filter(([id])=>live.has(id)));
    next.set(key,{settings,page:page&&{...page,img:undefined}});
    choose(next);
  }
  function current(item){
    if(!source||source!==item?.img||isRejectedGeneration(item))return null;
    const page=selected?.page?{...selected.page,img:source}:{...pageFrom(item,castList),fit:defaultPageFit(settings.profile)};
    return {source,page,settings};
  }
  function editOne(item,previewFit){
    if(attempt.current?.active)return;
    const draft=current(item);
    if(!draft)return;
    if(settings.profile!=='original'&&['inner','match'].includes(previewFit)){
      draft.focusFit=true;
      if(draft.page.fit!==previewFit)draft.page=resetPlacement({...draft.page,fit:previewFit});
    }
    edit(draft);
  }
  function finishOne(saved){
    if(saved&&editing?.source===source){
      remember(saved.settings,saved.page);
      setProgress(null);
      attempt.current=null;
    }
    edit(null);
  }
  async function save(item,includeProduction=false,appVersion,plan){
    if(attempt.current?.active||editing)return;
    const draft=current(item);
    if(!draft)return;
    const identity=selected||originalPaper;
    if(attempt.current?.key!==key||attempt.current.folderPlan!==plan||attempt.current.identity!==identity||attempt.current.includeProduction!==includeProduction){
      attempt.current={key,identity,folderPlan:plan,includeProduction,requestId:crypto.randomUUID()};
    }
    const task=attempt.current;
    task.active=true;
    task.abort=new AbortController();
    const notify=message=>setProgress({key,message,busy:true});
    try{
      const message=await writePrintFiles({...draft,page:plan?{...draft.page,panelFolders:plan}:draft.page,output,attempt:task,signal:task.abort.signal,notify,
        productionItem:includeProduction?item:null,appVersion});
      setProgress({key,message});
      attempt.current=null;
    }catch(error){
      setProgress({key,code:error.code,message:task.abort.signal.aborted?'保存を中止しました。':error.message,retry:Boolean(task.plan)});
      task.active=false;
    }
  }
  async function cancel(){
    const task=attempt.current;
    if(!task?.active)return;
    if(!task.job){task.abort.abort();return;}
    try{await output.print('cancel',{jobId:task.job.id},AbortSignal.timeout(15000));}
    catch{setProgress({...progress,message:'中止要求を確認できません。保存状況を確認中…'});}
  }
  return {defaults,settings,originalPaper,fit:selected?.page?.fit||defaultPageFit(settings.profile),editing:editing?.source===source?editing:null,key,
    editOne,finishOne,
    save,cancel,saving:Boolean(progress?.busy),progress:progress?.key===key?progress:null};
}
