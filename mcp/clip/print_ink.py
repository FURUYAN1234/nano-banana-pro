"""Convert the same fitted pen strokes as the CLIP exporter to SVG geometry."""
from __future__ import annotations

from io import BytesIO
import json
import math
from pathlib import Path
import struct

import numpy as np

from export_page import Point, Stroke, editable_ink, read_page


MAX_BYTES = 32 * 1024 * 1024


def _number(value):
    if not math.isfinite(value):
        raise ValueError("invalid-ink")
    text = f"{value:.4f}".rstrip("0").rstrip(".")
    return "0" if text == "-0" else text


def _xy(position):
    return _number(position.real) + " " + _number(position.imag)


def _arc(radius, end):
    r = _number(radius)
    return f"A{r} {r} 0 0 0 {_xy(end)}"


def _samples(line):
    """Flatten CLIP's spline, retaining every fitted point and diameter.

    Use the same interpolator as clipvec. Only curved intervals need extra
    vertices. Width and opacity are interpolated at exactly the same times.
    """
    values = np.asarray(line, dtype=np.float64)
    if (values.ndim != 2 or values.shape[1] != 4 or len(values) == 0
            or not np.isfinite(values).all() or np.any(values[:, 2] <= 0)
            or np.any(values[:, 3] < 0) or np.any(values[:, 3] > 1)):
        raise ValueError("invalid-ink")
    points = [Point(x, y, width=r, opacity=a) for x, y, r, a in values.tolist()]
    samples = Stroke(points).sample(4)
    result = []
    for i, (x, y, _, radius, opacity, _) in enumerate(samples):
        pos = complex(x, y)
        if i % 4:
            start = samples[i - i % 4]
            end = samples[i - i % 4 + 4]
            a, b = complex(*start[:2]), complex(*end[:2])
            if abs(pos - (a + (b - a) * (i % 4 / 4))) < 0.06:
                continue
        if result and pos == result[-1][0]:
            # A stationary pen leaves a round mark, not a zero-length tangent.
            if radius > result[-1][1]:
                result[-1] = (pos, radius, opacity)
        else:
            result.append((pos, radius, opacity))
    return result


def _side(points, directions):
    """Walk one edge. Use arcs outside bends and bounded intersections inside."""
    for i in range(1, len(points) - 1):
        p, radius, _ = points[i]
        before, after = directions[i - 1], directions[i]
        dot_cross = before.conjugate() * after
        scale = 1 + dot_cross.real
        if scale < 1e-9 or (dot_cross.imag < 0 and radius * (2 / scale - 1) > 0.01):
            yield "L" + _xy(p + 1j * before * radius)
            yield _arc(radius, p + 1j * after * radius)
        else:
            offset = 1j * (before + after) * (radius / scale)
            # Never project a sharp inner corner beyond an adjacent segment.
            if abs(offset) > 2 * radius or abs(offset - 1j * before * radius) > min(
                    abs(p - points[i - 1][0]), abs(p - points[i + 1][0])):
                offset = 0j
            yield "L" + _xy(p + offset)
    p, radius, _ = points[-1]
    normal = 1j * directions[-1] * radius
    yield "L" + _xy(p + normal)
    yield _arc(radius, p - normal)


def _path(line):
    points = _samples(line)
    p, radius, opacity = points[0]
    if len(points) == 1:
        outline = "M" + _xy(p + radius) + _arc(radius, p - radius) + _arc(radius, p + radius) + "Z"
    else:
        directions = []
        area = tone = 0.0
        for (a, r, u), (b, s, v) in zip(points, points[1:]):
            delta = b - a
            length = abs(delta)
            directions.append(delta / length)
            # SVG uses one opacity per path. Integrate linear radius and
            # opacity along the centre line, weighting by painted area.
            area += length * (r + s)
            tone += length * ((2 * r + s) * u + (r + 2 * s) * v) / 3
        opacity = tone / area
        outline = "".join(["M" + _xy(p + 1j * directions[0] * radius),
                           *_side(points, directions),
                           *_side(points[::-1], [-d for d in reversed(directions)]), "Z"])
    center = "M" + "L".join(_xy(pos) for pos, _, _ in points)
    return dict(d=outline, center=center, widths=[round(2 * r, 6) for _, r, _ in points],
                opacity=round(opacity, 6))


def _read_art(payload):
    if payload.is_symlink() or not payload.is_file() or payload.stat().st_size > 64 * 1024 * 1024:
        raise ValueError("invalid-image")
    with payload.open("rb") as stream:
        records = read_page(stream)
        try:
            width, height, _, _, _, art = next(records)
            # Validate all records and the production trailer. Only the first
            # (original art) record may contribute ink, never the dialogue.
            while True:
                try:
                    next(records)
                except StopIteration as end:
                    _, materials = end.value
                    break
        except (KeyError, TypeError, struct.error, OSError, StopIteration) as exc:
            raise ValueError("invalid-image") from exc
    if materials is not None and not np.array_equal((materials & 127) > 0, art[:, :, 3] > 0):
        raise ValueError("invalid-image")
    return width, height, art, materials


def write_ink(payload: Path, destination: Path):
    """Write a bounded UTF-8 document, leaving existing exports untouched."""
    width, height, art, materials = _read_art(Path(payload))
    lines, clean = editable_ink(art, materials)
    del art, materials, clean
    result = BytesIO()
    result.write(f'{{"width":{width},"height":{height},"paths":['.encode("ascii"))
    for i, line in enumerate(lines):
        chunk = json.dumps(_path(line), allow_nan=False, separators=(",", ":")).encode("utf-8")
        if result.tell() + int(i > 0) + len(chunk) + 2 > MAX_BYTES:
            raise ValueError("ink-too-complex")
        if i:
            result.write(b",")
        result.write(chunk)
    result.write(b"]}")
    if result.tell() > MAX_BYTES:
        raise ValueError("ink-too-complex")
    target = Path(destination)
    output = target.open("xb")
    try:
        with output:
            output.write(result.getbuffer())
        if target.stat().st_size != result.tell():
            raise ValueError("readback-failed")
    except BaseException:
        target.unlink(missing_ok=True)
        raise
    return dict(width=width, height=height, paths=len(lines), bytes=result.tell())
