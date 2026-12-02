import { initWasm, Resvg } from './runtime/svg-render.mjs';

// Parse and draw the actual downloadable file. Large hidden vector layers can
// take seconds to parse, so this worker runs after the tracing worker exits.
self.onmessage = async ({data: {file, width, height, samples}}) => {
  let document;
  let image;
  try {
    await initWasm(new URL('./runtime/svg-render.wasm', import.meta.url));
    document = new Resvg(new Uint8Array(await file.arrayBuffer()), {font: {loadSystemFonts: false}});
    if (document.width !== width || document.height !== height) {
      throw new Error('SVGの原寸寸法を確認できませんでした。');
    }
    image = document.render();
    const pixels = image.pixels;
    for (const {x, y, rgba} of samples) {
      const start = 4 * (y * width + x);
      if (rgba.some((channel, i) => Math.abs(channel - pixels[start + i]) > 2)) {
        throw new Error('元の絵とSVG表示が一致しませんでした。');
      }
    }
    self.postMessage({verified: true});
  } catch (error) {
    self.postMessage({error: error.message || 'SVGを描画して検査できませんでした。'});
  } finally {
    image?.free();
    document?.free();
  }
};
