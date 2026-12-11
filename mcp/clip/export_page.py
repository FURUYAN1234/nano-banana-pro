"""Build a CLIP STUDIO document from the manga app's separated page."""
import hashlib
import io
import json
import struct
import sys
import zlib
from pathlib import Path

import numpy as np
from PIL import Image, __version__ as pillow_version
from packaging.version import Version
from scipy import ndimage

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE / "clipvec")]

from clip_strokes import split_ink
from clipvec.document import ClipDocument
from clipvec.raster import layer_render
from clipvec.vector import Point, Stroke


def read_page(stream):
    size, = struct.unpack("<I", stream.read(4))
    if not 0 < size <= 32_768:
        raise ValueError("invalid-image")
    manifest = json.loads(stream.read(size))
    width, height = manifest["width"], manifest["height"]
    if (not all(type(n) is int and 0 < n <= 8192 for n in (width, height))
            or width * height > 16_000_000):
        raise ValueError("invalid-image")
    records = manifest["records"]
    if not 1 <= len(records) <= 65:
        raise ValueError("invalid-image")
    pixels = 0
    for i, record in enumerate(records):
        name, left, top, length = (record[k] for k in ("name", "left", "top", "bytes"))
        if (not isinstance(name, str) or not 0 < len(name) <= 80 or any(ord(c) < 32 for c in name)
                or not all(type(n) is int for n in (left, top, length))
                or min(left, top) < 0 or not 0 < length <= 64 * 1024 * 1024):
            raise ValueError("invalid-image")
        data = stream.read(length)
        if len(data) != length:
            raise ValueError("invalid-image")
        with Image.open(io.BytesIO(data), formats=("PNG",)) as image:
            w, h = image.size
            pixels += w * h
            if (left + w > width or top + h > height or pixels > 24_000_000
                    or (i == 0 and (left, top, w, h) != (0, 0, width, height))):
                raise ValueError("invalid-image")
            rgba = np.asarray(image.convert("RGBA"))
        yield width, height, name, left, top, rgba
    material_size = manifest.get("materialBytes", 0)
    if type(material_size) is not int or not 0 <= material_size <= width*height*2 + 65536:
        raise ValueError("invalid-image")
    materials = None
    if material_size:
        encoded = stream.read(material_size)
        if len(encoded) != material_size:
            raise ValueError("invalid-image")
        with Image.open(io.BytesIO(encoded), formats=("PNG",)) as image:
            if image.size != (width, height) or image.mode != "L":
                raise ValueError("invalid-image")
            materials = np.asarray(image)
            if np.any((materials & 127) > 12):
                raise ValueError("invalid-image")
    size = manifest["productionBytes"]
    if type(size) is not int or not 0 <= size <= 2_000_000:
        raise ValueError("invalid-image")
    production = stream.read(size)
    if len(production) != size or stream.read(1):
        raise ValueError("invalid-image")
    if production:
        json.loads(production)
    return production, materials


METADATA_NAME = "制作情報（FURU・非表示）"
METADATA_MAGIC = b"FURUMANGA1"


def embed_production(document, payload, shape, below):
    compressed = zlib.compress(payload)
    raw = METADATA_MAGIC + struct.pack("<I", len(compressed)) + hashlib.sha256(payload).digest() + compressed
    height, width = shape[:2]
    rows = (len(raw) + width * 3 - 1) // (width * 3)
    if rows > height:
        raise ValueError("metadata-too-large")
    rgb = np.zeros((rows, width, 3), dtype=np.uint8)
    rgb.reshape(-1)[:len(raw)] = np.frombuffer(raw, dtype=np.uint8)
    rgba = np.zeros(shape, dtype=np.uint8)
    rgba[:rows, :, :3] = rgb
    rgba[:rows, :, 3] = 255
    layer = document.add_raster_layer(METADATA_NAME, rgba, below=below)
    document.set_layer_props(layer, visible=False)


def read_production(document):
    for _, layer, _ in document.layer_tree():
        if layer["LayerName"] != METADATA_NAME:
            continue
        pixels = layer_render(document.clip, document.db, layer["MainId"])
        rgb = np.ascontiguousarray(pixels[:, :, :3]).reshape(-1)
        header = len(METADATA_MAGIC) + 4 + 32
        if rgb[:len(METADATA_MAGIC)].tobytes() != METADATA_MAGIC:
            raise ValueError("readback-failed")
        length, = struct.unpack("<I", rgb[len(METADATA_MAGIC):len(METADATA_MAGIC) + 4].tobytes())
        if not 0 < length <= min(2_010_000, len(rgb) - header):
            raise ValueError("readback-failed")
        decoder = zlib.decompressobj()
        payload = decoder.decompress(rgb[header:header + length].tobytes(), 2_000_001)
        if (len(payload) > 2_000_000 or not decoder.eof
                or hashlib.sha256(payload).digest() != rgb[header - 32:header].tobytes()):
            raise ValueError("readback-failed")
        return payload
    return b""


