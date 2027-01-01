import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Download, X} from 'lucide-react';
import {changePaper,defaultPageFit,resetPlacement} from '../lib/manuscript-selection.js';
import {availablePrintFormats,printProfiles,getGeometry,planPrintExport,toPixels} from '../lib/print-plan.js';
import {getLocalLayeredOutput} from '../lib/local-layered-output.js';
import {adjustPanelFrame,detectPanelFrame} from '../lib/panel-frame.js';
import {pageForPrint} from '../lib/manual-print.js';
import './PrintExport.css';

const errors={
  PRINT_AWARD:'この応募用設定では台詞あり・なしの両方を2値のPSDまたはTIFFで保存します。EX用の一冊は別に保存してください。',
  PRINT_PANEL:'外枠の位置と幅・高さを原画の範囲内で指定してください。',
  PRINT_STRETCH:'縦横比を保つには「余白で調整」を選択してください。四辺を合わせる場合は、比率の変更を確認してください。',
  PRINT_CHANGED:'保存途中のデータが変わりました。元のファイルを保護するため、新しい保存先でやり直してください。',
  PRINT_INTERRUPTED:'前回の処理が中断されました。確認済みのファイルから再開できます。',
  PRINT_FONT:'利用できる日本語フォントを選んでください。',PRINT_GLYPH:'書体に含まれない文字があります。別のフォントを指定してください。',
  PRINT_OVERFLOW:'文字が枠に入りません。文字を小さくするか改行・範囲を調整してください。',
  PRINT_DIALOGUE_UNCONFIRMED:'台詞と白く消す範囲を確認してください。',PRINT_BOX:'台詞の範囲を原稿内に指定してください。',
  PRINT_MARKS:'トンボを置く余白がありません。用紙を広げるか、TIFFのトンボを外してください。',
  PRINT_INPUT_SIZE:'原画の上限は3200万画素です。',PRINT_OUTPUT_SIZE:'指定寸法は出力上限を超えます。',
  PRINT_TONE:'網点の重ね掛けを避けるため、各ページの原画を確認してください。',
  PRINT_CROP:'裁ち切り位置を確認してください。',PRINT_DPI:'解像度を72〜1200の整数で指定してください。',
  PRINT_FRAME:'内枠・仕上がり・裁ち落としが用紙内に収まるか確認してください。',
  PRINT_FORMAT:'保存形式を選択してください。',PRINT_SPACE:'保存先の空き容量が足りません。',
  PRINT_STALE:'原稿が変更されました。もう一度保存内容を確認してください。',
  PRINT_WRITE:'保存先と空き容量を確認してください。',CLIP_SETUP_REQUIRED:'Windows版を start_app.bat で起動してください。',
};
const suggested=['游明朝','游明朝 Demibold','游ゴシック','メイリオ','ＭＳ 明朝','ＭＳ ゴシック','Yu Mincho','Yu Gothic','Meiryo','MS Mincho','MS Gothic'];
const freeFonts=[['BIZ UD明朝','読みやすい明朝体','googlefonts/morisawa-biz-ud-mincho'],
  ['Klee One','自然な手書き','fontworks-fonts/Klee'],['Reggae One','力強いセリフ','fontworks-fonts/Reggae']];
