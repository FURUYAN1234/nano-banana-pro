import { PRINT_HALFTONE_DPI, PRINT_HALFTONE_HEIGHT, PRINT_HALFTONE_WIDTH } from './manga-print-halftone.js';

const IMAGE_DATA_URL = /^data:image\/(png|jpe?g|webp);base64,(?=[A-Za-z0-9+/])/i;
const PNG_HEADER_BYTES = 54; // PNG signature, IHDR and the leading pHYs written by the worker.
const PNG_HEADER_BASE64_LENGTH = PNG_HEADER_BYTES / 3 * 4;
const PNG_END = '\x00\x00\x00\x00IEND\xaeB\x60\x82';
const pending = new Map();
let lastSuccess;

function hasPrintHalftoneHeader(bytes) {
  if (bytes.length < PNG_HEADER_BYTES) return false;
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const pixelsPerMetre = Math.round(PRINT_HALFTONE_DPI / .0254);
  return view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a
    && view.getUint32(8) === 13 && view.getUint32(12) === 0x49484452 // IHDR
    && view.getUint32(16) === PRINT_HALFTONE_WIDTH && view.getUint32(20) === PRINT_HALFTONE_HEIGHT
    && view.getUint16(24) === 0x0100 // One bit, grayscale.
    && view.getUint32(33) === 9 && view.getUint32(37) === 0x70485973 // pHYs
    && view.getUint32(41) === pixelsPerMetre && view.getUint32(45) === pixelsPerMetre
    && view.getUint8(49) === 1;
}

export function isPrintHalftonePng(source) {
  if (typeof source !== 'string') return false;
  const match = source.match(IMAGE_DATA_URL);
  if (match?.[1].toLowerCase() !== 'png') return false;
  const offset = match[0].length;
  // A print PNG might have had production metadata added before IEND.
  // The app preserves the leading physical size chunk while adding that record.
  if (source.length - offset < PNG_HEADER_BASE64_LENGTH + 20) return false;
  try {
    const header = atob(source.slice(offset,offset + PNG_HEADER_BASE64_LENGTH));
    return hasPrintHalftoneHeader(Uint8Array.from(header,char=>char.charCodeAt(0)))
      && atob(source.slice(-20)).endsWith(PNG_END);
  } catch { return false; }
}

function pngDataUrl(bytes) {
  let result = 'data:image/png;base64,';
  // A multiple of three keeps base64 padding confined to the final block.
  for (let offset = 0; offset < bytes.length; offset += 0x6000) {
    result += btoa(String.fromCharCode(...bytes.subarray(offset,offset + 0x6000)));
  }
  return result;
}

async function convertImage(source) {
  const worker = new Worker(new URL('./manga-print-halftone.worker.js', import.meta.url), {type:'module'});
  try {
    const bytes = await new Promise((resolve,reject) => {
      worker.onmessage = ({data}) => {
        if (data?.error) reject(new Error(data.error));
        else if (data?.bytes instanceof Uint8Array && hasPrintHalftoneHeader(data.bytes)
          && String.fromCharCode(...data.bytes.subarray(-12)) === PNG_END) resolve(data.bytes);
        else reject(new Error('印刷用網点PNGの形式が一致しません。'));
      };
      worker.onerror = () => reject(new Error('印刷用網点PNGを作成できませんでした。'));
      worker.onmessageerror = worker.onerror;
      worker.postMessage(source);
    });
    return pngDataUrl(bytes);
  } finally {
    worker.terminate();
  }
}

export async function preparePrintHalftone(imageDataUrl) {
  if (typeof imageDataUrl !== 'string' || !IMAGE_DATA_URL.test(imageDataUrl)) {
    throw new Error('白黒のPNG、JPEG、WebPの画像データが必要です。');
  }
  if (imageDataUrl === lastSuccess?.source) return lastSuccess.result;
  if (imageDataUrl === lastSuccess?.result || isPrintHalftonePng(imageDataUrl)) return imageDataUrl;
  const inFlight = pending.get(imageDataUrl);
  if (inFlight) return inFlight;

  const conversion = convertImage(imageDataUrl).then(result=>{
    lastSuccess = {source:imageDataUrl,result};
    return result;
  }).finally(()=>pending.delete(imageDataUrl));
  pending.set(imageDataUrl,conversion);
  return conversion;
}
