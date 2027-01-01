// Round channels to the same two-unit RGB steps across the page before clustering.
// A smooth gradient otherwise becomes one nearly uniform cluster per tile.
const traceOptions = {
  binary: false, mode: 'spline', hierarchical: 'stacked', cornerThreshold: Math.PI / 3,
  lengthThreshold: 3.5, maxIterations: 10, spliceThreshold: Math.PI / 4,
  filterSpeckle: 5, colorPrecision: 0, layerDifference: 2, pathPrecision: 1,
};
const quantized = Uint8Array.from({length: 256}, (_, v) => Math.min(255, Math.round(v / 2) * 2));
const singlePassPixels = 1_600_000, tileSide = 1024, overlap = 16, halo = 10;

function traceRegion(paint, stride, left, top, width, height, trace) {
  const rgba = new Uint8Array(width * height * 4);
  let visible = false;
  for (let y = 0; y < height; y++) {
    let from = 4 * ((y + top) * stride + left), to = 4 * y * width;
    for (let x = 0; x < width; x++, from += 4, to += 4) {
      rgba[to] = quantized[paint[from]];
      rgba[to+1] = quantized[paint[from+1]];
      rgba[to+2] = quantized[paint[from+2]];
      rgba[to+3] = paint[from+3];
      visible ||= rgba[to+3] > 0;
    }
  }
  if (!visible) return '';
  const raw = trace(rgba, width, height, traceOptions);
  const open = raw.indexOf('>', raw.indexOf('<svg ')), end = raw.lastIndexOf('</svg>');
  if (open < 0 || end <= open) throw Error('塗りのパスを作成できませんでした。');
  return raw.slice(open + 1, end);
}

function joinRegion(content, defs, id, x, y, width, height, axis) {
  const rect = '<rect x="' + x + '" y="' + y + '" width="' + width + '" height="' + height + '"';
  if (!axis) {
    defs.push('<clipPath id="' + id + '">' + rect + '/></clipPath>');
    return '<g clip-path="url(#' + id + ')">' + content + '</g>';
  }
  const coordinates = axis === 'x' ? 'x1="' + x + '" x2="' + (x + overlap) + '" y1="0" y2="0"'
    : 'y1="' + y + '" y2="' + (y + overlap) + '" x1="0" x2="0"';
  defs.push('<linearGradient id="' + id + '-fade" gradientUnits="userSpaceOnUse" ' + coordinates +
    '><stop stop-color="white" stop-opacity="0"/><stop offset="1" stop-color="white"/></linearGradient>');
  defs.push('<mask id="' + id + '" maskUnits="userSpaceOnUse" x="' + x + '" y="' + y + '" width="' +
    width + '" height="' + height + '">' + rect + ' fill="url(#' + id + '-fade)"/></mask>');
  return '<g mask="url(#' + id + ')">' + content + '</g>';
}

export function traceArtworkColors(paint, width, height, onProgress, trace) {
  if (width * height <= singlePassPixels) {
    onProgress('塗りをパスに変換中 1/1');
    return traceRegion(paint, width, 0, 0, width, height, trace);
  }
  // Balanced partitions bound the WASM working set without a tiny last strip.
  // Adjacent fits overlap. Blend their opaque paint first within each row, then
  // between the completed rows. Keep the masks with the editable colour paths
  // so the PSD's embedded SVG uses exactly the same resources.
  const cols = Math.ceil(width / tileSide), rows = Math.ceil(height / tileSide), defs = [], groups = [];
  let done = 0;
  for (let row = 0; row < rows; row++) {
    const y = Math.floor(row * height / rows), bottom = Math.min(height, Math.floor((row + 1) * height / rows) + overlap);
    const top = Math.max(0, y - halo), traceHeight = Math.min(height, bottom + halo) - top, tiles = [];
    for (let col = 0; col < cols; col++) {
      onProgress('塗りをパスに変換中 ' + (++done) + '/' + (cols * rows));
      const x = Math.floor(col * width / cols), right = Math.min(width, Math.floor((col + 1) * width / cols) + overlap);
      const left = Math.max(0, x - halo), traceWidth = Math.min(width, right + halo) - left;
      const paths = traceRegion(paint, width, left, top, traceWidth, traceHeight, trace);
      if (!paths) continue;
      const positioned = '<g transform="translate(' + left + ' ' + top + ')">' + paths + '</g>';
      tiles.push(joinRegion(positioned, defs, 'paint-tile-' + done, x, y, right - x, bottom - y, col ? 'x' : ''));
    }
    if (tiles.length) {
      const strip = tiles.join('');
      groups.push(row ? joinRegion(strip, defs, 'paint-row-' + row, 0, y, width, bottom - y, 'y') : strip);
    }
  }
  return (defs.length ? '<defs>' + defs.join('') + '</defs>' : '') + groups.join('');
}
