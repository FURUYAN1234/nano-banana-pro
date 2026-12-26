import { encode } from 'fast-png';

export const PRINT_HALFTONE_DPI = 600;
export const PRINT_HALFTONE_WIDTH = Math.round(210 * PRINT_HALFTONE_DPI / 25.4);
export const PRINT_HALFTONE_HEIGHT = Math.round(297 * PRINT_HALFTONE_DPI / 25.4);

export function fitPrintHalftone(width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error('印刷用に変換する画像の寸法を読めませんでした。');
  }
  const scale = Math.min(PRINT_HALFTONE_WIDTH / width, PRINT_HALFTONE_HEIGHT / height);
  return {width:Math.max(1,Math.round(width * scale)), height:Math.max(1,Math.round(height * scale))};
}

function softenTone(source, width, height, radius) {
  const pass = (input, rows, columns, rowStep, pixelStep) => {
    const output = new Uint8Array(input.length);
    const diameter = 2 * radius + 1;
    for (let row = 0; row < rows; row++) {
      const start = row * rowStep;
      const pixel = index => input[start + Math.max(0, Math.min(columns - 1, index)) * pixelStep];
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += pixel(i);
      for (let col = 0; col < columns; col++) {
        output[start + col * pixelStep] = Math.round(sum / diameter);
        sum += pixel(col + radius + 1) - pixel(col - radius);
      }
    }
    return output;
  };
  return pass(pass(source,height,width,width,1),width,height,1,width);
}

const SOLID_INK = 1;
const OPEN_PAPER = 2;
const PAPER_EDGE = 3;
const SHADED_STROKE = 4;
const STROKE_ON_PAPER = 5;

