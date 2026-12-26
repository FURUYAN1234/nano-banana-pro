"""Lossless PSD layers and the optional crop marks shared with CLIP and TIFF."""
from __future__ import annotations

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


def _record(fp, size, channels, label, hidden):
    # The channel lengths are filled in after streaming the ZIP data.
    fp.write(struct.pack(">4iH", 0, 0, size[1], size[0], len(channels)))
    offsets = []
    for channel in channels:
        offsets.append(fp.tell() + 2)
        fp.write(struct.pack(">hI", channel, 0))
    fp.write(struct.pack(">4s4s4B", b"8BIM", b"norm", 255, 0, 2 if hidden else 0, 0))
    name = b"Crop marks" if hidden else b"Artwork"
    pascal = bytes([len(name)]) + name + bytes(-(len(name) + 1) % 4)
    unicode_name = struct.pack(">I", len(label)) + label.encode("utf-16be")
    extra = bytes(8) + pascal + struct.pack(">4s4sI", b"8BIM", b"luni", len(unicode_name)) + unicode_name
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


def layered_psd(page, path, dpi, marks):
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
        fp.write(struct.pack(">IIh", 0, 0, 2))
        art = _record(fp, page.size, range(channels), "原稿", False)
        ink = _record(fp, page.size, [-1, *range(channels)], "トンボ", True)
        for ch, offset in enumerate(art):
            _channel(fp, offset, _bands(page, ch))
        _channel(fp, ink[0], _bands(alpha, 0))
        for offset in ink[1:]:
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
