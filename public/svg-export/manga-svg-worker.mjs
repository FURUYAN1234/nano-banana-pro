import {findBalloons,bubbleMasks,printedPaths} from './manga-regions.mjs';
import {maskOutline} from './vector-geometry.mjs';
import {editableInk} from './artwork-vectors.mjs';
import {artworkOpacity} from './artwork-opacity.mjs';
import {createMaskCanvases, applyEditedBackground} from './background-registration.mjs';
import {inspectPaintedFaces} from './background-faces.mjs';
import {readPrintedDialogue,textElement,xmlEscape} from './svg-dialogue.mjs';
import initTrace,{to_svg} from './runtime/color-trace.mjs';

const assets=new URL('./runtime/',import.meta.url);
const asset=name=>new URL(name,assets).href;
const ns='http://www.w3.org/2000/svg';
const inkscape='http://www.inkscape.org/namespaces/inkscape';
const layer=(id,name,content,visible=true,attribute='')=>'<g id="'+id+'" inkscape:groupmode="layer" inkscape:label="'+xmlEscape(name)+'"'+(visible?'':' style="display:none"')+attribute+'>'+content+'</g>';
const traceOptions={binary:false,mode:'spline',hierarchical:'stacked',cornerThreshold:Math.PI/3,lengthThreshold:3.5,maxIterations:10,spliceThreshold:Math.PI/4,filterSpeckle:5,colorPrecision:1,layerDifference:11,pathPrecision:1};
function context(width,height){
  const canvas=new OffscreenCanvas(width,height);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw Error('画像を読み込むキャンバスを用意できませんでした。');
  return ctx;
}

function traceColor(paint,width,height,onProgress){
  const cell=768,pad=10,total=Math.ceil(width/cell)*Math.ceil(height/cell),defs=[],parts=[];
  let index=0;
  for(let y=0;y<height;y+=cell)for(let x=0;x<width;x+=cell){
    onProgress('塗りをパスに変換中 '+(++index)+'/'+total);
    const w=Math.min(cell,width-x),h=Math.min(cell,height-y);
    const left=Math.max(0,x-pad),top=Math.max(0,y-pad),tw=Math.min(width,x+w+pad)-left,th=Math.min(height,y+h+pad)-top;
    const tile=new Uint8Array(tw*th*4);
    for(let row=0;row<th;row++){
      const start=((top+row)*width+left)*4;
      tile.set(paint.subarray(start,start+tw*4),row*tw*4);
    }
    const hasColor=tile.some((v,i)=>i%4===3&&v>0);
    if(!hasColor)continue;
    const raw=to_svg(tile,tw,th,traceOptions);
    const open=raw.indexOf('>',raw.indexOf('<svg ')),end=raw.lastIndexOf('</svg>');
    if(open<0||end<=open)throw Error('塗りのパスを作成できませんでした。');
    const content=raw.slice(open+1,end);
    const id='tile-'+index;
    defs.push('<clipPath id="'+id+'"><rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'"/></clipPath>');
    parts.push('<g clip-path="url(#'+id+')"><g transform="translate('+left+' '+top+')">'+content+'</g></g>');
  }
  return {defs:defs.join(''),paths:parts.join('')};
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
  const bubbles=masks.map((m,i)=>{
    const id='balloon-'+(i+1),candidate=words.get(i);
    const shape=layer(id+'-body','形としっぽ','<path fill="white" d="'+maskOutline(m.body,m.w,m.h)+'"/>'+printedPaths(m.rim,m,src,width));
    const glyphs=printedPaths(m.text,m,src,width);
    const live=candidate?textElement(candidate.words,candidate.observations,candidate.lines,candidate.vertical,m.x,m.y):'';
    const lettering=live?layer(id+'-glyphs','印刷字形',glyphs)+layer(id+'-text','編集用テキスト',live,false):glyphs;
    return layer(id,'フキダシ '+(i+1),( '<g transform="translate('+m.x+' '+m.y+')">'+shape+layer(id+'-lettering','台詞',lettering)+'</g>'));
  });
  let restored = src, editInfo;
  if (masks.length) {
    onProgress('画像編集用の原寸マスクを準備中');
    const {mask, guide, regions: maskRegions} = createMaskCanvases(masks,width,height);
    const [source,editMask,guideImage] = await Promise.all([ctx.canvas,mask,guide].map(c=>c.convertToBlob({type:'image/png'})));
    onProgress('画像AIでフキダシの裏を描画中');
    const edit = await requestEdit({source,mask:editMask,guide:guideImage,width,height,regions:maskRegions});
    onProgress('編集画像を原稿に位置合わせ中');
    const output = await applyEditedBackground(edit.image,ctx.canvas,src,masks,guide);
    restored = output.restored;
    onProgress('描き足した範囲を検査中');
    const repairs = await inspectPaintedFaces(restored,width,masks,onProgress);
    editInfo = {model:edit.model,quality:edit.quality,registration:output.registration.method};
    if (repairs.length) editInfo.localRecovery = {model:'LaMa 512', balloons:repairs};
  }
  ctx.putImageData(new ImageData(restored,width,height),0,0);
  const raster=await asDataUrl(await ctx.canvas.convertToBlob({type:'image/png'}));
  onProgress('線の中心と太さを推定中');
  const ink=editableInk(restored,width,height);
  const opacity=artworkOpacity(restored,width,height);
  if(opacity.attribute){
    for(let at=3;at<ink.paint.length;at+=4)if(ink.paint[at])ink.paint[at]=255;
  }
  await initTrace({module_or_path:asset('color-trace.wasm')});
  const colors=traceColor(ink.paint,width,height,onProgress);
  const backdrop=layer('art-raster','絵のラスターレイヤー','<image x="0" y="0" width="'+width+'" height="'+height+'" xlink:href="'+raster+'"/>');
  const strokes=layer('ink-strokes','線幅を編集できる線',ink.strokes)+layer('ink-outlines','輪郭で保持した線',ink.outlines);
  const vectors=layer('art-vector','絵のベクターレイヤー',layer('art-colors','塗り',colors.paths)+layer('art-ink','線',strokes),false,opacity.attribute);
  const header='<svg xmlns="'+ns+'" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="'+inkscape+'" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+'">';
  onProgress('変換後検査中');
  const metadata = editInfo ? '<metadata>'+xmlEscape(JSON.stringify(editInfo))+'</metadata>' : '';
  const balloons = layer('balloons','フキダシのベクターレイヤー',bubbles.join(''));
  const file = new Blob([header,metadata,'<defs>',colors.defs,ink.definitions,opacity.defs,'</defs>',backdrop,vectors,balloons,'</svg>'],{type:'image/svg+xml;charset=utf-8'});
  return {file,width,height,samples:backgroundSamples(src,width,height,masks),balloonCount:regions.length,editableTextCount:words.size,strokeCount:ink.strokeCount};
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
