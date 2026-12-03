const identity = [1, 0, 0, 1, 0, 0];
const matchRadius = 3.5;
const rejectedEdit = message => Object.assign(new Error(message), {code:'SVG_EDIT_REJECTED'});
const missingOpaquePixel = (original, registered, p) => original[p+3]>=245 && registered[p+3]<128;

function luminance(pixels) {
  const gray = new Uint8Array(pixels.length / 4);
  for (let p = 0; p < gray.length; p++) {
    gray[p] = (54 * pixels[4*p] + 183 * pixels[4*p+1] + 19 * pixels[4*p+2]) >> 8;
  }
  return gray;
}

function texture(gray, at, stride) {
  return Math.abs(gray[at+1]-gray[at-1]) + Math.abs(gray[at+stride]-gray[at-stride]);
}

function bestMatch(a, b, x, y, w, search) {
  let best = Infinity, runnerUp = Infinity, ox = 0, oy = 0;
  const cost = (dx, dy) => {
    let total = 0;
    for (let row = -5; row <= 5; row += 2) for (let col = -5; col <= 5; col += 2) {
      const i = (y+row)*w+x+col, j = i+dy*w+dx;
      total += Math.min(100, Math.abs(a[i]-b[j]) + .35*Math.abs(texture(a,i,w)-texture(b,j,w)));
    }
    return total / 36;
  };
  for (let dy = -search; dy <= search; dy += 2) for (let dx = -search; dx <= search; dx += 2) {
    const score = cost(dx, dy);
    if (score < best) { runnerUp = best; best = score; ox = dx; oy = dy; }
    else if (score < runnerUp) runnerUp = score;
  }
  const cx=ox, cy=oy;
  for (let dy=cy-1; dy<=cy+1; dy++) for (let dx=cx-1; dx<=cx+1; dx++) {
    const score=cost(dx,dy);
    if (score < best) { best=score; ox=dx; oy=dy; }
  }
  if (best > 30 || (best > 4 && runnerUp < best*1.12)) return null;
  return {x,y,u:x+ox,v:y+oy};
}

// Fit an affine map from original coordinates to the edited image by least squares.
function fit(points) {
  let x=0,y=0,u=0,v=0;
  for (const p of points) { x+=p.x; y+=p.y; u+=p.u; v+=p.v; }
  x/=points.length; y/=points.length; u/=points.length; v/=points.length;
  let xx=0,xy=0,yy=0,xu=0,yu=0,xv=0,yv=0;
  for (const p of points) {
    const dx=p.x-x, dy=p.y-y, du=p.u-u, dv=p.v-v;
    xx+=dx*dx; xy+=dx*dy; yy+=dy*dy;
    xu+=dx*du; yu+=dy*du; xv+=dx*dv; yv+=dy*dv;
  }
  const det=xx*yy-xy*xy;
  if (det < .01) return null;
  const a=(yy*xu-xy*yu)/det, c=(xx*yu-xy*xu)/det;
  const b=(yy*xv-xy*yv)/det, d=(xx*yv-xy*xv)/det;
  if (Math.abs(a-1)>.12 || Math.abs(d-1)>.12 || Math.abs(b)>.10 || Math.abs(c)>.10) return null;
  return [a,b,c,d,u-a*x-c*y,v-b*x-d*y];
}

function clippedMaskSides(matrix, blocked, width, height) {
  const [a,b,c,d,tx,ty] = matrix;
  // Include the entire sampled cell: a fraction of a cell may span several full-size pixels.
  const minX = Math.min(0,a) + Math.min(0,c), maxX = Math.max(0,a) + Math.max(0,c);
  const minY = Math.min(0,b) + Math.min(0,d), maxY = Math.max(0,b) + Math.max(0,d);
  const sides = new Set();
  for (let i=0; i<blocked.length; i++) {
    if (!blocked[i]) continue;
    const x=i%width, y=Math.floor(i/width);
    const u=a*x+c*y+tx, v=b*x+d*y+ty;
    if (u+minX < -1e-7) sides.add('left');
    if (u+maxX > width+1e-7) sides.add('right');
    if (v+minY < -1e-7) sides.add('top');
    if (v+maxY > height+1e-7) sides.add('bottom');
  }
  return sides;
}

