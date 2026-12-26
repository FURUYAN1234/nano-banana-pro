const normalize=s=>s.normalize('NFKC').replace(/\s+/gu,'');
export const xmlEscape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]);
function distance(a,b) {
  let previous=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=0;i<a.length;i++){
    const row=[i+1];
    for(let j=0;j<b.length;j++)row.push(Math.min(previous[j+1]+1,row[j]+1,previous[j]+Number(a[i]!==b[j])));
    previous=row;
  }
  return previous[b.length];
}
export function matchWords(observed,expected) {
  const pairs=[];
  observed.forEach((cols,b)=>{
    const visible=normalize(cols.join(''));
    if(!visible)return;
    expected.forEach(({text,exactOnly},k)=>{
      const actual=normalize(text);
      if(!actual || (exactOnly && visible!==actual))return;
      const sim=1-distance(visible,actual)/Math.max(visible.length,actual.length);
      if(sim>=.53 && (Math.min(visible.length,actual.length)>=4 || visible===actual))pairs.push({b,k,sim});
    });
  });
  pairs.sort((a,b)=>b.sim-a.sim);
  const result=new Map(),used=new Set();
  for(const candidate of pairs){
    if(result.has(candidate.b)||used.has(candidate.k))continue;
    const rival=pairs.find(other=>other.b===candidate.b&&other.k!==candidate.k&&normalize(expected[other.k].text)!==normalize(expected[candidate.k].text));
    if(rival&&candidate.sim-rival.sim<.09)continue;
    result.set(candidate.b,expected[candidate.k]);used.add(candidate.k);
  }
  return result;
}

export function placeText(text,ocr,lines,vertical) {
  const chars=Array.from(text),n=lines.length;
  if(!n || chars.length<n || chars.length>400 || n>24)return [];
  const memo=new Map();
  function best(k,at){
    if(k===n)return {cost:at===chars.length?0:Infinity,cut:at};
    const key=k*512+at;if(memo.has(key))return memo.get(key);
    const row=lines[k],estimated=(vertical?row.h/row.w:row.w/row.h);
    let cost=Infinity,cut=at;
    const endMax=chars.length-(n-k-1);
    for(let end=k===n-1?endMax:at+1;end<=endMax;end++){
      const run=chars.slice(at,end).join('');
      const error=ocr[k]?distance(normalize(run),normalize(ocr[k])):0;
      const score=error+.38*Math.abs(estimated-(end-at))+best(k+1,end).cost;
      if(score<cost){cost=score;cut=end;}
    }
    const ans={cost,cut};memo.set(key,ans);return ans;
  }
  const chunks=[];let start=0;
  for(let k=0;k<n;k++){
    const {cut,cost}=best(k,start);if(!Number.isFinite(cost))return [];
    chunks.push(chars.slice(start,cut).join(''));start=cut;
  }
  return chunks;
}
export function textElement(words,observed,lines,vertical,x,y){
  const chunks=placeText(words.text,observed,lines,vertical);
  if(!chunks.length)return '';
  const fontSizes=lines.map(r=>vertical?r.w:r.h).sort((a,b)=>a-b);
  const size=Math.max(4,fontSizes[Math.floor(fontSizes.length/2)]*1.08);
  const spans=lines.map((r,i)=>{
    const pos=vertical?[r.x+r.w/2-x,r.y-y]:[r.x-x,r.y+r.h*.85-y];
    return '<tspan x="'+pos[0].toFixed(2)+'" y="'+pos[1].toFixed(2)+'">'+xmlEscape(chunks[i])+'</tspan>';
  });
  return '<text xml:space="preserve" font-family="Yu Mincho, Noto Serif JP, serif" font-weight="bold" font-size="'+size.toFixed(2)+'"'+(vertical?' writing-mode="tb" style="writing-mode:vertical-rl;text-orientation:mixed"':'')+'>'+spans.join('')+'</text>';
}
// A large scan of a short vertical column (e.g. a name plus a comma) can be
// segmented as punctuation alone. Re-read only unresolved columns at a common
// glyph width. Do not relax the original match, reuse a line or invent text.
export function retryVerticalLines(records,matches,expected,recognize) {
  const remaining=expected.slice();
  for(const word of matches.values()){
    const index=remaining.indexOf(word);
    if(index!==-1)remaining.splice(index,1);
  }
  for(const [i,row] of records.entries()){
    if(!remaining.length)break;
    if(matches.has(i)||!row.vertical||!row.lines.length||row.lines.length>24)continue;
    const seen=row.lines.map((box,j)=>recognize(box,i,j));
    const visible=normalize(seen.join(''));
    if(!visible)continue;
    const index=remaining.findIndex(word=>normalize(word.text)===visible);
    if(index<0)continue;
    const [word]=remaining.splice(index,1);
    row.observations=seen;
    matches.set(i,word);
  }
}

