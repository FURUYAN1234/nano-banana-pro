"""Local refinement of separated black strokes on white paper."""
import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

from clip_strokes import paint_path


# CLIP STUDIO PAINT EX 4.1.4, antialias level 1. Mean profiles of
# horizontal test lines at different pixel phases. Columns run inward
# from the nominal edge in quarter-pixel steps. The three rows per
# radius describe 18%, 45% and full opacity. No artwork is used here.
_RADII = (.8, 1., 1.2, 1.6, 2., 3.)
_RESPONSE = np.array([
    [[4,18,29,35,35,35,35,35,35,35], [10,44,70,82,83,83,83,83,83,83],
     [23,93,141,162,163,163,163,163,163,163]],
    [[0,8,26,39,44,44,44,44,44,44], [0,22,62,91,102,102,102,102,102,102],
     [0,47,127,175,192,192,192,192,192,192]],
    [[0,9,25,38,48,50,50,50,50,50], [0,23,60,90,110,116,116,116,116,116],
     [0,50,123,174,203,211,211,211,211,211]],
    [[0,9,23,36,47,59,66,67,67,67], [1,23,56,85,110,133,146,147,147,147],
     [1,51,115,166,203,228,238,240,240,240]],
    [[0,10,25,40,60,77,90,100,103,103], [0,26,60,95,133,162,182,195,199,199],
     [0,57,122,179,223,244,253,255,255,255]],
    [[0,12,31,55,77,97,117,130,138,145], [0,30,74,122,160,189,212,223,229,234],
     [0,65,144,208,240,252,255,255,255,255]],
], dtype=np.float32)/255


def brush_depth(radius, opacity, distance):
    """Predict ink on white for one locally straight part of a stroke."""
    # On cross sections one radius and opacity apply to the entire row.
    ir = np.interp(radius, _RADII, np.arange(len(_RADII)))
    io = np.interp(opacity, (.18, .45, 1.), (0., 1., 2.))
    r, o, d, ir, io = np.broadcast_arrays(radius, opacity, distance, ir, io)
    coverage = ndi.map_coordinates(_RESPONSE, (ir, io, 4*(r-d)), order=1, mode="nearest")
    return coverage*np.minimum(o/.18, 1.)*np.clip(1+5*(r-d), 0., 1.)


def _profile_step(points, tangents, ink, lower):
    # Sample an actual row/column of pixels. Project the distances onto
    # the normal instead of resampling an already antialiased original.
    length = np.linalg.norm(tangents, axis=1)
    normals = tangents[:, ::-1]*[-1., 1.]/np.maximum(length[:, None], 1.)
    axis = np.argmax(abs(normals), axis=1)
    x, y, radius, opacity = points.T
    offsets = np.arange(-4, 5)
    xx = np.floor(x).astype(int)[:, None]+(1-axis[:, None])*offsets
    yy = np.floor(y).astype(int)[:, None]+axis[:, None]*offsets
    h, w = ink.shape
    inside = (xx >= 0) & (xx < w) & (yy >= 0) & (yy < h)
    xx, yy = xx.clip(0, w-1), yy.clip(0, h-1)
    distance = (xx+.5-x[:, None])*normals[:, 0:1]+(yy+.5-y[:, None])*normals[:, 1:2]
    target = ink[yy, xx]/255.
    below = lower[yy, xx]/255.
    # A single contiguous ridge is identifiable. Leave forks, adjacent
    # hatching and solid interiors to the original geometric fit.
    active = (target >= .15) & inside
    starts = active & ~np.pad(active[:, :-1], ((0, 0), (1, 0)))
    valid = ((starts.sum(1) == 1) & active[:, 4] & (length > 1.)
             & ~active[:, 0] & ~active[:, -1] & inside.all(1))
    # First moment of the visible cross-section gives a fractional center.
    shift = (distance*target).sum(1)/np.maximum(target.sum(1), .01)
    shift = np.clip(shift*.65, -.22, .22)
    full = below+(1-below)*target
    def loss(dx, dr):
        pred = brush_depth((radius+dr)[:, None], opacity[:, None], abs(distance-dx[:, None]))
        composite = below+(1-below)*pred
        error = abs(composite-full)
        # Thin transparent paint on top of a light wash can read as
        # a second edge. Penalize that overlap in the composited image.
        overlap = np.maximum(composite-full, 0.)*np.minimum(below*4., 1.)
        band = np.clip((composite-.29)*6., -.5, .5)
        target_band = np.clip((full-.29)*6., -.5, .5)
        # A marginal ridge on paper is vulnerable to small differences
        # between the brush model and the saved, quantized preview.
        weak_edge = (target >= .29) & (target < .68)
        lost = np.maximum(np.minimum(target+.03, .36)-pred, 0.)*weak_edge
        return (error+.38*abs(band-target_band)+overlap+1.5*lost).sum(1)
    zero = np.zeros_like(shift)
    best = loss(zero, 0.)
    dx, dr = zero.copy(), zero.copy()
    for move, grow in ((shift, 0.), (zero, -.08), (zero, .11), (shift, -.08), (shift, .11)):
        cost = loss(move, grow)+.035+.16*(abs(move)+abs(grow))
        take = valid & (cost < best) & (radius+grow >= .8) & (radius+grow <= 3.)
        best[take], dx[take], dr[take] = cost[take], move[take], grow
    return np.column_stack((normals*dx[:, None], dr))


def fit_profiles(lines, ink, lower):
    """Correct brush-space centers and radii without changing caps or point count."""
    if not lines:
        return []
    ends = np.cumsum([len(line) for line in lines])
    points = np.concatenate(lines)
    steps = np.diff(points[:, :2], axis=0)
    p, q = steps[:-1], steps[1:]
    smooth = (p*q).sum(1) > .7*np.linalg.norm(p, axis=1)*np.linalg.norm(q, axis=1)
    use = np.zeros(len(points), bool)
    use[1:-1] = smooth
    use[ends-1] = False
    use[ends[:-1]] = False
    use &= (points[:, 2] <= 2.3) & (points[:, 3] >= .25)
    indices = np.flatnonzero(use)
    for start in range(0, len(indices), 4096):
        i = indices[start:start+4096]
        tangent = points[i+1, :2]-points[i-1, :2]
        points[i, :3] += _profile_step(points[i], tangent, ink, lower)
    return [points[stop-len(line):stop] for line, stop in zip(lines, ends)]


