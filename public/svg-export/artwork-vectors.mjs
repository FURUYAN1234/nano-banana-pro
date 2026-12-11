import {splitInk,maskOutline,pressureStroke} from './vector-geometry.mjs';
import {components} from './manga-regions.mjs';

const precision=n=>String(Math.round(n*100)/100);
const colorHex=rgb=>'#'+rgb.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');

function similarInkSample(rgba, a, b) {
  a *= 4;
  b *= 4;
  return Math.abs(rgba[a] - rgba[b]) <= 6 && Math.abs(rgba[a+1] - rgba[b+1]) <= 6 &&
    Math.abs(rgba[a+2] - rgba[b+2]) <= 6 && Math.abs(rgba[a+3] - rgba[b+3]) <= 6;
}

// One solid ink mark can cross both light and dark paint. Seed it from the
// contrast detector, then keep its narrow constant-colour support together
// before erasing the paint under it. Leave broad flat fills in the paint layer.
function completeUniformInk(mask, rgba, width) {
  const pixels = rgba.byteOffset % 4 ? rgba.slice() : rgba;
  const colors = new Uint32Array(pixels.buffer, pixels.byteOffset, mask.length);
  const visited = new Uint8Array(mask.length), queue = new Int32Array(mask.length);
  for (let seed = 0; seed < mask.length; seed++) {
    if (!mask[seed] || visited[seed]) continue;
    const color = colors[seed];
    let first = 0, count = 1, perimeter = 0, marked = 0, continuous = 0;
    let left = width, right = 0, firstPixel = seed, lastPixel = seed;
    queue[0] = seed;
    visited[seed] = 1;
    while (first < count) {
      const p = queue[first++], x = p % width;
      left = Math.min(left, x);
      right = Math.max(right, x);
      firstPixel = Math.min(firstPixel, p);
      lastPixel = Math.max(lastPixel, p);
      marked += mask[p];
      for (const q of [x ? p - 1 : -1, x + 1 < width ? p + 1 : -1, p - width, p + width]) {
        if (q < 0 || q >= mask.length || colors[q] !== color) {
          perimeter++;
          if (q >= 0 && q < mask.length && similarInkSample(rgba, seed, q)) continuous++;
        } else if (!visited[q]) {
          visited[q] = 1;
          queue[count++] = q;
        }
      }
    }
    // For a long band, twice its area divided by its perimeter estimates
    // its width. The local contrast detector already searches up to 11 px.
    const thickness = 2 * count / perimeter;
    const span = Math.max(right - left + 1, Math.floor(lastPixel / width) - Math.floor(firstPixel / width) + 1);
    if (count < 24 || marked === count || marked < count * .02 || thickness > 11 ||
      span < 6 * thickness || continuous > .5 * perimeter) continue;
    for (let i = 0; i < count; i++) mask[queue[i]] = 1;
  }
}

// Two nearby light marks can trigger the contrast detector on the dark paint
// between them. Ink has a boundary; this kind of background continues through
// most of the proposed contour with the same colour and alpha.
function continuesIntoPaint(pixels, mask, rgba, width) {
  let edges = 0, continuous = 0;
  for (const p of pixels) {
    const x = p % width;
    for (const q of [x ? p - 1 : -1, x + 1 < width ? p + 1 : -1, p - width, p + width]) {
      if (q < 0 || q >= mask.length || mask[q]) continue;
      edges++;
      if (similarInkSample(rgba, p, q)) continuous++;
    }
  }
  return edges > 0 && continuous > .6 * edges;
}

function paintUnderInk(source,mask,width,height){
  // Include the antialiased fringe. Using mixed edge colours as paint seeds
  // would produce a second, blocky silhouette underneath the editable stroke.
  const color = source.slice();
  const fringe = mask.slice();
  for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
    const p = row * width + col;
    if (!mask[p]) continue;
    if (row && col && row + 1 < height && col + 1 < width &&
        mask[p-1] && mask[p+1] && mask[p-width] && mask[p+width]) continue;
    for (let y = Math.max(0,row-2); y <= Math.min(height-1,row+2); y++) {
      for (let x = Math.max(0,col-2); x <= Math.min(width-1,col+2); x++) {
        if ((x-col)**2 + (y-row)**2 <= 5) fringe[y*width+x] = 1;
      }
    }
  }
  const queue = new Int32Array(mask.length);
  let first = 0, last = 0;
  for (let p = 0; p < fringe.length; p++) {
    if (!fringe[p]) continue;
    const col = p % width, row = Math.floor(p / width);
    const adjacent = [col ? p-1 : -1, row ? p-width : -1,
      col+1 < width ? p+1 : -1, row+1 < height ? p+width : -1];
    let sourceIndex = -1, bestDistance = Infinity;
    for (const q of adjacent) if (q >= 0 && fringe[q] === 0) {
      let distance = 0;
      for (let k = 0; k < 4; k++) distance += (source[4*p+k] - source[4*q+k])**2;
      if (distance < bestDistance) {bestDistance = distance; sourceIndex = q;}
    }
    if (sourceIndex < 0) continue;
    color.set(source.subarray(4*sourceIndex,4*sourceIndex+4),4*p);
    fringe[p] = 2;
    queue[last++] = p;
  }
  // Carry a real neighbouring paint colour across the line. Averaging pixels
  // from opposite sides would insert a new colour band visible on enlargement.
  while (first < last) {
    const p = queue[first++], col = p % width, row = Math.floor(p / width);
    for (const q of [col ? p-1 : -1, row ? p-width : -1,
         col+1 < width ? p+1 : -1, row+1 < height ? p+width : -1]) {
      if (q < 0 || fringe[q] !== 1) continue;
      fringe[q] = 2; queue[last++] = q;
      color.set(color.subarray(4*p,4*p+4),4*q);
    }
  }
  return color;
}

