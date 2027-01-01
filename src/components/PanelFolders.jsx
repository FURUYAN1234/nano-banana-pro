import React,{useEffect,useState} from 'react';
import {readPanelStyleEditFrames} from '../lib/panel-style-edit.js';
import {outlinedRegion,regionOutline,shapePath} from '../lib/panel-outline.js';
import {panelMap} from '../lib/panel-folders.js';
import PanelOutlinePicker from './PanelOutlinePicker.jsx';

const preference='manga.layerOrder.v1';
function initialMode(){
  try{return localStorage.getItem(preference)==='materials'?'materials':'panels';}
  catch{return 'panels';}
}

export default function PanelFolders({image,count:initial,busy,change,inspection}){
  const [mode,setMode]=useState(initialMode);
  const [count,setCount]=useState(Number.isInteger(Number(initial))&&Number(initial)>0&&Number(initial)<=8?Number(initial):4);
  const [scan,setScan]=useState(null);
  const [edit,setEdit]=useState(0);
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
  const complete=ready&&!scan.check&&Array.from({length:count},(_,i)=>scan.regions[i]).every(Boolean);
  useEffect(()=>{
    if(mode==='materials'){change({image,plan:null});return;}
    if(!complete||edit){change({image,plan:false});return;}
    const plan={width:scan.width,height:scan.height,regions:scan.regions,shared:scan.shared,hideDialogue};
    try{panelMap(plan,plan.width,plan.height);change({image,plan});}
    catch(e){change({image,plan:false,issue:e.message});}
  },[image,mode,scan,complete,edit,change,hideDialogue]);
  function confirm({panelNumber,outline,exclusions}){
    try{
      const region=outlinedRegion(scan,outline,exclusions);
      const regions=scan.regions.slice(),shared=scan.shared.slice();
      if(edit===9)shared.push(region);
      else regions[panelNumber-1]=region;
      setScan({...scan,regions,shared,manual:true});setEdit(0);setError('');
    }catch(e){setError(e.message);}
  }
  return <fieldset disabled={busy} className="my-2 p-3 rounded-lg border border-slate-600 text-sm text-slate-200 min-w-0">
    <legend className="px-1 font-bold">レイヤーの整理方法</legend>
    <select aria-label="レイヤーの整理方法" value={mode} onChange={e=>{
      setMode(e.target.value);setEdit(0);setError('');
      try{localStorage.setItem(preference,e.target.value);}catch{/* Optional. */}
    }}>
      <option value="panels">コマ別フォルダ（推奨）</option>
      <option value="materials">素材別（従来方式）</option>
    </select>
    {mode==='panels'&&<>
      <label>コマ数<select value={count} disabled={!!edit} onChange={e=>{setCount(Number(e.target.value));setError('');}}>
        {[1,2,3,4,5,6,7,8].map(n=><option key={n}>{n}</option>)}</select></label>
      {!ready&&!error&&<p aria-live="polite">原稿の枠を確認中…</p>}
      {ready&&<>
        <p className="my-1 text-xs">{complete?'SVG・レイヤー付きPSD・CLIPに反映します。':'各コマの範囲と読み順を確認してください。'}</p>
        <svg viewBox={'0 0 '+scan.width+' '+scan.height} style={{maxHeight:260,width:'100%'}} aria-label="保存するコマの範囲">
          <image href={image} width={scan.width} height={scan.height}/>
          {[...scan.regions,...Array(8-scan.regions.length),...scan.shared].map((r,i)=>r&&<g key={i}>
            <path d={shapePath(r.outline?r:regionOutline(r))} fill={i>=8?'#fb923c42':'#0284c721'} fillRule="evenodd"
              stroke={i>=8?'#fb923c':'#0284c7'} strokeWidth={scan.width/180}/>
            <text x={r.x+scan.width*.02} y={r.y+scan.width*.07} fontSize={scan.width*.06} stroke="white" strokeWidth={scan.width*.01}
              paintOrder="stroke" fill="#075985" fontWeight="bold">{i>=8?'共':i+1}</text>
          </g>)}
        </svg>
        {scan.check?<button type="button" onClick={()=>setScan({...scan,check:false,manual:true})}>この読み順で確定</button>:null}
        {!edit?<div className="flex flex-wrap gap-1">
          {Array.from({length:count},(_,i)=><button type="button" key={i} style={{width:'auto',padding:'5px 9px'}}
            onClick={()=>setEdit(i+1)}>{i+1}コマ目{scan.regions[i]?'を調整':'を囲む'}</button>)}
          <button type="button" disabled={scan.shared.length>=8} onClick={()=>setEdit(9)}>枠をまたぐ演出を囲む</button>
          {!!scan.shared.length&&<button type="button" onClick={()=>setScan({...scan,manual:true,shared:scan.shared.slice(0,-1)})}>直前の演出範囲を取り消す</button>}
        </div>:<>
          {edit===9&&<p>人物や効果音を一続きに囲むと、各コマから独立します。</p>}
          <PanelOutlinePicker image={image} page={{...scan,readingOrderConfirmed:true,frames:edit===9?[]:
            scan.regions.flatMap((region,i)=>region?[{panelNumber:i+1,region}]:[])}} count={edit===9?1:count}
            panelNumber={edit===9?1:edit} onNumberChange={setEdit} disabled={busy} onConfirm={confirm}
            onCancel={()=>{setEdit(0);setError('');}} shared={edit===9}/>
        </>}
        <label className="flex items-center gap-2 mt-2"><input type="checkbox" checked={hideDialogue} onChange={e=>hide(e.target.checked)}/>
          個別保存で分離した全コマの台詞を非表示</label>
        <p className="text-xs">輪郭の調整は追加料金なし。絵に残った文字はそのままです。</p>
      </>}
      {error&&<p role="alert">{error}</p>}
    </>}
  </fieldset>;
}
