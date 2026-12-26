"""Native editable CLIP text and the matching transparent print overlay.

Only installed local font families are accepted. The client never supplies a
file name. CLIP stores the localized family and the PostScript face name.
"""
from __future__ import annotations

import functools
import os
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from clipvec import raster
from clipvec.document import new_external_id


def _font_names(path):
    """Read only the SFNT name tables, including individual faces in TTCs."""
    with path.open("rb") as f:
        header = f.read(12)
        offsets = (0,)
        if header[:4] == b"ttcf":
            count, = struct.unpack_from(">I", header, 8)
            if count > 256:
                return
            offsets = struct.unpack(f">{count}I", f.read(count * 4))
        for index, offset in enumerate(offsets):
            f.seek(offset)
            count, = struct.unpack_from(">H", f.read(12), 4)
            if count > 256:
                continue
            tables = struct.iter_unpack(">4sIII", f.read(count * 16))
            name = next((t for t in tables if t[0] == b"name"), None)
            if not name or name[3] > 2_000_000:
                continue
            f.seek(name[2])
            data = f.read(name[3])
            _, records, start = struct.unpack_from(">HHH", data)
            names = {}
            for i in range(records):
                platform, _, lang, tag, n, pos = struct.unpack_from(">6H", data, 6 + 12*i)
                if platform == 3 and tag in (1, 2, 6) and lang in (0x409, 0x411):
                    names[lang, tag] = data[start+pos:start+pos+n].decode("utf-16-be").strip()
            family = names.get((0x411, 1)) or names.get((0x409, 1))
            ps = names.get((0x409, 6)) or names.get((0x411, 6))
            style = names.get((0x409, 2), "").lower()
            if family and ps and not family.startswith("@") and max(len(family), len(ps)) < 256:
                yield family, ps, index, style in ("regular", "normal", "book", "roman")