const frameLabels={width:'用紙幅',height:'用紙高',trimWidth:'仕上がり幅',trimHeight:'仕上がり高',innerWidth:'内枠幅',innerHeight:'内枠高',bleed:'裁ち落とし',dpi:'解像度（dpi）'};
const handles={nw:'左上',n:'上',ne:'右上',e:'右',se:'右下',s:'下',sw:'左下',w:'左'};
const pct=n=>n*100+'%';
const fitBox=(r)=>({left:pct(r.x),top:pct(r.y),width:pct(r.w),height:pct(r.h)});
function Choice({label,value,onChange,values}) {
  return <label>{label}<select value={value} onChange={e=>onChange(e.target.value)}>
    {Object.entries(values).map(([v,name])=><option key={v} value={v}>{name}</option>)}</select></label>;
}
function Check({on,change,children}) {
  return <label className="pr-check"><input type="checkbox" checked={Boolean(on)} onChange={e=>change(e.target.checked)}/>{children}</label>;
}
const paperChangeHint='用紙を変えると、内枠の比率によっては余白が増えます。四辺をそろえると絵が伸び縮みすることがあります。';
const customPaperHint='「カスタム」では用紙・仕上がり・内枠の幅と高さ、裁ち落とし、解像度の8項目を指定できます。';
const fitOptions=[
  ['inner','余白で調整','絵の縦横比を保ち、内枠に収めます。'],
  ['match','縦横比を変えて調整','四辺を内枠に合わせます。絵が伸び縮みする場合があります。'],
];
function FrameFit({fit,change,alignment}) {
  return <fieldset className="pr-fit">
    <legend>内枠への合わせ方</legend>
    {fitOptions.map(([value,label,hint])=><label key={value}>
      <input type="radio" name="frame-fit" value={value} checked={fit===value} onChange={()=>change(value)}/>
      <span>{label}<small>{hint}</small>
        {value===fit&&alignment&&<small aria-live="polite">{fit==='inner'?
          '余白の合計　横 '+alignment.extraWidth+' px・縦 '+alignment.extraHeight+' px':
          alignment.distorted?'横方向の比率　'+(alignment.stretch>0?'+':'')+alignment.stretch.toFixed(2)+'％':'比率の変更は不要です。'}</small>}
      </span>
    </label>)}
  </fieldset>;
}
function FontSelect({fonts,value,onChange,inherit}) {
  const recent=suggested.filter(name=>fonts.includes(name));
  return <label>{inherit?'この台詞の書体':'作品の基本書体'}
    <select value={value||''} onChange={e=>onChange(e.target.value)}>
      <option value="">{inherit?'作品の基本書体を使う':'書体を選択'}</option>
      {value&&!fonts.includes(value)&&<option disabled value={value}>未導入 · {value}</option>}
      {recent.length>0&&<optgroup label="このPCの日本語書体">{recent.map(f=><option key={f}>{f}</option>)}</optgroup>}
      <optgroup label="その他の書体">{fonts.filter(f=>!recent.includes(f)).map(f=><option key={f}>{f}</option>)}</optgroup>
    </select></label>;
}
function Editor({output,close:closeDialog,initial}) {
  const [settings,setSettings]=useState(initial.settings);
  const [page,setPage]=useState(initial.page);
  const [line,setLine]=useState(0);
  const [frameStatus,setFrameStatus]=useState('');
  const [previousFrame,setPreviousFrame]=useState(null);
  const filterId=React.useId().replace(/[^a-z0-9_-]/gi,'');
  const [guideChoice,setGuideChoice]=useState(null),[show,setShow]=useState(false);
  const [fonts,setFonts]=useState([]),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
  const [draftName,setDraftName]=useState('');
  const [profiles,setProfiles]=useState(()=>{
    try {
      const rows=JSON.parse(localStorage.getItem('manga.print.paper.v1')||'[]');
      if(Array.isArray(rows))return rows.filter(row=>row&&typeof row.name==='string'&&row.custom&&
        Object.keys(frameLabels).every(k=>Number.isFinite(row.custom[k]))).slice(0,32);
    }catch { /* Storage is optional. */ }
    return [];
  });
  const drag=useRef(null),dialog=useRef(null);
  const close=()=>closeDialog(null);
  const rows=page.dialogue, current=rows[line];
  const needText=output&&(settings.mode==='editable'||settings.variant!=='with');
  const previewImage=useRef(null);
  // Size containment can suppress the image inside the dialog after a paper change.
  // Measure the placed artwork, including any part beyond the paper edge.
  React.useLayoutEffect(()=>{
    const element=previewImage.current;
    if(!needText||!element)return;
    const update=width=>element.style.setProperty('--pr-art-width',width+'px');
    update(element.getBoundingClientRect().width);
    const observer=new ResizeObserver(([entry])=>update(entry.contentRect.width));
    observer.observe(element);
    return ()=>observer.disconnect();
  },[needText]);
  const award=settings.profile==='shincomi';
  const formats=availablePrintFormats(settings.profile,Boolean(output));
  const reload=useCallback(async()=>{
    try{
      const {fonts}=await output.print('fonts',null,AbortSignal.timeout(120000));
      setFonts(fonts);
      setSettings(old=>({...old,font:old.font||suggested.find(f=>fonts.includes(f))||''}));
    }catch(e){setNotice(errors[e.code]||e.message);}
  },[output]);
  useEffect(()=>{
    if(!output||settings.mode!=='editable')return;
    let active=true;
    queueMicrotask(()=>{if(active)void reload();});
    return ()=>{active=false;};
  },[output,reload,settings.mode]);
  useEffect(()=>{
    const modal=dialog.current;
    modal.showModal();
    if(initial.focusFit)modal.querySelector('.pr-fit input:checked')?.focus();
    return ()=>{modal.close();};
  },[initial.focusFit]);
  const reset=()=>setNotice('');
  const setting=patch=>{
    reset();
    if(patch.profile){
      patch={...patch,formats:availablePrintFormats(patch.profile,Boolean(output))};
      setGuideChoice(null);
    }
    if(patch.custom||patch.formats&&!patch.formats.includes('tif'))patch={...patch,tiffMarks:false};
    if(patch.profile||patch.custom||patch.fit||patch.start||patch.binding)
      setPage(old=>resetPlacement(patch.profile||patch.custom
        ? {...old,fit:defaultPageFit(patch.profile||settings.profile)} : old));
    setSettings(old=>({...old,...patch}));
  };
  const update=patch=>{
    reset();
    if(patch.panelFrame){
      setFrameStatus('指定した外枠を反映しました。');
      if(patch.panelFrame!==previousFrame)setPreviousFrame(frame);
      else setPreviousFrame(null);
      if(!patch.strokePx)patch.strokePx=undefined;
    }
    setPage(old=>({...old,...patch}));
  };
  const writeProfiles=list=>{
    try {localStorage.setItem('manga.print.paper.v1',JSON.stringify(list));setProfiles(list);setNotice('用紙設定を更新しました。');}
    catch {setNotice('このブラウザーでは用紙設定を保存できません。');}
  };
  const edit=patch=>update({checked:false,dialogue:rows.map((r,i)=>i===line?{...r,...patch}:r)});
  const clearPlacement={cropApproved:false,stretchApproved:false,panelConfirmed:false};
  const frame=page.panelFrame||{x:0,y:0,w:page.width,h:page.height};
  const profile=printProfiles.find(p=>p.id===settings.profile);
  const fit=page.fit||profile?.fit||settings.fit;
  const framed=settings.profile!=='original'&&['inner','match'].includes(fit);
  const place=fit=>{setGuideChoice(null);update({fit,...clearPlacement});};
  // A manual frame always wins over a late detection result.
  useEffect(()=>{
    if(!framed||!page.width||page.panelFrame||page.probed)return;
    let disposed=false;
    detectPanelFrame(page.img).catch(()=>null).then(proposal=>{
      if(disposed)return;
      setPage(p=>p.id===page.id&&!p.panelFrame?
        {...p,...proposal,probed:true}:p);
    });
    return ()=>{disposed=true;};
  },[framed,page.id,page.img,page.width,page.panelFrame,page.probed]);
  async function suggest() {
    setBusy(true);setFrameStatus('外枠を検出中…');
    try {
      const found=await detectPanelFrame(page.img);
      const same=found&&['x','y','w','h'].every(k=>found.panelFrame[k]===frame[k]);
      if(found&&!same)update({...found,...clearPlacement});
      if(same)update({contentBox:found.contentBox,heading:found.heading,strokePx:found.strokePx});
      setFrameStatus(found?(same?'再検出しました。現在の外枠と一致しています。':'検出した外枠を反映しました。'):
        '四辺を検出できません。下の原画で左上から右下までドラッグしてください。');
    } catch {setFrameStatus('検出に失敗しました。下の原画で外枠を囲んでください。');}
    finally {setBusy(false);}
  }
  const frameDrag=useRef(null);
  const [outline,setOutline]=useState(null);
  function markFrame(e,end) {
    if(!frameDrag.current||busy)return;
    const [x,y]=pos(e),{start:[a,b],handle,initial:box}=frameDrag.current;
    if(handle){
      const next=adjustPanelFrame(box,handle,(x-a)*page.width,(y-b)*page.height,page.width,page.height);
      if(!end){setOutline(next);return;}
      frameDrag.current=null;setOutline(null);
      if(next.x!==box.x||next.y!==box.y||next.w!==box.w||next.h!==box.h)update({panelFrame:next,...clearPlacement});
      return;
    }
    const x0=Math.round(Math.min(x,a)*page.width),y0=Math.round(Math.min(y,b)*page.height);
    const w=Math.round(Math.max(x,a)*page.width)-x0,h=Math.round(Math.max(y,b)*page.height)-y0;
    const next={x:x0,y:y0,w,h};
    if(!end){setOutline(next);return;}
    frameDrag.current=null;setOutline(null);
    if(w>1&&h>1)update({panelFrame:next,...clearPlacement});
  }
  function pos(e) {
    const b=e.currentTarget.getBoundingClientRect();
    const clamp=x=>Math.max(0,Math.min(1,x));
    return [clamp((e.clientX-b.left)/b.width),clamp((e.clientY-b.top)/b.height)];
  }
  function mark(e,end) {
    if(!drag.current)return;
    const [x,y]=pos(e),[a,b]=drag.current;
    const w=Math.abs(x-a),h=Math.abs(y-b);
    edit({x:Math.min(a,x),y:Math.min(b,y),w,h,confirmed:end&&w>0&&h>0});
    if(end)drag.current=null;
  }
  let geometry;
  const side=settings.start;
  try {geometry=getGeometry(settings,page,side);}catch { /* displayed below */ }
  const placement=geometry?.placement,alignment=geometry?.alignment;
  const guideMode=guideChoice??(profile?.innerOnly?'inner':'all');
  const paperFrame=geometry?.frame;
  const trimInset=paperFrame?.safe?Number(((paperFrame.trimWidth-paperFrame.innerWidth)/2).toFixed(3)):null;
  const titleFit=geometry?.titleFit;
  const interior=geometry?.contentBox;
  const clipPath=interior?`inset(${100*interior.y/page.height}% ${100*(page.width-interior.x-interior.w)/page.width}% ${100*(page.height-interior.y-interior.h)/page.height}% ${100*interior.x/page.width}%)`:undefined;
  const paperBox=box=>fitBox({x:box.left/geometry.width,y:box.top/geometry.height,w:box.width/geometry.width,h:box.height/geometry.height});
  const imageFilter=settings.color==='mono'?'url(#'+filterId+')':settings.color==='rgb'?'none':'grayscale(1)';
  const displayFrame=outline||frame;
  let validation='',preview;
  const printPage=pageForPrint(page,geometry);
  try {preview=planPrintExport([printPage],settings);}catch(e){validation=errors[e.code]||'原稿と設定を確認してください。';}
  const detecting=framed&&page.width&&!page.panelFrame&&!page.probed;
  if(detecting)validation='外枠を検出中…';
  if(!output&&award)validation='応募用は台詞を消す範囲の指定が必要です。Windows版を start_app.bat で開いてください。';
  const rowFont=current?.font||settings.font;
  const unavailable=fonts.length&&[settings.font,...rows.map(r=>r.font)].find(f=>f&&!fonts.includes(f));
  const title='原稿の詳細設定';
  return <dialog ref={dialog} className="print-export" aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)close();}}>
    <header><strong>{title}</strong>
      <button type="button" aria-label="閉じる" disabled={busy} onClick={close}><X size={18}/></button>
    </header>
    <fieldset disabled={busy}>
    <div className="pr-cols">
      <div>
        <div>
          <PaperField manager={{settings,paper:profile=>setting(changePaper(settings,profile))}}/>
          <small>{paperInfo(settings).detail}</small>
          <small>表示中の1枚だけ変更します。STEP1の設定は変わりません。</small>
          {settings.profile==='original'&&<small>{customPaperHint}</small>}
          {settings.profile==='custom'&&<small>寸法を変えると配置は「用紙に収める」に戻ります。先に寸法を決めてください。</small>}
          <small>{paperChangeHint}</small>
          <Choice label="色" value={settings.color} onChange={color=>setting({color})}
            values={{rgb:'カラー',gray:'グレー',mono:'2値・しきい値',...(output&&{halftone:'2値・網点'})}}/>
        </div>
        {settings.profile==='custom'&&<>
          {profiles.length>0&&<div className="pr-tools">{profiles.map(p=><button key={p.name} type="button" onClick={()=>{setting({custom:p.custom});setDraftName(p.name);}}>{p.name}</button>)}</div>}
          <div className="pr-row">{Object.entries(frameLabels).map(([k,label])=>
          <label key={k}>{label}{k==='dpi'?'':' mm'}<input type="number" value={settings.custom[k]} min={0} step="any"
            onChange={e=>setting({custom:{...settings.custom,[k]:Number(e.target.value)}})}/></label>)}</div>
          <label>用紙の名前<input value={draftName} maxLength={42} onChange={e=>setDraftName(e.target.value)}/></label>
          <div className="pr-tools">
            <button type="button" disabled={!geometry||!draftName.trim()||profiles.length>=32||profiles.some(p=>p.name===draftName.trim())}
              onClick={()=>writeProfiles([...profiles,{name:draftName.trim(),custom:settings.custom}])}>寸法だけをこのブラウザーに保存</button>
            {profiles.some(p=>p.name===draftName.trim())&&<button type="button"
              onClick={()=>writeProfiles(profiles.filter(p=>p.name!==draftName.trim()))}>この用紙設定を削除</button>}
          </div>
        </>}
        {settings.profile!=='original'&&<><Choice label="このページの配置" value={framed?'inner':fit} onChange={place}
          values={{inner:'コマの外枠を内枠に合わせる',contain:'縦横比を保って用紙に収める',cover:'断ち切り · 縦横比を保って用紙を埋める'}}/>
          {framed?<FrameFit fit={fit} change={place} alignment={detecting?null:alignment}/>:<small>{fit==='cover'?'原画の一部が用紙の外に出る場合があります。':'絵の比率を保って用紙全体に収めます。仕上がり線の外は裁ち落とされます。'} 内枠への合わせ方を選ぶには「コマの外枠を内枠に合わせる」に切り替えてください。</small>}
          {geometry?.frame&&<small>仕上がり {geometry.frame.trimWidth} × {geometry.frame.trimHeight} mm · 内枠 {geometry.frame.innerWidth} × {geometry.frame.innerHeight} mm · 裁ち落とし {geometry.frame.bleed} mm
            {profile?.innerOffsetY>0&&<> · 内枠を中央から下へ {profile.innerOffsetY} mm</>}</small>}
          {profile?.innerOnly&&<small>B4・600 dpi · 版面 180 × 270 mm · トンボなし。応募用は台詞あり・なしの2組を統合PSDまたはTIFFで保存します。募集回と応募条件は公式要項で確認してください。</small>}
          {framed&&page.width>0&&<section className="pr-align">
            <h3>原画のコマ枠</h3>
            <small>橙色の枠がずれていたら、四隅や辺の白い点をドラッグします。原画をドラッグして囲み直すか、下の「左端・上端・幅・高さ」に数値を入力して修正できます。</small>
            <div className="pr-tools">
              <button type="button" disabled={Boolean(detecting)} onClick={suggest}>外枠の候補を検出</button>
              <button type="button" disabled={!previousFrame} onClick={()=>update({panelFrame:previousFrame,...clearPlacement})}>直前の枠に戻す</button>
            </div>
            <div className="pr-frame-result" aria-live="polite">
              {detecting?'外枠を検出中…':frameStatus||(page.panelFrame?'外枠を自動検出しました。':
                '四辺を検出できないため、画像全体を使います。下の原画をドラッグして変更できます。')}
              <small>左 {displayFrame.x} ・ 上 {displayFrame.y} ・ 幅 {displayFrame.w} ・ 高さ {displayFrame.h} px</small>
              {interior&&<small>外側の飾り枠を除き、内側のコマ枠に合わせます。</small>}
            </div>
            <div className="pr-source" style={{aspectRatio:page.width+'/'+page.height}}
              onPointerDown={e=>{if(busy||e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);frameDrag.current={start:pos(e),handle:e.target.dataset.edge,initial:frame};}}
              onPointerMove={e=>markFrame(e,false)} onPointerUp={e=>markFrame(e,true)}
              onPointerCancel={()=>{frameDrag.current=null;setOutline(null);}}>
              <img src={page.img} alt="外枠を指定する原画" draggable="false"/>
              <i style={fitBox({x:displayFrame.x/page.width,y:displayFrame.y/page.height,w:displayFrame.w/page.width,h:displayFrame.h/page.height})}/>
              {alignment&&Object.entries(handles).map(([edge,name])=><button key={edge} type="button" className="pr-handle"
                data-edge={edge} aria-label={name+'の枠を調整'} title={name+'の枠をドラッグ、または矢印キーで微調整'}
                onKeyDown={e=>{
                  const direction={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
                  if(!direction)return;
                  e.preventDefault();
                  const amount=e.shiftKey?10:1;
                  update({panelFrame:adjustPanelFrame(frame,edge,direction[0]*amount,direction[1]*amount,page.width,page.height),...clearPlacement});
                }}
                style={{cursor:edge+'-resize',
                  left:pct((displayFrame.x+displayFrame.w*(edge.includes('w')?0:edge.includes('e')?1:.5))/page.width),
                  top:pct((displayFrame.y+displayFrame.h*(edge.includes('n')?0:edge.includes('s')?1:.5))/page.height)}}/>)}
            </div>
            <div className="pr-row">{Object.entries({x:'左端',y:'上端',w:'幅',h:'高さ'}).map(([k,name])=>
              <label key={k}>{name} px<input type="number" min={k==='x'||k==='y'?0:1} step="1" value={frame[k]}
                onChange={e=>update({panelFrame:{...frame,[k]:Number(e.target.value)},...clearPlacement})}/></label>)}</div>
            {alignment&&<>
              <small>内枠 {alignment.anchor.width} × {alignment.anchor.height} px · {fit==='match'?'四辺を一致':('内枠に残る余白　横 '+alignment.extraWidth+' px、縦 '+alignment.extraHeight+' px')}</small>
              {alignment.distorted&&<small>横方向の比率　{alignment.stretch>0?'+':''}{alignment.stretch.toFixed(2)}％</small>}
              {alignment.strokeMm&&<small>検出した枠線の印刷幅（概算）　縦線 {alignment.strokeMm[0].toFixed(2)} mm · 横線 {alignment.strokeMm[1].toFixed(2)} mm</small>}

            </>}
          </section>}
          {profile?.reference&&<small><a href={profile.reference} target="_blank" rel="noreferrer">公式の設定手順</a>　掲載誌・賞の個別の要項も確認してください。</small>}
        </>}

        {output&&<>
        {settings.formats.includes('clip')&&settings.mode==='original'&&<small>
          CLIPは吹き出しと元の字形（ベクター）を表示します。台詞を直すときは元の字形を隠し、編集用文字を表示してください。台本・描画指示と照合できない部分は原画に残ります。
        </small>}
        {award&&<small>応募用に台詞あり・なしの両方を保存します。</small>}
        <details className="pr-dialogue-options" open={Boolean(needText&&!award||settings.mode==='editable')}>
          <summary>台詞なしの原稿・書体の変更</summary>
          <div className="pr-guide-modes">
            {!award&&<button type="button" onClick={()=>setting({variant:settings.variant==='both'?'with':'both'})}>
              {settings.variant==='both'?'台詞なしの原稿を外す':'台詞なしの原稿を追加'}
            </button>}
            <button type="button" onClick={()=>setting({mode:settings.mode==='editable'?'original':'editable',keepGlyphs:settings.mode!=='editable'})}>
              {settings.mode==='editable'?'原画の文字に戻す':'書体・位置を編集'}
            </button>
          </div>
          {settings.variant==='both'&&!award&&<small>台詞ありと台詞なしの2組を保存します。</small>}
          {settings.mode==='editable'&&<small>変更は選択中の全形式に反映されます。</small>}
        {settings.mode==='editable'&&<>
          <FontSelect fonts={fonts} value={settings.font} onChange={font=>setting({font})}/>
          <small>このPCにある游明朝・游ゴシックなどを使えます。別のPCでCLIPを編集する場合は同じ書体を用意してください。</small>
          <div className="pr-sample" style={{fontFamily:rowFont?JSON.stringify(rowFont):undefined}}>{current?.text||'明日も、ここで会おう。'}</div>
          {Boolean(unavailable)&&<p role="alert">「{unavailable}」が見つかりません。代わりの書体を選んでください。</p>}
          <details><summary>無料フォントを入手する</summary>
            {freeFonts.map(([name,use,repo])=><p key={name}><a href={'https://github.com/'+repo} target="_blank" rel="noopener noreferrer">{name} ↗</a> · {use}</p>)}
            <small>公式配布元で利用条件（SIL OFL）を確認し、Windowsにインストール後、一覧を更新してください。</small>
          </details>
          <button type="button" onClick={reload}>書体一覧を更新</button>
          {settings.formats.includes('clip')&&<small>書体変更時は編集用文字を表示し、本文を変えていない元の字形は非表示で残します。</small>}
        </>}
        </details></>}
      </div>
      <div>
        <div className="pr-preview-title"><h3>配置プレビュー</h3>
          {geometry?.bounds&&<div className="pr-guide-modes" role="group" aria-label="プレビューのガイド表示">
            <button type="button" aria-pressed={guideMode==='inner'} onClick={()=>setGuideChoice('inner')}>{profile?.innerOnly?'版面のみ':'内枠のみ'}</button>
            {paperFrame&&<button type="button" aria-pressed={guideMode==='all'} onClick={()=>setGuideChoice('all')}>全ガイド</button>}
            <button type="button" aria-pressed={guideMode==='off'} onClick={()=>setGuideChoice('off')}>ガイドなし</button>
          </div>}
        </div>
        {paperFrame?.safe&&!page.spread&&<div className="pr-guide-distances">
          <span>仕上がりから内枠まで　左右とも {trimInset} mm</span>
          <span>緑のセーフラインまで　左 {side==='left'?paperFrame.safe.outer:paperFrame.safe.spine}・右 {side==='left'?paperFrame.safe.spine:paperFrame.safe.outer} mm</span>
        </div>}
        {geometry&&<p>{geometry.width} × {geometry.height} px · {geometry.dpi} dpi · 原画の実効解像度 {geometry.effectiveDpi} dpi</p>}
        {geometry&&geometry.effectiveDpi<geometry.dpi&&<small>原画を拡大します。用紙の解像度を上げても原画の細部は増えません。線と文字を原寸で確認してください。</small>}
        {settings.color==='halftone'&&<small>網点の配置はグレーでプレビューします。保存時に2値の網点に変換します。</small>}
        {needText&&<p>台詞を選び、白い吹き出し内の文字だけをドラッグで囲んでください。指定範囲全体を白で消します。背景のある場所は指定しないでください。</p>}
        <div className="pr-paper" style={{aspectRatio:geometry?geometry.width+'/'+geometry.height:'3/4'}}>
          <div className="pr-image" ref={previewImage} style={placement?fitBox({x:placement.left/geometry.width,y:placement.top/geometry.height,w:placement.width/geometry.width,h:placement.height/geometry.height}):{inset:0}}
            onPointerDown={e=>{if(busy||!current||!needText||e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);drag.current=pos(e);}}
            onPointerMove={e=>mark(e,false)} onPointerUp={e=>mark(e,true)} onPointerCancel={()=>{drag.current=null;}}>
            {settings.color==='mono'&&<svg width="0" height="0" aria-hidden="true" style={{position:'absolute'}}>
              <filter id={filterId} colorInterpolationFilters="sRGB">
                <feColorMatrix type="matrix" values="0.299 0.587 0.114 0 0  0.299 0.587 0.114 0 0  0.299 0.587 0.114 0 0  0 0 0 1 0"/>
                <feComponentTransfer>
                  <feFuncR type="discrete" tableValues="0 1"/><feFuncG type="discrete" tableValues="0 1"/><feFuncB type="discrete" tableValues="0 1"/>
                </feComponentTransfer>
              </filter>
            </svg>}
            <img draggable="false" alt="配置を確認する原画"
              style={{filter:imageFilter,clipPath}} src={page.img} onLoad={e=>{const im=e.currentTarget;if(!page.width)update({width:im.naturalWidth,height:im.naturalHeight});}}/>
            {needText&&rows.map((r,i)=>r.w>0&&<div key={i} className={'pr-box'+(i===line?' selected':'')}
              style={{...fitBox(r),background:show?'white':'transparent',fontFamily:JSON.stringify(r.font||settings.font),
                fontSize:`calc(var(--pr-art-width) * ${r.size/page.width})`,writingMode:r.vertical?'vertical-rl':'horizontal-tb'}}>
              {show?(settings.variant!=='without'&&settings.mode==='editable'?r.text:''):i+1}</div>)}
          </div>
          {titleFit&&<>
            {titleFit.eraseBand&&<div className="pr-heading" style={paperBox(titleFit.eraseBand)} />}
            <div className="pr-heading" style={paperBox(titleFit.original)} />
            <div className="pr-heading" style={paperBox(titleFit.target)}>
              <img alt="" draggable="false" src={page.img} style={{filter:imageFilter,...fitBox({
                x:-titleFit.source.x/titleFit.source.w,y:-titleFit.source.y/titleFit.source.h,
                w:page.width/titleFit.source.w,h:page.height/titleFit.source.h})}}/>
            </div>
          </>}
          {guideMode!=='off'&&geometry?.guides.filter(g=>guideMode==='all'||g.kind==='inner').map((g,i)=><i key={i} className={'guide g-'+g.kind}
            style={fitBox({x:g.left/geometry.width,y:g.top/geometry.height,w:g.width/geometry.width,h:g.height/geometry.height})}/>)}
        </div>
        {guideMode!=='off'&&geometry?.bounds&&<>
          <small className="pr-guide-key">
            <span className="inner">紫　{profile?.innerOnly?'版面':'基本枠（内枠）'}</span>
            {guideMode==='all'&&geometry.frame?.safe&&<span className="safe">緑　セーフライン</span>}
            {guideMode==='all'&&geometry.frame&&<><span className="trim">青　仕上がり</span><span className="bleed">赤　裁ち落とし</span></>}
            ガイドは印刷されません。
          </small>
          {alignment&&page.panelFrame&&<small>用紙の端から{profile?.innerOnly?'版面':'内枠'}まで　左 {alignment.anchor.left}・右 {geometry.width-alignment.anchor.left-alignment.anchor.width}・下 {geometry.height-alignment.anchor.top-alignment.anchor.height} px</small>}
        </>}
        {geometry?.frame?.safe&&<>
          <small>{page.spread?'見開き':side==='left'?'左ページ':'右ページ'}の安全域　天 {profile.safe.top}・地 {profile.safe.bottom}・ノド {profile.safe.spine}・小口 {profile.safe.outer} mm</small>
          <small>{fit==='match'?'コマの外枠を基本枠に合わせます。':''}緑の線は綴じる側の余白が広くなります。{profile.id==='shueisha'?'顔や台詞は基本枠に収めてください。':'断ち切りでは顔や台詞を安全域に収めてください。'}</small>
          {settings.formats.includes('clip')&&<small>ここでの切替はプレビュー専用です。クリスタでは［表示］から［トンボ・基本枠］と［セーフライン］を個別に隠せます。</small>}
        </>}
        {needText&&<>
          <Check on={show} change={setShow}>置き換えの目安を表示（実際の字形・位置とは差があります）</Check>
          <div className="pr-tools">{rows.map((r,i)=><button key={i} type="button" aria-pressed={i===line} onClick={()=>setLine(i)}>{r.confirmed?'✓ ':''}{i+1} {r.speaker}</button>)}
            <button type="button" onClick={()=>{setLine(rows.length);update({checked:false,dialogue:[...rows,{text:'',size:32,vertical:true,erase:true}]});}}>＋ 台詞</button>
          </div>
          {current&&<>
            {current.conflict&&<p role="alert">台本「{current.script??'なし'}」と印字指示「{current.prompt??'なし'}」が異なります。原稿に合わせて本文を確定してください。</p>}
            <label>本文（空欄で削除）<textarea value={current.text} rows={3} onChange={e=>edit({text:e.target.value,conflict:false})}/></label>
            {current.conflict&&<button type="button" onClick={()=>edit({conflict:false})}>この本文に確定</button>}
            {settings.mode==='editable'&&<><FontSelect inherit fonts={fonts} value={current.font} onChange={font=>edit({font})}/>
            <div className="pr-row"><label>原画上の文字サイズ px<input type="number" min="1" value={current.size} onChange={e=>edit({size:Number(e.target.value)})}/></label>
              <Check on={current.vertical} change={vertical=>edit({vertical})}>縦書き</Check></div></>}
            <button type="button" onClick={()=>{update({checked:false,dialogue:rows.filter(r=>r!==current)});setLine(0);}}>この範囲を一覧から外す</button>
          </>}

        </>}
      </div>
    </div>
    <div className="pr-options">
        {geometry?.marks.length>0?<section className="pr-align">
          <h3>トンボ</h3>
          {output&&settings.formats.some(f=>f==='clip'||f==='psd'&&!settings.flatPsd)&&
            <small>PSD・CLIPは「トンボ」を別レイヤーに保存します。初期表示はオフです。CLIPの基本枠・裁ち落としガイドも残ります。</small>}
          {output&&settings.formats.includes('psd')&&<>
            <Check on={settings.flatPsd} change={flatPsd=>setting({flatPsd})}>PSDを統合する（トンボなし）</Check>
            {!settings.flatPsd&&['mono','halftone'].includes(settings.color)&&<small>レイヤー付きPSDは白と黒だけの8ビットグレーです。1ビット指定の入稿には統合PSDかTIFFを使います。</small>}
          </>}
          {settings.formats.includes('tif')&&<Check on={settings.tiffMarks} change={tiffMarks=>setting({tiffMarks})}>TIFFにトンボを焼き込む（保存後は消せません）</Check>}
          <small>PNG・SVGにはトンボを付けません。</small>
        </section>:geometry?.frame&&<small>裁ち落としの外に余白が足りないため、トンボは付きません。</small>}
    </div>
    {(geometry?.cropped||alignment?.distorted||settings.color==='halftone'||needText)&&
      <section className="pr-confirm" aria-label="変更する範囲の確認">
        <h3>変更する範囲の確認</h3>
        {alignment?.distorted&&<Check on={Boolean(page.stretchApproved)} change={stretchApproved=>update({stretchApproved})}>横方向の比率を {alignment.stretch>0?'+':''}{alignment.stretch.toFixed(2)}％ 変えて四辺を合わせる</Check>}
        {geometry?.cropped&&<Check on={page.cropApproved} change={cropApproved=>update({cropApproved})}>このページの用紙からはみ出す部分を確認した（左 {Math.max(0,-placement.left)}、上 {Math.max(0,-placement.top)}、右 {Math.max(0,placement.left+placement.width-geometry.width)}、下 {Math.max(0,placement.top+placement.height-geometry.height)} px）</Check>}
        {settings.color==='halftone'&&<Check on={page.continuousTone} change={continuousTone=>update({continuousTone})}>この原画は網点化されていない</Check>}
        {needText&&<Check on={page.checked} change={checked=>update({checked})}>このページの全台詞と消去範囲を確認した</Check>}
      </section>}
    {framed&&page.contentBox&&Boolean(interior||page.keepBorder)&&
      <Check on={Boolean(page.keepBorder)} change={keepBorder=>update({keepBorder})}>外側の飾り枠も残す</Check>}
    {framed&&page.heading&&Boolean(titleFit||page.fitHeading===false)&&
      <Check on={page.fitHeading!==false} change={fitHeading=>update({fitHeading})}>コマ枠の上の題字を縦横比を保って安全域に収める</Check>}
    {formats.length>0&&<section className="pr-formats" aria-label="保存形式">
      <div className="pr-format-row">
        <h3>保存形式</h3>
        <div className="pr-format-choices">{formats.map(f=><Check key={f} on={settings.formats.includes(f)} change={on=>
          setting({formats:formats.filter(x=>x===f?on:settings.formats.includes(x))})}>{f==='tif'?'TIFF':f.toUpperCase()}</Check>)}</div>
      </div>
      <small>{output?'同じ用紙・配置・解像度で保存します。SVG・レイヤー付きPSD・CLIPには、抽出したペン線が非表示で入ります。':'複数形式は1つのZIPにまとめます。'}</small>
    </section>}
    </fieldset>
    <footer>
      {preview&&!detecting&&<small>{preview.formats.length}形式 ・ 展開時の概算 {Math.ceil(preview.estimate/1048576)} MiB</small>}
      <div role="status">{validation||notice||'ここでは設定だけを保存します。書き出しはSTEP4の用紙名が付いたボタンから行います。'}</div>
      <div className="pr-actions">
        <button type="button" disabled={busy} onClick={close}>キャンセル</button>
        <button type="button" className="pr-action" disabled={busy||Boolean(validation)||Boolean(unavailable&&settings.mode==='editable')}
          onClick={()=>closeDialog({page:printPage,settings})}>設定を保存して閉じる</button>
      </div>
    </footer>
  </dialog>;
}

