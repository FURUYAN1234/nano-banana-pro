import React, { useState } from 'react';

export default function PanelOutlinePicker({image, page, count, initialNumber, disabled, onConfirm, onCancel}) {
  const [panelNumber,setPanelNumber]=useState(initialNumber || 1);
  const [rings,setRings]=useState([[]]);
  const [cursor,setCursor]=useState([Math.round(page.width/2),Math.round(page.height/2)]);
  const active=rings.at(-1);
  const limit=(value,max)=>Math.min(max,Math.max(0,Math.round(value)));
  function add(point) {
    if (disabled || active.length>=96) return;
    setCursor(point);
    setRings(all=>[...all.slice(0,-1),[...all.at(-1),point]]);
  }
  function undo() {
    setRings(all=>all.at(-1).length ? [...all.slice(0,-1),all.at(-1).slice(0,-1)] : all.slice(0,-1));
  }
  const button={width:'auto',margin:0,padding:'6px 10px'};
  return <div style={{display:'grid',gap:6}}>
    <label>修正するコマ
      <select aria-label="修正するコマ" value={panelNumber} disabled={disabled} onChange={e=>setPanelNumber(Number(e.target.value))}>
        {Array.from({length:count},(_,i)=><option key={i} value={i+1}>{i+1}コマ目</option>)}
      </select>
    </label>
    <p style={{margin:0}}>画像上で{rings.length===1?'修正範囲':'除外範囲'}の縁を順に押してください。曲線は点を足してなぞれます。キーボードでは矢印で移動し、Enterで点を置けます。</p>
    <svg viewBox={'0 0 '+page.width+' '+page.height} tabIndex={0} role="group" aria-label="原稿上の輪郭を指定"
      style={{display:'block',width:'100%',maxWidth:580,height:'auto',cursor:'crosshair',touchAction:'manipulation'}}
      onClick={e=>{
        const b=e.currentTarget.getBoundingClientRect();
        add([limit((e.clientX-b.left)*page.width/b.width,page.width),limit((e.clientY-b.top)*page.height/b.height,page.height)]);
      }}
      onKeyDown={e=>{
        if (disabled) return;
        if (e.key==='Enter' || e.key===' ') { e.preventDefault(); add(cursor); return; }
        const move={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
        if (move) {
          e.preventDefault();
          const step=e.shiftKey?1:Math.max(1,Math.round(Math.min(page.width,page.height)/100));
          setCursor(([x,y])=>[limit(x+move[0]*step,page.width),limit(y+move[1]*step,page.height)]);
        }
      }}>
      <image href={image} width={page.width} height={page.height} />
      {rings.map((ring,i)=><polygon key={i} points={ring.map(p=>p.join(',')).join(' ')}
        fill={i?'#f87171':'#38bdf8'} fillOpacity=".23" stroke={i?'#ef4444':'#0284c7'} strokeWidth="2" vectorEffect="non-scaling-stroke"/>)}
      {active.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={page.width*.005} fill="#0284c7" stroke="white" strokeWidth="1" vectorEffect="non-scaling-stroke"/>)}
      <circle cx={cursor[0]} cy={cursor[1]} r={page.width*.009} fill="none" stroke="#f59e0b" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
    </svg>
    <div style={{display:'flex',flexWrap:'wrap',gap:6}}>
      <button type="button" style={button} disabled={disabled || (!active.length && rings.length===1)} onClick={undo}>1点戻す</button>
      <button type="button" style={button} disabled={disabled || active.length<3 || rings.length>=9} onClick={()=>setRings([...rings,[]])}>除外する範囲を追加</button>
      <button type="button" style={button} disabled={disabled || active.length<3} onClick={()=>onConfirm({panelNumber,outline:rings[0],exclusions:rings.slice(1)})}>この範囲を使う</button>
      <button type="button" style={button} disabled={disabled} onClick={onCancel}>戻る</button>
    </div>
  </div>;
}
