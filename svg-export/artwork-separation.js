// Local ink geometry and colour votes adapted from AI Tracer Nazori-kun 1.0.0 (MIT).
// Assign each original RGBA pixel to one material. The optional guide is excluded
// from the composite. Do not substitute a white background for transparent art.
function inspectRaster(rgba, width, height, sourcePalette) {
  const count = width * height;
  const ink = new Uint8Array(count);
  const luminance = new Uint8Array(count);
  const chroma = new Uint8Array(count);
  let chromatic = 0;
  for (let i = 0; i < count; i++) {
    const k = i * 4;
    const alpha = rgba[k + 3] / 255;
    const spread = Math.max(rgba[k], rgba[k + 1], rgba[k + 2]) - Math.min(rgba[k], rgba[k + 1], rgba[k + 2]);
    chroma[i] = Math.round(spread * alpha);
    if (chroma[i] >= 18) chromatic++;
    const luma = .2126 * rgba[k] + .7152 * rgba[k + 1] + .0722 * rgba[k + 2];
    luminance[i] = Math.round(255 + (luma - 255) * alpha);
  }
  const isColor = chromatic > Math.max(3, .004 * count);
  if (!isColor) ink.set(luminance);
  else {
    const radius = Math.max(1, Math.min(5, Math.round(Math.max(width, height) / 305)));
    for (let i = 0; i < count; i++) {
      const x = i % width, y = Math.floor(i / width);
      const lx = Math.min(radius, x), rx = Math.min(radius, width - 1 - x);
      const uy = Math.min(radius, y) * width, dy = Math.min(radius, height - 1 - y) * width;
      const surround = Math.max(
        Math.min(luminance[i - lx], luminance[i + rx]),
        Math.min(luminance[i - uy], luminance[i + dy]),
        Math.min(luminance[i - lx - uy], luminance[i + rx + dy]),
        Math.min(luminance[i + rx - uy], luminance[i - lx + dy]),
      );
      const light = luminance[i];
      const spread = chroma[i];
      const black = 2.1 * light + 4.2 * spread + 30;
      const ridge = 222 - Math.max(0, surround - light) * 2.7 + .9 * spread + Math.max(0, light - 112) * 1.8;
      ink[i] = Math.min(255, Math.max(0, Math.min(black, ridge)));
    }
  }
  const swatches = sourcePalette?.length ? classifySwatches(rgba, sourcePalette)
    : isColor ? detectSwatches(rgba, ink) : {};
  return { width, height, ink, isColor, rgba, ...swatches };
}

function detectSwatches(rgba, ink) {
  const histogram = new Map();
  const step = ink.length > 50000 ? 3 : 1;
  function key(r, g, b) {
    return ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
  }
  for (let i = 0; i < ink.length; i += step) {
    if (ink[i] < 155) continue;
    const k = i * 4;
    const alpha = rgba[k + 3] / 255;
    const r = Math.round(255 + (rgba[k] - 255) * alpha);
    const g = Math.round(255 + (rgba[k + 1] - 255) * alpha);
    const b = Math.round(255 + (rgba[k + 2] - 255) * alpha);
    const bin = key(r, g, b);
    const cell = histogram.get(bin) ?? [0, 0, 0, 0];
    cell[0] += r; cell[1] += g; cell[2] += b; cell[3]++;
    histogram.set(bin, cell);
  }
  const peaks = [...histogram.values()].sort((a, b) => b[3] - a[3]);
  const palette = [];
  for (const [rs, gs, bs, frequency] of peaks) {
    if (palette.length && frequency < Math.max(1, ink.length * .00009 / step)) break;
    const r = Math.round(rs / frequency), g = Math.round(gs / frequency), b = Math.round(bs / frequency);
    if (!palette.some(color => distance(r, g, b, color) < 25 ** 2)) palette.push([r, g, b]);
    if (palette.length >= 34) break;
  }
  if (!palette.length) palette.push([255, 255, 255]);
  return classifySwatches(rgba, palette);
}

function distance(r, g, b, color) {
  return (r - color[0]) ** 2 + (g - color[1]) ** 2 + (b - color[2]) ** 2;
}

