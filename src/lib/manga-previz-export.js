import { projectRoomView } from './room-view.js';

export const MANGA_PREVIZ_REFERENCE_ROLE = 'background_3d_reference';
const KIND = 'manga_3d_previz';
const PNG_PREFIX = 'data:image/png;base64,';
const PNG_END = '\x00\x00\x00\x00IEND\xaeB\x60\x82';
const isSha256 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const integer = value => Number.isSafeInteger(value) && value >= 0;
const triple = value => Array.isArray(value) && value.length === 3
  && value.every(number=>Number.isFinite(number) && Math.abs(number) <= 100_000);
const layoutLabel = value => typeof value === 'string' && value.trim() && value.length <= 72
  && !/[\p{Cc}\p{Cf}<>]/u.test(value) && !/\b(?:sk-[A-Za-z\d_-]{16,}|AIza[A-Za-z\d_-]{16,}|Bearer\s+[A-Za-z\d._~-]{12,})/i.test(value);

function readPngSize(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(PNG_PREFIX) || dataUrl.length < PNG_PREFIX.length + 52) return null;
  try {
    const prefix = atob(dataUrl.slice(PNG_PREFIX.length,PNG_PREFIX.length + 32));
    if (!prefix.startsWith('\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR') || !atob(dataUrl.slice(-20)).endsWith(PNG_END)) return null;
    const bytes = Uint8Array.from(prefix,char=>char.charCodeAt(0));
    const header = new DataView(bytes.buffer);
    return {width:header.getUint32(16),height:header.getUint32(20)};
  } catch { return null; }
}

function normalizeRecord(value) {
  if (value?.format !== 1 || value.kind !== KIND || !layoutLabel(value.roomLayout?.id)
    || !Array.isArray(value.roomLayout.anchors) || !Array.isArray(value.panels)
    || value.panels.length < 2 || value.panels.length > 8) return null;
  const {width,height,mimeType,sha256} = value.image ?? {};
  if (mimeType !== 'image/png' || !integer(width) || !integer(height) || !width || !height
    || width > 4096 || height > 4096 || (sha256 !== undefined && !isSha256(sha256))) return null;
  const {id} = value.roomLayout;
  const anchors = value.roomLayout.anchors.map(anchor=>{
    if (!layoutLabel(anchor?.name) || !triple(anchor.center) || !triple(anchor.size) || anchor.size.some(size=>size<=0)) return null;
    const {name,center,size,kind} = anchor;
    return {name,center:[...center],size:[...size],...(['wall','floor'].includes(kind)?{kind}:{})};
  });
  if (!anchors.length || anchors.length > 24 || anchors.some(anchor=>!anchor)) return null;
  const roomLayout = {id,anchors};
  const panels = [];
  for (const entry of value.panels) {
    const {num,frame,roomView} = entry ?? {};
    if (!integer(num) || num < 1 || num > 8 || !frame || roomView?.room !== id) return null;
    const previous = panels.at(-1);
    if (previous && previous.num >= num) return null;
    const {x,y,width:w,height:h} = frame;
    if (![x,y,w,h].every(integer) || !w || !h || x+w>width || y+h>height
      || (previous && y < previous.frame.y+previous.frame.height)) return null;
    const {from,at,cutaway,projection} = roomView;
    const {hfov=55,rollDeg=0} = roomView;
    if (!triple(from) || !triple(at) || !Number.isFinite(hfov) || !Number.isFinite(rollDeg)
      || (cutaway !== undefined && (!Array.isArray(cutaway) || !cutaway.every(layoutLabel)))) return null;
    const view = {room:id,from:[...from],at:[...at],hfov,rollDeg:rollDeg%360,
      ...(cutaway === undefined ? {} : {cutaway:[...cutaway]}),...(projection===undefined?{}:{projection})};
    try { projectRoomView(roomLayout,view); } catch { return null; }
    panels.push({num,frame:{x,y,width:w,height:h},roomView:view});
  }
  return {format:1,kind:KIND,roomLayout,image:{mimeType,width,height,...(sha256?{sha256}:{})},panels};
}

export function createMangaPrevizRecord(plan,sheet) {
  const imageSize = readPngSize(sheet?.dataUrl);
  if (!imageSize || imageSize.width !== sheet.width || imageSize.height !== sheet.height
    || !Array.isArray(plan?.rooms) || !Array.isArray(plan.shots) || !Array.isArray(sheet.frames)
    || !Array.isArray(sheet.panels) || sheet.panels.length !== sheet.frames.length) return null;
  const room = plan.rooms.find(value=>value?.id === sheet.room);
  if (!Array.isArray(room?.anchors)) return null;
  const anchors = room.anchors.filter(anchor=>triple(anchor?.center) && triple(anchor?.size) && anchor.size.every(size=>size>0));
  const panels = sheet.frames.map((frame,index)=>{
    const num = sheet.panels[index];
    const roomView = plan.shots.find(shot=>shot?.num === num)?.view;
    return num === frame?.num ? {num,frame,roomView} : null;
  });
  return normalizeRecord({format:1,kind:KIND,roomLayout:{id:room.id,anchors},image:{mimeType:'image/png',...imageSize},panels});
}

// Only inspect the actual attachments on the selected generation history item.
// Browser snapshots hold a data URL. MCP snapshots hold the corresponding immutable asset.
export function selectMangaPrevizExport(inputImages) {
  if (!Array.isArray(inputImages)) return null;
  const attachments = inputImages.filter(item=>item?.role === MANGA_PREVIZ_REFERENCE_ROLE);
  if (attachments.length !== 1) return null;
  const [{dataUrl,previz}] = attachments;
  const record = normalizeRecord(previz);
  if (!record) return null;
  const {width,height,sha256} = record.image;
  if (typeof dataUrl === 'string') {
    const size = readPngSize(dataUrl);
    return size?.width === width && size.height === height ? {dataUrl,record} : null;
  }
  if (dataUrl?.__mangaAsset !== true || dataUrl.mimeType !== 'image/png' || !isSha256(dataUrl.sha256)
    || dataUrl.id !== dataUrl.sha256 || (sha256 && sha256 !== dataUrl.sha256)
    || dataUrl.width !== width || dataUrl.height !== height || !integer(dataUrl.bytes) || !dataUrl.bytes) return null;
  const id = dataUrl.id;
  const assetRef = {__mangaAsset:true,id,sha256:id,mimeType:'image/png',width,height,bytes:dataUrl.bytes,
    relativePath:`objects/${id}.png`,resourceUri:`manga://assets/${id}`};
  return {assetRef,record};
}
