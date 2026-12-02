import {maskOutline} from './vector-geometry.mjs';

// Each visitor receives the reusable queue synchronously. Only accepted regions keep a copy.
export function components(flags, width, height, diagonal, visit) {
  const seen = new Uint8Array(flags.length), queue = new Int32Array(flags.length);
  for (let i=0;i<flags.length;i++) {
    if (!flags[i] || seen[i]) continue;
    let head=0,tail=1,left=i%width,right=left,top=Math.floor(i/width),bottom=top;
    seen[i]=1;queue[0]=i;
    while (head<tail) {
      const p=queue[head++],x=p%width,y=Math.floor(p/width);
      left=Math.min(x,left);right=Math.max(x,right);top=Math.min(y,top);bottom=Math.max(y,bottom);
      const x0=Math.max(0,x-1),x1=Math.min(width-1,x+1),y0=Math.max(0,y-1),y1=Math.min(height-1,y+1);
      for (let row=y0;row<=y1;row++) for (let col=x0;col<=x1;col++) {
        if (!diagonal && x!==col && y!==row) continue;
        const q=row*width+col;
        if (!seen[q] && flags[q]) {seen[q]=1;queue[tail++]=q;}
      }
    }
    visit({x:left,y:top,w:right-left+1,h:bottom-top+1},queue.subarray(0,tail));
  }
}

function filledInterior(pixels, pageWidth, rect) {
  const w=rect.w+2,h=rect.h+2, padded=new Uint8Array(w*h);
  for (const p of pixels) padded[(1+Math.floor(p/pageWidth)-rect.y)*w+1+p%pageWidth-rect.x]=1;
  const exterior=new Int32Array(padded.length);
  let read=0,write=1;padded[0]=2;
  while (read<write) {
    const p=exterior[read++],x=p%w,y=Math.floor(p/w);
    for (const q of [x&&p-1,x+1<w&&p+1,y&&p-w,y+1<h&&p+w]) {
      if (q!==false && q!==0 && !padded[q]) {padded[q]=2;exterior[write++]=q;}
    }
  }
  const inside=new Uint8Array(rect.w*rect.h);
  for (let y=0;y<rect.h;y++)for(let x=0;x<rect.w;x++) inside[y*rect.w+x]=padded[(y+1)*w+x+1]===2?0:1;
  return inside;
}

const bright=(rgb,i)=>Math.min(rgb[i*4],rgb[i*4+1],rgb[i*4+2]);
const luma=(rgb,i)=>(54*rgb[i*4]+183*rgb[i*4+1]+19*rgb[i*4+2])>>8;

function readingRuns(counts, gap, minCount) {
  const runs=[];
  let first=-1,last=-1;
  for (let k=0;k<=counts.length+gap;k++) {
    if (k<counts.length && counts[k]>=minCount) {
      if (first<0) first=k;
      last=k;
    } else if (first>=0 && k-last>gap) {
      runs.push([first,last+1]);first=-1;
    }
  }
  return runs;
}

function solidity(inside, width, height, area) {
  const points=[];
  for(let y=0;y<height;y++) {
    let left=width,right=-1;
    for(let x=0;x<width;x++) if(inside[y*width+x]) {left=Math.min(left,x);right=x;}
    if(right>=0)points.push([left,y],[right+1,y],[left,y+1],[right+1,y+1]);
  }
  points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  function half(vertices) {
    const hull=[];
    for(const p of vertices){
      while(hull.length>=2){
        const a=hull[hull.length-2],b=hull[hull.length-1];
        if((b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0])>0)break;
        hull.pop();
      }
      hull.push(p);
    }
    hull.pop();
    return hull;
  }
  const hull=half(points).concat(half(points.reverse()));
  let twiceArea=0;
  for(let i=0;i<hull.length;i++) {
    const p=hull[i],q=hull[(i+1)%hull.length];
    twiceArea+=p[0]*q[1]-p[1]*q[0];
  }
  return 2*area/Math.max(1,Math.abs(twiceArea));
}