// Estimate a physical ink colour from the dark core of a connected mark. Edge shades
// result from partial coverage and are represented by the geometry at SVG render time.
function coreTone(pixels,gray,rgba){
  const counts=new Uint32Array(256);
  for(const p of pixels)counts[gray[p]]++;
  let level=0,n=counts[0];
  while(level<255&&n<pixels.length*.30)n+=counts[++level];
  const sum=[0,0,0];let used=0;
  for(const p of pixels)if(gray[p]<=level){for(let k=0;k<3;k++)sum[k]+=rgba[4*p+k];used++;}
  return sum.map(v=>Math.round(v/used));
}

const matteDX=[0,-3,3,0,0,-3,3,-3,3];
const matteDY=[0,0,0,-3,3,-3,-3,3,3];

// Resolve coverage against the nearby fill that actually mixed with the ink.
// At an intersection a stroke can cross two different fills within one pixel.
function measureCoverage(source, paint, width, index, tone) {
  const at=index*4, data=paint.data;
  if (tone.every((channel,k)=>Math.abs(source[at+k]-channel)<=5)) return 1;
  const col=index%width, height=source.length/(width*4), row=Math.floor(index/width);
  let bestError=Infinity, alpha=0;
  for (let sample=0; sample<9; sample++) {
    const dx=matteDX[sample];
    const dy=matteDY[sample];
    if (col+dx<0 || col+dx>=width || row+dy<0 || row+dy>=height) continue;
    const q=4*(index+dy*width+dx);
    let norm=0, dot=0;
    for (let k=0; k<3; k++) {
      const d=tone[k]-data[q+k]; norm+=d*d; dot+=d*(source[at+k]-data[q+k]);
    }
    if (norm<400) continue;
    const a=Math.min(1,Math.max(0,dot/norm));
    let error=0;
    for (let k=0;k<3;k++) {
      const predicted=data[q+k]+a*(tone[k]-data[q+k]);
      error+=(source[at+k]-predicted)**2;
    }
    if (error<bestError) {bestError=error;alpha=a;}
    if (bestError<2) break;
  }
  return bestError===Infinity ? 1 : alpha;
}