function edgeTextureAgrees(original, edited, blocked, width, height, dx, dy, side) {
  const vertical=side==='left' || side==='right', length=vertical ? height : width;
  let informative=0, agreeing=0;
  for (let along=2; along<length-2; along+=2) for (const inset of [2,5,8]) {
    const x=vertical ? (side==='left' ? inset : width-1-inset) : along;
    const y=vertical ? along : (side==='top' ? inset : height-1-inset);
    const u=x+dx, v=y+dy, p=y*width+x, q=v*width+u;
    if (u<1 || v<1 || u>=width-1 || v>=height-1) continue;
    if (blocked[p] || blocked[p-1] || blocked[p+1] || blocked[p-width] || blocked[p+width]) continue;
    // Signed gradients retain edge direction across modest brightness changes.
    const gx=original[p+1]-original[p-1], gy=original[p+width]-original[p-width];
    const contrast=Math.abs(gx)+Math.abs(gy);
    if (contrast<26) continue;
    informative++;
    const difference=Math.abs(gx-edited[q+1]+edited[q-1])+Math.abs(gy-edited[q+width]+edited[q-width]);
    if (difference<=Math.max(10,contrast*.4)) agreeing++;
  }
  return agreeing>=6 && agreeing*3>=informative*2;
}

function translationAtEdges(points, affine, blocked, width, height, original, edited, clipped) {
  // Local redraws can bias the global least-squares fit. Only switch models when
  // the actual feature matches support the same translation around all four edges.
  const median = offsets => offsets.sort((a,b) => a-b)[Math.floor(offsets.length/2)];
  const dx=median(points.map(p=>p.u-p.x)), dy=median(points.map(p=>p.v-p.y));
  const agrees = p => p.u-p.x===dx && p.v-p.y===dy;
  const matches=points.filter(agrees).length;
  if (matches*3 < points.length*2) return null;
  const translation=[1,0,0,1,dx,dy];
  if (clippedMaskSides(translation,blocked,width,height).size) return null;
  const sides = [p=>p.x<width/4, p=>p.x>=width*3/4, p=>p.y<height/4, p=>p.y>=height*3/4];
  for (const onSide of sides) {
    const anchors=points.filter(onSide), support=anchors.filter(agrees).length;
    if (support<3 || support*3<anchors.length*2) return null;
  }
  for (const x of [0,width]) for (const y of [0,height]) {
    const u=affine[0]*x+affine[2]*y+affine[4], v=affine[1]*x+affine[3]*y+affine[5];
    if (Math.hypot(u-x-dx,v-y-dy)>matchRadius) return null;
  }
  for (const side of clipped) {
    if (!edgeTextureAgrees(original,edited,blocked,width,height,dx,dy,side)) return null;
  }
  return {matrix:translation, method:'edge-translation', matches};
}