def export_page(source, destination):
    with source.open("rb") as stream:
        records = read_page(stream)
        width, height, name, _, _, art = next(records)
        document = ClipDocument.new(width, height)
        # Use the template's vector layer for the actual editable ink; insert
        # balloons below it, then move a new pen layer below the balloons.
        empty = document.vector_layers()[0].layer_id
        below = empty
        expected_layers = []
        while True:
            try:
                _, _, layer_name, x, y, pixels = next(records)
            except StopIteration as end:
                production, materials = end.value
                break
            h, w = pixels.shape[:2]
            canvas = np.zeros_like(art)
            canvas[y:y+h, x:x+w] = pixels
            below = document.add_raster_layer(layer_name, canvas, below=below)
            expected_layers.append(layer_name)
        original = document.add_raster_layer(name, art, below=below)
        if materials is not None:
            owners = materials & 127
            if not np.array_equal(owners > 0, art[:, :, 3] > 0):
                raise ValueError("invalid-image")
            labels = ("用紙", "主線", "黒ベタ", "網点トーン", "ハッチング", "濃淡トーン",
                      "保留・細部", "基本色", "1影", "2影", "ハイライト", "色トレス線", "影の境界線")
            parent = original
            for index in range(len(labels)-1, -1, -1):
                selection = materials >= 128 if index == 12 else owners == index + 1
                if not selection.any():
                    continue
                canvas = np.zeros_like(art)
                canvas[selection] = (62, 110, 245, 255) if index == 12 else art[selection]
                label = "分解｜" + labels[index]
                parent = document.add_raster_layer(label, canvas, below=parent)
                document.set_layer_props(parent, visible=False)
                expected_layers.append(label)
            del owners, materials
        gray = np.asarray(Image.fromarray(art).convert("L"), dtype=np.int16)
        alpha = np.minimum(np.clip((192 - gray) * 3, 0, 255).astype(np.uint8), art[:, :, 3])
        lines, residual = split_ink(alpha)
        represented = (alpha >= 64) & (residual == 0)
        clean = art.copy()
        if represented.any():
            # Keep every unconverted pixel, including broad ink and lettering
            # outside balloons. Fill underneath only the lines made editable.
            y, x = ndimage.distance_transform_edt(represented, return_distances=False, return_indices=True)
            clean[represented] = art[y[represented], x[represented]]
        raster = document.add_raster_layer("編集用の下絵（抽出した線を除去）", clean, below=original)
        document.set_layer_props(raster, visible=False)
        vector = document.add_vector_layer("編集用のペン線（ベクター）", above=raster)
        document.set_layer_props(vector, visible=False)
        document.remove_layer(empty)
        brush = document.default_brush_id()
        strokes = []
        for line in lines:
            radii = line[:, 2] + 0.45
            radius = float(max(radii))
            points = [Point(float(x), float(y), width=float(r / radius), opacity=float(opacity))
                      for (x, y, _, opacity), r in zip(line, radii)]
            strokes.append(Stroke(points, color=(0, 0, 0), radius=radius, brush_id=brush))
        document.set_strokes(vector, strokes)
        document.con.execute("update BrushStyle set AntiAlias=?", (1,))
        if production:
            embed_production(document, production, art.shape, below=raster)
        document.save(str(destination))
        with_readback = ClipDocument.load(str(destination))
        actual_names = {layer["LayerName"] for _, layer, _ in with_readback.layer_tree()}
        if (with_readback.canvas["width"], with_readback.canvas["height"]) != (width, height):
            raise ValueError("readback-failed")
        if not set(expected_layers).issubset(actual_names) or len(with_readback.vector_layers()[0].strokes) != len(strokes):
            raise ValueError("readback-failed")
        if read_production(with_readback) != production:
            raise ValueError("readback-failed")
        print(len(strokes))


if __name__ == "__main__":
    if sys.argv[1:] == ["--probe"]:
        if Version(pillow_version) < Version("12.3.0"):
            raise SystemExit("CLIP export requires Pillow 12.3.0 or newer.")
        print("ready")
    else:
        try:
            export_page(Path(sys.argv[1]), Path(sys.argv[2]))
        except (ValueError, KeyError, TypeError, OSError, struct.error, Image.DecompressionBombError) as error:
            allowed = {"ink-too-complex", "invalid-image", "readback-failed"}
            print(str(error) if str(error) in allowed else "invalid-image", file=sys.stderr)
            sys.exit(2)
