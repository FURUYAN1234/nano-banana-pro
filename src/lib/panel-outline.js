// All contours use native page coordinates at pixel edges. Scan lines pass
// through pixel centres so a slanted edge has the same mask after a PNG round trip.
function checkedRing(points, page) {
  if (!Array.isArray(points) || points.length < 3 || points.length > 96
    || points.some(p => !Array.isArray(p) || p.length !== 2 || !p.every(Number.isSafeInteger)
      || p[0] < 0 || p[0] > page.width || p[1] < 0 || p[1] > page.height)) {
    throw new RangeError('輪郭には画像の内側の3点以上を指定してください。');
  }
  const ring = points.map(([x,y]) => [x,y]);
  const cross = (a,b,c) => (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]);
  const on = (a,b,c) => cross(a,b,c) === 0 && c[0] >= Math.min(a[0],b[0]) && c[0] <= Math.max(a[0],b[0])
    && c[1] >= Math.min(a[1],b[1]) && c[1] <= Math.max(a[1],b[1]);
  let area = 0;
  for (let i=0; i<ring.length; i++) {
    const a=ring[i], b=ring[(i+1)%ring.length];
    area += a[0]*b[1] - b[0]*a[1];
    if (a[0]===b[0] && a[1]===b[1]) throw new RangeError('輪郭の同じ点が重複しています。');
    for (let j=i+2; j<ring.length; j++) {
      if (i===0 && j===ring.length-1) continue;
      const c=ring[j], d=ring[(j+1)%ring.length];
      if ((cross(a,b,c)*cross(a,b,d)<0 && cross(c,d,a)*cross(c,d,b)<0)
        || on(a,b,c) || on(a,b,d) || on(c,d,a) || on(c,d,b)) {
        throw new RangeError('輪郭が交差しています。縁に沿って順に点を指定してください。');
      }
    }
  }
  if (Math.abs(area)<2) throw new RangeError('輪郭の面積が小さすぎます。');
  return ring;
}

export function outlinedRegion(page, points, exclusions = []) {
  if (!Array.isArray(exclusions) || exclusions.length>16) throw new RangeError('除外領域の数が不正です。');
  const outline = checkedRing(points, page);
  const xs = outline.map(p=>p[0]), ys = outline.map(p=>p[1]);
  const x=Math.min(...xs), y=Math.min(...ys);
  const region = {x, y, width:Math.max(...xs)-x, height:Math.max(...ys)-y, outline,
    exclusions:exclusions.map(hole=>{
      if (Array.isArray(hole)) return checkedRing(hole,page);
      if (!Array.isArray(hole?.exclusions) || hole.exclusions.length>16) throw new RangeError('除外範囲の輪郭が不正です。');
      return {outline:checkedRing(hole.outline,page),exclusions:hole.exclusions.map(ring=>checkedRing(ring,page))};
    })};
  if (!panelRowSpans(region).some(row=>row.length)) throw new RangeError('除外後の修正範囲が空です。');
  return region;
}

function ringIntervals(ring, y) {
  const cuts=[];
  for (let i=0; i<ring.length; i++) {
    const [ax,ay]=ring[i], [bx,by]=ring[(i+1)%ring.length];
    if ((ay>y)!==(by>y)) cuts.push(ax+(y-ay)*(bx-ax)/(by-ay));
  }
  cuts.sort((a,b)=>a-b);
  const spans=[];
  for (let i=0; i+1<cuts.length; i+=2) {
    const left=Math.ceil(cuts[i]-.5), right=Math.ceil(cuts[i+1]-.5);
    if (right>left) spans.push([left,right]);
  }
  return spans;
}

function visibleIntervals(shape,y) {
  if (Array.isArray(shape)) return ringIntervals(shape,y);
  if (!shape.outline) return [[shape.x,shape.x+shape.width]];
  let spans=ringIntervals(shape.outline,y);
  for (const hole of shape.exclusions || []) {
    for (const [left,right] of visibleIntervals(hole,y)) {
      spans=spans.flatMap(([a,b])=>[
        ...(a<Math.min(b,left)?[[a,Math.min(b,left)]]:[]),
        ...(Math.max(a,right)<b?[[Math.max(a,right),b]]:[]),
      ]);
    }
  }
  return spans;
}

export function panelRowSpans(region) {
  return Array.from({length:region.height}, (_,row)=>visibleIntervals(region,region.y+row+.5));
}

export function frameAtPagePoint(frames, x, y) {
  const pixelX = Math.floor(x), pixelY = Math.floor(y);
  let hit = null;
  for (const frame of frames) {
    const region = frame.region;
    if (pixelX < region.x || pixelX >= region.x + region.width ||
        pixelY < region.y || pixelY >= region.y + region.height) continue;
    if (!visibleIntervals(region, pixelY + .5).some(([left, right]) => pixelX >= left && pixelX < right)) continue;
    if (!hit || region.width * region.height < hit.region.width * hit.region.height) hit = frame;
  }
  return hit;
}