function detectAtSize(rgb,width,height) {
  const white=new Uint8Array(width*height);
  for(let i=0;i<white.length;i++) white[i]=Number(rgb[i*4+3]>=245&&bright(rgb,i)>=237);
  const bubbles=[];
  components(white,width,height,false,(rect,pixels)=>{
    const {x,y,w,h}=rect,pageArea=width*height;
    if (pixels.length<Math.max(50,pageArea*.0015) || pixels.length>pageArea*.20 ||
        w<14 || h<16 || w>width*.92 || h>height*.65 || pixels.length<w*h*.32) return;
    const inside=filledInterior(pixels,width,rect), count=inside.reduce((n,b)=>n+b,0);
    if (solidity(inside,w,h,count)<.74) return;
    const ink=new Uint8Array(w*h);
    let darkCount=0;
    const margin=Math.max(2,Math.round(Math.min(width,height)/400));
    const columns=new Int32Array(w), rows=new Int32Array(h);
    for(let yy=margin; yy<h-margin; yy++)for(let xx=margin; xx<w-margin; xx++) {
      const at=yy*w+xx, src=(yy+y)*width+x+xx;
      if (!inside[at] || !inside[at-margin] || !inside[at+margin] || !inside[at-margin*w] || !inside[at+margin*w]) continue;
      if (luma(rgb,src)>=145) continue;
      ink[at]=1;darkCount++;columns[xx]++;rows[yy]++;
    }
    if (darkCount/count<.012 || darkCount/count>.35) return;
    // Lettering produces repeated enclosed marks. This rejects a white shirt or eye with only a broad shadow.
    let plausible=0, largest=0;
    components(ink,w,h,true,(box,points)=>{
      largest=Math.max(largest,points.length);
      if(points.length>=3 && box.w<=w*.56 && box.h<=h*.56 && box.w>=2 && box.h>=2) plausible++;
    });
    if (plausible<2 || largest>darkCount*.84) return;
    const gap=Math.max(1,Math.floor(Math.min(w,h)/100));
    const vertical=readingRuns(columns,gap,2).filter(([a,b])=>b-a>=3).reverse().map(([a,b])=>{
      let top=h,bottom=-1;
      for(let yy=0;yy<h;yy++)for(let xx=a;xx<b;xx++) if(ink[yy*w+xx]) {top=Math.min(top,yy);bottom=Math.max(bottom,yy);}
      return {x:x+a,y:y+top,w:b-a,h:bottom-top+1};
    });
    const horizontal=readingRuns(rows,gap,2).filter(([a,b])=>b-a>=3).map(([a,b])=>{
      let left=w,right=-1;
      for(let yy=a;yy<b;yy++)for(let xx=0;xx<w;xx++)if(ink[yy*w+xx]){left=Math.min(left,xx);right=Math.max(right,xx);}
      return {x:x+left,y:y+a,w:right-left+1,h:b-a};
    });
    if(!vertical.length || !horizontal.length) return;
    // Isolated pencil marks on a sheet can form a long white pocket. Actual
    // single-line lettering occupies a substantial fraction of its baseline.
    if(w>4*h && horizontal.length===1 && vertical.reduce((n,c)=>n+c.w,0)<horizontal[0].w*.40) return;
    if(h>4*w && vertical.length===1 && horizontal.reduce((n,c)=>n+c.h,0)<vertical[0].h*.40) return;
    bubbles.push({rect,inside,vertical,horizontal});
  });
  return bubbles;
}

