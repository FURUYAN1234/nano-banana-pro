import { PerspectiveCamera, Vector3 } from 'three';

const FRAME_WIDTH = 384;
const FRAME_HEIGHT = 256;
const FRAME_GAP = 8;
const NEAR = .03;
const LIGHT = new Vector3(-.45,.79,.42).normalize();
const BOX_FACES = [
  {points:[0,2,6,4],normal:[-1,0,0]},
  {points:[1,5,7,3],normal:[1,0,0]},
  {points:[0,4,5,1],normal:[0,-1,0]},
  {points:[2,3,7,6],normal:[0,1,0]},
  {points:[0,1,3,2],normal:[0,0,-1]},
  {points:[4,6,7,5],normal:[0,0,1]},
];

const triple = value => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
const anchorWithVolume = anchor => triple(anchor?.center) && triple(anchor?.size) && anchor.size.every(size=>size > 0);
const supportedCamera = view => triple(view?.from) && triple(view?.at) && view.from.some((p,i)=>p !== view.at[i])
  && (view.hfov === undefined || (Number.isFinite(view.hfov) && view.hfov > 0 && view.hfov < 180))
  && (view.rollDeg === undefined || Number.isFinite(view.rollDeg));

function commonRooms(plan) {
  if (!Array.isArray(plan?.rooms) || !Array.isArray(plan?.shots)) return [];
  const byRoom = new Map();
  const seen = new Set();
  for (const shot of plan.shots) {
    if (!Number.isInteger(shot?.num) || shot.num < 1 || shot.num > 8 || seen.has(shot.num)
      || !supportedCamera(shot.view)) continue;
    const room = plan.rooms.find(item=>item?.id === shot.view.room && Array.isArray(item.anchors));
    if (!room?.anchors.some(anchorWithVolume)) continue;
    seen.add(shot.num);
    if (!byRoom.has(room.id)) byRoom.set(room.id,{room,shots:[]});
    byRoom.get(room.id).shots.push(shot);
  }
  return [...byRoom.values()].filter(group=>group.shots.length > 1)
    .map(group=>({...group,shots:group.shots.sort((a,b)=>a.num-b.num)}))
    .sort((a,b)=>b.shots.length-a.shots.length || a.shots[0].num-b.shots[0].num);
}

const cameraFor = view => {
  const horizontalTangent = Math.tan((view.hfov ?? 55) * Math.PI / 360);
  const verticalTangent = horizontalTangent * FRAME_HEIGHT / FRAME_WIDTH;
  const camera = new PerspectiveCamera(2 * Math.atan(verticalTangent) * 180 / Math.PI,FRAME_WIDTH / FRAME_HEIGHT,NEAR,10000);
  camera.position.set(...view.from);
  if (triple(view.up)) camera.up.set(...view.up);
  else if (Math.hypot(view.at[0]-view.from[0],view.at[2]-view.from[2]) < 1e-8) {
    camera.up.set(0,0,Math.sign(view.at[1]-view.from[1]));
  }
  camera.lookAt(...view.at);
  camera.rotateZ(((view.rollDeg ?? 0) % 360) * Math.PI / 180);
  camera.updateMatrixWorld();
  const focusDistance = camera.position.distanceTo(new Vector3(...view.at));
  const ortho = view.projection==='orthographic' ? [focusDistance*horizontalTangent,focusDistance*verticalTangent] : view.ortho;
  return {matrix:camera.matrixWorldInverse,horizontalTangent,verticalTangent,ortho};
};

const clipNear = polygon => {
  const clipped = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const aVisible = a.z <= -NEAR, bVisible = b.z <= -NEAR;
    if (aVisible) clipped.push(a);
    if (aVisible !== bVisible) clipped.push(a.clone().lerp(b,(-NEAR - a.z) / (b.z - a.z)));
  }
  return clipped;
};

const edge = (a,b,x,y) => (b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x);

