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

function hasLooseColorTexture(details, ink, width, radius, area) {
  let isolated = 0;
  for (const pixel of details) {
    let nearInk = false;
    for (let dy = -radius; dy <= radius && !nearInk; dy++) {
      const reach = radius - Math.abs(dy);
      for (let dx = -reach; dx <= reach && !nearInk; dx++) {
        nearInk = Boolean(ink[pixel + dy * width + dx]);
      }
    }
    if (!nearInk && ++isolated > area * .03) return true;
  }
  return false;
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
    let darkCount=0, neutralInk=0;
    const colorDetails=[];
    const margin=Math.max(2,Math.round(Math.min(width,height)/400));
    const columns=new Int32Array(w), rows=new Int32Array(h);
    for(let yy=margin; yy<h-margin; yy++)for(let xx=margin; xx<w-margin; xx++) {
      const at=yy*w+xx, src=(yy+y)*width+x+xx;
      if (!inside[at] || !inside[at-margin] || !inside[at+margin] || !inside[at-margin*w] || !inside[at+margin*w]) continue;
      const shade=luma(rgb,src);
      const chroma=Math.max(rgb[src*4],rgb[src*4+1],rgb[src*4+2])-bright(rgb,src);
      if (shade>=145) {
        if(shade<=232 && chroma>=50) colorDetails.push(at);
        continue;
      }
      if(chroma<=32) neutralInk++;
      ink[at]=1;darkCount++;columns[xx]++;rows[yy]++;
    }
    if (darkCount/count<.012 || darkCount/count>.35) return;
    // Food, decorations and other white objects can contain dark marks. When
    // most marks are colored, distinguish loose color detail from the fringe
    // surrounding the strokes of colored lettering.
    if(colorDetails.length>darkCount && neutralInk<darkCount*.25 &&
        hasLooseColorTexture(colorDetails,ink,w,Math.max(1,Math.floor(margin/3)),count)) return;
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

// Measure the printed rim along outward normals instead of assuming a width from page size.
function measureRim({rect,inside}, rgba, width, height) {
  const {x,y,w,h}=rect;
  const inBody=(cx,cy)=>cx>=0&&cy>=0&&cx<w&&cy<h&&inside[cy*w+cx];
  const perimeter=[];
  for(let row=0;row<h;row++)for(let col=0;col<w;col++) {
    if(inBody(col,row)&&(!inBody(col-1,row)||!inBody(col+1,row)||!inBody(col,row-1)||!inBody(col,row+1)))perimeter.push(row*w+col);
  }
  const limit=Math.min(28,Math.max(8,Math.ceil(Math.min(w,h)*.11)));
  const widths=[],tones=[[],[],[]], stride=Math.max(1,Math.floor(perimeter.length/512));
  for(let i=0;i<perimeter.length;i+=stride) {
    const cx=perimeter[i]%w,cy=Math.floor(perimeter[i]/w);
    let nx=0,ny=0;
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)if(inBody(cx+dx,cy+dy)){nx-=dx;ny-=dy;}
    const normal=Math.hypot(nx,ny);if(!normal)continue;
    const ray=[];
    for(let step=1;step<=limit;step++) {
      const px=x+cx+Math.round(nx*step/normal),py=y+cy+Math.round(ny*step/normal);
      if(px<0||py<0||px>=width||py>=height)break;
      ray.push(4*(py*width+px));
    }
    if(ray.length<4)continue;
    let sample=0;
    for(let j=1;j<3;j++)if(luma(rgba,ray[j]/4)<luma(rgba,ray[sample]/4))sample=j;
    const p=ray[sample];
    if(luma(rgba,p/4)>189)continue;
    for(let k=0;k<3;k++)tones[k].push(rgba[p+k]);
    for(let j=sample+1;j<ray.length;j++) {
      const q=ray[j];
      if(Math.max(...[0,1,2].map(k=>Math.abs(rgba[q+k]-rgba[p+k])))>17) {widths.push(j+.5);break;}
    }
  }
  const quantile=(v,t,otherwise)=>v.length?v.sort((a,b)=>a-b)[Math.floor(t*(v.length-1))]:otherwise;
  return {width:Math.max(1.5,quantile(widths,.58,Math.max(2,Math.min(width,height)*.0032))),tone:tones.map(channel=>quantile(channel,.5,32)),hasRim:widths.length>=Math.max(3,tones[0].length*.12)};
}

