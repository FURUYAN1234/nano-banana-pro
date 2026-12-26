// A pale or unruled panel can leave an internal gutter as the first dark
// line. Only expand an existing proposal across a sustained band of artwork
// that meets the paper on both sides of the page. A title, a balloon or
// a narrow protrusion on its own is not evidence of a whole panel.
function outsidePanel(data,width,height,frame,fromBottom) {
  const start=fromBottom?height-frame.y-frame.h:frame.y;
  const depth=Math.max(4,Math.ceil(height*.025));
  if(start<depth*2)return;
  let run=0,edge=-1;
  for(let i=0;i<start-depth;i++){
    const y=fromBottom?height-1-i:i;
    let count=0,left=0,right=0;
    for(let x=0,k=4*(y*width+frame.x);x<frame.w;x++,k+=4){
      if(data[k+3]<160||data[k]*3+data[k+1]*6+data[k+2]>=2350)continue;
      count++;
      if(x<frame.w*.25)left++;
      if(x>=frame.w*.75)right++;
    }
    const across=left>frame.w*.06&&right>frame.w*.06;
    if(!across||count<frame.w*(run ? .34 : .55)){run=0;continue;}
    if(!run)edge=i;
    if(++run>=depth){
      if(!edge)return false;
      if(!fromBottom){frame.h+=frame.y-edge;frame.y=edge;}
      else frame.h=height-edge-frame.y;
      return true;
    }
  }
}

// A single grey pixel row at the canvas edge can become a visible rule
// after enlargement. Require an uninterrupted neutral seam and a white
// gap on the inside. Perpendicular seams can meet at the corners.
function canvasSeam(data,start,along,inward,length,gap){
  if(gap<5)return 0;
  for(let i=0;i<length;i++){
    const corner=i<2||i>=length-2;
    for(let j=0;j<4;j++){
      const k=(start+i*along+j*inward)*4;
      const low=Math.min(data[k],data[k+1],data[k+2]);
      if(data[k+3]!==255||Math.max(data[k],data[k+1],data[k+2])-low>8)return 0;
      if(j===0){
        if(low<140||low>235)return 0;
      }else if(low<(corner?140:j===1?235:248))return 0;
    }
  }
  return 2;
}