function fillTriangle(a,b,c,shade,rgba,depth,orthographic,budget,surface) {
  const area = edge(a,b,c.x,c.y);
  if (!Number.isFinite(area) || Math.abs(area) < 1e-5) return;
  const left = Math.max(0,Math.floor(Math.min(a.x,b.x,c.x)));
  const right = Math.min(FRAME_WIDTH - 1,Math.ceil(Math.max(a.x,b.x,c.x)));
  const top = Math.max(0,Math.floor(Math.min(a.y,b.y,c.y)));
  const bottom = Math.min(FRAME_HEIGHT - 1,Math.ceil(Math.max(a.y,b.y,c.y)));
  if (budget) {
    budget.remaining -= Math.max(0,right-left+1) * Math.max(0,bottom-top+1);
    if (budget.remaining < 0) throw new Error('GLBの投影が複雑すぎます。面を減らしてから読み込んでください。');
  }
  const direction = Math.sign(area);
  const areaFactor = 1 / area;
  const [red,green,blue] = Array.isArray(shade) ? shade : [shade,shade,shade];
  for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
    const w0 = edge(b,c,x+.5,y+.5), w1 = edge(c,a,x+.5,y+.5), w2 = edge(a,b,x+.5,y+.5);
    if (w0*direction < 0 || w1*direction < 0 || w2*direction < 0) continue;
    // Reciprocal depth interpolates linearly in the projected triangle.
    const reciprocal = orthographic
      ? area / (w0/a.reciprocal + w1/b.reciprocal + w2/c.reciprocal)
      : (w0*a.reciprocal + w1*b.reciprocal + w2*c.reciprocal) * areaFactor;
    const pixel = y*FRAME_WIDTH + x;
    if (!(reciprocal > depth[pixel])) continue;
    depth[pixel] = reciprocal;
    if (surface) {
      surface.ids[pixel] = surface.id;
      surface.faces[pixel] = surface.face;
    }
    const haze = Math.min(.33,.013 / reciprocal);
    const offset = 4*pixel;
    rgba[offset] = Math.round(red + (224 - red)*haze);
    rgba[offset+1] = Math.round(green + (224 - green)*haze);
    rgba[offset+2] = Math.round(blue + (224 - blue)*haze);
  }
}

function drawFace(points,shade,camera,rgba,depth,budget,surface) {
  const local = points.map(point=>point.clone().applyMatrix4(camera.matrix));
  const projected = clipNear(local).map(({x,y,z})=>{
    const reciprocal = -1/z;
    if (camera.ortho) return {x:FRAME_WIDTH*(.5 + x/(2*camera.ortho[0])),
      y:FRAME_HEIGHT*(.5 - y/(2*camera.ortho[1])),reciprocal};
    return {x:FRAME_WIDTH*(.5 + x*reciprocal/(2*camera.horizontalTangent)),
      y:FRAME_HEIGHT*(.5 - y*reciprocal/(2*camera.verticalTangent)),reciprocal};
  });
  for (let i = 1; i < projected.length - 1; i++) {
    fillTriangle(projected[0],projected[i],projected[i+1],shade,rgba,depth,Boolean(camera.ortho),budget,surface);
  }
}

function matteBackdrop(rgba) {
  for (let offset = 0; offset < rgba.length; offset += 4) {
    const tone = 231 - Math.floor(15 * Math.floor(offset/(4*FRAME_WIDTH))/FRAME_HEIGHT);
    rgba[offset] = rgba[offset+1] = rgba[offset+2] = tone;
    rgba[offset+3] = 255;
  }
}