def _insert_samples(lines, ink):
    """Spend extra knots on under-sampled transitions, never uniform spans."""
    counts = np.array([len(s) for s in lines])
    ends = np.cumsum(counts)
    p = np.concatenate(lines)
    delta = np.diff(p[:, :2], axis=0)
    length = np.linalg.norm(delta, axis=1)
    valid = (length >= 1.85) & (length <= 12)
    valid[ends[:-1]-1] = False
    # Guard both sides of a corner. Subdivision on its chord would
    # change the incoming and outgoing tangents of the original spline.
    aligned = (delta[1:]*delta[:-1]).sum(1) >= .93*length[1:]*length[:-1]
    valid[1:] &= aligned
    valid[:-1] &= aligned
    valid[np.r_[0, ends[:-1]]] = False
    valid[ends-2] = False
    valid &= (p[:-1, 2] <= 3.) & (p[1:, 2] <= 3.) & (p[:-1, 3] >= .31)
    idx = np.flatnonzero(valid)
    if not len(idx):
        return p, ends
    # Subdivide at pixel spacing. Only insert points where the source
    # or the shape changes along the chord.
    parts = np.ceil(length[idx]/1.24).astype(int)
    if parts.sum() > 450000:
        return p, ends
    j = np.repeat(idx, parts-1)
    starts = np.cumsum(parts-1)-(parts-1)
    frac = (np.arange(len(j))+1-np.repeat(starts, parts-1))/np.repeat(parts, parts-1)
    sample = p[j]+frac[:, None]*(p[j+1]-p[j])
    normal = delta[j, ::-1]*[-1., 1.]/length[j, None]
    def section(xy):
        xy = xy[:, None, :]+normal[:, None, :]*np.arange(-3, 4)[None, :, None]
        x, y = np.floor(xy).astype(int).T
        return ink[y.clip(0, len(ink)-1), x.clip(0, ink.shape[1]-1)].T
    values = section(sample[:, :2])
    left = section(p[j, :2])
    right = section(p[j+1, :2])
    variation = np.maximum(abs(values.astype(int)-left), abs(values.astype(int)-right))
    # A change caused only by crossing a pixel boundary on a dark,
    # uniform edge does not justify another control point.
    change = np.maximum(abs(values[:, 3].astype(int)-left[:, 3]),
                        abs(values[:, 3].astype(int)-right[:, 3]))
    keep = ((values[:, 3] >= 55) & (variation.max(1) >= 32) & (sample[:, 3] < .9)
            & ((change >= 22) | (abs(p[j, 3]-p[j+1, 3]) >= .12))
            & (np.count_nonzero(values >= 55, axis=1) <= 5))
    j = j[keep]
    if not len(j):
        return p, ends
    pos = j+1+np.arange(len(j))
    result = np.empty((len(p)+len(pos), 4))
    inserted = np.zeros(len(result), bool)
    inserted[pos] = True
    result[inserted] = sample[keep]
    result[~inserted] = p
    return result, ends+np.searchsorted(j, ends)


def _optimize_sections(points, tangent, ink, lower, rounds):
    """Bounded search over center, radius and brush opacity on measured profiles."""
    length = np.linalg.norm(tangent, axis=1)
    unit = tangent[:, ::-1]*[-1., 1.]/np.maximum(length[:, None], 1.e-6)
    axis = np.argmax(abs(unit), axis=1)
    x, y, radius, opacity = points.T
    span = np.arange(-4, 5)
    xx = np.floor(x).astype(int)[:, None]+(1-axis[:, None])*span
    yy = np.floor(y).astype(int)[:, None]+axis[:, None]*span
    h, w = ink.shape
    valid = (xx.min(1) >= 0) & (xx.max(1) < w) & (yy.min(1) >= 0) & (yy.max(1) < h)
    xx, yy = xx.clip(0, w-1), yy.clip(0, h-1)
    dist = (xx+.5-x[:, None])*unit[:, 0:1]+(yy+.5-y[:, None])*unit[:, 1:2]
    target = ink[yy, xx]/255.
    under = lower[yy, xx]/255.
    active = target >= .15
    valid &= active[:, 4] & ~active[:, 0] & ~active[:, -1]
    valid &= (active[:, 1:] != active[:, :-1]).sum(1) == 2
    valid &= (target.max(1) >= .295) & (length > .9)
    result = np.zeros_like(points)
    if not valid.any():
        return result
    dist, target, under = dist[valid], target[valid], under[valid]
    radius, opacity = radius[valid], opacity[valid]
    composite = under+(1-under)*target
    def band(v):
        return np.clip((v-.292)*10., -.5, .5)
    ref = band(target)
    full = band(composite)
    def score(adjustment):
        shift, dr, gain = adjustment.T
        depth = brush_depth((radius+dr)[:, None], (opacity+gain)[:, None],
                            abs(dist-shift[:, None]))
        rendered = under+(1-under)*depth
        # Balance threshold crossings with continuous error and double
        # exposure. Moving a point costs more than a small change of tone.
        error = abs(rendered-composite)+.52*abs(band(rendered)-full)
        error += .46*abs(band(depth)-ref)+.25*abs(depth-target)
        error += .65*np.maximum(rendered-composite, 0)*np.minimum(under*5, 1.)
        return error.sum(1)+abs(shift)*.28+abs(dr)*.26+abs(gain)*.34
    best = np.zeros((len(radius), 3))
    cost = score(best)
    for iteration in range(rounds):
        center = best.copy()
        scale = .5**iteration
        for delta in ((.15,0,0),(-.15,0,0),(0,.1,0),(0,-.1,0),
                      (0,0,.085),(0,0,-.085),(0,-.1,.085),(0,.1,-.085)):
            cand = center+np.multiply(delta, scale)
            r, o = radius+cand[:, 1], opacity+cand[:, 2]
            accept = (r >= .79) & (r <= 3.) & (o <= 1.) & (o >= .25)
            value = score(cand)
            take = accept & (value+.008*scale < cost)
            best[take], cost[take] = cand[take], value[take]
    # A spline affects neighbouring cross-sections too. Limit the step
    # of a single knot when the local model favours a different brush.
    result[valid] = np.column_stack((best[:, :1]*unit[valid], best[:, 1:]))*.35
    return result


def optimize_profiles(lines, ink, lower, rounds=3):
    if not lines or rounds <= 0:
        return lines
    points, ends = _insert_samples(lines, ink)
    v = np.diff(points[:, :2], axis=0)
    length = np.linalg.norm(v, axis=1)
    ok = np.zeros(len(points), bool)
    ok[1:-1] = (v[:-1]*v[1:]).sum(1) > .78*length[:-1]*length[1:]
    ok[ends-1] = False
    ok[ends[:-1]] = False
    ok &= (points[:, 2] <= 2.8) & (points[:, 3] >= .29) & (points[:, 3] < .9)
    use = np.flatnonzero(ok)
    result = points.copy()
    for start in range(0, len(use), 4096):
        i = use[start:start+4096]
        tangent = points[i+1, :2]-points[i-1, :2]
        result[i] += _optimize_sections(points[i], tangent, ink, lower, rounds)
    # The measured brush expands midtones on thin, shaded runs. Fade
    # this correction out on both light pencil and opaque ink.
    weight = np.interp(points[:, 3], [.30, .46, .82, .9], [0., 1., 1., 0.])
    weight *= np.clip(3.-points[:, 2], 0., 1.)
    weight[ends-1] = 0.
    weight[np.r_[0, ends[:-1]]] = 0.
    result[:, 2] *= 1.-.03*weight
    return [result[i:j] for i, j in zip(np.r_[0, ends[:-1]], ends)]


def _best_stamps(keys, quality):
    """One stable sort per block. Resolve equal maxima in drawing order."""
    order = np.argsort(keys, kind="stable")
    if not len(order):
        return order
    starts = np.r_[0, np.flatnonzero(np.diff(keys[order]))+1]
    levels = quality[order]
    best = np.maximum.reduceat(levels, starts)
    winners = np.flatnonzero(levels == np.repeat(best, np.diff(np.r_[starts, len(order)])))
    return order[winners[np.searchsorted(winners, starts)]]


