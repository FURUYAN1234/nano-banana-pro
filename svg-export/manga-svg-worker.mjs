import {classifyArtwork,checkAssembly} from './artwork-separation.mjs';
import {findBalloons,bubbleMasks,printedPaths,balloonShape} from './manga-regions.mjs';
import {traceArtworkColors} from './artwork-colors.mjs';
import {editableInk} from './artwork-vectors.mjs';
import {artworkOpacity} from './artwork-opacity.mjs';
import {prepareBalloonEditCanvases, applyEditedBackground} from './background-registration.mjs';
import {inspectPaintedFaces} from './background-faces.mjs';
import {readPrintedDialogue,textElement,xmlEscape} from './svg-dialogue.mjs';
import initTrace,{to_svg} from './runtime/color-trace.mjs';

const assets=new URL('./runtime/',import.meta.url);
const asset=name=>new URL(name,assets).href;
const ns='http://www.w3.org/2000/svg';
const inkscape='http://www.inkscape.org/namespaces/inkscape';
const layer=(id,name,content,visible=true,attribute='')=>'<g id="'+id+'" inkscape:groupmode="layer" inkscape:label="'+xmlEscape(name)+'"'+(visible?'':' style="display:none"')+attribute+'>'+content+'</g>';
function context(width,height){
  const canvas=new OffscreenCanvas(width,height);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw Error('画像を読み込むキャンバスを用意できませんでした。');
  return ctx;
}

async function asDataUrl(blob){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('PNG原画の埋め込みに失敗しました。'));reader.readAsDataURL(blob);
  });
}

function backgroundSamples(data,width,height,masks){
  const samples=[];
  for(let j=1;j<=6;j++)for(let i=1;i<=6;i++){
    const x=Math.floor(width*i/7),y=Math.floor(height*j/7);
    if(masks.some(m=>x>=m.x&&y>=m.y&&x<m.x+m.w&&y<m.y+m.h&&m.covered[(y-m.y)*m.w+x-m.x]))continue;
    const p=(y*width+x)*4;
    if(data[p+3]!==255)continue;
    samples.push({x,y,rgba:Array.from(data.subarray(p,p+4))});
  }
  return samples;
}


// Write cropped layers one at a time. Read the encoded pixels back before
// reporting the reconstruction error (the flattened original is never drawn).
async function materialLayers(data,width,height,onProgress){
  onProgress('主線・ベタ・トーン・色と影を分解中');
  const parts=classifyArtwork(data,width,height);
  const proof=context(width,height), chunks=[];
  for(const part of parts.layers){
    const {id,name,left,top,width:w,height:h,hidden}=part;
    const ctx=context(w,h);
    ctx.putImageData(new ImageData(parts.pixels(part),w,h),0,0);
    const blob=await ctx.canvas.convertToBlob({type:'image/png'});
    ctx.canvas.width=1;
    if(!hidden){
      const decoded=await createImageBitmap(blob);
      proof.drawImage(decoded,left,top);
      decoded.close();
    }
    const img='<image x="'+left+'" y="'+top+'" width="'+w+'" height="'+h+'" xlink:href="'+await asDataUrl(blob)+'"/>';
    chunks.push(layer('material-'+id,name,img,!hidden));
  }
  const score=checkAssembly(data,proof.getImageData(0,0,width,height).data);
  proof.canvas.width=1;
  if(score.alphaMismatch||score.changed)throw Error('分解画像の再合成で透明度または色の差が大きい画素があります。');
  return {markup:layer('art-materials','絵の分解（原寸）',chunks.join(''),false),
    report:{...score,layers:parts.layers.map(p=>p.name),pixels:width*height}};
}