export function renderMangaMeshReference(triangles,view,{createCanvas=()=>globalThis.document?.createElement('canvas')}={}) {
  const canvas = createCanvas();
  if (!canvas) throw new Error('GLB素材画像の作成にはブラウザーが必要です。');
  canvas.width = FRAME_WIDTH;
  canvas.height = FRAME_HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('GLB素材を描画できませんでした。');
  const frame = context.createImageData(FRAME_WIDTH,FRAME_HEIGHT);
  matteBackdrop(frame.data);
  const camera = cameraFor(view);
  const depth = new Float32Array(FRAME_WIDTH*FRAME_HEIGHT);
  const budget = {remaining:14_000_000};
  const side = new Vector3(), normal = new Vector3();
  for (const {points,color} of triangles) {
    side.subVectors(points[1],points[0]);
    normal.subVectors(points[2],points[0]).cross(side).normalize();
    const strength = .45 + .55 * Math.abs(normal.dot(LIGHT));
    const shade = color.map(linear=>Math.round(255*Math.pow(linear*strength,1/2.2)));
    drawFace(points,shade,camera,frame.data,depth,budget);
  }
  if (!depth.some(value=>value > 0)) throw new Error('GLBのカメラに立体が映っていません。');
  context.putImageData(frame,0,0);
  return canvas.toDataURL('image/png');
}

const boxPoints = anchor => Array.from({length:8},(_,i)=>new Vector3(...anchor.center.map((value,axis)=>
  value + ((i & (1 << axis)) ? 1 : -1) * anchor.size[axis] / 2)));

const isColumn = /窓柱|支柱|柱(?!時計)|\b(?:column|pillar|mullion|post)\b/i;
const isWindowFrame = /窓枠|窓(?!柱)|扉枠|ドア枠|\b(?:window|door frame|doorway)\b/i;
const isTable = /作業台|花台|陳列台|平台|調理台|卓子|テーブル|\b(?:workbench|bench|desk|table)\b/i;
const isShelving = /棚|収納ラック|\b(?:shelf|shelves|shelving|bookcase|bookshel(?:f|ves))\b/i;

function frameParts(anchor) {
  const {center,size} = anchor;
  const [thin,...span] = [0,1,2].sort((left,right)=>size[left]-size[right]);
  const opening = Math.min(size[span[0]],size[span[1]]);
  // The anchor gives the outside bounds, with the thin axis perpendicular to the opening.
  const barWidth = Math.min(Math.max(size[thin],opening*.025),opening*.12);
  return span.flatMap(axis=>[-1,1].map(side=>{
    const barCenter = [...center];
    const barSize = [...size];
    barCenter[axis] += side*(size[axis]-barWidth)/2;
    barSize[axis] = barWidth;
    return {center:barCenter,size:barSize};
  }));
}

function furnitureParts(anchor,shelving) {
  const {center,size:[width,height,depth]} = anchor;
  const [x,y,z] = center;
  const base = y-height/2;
  const minSpan = Math.min(width,height,depth);
  const board = Math.min(.1,minSpan*.18);
  const leg = Math.min(.08,minSpan*.16);
  const levels = shelving ? Math.min(5,Math.max(2,Math.ceil(height/.55))) : 1;
  const parts = [];
  for (let tier=0; tier<levels; tier++) {
    const top = shelving ? base+board+tier*(height-board)/(levels-1) : base+height;
    parts.push({center:[x,top-board/2,z],size:[width,board,depth]});
  }
  const supportHeight = height-board;
  const longAxis = width > depth ? 0 : 2;
  const span = anchor.size[longAxis]-leg;
  const crossSpan = anchor.size[2-longAxis]-leg;
  const stations = span > 2 ? Math.min(7,2*Math.ceil(span/4)+1) : 2;
  for (let station=0; station<stations; station++) {
    for (const side of [-1,1]) {
      const support = [x,base+supportHeight/2,z];
      support[longAxis] += -span/2+station*span/(stations-1);
      support[2-longAxis] += side*crossSpan/2;
      parts.push({center:support,size:[leg,supportHeight,leg]});
    }
  }
  return parts;
}

