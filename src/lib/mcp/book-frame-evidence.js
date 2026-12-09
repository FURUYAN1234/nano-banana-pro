import { readPageComposition } from '../manga-page-composition.js';

function findInterruptedRules({ data, width, height }, direction) {
  const vertical = direction === 'vertical';
  const length = vertical ? height : width;
  const breadth = vertical ? width : height;
  const pixelOffset = (line, pos) => (vertical ? line * width + pos : pos * width + line) * 4;
  const paperAt = offset => data[offset + 3] >= 224 && Math.min(data[offset], data[offset + 1], data[offset + 2]) >= 231;
  const inkAt = offset => data[offset + 3] >= 224 && Math.max(data[offset], data[offset + 1], data[offset + 2]) <= 135;
  const pairs = new Map();
  const maxGutter = Math.max(3, Math.floor(breadth * 0.04));

  // Count directly observed runs of paper between two dark rules.
  for (let line = 0; line < length; line++) {
    let pos = 1;
    while (pos < breadth - 1) {
      const firstPaper = pos;
      while (pos < breadth - 1 && paperAt(pixelOffset(line, pos))) pos++;
      const span = pos - firstPaper;
      if (span >= 3 && span <= maxGutter
        && inkAt(pixelOffset(line, firstPaper - 1)) && inkAt(pixelOffset(line, pos))) {
        const key = (firstPaper - 1) * breadth + pos;
        const rows = pairs.get(key) ?? [];
        rows.push(line);
        pairs.set(key, rows);
      }
      pos++;
    }
  }

  const minimumSide = Math.max(8, Math.ceil(length * 0.012));
  const candidates = [...pairs]
    .filter(([, rows]) => rows.length >= Math.max(2 * minimumSide, length * 0.055))
    .sort(([, a], [, b]) => b.length - a.length)
    .slice(0, 7);
  const paintedThrough = (line, left, right) => {
    for (let pos = left; pos <= right; pos++) {
      const offset = pixelOffset(line, pos);
      if (data[offset + 3] < 224 || paperAt(offset) || inkAt(offset)) return false;
    }
    return true;
  };

  for (const [key, rows] of candidates) {
    const left = Math.floor(key / breadth);
    const right = key % breadth;
    const first = rows[minimumSide - 1] + 1;
    const last = rows[rows.length - minimumSide] - 1;
    let begin = first;
    let best = null;
    for (let line = first; line <= last + 1; line++) {
      if (line <= last && paintedThrough(line, left, right)) continue;
      if (line - begin >= Math.max(4, Math.ceil(length * 0.004))
        && (!best || line - begin > best.end - best.begin)) best = { begin, end: line };
      begin = line + 1;
    }
    if (!best) continue;
    const crossPadding = Math.max(24, Math.round(breadth * 0.13));
    const alongPadding = Math.max(24, Math.round(length * 0.08));
    const crossStart = Math.max(0, left - crossPadding);
    const crossEnd = Math.min(breadth, right + crossPadding);
    const alongStart = Math.max(0, best.begin - alongPadding);
    const alongEnd = Math.min(length, best.end + alongPadding);
    return {
      direction, rules: [left, right], interrupted: [best.begin, best.end],
      crop: vertical
        ? { x: crossStart, y: alongStart, width: crossEnd - crossStart, height: alongEnd - alongStart }
        : { x: alongStart, y: crossStart, width: alongEnd - alongStart, height: crossEnd - crossStart },
    };
  }
  return null;
}

export function inspectBookFrameBridges(pixels) {
  const {width, height, data} = pixels;
  if (!width || !height || data?.length !== width * height * 4) return [];
  return ['vertical', 'horizontal'].map(axis => findInterruptedRules(pixels, axis)).filter(Boolean);
}

export async function prepareGeminiBookFrameEvidence(dataUrl, scenario, panelCount) {
  let composition;
  try { composition = readPageComposition(scenario, panelCount); }
  catch { return []; }
  if (!(composition?.breakouts?.length || composition?.foregrounds?.length)) return [];

  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  const source = document.createElement('canvas');
  source.width = image.naturalWidth;
  source.height = image.naturalHeight;
  const context = source.getContext('2d', { willReadFrequently: true });
  if (!context) return [];
  context.drawImage(image, 0, 0);
  const regions = inspectBookFrameBridges(context.getImageData(0, 0, source.width, source.height));
  return regions.flatMap(({ crop, ...witness }) => {
    const view = document.createElement('canvas');
    view.width = crop.width;
    view.height = crop.height;
    const target = view.getContext('2d');
    if (!target) return [];
    target.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
    return [{ ...witness, crop, dataUrl: view.toDataURL('image/png') }];
  });
}
