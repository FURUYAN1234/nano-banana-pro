// The color tracer uses binary coverage. Keep intermediate PNG alpha in SVG
// geometry so the editable artwork can still be displayed against any backdrop.
export function artworkOpacity(pixels, width, height) {
  let partial = false;
  let nonzeroAlpha;
  let uniform = true;
  for (let at = 3; at < pixels.length; at += 4) {
    const alpha = pixels[at];
    if (!alpha) continue;
    if (alpha < 255) partial = true;
    if (nonzeroAlpha === undefined) nonzeroAlpha = alpha;
    else if (alpha !== nonzeroAlpha) uniform = false;
  }
  if (!partial) return {defs: '', attribute: ''};
  if (uniform) return {defs: '', attribute: ` opacity="${nonzeroAlpha / 255}"`};

  // Merge identical horizontal runs on consecutive rows. A flat wash costs
  // one rectangle even on a full-size page. Limit the size of individual paths.
  const paths = [];
  const byAlpha = new Map();
  let previous = new Map();
  function flush(alpha, rectangles) {
    const opacity = alpha === 255 ? '' : ` fill-opacity="${alpha / 255}"`;
    paths.push(`<path${opacity} d="${rectangles.join('')}"/>`);
    rectangles.length = 0;
  }
  function finish(run) {
    let rectangles = byAlpha.get(run.alpha);
    if (!rectangles) byAlpha.set(run.alpha, rectangles = []);
    const runWidth = run.end - run.x;
    rectangles.push(`M${run.x} ${run.y}h${runWidth}v${run.height}h-${runWidth}Z`);
    if (rectangles.length === 2048) flush(run.alpha, rectangles);
  }
  for (let y = 0; y < height; y++) {
    const current = new Map();
    for (let x = 0; x < width;) {
      const alpha = pixels[(y * width + x) * 4 + 3];
      const start = x++;
      while (x < width && pixels[(y * width + x) * 4 + 3] === alpha) x++;
      if (!alpha) continue;
      const run = previous.get(start);
      if (run && run.end === x && run.alpha === alpha) {
        run.height++;
        previous.delete(start);
        current.set(start, run);
      } else {
        current.set(start, {x: start, end: x, y, height: 1, alpha});
      }
    }
    for (const run of previous.values()) finish(run);
    previous = current;
  }
  for (const run of previous.values()) finish(run);
  for (const [alpha, rectangles] of byAlpha) if (rectangles.length) flush(alpha, rectangles);
  return {
    defs: `<mask id="art-opacity" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}" fill="white">${paths.join('')}</mask>`,
    attribute: ' mask="url(#art-opacity)"',
  };
}
