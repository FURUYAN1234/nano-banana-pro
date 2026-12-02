// Walk the boundary between marked and unmarked pixels. Opposite windings preserve holes.
export function maskOutline(mask, width, height) {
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
  const delta = [1, stride, -1, -stride];
  const pieces = [];
  for (let origin = 0; origin < edges.length; origin++) {
    while (edges[origin]) {
      let v = origin, direction = 31 - Math.clz32(edges[v] & -edges[v]), distance = 0;
      pieces.push('M', v % stride, ' ', Math.floor(v / stride));
      do {
        edges[v] &= ~(1 << direction);
        v += delta[direction];
        distance++;
        let next = (direction + 1) % 4;
        if (!(edges[v] & (1 << next))) next = direction;
        if (!(edges[v] & (1 << next))) next = (direction + 3) % 4;
        if (v === origin || next !== direction) {
          pieces.push(direction % 2 ? 'v' : 'h', direction < 2 ? distance : -distance);
          distance = 0;
        }
        direction = next;
      } while (v !== origin);
      pieces.push('Z');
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

const decimal = (n) => String(Math.round(n * 100) / 100);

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
  let count=0;
  for (let p=0;p<skeleton.length;p++) {
    if (!skeleton[p]) continue;
    const degree=neighbors(p,-1).length;
    if (!degree || degree>2) return null;
    if (degree===1) tips.push(p);
    count++;
  }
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
  let center='M'+decimal(samples[0].x)+' '+decimal(samples[0].y);
  for (let i=1;i<samples.length;i++) {
    const a=samples[i-1],b=samples[i],p=samples[Math.max(0,i-2)],n=samples[Math.min(samples.length-1,i+1)];
    const controls=[a.x+(b.x-p.x)/6,a.y+(b.y-p.y)/6,b.x-(n.x-a.x)/6,b.y-(n.y-a.y)/6,b.x,b.y];
    center+='C'+controls.map(decimal).join(' ');
  }
  return {samples,center,outline:maskOutline(mask,width,height)};
}
