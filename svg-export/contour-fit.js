// Fit closed pixel boundaries in image coordinates. Sharp structural corners and opposite
// windings (holes) survive. Filtering samples by arc length decouples a path from the pixel grid.
export function fitContour(points, edgeCrossing) {
  const n = points.length;
  if (n < 3) return '';
  const fmt = value => String(Math.round(value * 100) / 100);
  const xy = point => fmt(point[0]) + ' ' + fmt(point[1]);
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (!edgeCrossing && n === 4 && points.every(([x,y], i) => x === points[(i+1)%4][0] || y === points[(i+1)%4][1])) {
    // True straight-edged rectangles stay straight, including rectangular counters.
    if (Math.max(distance(points[0], points[1]), distance(points[1], points[2])) <= 2) {
      const mid = (a,b) => [(a[0]+b[0])/2,(a[1]+b[1])/2];
      let d = 'M' + xy(mid(points[3], points[0]));
      for (let i=0; i<4; i++) d += 'Q' + xy(points[i]) + ' ' + xy(mid(points[i], points[(i+1)%4]));
      return d + 'Z';
    }
    let d = 'M' + xy(points[0]);
    for (let i=1; i<4; i++) {
      const dx=points[i][0]-points[i-1][0], dy=points[i][1]-points[i-1][1];
      d += dx ? 'h'+dx : 'v'+dy;
    }
    return d+'Z';
  }
  const length = points.reduce((sum,p,i) => {
    const q=points[(i+1)%n]; return sum+Math.abs(q[0]-p[0])+Math.abs(q[1]-p[1]);
  },0);
  const Samples=edgeCrossing ? Float64Array : Int32Array;
  const xs=new Samples(length),ys=new Samples(length),pin=new Uint8Array(length);
  let index=0;
  for (let i=0;i<n;i++) {
    const a=points[i], b=points[(i+1)%n], prev=points[(i+n-1)%n];
    const dx=Math.sign(b[0]-a[0]),dy=Math.sign(b[1]-a[1]);
    const steps=Math.abs(b[0]-a[0])+Math.abs(b[1]-a[1]);
    if (steps>=3 && distance(prev,a)>=3) pin[index]=1;
    for (let k=0;k<steps;k++,index++) {xs[index]=a[0]+dx*k;ys[index]=a[1]+dy*k;}
  }
  const wrap = i => (i+length)%length;
  if (edgeCrossing) {
    // Each edge of the selected pixel ring crosses the half-ink contour once.
    // Connect those actual crossings (marching squares) before simplifying.
    // Intersecting displacements at a grid corner would widen thin T-junctions.
    const gridX=xs.slice(), gridY=ys.slice();
    pin.fill(0);
    for (let i=0; i<length; i++) {
      const next=wrap(i+1);
      const crossing=edgeCrossing(gridX[i],gridY[i],gridX[next],gridY[next]);
      xs[i]=crossing[0]; ys[i]=crossing[1];
    }
  }
  const reach=Math.min(5,Math.floor((length-1)/4));
  const turn=new Float32Array(length);
  if (reach>=2) {
    for (let i=0;i<length;i++) {
      const p=wrap(i-reach),q=wrap(i+reach);
      const dx=xs[i]-xs[p],dy=ys[i]-ys[p],ex=xs[q]-xs[i],ey=ys[q]-ys[i];
      const scale=Math.hypot(dx,dy)*Math.hypot(ex,ey);
      if(scale)turn[i]=1-(dx*ex+dy*ey)/scale;
    }
    // A cusp or a corner still turns over several pixels; a step on a diagonal does not.
    for (let i=0;i<length;i++) {
      if(turn[i]<.80 || pin[i])continue;
      let peak=true;
      for(let k=1;k<=Math.min(3,reach);k++) {
        if (pin[wrap(i-k)] || pin[wrap(i+k)] || turn[wrap(i-k)]>=turn[i] || turn[wrap(i+k)]>turn[i]) {peak=false;break;}
      }
      if (peak)pin[i]=1;
    }
  }
  const x=new Float64Array(length),y=new Float64Array(length);
  const weights=edgeCrossing ? [1,.28] : [1,.86,.57,.29,.12], radius=Math.min(weights.length-1,reach);
  for (let i=0;i<length;i++) {
    let sx=xs[i],sy=ys[i],weight=1;
    if (!pin[i]) for(const side of [-1,1]) {
      for(let k=1;k<=radius;k++) {
        const j=wrap(i+side*k),w=weights[k];
        sx+=xs[j]*w;sy+=ys[j]*w;weight+=w;
        if(pin[j])break;
      }
    }
    x[i]=sx/weight;y[i]=sy/weight;
  }
  const keep=pin.slice();
  let start=keep.indexOf(1);
  if(start<0) {
    start=0;
    for (let i=1;i<length;i++) if(x[i]<x[start] || (x[i]===x[start] && y[i]<y[start]))start=i;
    keep[start]=1;
  }
  if(keep.indexOf(1,start+1)<0 && keep.lastIndexOf(1)===start) {
    let far=start,max=0;
    for(let i=0;i<length;i++) { const d=(x[i]-x[start])**2+(y[i]-y[start])**2;if (d>max) {max=d;far=i;} }
    keep[far]=1;
  }
  const anchors=[];
  for(let k=0;k<length;k++)if(keep[wrap(start+k)])anchors.push(start+k);
  anchors.push(start+length);
  const stack=[];
  for(let i=1;i<anchors.length;i++)stack.push([anchors[i-1],anchors[i]]);
  // Maximum distance to the simplified polyline in source pixels.
  const tolerance=length<24 ? .20 : edgeCrossing ? .23 : .42;
  while(stack.length) {
    const [a,b]=stack.pop(),p=a%length,q=b%length;
    const dx=x[q]-x[p],dy=y[q]-y[p],norm=dx*dx+dy*dy;
    let far=-1,max=tolerance*tolerance;
    for(let k=a+1;k<b;k++) {
      const j=k%length,ex=x[j]-x[p],ey=y[j]-y[p];
      const t=norm ? Math.max(0,Math.min(1,(ex*dx+ey*dy)/norm)) : 0;
      const d=(ex-t*dx)**2+(ey-t*dy)**2;
      if(d>max) {max=d;far=k;}
    }
    if(far>=0) {keep[far%length]=1;stack.push([a,far],[far,b]);}
  }
  const vertices=[];
  for(let i=0;i<length;i++)if(keep[i])vertices.push({p:[x[i],y[i]],sharp:!!pin[i]});
  if(vertices.length<3) return 'M'+points.map(xy).join('L')+'Z';
  const pieces=vertices.map(({p,sharp},i)=>{
    const prev=vertices[(i+vertices.length-1)%vertices.length].p,next=vertices[(i+1)%vertices.length].p;
    const al=distance(prev,p),bl=distance(p,next);
    if(sharp || !al || !bl)return {entry:p,p,exit:p,sharp:true};
    const ax=(prev[0]-p[0])/al,ay=(prev[1]-p[1])/al,bx=(next[0]-p[0])/bl,by=(next[1]-p[1])/bl;
    // Limit corner rounding by perpendicular error while retaining a common tangent.
    const turn=Math.hypot(ax+bx,ay+by);
    const trim=Math.min(.5*al,.5*bl,(edgeCrossing ? .60 : 1.05)/Math.max(.001,turn));
    return {p,entry:[p[0]+ax*trim,p[1]+ay*trim],exit:[p[0]+bx*trim,p[1]+by*trim],sharp:false};
  });
  const parts=['M',xy(pieces[pieces.length-1].exit)];
  for(const v of pieces) {
    parts.push('L',xy(v.entry));
    if(!v.sharp)parts.push('Q',xy(v.p),' ',xy(v.exit));
  }
  return parts.join('')+'Z';
}

