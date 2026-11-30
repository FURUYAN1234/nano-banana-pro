// Propose rectangles only when each edge is independently visible next to
// lighter paper. A hand can interrupt a rule without merging the two frames.
function observedRules(along, across, tone, sign) {
  const candidates=[];
  for (let a=0; a<across; a++) {
    const prefix=new Uint16Array(along+1);
    let run=0, longest=0, darkness=0;
    for (let b=0; b<along; b++) {
      const at=offset=>tone(Math.min(across-1,Math.max(0,a+offset)),b);
      const ink=Math.min(at(-1),at(0),at(1));
      const exterior=Math.max(at(2*sign),at(3*sign),at(4*sign),at(5*sign));
      const edge=ink<178 && exterior>220;
      run=edge?run+1:0;
      longest=Math.max(longest,run);
      prefix[b+1]=prefix[b]+Number(edge);
      if (edge) darkness+=255-at(0);
    }
    if (longest>=Math.max(8,along*.08)) {
      candidates.push({pos:a,prefix,score:longest+prefix[along]+darkness/255});
    }
  }
  // Different rows of one thick/antialiased stroke describe the same edge.
  const distinct=[];
  for (const rule of candidates.sort((a,b)=>b.score-a.score)) {
    if (distinct.every(other=>Math.abs(other.pos-rule.pos)>2)) distinct.push(rule);
    if (distinct.length===32) break;
  }
  return distinct;
}

export function findRuledEditFrames(pixels,count) {
  const stride=Math.max(1,Math.ceil(Math.max(pixels.width,pixels.height)/720));
  const width=Math.ceil(pixels.width/stride), height=Math.ceil(pixels.height/stride);
  const tones=new Float32Array(width*height);
  const samples=new Uint32Array(width*height);
  for (let y=0; y<pixels.height; y++) {
    const row=Math.floor(y/stride)*width;
    for (let x=0; x<pixels.width; x++) {
      const i=(y*pixels.width+x)*4, cell=row+Math.floor(x/stride), d=pixels.data;
      const alpha=d[i+3]/255;
      tones[cell]+=(d[i]*.213+d[i+1]*.715+d[i+2]*.072)*alpha+255*(1-alpha);
      samples[cell]++;
    }
  }
  for (let i=0;i<tones.length;i++) tones[i]/=samples[i];
  const horizontal=(y,x)=>tones[y*width+x], vertical=(x,y)=>tones[y*width+x];
  const tops=observedRules(width,height,horizontal,-1), bottoms=observedRules(width,height,horizontal,1);
  const lefts=observedRules(height,width,vertical,-1), rights=observedRules(height,width,vertical,1);
  const coverage=(rule,a,b)=>(rule.prefix[b+1]-rule.prefix[a])/(b+1-a);
  const candidates=[];
  for (const left of lefts) for (const right of rights) {
    const x=left.pos,r=right.pos,w=r-x+1;
    if (w<width*.12) continue;
    const upper=tops.filter(line=>coverage(line,x,r)>=.74), lower=bottoms.filter(line=>coverage(line,x,r)>=.74);
    for (const top of upper) for (const bottom of lower) {
      const y=top.pos,b=bottom.pos,h=b-y+1;
      if (h<height*.075 || w*h<width*height*.012 || coverage(left,y,b)<.74 || coverage(right,y,b)<.74) continue;
      const box={x,y,r:r+1,b:b+1};
      if (!candidates.some(c=>['x','y','r','b'].every(k=>Math.abs(c[k]-box[k])<=3))) candidates.push(box);
      if (candidates.length>180) return [];
    }
  }
  const leaves=candidates.filter(c=>!candidates.some(d=>c!==d && d.x>=c.x-2 && d.r<=c.r+2
    && d.y>=c.y-2 && d.b<=c.b+2 && (d.b-d.y)*(d.r-d.x)<.9*(c.b-c.y)*(c.r-c.x)));
  // A double rule can produce two nearly identical rectangles. Prefer its
  // inner edge so an edit does not paint the adjacent gutter.
  const distinct=[];
  for (const frame of leaves.sort((a,b)=>(a.r-a.x)*(a.b-a.y)-(b.r-b.x)*(b.b-b.y))) {
    const columnTolerance=Math.min(8,(frame.r-frame.x)*.04);
    const rowTolerance=Math.min(8,(frame.b-frame.y)*.04);
    if (!distinct.some(other=>Math.abs(frame.x-other.x)<=columnTolerance && Math.abs(frame.r-other.r)<=columnTolerance
      && Math.abs(frame.y-other.y)<=rowTolerance && Math.abs(frame.b-other.b)<=rowTolerance)) distinct.push(frame);
  }
  if (distinct.length!==count || distinct.some((a,i)=>distinct.slice(i+1).some(b=>
    Math.min(a.r,b.r)>Math.max(a.x,b.x) && Math.min(a.b,b.b)>Math.max(a.y,b.y)))) return [];
  return distinct.map(({x,y,r,b})=>({x:x*stride,y:y*stride,
    width:Math.min(pixels.width,r*stride)-x*stride,height:Math.min(pixels.height,b*stride)-y*stride}));
}
