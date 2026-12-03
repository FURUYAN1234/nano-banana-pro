// Only the specified defect is written back. Other background pixels retain the provider's artwork.
const modelSize = 512;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function context(width, height) {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) throw new Error('端末内の背景補完に使うキャンバスを作成できませんでした。');
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

export function correctionArea(mask, region, width, height) {
  const {cx, cy, size} = region;
  const target = region.target ?? mask.covered.map((covered, i) => {
    const x = i % mask.w, y = Math.floor(i / mask.w);
    return covered && Math.abs(x - cx) < 1.18 * size && y > cy - 1.18 * size && y < cy + 2.2 * size ? 1 : 0;
  });
  let left = width, top = height, right = -1, bottom = -1;
  for (let i = 0; i < target.length; i++) {
    if (!target[i]) continue;
    const x = mask.x + i % mask.w, y = mask.y + Math.floor(i / mask.w);
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  if (right < left) throw new Error('補完対象の画素を特定できませんでした。');
  const span = Math.max(right - left + 1, bottom - top + 1);
  const margin = Math.max(2, Math.round((size ?? span) * .265));
  const side = Math.ceil((Math.max(right - left + 1, bottom - top + 1) + 2 * margin) * 1.78);
  const w = Math.min(side, width), h = Math.min(side, height);
  return {target, margin, w, h,
    x: clamp(Math.round((left + right + 1 - w) / 2), 0, width - w),
    y: clamp(Math.round((top + bottom + 1 - h) / 2), 0, height - h)};
}

function paddingMask(target, margin) {
  const n = modelSize, distance = Float32Array.from(target, v => v ? 0 : Infinity);
  // Two chamfer passes approximate circular padding. Padding is context for
  // the model; writeback below still uses only the original target pixels.
  for (const step of [1, -1]) {
    const first = step === 1 ? 0 : n - 1, end = step === 1 ? n : -1;
    for (let y = first; y !== end; y += step) for (let x = first; x !== end; x += step) {
      const i = y * n + x;
      if (x !== first) distance[i] = Math.min(distance[i], distance[i - step] + 1);
      if (y === first) continue;
      const prev = i - n * step;
      distance[i] = Math.min(distance[i], distance[prev] + 1);
      if (x !== first) distance[i] = Math.min(distance[i], distance[prev - step] + Math.SQRT2);
      if (x + step !== end) distance[i] = Math.min(distance[i], distance[prev + step] + Math.SQRT2);
    }
  }
  return Uint8Array.from(distance, v => v <= margin ? 1 : 0);
}

function scaled(canvas, w, h) {
  const ctx = context(w, h);
  ctx.drawImage(canvas, 0, 0, w, h);
  return ctx;
}

// Match the low-frequency brightness and color across the join. The texture
// and drawn lines in the returned result still come from the inpainting model.
function boundaryTones(source, prediction, area, targetAt) {
  const w = clamp(Math.round(area.w / 4), 8, 192), h = clamp(Math.round(area.h / 4), 8, 192);
  const a = scaled(source, w, h).getImageData(0, 0, w, h).data;
  const b = scaled(prediction, w, h).getImageData(0, 0, w, h).data;
  let values = new Float32Array(w * h * 3);
  const interior = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (targetAt((x + .5) / w, (y + .5) / h)) {
      interior.push(i);
    } else {
      for (let c = 0; c < 3; c++) values[3*i+c] = a[4*i+c] - b[4*i+c];
    }
  }
  let next = values.slice();
  for (let step = 0; step < 600; step++) {
    for (const i of interior) {
      const x = i % w, y = Math.floor(i / w);
      const left = 3*(x ? i-1 : i), right = 3*(x+1 < w ? i+1 : i);
      const up = 3*(y ? i-w : i), down = 3*(y+1 < h ? i+w : i);
      for (let c = 0; c < 3; c++) next[3*i+c] = .2495*(values[left+c]+values[right+c]+values[up+c]+values[down+c]);
    }
    [values, next] = [next, values];
  }
  return (u, v, c) => {
    const xx = clamp(u*w-.5, 0, w-1), yy = clamp(v*h-.5, 0, h-1);
    const x = Math.floor(xx), y = Math.floor(yy), dx = xx-x, dy = yy-y;
    const at = (col, row) => values[3*(row*w+col)+c];
    const right = Math.min(w-1, x+1), down = Math.min(h-1, y+1);
    return (1-dy)*((1-dx)*at(x,y)+dx*at(right,y))+dy*((1-dx)*at(x,down)+dx*at(right,down));
  };
}

