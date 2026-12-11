import {fitContour,fitStroke} from './contour-fit.mjs';

// Walk the boundary between marked and unmarked pixels. Opposite windings preserve holes.
export function maskOutline(mask, width, height, fillInteriorHoles = false, coverage) {
  const stride = width + 1;
  const edges = new Uint8Array(stride * (height + 1));
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const x = i % width, y = Math.floor(i / width), v = y * stride + x;
    if (!y || !mask[i - width]) edges[v] |= 1;
    if (x + 1 === width || !mask[i + 1]) edges[v + 1] |= 2;
    if (y + 1 === height || !mask[i + width]) edges[v + stride + 1] |= 4;
    if (!x || !mask[i - 1]) edges[v + stride] |= 8;
  }
  // A pixel edge is halfway between two sample centres. Subpixel coverage can
  // put the half-ink point anywhere along that interval, especially on thin rules.
  const sample = (x,y) => x<0 || x>=width || y<0 || y>=height ? 0 : coverage[y*width+x];
  function offset(a,b) {
    if (a===b || (a<127.5)===(b<127.5)) return 0;
    return (127.5-a)/(b-a)-.5;
  }
  function edgeCrossing(x,y,nextX,nextY) {
    if (x===nextX) {
      const row=Math.min(y,nextY);
      return [x+offset(sample(x-1,row),sample(x,row)),row+.5];
    }
    const col=Math.min(x,nextX);
    return [col+.5,y+offset(sample(col,y-1),sample(col,y))];
  }
  const delta = [1, stride, -1, -stride];
  const pieces = [];
  for (let origin = 0; origin < edges.length; origin++) {
    while (edges[origin]) {
      let v = origin, direction = 31 - Math.clz32(edges[v] & -edges[v]);
      const points = [[v % stride, Math.floor(v / stride)]];
      do {
        edges[v] &= ~(1 << direction);
        v += delta[direction];
        let next = (direction + 1) % 4;
        if (!(edges[v] & (1 << next))) next = direction;
        if (!(edges[v] & (1 << next))) next = (direction + 3) % 4;
        if (v !== origin && next !== direction) points.push([v % stride, Math.floor(v / stride)]);
        direction = next;
      } while (v !== origin);
      if (fillInteriorHoles) {
        // The balloon outer shell contains its paper and ink. Internal coverage gaps
        // would expose the drawing below the separately fitted white inner shape.
        const twiceArea = points.reduce((area, p, i) => {
          const next = points[(i+1)%points.length];
          return area + p[0]*next[1] - p[1]*next[0];
        }, 0);
        if (twiceArea <= 0) continue;
      }
      pieces.push(fitContour(points, coverage ? edgeCrossing : undefined));
    }
  }
  return pieces.join('');
}

export function splitInk(pixels, width, height) {
  const length = width * height, gray = new Uint8Array(length), mask = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    const at = i * 4;
    const luminance = (54 * pixels[at] + 183 * pixels[at + 1] + 19 * pixels[at + 2]) >> 8;
    const alpha = pixels[at + 3];
    // Compare ink against paper, including at transparent margins. The paths
    // retain their original RGB and the exporter handles transparency separately.
    gray[i] = alpha === 255 ? luminance : Math.round(255 - (255 - luminance) * alpha / 255);
  }
  for (let i = 0; i < length; i++) {
    if (gray[i] > 203 || pixels[i * 4 + 3] < 96) continue;
    const x = i % width, y = Math.floor(i / width);
    let brighter = 0;
    for (const d of [2, 4, 7, 11]) {
      if (x >= d && x < width - d) brighter = Math.max(brighter, Math.min(gray[i-d], gray[i+d]));
      if (y >= d && y < height - d) {
        const step = d * width;
        brighter = Math.max(brighter, Math.min(gray[i-step], gray[i+step]));
        if (x >= d && x < width - d) {
          brighter = Math.max(brighter,Math.min(gray[i-step-d],gray[i+step+d]),Math.min(gray[i-step+d],gray[i+step-d]));
        }
      }
      if (brighter - gray[i] > 40) { mask[i] = 1; break; }
    }
  }
  return { mask, gray };
}