function separateInk(gray, smoothed, width, height) {
  const mask = new Uint8Array(gray.length);
  const toneSource = gray.slice();
  const gradX = new Int16Array(width * 3);
  const gradY = new Int16Array(width * 3);
  const readGradientRow = y => {
    if (y >= height - 1) return;
    const row = y % 3 * width;
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      gradX[row + x] = gray[i + 1] - gray[i - 1];
      gradY[row + x] = gray[i + width] - gray[i - width];
    }
  };
  readGradientRow(1);
  readGradientRow(2);
  for (let y = 2; y < height - 2; y++) {
    readGradientRow(y + 1);
    for (let x = 2; x < width - 2; x++) {
      const i = y * width + x;
      const raw = gray[i];
      const shade = smoothed[i];
      if (raw < 80 && ((gray[i - 1] < 93 && gray[i + 1] < 93)
        || (gray[i - width] < 93 && gray[i + width] < 93))) {
        let blacks = 0;
        for (let row = -1; row <= 1; row++) for (let col = -1; col <= 1; col++) {
          if (gray[i + row * width + col] < 90) blacks++;
        }
        if (blacks >= 6) { mask[i] = SOLID_INK; continue; }
      }

      let xx = 0, yy = 0, xy = 0;
      for (let row = -1; row <= 1; row++) {
        const start = (y + row) % 3 * width + x;
        for (let col = -1; col <= 1; col++) {
          const gx = gradX[start + col], gy = gradY[start + col];
          xx += gx * gx; yy += gy * gy; xy += gx * gy;
        }
      }
      const energy = xx + yy;
      const oriented = energy > 6000 && ((xx - yy) ** 2 + 4 * xy * xy) > .36 * energy * energy;
      const openRow = gray[i - 1] >= 235 && gray[i + 1] >= 235 && gray[i - 2] >= 235 && gray[i + 2] >= 235;
      const openColumn = gray[i - width] >= 235 && gray[i + width] >= 235
        && gray[i - 2 * width] >= 235 && gray[i + 2 * width] >= 235;
      if (raw >= 240 && (shade >= 225 || (shade >= 219 && oriented) || (shade >= 195 && (openRow || openColumn)))) {
        mask[i] = OPEN_PAPER;
        continue;
      }
      if (oriented && raw > 238 && raw > shade + 38) {
        mask[i] = PAPER_EDGE;
        continue;
      }
      if (!oriented || raw >= 208 || raw >= shade - 16
        || x <= 7 || y <= 7 || x >= width - 8 || y >= height - 8) continue;

      // The stronger gradient is perpendicular to the stroke. Weak periodic marks
      // with a light interval between them are tone, even when they share a direction.
      const angle = .5 * Math.atan2(2 * xy, xx - yy);
      const normalX = Math.cos(angle), normalY = Math.sin(angle);
      let support = 0;
      for (const step of [-4,-3,-2,2,3,4]) {
        const near = i + Math.round(-normalY * step) + Math.round(normalX * step) * width;
        if (gray[near] < Math.min(190, shade - 15)) support++;
      }
      const paperOffset = Math.round(normalX * 3) + Math.round(normalY * 3) * width;
      const left = gray[i - paperOffset], right = gray[i + paperOffset];
      const openPaper = (Math.min(left,right) >= 229 && shade >= 207)
        || (Math.max(left,right) >= 240 && Math.min(left,right) >= 186 && raw < 154);
      if (openPaper && support >= 3) {
        mask[i] = STROKE_ON_PAPER;
        toneSource[i] = Math.max(shade,Math.min(left,right));
        continue;
      }
      if (raw >= 156 || raw >= shade - 28 || support < 5) continue;
      let repeatLeft = false, repeatRight = false;
      for (let offset = 3; offset <= 7; offset++) {
        const shift = Math.round(normalX * offset) + Math.round(normalY * offset) * width;
        const gap = Math.round(normalX * (offset - 2)) + Math.round(normalY * (offset - 2)) * width;
        repeatLeft ||= gray[i - shift] < Math.min(raw + 34, shade - 24) && gray[i - gap] > raw + 30;
        repeatRight ||= gray[i + shift] < Math.min(raw + 34, shade - 24) && gray[i + gap] > raw + 30;
      }
      if ((repeatLeft || repeatRight) && (raw > 38 || (repeatLeft && repeatRight))) continue;
      mask[i] = raw < 107 ? SOLID_INK : SHADED_STROKE;
      const cross = xx > yy ? 1 : width;
      const sides = Math.min(gray[i - 2 * cross], gray[i + 2 * cross]);
      if (sides > raw + 24) toneSource[i] = Math.max(shade,sides);
    }
  }
  return {mask,toneSource};
}

// Below 150 effective source dpi, a whole line can be one antialiased source pixel.
// Test ridges at that scale instead of asking for several solid ink pixels.
function retainLowResolutionStrokes(gray, smoothed, width, height, toneSource, mask) {
  const strokes = new Uint8Array(gray.length);
  const axes = [[1,width],[width,1],[width - 1,width + 1],[width + 1,width - 1]];
  for (let y = 3; y < height - 3; y++) for (let x = 3; x < width - 3; x++) {
    const i = y * width + x;
    const raw = gray[i];
    const shade = smoothed[i];
    if (raw >= 233 && shade >= 199 && axes.some(([,tangent]) => gray[i - tangent] >= 223 && gray[i + tangent] >= 223)) {
      mask[i] = OPEN_PAPER;
      continue;
    }
    if (raw > 208 || raw > shade - 10) continue;
    let contrast = 0;
    for (const [across,along] of axes) {
      const sideA = gray[i - across], sideB = gray[i + across];
      const ridge = Math.min(sideA,sideB) - raw;
      if (ridge < 15 || ridge <= contrast) continue;
      const support = offset => gray[i + offset] < raw + 48
        && (gray[i + offset - across] + gray[i + offset + across]) / 2 > gray[i + offset] + 12;
      if (!support(along) && !support(-along)) continue;
      // Repeated dark/light stripes across the normal belong to the source tone.
      const repeats = distance => gray[i - distance * across] < raw + 24
        && gray[i + distance * across] < raw + 24;
      if (repeats(2) || repeats(3)) continue;
      contrast = ridge;
    }
    if (contrast) {
      strokes[i] = Math.min(230,Math.round(raw + contrast * .7));
      toneSource[i] = Math.max(toneSource[i],shade,raw + contrast);
    }
  }
  return strokes;
}