export async function openLocalRepair() {
  const ort = await import('./runtime/ort.mjs');
  const url = name => new URL('./runtime/' + name, import.meta.url).href;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = {mjs: url('ort-wasm-simd-threaded.mjs'), wasm: url('ort-wasm-simd-threaded.wasm')};
  const session = await ort.InferenceSession.create(url('lama-512.onnx'), {executionProviders: ['wasm']});
  return {
    close: () => session.release(),
    async repair(pixels, width, mask, region) {
      const area = correctionArea(mask, region, width, pixels.length / (4*width));
      const source = context(area.w, area.h);
      const original = source.createImageData(area.w, area.h);
      for (let y = 0; y < area.h; y++) {
        const p = 4*((area.y+y)*width+area.x);
        original.data.set(pixels.subarray(p, p+4*area.w), 4*y*area.w);
      }
      source.putImageData(original, 0, 0);
      const targetAt = (u, v) => {
        const x = area.x+Math.floor(u*area.w)-mask.x, y = area.y+Math.floor(v*area.h)-mask.y;
        return x >= 0 && x < mask.w && y >= 0 && y < mask.h && area.target[y*mask.w+x] === 1;
      };
      const n = modelSize, count = n*n;
      const small = scaled(source.canvas, n, n), rgba = small.getImageData(0, 0, n, n);
      const binary = Uint8Array.from({length: count}, (_, i) => targetAt((i%n+.5)/n, (Math.floor(i/n)+.5)/n));
      // A sparse missing pixel can be smaller than one model pixel in a large balloon.
      if (region.target) for (let i=0; i<region.target.length; i++) {
        if (!region.target[i]) continue;
        const x = Math.floor((mask.x + i%mask.w + .5 - area.x)*n/area.w);
        const y = Math.floor((mask.y + Math.floor(i/mask.w) + .5 - area.y)*n/area.h);
        binary[y*n+x] = 1;
      }
      const cover = paddingMask(binary, area.margin*n / Math.max(area.w, area.h));
      const input = new Float32Array(4*count);
      for (let i = 0; i < count; i++) {
        input[3*count+i] = cover[i];
        if (!cover[i]) for (let c = 0; c < 3; c++) input[c*count+i] = rgba.data[4*i+c]/255;
      }
      const tensor = new ort.Tensor('float32', input, [1, 4, n, n]);
      let output;
      try {
        ({output} = await session.run({input: tensor}));
        if (!output || output.data.length !== 3*count) throw new Error('端末内の背景補完結果を読み取れませんでした。');
        for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) {
          const value = output.data[c*count+i];
          if (!Number.isFinite(value)) throw new Error('端末内の背景補完で無効な画素が返りました。');
          rgba.data[4*i+c] = 255*value;
        }
      } finally { tensor.dispose(); output?.dispose(); }
      small.putImageData(rgba, 0, 0);
      const matchTone = boundaryTones(source.canvas, small.canvas, area, targetAt);
      const predicted = scaled(small.canvas, area.w, area.h).getImageData(0, 0, area.w, area.h).data;
      for (let i = 0; i < area.target.length; i++) {
        if (!area.target[i]) continue;
        const x = mask.x+i%mask.w, y = mask.y+Math.floor(i/mask.w);
        const col = x-area.x, row = y-area.y, p = 4*(y*width+x), q = 4*(row*area.w+col);
        const u = (col+.5)/area.w, v = (row+.5)/area.h;
        for (let c = 0; c < 3; c++) pixels[p+c] = predicted[q+c] + matchTone(u,v,c);
      }
    }
  };
}
