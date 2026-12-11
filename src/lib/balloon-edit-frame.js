// Only the temporary Gemini editing canvas uses a provider aspect ratio.
// Preserve the native artwork, mask scale and all page-local coordinates.
export function editFrame(width,height) {
  const [a,b]=width===height?[1,1]:width>height?[4,3]:[3,4];
  const unit=Math.ceil(Math.max(width/a,height/b));
  const w=unit*a,h=unit*b;
  if(w*h>48_000_000)throw Error('背景補完用の余白を含む画像が大きすぎます。');
  return {width:w,height:h,x:Math.floor((w-width)/2),y:Math.floor((h-height)/2),aspectRatio:a+':'+b};
}

export function sourceRect(frame,width,height,outWidth,outHeight) {
  if(Math.abs((outWidth/outHeight)/(frame.width/frame.height)-1)>.04)
    throw Error('画像編集結果の縦横比が編集用紙と一致しません。');
  const sx=outWidth/frame.width,sy=outHeight/frame.height;
  return [frame.x*sx,frame.y*sy,width*sx,height*sy];
}

async function paintBlob(blob,width,height,fill,draw) {
  const bitmap=await createImageBitmap(blob);
  try {
    const canvas=new OffscreenCanvas(width,height);
    const ctx=canvas.getContext('2d');
    if(fill){ctx.fillStyle=fill;ctx.fillRect(0,0,width,height);}
    draw(ctx,bitmap);
    return await canvas.convertToBlob({type:'image/png'});
  } finally {bitmap.close();}
}

export async function frameGeminiInput(input) {
  const {width,height}=input,frame=editFrame(width,height);
  const {x,y,aspectRatio}=frame;
  const padded=width!==frame.width||height!==frame.height;
  const pad=(blob,fill)=>padded?paintBlob(blob,frame.width,frame.height,fill,
    (ctx,image)=>ctx.drawImage(image,x,y)):blob;
  return {
    aspectRatio,width:frame.width,height:frame.height,
    source:await pad(input.source,'white'),guide:await pad(input.guide,'black'),
    regions:input.regions.map(r=>({...r,x:r.x+x,y:r.y+y})),
    restore:blob=>padded?paintBlob(blob,width,height,null,(ctx,image)=>{
      const rect=sourceRect(frame,width,height,image.width,image.height);
      ctx.drawImage(image,...rect,0,0,width,height);
    }):blob,
  };
}