function classifySwatches(rgba, palette) {
  const lookup = new Uint8Array(32768).fill(255);
  const colorClasses = new Uint8Array(rgba.length / 4);
  for (let i = 0; i < colorClasses.length; i++) {
    const k = i * 4;
    const a = rgba[k + 3] / 255;
    const r = Math.round(255 + (rgba[k] - 255) * a);
    const g = Math.round(255 + (rgba[k + 1] - 255) * a);
    const b = Math.round(255 + (rgba[k + 2] - 255) * a);
    const bin = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    if (lookup[bin] === 255) {
      let best = Infinity;
      for (let j = 0; j < palette.length; j++) {
        const d = distance((r & ~7) + 4, (g & ~7) + 4, (b & ~7) + 4, palette[j]);
        if (d < best) { best = d; lookup[bin] = j; }
      }
    }
    colorClasses[i] = lookup[bin];
  }
  return { colorClasses, palette };
}

const names = ['用紙','主線','黒ベタ','網点トーン','ハッチング','濃淡トーン','保留・細部',
  '基本色','1影','2影','ハイライト','色トレス線','影の境界線'];
const luma = (r,g,b) => (54*r+183*g+19*b)/256;

// Bidirectional chord lengths distinguish a broad ribbon from an area.
function measure(mask,w,h) {
  const short = new Uint8Array(mask.length);
  const long = new Uint8Array(mask.length);
  const histogram = new Uint32Array(65);
  for (let i=0; i<mask.length; i++) {
    if (!mask[i]) continue;
    const x=i%w,y=(i-x)/w;
    let min=65,max=0;
    for (const [dx,dy] of axes) {
      let length=1;
      for (const sign of [-1,1]) {
        for (let k=1;k<=32;k++) {
          const a=x+dx*sign*k,b=y+dy*sign*k;
          if(a<0||a>=w||b<0||b>=h||!mask[b*w+a]) break;
          length++;
        }
      }
      length=Math.round(length*(dy&&dx?Math.SQRT2:1));
      min=Math.min(min,length); max=Math.max(max,length);
    }
    short[i]=min; long[i]=max;
    if(max>=Math.max(7,min*3)&&min<=64) histogram[min]++;
  }
  let width=2, best=0;
  for(let i=1;i<=64;i++) {
    const score=histogram[i]/Math.sqrt(i);
    if(score>best) {width=i;best=score;}
  }
  return {short,long,width};
}
const axes=[[1,0],[0,1],[1,1],[1,-1]];

// Look for repeated separated marks along two axes (dots) or parallel
// strokes with a repeated gap perpendicular to the long direction.
function repeats(mask,i,w,h,dx,dy) {
  const x=i%w,y=(i-x)/w;
  let count=0, period=0;
  for(const sign of [-1,1]) {
    let last=0, on=true;
    for(let k=1;k<=32;k++){
      const a=x+sign*k*dx,b=y+sign*k*dy;
      if(a<0||a>=w||b<0||b>=h) break;
      const next=!!mask[b*w+a];
      if(next&&!on) {
        const gap=k-last;
        if(!period) period=gap;
        if(Math.abs(period-gap)>Math.max(1,period*.28)) break;
        last=k;
        if(++count>=2) return true;
      }
      on=next;
    }
  }
  return false;
}

function shadeMap(image,mask) {
  const {palette, colorClasses:ids,width:w}=image;
  const colors=palette.map(([r,g,b])=>{
    const angle=Math.atan2(Math.sqrt(3)*(g-b),2*r-g-b);
    return {angle,saturation:(Math.max(r,g,b)-Math.min(r,g,b))/Math.max(1,r,g,b),gray:Math.max(r,g,b)-Math.min(r,g,b)<18,
      light:luma(r,g,b),area:0,neighbors:new Set()};
  });
  for(let i=0;i<mask.length;i++) if(!mask[i]) {
    const c=colors[ids[i]];
    c.area++;
    for(const j of [i%w?i-1:-1,i-w]) if(j>=0&&!mask[j]&&ids[i]!==ids[j]) {
      c.neighbors.add(ids[j]); colors[ids[j]].neighbors.add(ids[i]);
    }
  }
  // Compare only adjacent shades of the same family, never all dark colors
  // against a single global "skin" or background sample.
  const families=colors.map((c,i)=>colors.map((d,j)=>j).filter(j=>{
    const d=colors[j];
    return i===j || (d.light<248 && c.gray===d.gray && (c.gray||
      (Math.cos(c.angle-d.angle)>.91 && Math.abs(c.saturation-d.saturation)<.29)));
  }));
  // Overlapping neighbourhoods keep e.g. bright skin from becoming the
  // reference swatch for the entire brown roof. Cache a vote per swatch/cell.
  const cell=48, cols=Math.ceil(w/cell), rows=Math.ceil(ids.length/w/cell);
  const size=colors.length, votes=new Uint32Array(cols*rows*size), cache=new Uint8Array(votes.length);
  for(let i=0;i<ids.length;i++) if(!mask[i])
    votes[(Math.floor(i/w/cell)*cols+Math.floor(i%w/cell))*size+ids[i]]++;
  return i=>{
    const x=Math.floor(i%w/cell),y=Math.floor(i/w/cell),id=ids[i],key=(y*cols+x)*size+id;
    if(cache[key]) return cache[key];
    const c=colors[id];
    let base=c,best=-1;
    const group=[];
    for(const j of families[id]) {
      let score=0;
      for(let b=Math.max(0,y-1);b<=Math.min(rows-1,y+1);b++)
        for(let a=Math.max(0,x-1);a<=Math.min(cols-1,x+1);a++)
          score+=votes[(b*cols+a)*size+j]*(a===x&&b===y?3:1);
      if(score<1) continue;
      const d=colors[j];
      if(!c.neighbors.has(j)&&id!==j&&![...c.neighbors].some(k=>colors[k].neighbors.has(j))) continue;
      if(score>best) {base=d;best=score;}
      group.push({d,score});
    }
    const delta=c.light-base.light;
    const middle=group.some(({d,score})=>score>best*.08&&d.light>c.light+13&&d.light<base.light-13);
    return cache[key]=delta>22?10:delta>=-15?7:middle?9:8;
  };
}

