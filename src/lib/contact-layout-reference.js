import { pageContactGuide } from './manga-page-composition.js';
import { PAGE_LAYOUT, scalePageLayout } from './manga-page-layout.js';
import { OPENAI_IMAGE_INPUT_LIMIT } from './image-input-budget.js';

export const CONTACT_GUIDE_DIRECTION = '構図下図が添付された場合、灰はコマ境界。青緑の一枚の輪郭を送り側の身体・衣装・道具の姿に置き換え、黄土の点がある場合だけ触れる物の表面を描く。点のない輪郭は受け側の余白に重ね、受け側の人物や物に触れさせない。受け側はその前景の背後に描く。先端から元の人物までのつながりを保ち、補助色・記号は原稿から消す。';

function tracePolygon(ctx,points) {
  ctx.moveTo(...points[0]);
  for(const point of points.slice(1))ctx.lineTo(...point);
  ctx.closePath();
}

function drawContact(ctx,stroke,pixel,pageWidth) {
  const start=pixel(stroke.start), seam=pixel(stroke.seam), tip=pixel(stroke.tip);
  const dx=tip[0]-seam[0], dy=tip[1]-seam[1], reach=Math.hypot(dx,dy);
  if(reach<.01)return;
  const [a,b]=stroke.sharedEdge.map(pixel);
  const ex=a[0]-b[0],ey=a[1]-b[1],edgeLength=Math.hypot(ex,ey);
  const facing=[dx/reach,dy/reach];
  const normal=[-facing[1],facing[0]];
  // Choose the perpendicular pointing along the shared edge toward its first
  // endpoint. This keeps a steep diagonal from collapsing the width of a limb.
  const side=normal[0]*ex/edgeLength+normal[1]*ey/edgeLength>=0?1:-1;
  const along=normal.map(value=>value*side);
  const width=Math.min(stroke.width*pageWidth,reach);
  const sourceRoom=Math.hypot(start[0]-seam[0],start[1]-seam[1]);
  const backScale=Math.min(1,sourceRoom/(2.4*reach));
  const at=(forward,across)=>[0,1].map(axis=>seam[axis]+(tip[axis]-seam[axis])*forward*(forward<0?backScale:1)+along[axis]*across*width);
  const proximal=(across)=>[start[0]+along[0]*across*width,start[1]+along[1]*across*width];
  if (!stroke.noContact) {
    const radius=Math.min(width*.28,reach*.3);
    ctx.fillStyle='#cc8c22';
    ctx.beginPath();
    ctx.arc(tip[0]+dx*radius/reach,tip[1]+dy*radius/reach,radius,0,2*Math.PI);
    ctx.fill();
  }

  let outline;
  if(stroke.kind==='shoe' || stroke.kind==='foot') {
    // The shin enters the opening above the heel, both in the sender. Only
    // the forefoot crosses. Offset the calf along the shared edge so the
    // textile and shoe cannot read as two straight limbs meeting at the heel.
    const opening=at(-1.04,1.02);
    const calf=[0,1].map(axis=>start[axis]+along[axis]*Math.min(sourceRoom*.48,4.2*width));
    const leg=[calf[0]-opening[0],calf[1]-opening[1]];
    const legLength=Math.hypot(...leg);
    const acrossLeg=legLength>0?[leg[1]/legLength,-leg[0]/legLength]:facing;
    if(acrossLeg[0]*facing[0]+acrossLeg[1]*facing[1]<0)acrossLeg.forEach((value,i)=>{acrossLeg[i]=-value;});
    const calfEdge=offset=>calf.map((value,i)=>value+acrossLeg[i]*offset*width);
    outline=[calfEdge(-.64),at(-1.37,1.12),at(-1.48,.60),at(-1.45,.03),at(-1.28,-.16),at(.57,-.09),tip,
      at(.90,.29),at(.42,.47),at(.04,.50),at(-.58,1.01),at(-.69,1.30),calfEdge(.64)];
  } else if(stroke.kind==='hand') {
    // Join the shoulder, upper arm and elbow before tapering into the wrist.
    // A bare forearm at the edge can otherwise be read as a separate hand.
    const elbow=start.map((v,i)=>v+.48*(seam[i]-v)-along[i]*Math.min(1.25*width,.12*sourceRoom));
    const elbowEdge=offset=>elbow.map((v,i)=>v+along[i]*offset*width);
    const shoulderCap=start.map((v,i)=>v-facing[i]*Math.min(.75*width,.08*sourceRoom));
    const hand=stroke.allFingers
      // Four adjacent fingertips plus the thumb, all beyond the crossing.
      ? [at(.35,.52),at(.46,.96),at(.59,.93),at(.58,.49),at(.86,.39),at(.89,.22),at(.68,.21),
        at(.97,.13),tip,at(.73,-.04),at(.93,-.16),at(.90,-.28),at(.64,-.24),at(.76,-.42),
        at(.70,-.54),at(.40,-.44)]
      : [at(.29,.49),at(.47,.89),at(.59,.91),at(.52,.46),at(.83,.32),tip,at(.90,-.19),at(.48,-.43)];
    // Offset both sides of the same forearm and carry that width past the
    // seam. The cuff narrows gradually into the wrist before the palm widens.
    outline=[shoulderCap,proximal(.90),elbowEdge(.62),at(-.52,.50),at(-.13,.43),at(.14,.40),
      ...hand,at(.12,-.38),at(-.16,-.42),at(-.55,-.48),elbowEdge(-.57),proximal(-.82)];
  } else {
    outline=[proximal(.65),at(0,.47),tip,at(0,-.47),proximal(-.65)];
  }
  ctx.fillStyle='#168e94';
  ctx.beginPath();
  tracePolygon(ctx,outline);
  ctx.fill();
  if(stroke.kind==='shoe') {
    ctx.strokeStyle='#175d63';
    ctx.lineWidth=Math.max(1,width*.10);
    ctx.beginPath();
    ctx.moveTo(...at(-1.36,1.06));ctx.lineTo(...at(-.69,1.22));
    ctx.moveTo(...at(-1.44,.04));ctx.lineTo(...at(.57,.06));
    ctx.stroke();
  }
}

export function firstPassContactAttachment({prepared,prompt,repair,inputCount,showTitle,inputLimit=OPENAI_IMAGE_INPUT_LIMIT},createCanvas=()=>document.createElement('canvas')) {
  if(repair || inputCount>=inputLimit || !prepared?.approvedImagePrompt || prepared.approvedImagePrompt!==prompt) return null;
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
    tracePolygon(ctx,frame.map(pixel));
    ctx.stroke();
  }
  for(const stroke of guide.strokes) {
    ctx.save();
    ctx.beginPath();
    tracePolygon(ctx,guide.frames[stroke.source].map(pixel));
    tracePolygon(ctx,guide.frames[stroke.target].map(pixel));
    ctx.clip();
    drawContact(ctx,stroke,pixel,layout.width);
    ctx.restore();
  }
  return {role:'page_contact_geometry',dataUrl:canvas.toDataURL('image/png')};
}