// An unnumbered crop and an explicitly traced story panel can coexist. Give the
// old visual candidate a separate selection index instead of inventing its number.
export function applyManualPanel(previous, result, sourceIndex) {
  if (!previous?.frames.length) return result;
  const edited = { ...result.frames[0], selectionMethod: 'manual' };
  const replaced = previous.frames.find(item => item.panelNumber === edited.panelNumber)
    ?? previous.frames.find(item => item.index === sourceIndex && item.panelNumber == null);
  const alternate = Math.max(edited.index, ...previous.frames.map(item => item.index)) + 1;
  const frames = previous.frames.filter(item => item !== replaced).map(item => {
    if (item.index !== edited.index) return item;
    return { ...item, index: alternate, rangeNumber: item.rangeNumber ?? item.index + 1 };
  });
  frames.push(edited);
  if (previous.readingOrderConfirmed) frames.sort((a,b) => a.panelNumber - b.panelNumber);
  return { ...previous, needsOutline: false, frames };
}

export function regionOutline(region) {
  if (region.outline) return region.outline;
  const {x, y, width, height} = region;
  return [[x,y],[x+width,y],[x+width,y+height],[x,y+height]];
}

export const ringPath = points => points.length ? 'M' + points.map(p => p.join(',')).join('L') + 'Z' : '';
export const shapePath = shape => Array.isArray(shape) ? ringPath(shape)
  : [ringPath(regionOutline(shape)), ...(shape.exclusions || []).map(shapePath)].join(' ');

function shareVisiblePixels(a,b) {
  if (a.x>=b.x+b.width || b.x>=a.x+a.width) return false;
  const end=Math.min(a.y+a.height,b.y+b.height);
  for (let y=Math.max(a.y,b.y); y<end; y++) {
    const other=visibleIntervals(b,y+.5);
    if (visibleIntervals(a,y+.5).some(([left,right])=>other.some(([x1,x2])=>left<x2 && x1<right))) return true;
  }
  return false;
}

export function outsidePanelMatches(a,b,region) {
  if (a.width!==b.width || a.height!==b.height) return false;
  const rows=panelRowSpans(region);
  const matches=(start,end)=>{
    for (let i=start*4;i<end*4;i++) if (a.data[i]!==b.data[i]) return false;
    return true;
  };
  for (let y=0; y<a.height; y++) {
    const start=y*a.width;
    let x=0;
    for (const [left,right] of rows[y-region.y] || []) {
      if (!matches(start+x,start+left)) return false;
      x=right;
    }
    if (!matches(start+x,start+a.width)) return false;
  }
  return true;
}

export function regionsFromVisualContours(page, count, observation) {
  const frames=observation?.frames;
  if (observation?.complete!==true || !Array.isArray(frames) || frames.length!==count
    || new Set(frames.map(f=>f?.panel)).size!==count) throw new Error('全コマの輪郭を判別できません。画像上で修正範囲を指定できます。');
  const toPixels=ring=>{
    if (!Array.isArray(ring) || ring.some(p=>!Array.isArray(p) || p.length!==2
      || p.some(n=>!Number.isFinite(n) || n<0 || n>1))) throw new Error('コマ輪郭の座標を確認できません。');
    return ring.map(([x,y])=>[Math.round(x*page.width), Math.round(y*page.height)]);
  };
  const measured=frames.map(f=>{
    if (!Number.isInteger(f.panel) || f.panel<1 || f.panel>count || !Array.isArray(f.exclusions)
      || !Object.hasOwn(f,'insetOf') || (f.insetOf!==null && (!Number.isInteger(f.insetOf)
        || f.insetOf<1 || f.insetOf>count || f.insetOf===f.panel))) throw new Error('コマの番号または除外範囲を確認できません。');
    return {panel:f.panel,insetOf:f.insetOf,region:outlinedRegion(page,toPixels(f.outline),f.exclusions.map(toPixels))};
  });
  const contains=(outer,inner)=>inner.x>=outer.x && inner.y>=outer.y
    && inner.x+inner.width<=outer.x+outer.width && inner.y+inner.height<=outer.y+outer.height
    && panelRowSpans({...inner, exclusions:[]}).every((spans,row)=>{
      const parentSpans=ringIntervals(outer.outline,inner.y+row+.5);
      return spans.every(([left,right])=>parentSpans.some(([a,b])=>a<=left && right<=b));
    });
  for (const f of measured) {
    if (f.insetOf!==null) {
      const parent=measured.find(item=>item.panel===f.insetOf);
      if (parent.insetOf!==null || !contains(parent.region,f.region)) throw new Error('差し込みコマと親コマの位置が一致しません。');
    }
  }
  return measured.sort((a,b)=>a.panel-b.panel).map(({panel,insetOf,region})=>{
    const exclusions=[...region.exclusions];
    let ambiguousOverlap=false;
    for (const other of measured) {
      if (other.panel===panel || other.panel===insetOf) continue;
      if (other.insetOf===panel) {
        exclusions.push(other.region.outline);
      } else if (shareVisiblePixels(region,other.region)) {
        // Preserve the other panel's actual ink. Its holes can contain the
        // selected panel's own foreground, including a finger past the gutter.
        const {outline,exclusions:holes}=other.region;
        exclusions.push(holes.length?{outline,exclusions:holes}:outline);
        ambiguousOverlap=true;
      }
    }
    return { index:panel-1, panelNumber:panel, ...(ambiguousOverlap?{ambiguousOverlap:true}:{}),
      region:outlinedRegion(page,region.outline,exclusions) };
  });
}