function paperInfo(settings){
  const preset=printProfiles.find(p=>p.id===settings.profile);
  const spec=settings.profile==='custom'?settings.custom:preset;
  return {name:preset.name,detail:spec.dpi?
    (spec.width===257&&spec.height===364?'B4 · ':spec.width===210&&spec.height===297?'A4 · ':'')+spec.width+' × '+spec.height+' mm · '+spec.dpi+' dpi · '+toPixels(spec.width,spec.dpi)+' × '+toPixels(spec.height,spec.dpi)+' px'
    :'元の画素数 · 72 dpi',spec};
}
function PaperField({manager}){
  return <Choice label="原稿用紙" value={manager.settings.profile} onChange={manager.paper}
    values={Object.fromEntries(printProfiles.filter(p=>!p.pending).map(p=>[p.id,p.name]))}/>;
}
export function PaperStrip({manager,busy}){
  const {settings}=manager;
  const {detail,spec}=paperInfo(settings);
  const original=settings.profile==='original';
  const toFrame=defaultPageFit(settings.profile)==='inner';
  return <fieldset disabled={busy} className="ms-strip" aria-label="作画と保存の原稿用紙">
    <PaperField manager={manager}/>
    <div aria-live="polite">
      <span>{detail}</span>
      <small>{original?'原寸では用紙の指定を加えずに作画します。':toFrame?
        '内枠の比率に合わせてコマを組み、顔と台詞を内側に置くようAIに指示します。':
        '顔と台詞を内枠に収めるようAIに指示します。'}</small>
      {spec.innerWidth&&<small>内枠 {spec.innerWidth} × {spec.innerHeight} mm{spec.bleed!=null?' ・ 裁ち落とし '+spec.bleed+' mm':''}</small>}
      {original?<small>{customPaperHint}</small>:<small>{toFrame?
        'STEP4では「余白で調整」（初期設定）か「縦横比を変えて調整」を選べます。':
        '「用紙に収める」（初期設定）は原画全体を配置します。内枠には「余白で調整」か「縦横比を変えて調整」で合わせます。'}</small>}
      <small>一旦決めた用紙サイズもSTEP4で変更できます。再読み込みで原寸に戻ります。</small>
      <small>{paperChangeHint}</small>
      {manager.error&&<small role="alert">{manager.error}</small>}
    </div>
    {manager.settings.profile==='custom'&&<CustomPaper manager={manager} spec={spec}/>}
  </fieldset>;
}
function CustomPaper({manager,spec}){
  return <div className="ms-custom">{Object.entries(frameLabels).map(([k,name])=>
    <label key={k}>{name}{k==='dpi'?'':' mm'}<input type="number" value={spec[k]} min={0} step="any"
      onChange={e=>manager.update({custom:{...spec,[k]:Number(e.target.value)}})}/></label>)}</div>;
}
export function ManuscriptManager({manager}){
  if(!manager.editing)return null;
  return <Editor initial={manager.editing} output={getLocalLayeredOutput()} close={manager.finishOne}/>;
}

