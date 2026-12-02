import React from 'react';
import { Download } from 'lucide-react';
import { prepareLayeredSvg, downloadLayeredSvg } from '../lib/layered-svg-save.js';
import { prepareLayeredPsd } from '../lib/layered-psd-save.js';
import { createGeneratedImageNames } from '../lib/generated-image-save.js';
import { getScenarioPanelBlocks } from '../lib/scenario-validation.js';
import { extractDialogueOnly } from '../lib/panel-utils.js';
import { readBubbleTextValues } from '../lib/bubble-text.js';
import { selectGenerationMetadataContext } from '../lib/generation-history.js';
import { editBalloonBackground } from '../lib/svg-background-edit.js';
import { beginApiWork, getApiWorkSignal } from '../lib/api-work-cancellation.js';
import { resolveOpenAIImageOption } from '../lib/openai-image-settings.js';

const layers = '絵のラスター＋絵のベクター＋フキダシのベクター';
const idle = { kind: 'idle', elapsed: 0 };
function savedDialogue(item,castList) {
  const metadata=selectGenerationMetadataContext(item);
  if(!metadata)return [];
  const scenario=metadata.scenario||'';
  const panels=getScenarioPanelBlocks(scenario);
  const fromScript=panels.flatMap(panel=>extractDialogueOnly(panel.text,castList||'',{asEntries:true}));
  if(fromScript.length)return fromScript;
  return readBubbleTextValues(metadata.finalPrompt||'').map(({text})=>({text}));
}
export default function LayeredSvgSaveButton({source,historyItem,castList,provider,quality,busy}){
  const active=React.useRef(null);
  const cache=React.useRef(null);
  const resetTimer=React.useRef(null);
  const identity=React.useMemo(()=>({source,provider,quality}),[source,provider,quality]);
  const helpId=React.useId();
  const [report,setReport]=React.useState(null);
  const [psdSummary,setPsdSummary]=React.useState(null);
  const status=report?.identity===identity?report:idle;
  const running=status.kind==='working';
  React.useEffect(()=>()=>{
    active.current?.abort();
    active.current=null;
    cache.current=null;
    clearTimeout(resetTimer.current);
  },[identity]);
  const save=async(event)=>{
    const format=event.currentTarget.dataset.format;
    if(!source || active.current || busy)return;
    clearTimeout(resetTimer.current);
    const session=new AbortController();
    active.current=session;
    if(cache.current?.identity!==identity)cache.current={identity};
    const page=cache.current;
    let regenerate=status.kind==='error' && status.retry==='regenerate';
    const start=performance.now(),elapsed=()=>Math.floor((performance.now()-start)/1000);
    const setStatus=value=>{if(!session.signal.aborted)setReport({identity,format,...value});};
    setStatus({kind:'working',phase:'画像変換中',elapsed:0});
    const timer=setInterval(()=>setReport(previous=>
      previous?.identity===identity && previous.kind==='working' && previous.elapsed!==elapsed()
        ? {...previous,elapsed:elapsed()} : previous),250);
    try{
      const expected=savedDialogue(historyItem,castList);
      const signature=JSON.stringify(expected);
      const filename=createGeneratedImageNames({...historyItem,img:source}).filename.replace(/\.png$/i,'.'+format);
      const onProgress=phase=>setStatus({kind:'working',phase,elapsed:elapsed()});
      beginApiWork(format==='psd'?'layered_psd_export':'layered_svg_export');
      const signal=getApiWorkSignal(session.signal);
      if(!page.file || page.signature!==signature){
        const workerUrl=new URL(import.meta.env.BASE_URL+'svg-export/manga-svg-worker.mjs',document.baseURI);
        const {file}=await prepareLayeredSvg({source,expected,workerUrl,signal,
          editBackground:async input=>{
            if(!page.edit || regenerate) {
              page.edit=await editBalloonBackground(input,{provider,quality,signal});
              regenerate=false;
            }
            return page.edit;
          },
          onProgress
        });
        signal.throwIfAborted();
        page.file=file;page.signature=signature;
        page.psd=null;
      }
      if(format==='psd' && !page.psd){
        onProgress('PSD変換中');
        page.psd=await prepareLayeredPsd(page.file,{signal,onProgress});
      }
      signal.throwIfAborted();
      if(format==='psd')setPsdSummary({identity,balloonCount:page.psd.balloonCount,editableTextCount:page.psd.editableTextCount});
      downloadLayeredSvg(format==='psd'?page.psd.file:page.file,filename);
      setStatus({kind:'complete',elapsed:elapsed()});
      resetTimer.current=setTimeout(()=>setReport({identity,kind:'idle'}),3000);
    }catch(e){
      if(!session.signal.aborted){
        const retry=e.code==='SVG_EDIT_REJECTED'||regenerate?'regenerate':(page.file||page.edit)?'local':'initial';
        setStatus({kind:'error',retry,message:e.message||'変換に失敗しました。',elapsed:elapsed()});
      }
    }finally{
      clearInterval(timer);
      if(active.current===session)active.current=null;
    }
  };
  const psd=psdSummary?.identity===identity?psdSummary:null;
  return <>{['svg','psd'].map(format=>{
    const current=status.format===format?status:idle;
    const type=format.toUpperCase(), working=current.kind==='working', complete=current.kind==='complete';
    const label=working?current.phase:complete?type+'変換完了・ダウンロード開始':
      current.kind==='error'?(current.retry==='regenerate'?'背景を再生成して保存（API料金あり）':
        current.retry==='local'?type+'変換を再試行（追加料金なし）':type+'保存を再試行'):type+'を保存';
    return <button type="button" key={format} onClick={save} disabled={!source||running||busy}
      aria-busy={working} aria-describedby={helpId} className="manga-layered-svg-save" data-format={format} data-state={current.kind}>
      <Download size={15} aria-hidden="true" />
      <span>{label}</span>
      {working||complete
        ? <strong className="manga-svg-elapsed">合計{current.elapsed}秒{working?'経過':''}</strong>
        : current.kind==='error' && current.retry!=='initial'?null:<span className="manga-svg-layers">（{layers}）</span>}
    </button>;
  })}<p id={helpId} className="mt-1 text-xs text-slate-300">{status.kind==='error'&&<span role="alert">{status.message} </span>}
    線の太さの推定とSVG・PSDへの変換は端末内で行います（API不要）。
    フキダシの裏を新しく描き足すときだけ、{provider==='openai'?resolveOpenAIImageOption(quality).label:'Gemini'}の画像編集APIを使います（有料）。
    新しい顔を検出した部分は端末内で補完・再検査します。同じ原稿・設定では、SVGとPSDが復元画像を共用します。
    {psd && <span> PSDの編集用台詞は{psd.balloonCount}個中{psd.editableTextCount}個です。
      {psd.balloonCount>psd.editableTextCount && '未照合の'+(psd.balloonCount-psd.editableTextCount)+'個は印刷字形で保存しました。'}</span>}</p></>;
}
