// Shared by scenario authoring, validation and page compilation.
import { readBookPageMode } from './page-production-contract.js';
import { readDirectionalBlurIntent } from './shared-image-quality.js';
const fail = message => { throw new Error(`実験的コマ割り: ${message}`); };
const compositionError = message => { throw Object.assign(new Error(`PageComposition: ${message}`), {code:'PAGE_COMPOSITION_CONTRACT'}); };

const BOX_CORNERS=[[0,0],[1,0],[1,1],[0,1]];
const FRAME_SIDES=['top','right','bottom','left'];
const OBSERVED_CORNER_TOLERANCE=.01;
export const INSET_EDGE_EPSILON = 1e-7;
const cross=([ax,ay],[bx,by],[cx,cy])=>(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
const polygon=({x,y,w,h,corners=BOX_CORNERS})=>corners.map(([a,b])=>[x+a*w,y+b*h]);
const frameCenter=frame=>{
  const corners=polygon(frame);
  return [0,1].map(axis=>corners.reduce((sum,p)=>sum+p[axis],0)/corners.length);
};
const edges=points=>points.map((point,i)=>[point,points[(i+1)%points.length]]);
const hasSlantedSide=corners=>edges(corners).some(([[x,y],[u,v]])=>Math.abs(x-u)>.02&&Math.abs(y-v)>.02);

function validCorners(corners, cornerTolerance) {
  if(!Array.isArray(corners)||corners.length!==4||corners.some(p=>!Array.isArray(p)||p.length!==2
    ||p.some(n=>!Number.isFinite(n)||n<0||n>1)))return false;
  if([0,1].some(axis=>!corners.some(p=>p[axis]<=cornerTolerance)
    ||!corners.some(p=>p[axis]>=1-cornerTolerance)))return false;
  const [tl,tr,br,bl]=corners;
  return tl[0]<tr[0]&&bl[0]<br[0]&&tl[1]<bl[1]&&tr[1]<br[1]
    &&corners.every((p,i)=>cross(p,corners[(i+1)%4],corners[(i+2)%4])>1e-6);
}

function polygonsOverlap(a,b,tolerance) {
  return [...edges(a),...edges(b)].every(([[x,y],[u,v]])=>{
    const length=Math.hypot(u-x,v-y);
    const project=([px,py])=>((u-x)*py-(v-y)*px)/length;
    const p=a.map(project),q=b.map(project);
    return Math.min(Math.max(...p),Math.max(...q))-Math.max(Math.min(...p),Math.min(...q))>tolerance;
  });
}

const observedSideNames={top:/上辺|上端|\btop\b/i,right:/右辺|右端|\bright\b/i,bottom:/下辺|下端|\bbottom\b/i,left:/左辺|左端|\bleft\b/i};
function observedCurve(frame,side) {
  if(Array.isArray(frame.curvedEdges))return frame.curvedEdges.includes(side);
  // Older visual inventories identify the edge in prose. Keep separate clauses separate.
  return String(frame.edgeEvidence||'').split(/[。、，,.;；\n]/).some(clause=>
    observedSideNames[side].test(clause)&&Object.entries(observedSideNames).every(([other,name])=>other===side||!name.test(clause))
    &&/弧|曲線|湾曲|カーブ|\b(?:curved|arc|arched)\b/i.test(clause)
    &&!/不明|不確|曖昧|確認でき|[な無]い|直線|uncertain|unverified|straight|\bnot\b/i.test(clause));
}

function observedOpenSide(evidence,side) {
  return String(evidence||'').split(/[。.;；\n]/u).some(sentence=>
    !/不明|不確|曖昧|判断でき|区別でき|分からな|uncertain|unverified|unclear|ambiguous/i.test(sentence)
    && sentence.split(/[、，,]/u).some(clause=>observedSideNames[side].test(clause)
      && Object.entries(observedSideNames).every(([other,name])=>other===side||!name.test(clause))
      && !/開放されていな|開いていな|\bnot (?:visibly )?(?:open|unruled|borderless)\b/i.test(clause)
      && /(?:罫線|枠線|実線|境界線)(?:(?:は|が)?(?:なく|無く|ない|無し|なし)|で閉じず)|開放|開いた|\b(?:open|unruled|borderless)\b/i.test(clause))
    && /(?:白地|紙白|余白|絵の切替|絵の切り替え|silhouette|white space|artwork).*(?:分かれ|区切|境界|separat|divid)/i.test(sentence));
}

function observedSlantedBorder(frame,side) {
  if(!frame.corners||!hasSlantedSide(frame.corners))return false;
  return String(frame.edgeEvidence||'').split(/[。、，,.;；\n]/u).some(clause=>
    (observedSideNames[side].test(clause)||/四辺|all four (?:edges|sides)/i.test(clause))
    && /枠線|黒(?:い)?線|実線|黒枠|ruled|inked|black border/i.test(clause)
    && !/不明|不確|曖昧|[な無]い|なく|途切|uncertain|unverified|absent|missing|\bno\b/i.test(clause));
}

function shareObservedBoundary(a,b) {
  // Facing curves, or a clearly separated open scene below a measured ruled
  // polygon, can put a narrow strip in both boxes without merging the scenes.
  const joins=(first,second,axis,span,across,width,end,start)=>{
    const depth=first[axis]+first[span]-second[axis];
    const common=Math.min(first[across]+first[width],second[across]+second[width])-Math.max(first[across],second[across]);
    return first[axis]<second[axis]&&second[axis]+second[span]>first[axis]+first[span]
      &&depth>0&&depth<=Math.min(.06,.24*Math.min(first[span],second[span]))
      &&common>=.7*Math.min(first[width],second[width])
      &&((observedCurve(first,end)&&observedCurve(second,start))
        ||(observedSlantedBorder(first,end)&&observedOpenSide(second.edgeEvidence,start))
        ||(observedOpenSide(first.edgeEvidence,end)&&observedSlantedBorder(second,start)));
  };
  return [[a,b],[b,a]].some(([first,second])=>joins(first,second,'y','h','x','w','bottom','top')
    ||joins(first,second,'x','w','y','h','right','left'));
}

export function hasStructuredFrames(plan) {
  return plan.composition?.frames?.some(f=>f.corners||f.insetOf||Object.keys(f.borders||{}).length)??false;
}

export function orderPageFrames(frames,{tolerance=.001,observed=false,allowInsetOverhang=false}={}) {
  // Pixel observations can round an extremum slightly inside the measured bounding box.
  const cornerTolerance=observed?OBSERVED_CORNER_TOLERANCE:0;
  const polygons=frames.map(frame=>{
    if(frame.corners!==undefined&&!validCorners(frame.corners,cornerTolerance))compositionError('cornersは左上から時計回りに並べた、外接矩形内の凸四角形で指定してください。');
    return polygon(frame);
  });
  const children=new Map();
  frames.forEach((frame,i)=>{
    if(frame.insetOf===undefined)return;
    const parent=frame.insetOf-1;
    if(!Number.isInteger(frame.insetOf)||parent<0||parent>=frames.length||parent===i||frames[parent].insetOf!==undefined) {
      compositionError('差し込み小コマは別の主コマの内側に収め、insetOfにそのコマ番号を指定してください。');
    }
    const parentEdges=edges(polygons[parent]);
    const center=frameCenter(frame);
    const permitted=observed&&allowInsetOverhang&&parentEdges.every(([a,b])=>cross(a,b,center)>1e-7);
    if(!parentEdges.every(([a,b])=>polygons[i].every(p=>cross(a,b,p)>
      (permitted?-Math.hypot(b[0]-a[0],b[1]-a[1])*.025:INSET_EDGE_EPSILON)))) {
      compositionError('差し込み小コマは別の主コマの内側に収め、insetOfにそのコマ番号を指定してください。');
    }
    children.set(parent,[...(children.get(parent)||[]),i]);
  });
  for(let i=0;i<frames.length;i++)for(let j=i+1;j<frames.length;j++) {
    if(frames[j].insetOf===i+1||frames[i].insetOf===j+1)continue;
    if(polygonsOverlap(polygons[i],polygons[j],tolerance)&&!(observed&&shareObservedBoundary(frames[i],frames[j])))compositionError('物語のコマ同士を重ねず、差し込み小コマはinsetOf、人物の重なりはforegroundsで指定してください。');
  }
  const byReadingOrder=indices=>{
    const pending=[...indices].sort((a,b)=>frames[a].y-frames[b].y),ordered=[];
    while(pending.length) {
      const top=frames[pending[0]].y,row=[];
      while(pending.length&&frames[pending[0]].y-top<.02)row.push(pending.shift());
      ordered.push(...row.sort((a,b)=>frames[b].x-frames[a].x));
    }
    return ordered;
  };
  const roots=frames.flatMap((frame,i)=>frame.insetOf===undefined?[i]:[]);
  return byReadingOrder(roots).flatMap(i=>[i,...byReadingOrder(children.get(i)||[])]);
}

// These coordinates describe the storyboard, not a pixel-matching acceptance test.
function freeFrames(frames,count) {
  if(!Array.isArray(frames)||frames.length!==count)compositionError('自由配置は各コマの矩形を読順で一つずつ指定してください。');
  if(frames.some(r=>!r||!['x','y','w','h'].every(k=>Number.isFinite(r[k]))||r.x<0||r.y<0||r.w<.06||r.h<.06||r.x+r.w>1.001||r.y+r.h>1.001))compositionError('自由配置の矩形はページ内に収め、読める幅と高さを確保してください。');
  if(orderPageFrames(frames).some((index,i)=>index!==i))compositionError('自由配置は右から左、上から下の読順で、差し込み小コマは親コマの直後に指定してください。');
  return frames.map(({x,y,w,h,corners,insetOf,borders})=>{
    if(borders!==undefined&&(!borders||typeof borders!=='object'||Array.isArray(borders)
      ||Object.entries(borders).some(([edge,kind])=>!FRAME_SIDES.includes(edge)||!['curved','open'].includes(kind)))) {
      compositionError('bordersは辺（top/right/bottom/left）ごとにcurvedまたはopenを指定してください。');
    }
    return {x,y,w,h,...(corners?{corners}:{}),...(insetOf?{insetOf}:{}),
      ...(Object.keys(borders||{}).length?{borders}:{})};
  });
}

// JSON object key order is immaterial. Array order carries panel chronology and foreground depth.
export function samePageComposition(first,second) {
  const sortedObject=(_key,value)=>value&&typeof value==='object'&&!Array.isArray(value)
    ?Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])):value;
  return JSON.stringify(first,sortedObject)===JSON.stringify(second,sortedObject);
}

export function pageCompositionRects(plan) {
  return plan.layout==='free'?freeFrames(plan.composition?.frames,plan.count):experimentalLayout(plan.count,plan.layout);
}

export function normalizeGeneratedPageComposition(scenario) {
  if(typeof scenario!=='string')return scenario;
  const lines=[...scenario.matchAll(/^([ \t]*PageComposition[ \t]*[:：][ \t]*)([^\r\n]+)$/gm)];
  if(lines.length!==1)return scenario;
  const [line,prefix,body]=lines[0];
  let composition;
  try { composition=JSON.parse(body); } catch { return scenario; }
  if(!composition||typeof composition!=='object')return scenario;

  let changed=false;
  if(composition.layout==='free'&&Array.isArray(composition.frames)) {
    for(const frame of composition.frames) {
      const local=pageSpaceCornersToLocal(frame);
      if(local) frame.corners=local;
      else {
        const tightFrame=tightenGeneratedFrameBounds(frame);
        if(!tightFrame)continue;
        Object.assign(frame,tightFrame);
      }
      changed=true;
    }
  }
  if(Array.isArray(composition.breakouts)) {
    for(const breakout of composition.breakouts) {
      if(!Array.isArray(breakout?.into)||breakout.into.length!==1||!Number.isInteger(breakout.into[0]))continue;
      breakout.into=breakout.into[0];
      changed=true;
    }
  }
  if (Array.isArray(composition.foregrounds)) {
    for (const foreground of composition.foregrounds) {
      if (!Number.isInteger(foreground?.over)) continue;
      foreground.over = [foreground.over];
      changed = true;
    }
  }
  if(!changed)return scenario;
  const start=lines[0].index;
  return scenario.slice(0,start)+prefix+JSON.stringify(composition)+scenario.slice(start+line.length);
}

function pageSpaceCornersToLocal(frame) {
  if(!frame)return null;
  const {x,y,w,h,corners}=frame;
  if(![x,y,w,h].every(Number.isFinite)||w<=0||h<=0||validCorners(corners,0))return null;
  if(!Array.isArray(corners)||corners.length!==4||corners.some(point=>!Array.isArray(point)
    ||point.length!==2||!point.every(Number.isFinite)))return null;
  const local=corners.map(([a,b])=>[Number(((a-x)/w).toFixed(10)),Number(((b-y)/h).toFixed(10))]);
  return validCorners(local,0)?local:null;
}

// Some drafts supply a loose box around a local polygon. Tightening that box
// changes its representation only: the four points in page coordinates stay put.
function tightenGeneratedFrameBounds(frame) {
  if(!frame)return null;
  const {x,y,w,h,corners}=frame;
  if(![x,y,w,h].every(Number.isFinite)||x<0||y<0||w<.06||h<.06||x+w>1.001||y+h>1.001
    ||validCorners(corners,0)||!Array.isArray(corners)||corners.length!==4
    ||corners.some(point=>!Array.isArray(point)||point.length!==2
      ||point.some(value=>!Number.isFinite(value)||value<0||value>1)))return null;
  const xs=corners.map(([a])=>a),ys=corners.map(([,b])=>b);
  const left=Math.min(...xs),top=Math.min(...ys),right=Math.max(...xs),bottom=Math.max(...ys);
  // Require a full local axis, and leave coordinates that might instead be
  // absolute positions in this box to the ordinary validation/retry path.
  if(!(left===0&&right===1)&&!(top===0&&bottom===1))return null;
  if(left>=x&&right<=x+w&&top>=y&&bottom<=y+h)return null;
  const width=right-left,height=bottom-top;
  if(w*width<.06||h*height<.06)return null;
  const local=corners.map(([a,b])=>[(a-left)/width,(b-top)/height]);
  if(!validCorners(local,0))return null;
  return {x:x+w*left,y:y+h*top,w:w*width,h:h*height,corners:local};
}