function outlineComponent(box,pixels,rgba,paint,gray) {
  const {x,y,w,h}=box, tone=coreTone(pixels,gray,rgba), stride=paint.width;
  const outline=new Uint8Array(w*h), coverage=new Uint8Array(w*h), bands=new Map();
  for(const p of pixels) {
    const at=p*4,local=(Math.floor(p/stride)-y)*w+p%stride-x;
    const nearCore = tone.every((value,k) => Math.abs(rgba[at+k]-value) <= 12);
    const frac=measureCoverage(rgba,paint,stride,p,tone);
    coverage[local]=nearCore ? 255 : Math.round(255*frac);
    if(coverage[local]<128)continue;
    outline[local]=1;
    // A sustained distinctly coloured interior patch carries its own editable fill.
    // Edge samples close to the blend from ink to paper only specify coverage.

    const residual=Math.max(...tone.map((c,k)=>Math.abs(rgba[at+k]-(paint.data[at+k]*(1-frac)+c*frac))));
    if(residual<38)continue;
    const key=(rgba[at]>>5)*64+(rgba[at+1]>>5)*8+(rgba[at+2]>>5);
    if(!bands.has(key))bands.set(key,[]);
    bands.get(key).push(p);
  }
  // Initial contrast detection can miss the centre of a small junction. Recover
  // its original ink samples locally and give the neighbouring contour both antialias samples.
  const support=outline.slice();
  for (const p of pixels) {
    const col=p%stride-x, row=Math.floor(p/stride)-y, local=row*w+col;
    if (!support[local]) continue;
    if (row && col && row+1<h && col+1<w && support[local-1] && support[local+1] &&
        support[local-w] && support[local+w]) continue;
    for (let dy=-1;dy<=1;dy++) for (let dx=-1;dx<=1;dx++) {
      if (col+dx<0 || col+dx>=w || row+dy<0 || row+dy>=h) continue;
      const i=local+dy*w+dx;
      if (coverage[i]) continue;
      const q=p+dy*stride+dx;
      if (rgba[4*q+3]<96) continue;
      const a=measureCoverage(rgba,paint,stride,q,tone);
      // A distinct interior ink colour will have its own fill. Extend only a
      // physically compatible fringe of this ink colour.
      if (!tone.every((c,k)=>Math.abs(rgba[4*q+k]-c)<=12) &&
          ![0,1,2].every(k=>Math.abs(rgba[4*q+k]-((1-a)*paint.data[4*q+k]+a*tone[k]))<14)) continue;
      coverage[i]=Math.round(255*a);
      if (coverage[i]>=128) outline[i]=1;
    }
  }
  const main=maskOutline(outline,w,h,false,coverage);
  if(!main)return '';
  const inner=Array.from(bands.values()).filter(points=>points.length>=18);
  const paths=['<path fill="'+colorHex(tone)+'" fill-rule="evenodd" d="'+main+'"/>'];
  for(const points of inner) {
    const selected = [], sum = [0,0,0];
    let left=w, right=-1, top=h, bottom=-1;
    for (const p of points) {
      const col=p%stride-x, row=Math.floor(p/stride)-y, local=row*w+col;
      if (col<1 || col+1>=w || row<1 || row+1>=h ||
          !outline[local-1] || !outline[local+1] || !outline[local-w] || !outline[local+w]) continue;
      selected.push(local);
      left=Math.min(left,col); right=Math.max(right,col);
      top=Math.min(top,row); bottom=Math.max(bottom,row);
      for (let k=0;k<3;k++) sum[k]+=rgba[4*p+k];
    }
    if (selected.length<9) continue;
    const accentWidth=right-left+1, accentHeight=bottom-top+1;
    const accents=new Uint8Array(accentWidth*accentHeight);
    for (const local of selected) accents[(Math.floor(local/w)-top)*accentWidth+local%w-left]=1;
    const d=maskOutline(accents,accentWidth,accentHeight);
    if (d) paths.push('<path transform="translate('+left+' '+top+')" fill="'+colorHex(sum.map(v=>v/selected.length))+'" fill-rule="evenodd" d="'+d+'"/>');
  }
  return '<g transform="translate('+x+' '+y+')">'+paths.join('')+'</g>';
}

export function editableInk(rgba,width,height){
  const {mask,gray}=splitInk(rgba,width,height), all=new Uint8Array(mask.length), outlines=new Uint8Array(mask.length);
  completeUniformInk(mask, rgba, width);
  const definitions=[],paths=[];
  let count=0;
  components(mask,width,height,true,({x,y,w,h},pixels)=>{
    // Compact specks and halftone dots belong to the color image.
    if(pixels.length<8 || Math.max(w,h)<7 || (w*h<150&&Math.max(w,h)<1.5*Math.min(w,h)&&pixels.length>w*h*.5))return;
    if(continuesIntoPaint(pixels, mask, rgba, width))return;
    let stroke=null;
    if(pixels.length<=16000 && w*h<=180000){
      const local=new Uint8Array(w*h);
      for(const p of pixels)local[(Math.floor(p/width)-y)*w+p%width-x]=1;
      stroke=pressureStroke(local,w,h);
    }
    for(const p of pixels){all[p]=1;if(!stroke)outlines[p]=1;}
    if(!stroke)return;
    const histogram=new Uint32Array(256);
    for(const p of pixels)histogram[gray[p]]++;
    let cutoff=0,covered=histogram[0];
    while(covered<pixels.length*.55 && cutoff<255)covered+=histogram[++cutoff];
    let n=0;const sum=[0,0,0];
    for(const p of pixels)if(gray[p]<=cutoff){for(let k=0;k<3;k++)sum[k]+=rgba[p*4+k];n++;}
    const color=colorHex(sum.map(v=>v/n));
    for (const path of Array.isArray(stroke) ? stroke : [stroke]) {
      const id='width-'+(++count), samples=path.samples;
      const offsets=samples.map((p,i)=>precision(Math.min(samples.length-1-.01,Math.max(.01,i)))+','+precision(p.r)).join(' | ');
      definitions.push('<inkscape:path-effect id="'+id+'" effect="powerstroke" is_visible="true" lpeversion="1" offset_points="'+offsets+'" sort_points="true" interpolator_type="CentripetalCatmullRom" interpolator_beta="0.5" start_linecap_type="round" end_linecap_type="round" linejoin_type="bevel" miter_limit="4"/>');
      paths.push('<path id="ink-'+count+'" transform="translate('+x+' '+y+')" fill="'+color+'" fill-rule="evenodd" inkscape:original-d="'+path.center+'" inkscape:path-effect="#'+id+'" d="'+path.outline+'"/>');
    }
  });
  const paint=paintUnderInk(rgba,all,width,height);
  const complex=[];
  components(outlines,width,height,true,(box,pixels)=>{
    complex.push(outlineComponent(box,pixels,rgba,{data:paint,width},gray));
  });
  return {paint,definitions:definitions.join(''),strokes:paths.join(''),outlines:complex.join(''),strokeCount:count,mask:all};
}
