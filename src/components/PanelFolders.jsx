import React,{useEffect,useId,useMemo,useRef,useState} from 'react';
import {readPanelStyleEditFrames} from '../lib/panel-style-edit.js';
import {outlinedRegion,regionOutline,shapePath} from '../lib/panel-outline.js';
import {panelSaveState} from '../lib/panel-save-state.js';
import PanelOutlinePicker from './PanelOutlinePicker.jsx';

const preference='manga.layerOrder.v1';
function initialMode(){
  try{return localStorage.getItem(preference)==='materials'?'materials':'panels';}
  catch{return 'panels';}
}

export default function PanelFolders({image,count:initial,busy,change,inspection}){
  const group=useId();
  const editor=useRef(null);
  const actions=useRef(null);
  const returnIndex=useRef(null);
  const [mode,setMode]=useState(initialMode);
  const [count,setCount]=useState(Number.isInteger(Number(initial))&&Number(initial)>0&&Number(initial)<=8?Number(initial):4);
  const [scan,setScan]=useState(null);
  const [edit,setEdit]=useState(0);
  const editing=edit!==0;
  useEffect(()=>{
    if(editing) editor.current?.focus();
    else if(returnIndex.current!==null){
      actions.current?.querySelectorAll('button')[returnIndex.current]?.focus();
      returnIndex.current=null;
    }
  },[editing]);
  function openEditor(number,index){
    returnIndex.current=index;
    setError('');
    setEdit(number);
  }
  const [error,setError]=useState('');
  const [hideDialogue,hide]=useState(false);
  useEffect(()=>{
    if(mode==='materials')return;
    let active=true;
    const inspect=async()=>{
      const source=inspection?.sourceImage===image&&inspection.frames.length===count?inspection:
        await readPanelStyleEditFrames(image,count,{interactive:true});
      if(!active)return;
      const {width,height,frames}=source;
      const regions=count===1?[{x:0,y:0,width,height}]:frames.map(f=>f.region);
      setScan(old=>old?.manual&&old.count===count&&old.image===image?old:{image,count,width,height,regions,shared:[],check:count>1&&frames.length&&!source.readingOrderConfirmed});
    };
    inspect().catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;};
  },[image,count,mode,inspection]);
  const ready=scan?.count===count&&scan.image===image;
  const state=useMemo(()=>panelSaveState(mode,ready?scan:null,editing,hideDialogue),
    [mode,ready,scan,editing,hideDialogue]);
  useEffect(()=>{change({image,plan:state.plan});},[image,state,change]);
  function confirm({panelNumber,outline,exclusions}){
    try{
      const region=outlinedRegion(scan,outline,exclusions);
      const regions=scan.regions.slice(),shared=scan.shared.slice();
      if(edit===9)shared.push(region);
      else regions[panelNumber-1]=region;
      setScan({...scan,regions,shared,manual:true});setEdit(0);setError('');
    }catch(e){setError(e.message);}
  }
  function choose(value){
    returnIndex.current=null;
    setMode(value);setEdit(0);setError('');
    try{localStorage.setItem(preference,value);}catch{/* Optional. */}
  }
  return <fieldset disabled={busy} className="panel-folders">
    <legend>レイヤーの整理方法</legend>
    <div className="folder-modes">
      <label>
        <input type="radio" name={group} disabled={!!edit} value="panels" checked={mode==='panels'} onChange={()=>choose('panels')}/>
        <span><strong>コマ別フォルダ</strong>コマごとに絵や台詞をまとめて編集</span>
      </label>
      <label>
        <input type="radio" name={group} disabled={!!edit} value="materials" checked={mode==='materials'} onChange={()=>choose('materials')}/>
        <span><strong>素材別レイヤー</strong>ページ全体の線や色をまとめて編集</span>
      </label>
    </div>
    {edit ? <p>整理方法やコマ数を変えるには、下の「この範囲を使う」で確定するか、「戻る」で編集を取り消してください。</p>
      : <p>SVG・レイヤー付きPSD・Windows版CLIPに反映します。PNGは変わりません。</p>}
    {mode==='materials'&&<p role="status">コマの指定は不要です。下の保存ボタンから必要な形式を選んでください。</p>}
    {mode==='panels'&&<>
      <label className="folder-count"><span>コマ数</span><select value={count} disabled={!!edit} onChange={e=>{setCount(Number(e.target.value));setError('');}}>
        {Array.from({length:8},(_,i)=><option key={i+1}>{i+1}</option>)}</select></label>
      {!ready&&!error&&<p aria-live="polite">原稿の枠を確認中…</p>}
      {ready&&<>
        {!edit&&<>
          <div role="status" className="folder-status" data-state={state.kind}>
            <strong>{state.title}</strong>
            <span>{state.description}</span>
          </div>
          <svg viewBox={'0 0 '+scan.width+' '+scan.height} style={{maxHeight:260,width:'100%'}} aria-label="保存するコマの範囲">
            <image href={image} width={scan.width} height={scan.height}/>
            {[...scan.regions,...Array(8-scan.regions.length),...scan.shared].map((r,i)=>r&&<g key={i}>
              <path d={shapePath(r.outline?r:regionOutline(r))} fill={i>=8?'#fb923c42':'#0284c721'} fillRule="evenodd"
                stroke={i>=8?'#fb923c':'#0284c7'} strokeWidth={scan.width/180}/>
              <text x={r.x+scan.width*.02} y={r.y+scan.width*.07} fontSize={scan.width*.06} stroke="white" strokeWidth={scan.width*.01}
                paintOrder="stroke" fill="#075985" fontWeight="bold">{i>=8?'共':i+1}</text>
            </g>)}
          </svg>
          {state.kind==='confirm'?<button type="button" className="folder-confirm" onClick={()=>setScan({...scan,check:false,manual:true})}>この読み順で確定</button>:null}
          <p>枠や番号が違うときは、下の番号を選んで、その番号にしたい場所を囲み直します。元の絵は変わりません。</p>
          <div className="folder-operations" ref={actions}>
            <div className="folder-actions">
              {Array.from({length:count},(_,i)=><button type="button" key={i}
                onClick={()=>openEditor(i+1,i)}>{i+1}コマ目{scan.regions[i]?'の範囲を調整':'の範囲を囲む'}</button>)}
            </div>
            <div className="folder-cross">
              <p>隣のコマにはみ出す腕や効果音は、輪郭に沿って囲むと独立したフォルダに入ります。囲んだ背景も含まれます。</p>
              <div className="folder-cross-buttons">
                <button type="button" disabled={scan.shared.length>=8} onClick={()=>openEditor(9,count)}>枠をまたぐ演出を囲む</button>
                {!!scan.shared.length&&<button type="button" onClick={()=>setScan({...scan,manual:true,shared:scan.shared.slice(0,-1)})}>直前の演出範囲を取り消す</button>}
              </div>
            </div>
          </div>
        </>}
        {!!edit&&<div className="folder-editor">
          <strong ref={editor} tabIndex={-1}>{edit===9?'枠をまたぐ演出':edit+'コマ目'}の範囲を指定</strong>
          <p>原稿上で囲み直し、下の「この範囲を使う」で確定します。「戻る」で変更を取り消せます。</p>
          {edit===9&&<p>人物や効果音を一続きに囲むと、各コマから独立します。</p>}
          <PanelOutlinePicker image={image} page={{...scan,readingOrderConfirmed:true,frames:edit===9?[]:
            scan.regions.flatMap((region,i)=>region?[{panelNumber:i+1,region}]:[])}} count={edit===9?1:count}
            panelNumber={edit===9?1:edit} onNumberChange={setEdit} disabled={busy} onConfirm={confirm}
            onCancel={()=>{setEdit(0);setError('');}} shared={edit===9} lockDraft/>
        </div>}
        <div className="folder-speech">
          <label><input type="checkbox" checked={hideDialogue} onChange={e=>hide(e.target.checked)}/>
            分離した台詞を隠す（全コマ・個別保存のみ）</label>
          <div className="speech-feedback" data-hidden={hideDialogue}>
            <div className="speech-example" aria-hidden="true">
              <span>保存後の例</span><span className="speech-balloon">{hideDialogue?'':'おはよう！'}</span>
            </div>
            <div role="status">
              <strong>{hideDialogue?'オン　吹き出しを残し、分離した台詞を隠します':'オフ　分離した台詞も表示します'}</strong>
              <p>この画面の原稿とPNGは変わりません。絵に残った文字もそのままです。</p>
              <p>{editing?'囲み直したら「この範囲を使う」を押します。「戻る」で範囲の変更を取り消せます。':
                state.kind==='ready'?'下のSVG・PSD・Windows版CLIPから選んで保存してください。':
                state.description}</p>
            </div>
          </div>
        </div>
        <p>範囲の調整は無料です。吹き出しの裏を新しく補完するときは画像API料金がかかります。</p>
      </>}
      {error&&<p role="alert">{error}</p>}
    </>}
  </fieldset>;
}