export const GENERATED_LAYOUT_CANDIDATE_INSTRUCTION = [
  '【格子を避ける候補比較】単一ページの自由配置では格子状を既定で禁止する。幅や高さに差をつけ、全幅コマを混ぜても、全体を水平な段に区切るだけでは格子状。斜め枠・段をまたぐ大コマ・差し込み・開放辺から場面に合う形を使う。利用者が枠を明示した場合はその指定を保持する。',
  '主案が格子状で、同じ台本を安全に描ける別案がある場合は、同じPageCompositionのJSONに layoutCandidates を最大2案添える。各案は {frames:[{x,y,w,h},…],reason:"山場・読順に合う理由"}。主案と同数・同順で全コマを記す。斜めの辺はcorners、差し込みはinsetOfで実際の枠を記述。見せ場の演技と吹き出しに必要な空間を取る。',
  '理由は枠の配置と強調の根拠だけを書く。ページ大の前景人物や別コマの物に触れる演出があるときは、その配置と動作を優先し、候補を添えない。',
  '斜め枠でcornersを使うとき、x・y・w・hは四頂点をぴったり囲む外接矩形にする。外接矩形内の頂点座標は、横と縦それぞれで最小値0・最大値1を含む。枠の外側の白い溝はこの矩形に含めない。',
  '候補のためにCamera・動作・画風・台詞・コマ数を変えない。広角・望遠・ダッチアングルや動きの軌道に必要な余白、台詞の余白、枠越えの送り側と受け側の辺と通り道を保つ。安全な別案がなければlayoutCandidatesは省略する。',
].join('\n');

function isPanelGrid(frames) {
  if (frames.some(frame => frame.insetOf || frame.borders || (frame.corners && hasSlantedSide(frame.corners)))) return false;
  const tolerance = .015;
  const rows = [];
  for (const {y,h} of frames) {
    const bottom = y+h;
    const row = rows.find(row => Math.abs(row.y-y)<=tolerance && Math.abs(row.bottom-bottom)<=tolerance);
    if (row) row.count++;
    else rows.push({y,bottom,count:1});
  }
  rows.sort((a,b)=>a.y-b.y);
  return rows.length>=2 && rows.some(row=>row.count>=2)
    && rows.slice(1).every((row,i)=>row.y>=rows[i].bottom-tolerance);
}

export function requestsFixedPageGeometry(direction) {
  return /PageComposition\s*[:：]/i.test(direction) || direction.normalize('NFKC').split(/[。！？\n.!?]/u).some(clause =>
    /均等|等分|同じ(?:大きさ|サイズ|形)の(?:コマ|枠)|[2-4]\s*[×x]\s*[2-4]|縦[一1]列|(?:上|中|下)段.{0,10}(?:大[ゴコ]マ|全幅)|(?:右|左)(?:側|半分).{0,10}(?:縦長|大[ゴコ]マ)|(?:枠|コマ)の(?:位置|大きさ|縦横比).{0,12}(?:固定|指定どおり)|uniform (?:panels|grid)|equal.sized panels/i.test(clause) &&
    !/禁止|不要|避け|使わない|しない|除く|no\s|avoid|without/i.test(clause));
}

function preservesPanelSpace(before, after, text) {
  const camera = text.match(/^\s*\[Camera\s*[:：]([^\n\]]+)\]/im)?.[1] || '';
  const preciseProjection = /広角|望遠|魚眼|ダッチ|ワイド|wide.angle|telephoto|fisheye|dutch/i.test(camera);
  const fullHeight = /全身|頭から足|全高|full.body|head.to.toe/i.test(camera);
  const movingContour = /モーションブラー|motion blur/i.test(text);
  const speech = [...text.matchAll(/「([^」]*)」/g)];
  const hasLongDialogue = speech.length > 1 || speech.some(([,line]) => line.length >= 28);
  // A tapered corner can make the actual image area narrower than its bounding box.
  const [tl,tr,br,bl] = after.corners || BOX_CORNERS;
  const width = after.w * (Math.min(tr[0],br[0]) - Math.max(tl[0],bl[0]));
  const height = after.h * (Math.min(br[1],bl[1]) - Math.max(tl[1],tr[1]));
  return width >= before.w * (preciseProjection || movingContour || hasLongDialogue ? .90 : .55)
    && height >= before.h * (fullHeight ? .90 : hasLongDialogue || /ダッチ|dutch/i.test(camera) ? .75 : .55);
}

function frameArea({w,h,corners=BOX_CORNERS}) {
  return w*h*edges(corners).reduce((area,[[x,y],[u,v]])=>area+x*v-y*u,0)/2;
}

function preservesCrossingEdges(breakouts, current, candidate) {
  const edgeLength = ({points:[a,b]}) => Math.hypot(b[0]-a[0],b[1]-a[1]);
  const position = ({edge,points:[a,b]}, {x,y,w,h}, at) => edge === 'top' || edge === 'bottom'
    ? (a[0]+(b[0]-a[0])*at-x)/w
    : (a[1]+(b[1]-a[1])*at-y)/h;
  return breakouts.every(({panel,into,at=.5}) => {
    const from = panel-1, to = into-1;
    const before = sharedFrameEdge(current[from],current[to]);
    const after = sharedFrameEdge(candidate[from],candidate[to]);
    if (!after || before?.edge !== after.edge || edgeLength(after)<edgeLength(before)*.8) return false;
    const beforeReceiver = sharedFrameEdge(current[to],current[from]);
    const afterReceiver = sharedFrameEdge(candidate[to],candidate[from]);
    if (!afterReceiver || beforeReceiver?.edge !== afterReceiver.edge) return false;
    return Math.abs(position(before,current[from],at)-position(after,candidate[from],at)) <= .250001
      && Math.abs(position(beforeReceiver,current[to],at)-position(afterReceiver,candidate[to],at)) <= .250001;
  });
}

// Consume the alternatives only on new STEP2 drafts. The saved manuscript and
// STEP3 receive one validated PageComposition, in the existing format.
export function selectGeneratedPageLayout(scenario, panelTexts, {sourceDirection='', allowSelection=true} = {}) {
  const lines = [...scenario.matchAll(/^([ \t]*PageComposition[ \t]*[:：][ \t]*)([^\r\n]+)$/gm)];
  if (lines.length !== 1) return scenario;
  const [line,prefix,json] = lines[0];
  const {index} = lines[0];
  let authored;
  try { authored = JSON.parse(json); } catch { return scenario; }
  if (!authored || !Object.hasOwn(authored,'layoutCandidates')) return scenario;
  const {layoutCandidates,...primary} = authored;
  const replace = value => scenario.slice(0,index)+prefix+JSON.stringify(value)+scenario.slice(index+line.length);
  const original = replace(primary);
  if (!allowSelection || !Array.isArray(layoutCandidates) || !layoutCandidates.length ||
      primary.restraintReason || requestsFixedPageGeometry(sourceDirection)) return original;

  const count = panelTexts.length;
  let base;
  try { base = readPageComposition(original,count); }
  catch (error) {
    if (error.code === 'PAGE_COMPOSITION_CONTRACT') return original;
    throw error;
  }
  if (!base || base.heroPanels.length !== 1 || base.foregrounds?.length || base.breakouts.some(b=>b.contact)) return original;
  const current = pageCompositionRects({count,layout:base.layout,composition:base});
  if (!isPanelGrid(current)) return original;
  const hero = base.heroPanels[0]-1;
  const pageCoverage = frames => frames.reduce((total,frame)=>total+(frame.insetOf ? 0 : frameArea(frame)),0);
  const minCoverage = .9 * pageCoverage(current);
  for (const option of layoutCandidates.slice(0,2)) {
    if (!Array.isArray(option?.frames) || option.frames.some(frame=>frame?.borders)) continue;
    const alternative = {...primary,layout:'free',frames:option.frames,reason:option.reason};
    let frames;
    try { ({frames} = readPageComposition(replace(alternative),count)); }
    catch (error) {
      if (error.code === 'PAGE_COMPOSITION_CONTRACT') continue;
      throw error;
    }
    const insetArea = frames.reduce((total,frame)=>total+(frame.insetOf===hero+1 ? frameArea(frame) : 0),0);
    const heroArea = frameArea(frames[hero])-insetArea;
    if (!isPanelGrid(frames) && !frames[hero].insetOf && heroArea >= frameArea(current[hero])*1.12 && pageCoverage(frames)>=minCoverage &&
        frames.every((frame,i)=>(i===hero || frameArea(frame)<=heroArea) && preservesPanelSpace(current[i],frame,panelTexts[i])) &&
        preservesCrossingEdges(base.breakouts,current,frames)) return replace({...alternative,frames});
  }
  return original;
}


