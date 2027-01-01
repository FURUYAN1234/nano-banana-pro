"""Lossless PSD layers and the optional crop marks shared with CLIP and TIFF."""
from __future__ import annotations

import math
import struct
import zlib

import numpy as np
from PIL import Image


def checked_marks(options):
    marks = options.get("marks", [])
    width, height = options["width"], options["height"]
    if not isinstance(marks, list) or len(marks) > 64 or (marks and not options.get("frame")):
        raise ValueError("invalid-frame")
    for box in marks:
        if (not isinstance(box, list) or len(box) != 4 or not all(type(n) is int for n in box)
                or not 0 <= box[0] < box[2] <= width or not 0 <= box[1] < box[3] <= height):
            raise ValueError("invalid-frame")
    if options.get("tiffMarks") and not marks:
        raise ValueError("invalid-frame")
    return marks


def mark_layer(size, marks):
    width, height = size
    layer = np.zeros((height, width, 4), dtype=np.uint8)
    for x, y, right, bottom in marks:
        layer[y:bottom, x:right, 3] = 255
    return layer


def _bands(page, channel):
    for y in range(0, page.height, 96):
        part = page.crop((0, y, page.width, min(page.height, y + 96)))
        yield part.getchannel(channel).tobytes()


def _outline(line):
    """Return the variable-width outline in the source-density coordinate system."""
    from print_ink import _samples
    points = _samples(line)
    if len(points) == 1:
        p, r, _ = points[0]
        return [p + r * complex(math.cos(i*math.pi/8), math.sin(i*math.pi/8)) for i in range(16)]
    tangents = [(b[0]-a[0]) / abs(b[0]-a[0]) for a, b in zip(points, points[1:])]
    def edge(samples, directions):
        result = []
        p, r, _ = samples[0]
        result.append(p + 1j * directions[0] * r)
        for (p, r, _), a, b in zip(samples[1:-1], directions, directions[1:]):
            # Bound acute mitres so a reversal cannot shoot across the canvas.
            normal = (a+b) / max(.5, 1+(a.conjugate()*b).real)
            result.append(p + 1j * normal * r)
        p, r, _ = samples[-1]
        for i in range(8):
            angle = i*math.pi/8
            result.append(p + directions[-1] * r * complex(math.sin(angle), math.cos(angle)))
        return result
    return edge(points, tangents) + edge(points[::-1], [-d for d in reversed(tangents)])


def _ink_mask(size, fitted):
    """PSD vector mask with editable closed paths and a transparent pixel fallback."""
    from PIL import ImageDraw
    lines, sw, sh = fitted
    w, h = size
    alpha = Image.new("L", size, 0)
    draw = ImageDraw.Draw(alpha)
    # Version 3, enabled, even-odd fill record, initially empty.
    data = bytearray(struct.pack(">IIH24xH24x", 3, 0, 6, 8))
    for line in lines:
        # A subpath has a 16-bit knot count. Overlap the end of long segments.
        for start in range(0, max(1, len(line)-1), 8000):
            points = _outline(line[start:start+8001])
            draw.polygon([(p.real*w/sw, p.imag*h/sh) for p in points], fill=255)
            data.extend(struct.pack(">4H18x", 0, len(points), 1, 2))  # union, non-zero
            for p in points:
                y, x = round(p.imag/sh * (1 << 24)), round(p.real/sw * (1 << 24))
                data.extend(struct.pack(">H6i", 2, y, x, y, x, y, x))
    return alpha, struct.pack(">4s4sI", b"8BIM", b"vmsk", len(data)) + data


def _record(fp, size, channels, label, hidden, mask=b""):
    # The channel lengths are filled in after streaming the ZIP data.
    fp.write(struct.pack(">4iH", 0, 0, size[1], size[0], len(channels)))
    offsets = []
    for channel in channels:
        offsets.append(fp.tell() + 2)
        fp.write(struct.pack(">hI", channel, 0))
    fp.write(struct.pack(">4s4s4B", b"8BIM", b"norm", 255, 0, 2 if hidden else 0, 0))
    name = b"Fine ink" if mask else b"Crop marks" if hidden else b"Artwork"
    pascal = bytes([len(name)]) + name + bytes(-(len(name) + 1) % 4)
    unicode_name = struct.pack(">I", len(label)) + label.encode("utf-16be")
    extra = bytes(8) + pascal + struct.pack(">4s4sI", b"8BIM", b"luni", len(unicode_name)) + unicode_name + mask
    fp.write(struct.pack(">I", len(extra)) + extra)
    return offsets