function anchorParts(anchor) {
  const name = String(anchor.name);
  if (anchor.kind === 'wall') return [anchor];
  if (isColumn.test(name)) {
    const [width,height,depth] = anchor.size;
    const section = Math.min(width,depth);
    const span = Math.max(width,depth);
    // A column's centre and height are fixed. A long thin horizontal span is
    // a proxy for a run of structure, and would otherwise become a solid partition.
    if (span > 3*section && span > height/2) {
      return [{center:anchor.center,size:[Math.min(width,section*1.5),height,Math.min(depth,section*1.5)]}];
    }
  } else if (isWindowFrame.test(name)) {
    const [thickness,opening] = [...anchor.size].sort((a,b)=>a-b);
    if (thickness*3 < opening) return frameParts(anchor);
  }
  if (isTable.test(name)) return furnitureParts(anchor,false);
  if (isShelving.test(name)) return furnitureParts(anchor,true);
  return [anchor];
}

function roomFloor(anchors,shots) {
  const explicit = anchors.find(anchor=>anchor.kind === 'floor');
  if (explicit) {
    const {[0]:x,[1]:y,[2]:z} = explicit.center;
    const [w,h,d] = explicit.size;
    return {left:x-w/2,right:x+w/2,near:z+d/2,far:z-d/2,y:y+h/2};
  }
  const xs = shots.map(shot=>shot.view.from[0]);
  const zs = shots.map(shot=>shot.view.from[2]);
  for (const anchor of anchors) {
    xs.push(anchor.center[0] - anchor.size[0]/2,anchor.center[0] + anchor.size[0]/2);
    zs.push(anchor.center[2] - anchor.size[2]/2,anchor.center[2] + anchor.size[2]/2);
  }
  return {left:Math.min(...xs)-4,right:Math.max(...xs)+4,near:Math.max(...zs)+4,far:Math.min(...zs)-4,y:0};
}

export function hasMangaBackgroundDepth(rgba,width,height) {
  const area = width*height;
  const substantialArea = Math.ceil(area*.006);
  const tones = new Uint32Array(256);
  let edges = 0;
  for (let pixel=0; pixel<area; pixel++) {
    const offset = pixel*4;
    const tone = rgba[offset];
    tones[tone]++;
    if ((pixel%width !== width-1 && Math.abs(tone-rgba[offset+4])>=6)
      || (pixel+width<area && Math.abs(tone-rgba[offset+width*4])>=6)) edges++;
  }
  if (edges<24) return false;
  // Ignore a few isolated pixels even when the contrast at their edges is high.
  let low=0, high=255, lower=tones[0], upper=tones[255];
  while (lower<substantialArea && low<255) lower+=tones[++low];
  while (upper<substantialArea && high>0) upper+=tones[--high];
  return high-low>=6;
}

function balanceStageSurfaces(rgba,depth,ids) {
  for (let pixel=0; pixel<depth.length; pixel++) {
    const id = ids[pixel];
    if (!id) continue;
    let shade = 0;
    const x = pixel % FRAME_WIDTH;
    const neighbors = [x>0?pixel-1:-1,x<FRAME_WIDTH-1?pixel+1:-1,pixel-FRAME_WIDTH,pixel+FRAME_WIDTH];
    for (const next of neighbors) {
      if (next<0 || next>=depth.length || ids[next]===id) continue;
      if (ids[next]>1 && depth[next]>depth[pixel]*1.015) {
        // Shade the farther surface only. Equal-depth corners and triangle seams stay clean.
        shade = Math.max(shade,Math.min(20,6+Math.round(28*(1-depth[pixel]/depth[next]))));
      }
    }
    const offset = pixel*4;
    const tone = Math.max(0,rgba[offset]-shade);
    rgba[offset] = rgba[offset+1] = rgba[offset+2] = tone;
  }
}