export function bubbleMasks(bubble,rgba,width,height) {
  const {rect,inside}=bubble,edge=measureRim(bubble,rgba,width,height);
  // The corner of a speech-balloon tail can extend past the width of its sides.
  const reach=edge.hasRim ? Math.ceil(edge.width*3)+2 : 1, margin=reach+2;
  const x=Math.max(0,rect.x-margin),y=Math.max(0,rect.y-margin);
  const w=Math.min(width,rect.x+rect.w+margin)-x,h=Math.min(height,rect.y+rect.h+margin)-y;
  const body=new Uint8Array(w*h),rim=new Uint8Array(w*h),covered=new Uint8Array(w*h),text=new Uint8Array(w*h);
  const distance=new Uint16Array(w*h).fill(reach*3+9);
  for(let row=0;row<rect.h;row++)for(let col=0;col<rect.w;col++) {
    const i=row*rect.w+col;
    if(!inside[i])continue;
    const at=(row+rect.y-y)*w+col+rect.x-x,src=(row+rect.y)*width+col+rect.x;
    body[at]=covered[at]=1;distance[at]=0;
    if(row&&col&&row+1<rect.h&&col+1<rect.w&&inside[i-1]&&inside[i+1]&&inside[i-rect.w]&&inside[i+rect.w]&&bright(rgba,src)<226)text[at]=1;
  }
  for(const dir of [1,-1]) {
    for(let i=dir===1?0:distance.length-1;i>=0&&i<distance.length;i+=dir) {
      if(!distance[i])continue;
      const cx=i%w,row=Math.floor(i/w)-dir,side=cx-dir;
      let d=distance[i];
      if(side>=0&&side<w)d=Math.min(d,distance[i-dir]+3);
      if(row>=0&&row<h) {
        const j=i-w*dir;d=Math.min(d,distance[j]+3);
        if(cx>0)d=Math.min(d,distance[j-1]+4);if(cx+1<w)d=Math.min(d,distance[j+1]+4);
      }
      distance[i]=d;
    }
  }
  if (!edge.hasRim) {
    for (let i=0;i<distance.length;i++) if (distance[i]<=4) covered[i]=1;
    return {x,y,w,h,body,rim,text,covered,rimTone:edge.tone,hasRim:false};
  }
  const queue=new Int32Array(w*h);
  let read=0,write=0;
  for(let i=0;i<body.length;i++)if(!body[i]&&distance[i]<=Math.max(1.5,edge.width-.75)*3){rim[i]=covered[i]=1;queue[write++]=i;}
  while(read<write) {
    const p=queue[read++],cx=p%w,cy=Math.floor(p/w);
    for(let row=Math.max(0,cy-1);row<=Math.min(h-1,cy+1);row++)for(let col=Math.max(0,cx-1);col<=Math.min(w-1,cx+1);col++){
      const q=row*w+col;if(covered[q]||distance[q]>3*reach)continue;
      const at=4*((row+y)*width+col+x);
      if(Math.max(Math.abs(rgba[at]-edge.tone[0]),Math.abs(rgba[at+1]-edge.tone[1]),Math.abs(rgba[at+2]-edge.tone[2]))>15)continue;
      rim[q]=covered[q]=1;queue[write++]=q;
    }
  }
  // Include edge antialiasing in the repaint request without attaching background pixels to the balloon.
  for(let i=0;i<rim.length;i++)if(rim[i]){
    const row=Math.floor(i/w),col=i%w;
    for(let yy=Math.max(0,row-1);yy<=Math.min(h-1,row+1);yy++)for(let xx=Math.max(0,col-1);xx<=Math.min(w-1,col+1);xx++)covered[yy*w+xx]=1;
  }
  return {x,y,w,h,body,rim,text,covered,rimTone:edge.tone,hasRim:edge.hasRim};
}

