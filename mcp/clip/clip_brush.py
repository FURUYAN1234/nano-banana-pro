"""Brush fitting from AI Tracer Nazori-kun 1.2.0 (MIT, see NAZORI-LICENSE)."""
import numpy as np
from scipy import ndimage as ndi
from PIL import Image

from clip_strokes import FAINT_INK, fine_ridges, paint_path, split_ink
import clip_strokes
from clip_refine import (_fine_render, _light_page, balance_strokes, fit_light_lines,
                         fit_profiles, optimize_profiles, reconnect)


def recover_line_fragments(records, occupied, candidates, details):
    """Reunite short near-gray fragments with the pen before fitting.

    Separation can put even three pixels from one stroke on another
    layer. Do not require a complete ridge on that layer alone. The
    combined stroke must still pass the normal fit and ownership tests.
    """
    existing = {index: take for index, _, take in details}
    for index, (layer, pixels) in enumerate(records[1:-2], 1):
        if layer["hidden"] or layer.get("separation") not in ("Hatching", "Detail"):
            continue
        x, y = layer["left"], layer["top"]
        h, w = pixels.shape[:2]
        box = np.s_[y:y+h, x:x+w]
        eligible = (pixels[:, :, 3] == 255) & (occupied[box] == 1)
        eligible &= candidates[box] == 0
        if not eligible.any():
            continue
        # The local separation already composites these pixels over white.
        # Use their luminance, not a single channel or the hidden original.
        gray = np.asarray(Image.fromarray(pixels).convert("L"))
        eligible &= gray <= 180
        rgb = pixels[:, :, :3]
        eligible[eligible] = np.ptp(rgb[eligible], axis=1) <= 4
        if eligible.any():
            candidates[box][eligible] = 255-gray[eligible]
            if index in existing:
                existing[index] |= eligible
            else:
                details.append((index, box, eligible))


def detail_ink(records):
    """Propose neutral line detail for fitting without moving unfit pixels."""
    meta, pen = records[0]
    alpha = pen[:, :, 3]
    if (meta.get("separation") != "Ink" or meta.get("hidden") or records[-2][0].get("hidden") is False
            or records[-1][0].get("hidden") or not np.all(records[-1][1] == 255)):
        return alpha, []
    candidates = alpha.copy()
    details = []
    # Only a single exposed gray mark over white paper can be replaced
    # by translucent black without revealing lower-layer content.
    occupied = (alpha > 0).astype(np.uint16)
    for layer, pixels in records[1:-2]:
        x, y = layer["left"], layer["top"]
        h, w = pixels.shape[:2]
        occupied_box = occupied[y:y+h, x:x+w]
        opacity = pixels[:, :, 3]
        occupied_box += opacity > 0
        if not layer["hidden"] and layer.get("separation") in ("Hatching", "Detail"):
            # Protect the entire connected shape, including tapered tips
            # that a fixed-size opening alone would separate from a fill.
            core = ndi.minimum_filter(opacity, size=5, mode="constant") == 255
            if core.any():
                occupied_box += ndi.binary_propagation(
                    core, mask=opacity == 255, structure=np.ones((3, 3)))
    for index, (layer, pixels) in enumerate(records[1:-2], 1):
        role = layer.get("separation")
        if layer["hidden"] or role not in ("Detail", "Hatching", "Wash", "Dots"):
            continue
        x, y = layer["left"], layer["top"]
        box = np.s_[y:y+layer["height"], x:x+layer["width"]]
        gray = pixels[:, :, 0]
        neutral = ((pixels[:, :, 3] == 255) & (gray == pixels[:, :, 1])
                   & (gray == pixels[:, :, 2]) & (gray <= 255-FAINT_INK))
        take = neutral & (occupied[box] == 1)
        if not take.any():
            continue
        candidates[box][take] = 255-gray[take]
        details.append((index, box, take))
    if not details:
        recover_line_fragments(records, occupied, candidates, details)
        return candidates, details
    # A long pencil stroke may have been split among several layers.
    # Accept complete narrow components, never a rim of a broad wash.
    # Halftone alone does not count as evidence of a continuous line.
    labels, n = ndi.label(candidates >= FAINT_INK, structure=np.ones((3, 3)))
    ridges = fine_ridges(candidates)
    size = np.bincount(labels.ravel(), minlength=n+1)
    narrow = np.bincount(labels[ridges], minlength=n+1) >= .90*size
    evidence = alpha >= FAINT_INK
    for index, box, take in details:
        if records[index][0]["separation"] != "Dots":
            evidence[box] |= take
    supported = np.bincount(labels[evidence], minlength=n+1) >= 6
    whole = (narrow & supported & (size >= 12))[labels]
    for index, box, take in details:
        layer, pixels = records[index]
        if layer["separation"] in ("Dots", "Wash"):
            take &= whole[box] & ridges[box]
        else:
            own = fine_ridges(np.where(take, 255-pixels[:, :, 0], 0))
            take &= own | (whole[box] & ridges[box])
        remove = (alpha[box] == 0) & (pixels[:, :, 3] > 0) & ~take
        candidates[box][remove] = 0
    recover_line_fragments(records, occupied, candidates, details)
    return candidates, details


def accent_bridges(available, faint=None):
    """Require two consecutive dark pixels on each side of a weak link."""
    h, w = available.shape
    dark = np.pad(available >= 75, 2)
    bridge = np.zeros_like(available, bool)
    for dy, dx in ((0, 1), (1, 0), (1, 1), (1, -1)):
        def shifted(k):
            y, x = 2+k*dy, 2+k*dx
            return dark[y:y+h, x:x+w]
        bridge |= shifted(-2) & shifted(-1) & shifted(1) & shifted(2)
    if faint is not None:
        # Fill both samples or neither. Otherwise a missing or coloured
        # second pixel would leave an unsupported extension on one tip.
        for transpose in (False, True):
            strong = (available >= 75).T if transpose else available >= 75
            weak = faint.T if transpose else faint
            out = bridge.T if transpose else bridge
            pairs = (strong[:, :-5] & strong[:, 1:-4] & weak[:, 2:-3] &
                     weak[:, 3:-2] & strong[:, 4:-1] & strong[:, 5:])
            out[:, 2:-3] |= pairs
            out[:, 3:-2] |= pairs
    return bridge & (available == 0)


def curved_accent(mask, tone, box):
    """Follow the middle of each unbranched cross-section of a short curve."""
    vertical = mask.shape[0] > mask.shape[1]
    if vertical:
        mask, tone = mask.T, tone.T
    counts = mask.sum(axis=0)
    if counts.max() > 3 or counts.min() == 0:
        return None
    lo = mask.argmax(axis=0)
    hi = len(mask)-1-mask[::-1].argmax(axis=0)
    if np.any(hi-lo+1 != counts):
        return None
    across = (lo+hi+1)*.5
    if np.any(abs(np.diff(across)) > 1.5):
        return None
    xy = np.column_stack((np.arange(len(across))+.5, across))
    if vertical:
        xy = xy[:, ::-1]
    xy += [box[1].start, box[0].start]
    levels = np.where(mask, tone, 0).max(axis=0)
    # Retain a knot at each turn and change in width or opacity.
    keep = ((np.diff(across, 2) != 0) | (np.diff(counts, 2) != 0)
            | (abs(np.diff(levels.astype(int), 2)) > 18))
    # Guard each transition on both sides: a long straight segment can
    # otherwise pull the neighboring spline tangent outside a one-pixel arc.
    keep = ndi.maximum_filter1d(np.r_[True, keep, True], 3)
    keep[::3] = True
    radii = counts*.5
    # Round caps have to fit inside the first and last chord as well.
    for end, neighbor in ((0, 1), (-1, -2)):
        xy[end] += (xy[neighbor]-xy[end])*(radii[end]-.5)
    points = np.column_stack((xy, radii, levels/255))[keep]
    return points if np.all(np.linalg.norm(np.diff(points[:, :2], axis=0), axis=1) > 0) else None


