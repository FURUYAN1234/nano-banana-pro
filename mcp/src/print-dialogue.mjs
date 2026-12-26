import {readFile} from 'node:fs/promises';
import {decode,encode} from 'fast-png';
import {findBalloons,bubbleMasks} from '../../public/svg-export/manga-regions.mjs';
import {readPrintedDialogue,placeText} from '../../public/svg-export/svg-dialogue.mjs';
import {readBubbleTextValues} from '../../src/lib/bubble-text.js';
import {getScenarioPanelBlocks} from '../../src/lib/scenario-validation.js';
import {extractDialogueOnly} from '../../src/lib/panel-utils.js';
import {layeredDialogueCandidates} from '../../src/lib/print-plan.js';

export function projectDialogue(snapshot) {
  const script=getScenarioPanelBlocks(snapshot.scenario||'').flatMap(p=>
    extractDialogueOnly(p.text,snapshot.castList||'',{asEntries:true}));
  return layeredDialogueCandidates(script,readBubbleTextValues(snapshot.finalPrompt||''));
}

// Recognition associates an original shape with a scripted line. Never use
// the OCR transcription itself as the editable content.
export async function printDialogue(bytes,expected,signal) {
  const {width,height,channels,data,depth,palette}=decode(bytes);
  if(depth!==8||palette||width*height>32e6)return [];
  const rgba=channels===4?data:new Uint8ClampedArray(width*height*4);
  if(channels!==4)for(let i=0,k=0;i<rgba.length;i+=4,k+=channels){
    rgba[i]=data[k];rgba[i+1]=channels===3?data[k+1]:data[k];
    rgba[i+2]=channels===3?data[k+2]:data[k];rgba[i+3]=channels===2?data[k+1]:255;
  }
  const regions=findBalloons(rgba,width,height);
  if(!regions.length||regions.length>64)return [];
  const matches=await readPrintedDialogue(regions,rgba,width,expected,null,()=>signal?.throwIfAborted(),
    async name=>new Uint8Array(await readFile(new URL('../../public/svg-export/runtime/'+name,import.meta.url))));
  const result=[];
  for(const [i,{lines,observations,vertical,words}] of [...matches].sort(([a],[b])=>a-b)){
    const chunks=placeText(words.text,observations,lines,vertical);
    if(!chunks.length)continue;
    const {x,y,w,h,covered,text}=bubbleMasks(regions[i],rgba,width,height);
    const labels=new Uint8Array(w*h);
    for(let p=0;p<labels.length;p++)labels[p]=text[p]?255:covered[p]?128:0;
    const mask=Buffer.from(encode({width:w,height:h,channels:1,depth:8,data:labels})).toString('base64');
    result.push({x,y,w,h,mask,text:chunks.join('\n'),vertical,sourceWidth:width,sourceHeight:height});
  }
  return result;
}