// A single face cropped by the image can have a strong contrast edge, but a
// lone straight boundary against the floor or matte gives no readable shape.
function hasStageSilhouette(faces) {
  const border = [];
  for (let y=1; y<FRAME_HEIGHT-1; y++) {
    for (let x=1; x<FRAME_WIDTH-1; x++) {
      const pixel = y*FRAME_WIDTH+x;
      if (faces[pixel] && !(faces[pixel-1] && faces[pixel+1] &&
        faces[pixel-FRAME_WIDTH] && faces[pixel+FRAME_WIDTH])) border.push(pixel);
    }
  }
  if (border.length<24) return false;
  const farthestFrom = origin => {
    const x = origin%FRAME_WIDTH, y = Math.floor(origin/FRAME_WIDTH);
    let farthest = origin, span = 0;
    for (const pixel of border) {
      const distance = (pixel%FRAME_WIDTH-x)**2 + (Math.floor(pixel/FRAME_WIDTH)-y)**2;
      if (distance>span) { farthest=pixel; span=distance; }
    }
    return farthest;
  };
  const start = farthestFrom(border[0]), end = farthestFrom(start);
  const x = start%FRAME_WIDTH, y = Math.floor(start/FRAME_WIDTH);
  const dx = end%FRAME_WIDTH-x, dy = Math.floor(end/FRAME_WIDTH)-y;
  const tolerance = 3*Math.hypot(dx,dy);
  let offLine = 0;
  for (const pixel of border) {
    if (Math.abs(dx*(Math.floor(pixel/FRAME_WIDTH)-y)-dy*(pixel%FRAME_WIDTH-x))>tolerance &&
      ++offLine>=24) return true;
  }
  return false;
}

function inspectStageSurfaces(rgba,depth,faces,geometry,view) {
  const axes = [0,0,0];
  const faceCounts = new Uint32Array(geometry.length*BOX_FACES.length);
  const coverage = new Uint32Array(geometry.length);
  let visibleGeometry = 0;
  for (const face of faces) {
    if (!face) continue;
    const index = face-1;
    faceCounts[index]++;
    coverage[Math.floor(index/BOX_FACES.length)]++;
    axes[Math.floor((index%BOX_FACES.length)/2)]++;
    visibleGeometry++;
  }
  const substantialArea = Math.ceil(faces.length*.006);
  const targetDistance = Math.hypot(...view.at.map((coordinate,axis)=>coordinate-view.from[axis]));
  const distinctAxes = axes.filter(count=>count>=substantialArea).length;
  const lowestPlane = [Infinity,Infinity,Infinity];
  const highestPlane = [-Infinity,-Infinity,-Infinity];
  for (const [index,count] of faceCounts.entries()) {
    if (count<substantialArea) continue;
    const {solid} = geometry[Math.floor(index/BOX_FACES.length)];
    const face = index%BOX_FACES.length;
    const axis = Math.floor(face/2);
    const plane = solid.center[axis] + (face%2 ? 1 : -1)*solid.size[axis]/2;
    lowestPlane[axis] = Math.min(lowestPlane[axis],plane);
    highestPlane[axis] = Math.max(highestPlane[axis],plane);
  }
  // An overhead shot can show just parallel surfaces at different heights.
  const layered = distinctAxes>=2 || lowestPlane.some((plane,axis)=>highestPlane[axis]-plane>targetDistance*.015);
  const accepted = visibleGeometry>=substantialArea &&
    hasMangaBackgroundDepth(rgba,FRAME_WIDTH,FRAME_HEIGHT) &&
    (layered || hasStageSilhouette(faces));

  const center = (FRAME_HEIGHT/2)*FRAME_WIDTH + FRAME_WIDTH/2;
  const index = Math.floor((faces[center]-1)/BOX_FACES.length);
  const foreground = geometry[index];
  // A dominant proxy close to the eye can conceal the intended point of focus.
  // Explicit walls and a close-up aimed at the furniture keep their geometry.
  const blocker = foreground && foreground.anchor.kind!=='wall' &&
    !pointInAnchor(view.at,foreground.anchor,true) && depth[center]*targetDistance>2 &&
    coverage[index]>=faces.length*.4 && coverage[index]>=visibleGeometry*.9 ? index : -1;
  return {accepted,blocker};
}

const landmarkTone = name => [...String(name)].reduce((hash,char)=>((hash*31)+char.codePointAt(0))|0,0);