def _brush_contacts(points, ends, shape, *, coalesce=False):
    """Return the closest spline sample per stroke and pixel, including caps."""
    h, w = shape
    xy = points[:, :2]
    starts = np.r_[0, ends[:-1]]
    delta = np.diff(xy, axis=0)
    delta[ends[:-1]-1] = 0
    tangent = np.empty_like(xy)
    tangent[1:-1] = (delta[1:]+delta[:-1])*.5
    tangent[starts], tangent[ends-1] = delta[starts], delta[ends-2]
    length = np.linalg.norm(delta, axis=1)
    steps = np.ceil(length*2.1).astype(np.int32)
    # Skip broad marks and bound memory on native-sized pages.
    steps[np.minimum(points[:-1, 2], points[1:, 2]) > 3.2] = 0
    steps[steps > 0] += 1
    # Discard the optional pass before allocating large stamp arrays.
    if (not steps.any() or steps.sum() > 850000 or
            np.dot(steps.astype(float), np.minimum(4., points[:-1, 2]+.8)**2) > 4600000):
        return None
    seg = np.repeat(np.arange(len(steps)), steps)
    u = (np.arange(len(seg))-np.repeat(np.cumsum(steps)-steps, steps))/(steps[seg]-1)
    # The general brush solver uses both one-sided tangents at knots.
    # Only the thin-pen solver consistently uses the incoming tangent.
    if coalesce:
        keep = (u != 0) | (np.roll(seg, 1) != seg-1)
        keep[0] = True
        seg, u = seg[keep], u[keep]
    slope, stop, chord = tangent[seg], tangent[seg+1], delta[seg]
    v = u[:, None]
    centers = xy[seg]+v*(slope+v*(3*chord-2*slope-stop+v*(slope+stop-2*chord)))
    radius = points[seg, 2]+u*(points[seg+1, 2]-points[seg, 2])
    line = np.searchsorted(ends, seg, side="right")
    keys, stamps, strengths = [], [], []
    count = 0
    spans = tuple(np.arange(-n, n+1) for n in range(5))
    for offset in range(0, len(seg), 8192):
        part = slice(offset, offset+8192)
        cx, cy = centers[part].T
        rr = np.minimum(3.6, radius[part]+.28)
        span = spans[int(np.floor(rr.max()+.5))]
        xx = np.floor(cx).astype(np.int32)[:, None]+span
        yy = np.floor(cy).astype(np.int32)[:, None]+span
        row, sy, sx = np.nonzero(((xx+.5-cx[:, None])**2)[:, None, :]
                                 + ((yy+.5-cy[:, None])**2)[:, :, None] <= rr[:, None, None]**2)
        x, y = xx[row, sx], yy[row, sy]
        valid = (x >= 0) & (x < w) & (y >= 0) & (y < h)
        k = row[valid]+offset
        key = (line[k]*h+y[valid])*w+x[valid]
        # Most duplicate samples occur within one small batch.
        dist = np.hypot(x[valid]+.5-centers[k, 0], y[valid]+.5-centers[k, 1])
        quality = radius[k]-dist
        pick = _best_stamps(key, quality)
        strengths.append(quality[pick])
        count += len(pick)
        if count > 1200000:
            return None
        keys.append(key[pick])
        stamps.append(k[pick])
    key, sample = np.concatenate(keys), np.concatenate(stamps)
    if not len(key):
        return None
    # Reuse the radial clearances already computed for each block.
    take = _best_stamps(key, np.concatenate(strengths))
    sample = sample[take]
    pixel = key[take] % (h*w)
    dx = pixel % w+.5-centers[sample, 0]
    dy = pixel//w+.5-centers[sample, 1]
    return (pixel, seg[sample], u[sample], dx, dy)


def _spline_depth(r, opacity, distance):
    # The measured flat profile underestimates repeated dabs on a spline,
    # particularly near the middle of a translucent hairline.
    d = brush_depth(r, opacity, distance)
    gain = np.interp(opacity, [.2, .5, .8, 1.], [.14, .22, .18, .115])
    core = np.clip((r-distance-.42)*2, 0., 1.)
    fine = np.clip((1.05-r)*5., 0., 1.)*np.clip((.5-opacity)*10., 0., 1.)
    return np.minimum(.999, d*(1+gain+.08*core+.13*fine))


# Robust ridge fit to single-stroke contacts in a saved EX 4.1.4 preview.
# See tools/fit_clip_response.py for the calibration procedure.
_RESPONSE_COEFS = (
    0.4521772, 0.5169617, 0.3388492, -0.5022546, -0.3643693, 0.2890754,
    -0.0483814, 0.1793119, 0.2280034, -0.2013841, -0.2297096, -0.4504112,
    0.2129895, -0.0617487, -0.0803817, 0.0405783, -0.635441, -0.5412849,
    -0.2368187, 0.2821974, -0.0208287, -0.227764, 0.2041894,
)


def _response_features(r, opacity, distance, depth, angle, spacing):
    # Predict residual ink, conditional on an existing brush contact.
    # Gating keeps zero coverage and fully opaque centres fixed.
    weight = depth*(1.-depth)
    rim = np.clip((r-distance)*1.6-.8, -1., 1.)
    fine = np.clip((1.35-r)*2., -.5, 1.)
    pale = 1.-opacity
    yield weight
    for feature in (rim, fine, pale, rim*rim, fine*fine, pale*pale,
                    rim*fine, rim*pale, fine*pale, rim*fine*pale, depth,
                    angle, angle*rim, angle*fine, angle*pale, spacing, spacing*rim,
                    spacing*fine, spacing*pale, angle*spacing, angle**2, spacing**2):
        yield weight*feature


def _learned_depth(r, opacity, distance, angle, spacing):
    # Limit simultaneous feature products on dense, full-size pages.
    if r.size > 65536:
        result = np.empty(r.shape, dtype=float)
        for start in range(0, r.size, 65536):
            part = slice(start, start+65536)
            result[part] = _learned_depth(r[part], opacity[part], distance[part],
                                          angle[part], spacing[part])
        return result
    depth = _spline_depth(r, opacity, distance)
    features = _response_features(r, opacity, distance, depth, angle, spacing)
    correction = sum(c*f for c, f in zip(_RESPONSE_COEFS, features))
    safe = (r >= .8) & (r <= 3.1) & (opacity >= .29) & (depth > .01)
    return np.clip(depth+np.where(safe, correction.clip(-.10, .10), 0.), 0., .999)