def _set_length(fp, offset, length):
    end = fp.tell()
    fp.seek(offset)
    fp.write(struct.pack(">I", length))
    fp.seek(end)


def _channel(fp, offset, samples):
    start = fp.tell()
    fp.write(b"\x00\x02")
    compressor = zlib.compressobj(4)
    for data in samples:
        fp.write(compressor.compress(data))
    fp.write(compressor.flush())
    _set_length(fp, offset, fp.tell() - start)


def layered_psd(page, path, dpi, marks, fitted, owners=None):
    # Bitmap PSD does not support layers. Preserve the binary values exactly
    # as 0 and 255 in 8-bit grayscale. The flat option keeps bitmap depth.
    if page.mode == "1":
        page = page.convert("L")
    channels = 3 if page.mode == "RGB" else 1
    w, h = page.size
    header = struct.pack(">4sH6xHIIHHI", b"8BPS", 1, channels, h, w, 8, channels, 0)
    rule = struct.pack(">IHHIHH", dpi << 16, 1, 1, dpi << 16, 1, 1)
    resource = struct.pack(">4sH2xI", b"8BIM", 1005, len(rule)) + rule
    alpha = Image.new("L", (w, h), 0)
    for box in marks:
        alpha.paste(255, tuple(box))
    with path.open("wb") as fp:
        fp.write(header + struct.pack(">I", len(resource)) + resource)
        section = fp.tell()
        panels=[] if owners is None else sorted(map(int,np.unique(owners)))
        fp.write(struct.pack(">IIh", 0, 0, 1 + 3*len(panels) + bool(marks) + bool(fitted[0])))
        art = _record(fp, page.size, range(channels), "原稿", bool(panels))
        sections=[]
        if panels:
            from panel_folders import _name
            def divider(kind,label):
                key=struct.pack(">4s4sII",b"8BIM",b"lsct",4,kind)
                return _record(fp,(0,0),[-1,*range(channels)],label,False,key)
            for i in panels:
                start=divider(3,"</Layer group>")
                offsets=_record(fp,page.size,[-1,*range(channels)],"原稿",False)
                end=divider(2,_name(i))
                sections.append((start,offsets,end,i))
        if fitted[0]:
            proxy, mask = _ink_mask(page.size, fitted)
            pen = _record(fp, page.size, [-1, *range(channels)], "高精細ペン線", True, mask)
            del mask
        if marks:
            ink = _record(fp, page.size, [-1, *range(channels)], "トンボ", True)
        for ch, offset in enumerate(art):
            _channel(fp, offset, _bands(page, ch))
        for start,offsets,end,i in sections:
            for offset in start:
                _set_length(fp,offset,2)
                fp.write(bytes(2))
            _channel(fp,offsets[0],(((owners[y:y+96]==i).astype("uint8")*255).tobytes()
                                     for y in range(0,h,96)))
            for ch,offset in enumerate(offsets[1:]):
                _channel(fp,offset,(np.where(owners[y:y+96]==i,
                    np.frombuffer(band,dtype=np.uint8).reshape(-1,w),0).astype("uint8").tobytes()
                    for y,band in zip(range(0,h,96),_bands(page,ch),strict=True)))
            for offset in end:
                _set_length(fp,offset,2)
                fp.write(bytes(2))
        for offsets, pixels in ([(pen, proxy)] if fitted[0] else []) + ([(ink, alpha)] if marks else []):
            _channel(fp, offsets[0], _bands(pixels, 0))
            for offset in offsets[1:]:
                _channel(fp, offset, (bytes(w * min(96, h - y)) for y in range(0, h, 96)))
        if fp.tell() % 2:
            fp.write(b"\0")
        _set_length(fp, section + 4, fp.tell() - section - 8)
        fp.write(bytes(4))  # no global mask
        _set_length(fp, section, fp.tell() - section - 4)
        fp.write(bytes(2))  # flattened preview, original pixels, hidden marks
        for ch in range(channels):
            for band in _bands(page, ch):
                fp.write(band)
    with Image.open(path, formats=("PSD",)) as check:
        if check.size != page.size or check.mode != page.mode:
            raise ValueError("print-psd-header")
        check.load()
        for ch in range(channels):
            if any(a != b for a, b in zip(_bands(check, ch), _bands(page, ch), strict=True)):
                raise ValueError("print-psd-pixels")