const pointInAnchor = (point,anchor,inclusive=false) => point.every((coordinate,axis)=>{
  const distance = Math.abs(coordinate-anchor.center[axis]);
  const halfSize = anchor.size[axis]/2;
  return inclusive ? distance<=halfSize : distance<halfSize;
});

function drawStage(view,camera,geometry,floor,rgba,skipIndex=-1) {
  const depth = new Float32Array(FRAME_WIDTH*FRAME_HEIGHT);
  const surface = {ids:new Uint32Array(depth.length),id:1,faces:new Uint32Array(depth.length),face:0};
  matteBackdrop(rgba);
  const floorCorners = [
    new Vector3(floor.left,floor.y,floor.near), new Vector3(floor.right,floor.y,floor.near),
    new Vector3(floor.right,floor.y,floor.far), new Vector3(floor.left,floor.y,floor.far),
  ];
  drawFace(floorCorners,210,camera,rgba,depth,undefined,surface);
  const cutaway = Array.isArray(view.cutaway) ? view.cutaway : [];
  for (const [index,{anchor,anchorId,solid,points,tone}] of geometry.entries()) {
    const wall = anchor.kind === 'wall';
    if (index===skipIndex || (wall && cutaway.includes(anchor.name))) continue;
    // An eye embedded in a proxy sees from the same position without that solid or its shadow.
    if (!wall && pointInAnchor(view.from,solid)) continue;
    if (!wall) {
      const shadow = points.map(point=>{
        const distance = Math.max(0,point.y-floor.y) / LIGHT.y;
        const x = Math.min(floor.right,Math.max(floor.left,point.x-LIGHT.x*distance));
        const z = Math.min(floor.near,Math.max(floor.far,point.z-LIGHT.z*distance));
        return new Vector3(x,floor.y+.002,z);
      });
      surface.id = 1;
      surface.face = 0;
      for (const face of BOX_FACES) drawFace(face.points.map(index=>shadow[index]),168,camera,rgba,depth,undefined,surface);
    }
    surface.id = anchorId;
    for (const [faceIndex,face] of BOX_FACES.entries()) {
      const [x,y,z] = face.normal;
      const lit = Math.max(0,LIGHT.x*x + LIGHT.y*y + LIGHT.z*z);
      const shade = (wall ? 144 : 100) + tone + Math.round(105*lit);
      surface.face = index*BOX_FACES.length+faceIndex+1;
      drawFace(face.points.map(index=>points[index]),shade,camera,rgba,depth,undefined,surface);
    }
  }
  balanceStageSurfaces(rgba,depth,surface.ids);
  return inspectStageSurfaces(rgba,depth,surface.faces,geometry,view);
}

function drawView(view,geometry,floor,rgba) {
  const camera = cameraFor(view);
  const {accepted,blocker} = drawStage(view,camera,geometry,floor,rgba);
  if (blocker>=0) {
    const recovered = new Uint8ClampedArray(rgba.length);
    const retry = drawStage(view,camera,geometry,floor,recovered,blocker);
    if (retry.accepted && retry.blocker<0) {
      rgba.set(recovered);
      return true;
    }
  }
  return accepted;
}