def _scale_samples(positions, group, x, y, ref, ink, lower=None):
    """Bounded half-scale cells and 2x edge probes, without a 2x page."""
    h, w = ink.shape
    row, col = np.divmod(positions, w)
    cells = (row//2)*((w+1)//2)+col//2
    coarse = np.unique(cells, return_inverse=True)[1].ravel()
    # Bisect an edge towards its centre. Only isolated ink is measurable
    # here. Crossings and end caps still use the joint native image.
    single = np.bincount(group)[group] == 1
    take = np.flatnonzero(single & (ref[:, 2] <= 1.55) & (ref[:, 3] >= .3)
                          & (abs(np.hypot(x, y)-ref[:, 2]+.42) < .52))
    take = take[::max(1, (len(take)+119999)//120000)]
    vertical = abs(y[take]) > abs(x[take])
    sx = np.where(vertical, 0, -np.sign(x[take])).astype(int)
    sy = np.where(vertical, -np.sign(y[take]), 0).astype(int)
    j = group[take]
    tx, ty = col[j]+sx, row[j]+sy
    valid = (tx >= 0) & (ty >= 0) & (tx < w) & (ty < h)
    a = ink[row[j], col[j]].astype(float)
    b = ink[ty.clip(0, h-1), tx.clip(0, w-1)].astype(float)
    ok = valid & (b-a >= 26)
    if lower is not None:
        # Do not interpret another line or retained raster as the centre.
        adjacent = ty.clip(0, h-1)*w+tx.clip(0, w-1)
        idx = np.searchsorted(positions, adjacent).clip(max=len(positions)-1)
        ok &= (positions[idx] == adjacent) & (np.bincount(group)[idx] == 1)
        ok &= (lower.ravel()[positions[j]] == 0) & (lower.ravel()[adjacent] == 0)
    return coarse, take[ok], sx[ok]*.5, sy[ok]*.5, (a[ok]+b[ok])/510.


def balance_strokes(lines, ink, lower, edge, passes=None):
    """Fit neighbouring editable strokes against one shared raster prediction."""
    if not lines or (passes is not None and passes < 1):
        return lines
    ends = np.cumsum([len(line) for line in lines])
    if ends[-1] > 400000 or any(len(line) < 2 for line in lines):
        return lines
    original = np.concatenate(lines)
    if passes is None:
        # On uniformly pale or dark pages, repeated geometric corrections
        # rapidly overfit individual edge pixels. Mixed ink needs more work.
        saturated = np.mean(original[:, 3] >= .90)
        passes = 3 if .20 < saturated < .85 else 1
    contacts = _brush_contacts(original, ends, ink.shape)
    if contacts is None:
        return lines
    pixels, i, u, x, y = contacts
    positions, group = np.unique(pixels, return_inverse=True)
    group = group.ravel()
    del contacts, pixels
    target = ink.ravel()[positions]/255.
    fringe = edge.ravel()[positions]/255.
    below = lower.ravel()[positions]/255.
    source = below+(1-below)*target
    # Retained ink is evidence of the contour, not a second opacity target.
    outline = np.maximum(target, np.minimum(fringe, .43)*(1-below))
    # Smooth ink membership near threshold so that gradients can move an
    # edge by a fraction of a pixel without toggling the entire profile.
    def band(a):
        return np.clip((a-.293)*7., -.5, .5)
    wanted = band(outline)
    combined = band(source)
    ref = original[i]+u[:, None]*(original[i+1]-original[i])
    delta = original[i+1, :2]-original[i, :2]
    length = np.hypot(delta[:, 0], delta[:, 1])
    angle = abs(2*delta[:, 0]*delta[:, 1])/np.maximum(length**2, 1e-8)
    spacing = np.clip((length-1.)/3., -.3, 1.)
    cells, probes, sx, sy, enlarged = _scale_samples(positions, group, x, y, ref, ink, lower)

    def predict(points):
        step = points-original
        dx, dy, dr, do = (step[i]+u[:, None]*(step[i+1]-step[i])).T
        xx, yy = x-dx, y-dy
        distance = np.hypot(xx, yy)
        radius, opacity = ref[:, 2]+dr, ref[:, 3]+do
        depth = _learned_depth(radius, opacity, distance, angle, spacing)
        # In optical density, contributions of separate strokes add.
        trans = np.exp(np.bincount(group, weights=np.log1p(-depth)))
        vector = 1-trans
        full = below+(1-below)*vector
        loss = (abs(vector-target)+.88*abs(band(vector)-wanted)
                +.55*abs(full-source)+.37*abs(band(full)-combined))
        # Compare integrated ink at half scale and actual doubled brush
        # radii at half-pixel offsets. The high-resolution target is an
        # interpolation, so native measurements carry more weight.
        coarse = np.bincount(cells, weights=source-full)*.25
        dist2 = np.hypot(xx[probes]+sx, yy[probes]+sy)*2.
        zoom = enlarged-_spline_depth(radius[probes]*2., opacity[probes], dist2)
        score = loss.sum()+.48*abs(coarse).sum()+.20*abs(zoom).sum()
        return score, vector, depth, distance, trans, coarse, zoom, loss

    def project(value):
        return (np.bincount(i, weights=(1-u)*value, minlength=len(original))
                + np.bincount(i+1, weights=u*value, minlength=len(original)))
    points = original
    state = predict(points)
    eligible = (original[:, 2] >= .8) & (original[:, 2] < 3.1) & (original[:, 3] >= .29)
    start = np.r_[0, ends[:-1]]
    rows = np.floor(original[:, 1]).astype(int).clip(0, ink.shape[0]-1)
    cols = np.floor(original[:, 0]).astype(int).clip(0, ink.shape[1]-1)
    # A nearly uniform, faint stroke can fade along its entire length if
    # a small brush error is applied repeatedly. Keep the initial profile
    # when no reliable contrast change supports another correction.
    peak = ndi.maximum_filter(ink, 3, mode="constant")[rows, cols]
    low = np.minimum.reduceat(peak, start)
    high = np.maximum.reduceat(peak, start)
    faint = (high <= 96) & (high-low <= 4)
    eligible &= ~np.repeat(faint, ends-start)
    if (original[:, 2] > 3.2).any():
        # Wide interiors are not modelled by the small stamp neighbourhood.
        # Freeze fine lines at those crossings instead of widening them.
        broad = ndi.minimum_filter(ink, 5, mode="constant") >= 75
        broad = ndi.maximum_filter(broad, 7, mode="constant")
        eligible &= ~broad[rows, cols]
    eligible[start] = eligible[ends-1] = False
    retained = ndi.maximum_filter(lower, 3, mode="constant")[rows, cols]
    keep_width = (retained >= 75) & (original[:, 2] <= 1.15)
    # Attribute the joint pixel residual to its adjacent control points.
    share = 1./np.bincount(group)[group]
    for _ in range(passes):
        cost, vector, depth, distance, trans, coarse, zoom, loss = state
        # Fit opposing edges through a signed normal displacement and a
        # shared radius change. Downweight the ink covered by other lines.
        full = below+(1-below)*vector
        error = .36*(target-vector)+.18*(wanted-band(vector))
        error += .09*(source-full)*(1-below)
        # Propose a stronger step only on missing or marginal contours.
        # The bounded update must still improve the joint render score.
        error += .60*((outline >= 75/255.) & (full < .36))*(1-below)
        error += .11*(combined-band(full))*(1-below)
        error += .08*coarse[cells]*(1-below)
        error[group[probes]] += .045*zoom
        other = trans[group]/(1-depth)
        edge_weight = np.clip(1.25-abs(distance-ref[:, 2]+.44)*1.45, 0., 1.)*other
        mass = .34+project(edge_weight)
        force = error[group]*edge_weight
        inv = 1/np.maximum(distance, .25)
        shift_x = project(force*x*inv)/mass
        shift_y = project(force*y*inv)/mass
        width = project(force)/mass
        dark = depth*other
        opacity = project(error[group]*dark)/(.55+project(dark))
        # Multiple semitransparent strokes contribute to the same pixel.
        # Even near saturation, penalize shared excess over the target.
        excess = np.maximum(vector-target, 0.)[group]*(1-other)*depth
        opacity -= .5*project(excess)/(.55+project(depth))
        direction = np.column_stack((shift_x, shift_y, width*.58, opacity*.35))
        direction[~eligible] = 0.
        limits = np.array([.24, .24, .145, .105])
        winner = None
        local = project(loss[group]*share)
        mixed = points.copy()
        for strength in (1.25, .55):
            delta = np.clip(points-original+direction*strength, -limits, limits)
            candidate = original+delta
            candidate[:, 2] = np.maximum(candidate[:, 2], np.minimum(original[:, 2], .8))
            candidate[:, 3] = np.minimum(candidate[:, 3], 1.)
            candidate[keep_width, 2] = np.minimum(candidate[keep_width, 2], original[keep_width, 2])
            trial = predict(candidate)
            # A whole-page improvement can conceal a worse local fit.
            error_at_point = project(trial[-1][group]*share)
            improve = eligible & (error_at_point < local)
            mixed[improve] = candidate[improve]
            local[improve] = error_at_point[improve]
            if trial[0]+.00001*state[0] < cost:
                winner, cost = (candidate, trial), trial[0]
        # The interpolated curve and overlapping neighbours couple these
        # decisions. Re-render the combination before accepting it.
        if np.any(mixed != points):
            trial = predict(mixed)
            if trial[0]+.00001*state[0] < cost:
                winner = mixed, trial
        if winner is None:
            break
        points, state = winner
    return [points[a:b] for a, b in zip(start, ends)]


def _endpoint(line):
    """Outward tangent, change in direction and local bend over two chords."""
    if line[0, 2] > 1.35 or np.linalg.norm(line[0, :2]-line[-1, :2]) < 2.5:
        return None
    if len(line) == 2:
        diff = line[0, :2]-line[1, :2]
        return diff/np.linalg.norm(diff), np.zeros(2)
    arc = np.cumsum(np.linalg.norm(np.diff(line[:, :2], axis=0), axis=1))
    if arc[0] > 6:
        # Inserting anchors into a long curved span would change its
        # opposite tangent. Only subdivide genuine two-point lines.
        return None
    reach = min(7., arc[-1])
    sample = np.array([.43*reach, reach])
    i = np.searchsorted(arc, sample)
    gap = arc[i]-np.where(i > 0, arc[i-1], 0.)
    weight = (arc[i]-sample)/np.maximum(gap, 1e-6)
    delta = line[0, :2]-line[i+1, :2]+weight[:, None]*(line[i+1, :2]-line[i, :2])
    distances = np.linalg.norm(delta, axis=1)
    if np.any(distances < .9*sample):
        return None
    u, v = delta/distances[:, None]
    if u@v < .91:
        return None
    turn = u-v
    tangent = u+.5*turn
    return tangent/np.linalg.norm(tangent), turn


def _anchor(line):
    # Keep the end of a simplified straight run from pulling on the
    # short bridge. Gradually increase the spacing away from the join.
    length = np.linalg.norm(line[1, :2]-line[0, :2])
    if length <= 6:
        return line
    steps = int(np.ceil(np.log2(1+length/3.)))
    fractions = (2.**np.arange(1, steps)-1)/(2.**steps-1)
    extra = line[0]+fractions[:, None]*(line[1]-line[0])
    return np.vstack((line[0], extra, line[1:]))


def _bridge(a, b, ta, tb, moved, source, coarse):
    """Use the two tangents to test a short cubic across supported pixels."""
    start, stop = a[0, :2], b[0, :2]
    chord = stop-start
    length = np.linalg.norm(chord)
    if not 1.9 <= length <= 5.5 or abs(a[0, 2]-b[0, 2]) > .5:
        return None
    u, du = ta
    v, dv = tb
    direction = chord/length
    if (u@direction < .8 or v@direction > -.8 or u@v > -.75
            or np.linalg.norm(du-dv) > .38 or abs(a[0, 3]-b[0, 3]) > .42):
        return None
    # Nearly parallel tips on separate tracks would need a sudden S bend.
    if np.linalg.norm(u-v-2*direction)*length > 1.8:
        return None
    t = np.linspace(0., 1., int(np.ceil(length*2))+1)[1:-1, None]
    xy = start+t*t*((3-2*t)*chord+(1-t)*length*v)+t*(1-t)**2*length*u
    x, y = np.floor(xy).astype(int).T
    h, w = source.shape
    if x.min() < 5 or y.min() < 5 or x.max() >= w-5 or y.max() >= h-5:
        return None
    tone = source[y, x]
    known = moved[y, x] > 0
    if tone.min() < 36 or known.all():
        return None
    missing = np.flatnonzero(~known)
    if known[missing[0]:missing[-1]+1].any():
        return None
    normal = direction[::-1]*[-1, 1]
    # Compare ridge contrast at native and half resolution. A flat wash
    # or a transverse branch must not bridge two ends.
    for scale, image in ((1, source), (2, coarse)):
        rows, cols = (np.floor(xy/scale).astype(int).T)[::-1]
        across = np.rint(normal*2).astype(int)
        sides = np.maximum(image[rows+across[1], cols+across[0]],
                           image[rows-across[1], cols-across[0]])
        contrast = image[rows, cols].astype(float)-sides
        if (scale == 1 and np.min(contrast) < 12) or (scale == 2 and np.mean(contrast) < 8):
            return None
    # Retain the measured dip. Do not invent opaque ink between the ends.
    knots = np.arange(1, len(xy)-1, 2)
    center = np.column_stack((xy[knots], np.full(len(knots), .5), tone[knots]/255.))
    strip = np.vstack((a[1::-1], center, b[:2]))
    area, mask = paint_path(strip, source.shape)
    if np.any(mask & (source[area] < 32)):
        return None
    # Transfer only sampled center pixels covered by the new brush,
    # never bystanders under the sides of the two old caps.
    rows, cols = y[missing], x[missing]
    if not mask[rows-area[0].start, cols-area[1].start].all():
        return None
    # Reserve the whole bridge, excluding the original caps. Reject a
    # crossing even when the centre samples miss it by a fraction of a pixel.
    region, bridge = paint_path(np.vstack((a[0], center, b[0])), source.shape)
    yy, xx = np.nonzero(bridge)
    yy += region[0].start
    xx += region[1].start
    along = (xx+.5-start[0])*direction[0]+(yy+.5-start[1])*direction[1]
    inner = (along > max(.7, a[0, 2])) & (length-along > max(.7, b[0, 2]))
    if (moved[yy[inner], xx[inner]] > 0).any():
        return None
    return center, rows, cols, set(zip(yy[inner], xx[inner])) | set(zip(rows, cols))


def reconnect(lines, moved, source):
    """Assemble paths of mutually unambiguous, ink-supported fragments."""
    claimed = np.zeros_like(source, bool)
    if not 2 <= len(lines) <= 50000:
        return lines, claimed
    ends = {}
    for i, line in enumerate(lines):
        for side, part in enumerate((line, line[::-1])):
            tangent = _endpoint(part)
            if tangent is not None:
                ends[2*i+side] = (part, tangent)
    if len(ends) < 2 or len(ends) > 50000:
        return lines, claimed
    keys = list(ends)
    xy = [ends[k][0][0, :2] for k in keys]
    tree = cKDTree(xy)
    # Bounded nearest-neighbor lists avoid all-pairs growth at crossings.
    distance, neighbors = tree.query(xy, k=6, distance_upper_bound=5.51)
    h, w = source.shape
    padded = np.pad(source, ((0, h%2), (0, w%2)))
    coarse = padded.reshape((h+1)//2, 2, (w+1)//2, 2).mean(axis=(1, 3), dtype=np.float32)
    crowded = np.isfinite(distance[:, -1])
    # A skipped crowded neighbour can hide an alternative continuation.
    blocked = np.r_[crowded, False][neighbors].any(axis=1)
    candidates = []
    degree = {}
    for i, row in enumerate(neighbors):
        if blocked[i]:
            continue
        for j in row:
            if j <= i or j >= len(keys) or blocked[j]:
                continue
            a, b = keys[i], keys[j]
            if a//2 == b//2:
                continue
            result = _bridge(_anchor(ends[a][0]), _anchor(ends[b][0]),
                             ends[a][1], ends[b][1], moved, source, coarse)
            if result is not None:
                degree[a] = degree.get(a, 0)+1
                degree[b] = degree.get(b, 0)+1
                candidates.append((a, b, result))
    # Work with oriented endpoints. A middle stroke may legitimately have
    # a neighbour at *each* end. Conflicts are rejected before committing.
    links = {}
    occupied = {}
    for a, b, (knots, y, x, footprint) in candidates:
        if degree[a] != 1 or degree[b] != 1:
            continue
        links[a] = b, knots, y, x, footprint
        links[b] = a, knots[::-1], y, x, footprint
        for pixel in footprint:
            occupied[pixel] = occupied.get(pixel, 0)+1
    out = list(lines)
    for first in sorted(links):
        if first ^ 1 in links or out[first//2] is None:
            continue  # Interior endpoint, already visited, or a closed cycle.
        parts, members, pixels = [], [], []
        current = first
        while current in links:
            nxt, knots, y, x, footprint = links[current]
            if any(occupied[p] > 1 for p in footprint):
                break
            part = _anchor(ends[current][0])[::-1]
            if parts:
                part = _anchor(part)
            parts.extend((part, knots))
            members.append(current//2)
            pixels.append((y, x))
            current = nxt ^ 1
        else:
            parts.append(_anchor(ends[current ^ 1][0]))
            members.append(current//2)
            # Preserve the drawing order of unrelated strokes.
            for index in members:
                out[index] = None
            out[min(members)] = np.vstack(parts)
            for y, x in pixels:
                claimed[y, x] = True
    return [line for line in out if line is not None], claimed

# Multi-document calibration for fine midtone strokes.
_FINE_COEFS = (
    0.1996942, 0.125793, 0.2731258, 0.0439665, -0.2489302, 0.1269785,
    0.0628209, 0.1180758, 0.033955, 0.0029185, -0.2159808, -0.0714984,
    0.2248809, -0.0756186, -0.1694726, 0.0829929, -0.3766275, -0.2761974,
    -0.1991036, 0.1868394, -0.1989177, -0.2628794, 0.2080156, -0.0674223,
    0.0380391, -0.1420707, 0.3104031, -0.0898017, -0.1007524, -0.1113323,
    0.0790581, 0.0967514, -0.1203764, 0.0015218, -0.065066, 0.0041503,
    0.0942366, 0.0283623, -0.0724769, -0.0069241, 0.0379629, -0.0636461,
    0.0387791, -0.019778, -0.3419919, 0.1503727, 0.0281566, -0.1733774,
    -0.0958256, 0.2980188, 0.1552421, 0.0430456, -0.2227352, 0.1951158,
    -0.069453, -0.1021113, 0.2608403, 0.1384345, 0.0873477, 0.2488596,
    -0.1810121, -0.4371385, 0.0596438, -0.0238729, -0.0968809, 0.1299969,
    -0.0126955, -0.0078583, 0.0272713, 0.1589951, 0.1278799, -0.0634551,
    0.0172832, -0.0259715, 0.0522523, 0.037693, 0.1314805, 0.1424615,
    -0.2577524, -0.3372871, -0.5651012, -0.0120536, -0.569292, 0.0190469,
    0.0448008, 0.1437236, 0.1775275,
)


def _fine_features(r, opacity, distance, depth, angle, spacing):
    yield from _response_features(r, opacity, distance, depth, angle, spacing)
    # The response of a small stamp changes rapidly around one pixel.
    # Fit curved sections on either side of the edge and of that radius.
    weight = depth*(1.-depth)
    edge = np.clip(r-distance, 0., 1.6)
    for value, knots, scale in ((r, (.85, 1., 1.25, 1.55, 2.), 3.),
                                (edge, (.12, .28, .46, .72, 1.), 5.),
                                (opacity, (.35, .5, .7, .87), 5.)):
        for knot in knots:
            section = weight*np.clip((value-knot)*scale, -1., 1.)
            yield section
            yield section*depth
            yield section*opacity
            yield section*edge
    for feature in (depth**2, depth**3, depth*opacity, depth*spacing,
                    edge**3, edge*opacity**2, spacing**2*angle, angle*depth):
        yield weight*feature

def _fine_depth(r, opacity, distance, angle, spacing):
    """Keep the fitted features local to a bounded block of contacts."""
    result = np.empty_like(r, dtype=float)
    for start in range(0, len(r), 16384):
        s = slice(start, start+16384)
        base = _spline_depth(r[s], opacity[s], distance[s])
        # Taper the regression at the limits of its calibration range.
        weight = np.clip((base-.01)*100., 0., 1.)
        weight *= np.clip((r[s]-.77)/.03, 0., 1.)*np.clip((3.1-r[s])*5., 0., 1.)
        weight *= np.clip((opacity[s]-.275)/.015, 0., 1.)
        # Outside the calibration window the result is exactly the base model.
        active = np.flatnonzero(weight)
        if len(active):
            ids = start+active
            features = _fine_features(r[ids], opacity[ids], distance[ids], base[active],
                                      angle[ids], spacing[ids])
            correction = sum(c*f for c, f in zip(_FINE_COEFS, features, strict=True))
            base[active] += weight[active]*correction.clip(-.16, .16)
        result[s] = np.clip(base, 0., .999)
    return result


def _fine_render(points, ends, shape):
    contacts = _brush_contacts(points, ends, shape, coalesce=True)
    if contacts is None:
        return None
    pixels, i, u, x, y = contacts
    pos, group = np.unique(pixels, return_inverse=True)
    group = group.ravel()
    ref = points[i]+u[:, None]*(points[i+1]-points[i])
    dx, dy = (points[i+1, :2]-points[i, :2]).T
    length = np.hypot(dx, dy)
    angle = abs(2*dx*dy)/np.maximum(length**2, 1.e-8)
    spacing = np.clip((length-1.)/3., -.3, 1.)
    depth = _fine_depth(ref[:, 2], ref[:, 3], np.hypot(x, y), angle, spacing)
    values = np.exp(np.bincount(group, np.log1p(-depth)))
    rendered = np.zeros(shape, dtype=np.uint8)
    rendered.ravel()[pos] = np.rint((1-values)*255).astype(np.uint8)
    return rendered


def _light_page(lines, ink):
    # This fit is for shaded, narrow pen lines on paper. Avoid opaque
    # outlines, flat pencil charts and dense areas of solid black.
    if not 20 <= len(lines) <= 30000 or sum(map(len, lines)) > 180000:
        return False
    if any(len(s) < 2 for s in lines):
        return False
    histogram = np.bincount(ink.ravel(), minlength=256)
    dark = histogram[75:].sum()
    if dark < 800 or histogram[200:].sum() > .12*dark or histogram[75:170].sum() < .7*dark:
        return False
    points = np.concatenate(lines)
    return (np.mean(points[:, 3] >= .9) < .16 and np.std(points[:, 3]) > .08
            and np.mean(points[:, 2] <= 1.6) > .75 and points[:, 2].max() <= 3.2)


def _shape_fine(points, ink, eligible):
    """Concentrate weak midtone dabs without widening the translucent edge."""
    r, opacity = points[:, 2:].T
    x, y = np.floor(points[:, :2]).astype(int).T
    core = ink[y.clip(0, len(ink)-1), x.clip(0, ink.shape[1]-1)]
    # Avoid isolated highlights, substantial fills and broad dark strokes.
    weight = (np.clip((.53-opacity)*7., 0., 1.)*np.clip((opacity-.27)*11., 0., 1.)
              *np.clip((1.85-r)*3., 0., 1.)*np.clip((r-.73)*9., 0., 1.)
              *np.clip((core.astype(float)-70.)/16., 0., 1.))
    weight *= eligible
    shaped = points.copy()
    shaped[:, 2] -= .043*weight
    shaped[:, 3] += .052*weight
    # Reduce excess fill where the fitted brush is already opaque but
    # the source is a midtone. Preserve dark cores and pale endpoints.
    depth = core.astype(float)
    ease = (np.clip((opacity-.49)*10., 0., 1.)*np.clip((165.-depth)/35., 0., 1.)
            *np.clip((depth-74.)/15., 0., 1.)*eligible)
    # Leave lightly covered pixels alone even on a high-opacity path.
    # Only reduce the additional excess on wide, dark contacts.
    excess = np.clip((opacity*r-.55)/.24, 0., 1.)
    shaped[:, 3] -= (.051+.117*excess)*ease
    # Raise weak one-pixel pen ridges and limit the halo.
    weak = np.clip((.62-opacity)*6., 0., 1.)*np.clip((opacity-.22)*10., 0., 1.)
    weak *= np.clip((1.5-r)*4., 0., 1.)*np.clip((depth-69.)/10., 0., 1.)*eligible
    # Taper the halo of a weak pressure stroke while keeping the
    # narrow core just as dark. Do not reinforce broad crossings.
    shaped[:, 3] += .055*weak
    shaped[:, 2] -= .035*weak
    return shaped


def _compact_fine(points, ends, *, eligible=None):
    """Drop isolated redundant knots, keeping two handles at each end."""
    allowed = np.ones(len(points), bool)
    starts = np.r_[0, ends[:-1]]
    allowed[np.r_[starts, starts+1, ends-2, ends-1]] = False
    i, = np.nonzero(allowed)
    a, b, c = points[i-1], points[i], points[i+1]
    left = np.linalg.norm((b-a)[:, :2], axis=1)
    right = np.linalg.norm((c-b)[:, :2], axis=1)
    total = left+right
    t = left/np.maximum(total, 1.e-8)
    error = np.abs(b-a-t[:, None]*(c-a))
    # A short chord and nearly constant radius/opacity limit brush drift.
    redundant = ((total <= 5.) & (np.minimum(left, right) > .2) &
                 (np.linalg.norm(error[:, :2], axis=1) <= .092) &
                 (error[:, 2] <= .055) & (error[:, 3] <= .034))
    # Removing a knot can also change the spline tangents either side.
    for u, v in ((a-points[i-2], b-a), (c-b, points[i+2]-c)):
        u, v = u[:, :2], v[:, :2]
        redundant &= (u*v).sum(axis=1) > .6*np.linalg.norm(u, axis=1)*np.linalg.norm(v, axis=1)
    if eligible is not None:
        # Both adjacent tangents depend on the removed knot. Do not
        # simplify a chord through a protected patch or a long pen lift.
        redundant &= np.logical_and.reduce([eligible[i+j] for j in range(-2, 3)])
        redundant &= np.linalg.norm(a[:, :2]-points[i-2, :2], axis=1) <= 5.
        redundant &= np.linalg.norm(c[:, :2]-points[i+2, :2], axis=1) <= 5.
    allowed[i] = redundant
    drop = allowed & ~np.roll(allowed, 1)
    result = points[~drop], ends-np.cumsum(drop)[ends-1]
    return result if eligible is None else (*result, eligible[~drop])


def _knot_bend(shift, caps):
    """Second differences within each stroke, with one-sided end tangents."""
    bend = np.zeros_like(shift)
    bend[1:-1] = np.diff(shift, n=2, axis=0)
    bend[caps] = 0.
    return bend


def _cap_reach(points, caps, reach):
    """Bound tip travel by both the terminal chord and nearby knots."""
    # Include the pen's own second point. An exact tie anchors closed
    # loops and shared junctions regardless of the order of the strokes.
    distance, _ = cKDTree(points[:, :2]).query(points[caps, :2], k=2,
                                               distance_upper_bound=1.)
    gap = distance[:, 1]
    return np.minimum(reach[caps], np.clip((gap-.16)*.44, 0., .34))


def fit_light_lines(lines, ink, edge, lower=None, *, compact=False, fit_caps=False):
    """Jointly fit thin, midtone contours using the measured brush response.

    With bounded cap motion, reuse one contact map for three updates.
    The general fit refreshes contacts halfway and keeps its best state.
    Use a soft margin on both sides of the contour, while retaining a
    continuous tone penalty, including for ink outside the contour.
    """
    if not _light_page(lines, ink):
        return None
    ends = np.cumsum([len(s) for s in lines])
    base = np.concatenate(lines)
    eligible = (base[:, 2] >= .68) & (base[:, 2] < 2.2) & (base[:, 3] >= .25)
    limits = np.array([.40, .40, .36, .28] if compact else [.32, .32, .27, .21])
    target = np.maximum(ink, edge)
    # Only singleton neutral edges can transfer from the residual stack.
    # Use the ordinary composite fit on shaded or overlapping pages.
    if lower is not None:
        fixed = np.where(edge > 0, 0, lower)
        if np.count_nonzero(fixed >= 75) > .08*np.count_nonzero(ink >= 75):
            return None
        x, y = np.floor(base[:, :2]).astype(int).T
        nearby = ndi.maximum_filter(fixed, 3, mode="constant")
        eligible &= nearby[y.clip(0, len(ink)-1), x.clip(0, ink.shape[1]-1)] < 75
        del nearby, fixed
    # Remove only locally redundant knots before the inverse fit. Rebuild
    # all tangents and contacts on the geometry the editor will receive.
    if compact:
        base, ends, eligible = _compact_fine(base, ends, eligible=eligible)
    points = base.copy()
    starts = np.r_[0, ends[:-1]]
    caps = np.r_[starts, ends-1]
    # Keep anchored tips fixed. Limiting each point to 44% of the shorter
    # adjacent chord keeps even the shortest segment from reversing.
    lengths = np.linalg.norm(np.diff(base[:, :2], axis=0), axis=1)
    lengths[ends[:-1]-1] = np.inf
    reach = .44*np.minimum(np.r_[lengths, np.inf], np.r_[np.inf, lengths])
    reach[caps] = _cap_reach(base, caps, reach) if fit_caps else 0.
    best_cost = np.inf
    best = None
    # A one-pixel ridge has no second row to absorb an undershoot.
    # Give such marks more margin, but stay close to the original tone
    # on broad shoulders and where multiple lines cross.
    if compact:
        count = ndi.convolve((target >= 75).astype(np.uint8), np.ones((3, 3), np.uint8),
                             mode="constant")
    def margins(t, index):
        if compact:
            sparse = np.clip((6.-count.ravel()[index])/3., 0., 1.)
            return np.maximum(t, 75/255.+0.195+0.048*sparse), np.minimum(t, 75/255.-0.232)
        return np.maximum(t, 75/255.+.21), np.minimum(t, 75/255.-.16)

    # Carry part of the preceding update into the next iteration.
    # Keep the same displacement bounds relative to the original knots.
    steps = 3
    for iteration in range(steps if fit_caps else 2*steps):
        if iteration % steps == 0:
            velocity = 0.  # Discard momentum from the previous contact set.
            contacts = _brush_contacts(points, ends, ink.shape, coalesce=compact)
            if contacts is None:
                return None
            pixels, i, u, x, y = contacts
            pos, group = np.unique(pixels, return_inverse=True)
            group = group.ravel()
            anchor = points.copy()
            tone = target.ravel()[pos]/255.
            inside = tone >= 75/255.
            goal = np.where(inside, *margins(tone, pos))
            dx, dy = (points[i+1, :2]-points[i, :2]).T
            length = np.hypot(dx, dy)
            angle = abs(2*dx*dy)/np.maximum(length**2, 1.e-8)
            spacing = np.clip((length-1.)/3., -.3, 1.)

            if compact:
                leading = -.5*u*(1.-u)**2
                trailing = -.5*(1.-u)*u**2

        def project(value):
            out = np.bincount(i, (1-u)*value, minlength=len(points))
            out[1:] += np.bincount(i, u*value, minlength=len(points)-1)
            return out

        # Gather one coordinate at a time instead of expanding contacts
        # into several temporary N x 2 arrays per iteration.
        radius = points[i, 2]+u*(points[i+1, 2]-points[i, 2])
        opacity = points[i, 3]+u*(points[i+1, 3]-points[i, 3])
        shift = points[:, :2]-anchor[:, :2]
        if compact:
            bend = _knot_bend(shift, caps)
        def offset(axis):
            delta = shift[i, axis]*(1-u)+shift[i+1, axis]*u
            if compact:
                delta += leading*bend[i, axis]+trailing*bend[i+1, axis]
            return delta
        if iteration % steps == 0:
            xx, yy = x, y
        else:
            xx, yy = x-offset(0), y-offset(1)
        distance = np.hypot(xx, yy)
        depth = _fine_depth(radius, opacity, distance, angle, spacing)
        clear = np.exp(np.bincount(group, np.log1p(-depth)))
        other = clear[group]/(1-depth)
        prediction = 1-clear
        gap = goal-prediction
        remaining = np.where(inside, np.maximum(0., gap), np.minimum(0., gap))
        # The cost of untouched pixels is constant. Subtract their
        # blank prediction to compare different contact sets fairly.
        if not fit_caps:
            cost = .24*np.sum(prediction*(prediction-2*tone))
            cost += .76*(np.sum(remaining**2)-np.sum(goal[inside]**2))
            if cost < best_cost:
                best_cost, best = cost, points.copy()
        weight = .24+.76*(remaining != 0.)
        error = .24*(tone-prediction)+.76*remaining
        # Diagonal least-squares step for two coordinates, width and
        # opacity. Neighbouring marks attenuate each contact's influence.
        peak, falloff = (1., 1.35) if compact else (1.3, 1.7)
        slope = np.clip(peak-abs(radius-distance-.41)*falloff, .10, 1.2)*np.sqrt(opacity)*other
        gain = depth/np.maximum(opacity, .1)*other
        inv = 1/np.maximum(distance, .18)

        error, weight = error[group], weight[group]
        def solve(grad, position=False):
            impulse = error*grad
            norm = project(weight*grad**2)
            step = project(impulse)/((.075 if compact else .12)+norm)
            if compact and position:
                # Transpose of the two spline tangent terms. The boundary
                # tangents are straight, so they transmit no curvature.
                moment = (np.bincount(i, leading*impulse, minlength=len(points))
                          +np.bincount(i+1, trailing*impulse, minlength=len(points)))
                moment[caps] = 0.
                step += np.diff(np.pad(moment, 1), n=2)/(.14+norm)
            return step

        step = np.column_stack((solve(slope*xx*inv, True), solve(slope*yy*inv, True),
                                solve(slope), solve(gain)))
        step[~eligible] = 0.
        rate = [.54, .54, .38, 0.39] if compact else [.55, .55, .42, .34]
        velocity = step*rate + .21*velocity if fit_caps else step*rate
        adjust = np.clip(points-base+velocity, -limits, limits)
        adjust[:, :2] *= np.minimum(1., reach/np.maximum(
            1.e-8, np.linalg.norm(adjust[:, :2], axis=1)))[:, None]
        previous = points
        points = base+adjust
        points[:, 2] = np.maximum(points[:, 2], np.minimum(.8, base[:, 2]))
        points[:, 3] = np.clip(points[:, 3], .1, 1.)
        points[~eligible] = base[~eligible]
        if fit_caps:
            velocity = points-previous  # Only carry the feasible displacement.
        if compact:
            del bend
        del shift, xx, yy, distance, radius, opacity, depth, clear
        del other, prediction, gap, remaining, weight, error, slope, gain, inv, step, adjust
        if compact and (iteration+1) % steps == 0:
            del leading, trailing, contacts, pixels, i, u, x, y, pos, group, angle, spacing
    if compact:
        points = _shape_fine(points, target, eligible)
    rendered = _fine_render(points, ends, ink.shape)
    if rendered is None:
        return None
    def score(values):
        selected = values > 0
        v = values[selected]/255.
        t = target[selected]/255.
        inside = t >= 75/255.
        lo, hi = margins(t, np.flatnonzero(selected))
        delta = np.where(inside, np.minimum(0., v-lo), np.maximum(0., v-hi))
        return .24*np.sum(v*(v-2*t))+.76*(np.sum(delta**2)-np.sum(lo[inside]**2))

    # Check the actual last projection, not just the preceding step.
    if best is not None and score(rendered) > best_cost:
        if compact:
            best = _shape_fine(best, target, eligible)
        alternate = _fine_render(best, ends, ink.shape)
        if alternate is not None and score(alternate) < score(rendered):
            points, rendered = best, alternate
    return np.split(points, ends[:-1]), rendered