function analyze(image,threshold=180) {
  const {width:w,height:h,rgba,isColor,ink}=image, n=w*h;
  const mask=new Uint8Array(n), owner=new Uint8Array(n), guide=new Uint8Array(n);
  const flat=new Uint8ClampedArray(n*4);
  for(let i=0;i<n;i++) {
    const p=i*4,a=rgba[p+3]/255;
    for(let c=0;c<3;c++) flat[p+c]=255+(rgba[p+c]-255)*a;
    flat[p+3]=255;
    mask[i]=Number(ink[i]<threshold);
  }
  const {short,long,width}=measure(mask,w,h);
  const shades=isColor?shadeMap(image,mask):null;
  const solidCut=Math.max(6,Math.ceil(2.3*width));
  for(let i=0;i<n;i++) {
    const p=i*4,r=flat[p],g=flat[p+1],b=flat[p+2],x=i%w,y=(i-x)/w;
    const chroma=Math.max(r,g,b)-Math.min(r,g,b);
    if(!mask[i]){
      if(Math.min(r,g,b)>=250) {
        if(isColor&&x>=3&&x<w-3&&y>=3&&y<h-3 &&
           [1,w].some(d=>ink[i-3*d]<threshold&&ink[i+3*d]<threshold)) owner[i]=10;
        continue;
      }
      owner[i]=isColor?shades(i):5;
      continue;
    }
    if(isColor&&chroma>30) {owner[i]=11;continue;}
    if(short[i]>=solidCut&&long[i]<short[i]*3) {owner[i]=luma(r,g,b)<95?2:5;continue;}
    if(long[i]<Math.max(6,width*2)&&short[i]<=5) {
      owner[i]=axes.filter(([dx,dy])=>repeats(mask,i,w,h,dx,dy)).length>=2?3:6;
      continue;
    }
    owner[i]=1;
    if(short[i]<=Math.min(5,width+1)&&long[i]>=8) {
      for(const [dx,dy] of axes) {
        if(x<4*Math.abs(dx)||x+4*Math.abs(dx)>=w||y<4*Math.abs(dy)||y+4*Math.abs(dy)>=h) continue;
        const step=dx+dy*w;
        if(mask[i+step*4]&&mask[i-step*4]&&mask[i+step*2]&&mask[i-step*2]&&
           repeats(mask,i,w,h,-dy,dx)) {owner[i]=4;break;}
      }
    }
  }
  // A curved line may be short along all four measurement axes. Propagate
  // the classification along connected tips, without swallowing isolated dots.
  for(let pass=0;pass<4;pass++) {
    const prior=owner.slice();
    for(let i=0;i<n;i++) {
      if(prior[i]!==6&&prior[i]!==3&&prior[i]!==2) continue;
      const x=i%w;
      let line=0,solid=0;
      for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++) {
        if(x+dx<0||x+dx>=w) continue;
        const label=prior[i+dx+w*dy];
        if(label===1) line++;
        if(label===2) solid++;
      }
      if(line&&(prior[i]!==2||solid<=2)) owner[i]=1;
    }
  }
  // A single connected flat swatch should not show a grid of local votes.
  if(isColor) {
    const seen=new Uint8Array(n), queue=new Int32Array(n), ids=image.colorClasses;
    const votes=new Uint32Array(11);
    for(let start=0;start<n;start++) {
      if(seen[start]||owner[start]<7||owner[start]>10) continue;
      let size=1;
      queue[0]=start; seen[start]=1; votes.fill(0);
      for(let head=0;head<size;head++) {
        const i=queue[head]; votes[owner[i]]++;
        for(const j of [i%w?i-1:-1,(i+1)%w?i+1:-1,i-w,i+w]) {
          if(j<0||j>=n||seen[j]||ids[j]!==ids[i]||owner[j]<7||owner[j]>10) continue;
          seen[j]=1; queue[size++]=j;
        }
      }
      let most=7;
      for(let j=8;j<=10;j++) if(votes[j]>votes[most]) most=j;
      for(let j=0;j<size;j++) owner[queue[j]]=most;
    }
  }
  // Reconcile a proposed local cleanup against actual source contrasts.
  // Only bridge a one-pixel break when two aligned strokes support it.
  const before=owner.slice();
  let corrections=0;
  for(let y=2;y<h-2;y++) for(let x=2;x<w-2;x++) {
    const i=y*w+x;
    if(mask[i]||ink[i]>=245||ink[i]>threshold+48) continue;
    for(const d of [1,w,w-1,w+1]) {
      if(before[i-d]===1&&before[i+d]===1&&before[i-2*d]===1&&before[i+2*d]===1
         &&Math.abs(ink[i-2*d]-ink[i+2*d])<48) {
        owner[i]=1; corrections++; break;
      }
    }
  }
  if(isColor) for(let i=0;i<n;i++) {
    if(owner[i]!==8&&owner[i]!==9) continue;
    for(const j of [i%w?i-1:-1,(i+1)%w?i+1:-1,i-w,i+w])
      if(owner[j]>=7&&owner[j]<=10&&owner[j]!==owner[i]) {guide[i]=1; break;}
  }
  const counts=new Array(names.length).fill(0);
  for(let i=0;i<n;i++) {counts[owner[i]]++;counts[12]+=guide[i];}
  return {owner,guide,stats:{width,counts,corrections}};
}