export function registerBackground(original, edited, blocked, w, h, hasClippedNativePixels) {
  const a=luminance(original), b=luminance(edited);
  let error=0, count=0;
  for (let i=0;i<a.length;i+=7) if (!blocked[i]) {
    error+=Math.abs(a[i]-b[i]); count++;
  }
  if (count && error/count < 1.1) return {matrix:identity, method:'same-pixels', matches:count};
  const search=Math.min(20, Math.max(8, 2*Math.round(Math.min(w,h)*.014)));
  const margin=search+9, cell=Math.max(16, Math.round(Math.min(w,h)/15)), points=[];
  for (let y=margin;y<h-margin;y+=cell) for (let x=margin;x<w-margin;x+=cell) {
    let strongest=0, px=x, py=y;
    for (let yy=y;yy<Math.min(y+cell,h-margin);yy+=2) for (let xx=x;xx<Math.min(x+cell,w-margin);xx+=2) {
      const i=yy*w+xx;
      if (blocked[i] || blocked[i-6*w-6] || blocked[i+6*w+6] || blocked[i+6*w-6] || blocked[i-6*w+6]) continue;
      const strength=texture(a,i,w);
      if (strength>strongest) { strongest=strength; px=xx; py=yy; }
    }
    if (strongest<26) continue;
    const match=bestMatch(a,b,px,py,w,search);
    if (match) points.push(match);
  }
  let seed=42, best=[], bestError=Infinity;
  const pick=() => { seed = (Math.imul(seed,1664525)+1013904223)>>>0; return points[seed%points.length]; };
  if (points.length >= 6) {
    for (let n=0;n<150;n++) {
      const t=n ? fit([pick(),pick(),pick()]) : identity;
      if (!t) continue;
      let sum=0;
      const inliers=points.filter(p=>{
        const dx=t[0]*p.x+t[2]*p.y+t[4]-p.u, dy=t[1]*p.x+t[3]*p.y+t[5]-p.v;
        const d=dx*dx+dy*dy;
        if (d>matchRadius*matchRadius) return false;
        sum+=d; return true;
      });
      if (inliers.length>best.length || (inliers.length===best.length && sum<bestError)) {
        best=inliers; bestError=sum;
      }
    }
  }
  if (best.length >= Math.max(6,points.length*.35)) {
    const xs=best.map(p=>p.x), ys=best.map(p=>p.y), t=fit(best);
    if (t && Math.max(...xs)-Math.min(...xs)>w*.28 && Math.max(...ys)-Math.min(...ys)>h*.28) {
      const clipped=clippedMaskSides(t,blocked,w,h);
      if (clipped.size && (!hasClippedNativePixels || hasClippedNativePixels(t))) {
        const translation=translationAtEdges(points,t,blocked,w,h,a,b,clipped);
        if (translation) return translation;
      }
      return {matrix:t,method:'affine',matches:best.length};
    }
  }
  // A nearly flat page can legitimately have too few corners.
  if (count && error/count<5) return {matrix:identity,method:'close-pixels',matches:count};
  throw rejectedEdit('画像編集結果のコマ枠と元絵の位置を合わせられませんでした。');
}

function canvas(width,height) {
  const c=new OffscreenCanvas(width,height);
  const ctx=c.getContext('2d',{willReadFrequently:true});
  if (!ctx) throw new Error('編集結果の画像を読み取れませんでした。');
  return ctx;
}

export function createMaskCanvases(masks,width,height) {
  const mask=canvas(width,height), guide=canvas(width,height);
  const regions=[];
  const data=mask.createImageData(width,height), guideData=guide.createImageData(width,height);
  for (let a=3;a<data.data.length;a+=4) { data.data[a]=255;guideData.data[a]=255; }
  for (const m of masks) {
    let left=width,top=height,right=-1,bottom=-1;
    for (let i=0;i<m.covered.length;i++) {
      if (!m.covered[i]) continue;
      const x=m.x+i%m.w, y=m.y+Math.floor(i/m.w), p=4*(y*width+x);
      left=Math.min(x,left);top=Math.min(y,top);right=Math.max(x,right);bottom=Math.max(y,bottom);
      data.data[p+3]=0;
      guideData.data[p]=guideData.data[p+1]=guideData.data[p+2]=255;
    }
    if (right>=left) regions.push({x:left,y:top,w:right-left+1,h:bottom-top+1});
  }
  mask.putImageData(data,0,0);guide.putImageData(guideData,0,0);
  return {mask:mask.canvas,guide:guide.canvas,regions};
}

