"""Extract editable centerlines from ink, retaining unmatched areas as raster."""
from itertools import combinations
from math import hypot

import numpy as np
from scipy import ndimage as ndi
from skimage.morphology import skeletonize


STRAIGHT_ENOUGH = -0.45
NEIGHBORS = ((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1))


def skeleton_graph(skeleton):
    nodes = set(map(tuple, np.argwhere(skeleton)))
    graph = {}
    for y, x in sorted(nodes):
        neighbors = []
        for dy, dx in NEIGHBORS:
            neighbor = y + dy, x + dx
            if neighbor not in nodes:
                continue
            if dy and dx and ((y + dy, x) in nodes or (y, x + dx) in nodes):
                continue
            neighbors.append(neighbor)
        graph[y, x] = neighbors
    return graph


def resolve_crossings(graph, distance):
    """Collapse a shared neck only if two independent through-lines explain it."""
    for start in list(graph):
        if len(graph.get(start, ())) != 3:
            continue
        for link in graph[start][:]:
            neck = [start, link]
            while len(neck) < 64 and len(graph[neck[-1]]) == 2:
                a, b = graph[neck[-1]]
                neck.append(b if a == neck[-2] else a)
            end = neck[-1]
            if end <= start or len(graph[end]) != 3:
                continue
            arms = []
            for node, inward in ((start, link), (end, neck[-2])):
                for first in graph[node]:
                    if first == inward:
                        continue
                    ray = [node, first]
                    while len(ray) < 15 and len(graph[ray[-1]]) == 2:
                        a, b = graph[ray[-1]]
                        ray.append(b if a == ray[-2] else a)
                    arms.append(ray)
            if min(map(len, arms)) < 9 or len({p for ray in arms for p in ray[1:]} | set(neck)) != sum(len(ray)-1 for ray in arms)+len(neck):
                continue
            center = neck[len(neck)//2]
            offsets = np.array([ray[-1] for ray in arms], float) - center
            unit = offsets / np.linalg.norm(offsets, axis=1)[:, None]
            radii = np.array([distance[ray[-1]] for ray in arms])
            if len(neck) > 32 * np.median(radii) or unit[0] @ unit[1] < -0.55 or unit[2] @ unit[3] < -0.55:
                continue
            # Check direction and ink support away from the ambiguous neck.
            valid = True
            for i, ray in enumerate(arms):
                delta = np.subtract(ray[-1], ray[3])
                if delta @ unit[i] < 0.94 * np.linalg.norm(delta):
                    valid = False
                    break
                yy, xx = np.rint(np.linspace(center, ray[4], len(neck)+8)).astype(int).T
                if np.min(distance[yy, xx]) < 1:
                    valid = False
                    break
            if not valid:
                continue
            pairs = min((((0,2),(1,3)), ((0,3),(1,2))),
                        key=lambda pairs: sum(unit[i] @ unit[j] for i,j in pairs))
            if any(unit[i] @ unit[j] > -0.97 or min(radii[i],radii[j]) < 0.55 * max(radii[i],radii[j])
                   for i,j in pairs):
                continue
            for point in neck:
                del graph[point]
            graph[center] = []
            for ray in arms:
                for point in ray[1:4]:
                    del graph[point]
                graph[ray[4]].remove(ray[3])
                graph[ray[4]].append(center)
                graph[center].append(ray[4])
            distance[center] = np.median(radii)
            break


def direction(graph, distance, joint, neighbor):
    previous, current = joint, neighbor
    for _ in range(4):
        if len(graph[current]) != 2:
            break
        a, b = graph[current]
        previous, current = current, b if a == previous else a
    y, x = current[0] - joint[0], current[1] - joint[1]
    length = hypot(x, y)
    tangent = (y / length, x / length) if length else (0, 0)
    return (*tangent, max(0.5, distance[current] - 0.5))


def pair_edges(graph, distance):
    continuation = {}
    for node, links in graph.items():
        if len(links) < 2:
            continue
        if len(links) == 2:
            a, b = links
            continuation[a, node], continuation[b, node] = b, a
            continue
        tangents = {link: direction(graph, distance, node, link) for link in links}
        if len(links) == 4:
            # Pair jointly. At a shallow X both individual alternatives look straight.
            def cost(pair):
                a, b = (tangents[k] for k in pair)
                return 1 + a[0]*b[0] + a[1]*b[1] + 0.15 * abs(a[2]-b[2])/max(a[2],b[2])
            a, b, c, d = links
            choices = (((a,b),(c,d)), ((a,c),(b,d)), ((a,d),(b,c)))
            best = min(choices, key=lambda pairs: sum(map(cost,pairs)))
            if max(map(cost,best)) < 0.18:
                for a, b in best:
                    continuation[a, node], continuation[b, node] = b, a
                continue
        candidates = []
        for a, b in combinations(links, 2):
            ay, ax, ar = tangents[a]
            by, bx, br = tangents[b]
            score = ay * by + ax * bx
            width_change = abs(ar - br) / max(ar, br)
            if score < STRAIGHT_ENOUGH and width_change < 0.55:
                candidates.append((score + 0.2 * width_change, a, b))
        for score, a, b in sorted(candidates):
            # Near-tied continuations at a fork provide weak evidence for a join.
            if any((left, right) != (a, b) and abs(other - score) < 0.10
                   and (a in (left, right) or b in (left, right)) for other, left, right in candidates):
                continue
            if (a, node) not in continuation and (b, node) not in continuation:
                continuation[a, node], continuation[b, node] = b, a
    return continuation


def trace_paths(graph, continuation):
    visited = set()

    def follow(start, next_node):
        points = [start]
        while next_node is not None:
            previous = points[-1]
            edge = tuple(sorted((previous, next_node)))
            if edge in visited:
                break
            visited.add(edge)
            points.append(next_node)
            next_node = continuation.get((previous, next_node))
        return points

    # Open paths first. A second pass follows any remaining loops.
    for node, links in graph.items():
        for link in links:
            if (link, node) not in continuation:
                yield follow(node, link)
    for node, links in graph.items():
        for link in links:
            if tuple(sorted((node, link))) not in visited:
                yield follow(node, link)


def fit_path(path, distance, limit):
    yx = np.asarray(path, dtype=float)
    xy = yx[:, ::-1] - 0.5  # padded pixel centers to canvas coordinates
    radius = np.clip(distance[tuple(yx.astype(int).T)] - 0.5, 0.5, limit - 0.5)
    # Suppress the localized radius spike where two narrow paths cross.
    radius = ndi.median_filter(radius, size=5, mode="nearest")
    xy[1:-1] = (xy[:-2] + 2 * xy[1:-1] + xy[2:]) / 4
    points = np.column_stack((xy, radius))
    length = np.r_[0, np.cumsum(np.linalg.norm(np.diff(xy, axis=0), axis=1))]
    if length[-1] < 7 or length[-1] < 3 * np.median(radius):
        return None

    keep = [0, len(points) - 1]
    pending = [(keep[0], keep[-1])]
    while pending:
        a, b = pending.pop()
        span = length[b] - length[a]
        if b - a <= 1 or not span:
            continue
        t = (length[a + 1:b] - length[a]) / span
        error = points[a + 1:b] - (points[a] + t[:, None] * (points[b] - points[a]))
        error = np.maximum(np.linalg.norm(error[:, :2], axis=1) / 0.55, abs(error[:, 2]) / 0.45)
        pivot = int(np.argmax(error))
        if error[pivot] > 1 or span > 28:
            if error[pivot] <= 1:
                pivot = int(np.argmin(abs(t - 0.5)))
            at = a + 1 + pivot
            keep.append(at)
            pending += [(a, at), (at, b)]
    return points[sorted(keep)]


def paint_path(points, shape):
    h, w = shape
    radius = int(np.ceil(points[:, 2].max())) + 6
    x0 = max(0, int(np.floor(points[:, 0].min())) - radius)
    x1 = min(w, int(np.ceil(points[:, 0].max())) + radius)
    y0 = max(0, int(np.floor(points[:, 1].min())) - radius)
    y1 = min(h, int(np.ceil(points[:, 1].max())) + radius)
    canvas = np.zeros((y1 - y0, x1 - x0), dtype=bool)
    for index, (start, end) in enumerate(zip(points[:-1], points[1:])):
        steps = max(1, int(np.ceil(np.linalg.norm(end[:2] - start[:2]) * 1.6)))
        a, b = start[:2], end[:2]
        before = points[index - 1, :2] if index else 2 * a - b
        after = points[index + 2, :2] if index + 2 < len(points) else 2 * b - a
        t1 = 0.5 * (b - before)
        t2 = 0.5 * (after - a)
        for step in range(steps + 1):
            t = step / steps
            position = a + t * (t1 + t * (3 * (b - a) - 2 * t1 - t2 + t * (2 * (a - b) + t1 + t2)))
            x, y = position
            r = start[2] + t * (end[2] - start[2])
            lx, rx = max(x0, int(np.floor(x - r))), min(x1, int(np.ceil(x + r)))
            ty, by = max(y0, int(np.floor(y - r))), min(y1, int(np.ceil(y + r)))
            yy, xx = np.ogrid[ty:by, lx:rx]
            canvas[ty-y0:by-y0, lx-x0:rx-x0] |= (xx + 0.5 - x)**2 + (yy + 0.5 - y)**2 <= r*r
    return (slice(y0, y1), slice(x0, x1)), canvas


def split_ink(alpha):
    """Return stroke (x, y, radius) arrays and the residual alpha on the original grid."""
    ink = np.pad(alpha >= 64, 1)
    distance = ndi.distance_transform_edt(ink)
    # Only ink ridges vote. Adding a blank border cannot affect the radius.
    peaks = distance[(distance >= 1) & (distance == ndi.maximum_filter(distance, size=3))]
    typical = float(np.median(peaks)) if peaks.size else 1
    limit = max(4, min(18, round(1.25 * typical)))
    # Keep the boundary of a solid with internal white cuts intact.
    filled = ndi.binary_fill_holes(ink)
    if not np.array_equal(filled, ink) and typical >= 3:
        limit = max(4, min(limit, int(np.percentile(peaks, 15)) + 1))
    thick_core = distance > limit + 1
    if thick_core.any():
        core_distance = ndi.distance_transform_edt(~thick_core)
        holes, count = ndi.label(filled & ~ink)
        if count:
            # Estimate the silhouette of a solid with small enclosed cutouts.
            # The original cutout pixels are still excluded from the raster.
            area = np.bincount(holes.ravel(), minlength=count + 1)
            nearby = np.bincount(holes[core_distance <= 2 * limit + 1].ravel(), minlength=count + 1)
            near_core = (nearby >= 0.65 * area) & (area <= 12 * limit**2)
            near_core[0] = False
            if near_core.any():
                solid = ink | near_core[holes]
                thick_core = ndi.distance_transform_edt(solid) > limit + 1
                core_distance = ndi.distance_transform_edt(~thick_core)
        broad = (core_distance <= limit + 1) & ink
    else:
        broad = thick_core
    skeleton = skeletonize(ink & ~broad)
    # Preserve the original limit for previews and allow larger native pages.
    # Bound the graph before allocating junctions and edges.
    max_skeleton_pixels = max(350_000, min(1_000_000, alpha.size // 10))
    if np.count_nonzero(skeleton) > max_skeleton_pixels:
        raise ValueError("ink-too-complex")

    graph = skeleton_graph(skeleton)
    resolve_crossings(graph, distance)
    continuation = pair_edges(graph, distance)
    residual = alpha.copy()
    strokes = []
    protect = broad[1:-1, 1:-1]
    for path in trace_paths(graph, continuation):
        if len(path) < 7:
            continue
        points = fit_path(path, distance, limit)
        if points is None:
            continue
        region, predicted = paint_path(points, alpha.shape)
        count = np.count_nonzero(predicted)
        if not count:
            continue
        spill = np.count_nonzero(predicted & (alpha[region] < 32))
        if spill > max(3, 0.18 * count):
            # Retry only the rejected path, shrinking the radii at samples
            # whose neighbourhood cannot support the first reconstruction.
            refined = points.copy()
            for k, (x, y, radius) in enumerate(points):
                r = int(np.ceil(radius))
                patch = alpha[max(0,int(y)-r):int(y)+r+1, max(0,int(x)-r):int(x)+r+1]
                if patch.size and np.count_nonzero(patch < 32) > patch.size * .25:
                    refined[k, 2] = max(.5, radius - .35)
            if np.array_equal(refined, points):
                continue
            new_region, new_mask = paint_path(refined, alpha.shape)
            new_count = np.count_nonzero(new_mask)
            new_spill = np.count_nonzero(new_mask & (alpha[new_region] < 32))
            if (not new_count or new_spill >= spill or new_spill > max(3, .18 * new_count)
                    or new_count - new_spill < .85 * (count - spill)):
                continue
            points, region, predicted, count = refined, new_region, new_mask, new_count
        owned = predicted & ~protect[region] & (residual[region] > 0)
        if np.count_nonzero(owned) < 0.5 * count:
            continue
        # Use the source opacity along the visible center of each line. Nearby
        # solid ink is excluded from the statistics by the centerline sample.
        center_alpha = ndi.map_coordinates(alpha, (points[:, 1] - 0.5, points[:, 0] - 0.5),
                                           order=1, mode='nearest').astype(float) / 255
        opacity = np.clip(ndi.median_filter(center_alpha, size=3, mode='nearest'), 0.25, 1)
        residual[region][owned] = 0
        strokes.append(np.column_stack((points, opacity)))
    return strokes, residual
