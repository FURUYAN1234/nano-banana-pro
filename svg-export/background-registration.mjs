const identity = [1, 0, 0, 1, 0, 0];
const rejectedEdit = message => Object.assign(new Error(message), {code:'SVG_EDIT_REJECTED'});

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

export function registerBackground(original, edited, blocked, w, h) {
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
        if (d>3.5*3.5) return false;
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

export async function applyEditedBackground(image, originalCanvas, rgba, masks, guide) {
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
    const registration=registerBackground(sample(originalCanvas),sample(bitmap),blocked,w,h);
    const sx=width/w,sy=height/h;
    const [a,b,c,d,tx,ty]=registration.matrix;
    const target=canvas(width,height);
    const matrix=new DOMMatrix([a,b*sy/sx,c*sx/sy,d,tx*sx,ty*sy]).inverse();
    target.setTransform(matrix);target.drawImage(bitmap,0,0,width,height);
    const registered=target.getImageData(0,0,width,height).data;
    const restored=rgba.slice();
    for (const m of masks) {
      let glyphs=0,matchingInk=0,paper=0,stillWhite=0;
      for (let i=0;i<m.covered.length;i++) {
        if (!m.covered[i]) continue;
        const p=4*((m.y+Math.floor(i/m.w))*width+m.x+i%m.w);
        if (registered[p+3]<128 && rgba[p+3]>=245) throw rejectedEdit('フキダシの編集結果が原稿の端まで届いていません。');
        if (m.text[i] && Math.max(rgba[p],rgba[p+1],rgba[p+2])<105) {
          glyphs++;
          if (Math.max(...registered.subarray(p,p+3))<145) matchingInk++;
        } else if (m.body[i] && Math.min(rgba[p],rgba[p+1],rgba[p+2])>242) {
          paper++;
          if (Math.min(...registered.subarray(p,p+3))>232) stillWhite++;
        }
        restored[p]=registered[p];restored[p+1]=registered[p+1];restored[p+2]=registered[p+2];
      }
      if (glyphs>15 && paper && matchingInk/glyphs>.72 && stillWhite/paper>.74) {
        throw rejectedEdit('編集画像に元のフキダシと台詞が残っています。');
      }
    }
    return {restored,registration};
  } finally { bitmap.close(); }
}