export async function convertMangaImage(blob,expected,onProgress,requestEdit){
  const bitmap=await createImageBitmap(blob);
  const width=bitmap.width,height=bitmap.height;
  if(width*height>32_000_000){bitmap.close();throw Error('この端末で原寸処理できる上限（3200万画素）を超えました。');}
  const ctx=context(width,height);ctx.drawImage(bitmap,0,0);bitmap.close();
  const src=ctx.getImageData(0,0,width,height).data;
  const regions=findBalloons(src,width,height), masks=regions.map(b=>bubbleMasks(b,src,width,height));
  if (expected.length && !regions.length) throw new Error('台詞がある原稿のフキダシ位置を確認できませんでした。');
  onProgress('台詞を照合中');
  const words=await readPrintedDialogue(regions,src,width,expected,assets,onProgress);
  let restored = src, editInfo;
  if (masks.length) {
    onProgress('画像編集用の原寸マスクを準備中');
    const {original, mask, guide, regions: maskRegions, frame} = prepareBalloonEditCanvases(ctx.canvas,masks);
    const [source,editMask,guideImage] = await Promise.all([original,mask,guide].map(c=>c.convertToBlob({type:'image/png'})));
    onProgress('画像AIでフキダシの裏を描画中');
    const edit = await requestEdit({source,mask:editMask,guide:guideImage,width,height,regions:maskRegions});
    onProgress('編集画像を原稿に位置合わせ中');
    const output = await applyEditedBackground(edit.image,original,src,masks,guide,frame,onProgress);
    restored = output.restored;
    onProgress('描き足した範囲を検査中');
    const repairs = await inspectPaintedFaces(restored,width,masks,onProgress);
    editInfo = {model:edit.model,quality:edit.quality,registration:output.registration.method};
    if (repairs.length || output.transparentRepairs.length) editInfo.localRecovery = {
      model:'LaMa 512', balloons:repairs, transparentRepairs:output.transparentRepairs
    };
  }
  const bubbles=masks.map((m,i)=>{
    const id='balloon-'+(i+1),candidate=words.get(i);
    const shape=layer(id+'-body','形としっぽ',balloonShape(m,src,restored,width));
    const glyphs=printedPaths(m.text,m,src,width);
    const live=candidate?textElement(candidate.words,candidate.observations,candidate.lines,candidate.vertical,m.x,m.y):'';
    const lettering=live?layer(id+'-glyphs','印刷字形',glyphs)+layer(id+'-text','編集用テキスト',live,false):glyphs;
    return layer(id,'フキダシ '+(i+1),( '<g transform="translate('+m.x+' '+m.y+')">'+shape+layer(id+'-lettering','台詞',lettering)+'</g>'));
  });
  ctx.putImageData(new ImageData(restored,width,height),0,0);
  const raster=await asDataUrl(await ctx.canvas.convertToBlob({type:'image/png'}));
  const parts=await materialLayers(restored,width,height,onProgress);
  onProgress('線の中心と太さを推定中');
  const ink=editableInk(restored,width,height);
  const opacity=artworkOpacity(restored,width,height);
  if(opacity.attribute){
    for(let at=3;at<ink.paint.length;at+=4)if(ink.paint[at])ink.paint[at]=255;
  }
  await initTrace({module_or_path:asset('color-trace.wasm')});
  const colors=traceArtworkColors(ink.paint,width,height,onProgress,to_svg);
  const backdrop=layer('art-raster','絵のラスターレイヤー','<image x="0" y="0" width="'+width+'" height="'+height+'" xlink:href="'+raster+'"/>');
  const strokes=layer('ink-strokes','線幅を編集できる線',ink.strokes)+layer('ink-outlines','輪郭で保持した線',ink.outlines);
  const vectors=layer('art-vector','絵のベクターレイヤー',layer('art-colors','塗り',colors)+layer('art-ink','線',strokes),false,opacity.attribute);
  const header='<svg xmlns="'+ns+'" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="'+inkscape+'" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+'">';
  onProgress('変換後検査中');
  const metadata = editInfo ? '<metadata>'+xmlEscape(JSON.stringify(editInfo))+'</metadata>' : '';
  const balloons = layer('balloons','フキダシのベクターレイヤー',bubbles.join(''));
  const file = new Blob([header,metadata,'<defs>',ink.definitions,opacity.defs,'</defs>',backdrop,vectors,parts.markup,balloons,'</svg>'],{type:'image/svg+xml;charset=utf-8'});
  return {file,width,height,samples:backgroundSamples(src,width,height,masks),balloonCount:regions.length,editableTextCount:words.size,strokeCount:ink.strokeCount,separation:parts.report};
}

function requestEditedImage(input) {
  const {port1,port2}=new MessageChannel();
  return new Promise((resolve,reject)=>{
    port1.onmessage=({data})=>{
      port1.close();
      if(data.error) reject(new Error(data.error));
      else resolve(data.edit);
    };
    self.postMessage({requestEdit:input,port:port2},[port2]);
  });
}

self.onmessage=async event=>{
  try{
    const result=await convertMangaImage(event.data.input,event.data.expected||[],phase=>self.postMessage({phase}),requestEditedImage);
    self.postMessage({result});
  }catch(e){self.postMessage({error:e instanceof Error?e.message:String(e),code:e?.code});}
};