@functools.lru_cache(maxsize=1)
def _fonts():
    fonts = {}
    roots = [Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"]
    if os.environ.get("LOCALAPPDATA"):
        roots.append(Path(os.environ["LOCALAPPDATA"]) / "Microsoft/Windows/Fonts")
    for root in roots:
        if not root.is_dir():
            continue
        for path in sorted(root.iterdir()):
            if path.suffix.lower() not in (".otf", ".ttf", ".ttc", ".otc"):
                continue
            try:
                for family, ps, index, regular in _font_names(path):
                    if regular or family not in fonts:
                        fonts[family] = path, index, ps
            except (OSError, UnicodeError, struct.error):
                continue
    return fonts


def list_fonts():
    """Return Windows family names, preferring each font's Japanese name."""
    return sorted(_fonts(), key=str.casefold)


def _layout(spec):
    text, family, size = spec.get("text"), spec.get("font"), spec.get("size")
    vertical = spec.get("vertical")
    width, height = spec.get("width"), spec.get("height")
    if (not isinstance(text, str) or not text.strip() or len(text) > 4096
            or type(vertical) is not bool or type(spec.get("visible", True)) is not bool
            or type(size) not in (int, float) or not 1 <= size <= 2048
            or any(type(n) is not int or not 0 < n <= 32768 for n in (width, height))
            or width * height > 16_000_000):
        raise ValueError("invalid-text")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    if any(ord(c) < 32 and c != "\n" or 0xD800 <= ord(c) <= 0xDFFF for c in text):
        raise ValueError("invalid-text")
    if not isinstance(family, str) or family not in _fonts():
        raise ValueError("font-unavailable")
    path, index, ps = _fonts()[family]
    try:
        font = ImageFont.truetype(str(path), size=size, index=index)
    except (OSError, ValueError) as error:
        raise ValueError("font-unavailable") from error
    lines = text.split("\n")
    pitch = 1.2 * size
    advance = [len(s) * size if vertical else font.getlength(s) for s in lines]
    across = size + pitch * (len(lines) - 1)
    w, h = (across, max(advance)) if vertical else (max(advance), across)
    if round(w) > width or round(h) > height:
        raise ValueError("text-overflow")

    # Fail before export if FreeType would print a .notdef square for a character.
    missing = font.getmask("\U0010ffff")
    for c in set(text):
        if not c.isspace():
            mask = font.getmask(c)
            if not mask.getbbox() or (mask.size == missing.size and bytes(mask) == bytes(missing)):
                raise ValueError("font-missing-glyph")
    image = Image.new("RGBA", (width, height))
    draw = ImageDraw.Draw(image)
    first_line_y = None
    for i, line in enumerate(lines):
        offset = (i - (len(lines) - 1) / 2) * pitch
        if vertical:
            x = width / 2 - offset
            y = (height - advance[i] + size) / 2
            for j, char in enumerate(line):
                if char.isspace():
                    continue
                left, top, right, bottom = font.getbbox(char)
                glyph = Image.new("L", (right - left, bottom - top))
                ImageDraw.Draw(glyph).text((-left, -top), char, font=font, fill=255)
                dx = dy = 0
                if char in "「」『』（）〔〕［］【】〈〉《》｛｝()[]—―…‥ー〜～":
                    glyph = glyph.transpose(Image.Transpose.ROTATE_270)
                if char in "、。，．":
                    dx, dy = size * .27, -size * .27
                elif char in "ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ":
                    dx, dy = size * .08, -size * .08
                px = round(x + dx - glyph.width / 2)
                py = round(y + size*j + dy - glyph.height / 2)
                image.paste((0, 0, 0, 255), (px, py, px + glyph.width, py + glyph.height), glyph)
        elif line:
            left, top, right, bottom = font.getbbox(line)
            line_y = (height - top - bottom) / 2 + offset
            if first_line_y is None:
                first_line_y = round(line_y - i * pitch)
            draw.text(((width - left - right) / 2, line_y),
                      line, font=font, fill=(0, 0, 0, 255))
    if image.getbbox() is None:
        raise ValueError("invalid-text")
    return image, text, ps, first_line_y


def render_text(spec):
    """An RGBA image the size of the given box. Position and visibility belong to its caller."""
    return _layout(spec)[0]


def _fields(spec, text, ps, bounds, glyph_id):
    """Write the little-endian TLV stream and its parallel V01 defaults.

    The first group describes style runs. Each range uses UTF-16 code units
    even though the actual text and face names in the layer are UTF-8.
    """
    def pack(fmt, *values):
        return struct.pack("<" + fmt, *values)

    def tlv(tag, payload):
        return pack("II", tag, len(payload)) + payload

    n = len(text.encode("utf-16-le")) // 2
    family, postscript = spec["font"].encode(), ps.encode()
    primary, extra = bytearray(), bytearray()
    runs = {
        11: pack("HIIII", 0, 0, 0, 0, 0),  # preserve the face's own weight
        26: pack("dd", 100, 100), 17: None, 12: pack("H", 2),  # center each line
        13: pack("Hdd", 1, 0, 120), 14: pack("d", 0),
        27: None, 28: None, 29: pack("H", 1), 65: pack("H", 1),
        30: pack("I", 0), 15: None, 19: None, 16: None, 20: None,
        18: pack("H", 0), 21: None, 22: None,
    }
    for tag, payload in runs.items():
        if payload is None:
            primary += tlv(tag, b"")
            extra += tlv(tag, b"")
        else:
            # The font run includes its range in the recorded length.
            length = len(payload) + (8 if tag == 11 else 0)
            primary += tlv(tag, pack("IIII", 1, 0, n, length) + payload)
            default = pack("HIII", 0, 1, 0, 0) if tag == 11 else pack("I", 1)
            extra += tlv(tag, pack("II", 1, len(default)) + default)

    x, y, w, h = bounds
    dx, dy = w - 1, h - 1
    vert = spec["vertical"]
    x0 = -dx * 100 + 100 if vert else 0
    y0 = 0
    x1, y1 = x0 + dx * 100, y0 + dy * 100
    pairs = {
        31: family, 32: round(spec["size"] * 100), 33: 16 if vert else 0,
        34: pack("III", 0, 0, 0), 35: 2, 37: 0, 44: 1000, 38: 2, 43: 50,
        39: pack("II", n, 0), 40: b"", 41: b"",
        42: pack("iiii", x, y, x + dx, y + dy), 45: 0, 46: 0,
        47: pack("HIIH", 5, len(family)+8, 0, len(family)) + family,
        48: 1, 53: 0, 55: 0, 52: 1,
        54: pack("5i", 0, 0, 0, 0, -1), 56: pack("6i", 0, 1000, 0, -1, -1, -1),
        49: 1003, 50: glyph_id, 51: 0,
        57: pack("HH", 1, len(family)) + family + pack("H", len(postscript)) + postscript,
        58: 1800, 59: 900, 60: 900, 61: 0, 62: 0, 63: pack("ii", dx, dy),
        64: pack("8i", x0, y0, x1, y0, x1, y1, x0, y1),
        66: 0, 67: 1000, 68: 0, 69: 0, 70: pack("Q", 0),
        71: pack("Q", 0x807640), 72: pack("II", 0, 3), 73: 1, 74: 0,
    }
    for tag, payload in pairs.items():
        data = pack("I", payload) if isinstance(payload, int) else payload
        primary += tlv(tag, data)
        extra += tlv(tag, b"" if tag == 57 else data)
    return bytes(primary), pack("I", len(extra)) + extra


def _ensure_columns(doc):
    # The empty vector document already carries the ParamScheme for text.
    # CLIP materializes unused Layer columns only when creating the first object.
    columns = set(doc._cols("Layer"))
    for name in ("MaterialContentType", "DrawToRenderMipmapType", "MoveOffsetAndExpandType",
                 "TextLayerType", "TextLayerString", "TextLayerAttributes", "TextLayerStringArray",
                 "TextLayerAttributesArray", "TextLayerAddAttributesV01", "TextLayerAttributesVersion",
                 "TextLayerVersion", "TextLayerNameAutoChangeEnabled"):
        if name not in columns:
            blob = name in {"TextLayerString", "TextLayerAttributes", "TextLayerStringArray",
                            "TextLayerAttributesArray", "TextLayerAddAttributesV01"}
            doc.con.execute(f"alter table Layer add column {name} {'BLOB' if blob else 'INTEGER'}")
    if not doc.con.execute("select 1 from ParamScheme where TableName='Layer' "
                           "and LabelName='TextLayerNameAutoChangeEnabled'").fetchone():
        doc.con.execute("insert into ParamScheme (TableName, LabelName, DataType, Flag, "
                        "OwnerType, LockType, LockSpecified, LinkTable) "
                        "values ('Layer', 'TextLayerNameAutoChangeEnabled', 1, 0, 0, 0, 0, '')")


class _TextPixels:
    """A tiled read view for clipvec.raster.encode_offscreen. Only the ink is allocated."""

    def __init__(self, width, height, x, y, pixels):
        self.shape = (height, width, 4)
        self.x, self.y = x, y
        self.pixels = pixels

    def __getitem__(self, key):
        ys, xs = key
        x, y = max(xs.start, self.x), max(ys.start, self.y)
        r = min(xs.stop, self.x + self.pixels.shape[1])
        b = min(ys.stop, self.y + self.pixels.shape[0])
        if x >= r or y >= b:
            return self.pixels[:0, :0]
        result = np.zeros((b - ys.start, r - xs.start, 4), dtype=np.uint8)
        result[y-ys.start:, x-xs.start:] = self.pixels[y-self.y:b-self.y, x-self.x:r-self.x]
        return result

    def half(self):
        h, w = self.shape[:2]
        x, y = self.x, self.y
        alpha = Image.fromarray(self.pixels[:, :, 3])
        pad = Image.new("L", (alpha.width + x % 2, alpha.height + y % 2))
        pad.paste(alpha, (x % 2, y % 2))
        small = pad.reduce(2)
        pixels = np.zeros((small.height, small.width, 4), np.uint8)
        pixels[:, :, 3] = np.asarray(small)
        return _TextPixels((w+1)//2, (h+1)//2, x//2, y//2, pixels)


def _cache(doc, layer_id, ink, *, text_object=True):
    """Populate each zoom level, the layer thumbnail and the editable object's own bitmap."""
    def fill(offscreen_id, image):
        attr, body = raster.encode_offscreen(image)
        ext, = doc.con.execute("select BlockData from Offscreen where MainId=?", (offscreen_id,)).fetchone()
        doc._add_external(ext, body)
        doc.con.execute("update Offscreen set Attribute=? where MainId=?", (attr, offscreen_id))

    level = ink
    for i, (offscreen_id,) in enumerate(doc.con.execute(
            "select Offscreen from MipmapInfo where LayerId=? order by ThisScale desc", (layer_id,))):
        if i:
            level = level.half()
        fill(offscreen_id, level)
    thumb, = doc.con.execute("select ThumbnailOffscreen from LayerThumbnail where LayerId=?",
                             (layer_id,)).fetchone()
    level = ink
    while max(level.shape[:2]) > 512:
        level = level.half()
    x = (512 - level.shape[1]) // 2 + level.x
    y = (512 - level.shape[0]) // 2 + level.y
    fill(thumb, _TextPixels(512, 512, x, y, level.pixels))

    if not text_object:
        return
    glyph_id = doc._alloc("Offscreen")
    canvas_id, = doc.con.execute("select CanvasId from Layer where MainId=?", (layer_id,)).fetchone()
    doc._insert("Offscreen", dict(MainId=glyph_id, CanvasId=canvas_id, LayerId=layer_id,
                                  BlockData=new_external_id()))
    fill(glyph_id, ink.pixels)
    return glyph_id


def add_native_text(doc, spec, *, below=None):
    """Insert an editable text object while the document's blank vector base is present."""
    width, height = int(doc.canvas["width"]), int(doc.canvas["height"])
    x, y = spec.get("left"), spec.get("top")
    if not all(type(v) is int and v >= 0 for v in (x, y)):
        raise ValueError("invalid-text")
    image, text, ps, first_line_y = _layout(spec)
    if x + image.width > width or y + image.height > height:
        raise ValueError("invalid-text")
    box = image.getbbox()
    if first_line_y is not None:
        # CSP's horizontal text origin includes the top bearing of the first
        # line. Cropping it away shifts text down when the user begins editing.
        box = (box[0], max(-y, min(first_line_y, box[1])), box[2], box[3])
    x, y = x + box[0], y + box[1]
    ink = np.asarray(image.crop(box))
    h, w = ink.shape[:2]
    tree = list(doc.layer_tree())
    if below is None:
        below = next(row["MainId"] for _, row, _ in tree if not row["LayerFolder"])
    if below not in {row["MainId"] for _, row, _ in tree}:
        raise ValueError("invalid-layer")
    _ensure_columns(doc)
    # Clone the document's own blank layer for the exact mipmap/thumbnail schema.
    # Its linked list runs from bottom to top. Swap with 'below' after insertion.
    con = doc.con
    layer = doc.add_vector_layer(text.replace("\n", " ")[:80], above=below)
    doc._dirty_layers.discard(layer)
    doc._layers.pop(layer)
    nxt, = con.execute("select LayerNextIndex from Layer where MainId=?", (layer,)).fetchone()
    con.execute("update Layer set LayerNextIndex=? where LayerNextIndex=?", (layer, below))
    con.execute("update Layer set LayerFirstChildIndex=? where LayerFirstChildIndex=?", (layer, below))
    con.execute("update Layer set LayerNextIndex=? where MainId=?", (nxt, below))
    con.execute("update Layer set LayerNextIndex=? where MainId=?", (below, layer))
    glyph_id = _cache(doc, layer, _TextPixels(width, height, x, y, ink))
    attrs, extra = _fields(spec, text, ps, (x, y, w, h), glyph_id)
    con.execute("""
        update Layer set LayerType=0, LayerVisibility=?, LayerOpacity=256, LayerSelect=0,
        VectorNormalStrokeIndex=NULL, VectorNormalFillIndex=NULL, VectorNormalBalloonIndex=NULL,
        VectorNormalType=NULL, MixSubColorForEveryPlot=NULL, DrawToRenderOffscreenType=40,
        DrawToRenderMipmapType=40, MoveOffsetAndExpandType=50, MaterialContentType=110,
        TextLayerType=0, TextLayerString=?, TextLayerAttributes=?, TextLayerAddAttributesV01=?,
        TextLayerAttributesVersion=1, TextLayerNameAutoChangeEnabled=1 where MainId=?
    """, (int(spec.get("visible", True)), text.encode(), attrs, extra, layer))
    for (parent,) in con.execute("select MainId from Layer where LayerFolder<>0").fetchall():
        doc._invalidate_render_cache(parent)
    return layer
