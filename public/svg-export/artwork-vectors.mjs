import {splitInk,maskOutline,pressureStroke} from './vector-geometry.mjs';
import {components} from './manga-regions.mjs';

const precision=n=>String(Math.round(n*100)/100);
const colorHex=rgb=>'#'+rgb.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
function paintUnderInk(source,mask,width,height){
  const color=source.slice(), done=new Uint8Array(mask.length), queue=new Int32Array(mask.length);
  let first=0,last=0;
  for(let i=0;i<mask.length;i++){
    if(!mask[i])continue;
    const x=i%width,y=Math.floor(i/width),neighbors=[];
    if(x)neighbors.push(i-1);
    if(x+1<width)neighbors.push(i+1);
    if(y)neighbors.push(i-width);
    if(y+1<height)neighbors.push(i+width);
    const outside=neighbors.filter(q=>!mask[q]);
    if(!outside.length)continue;
    for(let k=0;k<4;k++)color[i*4+k]=Math.round(outside.reduce((value,q)=>value+source[q*4+k],0)/outside.length);
    done[i]=1;queue[last++]=i;
  }
  while(first<last){
    const p=queue[first++], x=p%width,y=Math.floor(p/width);
    for(const q of [x?p-1:-1,x+1<width?p+1:-1,y?p-width:-1,y+1<height?p+width:-1]){
      if(q<0 || !mask[q] || done[q])continue;
      done[q]=1;queue[last++]=q;
      color.set(color.subarray(p*4,p*4+4),q*4);
    }
  }
  return color;
}

export function editableInk(rgba,width,height){
  const {mask,gray}=splitInk(rgba,width,height), all=new Uint8Array(mask.length), outlines=new Uint8Array(mask.length);
  const definitions=[],paths=[];
  let count=0;
  components(mask,width,height,true,({x,y,w,h},pixels)=>{
    // Compact specks and halftone dots belong to the color image.
    if(pixels.length<8 || Math.max(w,h)<7 || (w*h<150&&Math.max(w,h)<1.5*Math.min(w,h)&&pixels.length>w*h*.5))return;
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
    const id='width-'+(++count), samples=stroke.samples;
    const offsets=samples.map((p,i)=>precision(Math.min(samples.length-1-.01,Math.max(.01,i)))+','+precision(p.r)).join(' | ');
    definitions.push('<inkscape:path-effect id="'+id+'" effect="powerstroke" is_visible="true" lpeversion="1" offset_points="'+offsets+'" sort_points="true" interpolator_type="CentripetalCatmullRom" interpolator_beta="0.5" start_linecap_type="round" end_linecap_type="round" linejoin_type="bevel" miter_limit="4"/>');
    paths.push('<path id="ink-'+count+'" transform="translate('+x+' '+y+')" fill="'+color+'" fill-rule="evenodd" inkscape:original-d="'+stroke.center+'" inkscape:path-effect="#'+id+'" d="'+stroke.outline+'"/>');
  });
  const complex=[];
  for(let y=0;y<height;y+=128)for(let x=0;x<width;x+=128){
    const w=Math.min(128,width-x),h=Math.min(128,height-y), map=new Map();
    for(let row=0;row<h;row++)for(let col=0;col<w;col++){
      const p=(row+y)*width+col+x;
      if(!outlines[p])continue;
      const r=rgba[p*4],g=rgba[p*4+1],b=rgba[p*4+2], max=Math.max(r,g,b),min=Math.min(r,g,b);
      // Preserve colored outlines, including colored anti-alias edges.
      const hue=max-min<26?0:max===r?(g>b?1:2):max===g?(r>b?3:4):(r>g?5:6);
      const key=(gray[p]>>5)*7+hue;
      let band=map.get(key);
      if(!band){band={mask:new Uint8Array(w*h),r:0,g:0,b:0,n:0};map.set(key,band);}
      band.mask[row*w+col]=1;band.r+=r;band.g+=g;band.b+=b;band.n++;
    }
    if(!map.size)continue;
    complex.push('<g transform="translate('+x+' '+y+')">');
    for(const band of map.values()){
      const color=colorHex([band.r/band.n,band.g/band.n,band.b/band.n]);
      complex.push('<path fill="'+color+'" fill-rule="evenodd" d="'+maskOutline(band.mask,w,h)+'"/>');
    }
    complex.push('</g>');
  }
  const paint=paintUnderInk(rgba,all,width,height);
  return {paint,definitions:definitions.join(''),strokes:paths.join(''),outlines:complex.join(''),strokeCount:count,mask:all};
}
