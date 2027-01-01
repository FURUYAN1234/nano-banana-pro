import {initWasm, Resvg} from '@resvg/resvg-wasm';
import {initializeCanvas} from 'ag-psd';
import {buildPanelSvg, buildClipPayload, buildMangaPsd} from '../lib/manga-psd.js';

initializeCanvas((width, height) => new OffscreenCanvas(width, height));

function render(svg) {
  const tree = new Resvg(svg, {font: {loadSystemFonts: false}});
  let result;
  try {
    result = tree.render();
    // resvg exposes premultiplied RGBA. PSD channels store straight alpha.
    const data = new Uint8ClampedArray(result.pixels);
    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i+3];
      if (alpha && alpha < 255) {
        for (let c = 0; c < 3; c++) data[i+c] = Math.round(data[i+c] * 255 / alpha);
      }
    }
    return {width: result.width, height: result.height, data};
  } finally {
    result?.free();
    tree.free();
  }
}

self.onmessage = async ({data: {file, wasmUrl, format, plan}}) => {
  try {
    await initWasm(new URL(wasmUrl));
    const source = await file.text();
    const result = format === 'svg' ? buildPanelSvg(source,plan) : format === 'clip' ? buildClipPayload(source, render, plan)
      : buildMangaPsd(source, render, phase => self.postMessage({phase}), plan);
    self.postMessage({result});
  } catch (error) {
    self.postMessage({error: error.message || 'PSDへの変換に失敗しました。'});
  }
};