def repeated_marks(boxes):
    """Protect runs of identical, evenly spaced screen cells, including the ends."""
    rows = {}
    for i, box in enumerate(boxes, 1):
        y, x = box
        h, w = y.stop-y.start, x.stop-x.start
        if min(h, w) <= 3 and max(h, w) >= 4:
            rows.setdefault((True, h, w, x.start), []).append((y.start, i))
            rows.setdefault((False, h, w, y.start), []).append((x.start, i))
    protected = set()
    for group in rows.values():
        if len(group) < 3:
            continue
        group.sort()
        for (a, i), (b, j), (c, k) in zip(group, group[1:], group[2:]):
            if b-a == c-b <= 24:
                protected.update((i, j, k))
    return protected


def _shadow_support(records):
    # Detect the connected silhouette before excluding overlapping layers.
    support = np.zeros(records[0][1].shape[:2], bool)
    for layer, pixels in records[1:-2]:
        if not layer["hidden"] and layer.get("separation") in ("Dots", "Wash", "Detail", "Hatching", "Solid"):
            gray = np.asarray(Image.fromarray(pixels).convert("L"))
            support[_box(layer, pixels)] |= (pixels[:, :, 3] > 0) & (gray <= 217)
    core = ndi.minimum_filter(support, 5, mode="constant")
    if core.any():
        return ndi.binary_propagation(core, mask=support, structure=np.ones((3, 3)))
    return core