function hex(c){return '#'+c.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');}

// Print each connected glyph in its own ink colour. Intermediate shades at its edge
// encode coverage on white paper, so they do not become separate dots in the SVG.
export function printedPaths(mask,rect,rgba,pageWidth) {
  const {x,y,w,h}=rect,paths=[];
  components(mask,w,h,true,(box,points)=>{
    const shade=new Uint32Array(256);
    for(const p of points){const q=(y+Math.floor(p/w))*pageWidth+x+p%w;shade[luma(rgba,q)]++;}
    let rank=0,cut=0;
    for(;cut<255;cut++){rank+=shade[cut];if(rank>=points.length*.25)break;}
    const rgb=[0,0,0];let samples=0;
    for(const p of points){
      const q=(y+Math.floor(p/w))*pageWidth+x+p%w;
      if(luma(rgba,q)>cut)continue;
      for(let k=0;k<3;k++)rgb[k]+=rgba[4*q+k];samples++;
    }
    const tone=rgb.map(value=>Math.round(value/samples)),delta=tone.map(value=>255-value);
    const norm=delta.reduce((sum,v)=>sum+v*v,0);
    const shape=new Uint8Array(box.w*box.h);
    for(const p of points){
      const row=Math.floor(p/w),col=p%w,q=4*((y+row)*pageWidth+x+col);
      const amount=delta.reduce((sum,v,k)=>sum+v*(255-rgba[q+k]),0);
      if(amount>=norm*.49)shape[(row-box.y)*box.w+col-box.x]=1;
    }
    const d=maskOutline(shape,box.w,box.h);
    if(d)paths.push('<path transform="translate('+box.x+' '+box.y+')" fill="'+hex(tone)+'" d="'+d+'"/>');
  });
  return paths.join('');
}

export function balloonShape(m,source,background,pageWidth) {
  const outer=m.body.slice(),inner=m.body.slice(),tone=m.rimTone;
  if(!m.hasRim)return '<path fill="white" d="'+maskOutline(inner,m.w,m.h)+'"/>';
  for(let i=0;i<m.covered.length;i++) {
    if(!m.covered[i]||m.body[i])continue;
    const p=4*((m.y+Math.floor(i/m.w))*pageWidth+m.x+i%m.w);
    // The registered, balloon-free image estimates the background under the outer stroke.
    // Recover coverage instead of keeping a separate colour for every antialias shade.
    let norm=0,dot=0,error=0;
    for(let k=0;k<3;k++){
      const direction=tone[k]-background[p+k];
      norm+=direction*direction;dot+=(source[p+k]-background[p+k])*direction;
    }
    const fraction=norm?Math.max(0,Math.min(1,dot/norm)):0;
    for(let k=0;k<3;k++)error=Math.max(error,Math.abs(source[p+k]-(background[p+k]*(1-fraction)+tone[k]*fraction)));
    if(norm>600 && error<24)outer[i]=Number(fraction>=.48);
    else outer[i]=m.rim[i];
    const nearPaper=m.body[i-1]||m.body[i+1]||m.body[i-m.w]||m.body[i+m.w];
    if(nearPaper && m.rim[i] && bright(source,p/4)>(255+Math.max(...tone))*.5)inner[i]=outer[i]=1;
  }
  return '<path fill="'+hex(tone)+'" d="'+maskOutline(outer,m.w,m.h,true)+'"/><path fill="white" d="'+maskOutline(inner,m.w,m.h)+'"/>';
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
