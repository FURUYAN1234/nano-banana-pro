// Scan only newly painted, fully covered areas. A face continued from the
// original across a balloon edge is a legitimate part of the same character.
const windowSize = 24;
const minimumVotes = 8;

function integral(pixels, width, height) {
  const stride = width + 1;
  const table = new Int32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let sum = 0;
    for (let x = 0; x < width; x++) {
      sum += pixels[y * width + x];
      table[(y + 1) * stride + x + 1] = table[y * stride + x + 1] + sum;
    }
  }
  return table;
}

function resize(src, w, h, width, height) {
  if (width === w && height === h) return src;
  const dst = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const v = (y + .5) * h / height - .5, top = Math.floor(v), dy = v - top;
    for (let x = 0; x < width; x++) {
      const u = (x + .5) * w / width - .5, left = Math.floor(u), dx = u - left;
      const p = top * w + left;
      const nextX = left + 1 < w ? 1 : 0, nextY = top + 1 < h ? w : 0;
      dst[y * width + x] = Math.round((1 - dy) * ((1 - dx) * src[p] + dx * src[p + nextX])
        + dy * ((1 - dx) * src[p + nextY] + dx * src[p + nextY + nextX]));
    }
  }
  return dst;
}

function equalize(pixels) {
  const bins = new Uint32Array(256);
  for (const value of pixels) bins[value]++;
  const first = bins.findIndex(n => n > 0);
  const count = pixels.length - bins[first];
  if (!count) return pixels;
  let sum = 0;
  for (let value = first + 1; value < 256; value++) {
    sum += bins[value];
    bins[value] = Math.round(255 * sum / count);
  }
  bins[first] = 0;
  return pixels.map(value => bins[value]);
}

// Each weak classifier selects one of 256 local binary patterns. Compare
// neighboring block sums with the central block, clockwise from top left.
function evaluateWindow(stages, offsets, table, origin) {
  for (const {threshold, classifiers} of stages) {
    let total = 0;
    for (const stump of classifiers) {
      const {start, dx, dy} = offsets[stump[0]];
      const p = origin + start;
      const block = a => table[a] - table[a + dx] - table[a + dy] + table[a + dx + dy];
      const center = block(p + dx + dy);
      const code = ((block(p) >= center) << 7) | ((block(p + dx) >= center) << 6)
        | ((block(p + 2 * dx) >= center) << 5) | ((block(p + 2 * dx + dy) >= center) << 4)
        | ((block(p + 2 * dx + 2 * dy) >= center) << 3) | ((block(p + dx + 2 * dy) >= center) << 2)
        | ((block(p + 2 * dy) >= center) << 1) | (block(p + dy) >= center);
      total += (stump[3 + (code >>> 5)] & (1 << (code & 31))) ? stump[1] : stump[2];
    }
    if (total < threshold) return false;
  }
  return true;
}

function addVote(groups, x, y, size) {
  const group = groups.find(g => Math.abs(g.x - x) <= size * .19 && Math.abs(g.y - y) <= size * .19
    && size < g.size * 1.35);
  if (!group) {
    groups.push({x, y, size, firstSize: size, votes: 1});
    return false;
  }
  group.votes++;
  group.x += (x - group.x) / group.votes;
  group.y += (y - group.y) / group.votes;
  group.size += (size - group.size) / group.votes;
  return group.votes >= minimumVotes && size > group.firstSize * 1.08 ? group : null;
}

export function locateEnclosedFace(gray, mask, width, height, model) {
  if (Math.min(width, height) < windowSize) return null;
  const area = integral(mask, width, height), maskStride = width + 1;
  const firstScale = Math.max(1, Math.max(width, height) / 320);
  const scaledW = Math.round(width / firstScale), scaledH = Math.round(height / firstScale);
  const base = equalize(resize(gray, width, height, scaledW, scaledH));
  const groups = [];
  for (let level = 1; level * windowSize <= Math.min(scaledW, scaledH); level *= 1.1) {
    const w = Math.round(scaledW / level), h = Math.round(scaledH / level), stride = w + 1;
    const table = integral(resize(base, scaledW, scaledH, w, h), w, h);
    const offsets = model.features.map(([x, y, dx, dy]) => ({start: y * stride + x, dx, dy: dy * stride}));
    const scale = level * firstScale, size = Math.round(windowSize * scale);
    for (let y = 0; y <= h - windowSize; y++) {
      for (let x = 0; x <= w - windowSize; x++) {
        const left = Math.round(x * scale), top = Math.round(y * scale);
        if (left + size > width || top + size > height) continue;
        const p = top * maskStride + left, down = size * maskStride;
        const inside = area[p] - area[p + size] - area[p + down] + area[p + down + size];
        if (inside < .99 * size * size) continue;
        if (!evaluateWindow(model.stages, offsets, table, y * stride + x)) continue;
        const match = addVote(groups, left + size / 2, top + size / 2, size);
        if (match) return {cx: match.x, cy: match.y, size: match.size};
      }
    }
  }
  return null;
}

export function hasEnclosedFace(gray, mask, width, height, model) {
  return Boolean(locateEnclosedFace(gray, mask, width, height, model));
}

function readFace(pixels, width, m, model) {
  const gray = new Uint8Array(m.w * m.h);
  for (let i = 0; i < gray.length; i++) {
    const p = 4 * ((m.y + Math.floor(i / m.w)) * width + m.x + i % m.w);
    gray[i] = (77 * pixels[p] + 150 * pixels[p + 1] + 29 * pixels[p + 2]) >>> 8;
  }
  return locateEnclosedFace(gray, m.covered, m.w, m.h, model);
}

export async function inspectPaintedFaces(restored, width, masks, onProgress) {
  const eligible = masks.filter(m => Math.min(m.w, m.h) >= windowSize);
  if (!eligible.length) return [];
  const response = await fetch(new URL('./runtime/animeface.json', import.meta.url));
  if (!response.ok) throw new Error('描き足した領域の顔検査を準備できませんでした。');
  const model = await response.json();
  const repaired = [];
  let local;
  try {
    for (const m of eligible) {
      const face = readFace(restored, width, m, model);
      if (!face) continue;
      const number = masks.indexOf(m) + 1;
      onProgress?.('フキダシ' + number + 'の背景を端末内で補完中');
      if (!local) {
        const {openLocalRepair} = await import('./local-background-repair.mjs');
        local = await openLocalRepair();
      }
      await local.repair(restored, width, m, face);
      onProgress?.('フキダシ' + number + 'の補完結果を再検査中');
      if (readFace(restored, width, m, model)) {
        throw Object.assign(new Error('フキダシ' + number + 'に新しい顔の候補が残ったため、保存を止めました。'), {code: 'SVG_EDIT_REJECTED'});
      }
      repaired.push(number);
    }
  } finally { await local?.close(); }
  return repaired;
}