// A proposal only. Long, interrupted rules at opposite sides are evidence of
// a framed page. A dark background or a line at the canvas edge is ambiguous.
export function suggestPanelFrame({data,width,height}) {
  if(width<48||height<48||width*height>32e6||data.length!==width*height*4)return null;
  const cols=new Uint32Array(width),rows=new Uint32Array(height);
  for(let y=0,k=0;y<height;y++)for(let x=0;x<width;x++,k+=4) {
    if(data[k+3]>=160&&data[k]*3+data[k+1]*6+data[k+2]<950){cols[x]++;rows[y]++;}
  }
  function candidates(counts,length) {
    const n=counts.length;
    const bands=[];
    for(let i=0;i<n;i++){
      if(counts[i]<length*.38)continue;
      const start=i;
      let peak=counts[i];
      while(i+1<n&&counts[i+1]>=length*.38){i++;peak=Math.max(peak,counts[i]);}
      if(start<1||i>=n-1||peak<length*.49)continue;
      if(i-start+1>Math.max(4,n*.027)){
        // A dark drawing may join the outer rule. Keep only a narrow peak
        // at the paper-facing edge, and require a drop inside the picture.
        const left=start<n*.3;
        if((!left&&i<=n*.7)||peak<length*.70)continue;
        const step=left?1:-1,edge=left?start:i;
        const limit=Math.max(3,Math.round(n*.013));
        let k=edge;
        while(Math.abs(k-edge)<limit&&counts[k]<peak*.81)k+=step;
        if(Math.abs(k-edge)>Math.max(1,Math.round(n*.002)))continue;
        while(Math.abs(k-edge)<limit&&counts[k]>=peak*.72)k+=step;
        const size=Math.abs(k-edge);
        if(!size||size>=limit||counts[k]>peak*.7)continue;
        bands.push({start:left?start:k+1,end:left?k:i+1,peak,thickness:size});
        continue;
      }
      bands.push({start,end:i+1,peak,thickness:i-start+1});
    }
    const a=bands.find(b=>b.start<n*.3);
    const b=bands.findLast(b=>b.end>n*.7);
    if(!a||!b||b.start-a.end<n*.43)return null;
    // A page ornament can enclose both the title and the panel grid. Only
    // prefer a second pair when all four sides of the wrapper are continuous
    // and there is another long, narrow rule on each side of the artwork.
    const inside=bands.filter(band=>band.start>a.end&&band.end<b.start);
    return {outer:[a,b],inner:[inside[0],inside.at(-1)],continuous:Math.min(a.peak,b.peak)>=.91*length};
  }
  const horizontal=candidates(rows,width),vertical=candidates(cols,height);
  if(!vertical||!horizontal)return null;
  const [l,r]=vertical.inner,[t,b]=horizontal.inner;
  const [lo,ro]=vertical.outer,[to,bo]=horizontal.outer;
  const gap=(a,b,n)=>b.start>a.end&&b.start-a.end<=n*.035;
  // One side can be interrupted by an inset or a figure. Require all four
  // rules (>=49% from candidates) and strong evidence on the other three.
  // A displaced short stroke alone must not override a plain page frame.
  const supported=l&&t&&[l.peak/height,r.peak/height,t.peak/width,b.peak/width]
    .filter(fraction=>fraction>=.63).length>=3;
  const nested=vertical.continuous&&horizontal.continuous&&l&&t&&l!==r&&t!==b&&
    supported&&gap(lo,l,width)&&gap(r,ro,width)&&gap(b,bo,height)&&t.start-to.end<height*.18&&
    r.end-l.start>width*.68&&b.end-t.start>height*.65;
  const [left,right]=nested?vertical.inner:vertical.outer,[top,bottom]=nested?horizontal.inner:horizontal.outer;
  const panelFrame={x:left.start,y:top.start,w:right.end-left.start,h:bottom.end-top.start};
  if(!nested){
    const upper=outsidePanel(data,width,height,panelFrame,false);
    const lower=outsidePanel(data,width,height,panelFrame,true);
    if(upper===false||lower===false)return null;
  }
  const widths=[left,right,top,bottom].map(b=>b.thickness).sort((a,b)=>a-b);
  const found={panelFrame,strokePx:(widths[1]+widths[2])/2};
  if(nested){
    // A second, continuous rectangle is a page ornament, not a crop mark.
    // Stop inside its stroke and antialias fringe, before the actual panels.
    // Leave the title band and any art extending past the panel rules intact.
    const pad=Math.max(1,Math.ceil(Math.min(width,height)*.002));
    const inset=(outer,inner)=>Math.min(pad,Math.floor((inner.start-outer.end)/2));
    const x=lo.end+inset(lo,left),y=to.end+inset(to,top);
    const x2=ro.start-inset(right,ro),y2=bo.start-inset(bottom,bo);
    // Remove a faint parallel echo left by a scanned or generated border.
    // Only a contiguous strip of nearly neutral blank paper qualifies.
    // Even a single coloured or inked pixel stops the scan before that row.
    function fringe(start,step,span,stride,space){
      let cut=0;
      for(let n=0;n<Math.min(space,pad*3);n++){
        let pale=0;
        for(let k=(start+n*step)*4,end=k+span*stride*4;k<end;k+=stride*4){
          if(data[k+3]<160)continue;
          const low=Math.min(data[k],data[k+1],data[k+2]);
          if(low<240||Math.max(data[k],data[k+1],data[k+2])-low>8)return cut;
          if(low<250)pale++;
        }
        if(pale>span*.5)cut=n+1;
      }
      return cut;
    }
    const u=x+fringe(y*width+x,1,y2-y,width,left.start-x);
    const v=y+fringe(y*width+x,width,x2-x,1,top.start-y);
    const endX=x2-fringe(y*width+x2-1,-1,y2-y,width,x2-right.end);
    const endY=y2-fringe((y2-1)*width+x,-width,x2-x,1,y2-bottom.end);
    // A generated rule can bulge by a couple of pixels along only part
    // of its length. Keep the measured straight edge when the entire
    // margin contains only neutral ink attached to that rule. Reject
    // detached marks, colour, wider overhangs and isolated short marks.
    const limit=Math.min(3,Math.floor(found.strokePx/2));
    function attachedRule(first,along,outward,length,space){
      if(!limit||!space)return false;
      let joined=0,solid=0;
      const dark=k=>data[k+3]>=160&&data[k]*3+data[k+1]*6+data[k+2]<1600;
      for(let i=0;i<length;i++){
        const base=4*(first+i*along);
        let ink=false,attached=dark(base);
        for(let j=1;j<=space;j++){
          const k=base+j*outward*4;
          const low=Math.min(data[k],data[k+1],data[k+2]);
          if(data[k+3]<160||low>=240){attached=false;continue;}
          if(Math.max(data[k],data[k+1],data[k+2])-low>12)return false;
          if(low<160||(j===1&&attached&&low<220)){
            if(!attached||j>limit)return false;
            ink=true;
          }
          attached=attached&&low<160;
        }
        if(ink){
          joined++;
          if(dark(base-outward*4))solid++;
        }
      }
      return joined>=length*.03&&solid>=joined*.98;
    }
    function ruleEdge(first,along,outward,length,space){
      if(attachedRule(first,along,outward,length,space))return true;
      // A faint scan echo may be separated from a continuous black rule
      // by a white pixel. Require two intact rows of ink, an extended
      // antialiased rim, and no distinct colour or detached dark strokes.
      if(!limit||!space)return false;
      let solid=0,rim=0;
      const black=k=>data[k+3]>=160&&Math.max(data[k],data[k+1],data[k+2])<110;
      for(let i=0;i<length;i++){
        const base=4*(first+i*along),backed=black(base)&&black(base-4*outward);
        if(backed)solid++;
        if(i+1-solid>length*.02)return false;
        let attached=backed;
        for(let j=1;j<=space;j++){
          const k=base+j*outward*4;
          const low=Math.min(data[k],data[k+1],data[k+2]);
          if(data[k+3]<160||low>=240){attached=false;continue;}
          const chroma=Math.max(data[k],data[k+1],data[k+2])-low;
          if(j>limit+3||chroma>(j<=limit+1?45:16))return false;
          if(low<110&&(!attached||j>limit+1))return false;
          if(j===1&&backed&&low<220)rim++;
          attached=attached&&low<190;
        }
      }
      return rim>=length*.15;
    }
    const x0=ruleEdge(v*width+left.start,width,-1,endY-v,left.start-u)?left.start:u;
    const x1=ruleEdge(v*width+right.end-1,width,1,endY-v,endX-right.end)?right.end:endX;
    const y1=ruleEdge((bottom.end-1)*width+x0,1,width,x1-x0,endY-bottom.end)?bottom.end:endY;
    found.contentBox={x:x0,y:v,w:x1-x0,h:y1-v};
  }
  // A centred heading surrounded by white paper can be fitted independently.
  // Ignore the page border, and never move a balloon touching the first row.
  // Pages without a decorative rectangle have the same title band, starting
  // at the paper edge. Do not invent a wrapper or clip the rest of that band.
  const bandStart=nested?to.end:0;
  const panelTop=panelFrame.y;
  if(panelTop-bandStart>height*.045&&panelTop-bandStart<height*.18){
    const pad=Math.max(2,Math.ceil(width*.002));
    const x1=left.end+pad,x2=right.start-pad,y1=bandStart+pad,y2=panelTop-pad;
    const ink=new Uint32Array(width);
    let min=y2,max=y1;
    for(let y=y1;y<y2;y++)for(let x=x1;x<x2;x++){
      const k=(y*width+x)*4;
      if(data[k+3]>160&&Math.min(data[k],data[k+1],data[k+2])<190)ink[x]++;
    }
    const runs=[];
    for(let x=x1;x<x2;x++)if(ink[x]){
      if(!runs.length||x-runs.at(-1).end>width*.035)runs.push({start:x,end:x});
      runs.at(-1).end=x;
    }
    const group=runs.find(({start,end})=>start<width*.42&&end>width*.58&&start>width*.12&&end<width*.88);
    if(group){
      for(let y=y1;y<y2;y++)for(let x=group.start;x<=group.end;x++){
        const k=(y*width+x)*4;
        if(data[k+3]>160&&Math.min(data[k],data[k+1],data[k+2])<190){
          min=Math.min(min,y);max=Math.max(max,y);
        }
      }
      // y1 already excludes one pad below the wrapper. A title can start
      // there if the padding is genuinely blank, not part of a clipped glyph.
      let clearAbove=true;
      for(let y=min-pad;y<y1&&clearAbove;y++)for(let x=group.start-pad;x<=group.end+pad;x++){
        const k=(y*width+x)*4;
        if(data[k+3]>160&&Math.min(data[k],data[k+1],data[k+2])<220){clearAbove=false;break;}
      }
      // Without a wrapper, require an isolated, centred, wide block of ink.
      // A figure rising through the top rule must stay with its panel.
      const centered=Math.abs((group.start+group.end)/2-width/2)<width*.06;
      const isolatedHeading=nested||(centered&&group.end-group.start>2*(max-min));
      if(isolatedHeading&&clearAbove&&max<y2-pad&&max-min>height*.025){
        found.heading={x:group.start-pad,y:min-pad,w:group.end-group.start+1+pad*2,h:max-min+1+pad*2};
        // A title close to the decorative rule interrupts the ordinary
        // edge scan. Check both blank margins independently. This extra
        // strip may only be cleaned when the title itself is moved.
        const box=found.contentBox,head=found.heading;
        // Take a faint, neutral fringe along with an isolated title. Never
        // expand through a coloured mark, another dark stroke or a wrapper.
        if(!box){
          const paleRow=y=>{
            let pale=false;
            for(let x=head.x;x<head.x+head.w;x++){
              const k=(y*width+x)*4;
              if(data[k+3]<160)continue;
              const lo=Math.min(data[k],data[k+1],data[k+2]);
              if(lo<235||Math.max(data[k],data[k+1],data[k+2])-lo>8)return null;
              if(lo<249)pale=true;
            }
            return pale;
          };
          for(let i=0;i<pad&&head.y>0;i++){
            if(!paleRow(head.y)||paleRow(head.y-1)===null)break;
            head.y--;head.h++;
          }
        }
        if(box&&min<=box.y+pad&&head.x>box.x&&head.x+head.w<box.x+box.w){
          const edge=Math.min(box.y+3*pad,top.start);
          for(let y=box.y;y<edge;y++){
            let both=true;
            for(const [a,b] of [[box.x,head.x],[head.x+head.w,box.x+box.w]]){
              let pale=0;
              for(let x=a;x<b;x++){
                const k=4*(y*width+x);
                if(data[k+3]<160)continue;
                const lo=Math.min(data[k],data[k+1],data[k+2]);
                if(lo<240||Math.max(data[k],data[k+1],data[k+2])-lo>8){both=false;break;}
                if(lo<250)pale++;
              }
              if(pale<=(b-a)/2)both=false;
            }
            if(!both)break;
            head.paperTop=y+1;
          }
        }
      }
    }
  }
  if(!nested){
    const {x,y,w,h}=panelFrame;
    const l=canvasSeam(data,0,width,1,height,x);
    const r=canvasSeam(data,width-1,width,-1,height,width-x-w);
    const t=canvasSeam(data,0,1,width,width,y);
    const b=canvasSeam(data,(height-1)*width,1,-width,width,height-y-h);
    if(l||r||t||b)found.contentBox={x:l,y:t,w:width-l-r,h:height-t-b};
  }
  return found;
}