// A single sheet contains exactly one place. If several places recur, use the
// one visible in the most panels and break ties by the first panel in the script.
function* drawMangaBackground3D(plan,createCanvas) {
  const candidates = commonRooms(plan);
  if (!candidates.length) return null;
  const canvas = createCanvas();
  const context = canvas?.getContext('2d');
  if (!context) return null;
  let best = null;
  let completed = 0;
  const total = candidates.reduce((count,group)=>count+group.shots.length,0);
  for (const {room,shots} of candidates) {
    if (best && best.drawn.length > shots.length) break;
    const anchors = room.anchors.filter(anchorWithVolume);
    const tones = [-21,-11,0,11,21];
    const geometry = anchors.filter(anchor=>anchor.kind !== 'floor').flatMap((anchor,index)=>{
      const tone = tones[(landmarkTone(anchor.name) >>> 0) % tones.length];
      return anchorParts(anchor).map(solid=>({anchor,anchorId:index+2,solid,points:boxPoints(solid),tone}));
    });
    const floor = roomFloor(anchors,shots);
    const drawn = [];
    for (const {num,view} of shots) {
      const frame = context.createImageData(FRAME_WIDTH,FRAME_HEIGHT);
      if (drawView(view,geometry,floor,frame.data)) drawn.push({num,frame});
      yield {completed:++completed,total};
    }
    if (drawn.length>=2 && (!best || drawn.length>best.drawn.length ||
      (drawn.length===best.drawn.length && drawn[0].num<best.drawn[0].num))) best = {room:room.id,drawn};
  }
  if (!best) return null;
  const width = FRAME_WIDTH, height = best.drawn.length*(FRAME_HEIGHT + FRAME_GAP) - FRAME_GAP;
  canvas.width = width;
  canvas.height = height;
  context.fillStyle = '#fff';
  context.fillRect(0,0,width,height);
  const frames = best.drawn.map(({num,frame},index)=>{
    const y = index*(FRAME_HEIGHT + FRAME_GAP);
    context.putImageData(frame,0,y);
    return {num,x:0,y,width:FRAME_WIDTH,height:FRAME_HEIGHT};
  });
  return {dataUrl:canvas.toDataURL('image/png'),room:best.room,panels:frames.map(frame=>frame.num),frames,width,height};
}

const defaultCanvas = ()=>globalThis.document?.createElement('canvas');
const yieldWithoutPaint = () => {
  if (globalThis.scheduler?.yield) return globalThis.scheduler.yield();
  return new Promise(resolve=>{
    if (typeof MessageChannel !== 'function') {
      setTimeout(resolve,0);
      return;
    }
    const {port1,port2} = new MessageChannel();
    port1.onmessage = () => { port1.close();port2.close();resolve(); };
    port2.postMessage(null);
  });
};

export function yieldMangaPreviewToPage(signal,{
  page=globalThis.document,
  requestFrame=globalThis.requestAnimationFrame?.bind(globalThis),
  cancelFrame=globalThis.cancelAnimationFrame?.bind(globalThis),
  backgroundYield=yieldWithoutPaint,
}={}) {
  if (signal?.aborted) return Promise.resolve();
  if (page?.visibilityState !== 'visible' || !requestFrame || !cancelFrame) return backgroundYield();
  return new Promise(resolve=>{
    let frame;
    const finish = () => {
      if (frame!==undefined) cancelFrame(frame);
      page.removeEventListener('visibilitychange',visibilityChanged);
      signal?.removeEventListener('abort',finish);
      resolve();
    };
    const visibilityChanged = () => { if (page.visibilityState!=='visible') finish(); };
    page.addEventListener('visibilitychange',visibilityChanged);
    signal?.addEventListener('abort',finish,{once:true});
    // The first callback precedes a paint. Continue only on the following frame.
    frame = requestFrame(()=>{frame=requestFrame(finish);});
  });
}

export function renderMangaBackground3D(plan,{createCanvas=defaultCanvas}={}) {
  const frames = drawMangaBackground3D(plan,createCanvas);
  for (let next = frames.next();; next = frames.next()) {
    if (next.done) return next.value;
  }
}

export async function renderMangaBackground3DProgressively(plan,{
  createCanvas=defaultCanvas,onProgress,signal,yieldToBrowser=yieldMangaPreviewToPage,
}={}) {
  const frames = drawMangaBackground3D(plan,createCanvas);
  try {
    for (;;) {
      // Give the progress/cancel UI a chance to update before drawing each frame.
      await yieldToBrowser(signal);
      if (signal?.aborted) return null;
      const next = frames.next();
      if (next.done) return next.value;
      onProgress?.(next.value);
    }
  } finally { frames.return(); }
}
