import {getGeometry,printDefaults,printProfiles} from './print-plan.js';
import {MANGA_MANUSCRIPT_STANDARD} from './manga-manuscript-format.js';

// These are the compiler's page envelopes, not frame coordinates inside the
// comic. Preserve the unmodified envelope when returning to original size.
const envelopeInsets=[
  ['A4縦、外周全体を保持。左右白余白各0.6%、残り98.8%をコマに使用し切り落とさない。','A4縦、外周全体を保持。コマ幅はPRINT LAYOUTに従い切り落とさない。'],
  ['A4縦。基本の左右余白は各0.6%。下記FULL BLEED','A4縦。左右余白はPRINT LAYOUTに従う。下記FULL BLEED'],
  ['左右余白各0.6%、白溝。','左右はPRINT LAYOUT準拠、白溝。'],
  ['footer2.2%, inset0.6%, no clipping.', 'footer2.2%, PRINT LAYOUT insets, no clipping.'],
  ['紙面の上下左右の外縁は、題字・人物・枠・フッターを切らずに読める約0.6%の細い余白とし、','紙面の外縁はPRINT LAYOUTに合わせ、題字・人物・枠・フッターを切らず、'],
];

// PAGE FRAME percentages refer to the panel block, not the full A4 raster.
// Reserve the title and footer first, then inscribe the target box without
// changing individual panels, the image provider's canvas or the source art.
export function drawingFrameBox(spec,hasTitle){
  const {width,height}=MANGA_MANUSCRIPT_STANDARD;
  const ratio=spec.innerWidth/spec.innerHeight*height/width;
  const top=hasTitle?6.5:0.6,available=100-top-2.2;
  const h=Math.min(available,98.8/ratio),w=h*ratio;
  const x=(100-w)/2,y=top+(available-h)/2;
  return {left:x,right:x+w,top:y,bottom:y+h};
}

function panelGuide(spec,hasTitle){
  const r=drawingFrameBox(spec,hasTitle);
  const n=v=>v.toFixed(2);
  return ' Outer panel edges W:H='+spec.innerWidth+':'+spec.innerHeight+
    ', x '+n(r.left)+'–'+n(r.right)+'%, y '+n(r.top)+'–'+n(r.bottom)+'% of A4. Scale PAGE FRAME positions to this box.';
}

export function drawingPaperBudget(settings){
  const line=drawingPaperPrompt(settings);
  if(!line)return 0;
  const spec=printProfiles.find(p=>p.id===settings.profile);
  const extra=spec.fit==='match'?Math.max(...[true,false].map(title=>panelGuide(spec,title).length)):0;
  return line.length+1+extra+envelopeInsets.reduce((n,[a,b])=>n+Math.max(0,b.length-a.length),0);
}

// Keep the whole instruction visible in the editable prompt. Never append
// hidden instructions at send time or rewrite unrelated user text.
export function setDrawingPaperLine(prompt, settings) {
  if(!prompt?.trim())return prompt;
  let line=drawingPaperPrompt(settings);
  const previous=/^PRINT LAYOUT: Keep A4 portrait art\. Output sheet [^\r\n]*?extra margins\.(?:\r?\n|$)/m;
  const spec=printProfiles.find(p=>p.id===settings?.profile);
  if(line||previous.test(prompt)){
    for(const [plain,print] of envelopeInsets){
      prompt=line?prompt.replace(plain,print):prompt.replace(print,plain);
    }
    if(spec?.fit==='match'&&envelopeInsets.some(([,print])=>prompt.includes(print))){
      const hasTitle=!/題字帯なし、旧題字領域|題字と題字用の空白帯は不要|no title\/header band; panels/.test(prompt);
      line=line.replace('Favor this frame ratio.',m=>m+panelGuide(spec,hasTitle));
    }
  }
  if(previous.test(prompt))return prompt.replace(previous,line?line+'\n':'');
  if(!line)return prompt;
  const separator=prompt.endsWith('\n')?'':'\n';
  return prompt+separator+line+'\n';
}

// Whole-image fitting can leave paper outside the source. Express the live
// area in source coordinates so the artist never has to draw that padding.
function liveArea({bounds,placement}) {
  const box=bounds.inner;
  const percent=value=>Number((100*Math.max(0,Math.min(1,value))).toFixed(2));
  const range=(offset,size,total)=>percent(offset/total)+'–'+percent((offset+size)/total)+'%';
  return 'image x '+range(box.left-placement.left,box.width,placement.width)
    +', y '+range(box.top-placement.top,box.height,placement.height)+' from top left';
}

export function drawingPaperPrompt(settings) {
  if(!settings?.profile||settings.profile==='original')return '';
  const profile=printProfiles.find(p=>p.id===settings.profile);
  const spec=settings.profile==='custom'?settings.custom:profile;
  let geometry;
  try {
    geometry=getGeometry({...printDefaults,...settings,custom:settings.custom},MANGA_MANUSCRIPT_STANDARD);
  } catch(error) {
    const messages={
      PRINT_FRAME:'内枠・仕上がり・裁ち落としが用紙に収まる寸法を指定してください。',
      PRINT_DPI:'解像度は72～1200 dpiの整数を指定してください。',
      PRINT_OUTPUT_SIZE:'用紙サイズまたは解像度を下げてください。',
    };
    throw Object.assign(new Error('原稿用紙の設定を確認してください。'+(messages[error.code]||'')),{code:error.code});
  }
  // Both "inner" and "match" place the detected panel block in the inner
  // frame on publisher presets. The surrounding sheet is virtual.
  const target=geometry.alignment?'panel block':liveArea(geometry);
  const ratio=geometry.alignment?' Favor this frame ratio.':'';
  const {width,height,innerWidth,innerHeight,trimWidth,trimHeight,bleed}=spec;
  const offset=profile.innerOffsetY?', '+profile.innerOffsetY+' mm below center':'';
  const edge=bleed?`past trim through the ${bleed} mm bleed to the image edge`:'to trim (zero bleed)';
  const trim=profile.innerOnly?'':` Trim ${trimWidth}x${trimHeight} mm. Only on requested full-bleed edges extend art ${edge}.`;
  return `PRINT LAYOUT: Keep A4 portrait art. Output sheet ${width}x${height} mm. Keep faces, dialogue and key details fully inside the ${innerWidth}x${innerHeight} mm live area (${target}${offset}).${ratio} Never stretch art.${trim} No guides, crop marks, dimensions, extra text or extra margins.`;
}
