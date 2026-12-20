import { encodePrintHalftonePng, fitPrintHalftone } from './manga-print-halftone.js';

function imageBlob(source) {
  const split = source.indexOf(',');
  const mime = source.slice(5,source.indexOf(';')).toLowerCase().replace('image/jpg','image/jpeg');
  const base64 = source.slice(split + 1).replace(/\s/g,'');
  const parts = [];
  // Decode aligned blocks so a large base64 image does not need a second full-size string.
  for (let position = 0; position < base64.length; position += 1_048_576) {
    const text = atob(base64.slice(position,position + 1_048_576));
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    parts.push(bytes);
  }
  return new Blob(parts,{type:mime});
}

self.onmessage = async ({data:source}) => {
  let bitmap;
  try {
    bitmap = await createImageBitmap(imageBlob(source));
    const fit = fitPrintHalftone(bitmap.width,bitmap.height);
    const width = Math.min(bitmap.width,fit.width);
    const height = Math.min(bitmap.height,fit.height);
    const strip = Math.min(64,height);
    const canvas = new OffscreenCanvas(width,strip);
    const context = canvas.getContext('2d',{alpha:false,willReadFrequently:true});
    if (!context) throw new Error('印刷用の画像処理を開始できませんでした。');
    const luminance = new Uint8Array(width * height);
    for (let top = 0; top < height; top += strip) {
      const h = Math.min(strip,height - top);
      context.fillStyle = '#fff';
      context.fillRect(0,0,width,strip);
      context.drawImage(bitmap,0,-top,width,height);
      const rgba = context.getImageData(0,0,width,h).data;
      let output = top * width;
      for (let i = 0; i < rgba.length; i += 4) {
        luminance[output++] = (54 * rgba[i] + 183 * rgba[i + 1] + 19 * rgba[i + 2] + 128) >> 8;
      }
    }
    bitmap.close();
    bitmap = null;
    const bytes = encodePrintHalftonePng(luminance,width,height);
    self.postMessage({bytes},[bytes.buffer]);
  } catch (error) {
    self.postMessage({error:error instanceof Error ? error.message : '印刷用の画像を読み取れませんでした。'});
  } finally {
    bitmap?.close();
  }
};