export function CurrentPaper({manager,busy,item,source}){
  if(!manager)return null;
  const {settings}=manager;
  const {name,detail,spec}=paperInfo(settings);
  const openSettings=fit=>manager.editOne({...item,img:source},fit);
  const fromStep1=settings.profile===manager.originalPaper.profile&&
    (settings.profile!=='custom'||JSON.stringify(settings.custom)===JSON.stringify(manager.originalPaper.custom));
  const color={rgb:'カラー',gray:'グレー',mono:'2値・しきい値',halftone:'2値・網点'}[settings.color];
  return <div className="pr-launch ms-paper">
    <fieldset disabled={busy||manager.saving} aria-label="表示中の画像の原稿用紙" className="ms-current">
      <div aria-live="polite">
        <div className="ms-paper-name">
          <span>現在の原稿書式</span>{name} <small>{fromStep1?'作画時の用紙を使用':'この画像だけ用紙を変更'}</small></div>
        <small>{detail}{spec.innerWidth?' ・ 内枠 '+spec.innerWidth+' × '+spec.innerHeight+' mm':''}</small>
        {settings.profile==='original'?<small className="ms-fit-note">原寸では配置を変えません。詳細設定で用紙を選ぶと「余白で調整」か「縦横比を変えて調整」を選べます。{customPaperHint}</small>:
          <small className="ms-fit-note">現在の配置は「{manager.fit==='match'?'縦横比を変えて調整':manager.fit==='cover'?'断ち切り':manager.fit==='contain'?'用紙に収める':'余白で調整'}」です。詳細設定で配置を確認してから保存してください。</small>}
        <small>{paperChangeHint}</small>
        <small>{color} ・ {settings.variant==='without'?'台詞なし':settings.mode==='editable'?'書体 '+settings.font:settings.formats.includes('clip')?'CLIPの台詞を自動分離':'原画の文字を保持'}
          {settings.variant==='both'?' ・ 台詞あり／なしの両方':''}</small>
      </div>
      <button type="button" onClick={()=>openSettings()}>用紙・配置・書き出し設定を変更</button>
      {settings.profile!=='original'&&<div className="ms-fit-choices" role="group" aria-label="内枠への合わせ方をプレビュー">
        {fitOptions.map(([value,label,hint])=><button key={value} type="button" aria-haspopup="dialog"
          aria-current={manager.fit===value?'true':undefined} onClick={()=>openSettings(value)}>
          <strong>{label}</strong><small>{hint}</small>
        </button>)}
      </div>}
    </fieldset>
  </div>;
}

