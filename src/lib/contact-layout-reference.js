import { pageContactGuide } from './manga-page-composition.js';
import { PAGE_LAYOUT, scalePageLayout } from './manga-page-layout.js';
import { OPENAI_IMAGE_INPUT_LIMIT } from './image-input-budget.js';

export const CONTACT_GUIDE_DIRECTION = '構図下図が添付された場合、灰はコマ境界、青緑は送り側から境界を隠して伸びる一つの部位、黄土の点はその先端が触れる対象の位置。下図の補助色・記号は消し、その一続きの形を送り側の人物の解剖・服・描法で完成させる。受け側では接点から逆にたどっても同じ身体へ戻る。';

export function firstPassContactAttachment({prepared,prompt,repair,inputCount,showTitle},createCanvas=()=>document.createElement('canvas')) {
  if(repair || inputCount>=OPENAI_IMAGE_INPUT_LIMIT || !prepared?.approvedImagePrompt || prepared.approvedImagePrompt!==prompt) return null;
  const guide=pageContactGuide(prepared.plan,prepared.source.panels);
  if(!guide) return null;
  const layout=scalePageLayout(PAGE_LAYOUT.height/2,{showTitle});
  const canvas=createCanvas();
  canvas.width=layout.width;
  canvas.height=layout.height;
  const ctx=canvas.getContext('2d');
  if(!ctx) return null;
  const pixel=([x,y])=>[layout.inset+x*(layout.width-2*layout.inset),layout.titleHeight+y*layout.panelHeight];
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.strokeStyle='#9aa0a1';
  ctx.lineWidth=2;
  for(const frame of guide.frames) {
    ctx.beginPath();
    ctx.moveTo(...pixel(frame[0]));
    for(const corner of frame.slice(1)) ctx.lineTo(...pixel(corner));
    ctx.closePath();
    ctx.stroke();
  }
  for(const stroke of guide.strokes) {
    const start=pixel(stroke.start),seam=pixel(stroke.seam),tip=pixel(stroke.tip);
    const distance=Math.hypot(tip[0]-seam[0],tip[1]-seam[1]);
    const dx=(tip[0]-seam[0])/distance,dy=(tip[1]-seam[1])/distance;
    const width=Math.max(3,stroke.width*layout.width);
    const side=(point,amount)=>[point[0]-dy*amount,point[1]+dx*amount];
    const targetRadius=Math.max(3,width*.28);
    ctx.fillStyle='#cc8c22';
    ctx.beginPath();
    ctx.arc(tip[0]+dx*targetRadius,tip[1]+dy*targetRadius,targetRadius,0,2*Math.PI);
    ctx.fill();
    // One filled shape hides the shared edge and meets the target at its tip.
    ctx.fillStyle='#168e94';
    ctx.beginPath();
    ctx.moveTo(...side(start,width*.65));
    ctx.lineTo(...side(seam,width*.47));
    ctx.lineTo(...tip);
    ctx.lineTo(...side(seam,-width*.47));
    ctx.lineTo(...side(start,-width*.65));
    ctx.closePath();
    ctx.fill();
  }
  return {role:'page_contact_geometry',dataUrl:canvas.toDataURL('image/png')};
}