// Move the selected edges in source pixels. The opposite edge stays fixed
// even if the pointer crosses it or travels outside the displayed page.
export function adjustPanelFrame(frame,handle,dx,dy,width,height) {
  const clamp=(v,max)=>Math.max(0,Math.min(Math.round(v),max));
  const right=frame.x+frame.w,bottom=frame.y+frame.h;
  const x=handle.includes('w')?clamp(frame.x+dx,right-2):frame.x;
  const y=handle.includes('n')?clamp(frame.y+dy,bottom-2):frame.y;
  const x2=handle.includes('e')?Math.max(x+2,clamp(right+dx,width)):right;
  const y2=handle.includes('s')?Math.max(y+2,clamp(bottom+dy,height)):bottom;
  return {x,y,w:x2-x,h:y2-y};
}

export async function detectPanelFrame(source) {
  if(!/^(blob:|data:image\/(?:png|jpeg|webp);base64,)/i.test(source))return null;
  const bitmap=await createImageBitmap(await (await fetch(source)).blob());
  try {
    const {width,height}=bitmap;
    if(width*height>32e6||width>16384||height>16384)return null;
    const ctx=new OffscreenCanvas(width,height).getContext('2d');
    ctx.drawImage(bitmap,0,0);
    return suggestPanelFrame(ctx.getImageData(0,0,width,height));
  } finally {bitmap.close();}
}