// Axes (7,7) and (-7,7) form a 45-degree screen of 60.61 lines/inch at 600 dpi.
// Rank ties together so the lattice grows symmetrically from dots into reverse dots.
const TILE = 14;
const SCREEN = (() => {
  const values = Array.from({length:TILE*TILE},(_,index) => {
    const x = index % TILE;
    const y = Math.floor(index / TILE);
    const score = Math.round(1000 * (Math.cos((x + y) * Math.PI / 7) + Math.cos((y - x) * Math.PI / 7)));
    return {index,score};
  }).sort((a,b) => b.score - a.score);
  const ranked = new Uint8Array(values.length);
  for (let first = 0; first < values.length;) {
    let next = first + 1;
    while (values[next]?.score === values[first].score) next++;
    const threshold = Math.round(255 * (1 - (first + next) / (2 * values.length)));
    for (let i = first; i < next; i++) ranked[values[i].index] = threshold;
    first = next;
  }
  return ranked;
})();

function printSamples(sourceSize, printSize) {
  return Array.from({length:printSize},(_,index) => {
    const coordinate = Math.max(0, Math.min(sourceSize - 1, (index + .5) * sourceSize / printSize - .5));
    const before = Math.floor(coordinate);
    return [before, Math.min(before + 1, sourceSize - 1), coordinate - before];
  });
}

const lerp = (a,b,fraction) => a + (b - a) * fraction;