// Fit centre position and width together so a straight pen line stays easy to edit.
// Both tolerances are in source pixels; endpoints and sustained changes of width survive.
export function fitStroke(samples) {
  const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
  const last = samples.length-1;
  const smooth = samples.map((point,i) => {
    if (!i || i===last) return point;
    const prev=samples[i-1], next=samples[i+1];
    const left=distance(prev,point), right=distance(point,next);
    const t=left/(left+right||1);
    const x=prev.x+t*(next.x-prev.x), y=prev.y+t*(next.y-prev.y);
    const r=prev.r+t*(next.r-prev.r);
    return {x:point.x+.45*(Math.abs(x-point.x)<.7?x-point.x:0),
      y:point.y+.45*(Math.abs(y-point.y)<.7?y-point.y:0),
      r:point.r+.45*(Math.abs(r-point.r)<.65?r-point.r:0)};
  });
  const length=new Float64Array(smooth.length);
  for (let i=1;i<=last;i++) length[i]=length[i-1]+distance(smooth[i-1],smooth[i]);
  const maxInterval=Math.min(64,length[last]/2);
  const keep=new Uint8Array(smooth.length);
  keep[0]=keep[last]=1;
  const segments=[[0,last]];
  while (segments.length) {
    const [a,b]=segments.pop();
    if (b-a<=1) continue;
    const span=length[b]-length[a], start=smooth[a], end=smooth[b];
    let peak=-1, maxError=1, middle=a+1;
    for (let i=a+1;i<b;i++) {
      const t=span?(length[i]-length[a])/span:0, p=smooth[i];
      const error=Math.max(Math.hypot(p.x-start.x-t*(end.x-start.x),p.y-start.y-t*(end.y-start.y))/.45,
        Math.abs(p.r-start.r-t*(end.r-start.r))/.35);
      if (error>maxError) {peak=i;maxError=error;}
      if (Math.abs(length[i]-length[a]-span/2)<Math.abs(length[middle]-length[a]-span/2)) middle=i;
    }
    if (peak<0 && span>maxInterval) peak=middle;
    if (peak>=0) {keep[peak]=1;segments.push([a,peak],[peak,b]);}
  }
  const knots=smooth.filter((_,i)=>keep[i]);
  const decimal=n=>String(Math.round(n*100)/100);
  let center='M'+decimal(knots[0].x)+' '+decimal(knots[0].y);
  for (let i=1;i<knots.length;i++) {
    const a=knots[i-1],b=knots[i],prev=knots[Math.max(0,i-2)],next=knots[Math.min(knots.length-1,i+1)];
    // Tangent lengths follow this segment even when successive knots have very different spacing.
    const third=distance(a,b)/3, left=third/(distance(prev,b)||1), right=third/(distance(a,next)||1);
    const controls=[a.x+(b.x-prev.x)*left,a.y+(b.y-prev.y)*left,b.x-(next.x-a.x)*right,b.y-(next.y-a.y)*right,b.x,b.y];
    center+='C'+controls.map(decimal).join(' ');
  }
  return {samples:knots,center};
}
