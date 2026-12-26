import {createRaster,encodeRaster,rasterSegments,stampMarks,writeBand} from './print-raster.js';

async function render(source,g,color){
  let image=await createImageBitmap(source);
  const {width,height,placement,fit,alignment}=g;
  const result=createRaster(width,height,color);
  const rows=256;
  const canvas=new OffscreenCanvas(width,rows);
  const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
  const tiles=[];
  try{
    if(g.contentBox){
      const {x,y,w,h}=g.contentBox;
      const clean=new OffscreenCanvas(image.width,image.height);
      const paint=clean.getContext('2d');
      paint.fillStyle='#fff';
      paint.fillRect(0,0,image.width,image.height);
      paint.drawImage(image,x,y,w,h,x,y,w,h);
      image.close();
      image=clean.transferToImageBitmap();
    }
    if(fit==='match'){
      const {rect:r,anchor:a}=alignment;
      for(const [u,w,x,dw] of rasterSegments(image.width,r.x,r.w,a.left,a.width))
        for(const [v,h,y,dh] of rasterSegments(image.height,r.y,r.h,a.top,a.height)){
          if(x>=width||x+dw<=0||y>=height||y+dh<=0)continue;
          // A cropped bitmap isolates the outer rule from the paper when filtering.
          tiles.push({bitmap:await createImageBitmap(image,u,v,w,h),x,y,dw,dh});
        }
    }else{
      tiles.push({bitmap:image,x:placement.left,y:placement.top,dw:placement.width,dh:placement.height});
    }
    ctx.imageSmoothingEnabled=true;
    ctx.imageSmoothingQuality='high';
    ctx.fillStyle='#fff';
    for(let top=0;top<height;top+=rows){
      const n=Math.min(rows,height-top);
      ctx.fillRect(0,0,width,n);
      for(const {bitmap,x,y,dw,dh} of tiles)
        if(y<top+n&&y+dh>top)ctx.drawImage(bitmap,x,y-top,dw,dh);
      if(g.titleFit){
        const {original:o,source:s,target:d}=g.titleFit;
        if(g.titleFit.eraseBand)ctx.fillRect(0,-top,width,g.titleFit.eraseBand.height);
        ctx.fillRect(o.left,o.top-top,o.width,o.height);
        ctx.drawImage(image,s.x,s.y,s.w,s.h,d.left,d.top-top,d.width,d.height);
      }
      writeBand(result,ctx.getImageData(0,0,width,n).data,top);
    }
    return result;
  }finally{
    for(const {bitmap} of tiles)if(bitmap!==image)bitmap.close();
    image.close();
  }
}
self.onmessage=async({data:{source,geometry,color,formats,tiffMarks}})=>{
  try{
    const raster=await render(source,geometry,color);
    const files=[];
    // Stamp last so PNG never inherits the TIFF-only option.
    for(const format of ['png','tif'].filter(f=>formats.includes(f))){
      if(format==='tif'&&tiffMarks)stampMarks(raster,geometry.marks);
      files.push([format,await encodeRaster(raster,geometry.dpi,format)]);
    }
    self.postMessage({files},files.map(([,file])=>file.buffer));
  }catch{self.postMessage({error:true});}
};