export default function PrintExport({plan,manager,item,source,busy,includeProduction=false,appVersion}){
  if(!manager)return null;
  const {settings,progress,saving}=manager;
  const local=Boolean(getLocalLayeredOutput());
  const formats=availablePrintFormats(settings.profile,local);
  const selected=settings.formats.map(f=>f==='tif'?'TIFF':f.toUpperCase()).join('・');
  const all=selected&&settings.formats.length===formats.length;
  const label=all?(settings.profile==='shincomi'?'応募用の2形式で保存':'全形式で保存'):selected+'で保存';
  const info=includeProduction?'制作情報JSON付き':'制作情報なし';
  return <div className="pr-launch ms-all">
    {formats.length>0&&<>
      <button type="button" className="ms-primary" disabled={busy||saving||(plan===false&&settings.formats.some(f=>f==='clip'||f==='svg'||(f==='psd'&&!settings.flatPsd&&settings.profile!=='shincomi')))}
        onClick={()=>manager.save({...item,img:source},includeProduction,appVersion,plan)}
        aria-label={saving?'保存中…':progress?.retry?'保存を再開':label} aria-description={paperInfo(settings).name+'　'+selected+'　'+info}>
        <span className="ms-save-label"><Download size={15} aria-hidden="true"/>{saving?'保存中…':progress?.retry?'保存を再開':label}</span>
        <span className="ms-save-sheet">{paperInfo(settings).name}</span>
        {all&&<span className="ms-save-formats">{selected}</span>}
        <span className="ms-save-formats">{info}</span>
      </button>
      {saving&&<button type="button" className="ms-stop" onClick={manager.cancel}>中止</button>}
    </>}
    {progress&&<small className="ms-result" role="status">{errors[progress.code]||progress.message}</small>}
    {!local&&<small>原稿用のSVG・PSD・CLIP・書体の変更・応募用にはWindows版の start_app.bat を使います。</small>}
  </div>;
}
