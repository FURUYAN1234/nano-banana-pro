import {outlinedRegion,panelRowSpans} from './panel-outline.js';

export const commonName='ページ共通';
export const crossingName='枠をまたぐ演出';
export const folderName=id=>id===9?crossingName:id===0?commonName:String(id).padStart(2,'0')+'コマ目';

export function panelMap({width,height,regions,shared=[]},w,h){
  if(width!==w||height!==h||![w,h].every(Number.isSafeInteger)||w<=0||h<=0||w*h>32000000||
    !Array.isArray(regions)||!regions.length||regions.length>8||!Array.isArray(shared)||shared.length>8)
    throw Error('原稿とコマの寸法・数を確認してください。');
  const map=new Uint8Array(w*h);
  const items=regions.map((r,i)=>({id:i+1,r:r.outline?outlinedRegion({width,height},r.outline,r.exclusions):r}));
  // A small inset owns its own pixels. A traced foreground has final priority.
  items.sort((a,b)=>b.r.width*b.r.height-a.r.width*a.r.height);
  for(const {id,r} of [...items,...shared.map(r=>({id:9,r}))]){
    const {x,y,width:a,height:b}=r;
    const shape=outlinedRegion({width,height},r.outline||[[x,y],[x+a,y],[x+a,y+b],[x,y+b]],r.exclusions);
    for(const [row,spans] of panelRowSpans(shape).entries()){
      const offset=(row+shape.y)*w;
      for(const [left,right] of spans)map.fill(id,offset+left,offset+right);
    }
  }
  const present=new Uint8Array(10);
  for(let i=0;i<map.length;i++)present[map[i]]=1;
  const ids=Array.from(present.keys()).filter(i=>present[i]);
  if(items.some(({id})=>!ids.includes(id)))throw Error('重なりで空になるコマがあります。輪郭を調整してください。');
  return {map,ids,width,height};
}

// Keep a balloon with its lettering. If it straddles panels the whole object
// must remain above both panels, including a tail or a protruding outline.
export function objectOwner({map,width,height},box){
  const {left,top,right,bottom}=box;
  let id=0;
  for(let y=Math.max(0,top);y<Math.min(height,bottom);y++)
    for(let x=Math.max(0,left);x<Math.min(width,right);x++){
      const seen=map[y*width+x];
      if(seen && id && seen!==id)return 9;
      if(seen)id=seen;
    }
  return id||9;
}

// Crop before encoding. Each non-transparent pixel is written once only.
export function splitArtwork({map,width},layer){
  const {left=0,top=0,imageData:{width:w,height:h,data}}=layer;
  const bounds=new Map();
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    if(!data[(y*w+x)*4+3])continue;
    const id=map[(y+top)*width+x+left];
    let box=bounds.get(id);
    if(!box){box={x,y,r:x,b:y};bounds.set(id,box);}
    box.x=Math.min(box.x,x);box.r=Math.max(box.r,x);box.b=y;
  }
  const pieces=new Map();
  for(const [id,box] of bounds){
    const cw=box.r-box.x+1,ch=box.b-box.y+1;
    const pixels=new Uint8ClampedArray(cw*ch*4);
    for(let y=box.y;y<=box.b;y++)for(let x=box.x;x<=box.r;x++){
      if(map[(y+top)*width+x+left]!==id)continue;
      const i=(y*w+x)*4;
      const j=((y-box.y)*cw+x-box.x)*4;
      for(let k=0;k<4;k++)pixels[j+k]=data[i+k];
    }
    pieces.set(id,{name:layer.name,hidden:layer.hidden,left:left+box.x,top:top+box.y,
      imageData:{width:cw,height:ch,data:pixels}});
  }
  return pieces;
}