export function balloonEditFrame(regions, width, height) {
  const x = Math.round(width * .08), y = Math.round(height * .08);
  if (x < 1 || y < 1 || !regions.some(region =>
    Math.min(region.x, width - region.x - region.w) < x ||
    Math.min(region.y, height - region.y - region.h) < y)) return null;
  return { x, y, width: width - 2 * x, height: height - 2 * y };
}

export function composeBalloonEditTransform(transform, frame, width, height) {
  if (!frame) return transform;
  const [a,b,c,d,tx,ty] = transform;
  const sx = frame.width / width, sy = frame.height / height;
  return [a*sx, b*sx, c*sy, d*sy, a*frame.x+c*frame.y+tx, b*frame.x+d*frame.y+ty];
}

export function prepareBalloonEditCanvases(original, masks) {
  const {width,height} = original;
  const {mask,guide,regions} = createMaskCanvases(masks,width,height);
  const frame = balloonEditFrame(regions,width,height);
  if (!frame) return {original,mask,guide,regions,frame};

  // Give the provider working room near the edge without changing its requested
  // canvas size. Registration maps the returned pixels to the native page.
  const inset = (source, fill, preserveMask = false) => {
    const target = canvas(width,height);
    target.fillStyle = fill;
    target.fillRect(0,0,width,height);
    if (preserveMask) target.clearRect(frame.x,frame.y,frame.width,frame.height);
    target.imageSmoothingEnabled = !preserveMask;
    target.drawImage(source,frame.x,frame.y,frame.width,frame.height);
    return target.canvas;
  };
  const sx = frame.width / width, sy = frame.height / height;
  const mappedRegions = regions.map(region => {
    const x = Math.floor(frame.x + region.x*sx), y = Math.floor(frame.y + region.y*sy);
    const right = Math.ceil(frame.x + (region.x+region.w)*sx);
    const bottom = Math.ceil(frame.y + (region.y+region.h)*sy);
    return {x,y,w:right-x,h:bottom-y};
  });
  return {original:inset(original,'white'),mask:inset(mask,'black',true),
    guide:inset(guide,'black'),regions:mappedRegions,frame};
}

export async function applyEditedBackground(image, originalCanvas, rgba, masks, guide, frame = null, onProgress) {
  const {width,height}=originalCanvas;
  let bitmap;
  try { bitmap=await createImageBitmap(image); }
  catch { throw rejectedEdit('画像編集結果を画像として読み取れませんでした。'); }
  try {
    if (Math.abs((bitmap.width/bitmap.height)/(width/height)-1)>.04) {
      throw rejectedEdit('画像編集結果の縦横比が元原稿と一致しません。');
    }
    const scale=Math.min(1,768/Math.max(width,height));
    const w=Math.max(1,Math.round(width*scale)), h=Math.max(1,Math.round(height*scale));
    const small=canvas(w,h);
    const sample=source=>{
      small.clearRect(0,0,w,h);small.drawImage(source,0,0,w,h);
      return small.getImageData(0,0,w,h).data;
    };
    const cover=sample(guide),blocked=new Uint8Array(w*h);
    for (let i=0;i<blocked.length;i++) blocked[i]=cover[4*i]>0;
    const sx=width/w,sy=height/h;
    const target=canvas(width,height);
    let renderedMatrix, originalToEdited, rendered;
    const draw = transform => {
      if (transform!==renderedMatrix) {
        const [a,b,c,d,tx,ty]=transform;
        originalToEdited=new DOMMatrix(composeBalloonEditTransform([a,b*sy/sx,c*sx/sy,d,tx*sx,ty*sy],frame,width,height));
        target.resetTransform();target.clearRect(0,0,width,height);
        target.setTransform(originalToEdited.inverse());target.drawImage(bitmap,0,0,width,height);
        rendered=target.getImageData(0,0,width,height).data;
        renderedMatrix=transform;
      }
      return rendered;
    };
    // A missing pixel inside the donor is a hole, not a registration error.
    const hasClippedNativePixels = transform => {
      const pixels=draw(transform);
      let clipped=false;
      for (const m of masks) for (let i=0; i<m.covered.length; i++) {
        if (!m.covered[i]) continue;
        const x=m.x+i%m.w, y=m.y+Math.floor(i/m.w);
        if (!missingOpaquePixel(rgba,pixels,4*(y*width+x))) continue;
        const u=originalToEdited.a*(x+.5)+originalToEdited.c*(y+.5)+originalToEdited.e;
        const v=originalToEdited.b*(x+.5)+originalToEdited.d*(y+.5)+originalToEdited.f;
        if (u>0 && u<width && v>0 && v<height) return false;
        clipped=true;
      }
      return clipped;
    };
    const registration=registerBackground(sample(originalCanvas),sample(bitmap),blocked,w,h,hasClippedNativePixels);
    const registered=draw(registration.matrix);
    const merged = await restoreRegisteredBalloons(rgba,registered,width,masks,originalToEdited,onProgress);
    return {...merged,registration};
  } finally { bitmap.close(); }
}