// Two-pass thinning only on an isolated component. Preserve connectivity and its endpoints.
function thin(mask, w, h) {
  const stride = w + 2, skeleton = new Uint8Array(stride * (h + 2));
  for (let y=0;y<h;y++) skeleton.set(mask.subarray(y*w,(y+1)*w),(y+1)*stride+1);
  const dirs = [-stride,1-stride,1,stride+1,stride,stride-1,-1,-stride-1];
  const erase = new Int32Array(w*h);
  let changed;
  do {
    changed = false;
    for (let pass=0;pass<2;pass++) {
      let count = 0;
      for (let y=1;y<=h;y++) for (let x=1;x<=w;x++) {
        const p=y*stride+x;
        if (!skeleton[p]) continue;
        let n=0, transitions=0, prev=skeleton[p+dirs[7]];
        for (const offset of dirs) {
          const v=skeleton[p+offset];
          n+=v;
          if (v && !prev) transitions++;
          prev=v;
        }
        if (n<2 || n>6 || transitions!==1) continue;
        const north=skeleton[p-stride], east=skeleton[p+1], south=skeleton[p+stride], west=skeleton[p-1];
        if (pass ? (north*east*west || north*south*west) : (north*east*south || east*south*west)) continue;
        erase[count++]=p;
      }
      for (let k=0;k<count;k++) skeleton[erase[k]]=0;
      changed ||= count!==0;
    }
  } while (changed);
  return {skeleton, stride, dirs};
}


// A connected component with four tips may contain two through strokes.
// Keep only a pairing whose swept bands reproduce the component. In
// particular, a T, a loop or disconnected ink cannot qualify by angle alone.
function crossing(mask,w,h,tips,stride) {
  if(tips.length!==4) return null;
  const xy=tips.map(p=>[p%stride-.5,Math.floor(p/stride)-.5]);
  const at=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&mask[Math.floor(y)*w+Math.floor(x)];
  function span(i,j) {
    const [x,y]=xy[i],dx=xy[j][0]-x,dy=xy[j][1]-y,L=Math.hypot(dx,dy);
    if(L<14) return null;
    const nx=-dy/L,ny=dx/L;
    const samples=[];
    for(let k=0;k<=16;k++) {
      const a=x+dx*k/16,b=y+dy*k/16;
      if(!at(a,b)) return null;
      let l=0,r=0;
      while(l<24&&at(a+nx*l,b+ny*l)) l+=.25;
      while(r<24&&at(a-nx*r,b-ny*r)) r+=.25;
      samples.push({x:a,y:b,r:(l+r)/2});
    }
    const radius=samples.map(p=>p.r).sort((a,b)=>a-b)[6];
    if(L<radius*8) return null;
    const local=new Uint8Array(mask.length).fill(255);
    let outside=0;
    for(let p=0;p<mask.length;p++){
      const a=p%w+.5-x,b=Math.floor(p/w)+.5-y;
      const t=Math.min(1,Math.max(0,(a*dx+b*dy)/(L*L)));
      if((a-t*dx)**2+(b-t*dy)**2<=radius**2) {
        if(mask[p]) local[p]=0;
        else outside++;
      }
    }
    for(const sample of samples) sample.r=radius;
    return {local,outside,samples};
  }
  let best=null,loss=Infinity;
  const area=mask.reduce((a,b)=>a+b,0);
  for(const [a,b,c] of [[1,2,3],[2,1,3],[3,1,2]]) {
    const first=span(0,a),second=span(b,c);
    if(!first||!second) continue;
    let overlap=0,miss=0;
    for(let p=0;p<mask.length;p++) {
      if(!first.local[p]&&!second.local[p]) overlap++;
      if(mask[p]&&first.local[p]&&second.local[p]) miss++;
    }
    const error=miss+first.outside+second.outside;
    if(!overlap||error>area*.23||error>=loss) continue;
    best=[first,second];loss=error;
  }
  if(!best) return null;
  // Assign fringe pixels to the closer stroke to retain the exact silhouette.
  for(let p=0;p<mask.length;p++) if(mask[p]&&best[0].local[p]&&best[1].local[p]) {
    const d=best.map(({samples})=>{
      const a=samples[0],b=samples.at(-1);
      return Math.abs((p%w+.5-a.x)*(b.y-a.y)-(Math.floor(p/w)+.5-a.y)*(b.x-a.x))/Math.hypot(b.y-a.y,b.x-a.x);
    });
    best[Number(d[1]<d[0])].local[p]=0;
  }
  return best.map(({local,samples})=>({...fitStroke(samples),
    outline:maskOutline(Uint8Array.from(local, value => Number(value === 0)), w, h)}));
}