function reducedColumn(pixels,width,box,engine) {
  const border=16, sw=Math.min(28,box.w),sh=Math.max(1,Math.round(box.h*sw/box.w));
  const w=sw+2*border,h=sh+2*border;
  const data=new Uint8ClampedArray(w*h*4).fill(255);
  for(let y=0;y<sh;y++){
    const top=Math.floor(y*box.h/sh),bottom=Math.round((y+1)*box.h/sh);
    for(let x=0;x<sw;x++){
      const left=Math.floor(x*box.w/sw),right=Math.round((x+1)*box.w/sw);
      let sum=0;
      for(let yy=top;yy<bottom;yy++)for(let xx=left;xx<right;xx++){
        const src=((box.y+yy)*width+box.x+xx)*4;
        sum+=pixels[src]+pixels[src+1]+pixels[src+2];
      }
      const k=((y+border)*w+x+border)*4;
      data[k]=data[k+1]=data[k+2]=sum/(3*(right-left)*(bottom-top));
    }
  }
  engine.loadImage({width:w,height:h,data});
  engine.setVariable('tessedit_pageseg_mode','5');
  return normalize(engine.getText());
}

export async function readPrintedDialogue(bubbles,pixels,width,expected,assets,onProgress,readLocal) {
  if(!expected.length || !bubbles.length) return new Map();
  const {createOCREngine,supportsFastBuild}=await import('./runtime/tesseract.mjs');
  async function bytes(name){
    if(readLocal)return readLocal(name);
    const response=await fetch(new URL(name,assets));
    if(!response.ok)throw Error('文字認識素材を取得できません。');
    return new Uint8Array(await response.arrayBuffer());
  }
  const wasmBinary=await bytes(supportsFastBuild()?'tesseract-core.wasm':'tesseract-core-fallback.wasm');
  return recognizeDialogue(bubbles,pixels,width,expected,onProgress,bytes,()=>createOCREngine({wasmBinary}));
}

// PSM chooses the segmentation, but cannot turn a vertical Japanese
// recognizer into a horizontal one. Load only directions used on this page.
export async function recognizeDialogue(bubbles,pixels,width,expected,onProgress,bytes,createEngine) {
  const engines=new Map();
  try{
    const observed=[],records=[];
    for(const [b,bubble] of bubbles.entries()){
      onProgress('台詞を照合中 '+(b+1)+'/'+bubbles.length);
      const {vertical:columns,horizontal:rows}=bubble;
      const vertical=columns.some(c=>c.h>c.w*1.5) && !(rows.length===1&&rows[0].w>rows[0].h*2.8);
      const lines=vertical?columns:rows, seen=[];
      if(lines.length&&!engines.has(vertical)){
        const model=await bytes(vertical?'jpn_vert.traineddata':'jpn.traineddata');
        const engine=await createEngine();
        engines.set(vertical,engine);
        engine.loadModel(model);
      }
      const engine=engines.get(vertical);
      for(const box of lines){
        const border=16, w=box.w+2*border,h=box.h+2*border;
        const bitmap={width:w,height:h,data:new Uint8ClampedArray(w*h*4)};bitmap.data.fill(255);
        for(let y=0;y<box.h;y++)for(let x=0;x<box.w;x++){
          const global=(y+box.y)*width+x+box.x;
          const src=global*4,dst=((y+border)*w+x+border)*4;
          bitmap.data[dst]=pixels[src];bitmap.data[dst+1]=pixels[src+1];bitmap.data[dst+2]=pixels[src+2];
        }
        engine.loadImage(bitmap);
        // Loading a new image resets Tesseract's segmentation to AUTO.
        engine.setVariable('tessedit_pageseg_mode',vertical?'5':'7');
        seen.push(normalize(engine.getText()));
      }
      observed.push(seen);records.push({lines,vertical,observations:seen});
    }
    const matches=matchWords(observed,expected),outputs=new Map();
    retryVerticalLines(records,matches,expected,box=>{
      onProgress('未照合の縦書きを再確認中');
      return reducedColumn(pixels,width,box,engines.get(true));
    });
    for(const [b,words] of matches)outputs.set(b,{...records[b],words});
    return outputs;
  }finally{for(const engine of engines.values())engine.destroy();}
}