// Returns packed 1-bit grayscale rows. No full-size RGBA buffer is needed at the output size.
export function renderPrintHalftone(gray, sourceWidth, sourceHeight) {
  const target = fitPrintHalftone(sourceWidth,sourceHeight);
  if (!(gray instanceof Uint8Array) || gray.length !== sourceWidth * sourceHeight) {
    throw new Error('印刷用の画像データを読み取れませんでした。');
  }
  const {width,height} = target;
  const left = Math.floor((PRINT_HALFTONE_WIDTH - width) / 2);
  const top = Math.floor((PRINT_HALFTONE_HEIGHT - height) / 2);
  const rowBytes = Math.ceil(PRINT_HALFTONE_WIDTH / 8);
  const packed = new Uint8Array(rowBytes * PRINT_HALFTONE_HEIGHT).fill(255);
  const radius = Math.max(1, Math.round(7 * sourceWidth / width));
  const initialTone = softenTone(gray,sourceWidth,sourceHeight,radius);
  const {mask:linework,toneSource} = separateInk(gray,initialTone,sourceWidth,sourceHeight);
  const lowResolution = Math.min(sourceWidth / width,sourceHeight / height) < .25;
  const strokes = lowResolution ? retainLowResolutionStrokes(gray,initialTone,sourceWidth,sourceHeight,toneSource,linework) : null;
  const wide = softenTone(toneSource,sourceWidth,sourceHeight,lowResolution ? 1 : Math.max(2,Math.round(13 * sourceWidth / width)));
  const tone = lowResolution ? wide : softenTone(wide,sourceWidth,sourceHeight,Math.max(1,Math.round(6 * sourceWidth / width)));
  const columns = printSamples(sourceWidth,width);
  const rows = printSamples(sourceHeight,height);
  // All pixels in one screen cell share the same tone so old texture cannot break up a dot.
  const cellStride = Math.ceil(PRINT_HALFTONE_WIDTH / 7) + 2;
  const cells = new Uint16Array(cellStride * (Math.ceil(PRINT_HALFTONE_HEIGHT / 7) + 2));
  for (let y = 0; y < height; y++) {
    const [before,after,dy] = rows[y];
    const row1 = before * sourceWidth;
    const row2 = after * sourceWidth;
    const nearestRow = dy < .5 ? row1 : row2;
    const pageY = top + y;
    const screenRow = pageY % TILE * TILE;
    const outRow = pageY * rowBytes;
    for (let x = 0; x < width; x++) {
      const [a,b,dx] = columns[x];
      const pageX = left + x;
      const nearest = nearestRow + (dx < .5 ? a : b);
      const mask = linework[nearest];
      const stroke = strokes?.[nearest] ?? 0;
      const u = Math.floor((pageX + pageY + 7) / TILE);
      const v = Math.floor((pageY - pageX + 7) / TILE);
      const cx = u - v, cy = u + v;
      const cellIndex = (cy + 1) * cellStride + cx + 1;
      let level = cells[cellIndex] - 1;
      if (level < 0) {
        const [ca,cb,cdx] = columns[Math.max(0,Math.min(width - 1,cx * 7 - left))];
        const [ra,rb,cdy] = rows[Math.max(0,Math.min(height - 1,cy * 7 - top))];
        const upper = lerp(tone[ra * sourceWidth + ca],tone[ra * sourceWidth + cb],cdx);
        const lower = lerp(tone[rb * sourceWidth + ca],tone[rb * sourceWidth + cb],cdx);
        const average = lerp(upper,lower,cdy);
        level = average >= 235 ? 255 : average <= 20 ? 0 : Math.min(230,Math.round((average - 14) / 24) * 24 + 14);
        cells[cellIndex] = level + 1;
      }
      let black = level <= SCREEN[screenRow + pageX % TILE];
      if (mask || stroke) {
        const original = lerp(lerp(gray[row1 + a],gray[row1 + b],dx),lerp(gray[row2 + a],gray[row2 + b],dx),dy);
        if (mask === SOLID_INK && original < 138) black = true;
        if (mask === OPEN_PAPER && original > 225) black = false;
        if (mask === PAPER_EDGE && original > 170) black = false;
        if (mask === SHADED_STROKE || mask === STROKE_ON_PAPER) {
          const smooth = lerp(lerp(tone[row1 + a],tone[row1 + b],dx),lerp(tone[row2 + a],tone[row2 + b],dx),dy);
          if (mask === SHADED_STROKE && original < Math.min(218,smooth - 10)) black = true;
          if (mask === STROKE_ON_PAPER) black = original < Math.min(207,smooth - 12);
        }
        if (stroke && original <= stroke) black = true;
      }
      if (black) packed[outRow + (pageX >> 3)] &= ~(128 >> (pageX & 7));
    }
  }
  return packed;
}

export function encodePrintHalftonePng(gray, width, height) {
  const png = encode({
    width:PRINT_HALFTONE_WIDTH, height:PRINT_HALFTONE_HEIGHT,
    data:renderPrintHalftone(gray,width,height), channels:1, depth:1,
  });
  return addPrintResolution(png,PRINT_HALFTONE_DPI);
}

// Input is a freshly encoded PNG, with no existing pHYs chunk.
export function addPrintResolution(png,dpi) {
  const physicalSize = new Uint8Array(21);
  const view = new DataView(physicalSize.buffer);
  view.setUint32(0,9);
  physicalSize.set([112,72,89,115],4); // pHYs
  const pixelsPerMetre = Math.round(dpi / .0254);
  view.setUint32(8,pixelsPerMetre);
  view.setUint32(12,pixelsPerMetre);
  physicalSize[16] = 1; // Metre
  let crc = 0xffffffff;
  for (const byte of physicalSize.subarray(4,17)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  view.setUint32(17,crc ^ 0xffffffff);
  const bytes = new Uint8Array(png.length + physicalSize.length);
  bytes.set(png.subarray(0,33)); // signature + IHDR
  bytes.set(physicalSize,33);
  bytes.set(png.subarray(33),33 + physicalSize.length);
  return bytes;
}