export function pressureStroke(mask, width, height) {
  const area = mask.reduce((n,v)=>n+Number(!!v),0);
  if (area < 11 || area > 16000 || width*height > 180000) return null;
  const {skeleton, stride, dirs}=thin(mask,width,height);
  function neighbors(p, skip) {
    const result=[];
    for (let k=0;k<8;k++) {
      const q=p+dirs[k];
      if (!skeleton[q] || q===skip) continue;
      if (k%2 && (skeleton[p+dirs[k-1]] || skeleton[p+dirs[(k+1)%8]])) continue;
      result.push(q);
    }
    return result;
  }
  const tips=[];
  let count=0, branched=false;
  for (let p=0;p<skeleton.length;p++) {
    if (!skeleton[p]) continue;
    const degree=neighbors(p,-1).length;
    if (!degree) return null;
    if (degree>2) branched=true;
    if (degree===1) tips.push(p);
    count++;
  }
  if (branched) return crossing(mask,width,height,tips,stride);
  if (tips.length!==2 || count<8) return null;
  const route=[];
  let p=tips[0],previous=-1,total=0;
  while (p!==undefined && route.length<=count) {
    const x=p%stride-.5, y=Math.floor(p/stride)-.5;
    const last=route.at(-1);
    if (last) total+=Math.hypot(x-last.x,y-last.y);
    route.push({x,y,length:total});
    const next=neighbors(p,previous)[0];previous=p;p=next;
  }
  if (route.length!==count || total*total<area*5) return null;
  function marked(x,y) {
    const col=Math.floor(x),row=Math.floor(y);
    return col>=0 && col<width && row>=0 && row<height && mask[row*width+col];
  }
  const spacing=Math.max(2.5,Math.min(6,total/24));
  const samples=[];
  let nextLength=0, impliedArea=0;
  for (let i=0;i<route.length;i++) {
    const center=route[i];
    if (i+1!==route.length && center.length<nextLength) continue;
    nextLength=center.length+spacing;
    const a=route[Math.max(0,i-2)], b=route[Math.min(route.length-1,i+2)];
    const dx=b.x-a.x, dy=b.y-a.y, length=Math.hypot(dx,dy);
    if (!length) continue;
    const nx=-dy/length, ny=dx/length;
    let left=0, right=0;
    while (left<32 && marked(center.x+nx*(left+.2),center.y+ny*(left+.2))) left+=.25;
    while (right<32 && marked(center.x-nx*(right+.2),center.y-ny*(right+.2))) right+=.25;
    if (left>=32 || right>=32) return null;
    const radius=Math.max(.35,(left+right)/2);
    const sample={x:center.x+nx*(left-right)/2,y:center.y+ny*(left-right)/2,r:radius};
    const last=samples.at(-1);
    if (last) impliedArea+=Math.hypot(sample.x-last.x,sample.y-last.y)*(last.r+sample.r);
    samples.push(sample);
  }
  if (samples.length<3 || impliedArea/area<.72 || impliedArea/area>1.24) return null;
  return {...fitStroke(samples),outline:maskOutline(mask,width,height)};
}