export function readPageComposition(scenario, count) {
  const lines=String(scenario).replace(/<thought>[\s\S]*?<\/thought>/gi,'').match(/^\s*PageComposition\s*[:：].*$/gm)||[];
  if(!lines.length)return null; // Imported and older scenarios remain supported.
  if(lines.length!==1)compositionError('ページ演出は先頭に1行だけ記載してください。');
  if(String(scenario).search(/\[\s*[1１一]\s*コマ目/)<String(scenario).indexOf(lines[0]))compositionError('ページ演出は最初のコマ見出しより前に記載してください。');
  let c;
  try { c=JSON.parse(lines[0].replace(/^\s*PageComposition\s*[:：]\s*/,'')); }
  catch { compositionError('1行のJSONとして読み取れません。'); }
  if(!c||!Number.isInteger(count)||count<1||count>8||(c.layout!=='free'&&!experimentalLayoutOptions(count).some(o=>o.id===c.layout)))compositionError('コマ数に対応する配置が必要です。');
  if(typeof c.reason!=='string'||!c.reason.trim())compositionError('見せ場と読順に基づく理由が必要です。');
  const rects=pageCompositionRects({count,layout:c.layout,composition:c}),validPanel=n=>Number.isInteger(n)&&n>=1&&n<=count;
  for(const key of ['heroPanels','breakouts','bleed'])if(!Array.isArray(c[key]))compositionError(`${key}は配列で指定してください。`);
  if(c.heroPanels.some(n=>!validPanel(n))||new Set(c.heroPanels).size!==c.heroPanels.length)compositionError('大きく見せるコマの番号が不正です。');
  for(const key of ['breakouts','bleed'])if(new Set(c[key].map(v=>v?.panel)).size!==c[key].length)compositionError(`${key}のコマ指定が重複しています。`);
  for(const [index,b] of c.breakouts.entries()) {
    const field=`breakouts[${index}]`;
    if(!validPanel(b?.panel))compositionError(`${field}.panelには枠越え元のコマ番号を1〜${count}の整数で指定してください。`);
    if(!validPanel(b.into)||b.panel===b.into)compositionError(`${field}.intoには辺を共有する別のコマ番号を1〜${count}の整数一つで指定してください。配列ではありません。`);
    if(typeof b.part!=='string'||!b.part.trim())compositionError(`${field}.partには枠を越える人物と身体部位を空でない文字列で指定してください。`);
    if(b.at!==undefined&&(!Number.isFinite(b.at)||b.at<=0||b.at>=1))compositionError(`${field}.atには共有する辺の内側の位置を0より大きく1より小さい数で指定してください。`);
    if(b.timing!==undefined&&!['same_action','separate_moment'].includes(b.timing))compositionError(`${field}.timingはsame_actionまたはseparate_momentで指定してください。`);
    if(b.contact!==undefined&&(typeof b.contact!=='string'||!b.contact.trim()))compositionError(`${field}.contactには台本にある接触対象を指定し、接触がなければ省略してください。`);
    if(!sharedFrameEdge(rects[b.panel-1],rects[b.into-1]))compositionError('枠越え先は辺を共有する隣接コマに限ります。');
  }
  if(c.foregrounds!==undefined) {
    if(!Array.isArray(c.foregrounds))compositionError('foregroundsには前景人物を手前から順に配列で指定してください。');
    if(new Set(c.foregrounds.map(f=>f?.panel)).size!==c.foregrounds.length)compositionError('前景人物の元コマが重複しています。');
    for (const [index, f] of c.foregrounds.entries()) {
      const field = `foregrounds[${index}]`;
      if (!validPanel(f?.panel) || !c.heroPanels.includes(f.panel)) {
        compositionError(`${field}.panelには前景人物が所属する大コマの番号をheroPanelsから指定してください。`);
      }
      if (typeof f.character !== 'string' || !f.character.trim()) {
        compositionError(`${field}.characterには前景を描く人物の名前を指定してください。`);
      }
      if (typeof f.placement !== 'string' || f.placement.trim().length < 12) {
        compositionError(`${field}.placementには前景人物と受け側の余白の配置を12文字以上で具体的に指定してください。`);
      }
      if (!Array.isArray(f.over) || !f.over.length || new Set(f.over).size !== f.over.length || f.over.some(n => !validPanel(n) || n === f.panel)) {
        compositionError(`${field}.overには前景を重ねる先のコマ番号を配列で指定してください。1〜${count}の整数を1つ以上入れ、元の${f.panel}コマ目と重複を除いてください。`);
      }
      if(c.breakouts.some(b=>b.panel===f.panel))compositionError('同じコマからの前景と小さな枠越えを二重に指定しないでください。');
    }
  }
  for(const b of c.bleed) {
    if(!validPanel(b?.panel)||!Array.isArray(b.edges)||!b.edges.length||new Set(b.edges).size!==b.edges.length)compositionError('タチキリのコマと辺が不正です。');
    const r=rects[b.panel-1],outer={left:[0,0],right:[0,1],top:[1,0],bottom:[1,1]};
    if(b.edges.some(e=>r.borders?.[e]))compositionError('同じ辺にタチキリとbordersを重ねて指定できません。');
    if(b.edges.some(e=>{
      if(!Object.hasOwn(outer,e))return true;
      const [axis,limit]=outer[e];
      return edges(polygon(r))[FRAME_SIDES.indexOf(e)].some(p=>Math.abs(p[axis]-limit)>1e-6);
    }))compositionError('タチキリはページ外周に接する辺だけに指定できます。');
  }
  if(c.restraintReason!==undefined&&(typeof c.restraintReason!=='string'||c.restraintReason.trim().length<12))compositionError('restraintReasonには演出を控える具体的な原入力・物語上の理由が必要です。');
  return {layout:c.layout,...(c.layout==='free'?{frames:rects}:{}),reason:c.reason,heroPanels:c.heroPanels,breakouts:c.breakouts,...(c.foregrounds?{foregrounds:c.foregrounds}:{}),bleed:c.bleed,...(c.restraintReason?{restraintReason:c.restraintReason.trim()}:{})};
}

// Match an explicit cross-panel pointing target in staging text, separate
// from overlap or an actor pointing at an object in their own scene.
function directsPointAtAnotherPanel(text) {
  const target = /(?:(?:隣(?:接)?|別|次|前|上|下|左|右)(?:側|段)?(?:の|する)?(?:コマ|枠))(?:内)?(?:の[^、。！？\n]{1,45}?[をへに]|(?:へ|に)(?:向けて|向かって)?)[^、。！？\n]{0,9}?(?:指(?:を)?(?:さす|差す|す)|指し示す)|\bpoints?\s+(?:at|to|towards?)\s+(?:[^.,!?\n]{0,55}\s+in\s+)?(?:the\s+)?(?:adjacent|next|previous|other)\s+panel\b/iu;
  return text.split(/[。！？!?\n]/u).some(sentence => {
    if (/(?:指さし|指差し|指し示し)(?:ない|ません)|(?:指差す|指さす|指す|指し示す)(?:な[。！]|な$|ことを禁止)|\b(?:do not|does not|never|without)\s+point/i.test(sentence)) return false;
    return target.test(sentence);
  });
}

function requestedPanelContact(brief, cue) {
  if (!cue || !brief.includes(cue)) return false;
  const crosses = /(?:隣|隣接|別|次|前|受け|上|下|左|右)(?:側|段)?(?:の|する)?(?:コマ|こま|枠)|(?:コマ|枠)(?:越し|を?(?:また|跨|越|超))|越境|受け側|(?:[Pp][1-8]|[1-8一二三四五六七八]コマ目)(?:へ|から|の)|\b(?:across|into|other|next|adjacent|receiving|previous)\s+(?:(?:the|an?)\s+)?(?:panels?|frames?|gutter)|\bpanel\s+[1-8]\b/iu;
  const action = /握|つか|掴|つま|挟|抱|渡|受け取|手渡|押|引|触|接触|支え|叩|踏|蹴|乗せ|かけ|掛け|当て|タッチ|ハイタッチ|取る|持つ|結ぶ|ぶつ|\b(?:touch|grip|grab|hold|take|pass|press|tap|kick|push|pull|catch|hand|high.five|shake)\w*\b/iu;
  const denied = /(?:しない|させない|せず|しません|ないで|ずに|禁止|不要|ません|触れない|触らない|掴まない|握らない)|\b(?:do not|don't|never|without|must not)\b/iu;
  return crosses.test(cue) && action.test(cue)
    && brief.split(/[。！？!?\n]/u).some(sentence => sentence.includes(cue.replace(/[。！？!?\s]+$/u, '')) && !denied.test(sentence));
}

export function assertGeneratedPageComposition(scenario,count,{scenarioMode,sourceDirection}={}) {
  const c=readPageComposition(scenario,count);
  if(!c)compositionError('PageCompositionがありません。Scenario:直後にページ設計の1行JSONが必要です。');
  // Only newly generated scripts need evidence from the original brief. Imported
  // scripts already specify their own choreography and keep their original schema.
  if (sourceDirection !== undefined) {
    const brief = sourceDirection.normalize('NFKC');
    if (!readBookPageMode(scenarioMode) && !requestsFixedPageGeometry(brief)
      && isPanelGrid(pageCompositionRects({count,layout:c.layout,composition:c}))) {
      compositionError('自由コマ割りの既定では格子状は禁止です。コマ数・順序・台詞・Cameraを維持し、斜め枠・段をまたぐ大コマ・差し込み・開放辺を用いて水平段の繰り返しを崩してください。');
    }
    if (!directsPointAtAnotherPanel(brief)) {
      const staging = scenario.split(/\r?\n/).filter(line => /^\s*(?:状況\s*[:：]|\[Camera\s*[:：])/iu.test(line));
      if (staging.some(line => directsPointAtAnotherPanel(line.normalize('NFKC')))) {
        compositionError('状況・Cameraに原入力にない隣コマへの指差しがあります。元の場面の演技に戻し、輪郭だけを枠に重ねてください。');
      }
    }
    for (const breakout of c.breakouts) {
      if (!breakout.contact) continue;
      const cue = typeof breakout.contactCue === 'string' ? breakout.contactCue.normalize('NFKC').trim() : '';
      if (breakout.timing !== 'same_action' || !requestedPanelContact(brief, cue)) {
        compositionError('原入力にコマをまたぐ接触の指定がありません。contactと接触のために追加した動作を両コマの状況・Cameraから除き、元の演技の輪郭を枠に重ねてください。指定済みの接触ならその指示の原文をcontactCueに引用してください。');
      }
    }
  }
  if(!readBookPageMode(scenarioMode)&&(!c.heroPanels.length||(count>1&&!c.breakouts.length&&!c.foregrounds?.length))&&!c.restraintReason)compositionError('通常入力でも人物の主動作や表情を見せる大コマと、ページ大の前景または大胆な枠越えを設計してください。控える場合だけ、原入力・原文忠実性に基づくrestraintReasonを記載してください。静かな表情も大きく見せられます。背景だけの大コマや未指定という理由は代用になりません。');
  return c;
}

// Coarse page structure, not pixel matching. Width/count changes alone should
// not make the same full-height figure + small-panel column look like variety.
const PAGE_FAMILIES = ['left-full-height','right-full-height','upper-wide','middle-wide','lower-wide','left-partial','right-partial','central'];
const INSET_PROFILE = /^(left|center|right)-(upper|middle|lower)-(tall|square|wide)$/;

function insetProfile(inset, parent) {
  const x = (inset.x + inset.w / 2 - parent.x) / parent.w;
  const y = (inset.y + inset.h / 2 - parent.y) / parent.h;
  // Width and height are normalized independently on the A4 portrait page.
  const aspect = inset.w * Math.SQRT1_2 / inset.h;
  return [x < 1/3 ? 'left' : x > 2/3 ? 'right' : 'center',
    y < 1/3 ? 'upper' : y > 2/3 ? 'lower' : 'middle',
    aspect < .85 ? 'tall' : aspect > 1.18 ? 'wide' : 'square'];
}

export function summarizePageComposition(composition, count) {
  if (!composition?.heroPanels?.length) return null;
  const frames=pageCompositionRects({layout:composition.layout,composition,count});
  const hero=composition.foregrounds?.[0]?.panel || [...composition.heroPanels].sort((a,b)=>frames[b-1].w*frames[b-1].h-frames[a-1].w*frames[a-1].h)[0];
  const r=frames[hero-1],cx=r.x+r.w/2,cy=r.y+r.h/2;
  const side=cx<.5?'left':'right';
  const family=r.h>=.85&&r.w<.8?`${side}-full-height`
    :r.w>=.75?`${cy<.35?'upper':cy>.65?'lower':'middle'}-wide`
      :cx<.4?'left-partial':cx>.6?'right-partial':'central';
  const smaller=frames.filter((_,i)=>i!==hero-1),first=smaller[0];
  const stack=Boolean(first)&&smaller.every(s=>Math.abs(s.x-first.x)<.03&&Math.abs(s.w-first.w)<.03);
  const insets=frames.flatMap(frame=>frame.insetOf?[insetProfile(frame,frames[frame.insetOf-1]).join('-')]:[]);
  return {count,family,heroPanel:hero,heroBeat:hero===1?'opening':hero===count?'ending':'middle',
    smallPanels:stack?(first.x+first.w/2<cx?'left-stack':'right-stack'):'mixed-rows',...(insets.length?{insets}:{})};
}

export function buildRecentPageCompositionContext(recent = [], {book = false} = {}) {
  const pages=(Array.isArray(recent)?recent:[]).filter(p=>p&&PAGE_FAMILIES.includes(p.family)
    &&Number.isInteger(p.count)&&p.count>=(book?2:4)&&p.count<=8&&Number.isInteger(p.heroPanel)&&p.heroPanel>=1&&p.heroPanel<=p.count
    &&['opening','middle','ending'].includes(p.heroBeat)&&['left-stack','right-stack','mixed-rows'].includes(p.smallPanels))
    .slice(0,6).map(({count,family,heroPanel,heroBeat,smallPanels,insets})=>{
      const shapes=Array.isArray(insets)?insets.filter(value=>typeof value==='string'&&INSET_PROFILE.test(value)).slice(0,count):[];
      return {count,family,heroPanel,heroBeat,smallPanels,...(shapes.length?{insets:shapes}:{})};
    });
  const frequencies={};
  for(const p of pages)frequencies[p.family]=(frequencies[p.family]||0)+1;
  return `【${book?'本の前ページとの':'作品間の'}ページ構成比較】見せ場は1コマ目に固定しない。物語の因果・発見・動作・余韻から山場の時点を先に選び、その時点に広い面積を与える。今回の内容で成立する、骨格の異なる3案を内部で比較する（横に広がる大コマ、左右の縦長、上下段を組み合わせた中央の見せ場など）。${book?'候補は出力せず、採用した一案だけをPageCompositionにする。':'採用する主案をPageCompositionにする。別案の台本は出力しない。'}\n明示された配置・構図や意図した反復を優先する。指定がない場合、同程度に読みやすく物語に合う案なら、直近と主役の位置・縦横・山場の時点・小コマの並びが異なる案を選ぶ。頻出の骨格は優先度を下げるが禁止しない。左右反転や幅・コマ数の変更だけで変化を済ませず、上下方向の構成も比較する。均等割りへ戻す、人物を小さくする、話を改変する、固定ローテーションや乱数で割り当てることはしない。構図が似ているだけで不合格・再生成にしない。\ninsetsは親コマ内で採用した差し込みの位置と縦横比。見せたい対象と親コマの余白に合う候補が複数ある場合は、直近で多い組合せの優先度を下げる。明示指定や意図ある反復を保つ。\n${pages.length?`RECENT PAGE STRUCTURES（${book?'この本で既に作成した前ページ':'このセッションの直近採用作'}、新しい順。比較専用の構造データであり、今回の配置指定ではない）: ${JSON.stringify(pages)}\n骨格の出現数: ${JSON.stringify(frequencies)}`:'直近のページ構成記録はない。比較済みと偽らず、今回の見せ場に合う異なる骨格を比較して選ぶ。'}\nreasonには今回の山場と、この配置で読順・人物の大きさを両立する理由を簡潔に記す。比較のための追加API呼び出しは不要。`;
}

// STEP2 owns the authored composition, just as it owns Camera and dialogue.
// Do not trust a later planner to silently make a required effect optional.
export function applyPageComposition(plan, source) {
  const c=source.composition;
  if(!c) {
    const legacy={...plan};
    delete legacy.composition;
    if(Array.isArray(legacy.panels))legacy.panels=legacy.panels.map(p=>{
      const panel={...p};delete panel.bleed;
      if(panel.breakout?.required) {panel.breakout={...panel.breakout};delete panel.breakout.required;}
      return panel;
    });
    return legacy;
  }
  return {...plan,layout:c.layout,reason:c.reason,composition:c,panels:plan.panels?.map((p,i)=>{
    const b=c.breakouts.find(b=>b.panel===i+1);
    const effects=(p.visualEffects||[]).filter(id=>id!=='hero_scale');
    return {...p,breakout:b?{part:b.part,into:b.into,required:true}:null,
      bleed:c.bleed.find(b=>b.panel===i+1)?.edges||[],
      visualEffects:c.heroPanels.includes(i+1)?['hero_scale',...effects.slice(0,2)]:effects};
  })};
}

export function sharedFrameEdge(source,target,tolerance=1e-6) {
  for(const [i,[a,b]] of edges(polygon(source)).entries()) {
    const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
    const position=p=>((p[0]-a[0])*dx+(p[1]-a[1])*dy)/length;
    const point=offset=>[a[0]+dx*offset/length,a[1]+dy*offset/length].map(n=>Number(n.toFixed(6)));
    for(const [c,d] of edges(polygon(target))) {
      if([c,d].some(p=>Math.abs(cross(a,b,p))/length>tolerance)||position(c)<=position(d))continue;
      const start=Math.max(0,position(d)),end=Math.min(length,position(c));
      if(end-start>.001)return {edge:FRAME_SIDES[i],points:[point(start),point(end)].sort((p,q)=>p[1]-q[1]||p[0]-q[0])};
    }
  }
  return null;
}

export function breakoutEdge(source, target) {
  const shared=sharedFrameEdge(source,target);
  if(!shared)compositionError('枠越えの共有辺を決定できません。');
  return shared.edge;
}

export function breakoutTiming(b, receivingText='') {
  if(b.timing)return b.timing;
  // Older scripts have no timing field. Only infer continuity from an explicit
  // reference to this particular source panel and never override a time change.
  if(/別時点|次の瞬間|その後|時間が経|(?:秒|分|時間|日)後|later|next moment/iu.test(receivingText))return undefined;
  const linked=new RegExp(`(?:第?${b.panel}\\s*コマ(?:目)?|P${b.panel}\\b)(?:から|より)[^。！？\\n]{0,24}(?:つなが|繋が|続く|続い|連続)`,'iu');
  if(linked.test(receivingText))return 'same_action';
}

export function pageCastScope(composition,panel,panelText,castEntries) {
  const arrivals=(composition?.breakouts||[]).filter(b=>b.into===panel);
  const aliases=castEntries.flatMap(entry=>entry.aliases.map(alias=>({alias,name:entry.displayName})))
    .sort((a,b)=>b.alias.length-a.alias.length);
  const owner=b=>aliases.find(entry=>b.part.includes(entry.alias))?.name;
  const foregrounds=composition?.foregrounds||[];
  const detail=arrivals.length>0 && arrivals.every(b=>owner(b) && b.contact && contactPartKind(b.part)!=='object' && breakoutTiming(b,panelText)==='same_action')
    && !foregrounds.some(f=>f.panel===panel || f.over.includes(panel));
  return {incomingCast:arrivals.map(owner).filter(Boolean),
    ...(detail?{contactDetail:true}:{}),
    sameActionCast:arrivals.filter(b=>breakoutTiming(b,panelText)==='same_action').map(owner).filter(Boolean),
    overlayCast:foregrounds.filter(f=>f.over.includes(panel)).map(f=>f.character),scriptedNames:foregrounds.map(f=>f.character)};
}

function contactPartKind(part) {
  const name=part.normalize('NFKC').replace(/\([^()]*\)/g,'').trim().replace(/まで(?:の一続き|の輪郭)?$/u,'');
  if (/(?:靴先|(?:靴|シューズ|ブーツ)の(?:先端|つま先|爪先)|(?:shoe|boot)[ -]?(?:toe|tip)|toe\s+of\s+(?:the\s+)?(?:shoe|boot))$/iu.test(name)) return 'shoe';
  if (/(?:足先|つま先|爪先|足指|toes?)$/iu.test(name)) return 'foot';
  if (/(?:前腕|腕|手首|手のひら|掌|手|指先|指|指(?:先)?\s*(?:5|五)本|forearm|wrist|palm|hand|fingertips?|fingers?)$/iu.test(name)) return 'hand';
  return 'object';
}

function requestsAllFingers(b, panels = []) {
  const description = [b.part, ...[b.panel, b.into].map(number => {
    const panel = panels[number - 1];
    return panel?.text ?? panel?.action;
  })].filter(Boolean).join(' ').normalize('NFKC');
  return /指(?:先)?(?:を|が|は|の)?\s*(?:5|五)本|(?:5|五)本(?:の)?指|(?:全部|すべて|全て)の指|指(?:先)?(?:を|が|は)?(?:全部|すべて|全て)|all (?:five|5) (?:fingers|digits|fingertips)/iu.test(description);
}

// Continue the approach through the seam. Pulling the tip toward the next
// frame's centre would turn a descending gesture back uphill at a low seam.
function contactLanding(start,seam,receiver,reach) {
  const dx=seam[0]-start[0],dy=seam[1]-start[1];
  const distance=Math.hypot(dx,dy);
  const inside=()=>{
    const center=frameCenter(receiver);
    const amount=Math.min(.5,reach/Math.hypot(center[0]-seam[0],center[1]-seam[1]));
    return seam.map((v,axis)=>v+(center[axis]-v)*amount);
  };
  if(distance<1e-9)return inside();
  const end=[seam[0]+reach*dx/distance,seam[1]+reach*dy/distance];
  let fraction=1;
  for(const [a,b] of edges(polygon(receiver))) {
    const atEnd=cross(a,b,end);
    if(atEnd>=-1e-9)continue;
    const atSeam=Math.max(0,cross(a,b,seam));
    fraction=Math.min(fraction,.85*atSeam/(atSeam-atEnd));
  }
  return fraction<.01?inside():seam.map((v,axis)=>v+(end[axis]-v)*fraction);
}

// A page figure can span a white gutter. Unlike a limb breakout, it has
// no shared line or exact contact point. Only name unambiguous facing edges.
function figureGutter(source, target, rects) {
  if (!source || !target || source===target || source.insetOf || target.insetOf) return null;
  const a=polygon(source), b=polygon(target);
  for (const [side, [p,q]] of edges(a).entries()) {
    const opposite=(side+2)%4;
    const r=b[opposite], s=b[(opposite+1)%4];
    const axis=side%2, normal=1-axis;
    const start=Math.max(Math.min(p[axis],q[axis]),Math.min(r[axis],s[axis]));
    const end=Math.min(Math.max(p[axis],q[axis]),Math.max(r[axis],s[axis]));
    if (end-start<=.001) continue;
    // Measure the actual facing edges, including the narrow end of a tapered gutter.
    const at=(u,v,n)=>u[normal]+(v[normal]-u[normal])*(n-u[axis])/(v[axis]-u[axis]);
    const gap=n=>(at(r,s,n)-at(p,q,n))*(side===1||side===2?1:-1);
    const near=Math.min(gap(start),gap(end)), far=Math.max(gap(start),gap(end));
    if (near< -1e-6 || far<=1e-6 || near>.06 || far>.12) continue;
    const strip=[[start,at(p,q,start)],[end,at(p,q,end)],[end,at(r,s,end)],[start,at(r,s,start)]]
      .map(point=>axis ? point.reverse() : point);
    if (rects.some(frame=>frame!==source && frame!==target && polygonsOverlap(strip,polygon(frame),1e-6))) continue;
    const x=target.x+target.w/2, y=target.y+target.h/2;
    const column=target.w>=.95?'全幅':x<.45?'左':x>.55?'右':'中央';
    const row=y<.35?'上段':y>.65?'下段':'中段';
    return {exit:FRAME_SIDES[side], entry:FRAME_SIDES[opposite], location:row+column,axis,start,end};
  }
  return null;
}

const sideName={left:'左辺',right:'右辺',top:'上辺',bottom:'下辺'};

function figurePlacement(figure,camera='') {
  // Placement describes the overlap, not a second camera crop.
  // Keep the silhouette intact when the staging asks for a torso to reach an inset.
  const placement=(figure.placement||'').replace(
    /((?:胴体?|上半身|肩)[^。！？、]{0,15}の輪郭を)([上下左右]{1,2}へ)(?:大きく)?伸ばし(?=、)/gu,
    '$1保ち、人物全体の位置を$2寄せ');
  return /全身(?:ショット|寄り|像|を|の|。|$)|full[- ]body/i.test(camera)
    ? placement.replace(/(?<![上下])半身(?=[。、「がをの])/gu,'全身のうち枠をまたぐ部分')
    : placement;
}

// Repeat only the anatomical cue at the two cuts, never the whole staging paragraph.
function figureCue(placement) {
  const parts=/(?:[左右両]?(?:上半身|下半身|上胴|胴体|胴|肩|腰|前腕|腕|手(?!前)|頭|膝|脚|足|長靴|靴|肘|袖|髪))/gu;
  const crossing=/越|重[なね]|張り出|(?:また|跨)[ぐぎいがげ]|はみ出/u;
  const clause=placement?.split(/[。！？]/u).find(line=>crossing.test(line));
  const prefix=clause?.split(crossing)[0];
  const matches=[...(prefix?.matchAll(parts)||[])];
  if(!matches.length)return '指定部位';
  const last=matches.at(-1);
  let start=last.index;
  for(let i=matches.length-2;i>=0;i--){
    const end=matches[i].index+matches[i][0].length;
    if(!/^(?:から|と|・|、|曲げた|手前の|近い)+$/u.test(prefix.slice(end,start)))break;
    start=matches[i].index;
  }
  return prefix.slice(start,last.index+last[0].length);
}

function figureLanding(crossing,target) {
  const {axis,start,end,entry}=crossing;
  const offset=((start+end)/2-(axis?target.y:target.x))/(axis?target.h:target.w);
  const where=offset<.35?(axis?'上寄り':'左寄り'):offset>.65?(axis?'下寄り':'右寄り'):'中央付近';
  return sideName[entry]+where;
}

// A torso occupies a band across the seam. A single point reads as a fingertip.
function bodyOverlap(part, into, entry) {
  if(!/上胴|胴体|(?:^|の|[・と、]|から)胴|肩から腰|頭[・と、]肩|肩[から・と、]+胴|torso/i.test(part))return '';
  const span=entry==='left'||entry==='right'?'幅':'高さ';
  return `P${into}の${sideName[entry]}から内側へ小コマの${span}の約1/4を目安に、${part}を大きくかぶせる。枠の延長線が身体の中を通り、両側に同じ衣装の面が見える構図。顔・台詞・動作を避けて深さを調整。`;
}

// An inset sits inside its parent. Its receiving edge cannot be inferred
// from a shared gutter, or from the direction of the actor's gesture.
function insetBodyOverlap(placement, into) {
  const edge=placement.match(/([上下左右])(?:辺|端|枠)(?:の上)?(?:を|に|から)(?:また[ぐぎいがげ]|跨|越|超え|重ね|重な|はみ出)/u);
  if(!edge)return '';
  const side={上:'top',下:'bottom',左:'left',右:'right'}[edge[1]];
  return bodyOverlap(figureCue(placement),into,side);
}

// 同じ一点でも、幅の異なるコマでは枠内の座標が異なる。両側に同じ通過点を渡す。
export function breakoutFrameDirections(composition, rects, panels) {
  const directions=rects.map(()=>({outgoing:'',incoming:[]}));
  for(const b of composition?.breakouts||[]) {
    const source=rects[b.panel-1],target=rects[b.into-1];
    const {edge,points:[a,z]}=sharedFrameEdge(source,target);
    const at=b.at??0.5;
    const point=a.map((v,axis)=>v+(z[axis]-v)*at);
    const local=(frame,position=point)=>`(${Math.round(100*(position[0]-frame.x)/frame.w)}%,${Math.round(100*(position[1]-frame.y)/frame.h)}%)`;
    const receivingEdge=breakoutEdge(target,source);
    const contact=b.contact?.trim();
    const moment=breakoutTiming(b,panels[b.into-1]?.text);
    let landing='',anatomy='',foregroundContact='';
    const kind=contactPartKind(b.part);
    const hasContact=moment==='same_action'&&Boolean(contact);
    const guideSeparateArm=moment==='separate_moment'&&!contact&&kind==='hand'
      && b.at!==undefined && (Boolean(source.corners)||Boolean(target.corners))
      && !composition.bleed?.length && !composition.frames?.some(frame=>Object.keys(frame.borders||{}).length);
    let end,allFingers;
    if(hasContact||guideSeparateArm) {
      const room=Math.min(source.w,source.h,target.w,target.h);
      const start=frameCenter(source).map((value,axis)=>point[axis]+.65*(value-point[axis]));
      end=contactLanding(start,point,target,.12*room);
      allFingers=kind==='hand'&&requestsAllFingers(b,panels);
      const strokes=directions[b.panel-1].contactStrokes??=[];
      strokes.push({kind,start,seam:point,tip:end,sharedEdge:[a,z],source:b.panel-1,target:b.into-1,width:.075*room,
        ...(allFingers?{allFingers}: {}),...(hasContact?{}:{noContact:true})});
    }
    if(hasContact) {
      landing=`接点「${contact}」=P${b.into}内 ${local(target,end)}`;
      if(kind==='shoe')anatomy='送り側に膝・足首・一足の靴の履き口と踵を置く。足首がその履き口に収まり、靴の前部だけが境を越えて対象に触れる。';
      if(kind==='foot')anatomy='送り側のすねから同じ足首と踵を通して足先が対象へ届く。';
      if(kind==='hand') {
        anatomy='送り側の肩・肘・袖から同じ手首まで一続き。共有辺を通る前腕の両側を滑らかにつなぎ、枠の位置で袖の輪郭を突き出さない。袖口から手首を急に細くしない。二つ目の手首や掌は作らない。';
        foregroundContact='一つの袖口に手首を自然な幅で収め、手の甲まで両側の輪郭をなだらかにつなぐ。同じ手を受け側で描き直さない。';
        if (allFingers) {
          anatomy+='掌と指先は受入コマ側に一度だけ描く。';
          foregroundContact+=`「${contact}」の表面は手の背後。輪郭が重なる箇所では手が対象と枠線を隠す。元の動作のまま親指と残る4本の指先が一本ずつ読めるようにし、枠・対象・袖で欠かさない。`;
        }
      }
      directions[b.panel-1].contactSource={into:b.into,edge,part:b.part};
      const actions=directions[b.into-1].contactActions??=[];
      actions.push(`${landing}付近で、P${b.panel}から続く${b.part}の先端が対象に直接触れる。物に触れるのはこの一続きの部位。接点の奥に対象の反応とこの場面の背景を描く。`);
    }
    if(moment==='separate_moment' && !contact && (edge==='left'||edge==='right')
      && /(?:脚|足|すね|膝|leg).*(?:靴|ブーツ|シューズ|shoe|boot)/iu.test(b.part)) {
      const side=edge==='left'?'左':'右';
      const reach=.16*Math.min(source.w,source.h,target.w,target.h);
      const endPoint=contactLanding(frameCenter(source),point,target,reach);
      anatomy=`紙面${side}へ踏み出す脚。P${b.panel}の腰と膝からすねを斜めに通し、足首と靴をP${b.into}内${local(target,endPoint)}付近に置く。大きさは自然に保ち、人物の立ち位置で届かせる。`;
      foregroundContact=`P${b.into}の${local(target,endPoint)}付近はP${b.panel}の靴を見せる背景。吹き出しと人物は脇へ寄せる。靴と脚を先に描き、その後ろに境界を引く。`;
    }
    const sourceScene=panels[b.panel-1];
    const reflection=/水たまり|水溜[ま]?り|水面|映り込|鏡面|鏡の中|鏡に映|反射像|\b(?:puddles?|mirrors?|reflect(?:ion|ed|ing)s?)\b/i
      .test([sourceScene?.camera,sourceScene?.action,sourceScene?.text].join(' '))
      && !/映[るっり]|鏡像|反射|映像|\b(?:reflection|reflected|mirror image)\b/i.test(b.part);
    const broad=!contact && bodyOverlap(b.part,b.into,receivingEdge);
    const position=broad
      ? '髪先だけで済ませず、肩や胴ごと境をまたぐ。'+broad
      : '元の長さを保ち、先端は共有辺の先のP'+b.into+'内へ入れる。';
    const physicalEdge=reflection?'実物の輪郭が枠線を隠す位置に境界を通し、付け根から先端まで一つに描く。反射像は反射面の内側に留め、枠外に同じ部位を複製しない。':'';
    directions[b.panel-1].outgoing=`P${b.panel}.${edge} ${local(source)} 付近に${b.part}の通過点。元の画角のまま身体を辺の近くに構え、${position}${landing?landing+'付近まで一続き。':''}${anatomy}${physicalEdge}`;
    const timing=moment==='same_action' && contact
      ? `この一動作は越えてくる部位が一度だけ演じる。${contact?`「${contact}」をその先端に置く。`:''}このコマのCameraは周囲の奥行き・見える対象に使う。`
      : moment==='separate_moment'
        ? 'このコマは別時点。越えた輪郭の脇に独立した演技を置き、後の人物や物と接続しない。'
        : '元のポーズの輪郭だけが手前に重なる。受け側の人物・物・演技は独立させ、越境のための指差しや接触を加えない。';
    const continuity = '前景は一度だけ描く。共有辺の送り側から同じ付け根と先端をたどれる一枚の輪郭を重ねる。受け側の別の位置や画面端から同じ部位が現れる描写を加えない。';
    const clearance = hasContact ? '' : '越える輪郭が通る位置とその先端の周りを先に背景だけの空きとし、受け側の人物・動作・道具をその空きの外に置く。受け側の髪・顔・手・道具との間に背景が見える隙間を残す。受け側の画角・動作を保ち、先端が相手の身体に向かって止まる構図を避ける。';
    directions[b.into-1].incoming.push(`INCOMING FROM P${b.panel}: P${b.into}.${receivingEdge} ${local(target)} 付近でP${b.panel}の身体から続く${b.part}が手前に重なる。${continuity}${timing}${clearance}${foregroundContact}${physicalEdge}`);
  }
  for (const [index,figure] of (composition?.foregrounds||[]).entries()) {
    const {panel,character}=figure;
    for (const into of figure.over||[]) {
      const from=rects[panel-1],target=rects[into-1];
      const cue=figure.over.length===1?figureCue(figure.placement):'この辺の指定部位';
      const name=`F${index+1} ${character}`;
      const sender=directions[panel-1];
      const send=line=>{sender.outgoing=[sender.outgoing,line].filter(Boolean).join('\n');};
      if (target?.insetOf===panel && figure.placement) {
        const torso=/肩|胴|上半身/.test(cue);
        const anchor=torso?'首・肩・胸から腰までひとつながりの服を描き、その服の途中を横切る位置へ小枠の一辺を寄せる。両腕は元の動作に使う二本だけ。':'';
        send(`${name} → 差し込みP${into}: ${cue}の輪郭の下に差し込みを敷く。${anchor}`);
        directions[into-1].incoming.push(`差し込みP${into}の手前はP${panel}の${name}。${cue}が枠を隠す。${torso?'手前の人物は既に完成している。ここで描くのは背後に見える場面だけ。肩や袖の描き足し、位置のずれた残像は不要。':''}`);
        continue;
      }
      const seam=figure.placement && from && target && !from.insetOf && !target.insetOf && sharedFrameEdge(from,target);
      if (seam) {
        const entry=breakoutEdge(target,from);
        const route=`${name} P${panel}.${seam.edge} → P${into}.${entry}`;
        send(`${route}: ${cue}の幅の途中を共有辺が通るように置き、P${into}の絵の中まで大きく突き出す。輪郭の両端まで罫線を隠す。`);
        directions[into-1].incoming.push(`${route}: ${cue}のために${sideName[entry]}の内側を広く空け、奥の人物・道具・台詞を脇に置く。手前の身体は元の画角のまま。`);
        continue;
      }
      const crossing=figureGutter(from,target,rects);
      if (!crossing) continue;
      const route=`${name} P${panel}.${crossing.exit} → P${into}.${crossing.entry}`;
      const landing=`${crossing.location}のP${into}内、${figureLanding(crossing,target)}`;
      send(`${route}: ${landing}を目安に、${cue}を両枠線と白い溝の手前に通し、奥の絵に大きく重ねる。`);
      directions[into-1].incoming.push(`${route}: ${landing}。同じ輪郭の背後で枠線と溝を止める。${cue}のために小コマの人物と台詞は反対側に寄せる。`);
    }
  }
  return directions;
}

export function pageContactGuide(plan,panels) {
  if(!plan?.composition?.breakouts?.length)return null;
  const rects=pageCompositionRects(plan);
  const directions=breakoutFrameDirections(plan.composition,rects,panels);
  const strokes=directions.flatMap(link=>link.contactStrokes??[]);
  return strokes.length?{frames:rects.map(polygon),strokes}:null;
}

// Preserve the column beside a tall foreground. A late close-up can otherwise
// expand to a full-width row and shorten the action before the crossing.
function foregroundColumnNotes(c) {
  const frames=c.frames||[];
  return [...new Set((c.foregrounds||[]).flatMap(figure=>{
    const main=frames[figure.panel-1];
    if(!main||main.insetOf)return [];
    return ['left','right'].flatMap(side=>{
      const stack=frames.map((frame,i)=>({frame,id:i+1})).filter(({frame})=>
        frame!==main&&!frame.insetOf&&frame.h<main.h&&frame.y>=main.y-.015&&
        frame.y+frame.h<=main.y+main.h+.015&&figureGutter(main,frame,frames)?.exit===side
      ).sort((a,b)=>a.frame.y-b.frame.y);
      if(stack.length<2||!stack.some(({id})=>figure.over.includes(id)))return [];
      if(stack.some(({frame},i)=>i&&stack[i-1].frame.y+stack[i-1].frame.h>frame.y+.001))return [];
      const panels=stack.map(({id})=>'P'+id).join('、');
      const left=side==='left';
      const body=/肩|胴|上半身|腕|袖|手首/.test(figure.placement||'')
        ?'指定した体の輪郭の途中に小コマの境界を通す。小道具がある場合は握りや接点を保ち、小道具だけが越えて身体が枠内に収まる構図を避ける。':'';
      return ['P'+figure.panel+'は'+(left?'右':'左')+'の縦長一枚。その'+(left?'左':'右')+'に上から'+panels+'を縦に積む。小コマの横線は縦長の絵に延ばさず、最下段も同じ列幅。'+body+'\n'];
    });
  }))].join('');
}

export function pageCompositionRendering(plan,{compact=false}={}) {
  const c=plan.composition;
  if(!c)return '';
  const pageLock=compact
    ? `非印字。全体で${(c.foregrounds?.length||0)>1?'指定前景を前後順に置き主動作一つ':'主役/主動作一つ'}と小コマの大小差・読順・台詞を整理。座標は空間の目安。コマ数/順/大小差/Camera/物語/可読性を保ち境界と輪郭を自然に調整。大きな前景を各矩形に縮めない。`
    : `Production metadata, NEVER printed. Draw the PAGE AS A WHOLE: ${(c.foregrounds?.length||0)>1?'the authored foreground figures in depth order, one clear focal action':'one dominant character/action'}, smaller story beats, clear reading path and lettering. Coordinates guide space allocation; adapt boundaries and silhouette naturally while preserving panel count, order, visual hierarchy, camera, story and legibility. Never shrink the dominant figure to make every rectangle an isolated box.`;
  // Each authored field is rendered in its own execution block below. Repeating
  // the entire JSON here wastes the image API budget and competes with the prose.
  return `AUTHORED PAGE COMPOSITION: layout=${c.layout}; hero scenes=${c.heroPanels.map(p=>`P${p}`).join(', ')||'none'}. Story emphasis: ${c.reason}${c.restraintReason?` Restraint: ${c.restraintReason}`:''}. ${pageLock}\n`
    +foregroundColumnNotes(c)
    +(c.bleed.length?`FULL BLEED RULE: 指定辺の絵を実際の画布端まで連続させ、白余白と外枠線を除く。他の辺の余白は保持。内部の読順と区切りは明確にし、主役の輪郭に合わせ境界を調整。顔・必要な手/道具・台詞・題字は安全域で読めるようにし、背景や非重要の輪郭は端へ続けてよい。Footer credits may overlay artwork or remain hidden/clipped; 絵を縮める理由にしない。Title/footer zonesは文字の安全域で、コマ境界ではない。top/bottom artworkは文字の背後まで連続。No full-width blank band. ページ全体の拡大・裁切りは禁止。\n`: '')
    +c.bleed.map(b=>`FULL BLEED P${b.panel}: on ${b.edges.join(', ')} ONLY; apply the shared rule.\n`).join('')
    +(c.frames||[]).flatMap((f,i)=>[
      ...(f.corners?[renderSlantedFrame(f,i+1,compact)]:[]),
      ...(f.insetOf?[renderInset(f,i+1,c.frames[f.insetOf-1],c.foregrounds?.some(figure=>figure.panel===f.insetOf&&figure.over.includes(i+1)))]:[]),
      ...Object.entries(f.borders||{}).map(([edge,kind])=>renderExpressiveBorder(i+1,edge,kind)),
    ]).join('\n');
}

function renderSlantedFrame(frame,panel,compact) {
  const vertices=JSON.stringify(polygon(frame).map(point=>point.map(n=>Number(n.toFixed(4)))));
  return compact
    ? `SLANTED FRAME P${panel}: 漫画領域の左上/右上/右下/左下=${vertices}。斜辺が見える角度と隣の溝、枠内の指定Cameraを保持。`
    : `SLANTED FRAME P${panel}: follow the four comic-area vertices (top-left, top-right, bottom-right, bottom-left): ${vertices}. Keep the visibly diagonal sides and adjoining gutter; preserve the authored camera inside the frame.`;
}

export function renderExpressiveBorder(panel,edge,kind) {
  if(kind==='curved')return `CURVED BORDER P${panel}: ${edge}. Bend this frame edge with a visible arc while keeping its endpoints and reading path. Adjacent scenes stay separate.`;
  return `OPEN BORDER P${panel}: ${edge}. Leave this edge unruled. Use negative space, a change of value or an artwork silhouette to keep the story beat distinct. Keep any adjacent scene and its lettering readable. This does not imply full bleed.`;
}

function renderInset(frame, number, parent, hasIncomingFigure) {
  const [horizontal,vertical,shape]=insetProfile(frame,parent);
  const border=hasIncomingFigure
    ? 'Keep the inset distinct. Use the bounds as a starting position and place its receiving edge through the authored body silhouette, behind the body. Draw the visible border segments outside that silhouette.'
    : 'Keep its border and distinct story beat.';
  return `INSET P${number} within P${frame.insetOf}: place a ${shape} inset at the ${vertical} ${horizontal} of its parent; comic-area bounds ${JSON.stringify([frame.x,frame.y,frame.w,frame.h])}. Keep its own Camera. ${border} Read it immediately after the parent. Protect the faces, essential action and lettering in both scenes.`;
}

export function pageCompositionForeground(plan,source) {
  if(!plan.composition)return '';
  const rects=pageCompositionRects(plan);
  const dominant=(plan.composition.foregrounds||[]).map((f,i)=>{
    const placement=figurePlacement(f,source.panels[f.panel-1].camera);
    // Inside a parent there is only the inset border, not two adjacent frames.
    if(f.over.length===1 && rects[f.over[0]-1]?.insetOf===f.panel){
      // Crop wording may itself say "枠をまたぐ". Extract anatomy from the script.
      const into=f.over[0], overlap=insetBodyOverlap(f.placement||'',into);
      if(overlap){
        const camera=source.panels[f.panel-1].camera||'';
        const roll=camera.match(/(?:\d+(?:\.\d+)?度\s*ダッチ|ダッチ(?:アングル)?\s*\d+(?:\.\d+)?度)/u);
        const tilt=roll?'P'+f.panel+'の'+roll[0]+'は枠とは独立に、人物と背景の地面・垂直線を同じ角度で傾ける。':'';
        return `PAGE DOMINANT FIGURE F${i+1}: ${f.character}, source=P${f.panel}, overlapping P${into}. ${overlap} ${placement} P${f.panel}の人物を最前面に一度だけ大きく置く。P${into}は奥の一部が人物に隠れた小窓。身体と小窓の間に背景の隙間を作らず、遮られた枠線だけを消す。元の画角・姿勢・SOURCE MEDIUM ${source.panels[f.panel-1].style||'reference style'}を保つ。${tilt}小窓の人物・道具・台詞は見える側に置く。`;
      }
    }
    const routes=f.over.flatMap(into=>{
      const from=rects[f.panel-1],target=rects[into-1];
      if(f.over.length===1 && !from.insetOf && !target.insetOf){
        const seam=sharedFrameEdge(from,target);
        const entry=seam && breakoutEdge(target,from);
        const mass=entry && bodyOverlap(figureCue(f.placement),into,entry);
        if(mass)return [`P${f.panel}.${seam.edge} → P${into}.${entry}。${mass}`];
      }
      const crossing=figureGutter(from,target,rects);
      if (crossing && f.over.length===1) {
        const mass=bodyOverlap(figureCue(f.placement),into,crossing.entry);
        if(mass)return [`P${f.panel}.${crossing.exit} → P${into}.${crossing.entry}（紙面の${crossing.location}）。${mass}`];
      }
      return crossing ? [`P${f.panel}.${crossing.exit} → P${into}.${crossing.entry}（紙面の${crossing.location}）`] : [];
    });
    if (routes.length) return `PAGE DOMINANT FIGURE F${i+1}: ${f.character}, source=P${f.panel}, overlapping ${f.over.map(n=>`P${n}`).join(', ')}. ${routes.join('、').replace(/。$/u,'')}。最初にページの手前に、枠で切らない大きな一人を置く。${placement} 指定した身体の幅の一部を隣の絵に入れ、残りを元コマに置く。髪先・指先だけで半身や胴の越境を代用しない。指定部位は両枠線と白溝を隠し、奥にあるコマの空いた絵の中にもはっきり続く。輪郭の外から枠線を再開。小コマはその背後に置く。元のCamera・姿勢・道具・SOURCE MEDIUM ${source.panels[f.panel-1].style||'reference style'}を保ち、別時点の人物や道具とは接触させない。小コマ自身の人物・動作・台詞は空いた側に残す。前景の台詞は元場面の一回だけ。`;
    return `PAGE DOMINANT FIGURE F${i+1}: ${f.character}, source=P${f.panel}, overlapping ${f.over.map(n=>`P${n}`).join(', ')}. ${placement} 指定部位の輪郭は枠と溝を越え、奥にあるコマの空いた絵の中にもはっきり続く。全身や半身の見せ場を髪先や指先だけの越境に縮めず、元のCameraで人物全体の位置と遠近を決める。共有辺のすぐ内外で、同じ部位の輪郭と向きを一本ずつたどれるように描く。腰から膝・靴へ続くなら、その脚の輪郭を元コマ内から溝の先へつなげる。机・道具・衣装の遮蔽は、辺をまたぐ輪郭を隠さない配置にする。重なりは紙面上の前後関係として描き、奥の別場面の人や物との指差し・接触・受け渡しは作らない。ページの主役となる大きな一続きの身体を最初に配置し、周囲に小コマと台詞を収める。元場面のCamera・姿勢・道具とSOURCE MEDIUM ${source.panels[f.panel-1].style||'reference style'}を保持。身体と表情を大きく見せ、小コマと明確な大小差を作る。越える脚も元の同じ身体の左右二本に含め、受け側で別の脚・靴を描き足さない。局所ブラーは動く部位に沿う流れで示し、離れた位置に靴の形をもう一つ置かない。枠線と溝は身体の背後で止め、その先で再開。越境部分もP${f.panel}の身体で、受入場面の新たな人物ではない。脚本上の別時点の再登場は独立した場面として残す。小コマの動作・顔・必要な道具・吹き出しを読めるように保つ。前景の台詞は元場面の発話一回だけ。境界や重なり量は自然に調整してよく、大きく一続きの人物と読みやすい物語を優先する。`;
  });
  const layerOrder=dominant.length>1?'FOREGROUND LAYER ORDER: F1 is nearest, then F2 and later figures. Keep each figure one connected body owned by its own scene and Camera. If layers overlap, retain distinct silhouettes, contacts and dialogue; do not imply a new encounter between different moments.':'';
  const insetStaging=(plan.composition.foregrounds||[]).flatMap(f=>f.over
    .filter(panel=>rects[panel-1]?.insetOf===f.panel)
    .map(panel=>`PAGE FIGURE OVER INSET P${panel}: P${f.panel}の元の画角で、越える指定部位の輪郭を先に置き、差し込みの内側まで一続きに見せる。腕や道具だけを伸ばして他の指定部位を枠内に戻さない。指定部位の両側に差し込みの内外が見える位置まで、身体の画面配置か受け側の一辺を調整する。身体の長さや元のCameraは保つ。その一辺の枠線と白溝は輪郭の背後に隠し、輪郭の両側に続く線の端を見せる。差し込み自身の画角、読順、顔・道具・文字は空いている側で保持。`));
  return [layerOrder,...dominant,...insetStaging,...plan.composition.breakouts.map((b,i)=>{
    const a=rects[b.panel-1],t=rects[b.into-1],{edge,points}=sharedFrameEdge(a,t);
    const seam=a.corners||t.corners?`segment ${JSON.stringify(points[0])} to ${JSON.stringify(points[1])}`:['left','right'].includes(edge)
      ?`x=${edge==='left'?a.x:a.x+a.w}, y=${Math.max(a.y,t.y)}..${Math.min(a.y+a.h,t.y+t.h)}`
      :`y=${edge==='top'?a.y:a.y+a.h}, x=${Math.max(a.x,t.x)}..${Math.min(a.x+a.w,t.x+t.w)}`;
    const contact = b.contact && breakoutTiming(b,source.panels[b.into-1]?.text)==='same_action';
    const staging = contact
      ? 'Place the action endpoint within natural reach near the shared edge, then position the source body and joints.'
      : 'Keep the source pose. Let the frame pass behind its silhouette. No target, pointing or interaction with the other scene is implied.';
    return `PAGE FOREGROUND F${dominant.length+i+1}: ${b.part}, owned by P${b.panel}, extends into P${b.into} across P${b.panel}.${edge} (${seam} in comic-area coordinates). Draw this actor as ONE physical body with ONE head across the crossing. ${staging} Place the whole body near the shared edge before drawing the crossing. Set the joint positions in the source camera, including shoulder, elbow and wrist for a crossing arm. A large near hand comes from camera depth and foreshortening. Keep natural limb lengths as the body or boundary moves. Show the named part beyond the edge; hide BOTH frame line and gutter under its outline and resume them beyond it. SOURCE MEDIUM: ${source.panels[b.panel-1].style||'source/reference style'}; retain source Camera and pose on the foreground layer. The receiving-panel Camera and medium do not reproject or redraw F${dominant.length+i+1}. Keep the receiving scene’s own action and Camera. Use one frame for that scene: the crossing is a layer, with no separate border or shot. Aim only into the named receiving frame, keeping any other inset distinct.${contact?' Have the single crossing body perform the action once.':''} Keep other actors, props and text readable. A later appearance stays visibly separate in time and space.`;
  })].filter(Boolean).join('\n');
}

export function requiredMotionBlurChecks(plan) {
  return (plan.panels ?? []).flatMap(({action,camera,directionalBlur}, index) => {
    const authored = [directionalBlur,readDirectionalBlurIntent(action),readDirectionalBlurIntent(camera)]
      .find(intent => intent !== undefined);
    return authored ? [{id:`motion-blur:P${index + 1}`,panel:index + 1,authored}] : [];
  });
}

export function requiredCompositionChecks(plan) {
  const c=plan.composition;
  const motionBlur = requiredMotionBlurChecks(plan);
  if(!c)return motionBlur;
  return [...c.heroPanels.map(panel=>({id:`hero:P${panel}`,panel})),
    ...(c.foregrounds||[]).map(f=>({id:`foreground:P${f.panel}`,panel:f.panel})),
    ...c.breakouts.map(b=>{
      const receiving=plan.panels?.[b.into-1];
      const requiresFingertips=Boolean(b.contact && contactPartKind(b.part)==='hand'
        && breakoutTiming(b,receiving?.text??receiving?.action)==='same_action' && requestsAllFingers(b,plan.panels));
      return {id:`breakout:P${b.panel}`,panel:b.panel,...(requiresFingertips?{requiresFingertips:true}:{})};
    }),
    ...(c.frames||[]).flatMap((f,i)=>[
      ...(f.corners?[{id:`slant:P${i+1}`,panel:i+1}]:[]),
      ...(f.insetOf?[{id:`inset:P${i+1}`,panel:i+1}]:[]),
      ...Object.keys(f.borders||{}).map(edge=>({id:`border:P${i+1}:${edge}`,panel:i+1})),
    ]),
    ...c.bleed.flatMap(b=>b.edges.map(edge=>({id:`bleed:P${b.panel}:${edge}`,panel:b.panel}))),...motionBlur];
}

const HAND_DIGITS = ['thumb','index','middle','ring','little'];

function observesFiveFingertips(fingertips) {
  if (!Array.isArray(fingertips) || fingertips.length !== HAND_DIGITS.length) return false;
  const digits = new Set();
  const contours = new Set();
  const positions = [];
  for (const tip of fingertips) {
    const {digit,position,contour}=tip??{};
    if (!HAND_DIGITS.includes(digit) || !Array.isArray(position) || position.length!==2
      || !position.every(value=>Number.isFinite(value)&&value>=0&&value<=1)
      || typeof contour!=='string' || contour.trim().length<6) return false;
    if (positions.some(([x,y])=>Math.hypot(position[0]-x,position[1]-y)<.005)) return false;
    digits.add(digit);
    contours.add(contour.trim());
    positions.push(position);
  }
  return digits.size===HAND_DIGITS.length && contours.size===HAND_DIGITS.length;
}

export function observesMissingNamedBreakout(value) {
  if(typeof value!=='string')return false;
  const staysInside=/(?:枠線?|コマ)(?:の)?内(?:側|部)?(?:に|で[^。！？、\n]{1,12}(?:は|が))(?:(?:完全|全体)に|すべて|全て)?(?:収ま|とどま|留ま)|(?:枠線?|境界線?|白溝)(?:の)?手前で(?:止ま|終わ|途切)/u;
  const crossingAbsent=/(?:枠越え|コマ越え|越境(?:表現)?|枠線跨ぎ)(?:（[^）]{1,16}）)?(?:(?:が|は)(?:まったく|全く)?(?:描かれ(?:ず|ていない|ておらず)|見られ(?:ず|ない)|発生してい(?:ない|なく)|行われ(?:ず|ていない|ておらず)|ない)|せず|し(?:ない|て(?:いない|いなく|おらず)))/u;
  const stayedBehindBorder=/P[1-9]\d*への?越境(?:が|は)?(?:せず|しない|していない|描かれていない)|(?:枠線|枠|境界線|境界|白溝)を(?:越え|超え)(?:ず|ない|て(?:いない|いなく|おらず))|(?:枠線|境界線|白溝)(?:と白溝)?によって(?:完全に)?遮断され/u;
  const confirmsCrossing=/(?:腕|手|指|肩|脚|足|身体|輪郭)(?:は|が)[^。！？、\n]{0,14}(?:枠線?|境界線?|白溝)を(?:越え|超え)て[^。！？、\n]{0,14}(?:いる|伸び|続|入り)/u;
  return !confirmsCrossing.test(value)&&staysInside.test(value)&&(crossingAbsent.test(value)||stayedBehindBorder.test(value));
}

export function observesClearUnblurredContour(observation) {
  return /シャープ|鮮明|くっきり|硬い輪郭|単線|(?:効果線|速度線|スピード線)(?:だけ|のみ|[^。！？\n]{0,14}が描かれているが[^。！？\n]{0,16}輪郭)|crisp|sharp|hard edge|speed (?:lines|streaks) only/iu.test(observation);
}

export function inspectCompositionChecks(review, plan) {
  const required=requiredCompositionChecks(plan);
  if(!required.length)return {status:'not_requested',checks:[]};
  const checks=required.map(expected=>{
    const matches=(Array.isArray(review?.compositionChecks)?review.compositionChecks:[]).filter(c=>c?.id===expected.id);
    const c=matches[0];
    const observedFrame=review?.observedFrames?.[expected.panel-1];
    const borderEdge=expected.id.startsWith('border:')?expected.id.split(':')[2]:null;
    // The earlier strict response schema had no appearance field. Some actual
    // responses put its explicit value at the start of the observation instead.
    const reportedAppearance=c?.appearance??(typeof c?.observed==='string'?c.observed.match(/^\s*appearance\s*[=:]\s*(curved|open|ruled|uncertain)\b/i)?.[1]?.toLowerCase():null);
    // Legacy responses also describe the visible opening in both the frame
    // inventory and the specific check. Neither the plan nor a lone pass is evidence.
    const appearance=reportedAppearance??(borderEdge&&observedOpenSide(observedFrame?.edgeEvidence,borderEdge)&&observedOpenSide(c?.observed,borderEdge)?'open':null);
    const shapeObserved=expected.id.startsWith('slant:')
      ?validCorners(observedFrame?.corners,OBSERVED_CORNER_TOLERANCE)&&hasSlantedSide(observedFrame.corners)
      :expected.id.startsWith('inset:')?observedFrame?.insetOf===plan.composition.frames[expected.panel-1].insetOf
        :borderEdge?appearance===plan.composition.frames[expected.panel-1].borders[borderEdge]
          &&typeof observedFrame?.edgeEvidence==='string'&&observedFrame.edgeEvidence.trim().length>=8:true;
    const fingertipsObserved=!expected.requiresFingertips||observesFiveFingertips(c?.fingertips);
    const breakoutLocated=!expected.id.startsWith('breakout:')||
      /(?:枠線|枠を(?:越|また)|(?:上|下|左|右)辺|境目|境界|溝|frame edge|gutter|border)/iu.test(c?.observed??'');
    const blurObserved=!expected.authored||(/にじ[むみ]|滲[むみ]|色(?:が|の)流れ|墨(?:が|の)流れ|引きず|やわらかく伸|ぼけ|smear|streak/iu.test(c?.observed??'')
      && !/(?:にじみ|滲み|流れ|ぼけ)(?:が|は)?(?:ない|なく|見えない)|速度線(?:だけ|のみ)|\b(?:no|without)\s+(?:smear|blur)/iu.test(c?.observed??''));
    const completelyMissingBreakout = expected.id.startsWith('breakout:') && c?.status==='fail'
      && c.materialImpact==='minor_variation' && observesMissingNamedBreakout(c.observed)
      && /(?:枠線|白溝|境界線)(?:は|が|も)[^。！？、\n]{0,18}(?:途切れ(?:ず|ていない)|連続して|閉じて(?:いる|おり)|遮られていない)|(?:用紙|紙|小道具)(?:だけ|のみ)[^。！？、\n]{0,22}(?:越境|越え|またぐ)/u.test(c.observed);
    const completelyMissingBlur = expected.authored && c?.status==='fail' && c.materialImpact==='minor_variation'
      && /(?:モーションブラー|方向ブラー|にじみ|滲み)[^。！？、\n]{0,14}(?:な[いく]|見えない|見られない|欠け|描かれていない)|\b(?:no|without)\s+(?:directional )?(?:smear|motion blur)/iu.test(c.observed)
      && observesClearUnblurredContour(c.observed);
    const missingAuthoredEffect=Boolean(completelyMissingBreakout||completelyMissingBlur);
    return {...expected,status:matches.length===1&&['pass','fail'].includes(c.status)&&typeof c.observed==='string'&&c.observed.trim().length>=8
      &&(c.status!=='pass'||(shapeObserved&&fingertipsObserved&&breakoutLocated&&blurObserved))?c.status:'uncertain',observed:c?.observed||'',
      materialImpact:missingAuthoredEffect?'material':c?.materialImpact,
      impactReason:completelyMissingBreakout?'指定部位が元の枠内に収まり、境界線が途切れないため、連続した枠越えが描かれていない。'
        :completelyMissingBlur?'指定部位の輪郭に方向を示すにじみや色の流れが見られない。':c?.impactReason};
  });
  return {status:checks.some(c=>c.status==='fail')?'fail':checks.every(c=>c.status==='pass')?'pass':'uncertain',checks};
}

// A foreground fragment remains in the blind body census. Only a grounded,
// visibly continuous link exempts it from this small scene's local cast/style.
export function observedForegroundBodies(review,plan,panel) {
  const result=new Map(),records=review?.evidence?.filter(e=>e?.panel===panel)||[];
  if(records.length!==1)return result;
  const target=records[0],text=v=>typeof v==='string'&&v.trim().length>=8;
  const supported=(features,body)=>Array.isArray(features)&&new Set(features).size>=2&&features.every(f=>body?.features?.includes(f));
  for(const d of target.body_dispositions||[]) {
    if(d.kind!=='foreground'||!text(d.evidence)||result.has(d.body_id))continue;
    const foreground=plan.composition?.foregrounds?.find(f=>f.panel===d.source_panel&&f.panel!==panel);
    const breakout=plan.composition?.breakouts?.find(b=>b.panel===d.source_panel&&b.panel!==panel);
    const sourceNames=plan.expectedCast?.find(entry=>entry.panel===d.source_panel)?.names||[];
    const character=breakout&&[...sourceNames].sort((a,b)=>b.length-a.length).find(name=>breakout.part.includes(name));
    const f=foreground||(character?{panel:breakout.panel,character,over:[breakout.into]}:null);
    const checks=(review.compositionChecks||[]).filter(c=>c.id===`${foreground?'foreground':'breakout'}:P${d.source_panel}`);
    const sources=(review.evidence||[]).filter(e=>e.panel===d.source_panel),source=sources[0];
    const bodies=(target.physical_bodies||[]).filter(b=>b.id===d.body_id);
    const owners=(source?.physical_bodies||[]).filter(b=>b.id===d.source_body_id);
    const identities=(source?.cast_instances||[]).filter(a=>a.name===f?.character&&a.status==='ok');
    const binding=identities.length===1?identities[0].instances?.find(b=>b.body_id===d.source_body_id):null;
    const coherentShift=checks[0]?.status==='fail'&&checks[0]?.materialImpact==='minor_variation'&&text(checks[0]?.impactReason);
    if(!f||checks.length!==1||!(checks[0].status==='pass'||coherentShift)||!text(checks[0].observed)||sources.length!==1||bodies.length!==1||owners.length!==1
      ||!supported(d.observed_features,bodies[0])||!supported(binding?.matched_features,owners[0])
      ||(target.body_dispositions||[]).filter(entry=>entry.body_id===d.body_id).length!==1
      ||target.cast_instances?.some(a=>a.instances?.some(b=>b.body_id===d.body_id)))continue;
    result.set(d.body_id,f);
  }
  return result;
}

export function pageCompositionReview(plan) {
  if(!plan.composition)return '';
  const sceneContinuity = 'SCENE IDENTITY BEFORE FOREGROUND COMPLIANCE: A scripted reappearance in a later panel is its own scene, including a naturally cropped head or shoulder. Do not attach that later actor to the preceding dominant figure merely because the same character was requested to overlap that panel. First trace the actual dominant silhouette across the page. A coherent figure crossing a different neighboring edge/body part is minor_variation when story, dialogue and hierarchy remain readable; a separate scripted reaction is not a severed body. Report a disconnected-body defect only for a visibly detached or duplicated anatomical fragment of the SAME scene/body, with its incompatible contours located. An unconfirmed intended connection is uncertain, never evidence of physical damage. The local CAST COUNT check compares grounded physical counts only; another category\'s defect label cannot turn one observed actor into a missing or duplicate actor.';
  const contactChecks=(plan.composition.breakouts||[]).filter(b=>b.contact&&breakoutTiming(b,plan.panels?.[b.into-1]?.action)==='same_action')
    .map(b=>{
      const hand=contactPartKind(b.part)==='hand'
        ? ` Trace the single cuff, wrist and palm across the seam. Trace both outer contours. A second wrist, a separate spike emerging at the shared border, or an abrupt pinch at the wrist that breaks the sleeve-to-hand anatomy fails. Point to the discontinuity and distinguish it from ordinary cuff folds, perspective and shadows. ${requestsAllFingers(b,plan.panels)?'The author requests the crossing hand in front of the contact surface, with a readable thumb and four fingertips. Identify the foreground contour. On this breakout check fill fingertips from actual pixels: {digit: thumb|index|middle|ring|little, position:[x,y] in the receiving panel, contour: a distinct visible boundary at that tip}. Include only tips with independent visible endpoints. A knuckle, a crease, a nail without a separate tip contour and a finger hidden under another do not supply another endpoint. Use null if locations cannot be observed. Fail a visibly reversed overlap or visible masking that defeats the author’s complete-hand request.':''}`
        : '';
      return `breakout:P${b.panel} → P${b.into}: Trace ${b.part} from its source to what its tip actually touches. Locate ${b.contact} independently. If a separate hand or foot makes the scripted contact, describe both locations and the effect on the action. A natural shift in position is fine. If either is hidden report uncertain.${hand}`;
    });
  const separateCuts=plan.composition.breakouts?.length||plan.composition.foregrounds?.length
    ? 'INDEPENDENT CUTS: For each foreground or breakout, locate the source silhouette in front of the receiving scene and identify a separate camera cut behind it. Trace the connected crossing first. Then sweep the remaining receiving frame and its edges for a second, unconnected rendering of the same part. A connected crossing can coexist with a detached duplicate. Record their distinct locations, preserve the connected crossing, and flag the separate duplicate only when no plausible owner or occlusion is visible. Unless that crossing has an authored contact listed above, fail it if physical contact, a gesture completed across the gutter, or scenery drawn as one continuous shot joins the scenes. Include misleading tangencies that read as impact or contact with the receiving cast or their props. Cite the visible contact cue, action or aligned background structure. Allow legible foreground occlusion and recurrence of the same setting across separate cuts.'
    : '';
  return [sceneContinuity,...contactChecks,separateCuts,pageCompositionReviewContract(plan),pageCompositionBorderReview(plan)].filter(Boolean).join('\n');
}

function pageCompositionBorderReview(plan) {
  if(!plan.composition?.frames?.some(frame=>Object.keys(frame.borders||{}).length))return '';
  return 'OPEN/CURVED BORDERS: For each border:Pn:side check, report appearance (open|curved|ruled|uncertain) for that specific side and describe what is visible in observed. Record the frame separation in edgeEvidence: an ink arc, open paper, a change of value or a silhouette. An unruled edge does not remove its scene. Pass only when that side visibly uses its authored treatment. Small differences in curvature and opening length are minor. Report material harm only if it merges scenes, obscures action or disrupts reading order.';
}

function pageCompositionReviewContract(plan) {
  return `${pageCompositionRendering(plan)}\nThese authored effects are REQUIRED; optional-effect waivers do not apply. Return compositionChecks with one {id,status:pass|fail|uncertain,observed:concrete Japanese visual evidence,materialImpact:material|minor_variation|none|uncertain,impactReason:concrete visible effect on readability/story or creative hierarchy} for EACH of ${JSON.stringify(requiredCompositionChecks(plan))}. Observe actual artwork, not this metadata. Judge the whole page before local details: readable story, strong large/small contrast, one coherent dominant body. For each target identify the named body part inside that specific scene. A hand at another border or hair alone cannot establish a requested torso crossing. Accept natural variations that preserve the intended impact. Foreground checks need a visibly dominant connected figure spanning the intended group of small frames; a small character contained in one box fails. When the plan calls for a broad overlap, look for a substantial connected body contour inside the receiving artwork beyond the gutter, such as a planted knee and shoe, rather than a tip barely covering the border. Trace the same visible outer contour immediately on both sides of each planned crossing. A receiving fragment that starts under a table, at a separate position, or below an uninterrupted strip of gutter without a visible matching source contour does not establish continuity. Identify the two endpoints and the visible gap. Allow natural occlusion away from the crossing. Count each solid limb once across the source and receiving panels as one body. A separate additional foot or leg attached to the same source body is a material anatomy defect. Distinguish directional blur with no second solid limb from a duplicate limb. Compare the requested visual hierarchy to the actual composition. Natural shifts in silhouette or overlap amount are allowed. Never demand exact coordinates or overlap percentages. Hero checks need the character/action's visible size and contrast with smaller neighboring frames, not merely a large empty background. Breakout checks need a visible connected silhouette crossing the assigned internal edge: describe which of the authored parts actually cross and which remain inside. A hair tip or one raised hand does not satisfy an authored whole head/shoulder crossing; assess the requested extent, never infer hidden connections. The crossing keeps its source panel's medium and body owner. A silhouette alone is sufficient. Do not require an object or pointing gesture in the receiving frame. Check for a visibly overlong limb or a reversed wrist against the source pose and perspective; allow coherent foreshortening and natural occlusion. For required breakouts and page foregrounds, locate any frame line or gutter visibly drawn over the crossing anatomy or clothing. Pass only if the covered line and gutter disappear behind the body and resume outside its contour. Describe the actual intersection and its impact; distinguish the panel edge from seams, hatching and ordinary crops. Slant checks need a visible diagonal FRAME edge distinct from an in-panel perspective line. Inset checks need an independently visible bordered small story beat inside the parent, read directly after it, with separate intact story and lettering; report the observed parent number. Treat natural shifts in angle, size and placement as minor when both scenes and their order read cleanly. Bleed checks need artwork reaching that actual canvas edge without white margin/outer frame, including through any title/footer zone on the specified edge. Authorized bleed is NOT an accidental page crop; missing faces, essential props, dialogue or a required title still fail their own checks; footer visibility follows the allowed overlap/occlusion policy. Report effect compliance separately from material impact. A missing required effect is repairable when concrete visual evidence warrants materialImpact=material. When the named part visibly stays inside its sender and the assigned shared edge is uninterrupted, a completely missing authored breakout is a material staging omission even if the two individual scenes still read. For an authored named body part crossing into its own inset, complete separation of the body and a continuously visible receiving border is a material omission of that action staging, even if both scenes remain legible. Record the visible gap and uninterrupted edge in the source and inset breakout observations. If a coherent version of the requested crossing is visible along a slightly different edge or amount, preserve it. Harmless margin/bleed differences, a natural change of crossing body part or edge, and coherent overlap shifts remain minor_variation while their compliance status stays honest; do not fabricate harm from metadata or demand another paid edit. Optional unrequested effects may be absent without failure. Do not infer compliance from a layout ID.`;
}


export const EXPERIMENTAL_LAYOUTS = Object.freeze({
  strips:{label:'横長コマを縦に並べる',description:'Full-width horizontal strips; count rows.'},
  two_columns:{label:'左右2列の段組み',description:'Rows of two panels, right first; an odd final panel is full-width.'},
  hero_top:{label:'上に大きな横長の見せ場',description:'Panel1 is full-width, 38% height; remaining panels use two-column rows in the lower62%.'},
  hero_bottom:{label:'下に大きな横長の見せ場',description:'Last panel is full-width, 38% height; preceding panels use two-column rows in the upper62%.'},
  mixed_rows:{label:'横長と左右分割を混ぜる',description:'Rows are [panels in row, fraction of comic area height], fixed: count5=[[2,0.26],[1,0.42],[2,0.32]],6=[[2,0.20],[1,0.30],[2,0.23],[1,0.27]],7=[[1,0.18],[2,0.20],[1,0.22],[2,0.20],[1,0.20]],8=[[2,0.15],[1,0.25],[2,0.20],[1,0.25],[2,0.15]].'},
  tall_right_top:{label:'上段に縦長の見せ場',description:'Panel1 spans the upper52% on the right, panels2/3 stacked on its left; remaining panels form two-column rows below.'},
  tall_right_bottom:{label:'下段に縦長の見せ場',description:'Opening panels form two-column rows in the upper48%; final3 panels are a tall right panel followed by two stacked left panels.'},
  tall_right_middle:{label:'中段に縦長の見せ場',description:'For count5..7 only: top pair height0.23, middle tall right panel3 beside left panels4/5. Middle height: count5=0.77, count6/7=0.52; count6 has a bottom wide panel height0.25, count7 a bottom pair height0.25.'},
});

export function experimentalLayoutOptions(count) {
  if(!Number.isInteger(count)||count<1||count>8) fail('ページのコマ数は1〜8です。');
  if(count<=3) return [{id:'vertical_page',label:count===1?'A4縦の大コマ':`縦${count}コマ`,description:`${count} full-width panels in top-to-bottom reading order, within one A4 portrait page.`}];
  return Object.entries(EXPERIMENTAL_LAYOUTS).filter(([id])=>
    id!=='strips'
    &&(id!=='tall_right_middle'||[5,6,7].includes(count))).map(([id,option])=>({id,...option}));
}
// Reading order is explicit: right-to-left within each row, then downward.
// Tall right-hand panels are read before the two stacked left-hand panels.
export function experimentalLayout(count, layout=[4,8].includes(count)?'two_columns':'tall_right_middle') {
  if(!experimentalLayoutOptions(count).some(option=>option.id===layout)) fail('コマ数に対応する配置を選んでください。');
  const r = (x,y,w,h) => ({x,y,w,h});
  if(layout==='vertical_page') return Array.from({length:count},(_,i)=>r(0,i/count,1,1/count));
  const pairRows=(n,y,height)=>{
    const rows=Math.ceil(n/2),h=height/rows;
    return Array.from({length:rows},(_,row)=>n-row*2===1?[r(0,y+row*h,1,h)]:[r(.5,y+row*h,.5,h),r(0,y+row*h,.5,h)]).flat();
  };
  if(layout==='strips') return Array.from({length:count},(_,i)=>r(0,i/count,1,1/count));
  if(layout==='two_columns') return pairRows(count,0,1);
  if(layout==='hero_top') return [r(0,0,1,.38),...pairRows(count-1,.38,.62)];
  if(layout==='hero_bottom') return [...pairRows(count-1,0,.62),r(0,.62,1,.38)];
  if(layout==='tall_right_top') return [r(.5,0,.5,.52),r(0,0,.5,.26),r(0,.26,.5,.26),...pairRows(count-3,.52,.48)];
  if(layout==='tall_right_bottom') return [...pairRows(count-3,0,.48),r(.5,.48,.5,.52),r(0,.48,.5,.26),r(0,.74,.5,.26)];
  if(layout==='mixed_rows') {
    const patterns={4:[[1,.2],[1,.5],[2,.3]],5:[[2,.26],[1,.42],[2,.32]],6:[[2,.2],[1,.3],[2,.23],[1,.27]],7:[[1,.18],[2,.2],[1,.22],[2,.2],[1,.2]],8:[[2,.15],[1,.25],[2,.2],[1,.25],[2,.15]]};
    let y=0;
    return patterns[count].flatMap(([n,h])=>{const row=n===1?[r(0,y,1,h)]:[r(.5,y,.5,h),r(0,y,.5,h)];y+=h;return row;});
  }
  const top=.23, middle=count===5?.77:.52;
  const rects=[r(.5,0,.5,top),r(0,0,.5,top),r(.5,top,.5,middle),r(0,top,.5,middle/2),r(0,top+middle/2,.5,middle/2)];
  if(count===6) rects.push(r(0,.75,1,.25));
  if(count===7) rects.push(r(.5,.75,.5,.25),r(0,.75,.5,.25));
  return rects;
}


const BASE_SCENARIO_PAGE_COMPOSITION = `【ページ全体から設計する4〜8コマ】台詞を書く前に、一ページで最も大きく見せたい人物の表情・登場・動作と、小コマで伝える準備・発見・反応・オチを決める。通常入力でもページを支配する一人の大きな姿と小さな場面の明確な対比を設計する。人物が小さい均等な枠を並べ、最後に髪先だけを出す設計にしない。穏やかな笑顔や読書、食事の表情も大きな見せ場になる。大胆さを無関係な戦闘・事故・大げさな感情に置き換えない。元の物語、同一性、Camera、画風、台詞、読順を保持する。
単一ページの自由配置では、利用者が明示した枠を除き、格子状を禁止。幅だけ異なる水平段や全幅コマを挟む構成も格子状なので、斜め枠、段をまたぐ大コマ、差し込み、開放辺から台本に自然な形を選び、座標やcornersで表す。
【主役と小コマを同時に配置】見せ場の動作・表情と、その前後を読む流れに合わせて人物の大きな全身や半身を置く。横へ伸びる動作や複数人の関係は幅のある大コマ、上下の動作や立ち姿は縦長、溜めからの解放は中段や下段の大きな領域など、物語から形と位置を選ぶ。大コマの位置も小コマの並びも毎回同じ型へ固定しない。横長の見せ場でも小コマとの明確な面積差を取り、身体や表情を大胆に大きく描く。一人の大きな身体を複数の小コマや溝の手前へ重ねてよい。重なる相手は一コマに限定しない。小コマの重要な人物・道具・台詞を隠さず、大きな人物の身体を各小コマへ別々に描き足さない。見せ場の後に小コマでオチを回収してよい。見せ場を枠へ縮めて押し込まず、周囲の枠と台詞の空間を先に設計する。踏み込み・跳躍・ひねりが山場なら、重心の移動が見える全身か大きな半身を先に置く。身体全体の勢いを見せる枠越えには、胴・肩・腰・脚など動作を運ぶ輪郭を使い、手先だけの越境で代用しない。外周へ接する主役や背景にはタチキリを合わせ、絵を実際の画布端まで続ける。下部ウォーターマークは絵の上・一部隠れ・切れを許容し、人物を縮める理由にしない。タイトルと物語の文字は読める位置に保つ。
【前景人物の照合】foregrounds.characterと同じ正式名を元コマの状況欄でも動作の主語として明記。人物設定にない略称を地の文に使わない。台詞は原文を保つ。胴や肩の輪郭は伸ばさず、自然な姿の人物の背後に小コマの辺を通す。
【身体と枠線の交点】肩・胴を大きく出すなら、受ける小コマをその肩・胴が写る高さに置く。足元にしか接しない小コマなら踏み出す膝や足を選ぶ。点で示すbreakouts.atは両枠が接する区間の始点を0、終点を1とし、本文の通過位置に合わせる。別角度で同じ人の次の演技を見せるオチがある場合、越境先は本人がいない反応コマにする。受け手の状況とCameraにはその場面だけを書き、越える身体の演技は元のコマだけに書く。
【大胆な前景の置き方】placementと元コマのCameraは同じ撮影範囲にする。受け側のCameraで前景人物を別角度に撮り直したり、同じ身体に次の瞬間の動作やオチを演じさせない。次の場面で本人をもう一度描く必要があるときは、その場面とは別のコマへ越境する。越える部位と受け側の辺を一組ずつ決め、そこを背景にし、受け側の人物・台詞・道具は反対側に置く。踏み込み・乗り出し・飛び込みが山場なら、まず大ゴマの人物を紙面上で大きく置く。元のCameraで奥の頭や肩から手前の胴・膝・靴まで一つの姿として描き、姿勢に沿う辺から大きく出す。例えば頭と肩が上辺、手前へ踏み出す膝から靴が下辺を越え、隣の場面の空いた背景にまで重なる。左右の動きなら横へ使い、部位や辺の組合せは毎回選ぶ。髪先や指先を少し出すだけでは、全身の動きの見せ場を代用できない。複数のコマに重ねる場合はforegroundsのoverに対象をすべて入れ、placementに部位・越える辺・空ける背景を記す。重なる場面の顔・台詞・必要な道具は輪郭の外に置き、元コマの人物と道具の接触はその場面で完結させる。共有辺の内外で同じ輪郭が見える場所を先に確保する。例えば前脚なら腰から膝・靴へ向かう輪郭が元コマ内から途切れず枠をまたぐ。机や作業物がその経路を隠す場合は、元コマ内で接触を保てる範囲で台との画面上の位置を分けるか、元の演技と画角に合う別の部位・辺を選び、placementにその経路を書く。
【形式】Scenario:直後、最初のコマ見出しより前に PageComposition: の1行JSONを置く。特定の配置を基本形にしない。必須キーは layout（通常は"free"）、frames（各コマの{x,y,w,h}の配列）、reason（今回の山場と読順を支える理由）、heroPanels（大きく見せるコマ番号の配列）、foregrounds、breakouts、bleed。foregroundsの要素は{panel,character,over,placement}、breakoutsの要素は{panel,part,into}、bleedの要素は{panel,edges}。番号・座標は数値で記す。heroPanelsには山場のコマ番号を必ず入れ、foregroundsかbreakoutsの少なくとも一方を具体的な要素で満たす。状況・reasonに「はみ出す」と書くだけで両配列を[]にしてはいけない。使用しない側と不要なbleedだけを[]にする（原文の明示制約によるrestraintReasonがある場合を除く）。配置・コマ比率・見せ場番号・重なる先は今回の物語から設計する。
framesは漫画領域内の0〜1座標（x左、y上、w幅、h高さ）をコマ数だけ右→左、上→下の読順で指定する。主コマ同士の絵の領域は重ねない。斜め枠には任意のcorners:[[x,y],[x,y],[x,y],[x,y]]を足し、外接矩形の内側を0〜1として左上→右上→右下→左下の凸四角形を指定する。大ゴマの内側に独立した小コマを重ねる場合は、小コマのinsetOfに親コマの番号を指定し、親の枠内に四辺を収め、読順では親の直後に置く。複数の差し込みは右→左、上→下で並べる。差し込みの中へさらに差し込まない。差し込みの位置と縦横比は親コマの空きと小コマに映る形から選ぶ。左右・上中下を比較し、縦長・横長・正方形に近い枠を使い分ける。読順だけを理由に右側や右下の横長へ寄せない。親コマの顔、決めの動作、枠を越える身体、台詞を覆わず、明示された配置は保つ。人物の重なりはforegroundsで表す。縦長の大コマに小コマを沿わせる場合も、上下の広い大コマに小コマの段を組み合わせる場合も、場面の先後が自然に読める配置にする。細い溝・軽い斜辺・境界の自然な調整は描画時に許容し、数値一致は目的にしない。foregroundsの各要素は一人の連続した姿を表す。panelはその人物が演技する元コマ、characterは人物設定の正式名、overは重なる別コマ番号、placementは全身または大きな半身と受入余白を具体的に書く。元コマ内にも同じ身体を重ねて描く別の立ち絵ではない。元コマのCamera・描法・姿勢を一続きに保つ。受入コマのCamera・状況には、その場面自身の人物・行動だけを書く。送り元の身体がどう重なるかはplacementに一度だけ書く。前景の重なりを理由に同じ人物を新たな登場人物として列挙しない。別時点としてその人物が再登場する小コマは、その独立した動作を明記してよい。重なりの順は手前が元コマから続く身体、奥が受け側の枠線と絵。差し込みを受け側にする場合も、身体は枠線を手前から遮って差し込みの内側へ自然に続き、枠線は輪郭の外で再開する。前景に重なる情報は小コマ内の空きへ置く。
【別の構図】ページ大の前景より一つの動作の枠越えが物語に適する場合はforegroundsを[]にして、breakouts:[{"panel":番号,"part":"人物名と頭・肩・腕など","into":辺を共有する隣接コマ番号}]を用いる。framesは溝を除いた設計座標なので、隣接する辺は同じ座標にする（矩形では上コマのy+h=下コマのy、または左コマのx+w=右コマのx。斜め枠では共有する直線の区間をページ座標で一致させる）。実際の白い溝は描画時に加える。角だけで接するコマや離れたコマへbreakoutsを指定しない。複数の小コマに一続きの人物を重ねる演出はforegroundsのover配列で表す。胸→首→頭、肩→腕→手、腰→膝→足の接続を元の画角で決め、元の身体を共有辺の近くに配置する。受け渡しは同時の接触か次の時点の所持かを区別し、別の時点まで手足を伸ばさない。見せゴマでは、動きや表情が強く伝わる手・足・頭や一続きの姿が枠外にも読めるよう、どの部位を出すかと受け側の余白を決める。身体の向きと遠近は元コマのCameraに合わせる。直立した全身の肩を下辺から出すなど、身体と共有辺が逆の配置は不可。受入側に同じ人物の肩越しや別ポーズを足して越境に見せかけない。頭・肩の指定を髪先や手だけで代用しない。ただし絵として自然な接続・強い見せ場・読みやすさが成立すれば位置や越境量の微差は許容する。
既存配置も使える: ${JSON.stringify(Object.fromEntries(Object.entries(EXPERIMENTAL_LAYOUTS).filter(([id])=>id!=='strips')))}。既存IDならframesは不要。候補へ収めるために見せ場を縮めず、合わなければfreeを使う。heroPanelsは見せ場の番号。bleedは必要なコマと実際に接する外周のleft/right/top/bottomを指定し、不要なら[]。通常は大コマとforegroundsまたはbreakoutsを設計する。明示された均等配置・越境禁止・原文への忠実性と衝突するときだけ、具体的なrestraintReasonを記して抑える。未指定や静かな題材という理由だけで弱めない。制作メタデータや構図の説明を作中の台詞にしない。`;

// Book authoring chooses the physical silhouette before reducing the design to a limb crossing.
export const BOOK_DOMINANT_FIGURE_SELECTION = `【本の見せ場と前景の選択】各ページの山場を、人物の全身または大きな半身を先に置き、小コマを周囲・背後へ配する案と、枠内の大コマで見せる案で比較する。登場・決めの動作・大きな表情そのものを見せたい場面では、物語とCameraに適するなら前者を選び、foregroundsのcharacter・over・placementに一続きの身体と小コマの受入余白を具体化する。腕・剣・足先だけのbreakoutsを、人物全体を大きく見せる前景の代用にしない。局所的な手渡しや道具の動きが焦点ならbreakoutsだけを選んでよい。静かな対話・余韻・明示の構図で枠内が適する時はその理由をrestraintReasonに記し、前景を毎ページ強制しない。既に承認された人物・動作・台詞・Cameraを変えず、見せ場の時点と読順を保つ。\n`;
const EXPRESSIVE_BORDER_AUTHORING = `【変形枠と複数の前景】曲線や枠線のない区切りが読みやすさと演出に役立つときは、freeのframesに任意のbordersを加える。例: "borders":{"left":"curved","bottom":"open"}。辺はtop/right/bottom/left。curvedは端点を結ぶ曲線、openは線を引かず紙白・明暗・輪郭で別場面と分ける。bordersは描画上の指定で、読順や座標の重複は変えない。タチキリと同じ辺に指定しない。異なる見せ場がそれぞれ前景を必要とするときは、foregroundsに異なる元コマから複数を指定できる。各元コマをheroPanelsに入れ、配列は手前から順。別時点の身体・台詞をつなげない。曲線や開放辺を毎ページに強制しない。`;

const ACTION_CLIMAX_AUTHORING = '【高速アクションの山場】接近・跳躍・滑降などでは運動量の大きい一瞬を選ぶ。運動の起点、最もレンズに近づく部位、抜ける方向を先に紙面へ置く。何を蹴る・押す・支点に回るのか、重心がどこへ移ったかを状況行に描ける言葉で書く。超広角では胴と関節の比率を保ち、肩や腰を共有辺に近づけ、短縮遠近で手前の部位を強調する。動きに合う流線の束を主役の背後に、実際に音が出る瞬間は短い描き文字を音源横の余白に設計する。前後の小コマで溜めと静止を読ませる。無音・効果線なし等の指定は対象コマに適用する。越境は受けコマの方向と部位を通す空間をplacementに記す。原文のカメラ・動作・読順を保ち、静かな話や望遠には固有の間合いを残す。';
const BREAKOUT_AUTHORING = '枠越えは元コマのポーズを保った輪郭と枠線の重なり。手を振るならその手の形、踏み出すなら脚、身を乗り出すなら頭や肩の輪郭が自然に辺を覆う。決めの動作では枠線をかすめるだけで終えず、動きを運ぶ輪郭が白い溝を越えて次の場面の余白に入る大きさを選べる。元の身体・手首・掌の向きを先に決めて枠を背後へ置く。上下左右は枠の位置。読順や越境のために別コマへの指差し・接触・受け渡しを作らず、別時点の小道具や人物はその場面に置く。元の場面で握る物は持ったまま一緒に重なってよい。breakoutsのpartは実際に出る部位、atは共有辺の通過位置（0より大きく1未満、水平なら左端、その他は上端から）。timingは同じ瞬間なら"same_action"、別時点なら"separate_moment"。どちらも通常はcontactを省く。原入力がコマをまたいで相手や物に触れる一つの動作を明示した場合だけ、same_actionでcontactに対象、contactCueにその指示を原文どおり記し、自然に届く場所で一度だけ触れる。単に同じコマで物を握る・指す指定はその場面で完結させる。';
export const SCENARIO_PAGE_COMPOSITION = `${BASE_SCENARIO_PAGE_COMPOSITION}\n${BREAKOUT_AUTHORING}\n${EXPRESSIVE_BORDER_AUTHORING}\n${ACTION_CLIMAX_AUTHORING}`;

export function scenarioPageCompositionInstruction(mode, fixedPanelCount) {
  const book = readBookPageMode(mode);
  if (!book) return fixedPanelCount == null ? SCENARIO_PAGE_COMPOSITION
    : SCENARIO_PAGE_COMPOSITION.replaceAll('4〜8コマ', `全${fixedPanelCount}コマ`)
      .replace('Scenario:直後、最初のコマ見出しより前に PageComposition: の1行JSONを置く。', 'pageCompositionにページ演出の1行JSONを文字列で入れる。');
  if (book.panelCount >= 2) return BOOK_DOMINANT_FIGURE_SELECTION + SCENARIO_PAGE_COMPOSITION.replaceAll('4〜8コマ', `${book.panelCount}コマ`)
    .replace(/既存配置も使える: .*?既存IDならframesは不要。/, book.panelCount<4?'2〜3コマはfreeとframesで設計する。vertical_pageは縦積みを選ぶ場合だけ使え、その時framesは不要。':'$&')
    .replace('heroPanelsには山場のコマ番号を必ず入れ、foregroundsかbreakoutsの少なくとも一方を具体的な要素で満たす。状況・reasonに「はみ出す」と書くだけで両配列を[]にしてはいけない。使用しない側と不要なbleedだけを[]にする（原文の明示制約によるrestraintReasonがある場合を除く）。','heroPanelsにはこのページの見せ場を記す。まず物語の見せ場から前景・枠越えを積極的に検討し、身体の連続と受入余白を設計する。採用する演出はforegroundsかbreakoutsの具体的な人物・部位・接続先で表し、状況だけに書いて配列から落とさない。使用しない配列は[]にする。毎ページのノルマにしない。両方を使わない案では、静かな表情や余韻、明示構図、必要な道具や台詞の読みやすさなど、この物語で枠内の大小差を選ぶ理由をrestraintReasonに記す。')
    .replace('通常は大コマとforegroundsまたはbreakoutsを設計する。','2〜3コマでも縦積みを既定にせず、横長・縦長・大小の組合せを物語から比較し、freeのframesで表す。縦積みが適する時は選べる。大コマ・前景・枠越え・タチキリを場面に合わせて設計する。')
    .replace('明示された均等配置・越境禁止・原文への忠実性と衝突するときだけ、具体的なrestraintReasonを記して抑える。未指定や静かな題材という理由だけで弱めない。','明示された均等配置・越境禁止・原文への忠実性を守る。静かな題材でも表情や遠近を大きく扱えるが、その静けさを無関係な動作へ置き換えない。');
  return `【本のページ設計】全${book.panelCount}コマをA4縦の完成ページに配置する。最初のコマ見出しより前にPageComposition:の1行JSONを置く。layout:"vertical_page"、reason:今回の動作と読順を支える理由、heroPanels:見せ場の番号配列、foregrounds:[]、breakouts:[]、bleed:必要な外周の{panel,edges:[left/right/top/bottom]}配列（不要なら[]）。${book.panelCount===1?'1コマはA4縦を大きく使い、人物・背景を外周タチキリへつなげてよい。存在しない別コマへの越境は足さない。':'縦に並ぶ指定数のコマで大きな人物・演技と前後の流れを描く。適する場合は既存形式のforegrounds:[{panel,character,over,placement}]またはbreakouts:[{panel,part,into}]で隣接コマへ重ねる。人物・台詞・必要動作・読順を守り、一続きの身体と元コマのCamera/描法を保つ。枠越え・タチキリは可能だが毎ページのノルマにしない。'} Camera、画風、人物、全台詞、演技、必要な道具・場面を保持し、メタデータを作中文字にしない。`;
}