def _periodic_dips(peaks):
    high = peaks >= 75
    if high.all() or not high.any():
        return False
    return any(np.array_equal(high[:-k], high[k:]) for k in range(2, min(9, len(high)//3+1)))


def residual_accents(records, alpha, residual, details, protected=None):
    """Fit slender islands left over after the main paths have claimed ink."""
    meta, pen = records[0]
    if (meta.get("separation") != "Ink" or meta.get("hidden") or records[-2][0].get("hidden") is False
            or records[-1][0].get("hidden") or not np.all(records[-1][1] == 255)):
        return []
    # Never pull an edge off a solid or use a layer occluded by another.
    # Reuse only unclaimed candidates from Detail / Hatching. Dots must
    # independently pass the shape test, even when every pixel is gray.
    available = np.zeros_like(alpha)
    owner = np.zeros_like(alpha, dtype=np.uint16)
    for index, box, take in details:
        if records[index][0].get("separation") in ("Detail", "Hatching"):
            available[box][take] = residual[box][take]
            owner[box][take] = index
    occupied = (pen[:, :, 3] > 0).astype(np.uint16)
    dots, washes = [], []
    for index, (layer, pixels) in enumerate(records[1:-2], 1):
        x, y = layer["left"], layer["top"]
        h, w = pixels.shape[:2]
        box = np.s_[y:y+h, x:x+w]
        occupied[box] += pixels[:, :, 3] > 0
        if not layer["hidden"] and layer.get("separation") == "Dots":
            dots.append((index, box))
        if not layer["hidden"] and layer.get("separation") == "Wash":
            washes.append((index, box))
    proposed = []
    if protected is None:
        protected = _shadow_support(records)
    for index, box in dots:
        pixels = records[index][1]
        take = (pixels[:, :, 3] == 255) & (occupied[box] == 1) & (alpha[box] == 0)
        take &= ~protected[box]
        if not take.any():
            continue
        take[take] = np.ptp(pixels[:, :, :3][take], axis=1) <= 4
        value = 255-np.asarray(Image.fromarray(pixels).convert("L"))
        take &= value >= 75
        if take.any():
            available[box][take] = value[take]
            owner[box][take] = index
            proposed.append((index, box, take))
    if not available.any():
        return []
    if washes:
        faint = np.zeros_like(available, bool)
        dips = []
        for index, box in washes:
            pixels = records[index][1]
            take = (pixels[:, :, 3] == 255) & (occupied[box] == 1) & (alpha[box] == 0) & ~protected[box]
            if take.any():
                values = 255-np.asarray(Image.fromarray(pixels).convert("L"))
                take &= (values >= 54) & (values <= 76)
                take[take] = np.ptp(pixels[:, :, :3][take], axis=1) <= 4
                faint[box] |= take
                dips.append((index, box, take, values))
        links = accent_bridges(available, faint)
        for index, box, take, values in dips:
            take &= links[box]
            if take.any():
                available[box][take] = values[take]
                proposed.append((index, box, take))
    del occupied
    labels, count = ndi.label(available >= 54, structure=np.ones((3, 3)))
    sizes = np.bincount(labels.ravel(), minlength=count+1)
    keep = (sizes >= 4) & (sizes <= 64)
    keep[0] = False
    if not keep.any():
        return []
    # Limit both work and output on large sheets of regular screen tone.
    if keep.sum() > 25000 or sizes[keep].sum() > 350_000:
        return []
    compact = np.cumsum(keep, dtype=np.int32)
    compact[~keep] = 0
    labels = compact[labels]
    claimed = np.zeros_like(alpha, bool)
    strokes = []
    boxes = ndi.find_objects(labels)
    repeated = repeated_marks(boxes)
    dot_ids = {index for index, _ in dots}
    for i, box in enumerate(boxes, 1):
        if len(strokes) >= 12000:
            break
        h, w = (s.stop-s.start for s in box)
        if max(h, w) < 4:
            continue
        mask = labels[box] == i
        # A verified Wash dip has owner zero. Mere contact across layers
        # is not enough: require an extended, unbranched run of similar tone.
        ids = owner[box][mask]
        source = ids.max()
        mixed = np.any((ids != 0) & (ids != source))
        if mixed:
            if max(h, w) < 6 or i in repeated or np.ptp(available[box][mask]) > 64:
                continue
            section = mask.T if h > w else mask
            width = section.sum(axis=0)
            if width.max() > 3 or np.any(abs(np.diff(section.argmax(axis=0)+width*.5)) > 1.5):
                continue
            if np.any(len(section)-section[::-1].argmax(axis=0)-section.argmax(axis=0) != width):
                continue
        if source in dot_ids or (mixed and not dot_ids.isdisjoint(ids)):
            if _periodic_dips(np.where(mask, available[box], 0).max(axis=int(h > w))):
                continue
            if (i in repeated or max(h, w) < 5 or (min(h, w) > 1 and mask.all())
                    or (np.any(ids == 0) and np.count_nonzero(ids) < 6)):
                continue
            if not ((mask[1:] & mask[:-1]).any() or (mask[:, 1:] & mask[:, :-1]).any()):
                continue
        y, x = np.nonzero(mask)
        coords = np.column_stack((x, y))+.5
        center = coords.mean(axis=0)
        local = coords-center
        values, axes = np.linalg.eigh(local.T@local)
        if values[1] < (10 if mixed else 6)*values[0]:
            continue
        along = local@axes[:, 1]
        length = np.ptp(along)
        if length < 3 or len(x) > 3*(length+1):
            continue
        # Reconstruct a two-point stroke, then compare its actual round
        # caps against the island. Reject gaps and neighboring dot pickup.
        radius = max(.5, .5*len(x)/(length+1))
        inset = radius-.5
        ends = np.array([along.min()+inset, along.max()-inset])
        xy = center + ends[:, None]*axes[:, 1] + [box[1].start, box[0].start]
        points = np.column_stack((xy, [radius, radius]))
        tone = available[box][y, x]
        levels = np.array([np.median(tone[along <= 0]), np.median(tone[along > 0])])
        # Preserve the dip rather than drawing a dark line through it.
        weak = np.flatnonzero((tone < 75) & (along > ends[0]+.5) & (along < ends[1]-.5))
        if weak.size:
            positions = np.unique(np.round(along[weak], 1))
            knots = np.r_[ends[0], positions, ends[1]]
            centers = center + knots[:, None]*axes[:, 1] + [box[1].start, box[0].start]
            points = np.column_stack((centers, np.full(len(knots), radius)))
            levels = np.r_[levels[0], [tone[np.argmin(abs(along-p))] for p in positions], levels[1]]
        area, predicted = paint_path(points, alpha.shape)
        if np.any(predicted & (labels[area] != i)) or predicted.sum() < .85*len(x):
            stroke = curved_accent(mask, available[box], box)
            if stroke is None:
                continue
            area, predicted = paint_path(stroke, alpha.shape)
            if np.any(predicted & (labels[area] != i)) or predicted.sum() < .85*len(x):
                continue
        else:
            stroke = np.column_stack((points, levels/255))
        strokes.append(stroke)
        claimed[area] |= predicted
    residual[claimed] = 0
    for index, box, eligible in proposed:
        take = claimed[box] & eligible
        if take.any():
            details.append((index, box, take))
    return strokes


def brush_radii(line):
    radius, opacity = line[:, 2], line[:, 3]
    compensation = np.interp(radius, [.5, 1, 1.5, 2, 3.5, 6],
                             [.59, .63, .57, .55, .51, .46])
    # A dark hairline reaches the visible edge sooner than a pale stroke.
    # Fade out the correction on broad strokes and retain the fine tips.
    thin = np.interp(radius, [.5, 1, 1.5, 2.5], [.68, 1., .9, 0.])
    correction = np.interp(opacity, [.25, .42, .62, .85, 1.],
                           [-.045, -.015, .13, .225, .25])
    calibrated = radius+compensation-thin*correction
    return calibrated-.11*np.clip(3-calibrated, 0., 1.)


def brush_opacity(line, radii):
    # Compensate for weak antialiasing on narrow marks only. Fade the
    # gain out below the ink threshold to keep faint pencil work faint.
    tone = line[:, 3]
    gain = .26*np.clip(3-radii, 0., 1.)*np.clip((tone-.20)/.20, 0., 1.)
    return np.minimum(1., tone*(1+gain))


def _box(layer, pixels):
    x, y = layer["left"], layer["top"]
    h, w = pixels.shape[:2]
    return np.s_[y:y+h, x:x+w]


def _bridge_layers(records, moved, lines, details, residual):
    """Only single, opaque, neutral marks can change ownership over white."""
    occupied = (records[0][1][:, :, 3] > 0).astype(np.uint16)
    for layer, pixels in records[1:-2]:
        occupied[_box(layer, pixels)] += pixels[:, :, 3] > 0
    source = moved.copy()
    eligible = []
    for index, (layer, pixels) in enumerate(records[1:-2], 1):
        if layer["hidden"] or layer.get("separation") not in ("Detail", "Wash", "Hatching"):
            continue
        box = _box(layer, pixels)
        take = (occupied[box] == 1) & (pixels[:, :, 3] == 255) & (moved[box] == 0)
        if not take.any():
            continue
        value = 255-np.asarray(Image.fromarray(pixels).convert("L"))
        support = (pixels[:, :, 3] == 255) & (value >= 36)
        core = ndi.minimum_filter(support, 5, mode="constant")
        if core.any():
            take &= ~ndi.binary_propagation(core, mask=support, structure=np.ones((3, 3)))
        take &= (value >= 36) & (value <= 190)
        take[take] = np.ptp(pixels[:, :, :3][take], axis=1) <= 4
        if take.any():
            source[box][take] = value[take]
            eligible.append((index, box, take))
    if not eligible:
        return lines
    lines, added = reconnect(lines, moved, source)
    moved[added] = source[added]
    residual[added] = 0
    for index, box, take in eligible:
        take &= added[box]
        if take.any():
            details.append((index, box, take))
    return lines


def _underpaint(records, residual):
    """Darkness of the visible, retained raster stack over white paper."""
    under = np.zeros_like(residual)
    for layer, pixels in reversed(records[1:-2]):
        if layer["hidden"]:
            continue
        dest = under[_box(layer, pixels)]
        gray = np.asarray(Image.fromarray(pixels).convert("L"))
        # Process in strips so a native-size wash needs no full float canvas.
        for y in range(0, len(dest), 128):
            rows = slice(y, y+128)
            a = pixels[rows, :, 3].astype(np.uint16)
            dest[rows] = ((255-gray[rows])*a+dest[rows]*(255-a)+127)//255
    for y in range(0, len(under), 128):
        rows = slice(y, y+128)
        a = residual[rows].astype(np.uint16)
        under[rows] = a+(under[rows]*(255-a)+127)//255
    return under


def _faint_path(mask, values, box):
    """Trace a narrow island only if each transverse section has one peak."""
    vertical = mask.shape[0] > mask.shape[1]
    if vertical:
        mask, values = mask.T, values.T
    counts = mask.sum(axis=0)
    if counts.min() == 0 or counts.max() > 3:
        return None
    lo = mask.argmax(axis=0)
    hi = len(mask)-1-mask[::-1].argmax(axis=0)
    if np.any(hi-lo+1 != counts):
        return None
    samples = np.where(mask, values, 0)
    peak = samples.max(axis=0)
    strong = peak >= 75
    # Require consecutive support. A pale wash between periodic screen
    # dots is not a stroke, even when the component is elongated.
    if (strong.sum() < 4 or strong.mean() < .30 or not (strong[:-1] & strong[1:]).any()
            or _periodic_dips(peak)
            or np.any((samples[1:-1] < np.minimum(samples[:-2], samples[2:])) & mask[1:-1])
            or np.any(abs(np.diff(peak.astype(int))) > 85)):
        return None
    center = np.average(np.broadcast_to(np.arange(len(mask))[:, None], mask.shape),
                        axis=0, weights=samples.astype(float)**2)+.5
    if np.any(abs(np.diff(center)) > 1.35) or np.any(abs(np.diff(center, 2)) > 1.4):
        return None
    xy = np.column_stack((np.arange(len(center))+.5, center))
    if vertical:
        xy = xy[:, ::-1]
    xy += [box[1].start, box[0].start]
    # A faint side sample contributes to the centroid, not a full pixel of width.
    width = (samples >= 75).sum(axis=0)
    radius = np.where(width >= 2, .89, .5)
    keep = np.r_[True, (abs(np.diff(center, 2)) > .08) |
                 (np.diff(radius, 2) != 0) | (abs(np.diff(peak.astype(int), 2)) > 8), True]
    keep[::4] = True
    return np.column_stack((xy, radius, peak/255))[keep]


def recover_faint_runs(records, moved, residual, protected=None):
    """Reassemble thin neutral marks left on different layers after fitting."""
    occupied = (records[0][1][:, :, 3] > 0).astype(np.uint16)
    for layer, pixels in records[1:-2]:
        occupied[_box(layer, pixels)] += pixels[:, :, 3] > 0
    available = np.zeros_like(moved)
    if protected is None:
        protected = _shadow_support(records)
    layers = []
    for index, (layer, pixels) in enumerate(records[1:-2], 1):
        if layer["hidden"] or layer.get("separation") not in ("Dots", "Wash", "Detail", "Hatching"):
            continue
        box = _box(layer, pixels)
        eligible = (pixels[:, :, 3] == 255) & (occupied[box] == 1) & (moved[box] == 0)
        if not eligible.any():
            continue
        value = 255-np.asarray(Image.fromarray(pixels).convert("L"))
        eligible &= (value >= 38) & ~protected[box]
        eligible[eligible] = np.ptp(pixels[:, :, :3][eligible], axis=1) <= 4
        available[box][eligible] = value[eligible]
        layers.append((index, box))
    if not available.any():
        return []
    pen = (records[0][1][:, :, 3] > 0) & (residual >= 38) & (occupied == 1)
    available[pen] = residual[pen]
    del occupied
    labels, count = ndi.label(available > 0, structure=np.ones((3, 3)))
    sizes = np.bincount(labels.ravel(), minlength=count+1)
    keep = (sizes >= 6) & (sizes <= 100)
    keep[0] = False
    if not keep.any() or keep.sum() > 25000 or sizes[keep].sum() > 350000:
        return []
    compact = np.cumsum(keep, dtype=np.int32)
    compact[~keep] = 0
    labels = compact[labels]
    boxes = ndi.find_objects(labels)
    repeated = repeated_marks(boxes)
    # Reject long fringes running alongside a vector. Short contact at
    # the tip is common when the same strand crosses a layer boundary.
    neighbor = ndi.maximum_filter(moved, size=3, mode="constant") >= 38
    taken = np.zeros_like(available, bool)
    strokes = []
    for i, box in enumerate(boxes, 1):
        if i in repeated or max(s.stop-s.start for s in box) < 6:
            continue
        mask = labels[box] == i
        values = available[box]
        if (min(mask.shape) > 1 and mask.all()) or ndi.label(mask)[1] != 1:
            continue
        if np.count_nonzero(neighbor[box] & mask) > .5*np.count_nonzero(mask):
            continue
        if values[mask].max() > 190 or not (mask & ~pen[box]).any():
            continue
        path = _faint_path(mask, values, box)
        if path is None:
            continue
        area, painted = paint_path(path, available.shape)
        if np.any(painted & (labels[area] != i)):
            continue
        covered = (labels[area] == i) & (available[area] >= 75)
        if np.count_nonzero(covered & painted) < .9*np.count_nonzero(covered):
            continue
        strokes.append(path)
        taken[area] |= painted
    if strokes:
        moved[taken] = available[taken]
        residual[taken] = 0
        for index, box in layers:
            layer, pixels = records[index]
            remove = taken[box] & (pixels[:, :, 3] > 0)
            if remove.any():
                pixels = pixels.copy()
                pixels[:, :, 3][remove] = 0
                records[index] = (layer, pixels)
    return strokes


def _soft_fragment(mask, levels, box):
    """Fit a single continuous ridge, including weak shoulders and tips."""
    vertical = mask.shape[0] > mask.shape[1]
    if vertical:
        mask, levels = mask.T, levels.T
    data = np.where(mask, levels, 0)
    peak = data.max(axis=0)
    strong = peak >= 75
    if (strong.sum() < 2 or not (strong[:-1] & strong[1:]).any()
            or _periodic_dips(peak) or peak.max() > 196):
        return None
    # Weak tails are useful for orientation, but cap the extension at one pixel.
    hits = np.flatnonzero(strong)
    start = max(0, hits[0]-1)
    end = min(len(peak), hits[-1]+2)
    if end-start < 3 or np.any(peak[start:end] < 40):
        return None
    # Allow shallow fluctuations in one continuous ridge, never bridge
    # a deep trough or a lone pair of isolated peaks.
    if not np.all(strong[hits[0]:hits[-1]+1]) and (
            len(hits) < 4 or peak[hits[0]:hits[-1]+1].min() < 61):
        return None
    cols = data[:, start:end]
    count = np.count_nonzero(cols, axis=0)
    if count.max() > 4 or (cols >= 75).sum(axis=0).max() > 3:
        return None
    # Reject discontinuities, double peaks and broad flat screen cells.
    if (np.any(len(cols)-cols[::-1].astype(bool).argmax(0)-cols.astype(bool).argmax(0) != count)
            or np.any(cols[1:-1] < np.minimum(cols[2:], cols[:-2]))
            or (len(cols) > 1 and np.all(cols >= 75))):
        return None
    depth = peak[start:end]
    center = np.average(np.arange(len(cols))[:, None]+np.zeros_like(cols), axis=0,
                        weights=cols.astype(float)**3)+.5
    if np.any(abs(np.diff(center)) > 1.12) or np.any(abs(np.diff(center, 2)) > 1.1):
        return None
    xy = np.column_stack((np.arange(start, end)+.5, center))
    if vertical:
        xy = xy[:, ::-1]
    xy += [box[1].start, box[0].start]
    width = np.count_nonzero(cols >= 75, axis=0)
    radius = np.where(width > 1, .84, .5)
    return np.column_stack((xy, radius, depth/255.))


def recover_soft_fragments(records, moved, residual, protected):
    """Recheck residuals at a lower cutoff without detaching screen cells."""
    occupied = (records[0][1][:, :, 3] > 0).astype(np.uint16)
    for layer, pixels in records[1:-2]:
        occupied[_box(layer, pixels)] += pixels[:, :, 3] > 0
    free = (occupied == 1) & ~protected & (moved == 0)
    pen_support = residual >= 40
    core = ndi.minimum_filter(pen_support, 5, mode="constant")
    if core.any():
        free &= ~ndi.binary_propagation(core, mask=pen_support, structure=np.ones((3, 3)))
    available = np.where(free, residual, 0)
    dots = np.zeros_like(free)
    layers = []
    for i, (layer, pixels) in enumerate(records[1:-2], 1):
        if layer["hidden"] or layer.get("separation") not in ("Dots", "Detail", "Wash", "Hatching"):
            continue
        box = _box(layer, pixels)
        take = free[box] & (pixels[:, :, 3] == 255)
        if not take.any():
            continue
        gray = np.asarray(Image.fromarray(pixels).convert("L"))
        take &= gray <= 215
        take[take] = np.ptp(pixels[:, :, :3][take], axis=1) <= 4
        if take.any():
            available[box][take] = 255-gray[take]
            if layer["separation"] == "Dots":
                dots[box] |= take
            layers.append((i, box))
    del occupied, free
    if not np.any(available >= 75):
        return []
    # Edge connectivity avoids forming a path out of corner-touching dots.
    lab, n = ndi.label(available >= 40)
    if n > 500000:
        return []
    size = np.bincount(lab.ravel(), minlength=n+1)
    hits = np.bincount(lab[available >= 75], minlength=n+1)
    keep = (size >= 3) & (size <= 100) & (hits >= 2)
    keep[0] = False
    if not keep.any() or keep.sum() > 25000 or size[keep].sum() > 300000:
        return []
    ids = np.cumsum(keep, dtype=np.int32)
    ids[~keep] = 0
    lab = ids[lab]
    boxes = ndi.find_objects(lab)
    repeated = repeated_marks(boxes)
    adjacent = ndi.maximum_filter(moved, size=3, mode="constant") >= 64
    # Do not split a fading tip into a separate selectable stroke.
    near_tip = ndi.maximum_filter(adjacent, size=5, mode="constant")
    taken = np.zeros_like(moved, bool)
    lines = []
    for i, box in enumerate(boxes, 1):
        if i in repeated:
            continue
        mask = lab[box] == i
        v = available[box]
        if max(mask.shape) < 3 or (min(mask.shape) == 1 and np.ptp(v[mask]) < 12):
            continue
        # A short patch following an existing line is a fringe.
        strong = mask & (v >= 75)
        if (strong & (residual[box] > 0)).any() and (strong & (residual[box] == 0)).any():
            continue
        if (dots[box] & mask).any() and max(mask.shape) < 5 and (
                max(mask.shape) < 4 or (dots[box] & mask).sum() == mask.sum()
                or not np.any(mask & (v < 75))):
            continue
        if strong.sum() <= 2 and np.any(mask & near_tip[box]):
            continue
        if (np.count_nonzero(strong & adjacent[box]) > .55*strong.sum()
                or (max(mask.shape) < 5 and np.ptp(v[mask]) < 20)):
            continue
        path = _soft_fragment(mask, v, box)
        if path is None:
            continue
        region, paint = paint_path(path, moved.shape)
        if np.any(paint & (lab[region] != i)):
            continue
        hit = paint & (available[region] >= 75)
        if hit.sum() < .8*strong.sum():
            continue
        taken[region] |= paint
        lines.append(path)
    if lines:
        moved[taken] = available[taken]
        residual[taken] = 0
        for i, box in layers:
            layer, pixels = records[i]
            remove = taken[box] & (pixels[:, :, 3] > 0)
            if remove.any():
                pixels = pixels.copy()
                pixels[:, :, 3][remove] = 0
                records[i] = layer, pixels
    return lines


def _residual_plane(records, residual, moved, protected):
    """Find singly owned neutral ink on white. Never read the hidden original."""
    occupied = (records[0][1][:, :, 3] > 0).astype(np.uint16)
    for layer, pixels in records[1:-2]:
        occupied[_box(layer, pixels)] += pixels[:, :, 3] > 0
    free = (occupied == 1) & (moved == 0) & ~protected
    plane = np.where(free, residual, 0)
    dots = np.zeros_like(free)
    layers = []
    for index, (layer, pixels) in enumerate(records[1:-2], 1):
        if layer["hidden"] or layer.get("separation") not in ("Dots", "Detail", "Wash", "Hatching"):
            continue
        box = _box(layer, pixels)
        ok = free[box] & (pixels[:, :, 3] == 255)
        if not ok.any():
            continue
        gray = np.asarray(Image.fromarray(pixels).convert("L"))
        ok &= gray <= 225
        ok[ok] = np.ptp(pixels[:, :, :3][ok], axis=1) <= 4
        plane[box][ok] = 255-gray[ok]
        if layer["separation"] == "Dots":
            dots[box] |= ok
        layers.append((index, box))
    support = plane >= 38
    core = ndi.minimum_filter(support, size=5, mode="constant")
    if core.any():
        plane[ndi.binary_propagation(core, mask=support, structure=np.ones((3, 3)))] = 0
    return plane, layers, dots


def _ridge_section(yx, plane, labels, minimum=75):
    # Compare the two flanks of a ridge along the dominant normal axis.
    # Using the local tangent also covers steep, diagonal and curved cuts.
    xy = yx[:, ::-1].astype(float)+.5
    tangent = np.gradient(xy, axis=0)
    tangent[1:-1] += xy[2:]-xy[:-2]
    tangent = ndi.uniform_filter1d(tangent, 3, axis=0, mode="nearest")
    norm = np.linalg.norm(tangent, axis=1)
    if norm.min() < .4:
        return None
    normal = tangent[:, ::-1]*[-1, 1]/norm[:, None]
    axis = np.argmax(abs(normal), axis=1)
    dx = (1-axis)[:, None]*np.arange(-1, 2)
    dy = axis[:, None]*np.arange(-1, 2)
    section = yx[:, 0:1]+dy, yx[:, 1:2]+dx
    profile = plane[section].astype(float)
    profile[labels[section] != labels[tuple(yx[0])]] = 0.
    # Do not pull the center toward another mark across a local trough.
    if np.any(profile[:, 1]+15 < np.minimum(profile[:, 0], profile[:, 2])):
        return None
    peak = profile.max(1)
    strong = peak >= minimum
    if (strong.sum() < 2 or strong.mean() < .32 or peak.max() > 205
            or _periodic_dips(peak) or np.any(abs(np.diff(peak)) > 95)):
        return None
    weights = profile**2
    offset = (weights[:, 2]-weights[:, 0])/np.maximum(1., weights.sum(1))
    offset = offset.clip(-.68, .68)
    xy[np.arange(len(xy)), axis] += offset
    width = (profile >= np.asarray(minimum).reshape(-1, 1)).sum(1)
    width = width*abs(normal[np.arange(len(xy)), axis])
    radius = np.interp(width, [0., 1., 2., 3.], [.72, .85, 1.24, 1.6])
    tone = np.minimum(1., peak/255.*1.17)
    return np.column_stack((xy, radius, tone))


def _screen_cells(boxes):
    """Protect three equally spaced cells, also along a slanted screen."""
    excluded = repeated_marks(boxes)
    cells = {}
    for j, (y, x) in enumerate(boxes, 1):
        h, w = y.stop-y.start, x.stop-x.start
        if max(h, w) <= 24:
            cells.setdefault((h, w), {})[y.start, x.start] = j
    for group in cells.values():
        if len(group) < 3:
            continue
        buckets = {}
        for (y, x), j in group.items():
            buckets.setdefault((y//24, x//24), []).append((y, x, j))
        for (y, x), j in group.items():
            for row in (y//24-1, y//24):
                for col in range(x//24-1, x//24+2):
                    for a, b, i in buckets.get((row, col), ()):
                        if (a, b) >= (y, x) or max(y-a, abs(x-b)) > 24:
                            continue
                        k = group.get((2*y-a, 2*x-b))
                        if k is not None:
                            excluded.update((i, j, k))
    return excluded


def _local_cut(plane, moved, lower):
    """Require a larger contrast in shadow or in a busy neighbourhood."""
    darkness = np.maximum(plane if lower is None else lower, moved)
    background = ndi.uniform_filter(darkness, size=13, mode="reflect")
    return np.minimum(background, 54)+30


def residual_ridges(records, residual, moved, protected, lower=None):
    """Recover anti-aliased strokes crossing layer boundaries at several contrasts."""
    plane, layers, dots = _residual_plane(records, residual, moved, protected)
    claimed = np.zeros_like(plane, bool)
    lines = []
    for cut in (48, 36, 68, None):
        near = ndi.maximum_filter(moved, 3, mode="constant") >= 64
        adaptive = cut is None
        limit = _local_cut(plane, moved, lower) if adaptive else cut
        mask = (plane >= limit) & ~claimed
        if adaptive:
            mask &= ~dots
        if not mask.any() or np.count_nonzero(mask) > 450000:
            continue
        # Corner contact alone is not evidence that screen dots form a stroke.
        if np.any(mask & dots):
            adjacent = ndi.binary_dilation(mask, structure=np.array(
                [[0, 1, 0], [1, 0, 1], [0, 1, 0]], dtype=bool))
            mask[dots & ~adjacent] = False
        # Use a lower contour for connectivity, then a higher contour to
        # separate local ridges that meet only through a pale background.
        labels, n = ndi.label(mask, structure=np.ones((3, 3)))
        size = np.bincount(labels.ravel(), minlength=n+1)
        minimum = limit+18 if adaptive else 75
        hits = np.bincount(labels[(plane >= minimum) & ~near], minlength=n+1)
        keep = (size >= 5) & (size <= 260) & (hits >= 2)
        keep[0] = False
        if not keep.any() or keep.sum() > 22000 or size[keep].sum() > 220000:
            continue
        # Reject repeated, identical cells using their full footprint.
        ids = np.cumsum(keep, dtype=np.int32)
        ids[~keep] = 0
        labels = ids[labels]
        boxes = ndi.find_objects(labels)
        excluded = _screen_cells(boxes)
        for j, box in enumerate(boxes, 1):
            if j in excluded:
                continue
            region = labels[box] == j
            values = plane[box][region]
            if (np.unique(values).size < 5 or values.max() > 205
                    or min(region.shape) > 1 and region.all()
                    or max(region.shape) < 4 or np.ptp(values) < 24):
                excluded.add(j)
        allowed = np.ones(len(boxes)+1, bool)
        allowed[0] = False
        allowed[list(excluded)] = False
        if not allowed.any():
            continue
        active = allowed[labels]
        bounds = ndi.find_objects(active, max_label=1)[0]
        skeleton = np.zeros_like(active)
        skeleton[bounds] = clip_strokes.skeletonize(np.ascontiguousarray(active[bounds]))
        skeleton[[0, -1], :] = False
        skeleton[:, [0, -1]] = False
        graph = clip_strokes.skeleton_graph(skeleton)
        continuation = clip_strokes.pair_edges(graph, np.broadcast_to(np.uint8(1), plane.shape))
        for path in clip_strokes.trace_paths(graph, continuation):
            if len(path) < 3:
                continue
            yx = np.asarray(path)
            y, x = yx.T
            if near[y, x].mean() > .45 or claimed[y, x].any():
                continue
            if adaptive and (len(path) < 6 or near[y, x].any()):
                continue
            stroke = _ridge_section(yx, plane, labels, minimum[y, x] if adaptive else 75)
            if stroke is None:
                continue
            footprint = stroke.copy()
            footprint[:, 2] = np.maximum(.52, footprint[:, 2]-.37)
            area, paint = paint_path(footprint, plane.shape)
            owned = (labels[area] == labels[y[0], x[0]]) & ~claimed[area]
            outside = paint & ~owned
            if (np.any(outside & ((plane[area] < 30) | claimed[area] | (labels[area] > 0)))
                    or outside.sum() > paint.sum()*.18):
                continue
            # The fringe has a single neutral owner too. Never leave its
            # original ink beneath the new footprint or consume nearby dots.
            if (outside & dots[area]).any():
                continue
            take = paint
            threshold = minimum[area] if adaptive else 75
            if np.count_nonzero(take & (plane[area] >= threshold) & ~near[area]) < 2:
                continue
            claimed[area] |= take
            moved[area][take] = plane[area][take]
            plane[area][take] = 0
            lines.append(stroke)
    if lines:
        residual[claimed] = 0
        if lower is not None:
            # Only singleton owners over white paper were eligible.
            lower[claimed] = 0
        for index, box in layers:
            layer, pixels = records[index]
            take = claimed[box] & (pixels[:, :, 3] > 0)
            if take.any():
                pixels = pixels.copy()
                pixels[:, :, 3][take] = 0
                records[index] = layer, pixels
    return lines, plane


def _light_accents(ink, edge, rendered, *, line_limit=4000, point_limit=30000):
    """Recover short, graded pen marks only where the fitted paths fall short."""
    if line_limit <= 0 or point_limit < 2:
        return []
    core = edge >= 62
    low = edge >= 44
    if not core.any() or low.sum() > 450000:
        return []
    labels, n = ndi.label(low, np.ones((3, 3)))
    sizes = np.bincount(labels.ravel())
    count = np.bincount(labels[core], minlength=n+1)
    adjacent = ndi.maximum_filter(ink, 3, mode="constant") >= 75
    nearby = np.bincount(labels[adjacent & low], minlength=n+1)
    keep = (sizes >= 2) & (sizes < 130) & (count >= 1) & ((nearby > 0) | (count >= 2))
    keep[0] = False
    if not keep.any() or keep.sum() > 16000:
        return []
    ids = np.cumsum(keep, dtype=np.int32)
    ids[~keep] = 0
    labels = ids[labels]
    spans = ndi.find_objects(labels)
    excluded = _screen_cells(spans)
    # A stroke needs two under-painted core samples. Keep every island
    # for periodicity detection above, but skip futile geometric fits.
    missing = np.bincount(labels[core & (rendered < 58)], minlength=len(spans)+1)
    out = []
    for idx, box in enumerate(spans, 1):
        if idx in excluded or missing[idx] < 2:
            continue
        region = labels[box] == idx
        y, x = np.nonzero(region)
        z = edge[box][y, x]
        if (np.ptp(z) < 12 or (min(region.shape) > 1 and region.all())
                or (z.max() < 75 and (len(z) < 4 or np.count_nonzero(z >= 62) < 4))
                or not np.any((z >= 62) & (rendered[box][y, x] < 58))):
            continue
        # Trace the dominant direction of a thin island. Reject branches,
        # flat screen cells and discontinuities within the bright shoulder.
        xy = np.column_stack((x+box[1].start+.5, y+box[0].start+.5))
        axis = np.linalg.eigh(np.cov(xy.T))[1][:, 1]
        proj = xy@axis
        if np.ptp(xy@(axis[::-1]*[-1., 1.])) > 2.25:
            continue
        order = np.argsort(proj)
        faint = z.max() < 75
        pick = order[z[order] >= (62 if faint else 75)]
        if len(pick) < 2:
            pick = order[z[order] >= 52]
            if len(pick) < 2:
                pick = order
        if np.min(np.diff(proj[pick])) < .18:
            bins = np.rint(proj[pick]-proj[pick[0]]).astype(int)
            groups = np.split(pick, np.flatnonzero(np.diff(bins))+1)
            pick = [g[np.argmax(z[g])] for g in groups]
        if len(pick) < 2 or np.max(np.diff(proj[pick])) > 1.8:
            continue
        strong = z[pick] >= (62 if faint else 75)
        existing = rendered[box][y[pick], x[pick]]
        if faint and (strong.sum() < 4 or np.ptp(proj[pick]) < 3.
                      or np.max(existing) >= 22 or np.ptp(z) < 18):
            continue
        need = strong & (existing < 58)
        if (need.sum() < 2 or np.ptp(proj[pick]) < 1.4 or np.any(existing >= 75)
                or np.max(np.linalg.norm(np.diff(xy[pick], axis=0), axis=1)) > 1.5):
            continue
        tone = np.clip(z[pick]*(1.52/255.), .22, .98)
        opacity = np.where(need, np.maximum(.57, tone*.95), tone*.26)
        if faint:
            opacity = np.minimum(.40, tone*.88)
        opacity *= (255.-existing)/255.
        if len(pick) > point_limit:
            continue
        out.append(np.column_stack((xy[pick], np.full(len(pick), .82), opacity)))
        point_limit -= len(pick)
        if len(out) >= line_limit or point_limit < 2:
            break
    return out


def _pen_fragments(ink, fringe, accepted, predicted, line_limit, point_limit, *, dots, blocked):
    """Recover tiny graded ridges split across hatch, tone and ink masks.

    Look for evidence on both sides before inferring the direction of a
    broken tip. Flat or regularly repeated cells stay on the raster layer.
    """
    if line_limit <= 0 or point_limit < 2:
        return []
    weak = (fringe >= 75) & (predicted < 61) & ~blocked
    # Detect repeated full cells before a crossing clips their footprint.
    if dots.any():
        cells, count = ndi.label(dots, np.ones((3, 3)))
        if count > 16000:
            weak &= ~dots
        else:
            protected = np.zeros(count+1, bool)
            protected[list(_screen_cells(ndi.find_objects(cells)))] = True
            weak &= ~protected[cells]
        del cells
    nearby = ndi.maximum_filter(np.maximum(ink, np.where(dots, 0, fringe)), 3,
                                mode="constant")
    if not weak.any() or np.count_nonzero(weak) > 40000:
        return []
    labels, n = ndi.label(weak, np.ones((3, 3)))
    if n > 14000:
        return []
    spans = ndi.find_objects(labels)
    excluded = _screen_cells(spans)
    gray = np.maximum(ink, fringe)
    padded = np.pad(gray, 1)
    out = []
    for j, box in enumerate(spans, 1):
        if j in excluded:
            continue
        sy, sx = box
        if max(sy.stop-sy.start, sx.stop-sx.start) > 14:
            continue
        y, x = np.nonzero(labels[box] == j)
        y += sy.start
        x += sx.start
        count = len(x)
        if count > 16 or count > max(sy.stop-sy.start, sx.stop-sx.start)+1:
            continue
        patch = padded[sy.start:sy.stop+2, sx.start:sx.stop+2]
        if not np.any((patch >= 25) & (patch < 75)) or np.ptp(patch) < 45:
            continue
        if dots[y, x].any():
            # A screen cell is not an independent stroke. Accept only
            # graded, narrow continuations supported by non-screen ink.
            if nearby[y, x].max() < 58 or (count > 1 and np.ptp(fringe[y, x]) < 4):
                continue
            if count > 2 and count > max(sy.stop-sy.start, sx.stop-sx.start):
                continue
        if count == 1:
            # A lone pixel is usable only as part of a longer graded ridge.
            ray = patch.ravel().astype(float)
            sides = np.minimum(ray[:4], ray[:4:-1])
            axis = int(np.argmax(sides))
            if sides[axis] < 34 or np.count_nonzero(ray >= 30) < 4:
                continue
            dx, dy = ((1, 1), (0, 1), (1, -1), (1, 0))[axis]
            if dx and dy:
                dx *= .7071
                dy *= .7071
            xx, yy = x[0]+.5, y[0]+.5
            xy = np.array([[xx-.23*dx, yy-.23*dy], [xx+.23*dx, yy+.23*dy]])
        else:
            if np.ptp(fringe[y, x]) < 3 and count < 4:
                continue
            order = np.argsort(x if np.ptp(x) > np.ptp(y) else y)
            x, y = x[order], y[order]
            xy = np.column_stack((x+.5, y+.5))
            delta = np.diff(xy, axis=0)
            if np.any(np.sum(delta*delta, axis=1) > 2.) or np.any(
                    (delta[1:]*delta[:-1]).sum(axis=1) < 0):
                continue
        if len(xy) > point_limit:
            continue
        # Only the extra darkness needed over the existing pen stroke.
        prior = predicted[y, x].astype(float)
        tone = np.clip((np.maximum(fringe[y, x], 104)-prior)/(255.-prior), .17, .66)
        opacity = np.broadcast_to(np.clip(tone*1.48, .26, .94), len(xy))
        out.append(np.column_stack((xy, np.full(len(xy), .80), opacity)))
        accepted[y, x] = True
        point_limit -= len(xy)
        if len(out) >= line_limit or point_limit < 2:
            break
    return out


def _ridge_gaps(target, predicted, dots, line_limit, point_limit):
    """Fit small directional pressure marks on underexposed fine ridges."""
    if line_limit < 1 or point_limit < 2:
        return []
    foreground = target >= 75
    count = ndi.convolve(foreground.astype(np.uint8), np.ones((3, 3), np.uint8),
                         mode="constant")
    y, x = np.nonzero(foreground & ~dots & (count <= 4) & (predicted < 87))
    if not len(x) or len(x) > 40000:
        return []
    patch = np.pad(target, 1)
    axes = np.array([[1, 0], [0, 1], [1, 1], [1, -1]])
    xx, yy = x[:, None]+1, y[:, None]+1
    dx, dy = axes.T
    left = patch[yy-dy, xx-dx].astype(float)
    right = patch[yy+dy, xx+dx].astype(float)
    axis = (np.minimum(left, right)*2+np.maximum(left, right)).argmax(1)
    rows = np.arange(len(x))
    a, b = left[rows, axis], right[rows, axis]
    valid = (np.maximum(a, b) >= 55) & ((np.minimum(a, b) >= 20) | (count[y, x] > 1))
    # A screen or a long region of texture must stay editable as a group.
    if valid.sum() > min(4500, line_limit, point_limit//2):
        return []
    y, x, axis = y[valid], x[valid], axis[valid]
    if not len(y):
        return []
    d = axes[axis].astype(float)
    d /= np.linalg.norm(d, axis=1)[:, None]
    old = predicted[y, x].astype(float)
    need = (np.clip(target[y, x].astype(float), 110., 120.)-old)/(255.-old)
    pts = np.empty((len(y), 2, 4), float)
    half = .145
    center = np.column_stack((x+.5, y+.5))
    pts[:, 0, :2] = center-half*d
    pts[:, 1, :2] = center+half*d
    pts[:, :, 2] = 0.66
    pts[:, :, 3] = np.clip(need*1.79, .12, .95)[:, None]
    # Keep successive contacts on a common tangent in one editable run.
    # Each site has at most one incoming and one outgoing neighbour.
    ids = {xy: i for i, xy in enumerate(zip(x, y))}
    next_id = {}
    skip = set()
    for i, ((dx, dy), x0, y0) in enumerate(zip(axes[axis], x, y)):
        j = ids.get((x0+dx, y0+dy))
        if j is not None and axis[i] == axis[j]:
            next_id[i] = j
            skip.add(j)
    result = []
    for i in range(len(pts)):
        if i in skip:
            continue
        if i not in next_id:
            result.append(pts[i])
            continue
        run = [i]
        while i in next_id:
            i = next_id[i]
            run.append(i)
        stroke = pts[run, 0].copy()
        stroke[-1] = pts[i, 1]
        stroke[1:-1, :2] += half*d[i]
        result.append(stroke)
    return result


def _fringe_depth(edge, predicted):
    """Estimate extra brush coverage at pale edges, in 8-bit ink levels."""
    depth = predicted.astype(float)
    shoulder = np.minimum(np.clip((depth-8.)/21., 0., 1.),
                          np.clip((75.-depth)/20., 0., 1.))
    tone = edge.astype(float)
    return (depth+8.*shoulder*np.clip((tone-34.)/24., 0., 1.)
            *np.clip((80.-tone)/12., 0., 1.))


def _transfer_fringe(records, residual, edge, predicted, ink=None, *, recovered=None):
    # edge contains only neutral pixels with one owner over white. Leave
    # the part that is still needed to reproduce the original composite.
    y, x = np.nonzero((edge > 0) & (predicted > 8))
    if not len(y):
        return
    raw = predicted[y, x].astype(float)
    tone = edge[y, x].astype(float)
    if ink is None:
        paint = _fringe_depth(tone, raw)
    else:
        # The brush has opposite biases on either side of a thin ridge.
        # Fit the pale shoulder separately from its darker centre. Limit
        # the correction to a midtone band where pen response varies.
        shoulder = np.clip((tone-45.)/19., 0., 1.)*np.clip((122.-tone)/30., 0., 1.)
        core = np.clip(.5+(tone-75.)/7., 0., 1.)
        confidence = np.clip((raw-8.)/22., 0., 1.)*np.clip((170.-raw)/50., 0., 1.)
        paint = raw+confidence*(4.+shoulder*(12.-68.*core))
        # Allow for a broadened edge when two translucent layers overlap.
        rim = np.clip((tone-66.)/7., 0., 1.)*np.clip((76.-tone)/4., 0., 1.)
        spill = np.clip((raw-3.)/18., 0., 1.)*np.clip((70.-raw)/14., 0., 1.)
        paint = np.maximum(.46*raw, paint+38.*rim*spill)
        paint = np.where(tone < 75, np.maximum(paint, raw*1.12+20.), paint)
    paint *= np.clip((raw-8.)/10., 0., 1.)
    remaining = np.rint(np.maximum(0., tone-paint)*255/np.maximum(1., 255.-paint))
    take = residual[y, x] > 0
    residual[y[take], x[take]] = remaining[take].astype(np.uint8)
    for i, (layer, pixels) in enumerate(records[1:-2], 1):
        role = layer.get("separation")
        if layer["hidden"] or (role not in ("Detail", "Wash", "Hatching")
                               and not (role == "Dots" and recovered is not None)):
            continue
        row, col = y-layer["top"], x-layer["left"]
        ids = np.flatnonzero((row >= 0) & (row < len(pixels)) & (col >= 0) & (col < pixels.shape[1]))
        ids = ids[pixels[row[ids], col[ids], 3] == 255]
        if role == "Dots":
            ids = ids[recovered[y[ids], x[ids]]]
        ids = ids[remaining[ids] < tone[ids]]
        if len(ids):
            pixels = pixels.copy()
            pixels[row[ids], col[ids], 3] = np.rint(remaining[ids]*255/tone[ids]).astype(np.uint8)
            records[i] = layer, pixels


def prepare_brush_lines(records):
    meta, ink = records[0]
    alpha, details = detail_ink(records)
    lines, residual = split_ink(alpha, pen=ink[:, :, 3])
    refine = (meta.get("separation") == "Ink" and not meta["hidden"]
              and records[-2][0]["hidden"] and not records[-1][0]["hidden"]
              and np.all(records[-1][1] == 255))
    if refine:
        protected = _shadow_support(records)
        lines.extend(residual_accents(records, alpha, residual, details, protected))
        moved = np.where(residual == 0, alpha, 0)
        for index, box, take in details:
            selected = take & (residual[box] == 0)
            if selected.any():
                gray = np.asarray(Image.fromarray(records[index][1]).convert("L"))
                moved[box][selected] = 255-gray[selected]
        lines = _bridge_layers(records, moved, lines, details, residual)
    # Commit only pixels actually claimed by an accepted stroke.
    for index, box, take in details:
        take &= residual[box] == 0
        if take.any():
            layer, pixels = records[index]
            pixels = pixels.copy()
            pixels[:, :, 3][take] = 0
            records[index] = (layer, pixels)
    residual[ink[:, :, 3] == 0] = 0
    original_count = len(lines)
    if refine:
        lines.extend(recover_faint_runs(records, moved, residual, protected))
        regular_count = len(lines)
        lines.extend(recover_soft_fragments(records, moved, residual, protected))
    for line in lines:
        radii = brush_radii(line)
        line[:, 3] = brush_opacity(line, radii)
        line[:, 2] = radii
    if refine:
        lower = _underpaint(records, residual)
        lines = fit_profiles(lines, moved, lower)
        # These isolated runs retain their unclaimed antialiasing fringe.
        # Calibrated separately from the main strokes in the saved preview.
        for line in lines[original_count:regular_count]:
            line[:, 2] *= .7
            line[:, 3] *= .9
        for line in lines[regular_count:]:
            line[:, 2] *= .88
            line[:, 3] = np.minimum(1., line[:, 3]*1.1)
        # The joint fine fit below also adjusts width and pressure.
        rounds = 1 if _light_page(lines, moved) else 3
        lines[:original_count] = optimize_profiles(lines[:original_count], moved, lower, rounds=rounds)
        extra, fringe = residual_ridges(records, residual, moved, protected, lower)
        lines.extend(extra)
        # Protect screen cells even if a neighbouring stroke touches
        # them. Only let a wash contribute on a narrow, graded ridge.
        support = fringe.copy()
        dots = np.zeros_like(moved, bool)
        for layer, pixels in records[1:-2]:
            role = layer.get("separation")
            if layer["hidden"] or role not in ("Dots", "Wash"):
                continue
            box = _box(layer, pixels)
            mask = pixels[:, :, 3] > 0
            if role == "Wash":
                tone = fringe[box]
                contrast = tone-ndi.minimum_filter(tone, 3, mode="nearest")
                mask &= (tone < 38) | (contrast < 18)
            else:
                dots[box] |= mask
            support[box][mask] = 0
        light = fit_light_lines(lines, moved, support, lower, compact=True, fit_caps=True)
        if light is None:
            lines = balance_strokes(lines, moved, lower, fringe)
        else:
            lines, predicted = light
            accents = _light_accents(moved, support, predicted,
                                     line_limit=min(4000, 30000-len(lines)),
                                     point_limit=min(30000, 180000-sum(map(len, lines))))
            blocked = np.zeros_like(moved, bool)
            if accents:
                coverage = _fine_render(np.concatenate(accents), np.cumsum(list(map(len, accents))),
                                        moved.shape)
                if coverage is not None:
                    lines.extend(accents)
                    blocked |= coverage > 0
                    predicted = 255-((255-predicted.astype(np.uint16))*(255-coverage)+127)//255
            accepted = np.zeros_like(moved, bool)
            candidates = np.where(dots, fringe, support)
            fragments = _pen_fragments(moved, candidates, accepted, predicted,
                                       min(4000, 30000-len(lines)),
                                       min(24000, 180000-sum(map(len, lines))),
                                       dots=dots, blocked=blocked)
            if fragments:
                coverage = _fine_render(np.concatenate(fragments), np.cumsum(list(map(len, fragments))),
                                        moved.shape)
                if coverage is not None:
                    lines.extend(fragments)
                    # Only the supporting samples of an accepted path can
                    # leave a screen layer. The brush halo owns nothing.
                    take = accepted & (coverage > 0) & dots
                    support[take] = fringe[take]
                    predicted = 255-((255-predicted.astype(np.uint16))*(255-coverage)+127)//255
            target = np.maximum(moved, support)
            tips = _ridge_gaps(target, predicted, dots, 30000-len(lines),
                               180000-sum(map(len, lines)))
            if tips:
                coverage = _fine_render(np.concatenate(tips), np.cumsum(list(map(len, tips))),
                                        moved.shape)
                if coverage is not None:
                    lines.extend(tips)
                    predicted = 255-((255-predicted.astype(np.uint16))*(255-coverage)+127)//255
            # Neutral wash edges outside the fitted support can still
            # pick up ink from the antialiased shoulder of the stroke.
            pale = (fringe > 0) & (fringe < 75) & ~dots
            support[pale] = fringe[pale]
            # Use the actual predicted footprint, including curved caps.
            _transfer_fringe(records, residual, support, predicted, moved, recovered=accepted)
    return lines, residual