export function classifyArtwork(rgba,width,height) {
  if (rgba.length !== width*height*4) throw Error('絵の寸法と画素数が一致しません。');
  const image = inspectRaster(rgba,width,height);
  const {owner,guide,stats} = analyze(image);
  const boxes = names.map((name,id)=>({name,id,left:width,top:height,right:0,bottom:0}));
  function mark(box,x,y) {
    box.left=Math.min(box.left,x); box.right=Math.max(box.right,x+1);
    box.top=Math.min(box.top,y); box.bottom=Math.max(box.bottom,y+1);
  }
  for(let i=0;i<owner.length;i++){
    if(!rgba[i*4+3])continue;
    const x=i%width, y=(i-x)/width;
    mark(boxes[owner[i]],x,y);
    if(guide[i])mark(boxes[12],x,y);
  }
  const layers=boxes.filter(b=>b.right).map(b=>({...b,width:b.right-b.left,height:b.bottom-b.top,hidden:b.id===12}));
  function pixels(layer) {
    const {left,top,width:w,height:h,id}=layer;
    const data=new Uint8ClampedArray(w*h*4);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=(y+top)*width+x+left, j=(y*w+x)*4;
      if(id===12){
        if(guide[i]&&rgba[i*4+3]){data[j]=62;data[j+1]=110;data[j+2]=245;data[j+3]=255;}
      }else if(owner[i]===id){
        const p=i*4;
        data[j]=rgba[p];data[j+1]=rgba[p+1];data[j+2]=rgba[p+2];data[j+3]=rgba[p+3];
      }
    }
    return data;
  }
  return {layers,pixels,stats};
}

export function checkAssembly(source,reconstructed){
  if(source.length!==reconstructed.length)throw Error('再合成の寸法が一致しません。');
  let changed=0, alphaMismatch=0, maxError=0;
  for(let i=0;i<source.length;i+=4){
    if(source[i+3]!==reconstructed[i+3])alphaMismatch++;
    if(!source[i+3])continue;
    const error=Math.max(Math.abs(source[i]-reconstructed[i]),Math.abs(source[i+1]-reconstructed[i+1]),Math.abs(source[i+2]-reconstructed[i+2]));
    maxError=Math.max(maxError,error);
    if(error>8)changed++;
  }
  return {changed,alphaMismatch,maxError};
}
