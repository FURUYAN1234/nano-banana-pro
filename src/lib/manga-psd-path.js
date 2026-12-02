import svgpath from 'svgpath';

// Coordinates here are full-paper pixels. ag-psd performs PSD's signed 8.24 normalization.
export function photoshopShape(pathData, transform) {
  let path = svgpath(pathData);
  if (transform) path = path.transform(transform);
  path = path.abs().unshort().unarc();
  if (path.err) throw Error('フキダシの輪郭を解釈できませんでした。');
  const paths = [];
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  let knots = [];
  let last;
  const include = (x, y) => {
    bounds[0] = Math.min(bounds[0], x);
    bounds[1] = Math.min(bounds[1], y);
    bounds[2] = Math.max(bounds[2], x);
    bounds[3] = Math.max(bounds[3], y);
  };
  const add = (x, y) => {
    last = {linked: false, points: [x, y, x, y, x, y]};
    knots.push(last);
    include(x, y);
  };
  const close = () => {
    if (knots.length > 1) {
      const first = knots[0].points, end = last.points;
      if (first[2] === end[2] && first[3] === end[3]) {
        first[0] = end[0]; first[1] = end[1];
        knots.pop();
      }
    }
    if (knots.length > 65535) throw Error('フキダシの1輪郭がPSDの点数上限を超えています。');
    if (knots.length > 1) paths.push({knots, fillRule: 'non-zero'});
    knots = [];
    last = null;
  };
  path.iterate(([command, a, b, c, d, e, f], _, x, y) => {
    if (command === 'M') { close(); add(a, b); return; }
    if (command === 'Z' || command === 'z') { close(); return; }
    if (!last) add(x, y);
    if (command === 'L' || command === 'H' || command === 'V') {
      const endX = command === 'V' ? x : a, endY = command === 'L' ? b : command === 'V' ? a : y;
      if (endX !== x || endY !== y) add(endX, endY);
      return;
    }
    if (command !== 'C' && command !== 'Q') throw Error('未対応のフキダシ曲線です。');
    const cubic = command === 'C';
    const endX = cubic ? e : c, endY = cubic ? f : d;
    const outX = cubic ? a : (x + 2 * a) / 3, outY = cubic ? b : (y + 2 * b) / 3;
    const inX = cubic ? c : (endX + 2 * a) / 3, inY = cubic ? d : (endY + 2 * b) / 3;
    last.points[4] = outX; last.points[5] = outY;
    add(endX, endY);
    last.points[0] = inX; last.points[1] = inY;
    include(outX, outY); include(inX, inY);
  });
  close();
  if (paths.length) paths[0].operation = 'combine';
  return {paths, bounds, data: path.toString()};
}