// Expand only through a narrow border at the outside of the white paper. Glyphs inside stay on the text layer.
export function bubbleMasks(bubble,rgb,width,height) {
  const margin=Math.max(2,Math.min(10,Math.round(Math.min(width,height)*.0032)));
  const {rect,inside}=bubble;
  const x=Math.max(0,rect.x-margin),y=Math.max(0,rect.y-margin);
  const w=Math.min(width,rect.x+rect.w+margin)-x,h=Math.min(height,rect.y+rect.h+margin)-y;
  const body=new Uint8Array(w*h),rim=new Uint8Array(w*h),covered=new Uint8Array(w*h),text=new Uint8Array(w*h);
  const depth=new Uint8Array(w*h),queue=new Int32Array(w*h);
  let read=0,write=0;
  for(let row=0;row<rect.h;row++)for(let col=0;col<rect.w;col++){
    const orig=row*rect.w+col;
    if(!inside[orig])continue;
    const at=(row+rect.y-y)*w+col+rect.x-x;
    body[at]=1;covered[at]=1;
    if(!row || !col || row+1===rect.h || col+1===rect.w || !inside[orig-1] || !inside[orig+1] || !inside[orig-rect.w] || !inside[orig+rect.w]){
      queue[write++]=at;depth[at]=1;
    }else if(bright(rgb,(row+rect.y)*width+col+rect.x)<226) text[at]=1;
  }
  while(read<write){
    const at=queue[read++],d=depth[at],col=at%w,row=Math.floor(at/w);
    if(d>margin) continue;
    for(const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1]]){
      const cx=col+dx,cy=row+dy;
      if(cx<0 || cx>=w || cy<0 || cy>=h)continue;
      const q=cy*w+cx;
      if(covered[q] || depth[q])continue;
      depth[q]=d+1;
      const src=(cy+y)*width+cx+x;
      if(luma(rgb,src)>214)continue;
      queue[write++]=q;covered[q]=1;rim[q]=1;
    }
  }
  return {x,y,w,h,body,rim,text,covered};
}

function colorOf(rgb,at){return [rgb[at],rgb[at+1],rgb[at+2]];}
function hex(c){return '#'+c.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');}

// Outlines carry the measured edge shades. Text remains removable even when its spelling is unknown.
export function printedPaths(mask,rect,rgb,pageWidth) {
  const {x,y,w,h}=rect;
  const bands=new Map();
  for(let i=0;i<mask.length;i++){
    if(!mask[i])continue;
    const src=(y+Math.floor(i/w))*pageWidth+x+i%w;
    const key=luma(rgb,src)>>5;
    if(!bands.has(key))bands.set(key,{mask:new Uint8Array(w*h),color:[0,0,0],n:0});
    const b=bands.get(key),c=colorOf(rgb,src*4);
    b.mask[i]=1;b.n++;
    for(let k=0;k<3;k++)b.color[k]+=c[k];
  }
  const result=[];
  for(const b of bands.values()){
    const d=maskOutline(b.mask,w,h);
    if(d)result.push('<path fill="'+hex(b.color.map(n=>n/b.n))+'" d="'+d+'"/>');
  }
  return result.join('');
}


export function findBalloons(rgb,width,height) {
  const native=detectAtSize(rgb,width,height);
  const scale=Math.min(1,1600/Math.max(width,height));
  if(scale===1 || !native.length) return native;
  const sw=Math.max(1,Math.round(width*scale)),sh=Math.max(1,Math.round(height*scale));
  const small=new Uint8ClampedArray(sw*sh*4),sx=width/sw,sy=height/sh;
  for(let y=0;y<sh;y++)for(let x=0;x<sw;x++) {
    const l=Math.floor(x*sx),r=Math.max(l+1,Math.round((x+1)*sx));
    const t=Math.floor(y*sy),b=Math.max(t+1,Math.round((y+1)*sy));
    const sums=[0,0,0,0];
    for(let row=t;row<b;row++)for(let col=l;col<r;col++){
      const p=(row*width+col)*4;
      for(let k=0;k<4;k++)sums[k]+=rgb[p+k];
    }
    const count=(r-l)*(b-t);
    for(let k=0;k<4;k++)small[(y*sw+x)*4+k]=sums[k]/count;
  }
  const coarse=detectAtSize(small,sw,sh).map(({rect})=>({x:rect.x*sx,y:rect.y*sy,w:rect.w*sx,h:rect.h*sy}));
  return native.filter(({rect:a})=>coarse.some(b=>{
    const w=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x));
    const h=Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
    const shared=w*h;
    return shared/(a.w*a.h+b.w*b.h-shared)>.65;
  }));
}
