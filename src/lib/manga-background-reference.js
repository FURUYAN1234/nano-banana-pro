import { renderMangaBackground3D, renderMangaBackground3DProgressively } from './manga-background-3d.js';
import { createMangaPrevizRecord, MANGA_PREVIZ_REFERENCE_ROLE } from './manga-previz-export.js';

export const MANGA_BACKGROUND_REFERENCE_ROLE = MANGA_PREVIZ_REFERENCE_ROLE;

function makeMangaBackgroundReference(plan,sheet,inputCount) {
  if (!sheet?.dataUrl?.startsWith('data:image/png;base64,') || sheet.panels.length < 2) return null;
  const panelOrder = sheet.panels.map(panel => `P${panel}`).join(', ');
  return {
    dataUrl: sheet.dataUrl,
    role: MANGA_BACKGROUND_REFERENCE_ROLE,
    previz: createMangaPrevizRecord(plan,sheet),
    preview: {panels:sheet.frames.map(({num,x,y,width,height})=>({num,frame:{x,y,width,height}})),
      imageWidth:sheet.width,imageHeight:sheet.height},
    direction: `Image ${inputCount + 1}: 3D background positions/depth only; top to bottom ${panelOrder}. Do not copy the guide, boxes, grids, cast, style or text. Use the same camera, horizon and vanishing points for characters and setting; match perspective and ground contact. Script camera, composition, action, blur and frame crossings prevail.`,
  };
}

export function prepareMangaBackgroundReference(readPlan, inputCount, limit, { render = renderMangaBackground3D, onError } = {}) {
  if (!readPlan || inputCount >= limit) return null;
  try {
    const plan = readPlan();
    return plan ? makeMangaBackgroundReference(plan,render(plan),inputCount) : null;
  } catch (error) {
    onError?.(error);
    return null;
  }
}

export async function prepareMangaBackgroundReferenceAsync(readPlan,inputCount,limit,{
  render=renderMangaBackground3DProgressively,onError,onProgress,signal,
}={}) {
  if (!readPlan || inputCount>=limit || signal?.aborted) return null;
  try {
    const plan = readPlan();
    if (!plan) return null;
    onProgress?.({state:'preparing'});
    const sheet = await render(plan,{signal,onProgress:progress=>onProgress?.({state:'preparing',...progress})});
    if (signal?.aborted) return null;
    const reference = makeMangaBackgroundReference(plan,sheet,inputCount);
    if (!reference) onProgress?.(null);
    return reference;
  } catch (error) {
    if (!signal?.aborted) {
      onProgress?.(null);
      onError?.(error);
    }
    return null;
  }
}