async function openBackgroundRepair() {
  const {openLocalRepair} = await import('./local-background-repair.mjs');
  return openLocalRepair();
}

export async function restoreRegisteredBalloons(rgba, registered, width, masks, originalToEdited, onProgress, openRepair = openBackgroundRepair) {
  const height = rgba.length / (4*width);
  const restored = rgba.slice();
  const holes = [];
  for (const [index,m] of masks.entries()) {
    let target, count=0;
    for (let i=0; i<m.covered.length; i++) {
      if (!m.covered[i]) continue;
      const x=m.x+i%m.w, y=m.y+Math.floor(i/m.w), p=4*(y*width+x);
      if (missingOpaquePixel(rgba,registered,p)) {
        const u=originalToEdited.a*(x+.5)+originalToEdited.c*(y+.5)+originalToEdited.e;
        const v=originalToEdited.b*(x+.5)+originalToEdited.d*(y+.5)+originalToEdited.f;
        if (u<=0 || u>=width || v<=0 || v>=height) {
          throw rejectedEdit('フキダシの編集結果が原稿の端まで届いていません。');
        }
        target ??= new Uint8Array(m.covered.length);
        target[i]=1;
        count++;
      } else {
        restored[p]=registered[p]; restored[p+1]=registered[p+1]; restored[p+2]=registered[p+2];
      }
    }
    if (target) holes.push({mask:m,target,balloon:index+1,pixels:count});
  }
  if (holes.length) {
    const local=await openRepair();
    try {
      for (const {mask,target,balloon,pixels} of holes) {
        onProgress?.(`フキダシ${balloon}の背景の透明欠け（${pixels}画素）を端末内で補完中`);
        await local.repair(restored,width,mask,{target});
      }
    } finally { await local.close(); }
  }
  for (const m of masks) {
      let glyphs=0,matchingInk=0,paper=0,stillWhite=0;
      for (let i=0;i<m.covered.length;i++) {
        if (!m.covered[i]) continue;
        const p=4*((m.y+Math.floor(i/m.w))*width+m.x+i%m.w);
        if (m.text[i] && Math.max(rgba[p],rgba[p+1],rgba[p+2])<105) {
          glyphs++;
          if (Math.max(...restored.subarray(p,p+3))<145) matchingInk++;
        } else if (m.body[i] && Math.min(rgba[p],rgba[p+1],rgba[p+2])>242) {
          paper++;
          if (Math.min(...restored.subarray(p,p+3))>232) stillWhite++;
        }
      }
      if (glyphs>15 && paper && matchingInk/glyphs>.72 && stillWhite/paper>.74) {
        throw rejectedEdit('編集画像に元のフキダシと台詞が残っています。');
      }
    }
  return {restored,transparentRepairs:holes.map(({balloon,pixels})=>({balloon,pixels}))};
}
