import {encode} from 'fast-png';
import {addPrintResolution} from './manga-print-halftone.js';

// A single, lossless Deflate strip. PNG and TIFF use the same top-down
// samples, including the most-significant-bit-first padding on odd widths.
async function tiff({width,height,channels,depth,data},dpi){
  const compressed=await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer();
  const count=13;
  const resolution=8+2+12*count+4;
  const bits=resolution+8, pixels=bits+6;
  const bytes=new Uint8Array(pixels+compressed.byteLength);
  const view=new DataView(bytes.buffer);
  const short=(at,n)=>view.setUint16(at,n,true);
  const long=(at,n)=>view.setUint32(at,n,true);
  short(0,0x4949);short(2,42);long(4,8);short(8,count);
  let pos=10;
  function tag(id,type,n,value) {
    short(pos,id);short(pos+2,type);long(pos+4,n);long(pos+8,value);pos+=12;
  }
  tag(256,4,1,width);
  tag(257,4,1,height);
  tag(258,3,channels,channels===3?bits:depth);
  tag(259,3,1,8);
  tag(262,3,1,channels===3?2:1);
  tag(273,4,1,pixels);
  tag(277,3,1,channels);
  tag(278,4,1,height);
  tag(279,4,1,compressed.byteLength);
  tag(282,5,1,resolution);
  tag(283,5,1,resolution);
  tag(284,3,1,1);
  tag(296,3,1,2);
  long(resolution,dpi);long(resolution+4,1);
  for(let i=0;i<3;i++)short(bits+2*i,depth);
  bytes.set(new Uint8Array(compressed),pixels);
  return bytes;
}

export function stampMarks({data,width,channels,depth},marks){
  const stride=Math.ceil(width*depth/8)*channels;
  for(const [left,top,right,bottom] of marks)for(let y=top;y<bottom;y++){
    if(depth===1)for(let x=left;x<right;x++)data[y*stride+(x>>3)]&=~(128>>(x&7));
    else data.fill(0,y*stride+left*channels,y*stride+right*channels);
  }
}

export async function encodeRaster(image,dpi,format){
  if(format==='png')return addPrintResolution(encode(image),dpi);
  if(format==='tif')return tiff(image,dpi);
  throw Error('PRINT_FORMAT');
}

export function createRaster(width,height,color){
  if(!['rgb','gray','mono'].includes(color))throw Error('PRINT_MODE');
  const depth=color==='mono'?1:8,channels=color==='rgb'?3:1;
  const stride=Math.ceil(width*depth/8)*channels;
  return {width,height,channels,depth,data:new Uint8Array(stride*height)};
}

export function writeBand({width,data,channels,depth},rgba,top){
  let offset=top*Math.ceil(width*depth/8)*channels;
  for(let i=0,p=0;i<rgba.length;i+=4,p++){
    const r=rgba[i],g=rgba[i+1],b=rgba[i+2];
    if(channels===3){
      data[offset++]=r;data[offset++]=g;data[offset++]=b;
    }else{
      const gray=(19595*r+38470*g+7471*b+32768)>>>16;
      if(depth===8)data[offset++]=gray;
      else{
        const x=p%width;
        if(gray>=128)data[offset+(x>>3)]|=128>>(x&7);
        if(x===width-1)offset+=Math.ceil(width/8);
      }
    }
  }
}

// Keep the inner edges on exact pixels. Scale each outside margin from
// that same edge so an overhanging drawing is retained and never mirrored.
export function rasterSegments(length,start,span,target,extent){
  const scale=extent/span;
  const points=[[0,Math.round(target-start*scale)],[start,target],[start+span,target+extent],
    [length,Math.round(target+extent+(length-start-span)*scale)]];
  return points.slice(1).flatMap(([b,v],i)=>{
    const [a,u]=points[i];
    return b>a&&v>u?[[a,b-a,u,v-u]]:[];
  });
}
