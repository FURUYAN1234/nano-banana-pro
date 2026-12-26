"""Write native CLIP manuscript guides and a linked EX book in a fresh directory.

The book owns no pictures. CanvasNode is a linked list of physical files, whereas
ComicPageIndex counts logical pages, including both sides of a spread.
"""
from __future__ import annotations

import math
import sqlite3
import struct
from contextlib import closing
from io import BytesIO
from pathlib import Path

from PIL import Image


def _positive(value, name):
    if type(value) not in (int, float) or not math.isfinite(value) or value <= 0:
        raise ValueError(f"Invalid {name}")
    return value


def _layout(options, index):
    binding = options.get("binding", "right")
    start = options.get("start", "left")
    if binding not in ("left", "right") or start not in ("left", "right"):
        raise ValueError("Invalid book binding or starting side")
    if type(index) is not int or index < 0:
        raise ValueError("Invalid logical page index")
    return binding == "right", (start == "left") != bool(index % 2)


def _frame_values(frame, width, height, dpi, spread):
    """Native crop values are in mm for ONE page, including on spreads."""
    if type(width) is not int or type(height) is not int or width <= 0 or height <= 0:
        raise ValueError("Invalid page dimensions")
    if type(spread) is not bool:
        raise ValueError("Invalid spread flag")
    _positive(dpi, "dpi")
    if frame is None:
        return {}
    if not isinstance(frame, dict):
        raise ValueError("Invalid crop frame")
    tw, th, iw, ih = (
        _positive(frame.get(k), k)
        for k in ("trimWidth", "trimHeight", "innerWidth", "innerHeight")
    )
    bleed = frame.get("bleed")
    if type(bleed) not in (float, int) or not math.isfinite(bleed) or bleed < 0:
        raise ValueError("Invalid bleed")
    # Up to half a pixel is lost when the parent rounds the paper dimensions.
    if (iw > tw or ih > th
            or (tw + 2 * bleed) * dpi / 25.4 > width / (2 if spread else 1) + 0.5
            or (th + 2 * bleed) * dpi / 25.4 > height + 0.5):
        raise ValueError("Crop frame does not fit on the page")
    values = {"Width": float(tw), "Height": float(th), "InnerWidth": float(iw),
              "InnerHeight": float(ih), "Ditch": float(bleed)}
    offset = frame.get("innerOffsetY", 0)
    if type(offset) not in (int, float) or not math.isfinite(offset) or abs(offset) * 2 > th - ih:
        raise ValueError("Invalid inner frame offset")
    values["InnerOffsetY"] = float(offset)
    if frame.get("safe"):
        safe = frame["safe"]
        for field, name in (("Left","outer"), ("Right","spine"), ("Top","top"), ("Bottom","bottom")):
            values["SafeMargin"+field] = float(_positive(safe[name], "safe margin"))
        if safe["outer"] + safe["spine"] >= tw or safe["top"] + safe["bottom"] >= th:
            raise ValueError("Invalid safe margins")
    return values


def canvas_color(options):
    color = options.get("color", "rgb")
    if color not in ("rgb", "gray", "mono", "halftone"):
        raise ValueError("Invalid print color")
    return {"CanvasDefaultChannelOrder": 33 if color == "rgb" else 17,
            "CanvasDefaultColorTypeIndex": {"rgb": 0, "gray": 1, "mono": 2, "halftone": 2}[color]}


def _crop_flag(crop, spread, left_page):
    return (4096 if "SafeMarginLeft" in crop else 0) | (3 if spread else 2 if left_page else 4)


def _sql_type(value):
    return {float: "REAL", int: "INTEGER", str: "TEXT"}[type(value)]


def set_page_frame(db, width, height, dpi, frame, spread, options=None):
    """Set native Canvas properties before the page writer saves its CLIP.

    Keep the raster canvas in pixels. CropFrameUnitKind is independent of
    CanvasUnit. EX stores the trim box, inner box and bleed in millimetres.
    """
    options = options or {}
    index = options.get("pageIndex", 0)
    right, left_page = _layout(options, index)
    crop = _frame_values(frame, width, height, dpi, spread)
    values = {"CanvasDoublePage": int(spread), **canvas_color(options)}
    if "pageIndex" in options:
        values.update(ComicBindPosition=int(right), ComicPageIndex=index,
                      ComicIsLeftPage=int(left_page), ComicHasComicCover=0,
                      ComicHasDoubleCover=0)
    if crop:
        values.update(CropFrameOptionFlag=_crop_flag(crop, spread, left_page),
                      CropFrameUnitKind=2, CropFrameShow=1, SafeFrameShow=int("SafeMarginLeft" in crop),
                      CropFrameInnerOffsetBasePosition=534 if "SafeMarginLeft" in crop else int.from_bytes(b"SRD1", "little"),
                      CropFrameDesignationType=1)
        for name in ("InnerOffsetX", "InnerOffsetY", "MergeDitch", "CropOffsetX",
                     "CropOffsetY", "SafeMarginLeft", "SafeMarginRight",
                     "SafeMarginTop", "SafeMarginBottom"):
            crop.setdefault(name, 0.0)
        values.update({"CropFrame" + key: value for key, value in crop.items()})
    # clipvec uses sparse Canvas columns; the field descriptors for comic
    # properties are already in ParamScheme. Only add fields we actually set.
    existing = {row[1] for row in db.execute("PRAGMA table_info(Canvas)")}
    for key, value in values.items():
        if key not in existing:
            db.execute(f"ALTER TABLE Canvas ADD COLUMN {key} {_sql_type(value)} DEFAULT NULL")
    assignments = ", ".join(key + "=?" for key in values)
    db.execute(f"UPDATE Canvas SET {assignments}", tuple(values.values()))


def _read_clip(db, path):
    """Seek to the document DB, skipping the potentially huge raster chunks."""
    if path.is_symlink() or not path.is_file() or path.resolve().parent != path.parent.resolve():
        raise ValueError(f"Missing or unsafe CLIP file: {path.name}")
    with path.open("rb") as source:
        size = source.seek(0, 2)
        source.seek(0)
        header = source.read(56)
        if (len(header) != 56 or header[:8] != b"CSFCHUNK"
                or int.from_bytes(header[8:16]) != size or int.from_bytes(header[16:24]) != 24
                or header[24:32] != b"CHNKHead"):
            raise ValueError("Invalid CLIP header")
        offset = int.from_bytes(header[48:56])
        if not 56 <= offset <= size - 32:
            raise ValueError("Invalid CLIP database offset")
        source.seek(offset)
        tag, length = struct.unpack(">8sQ", source.read(16))
        if tag != b"CHNKSQLi" or offset + 16 + length + 16 != size:
            raise ValueError("Invalid CLIP database size")
        db.deserialize(source.read(length))
        if source.read(16) != b"CHNKFoot" + bytes(8):
            raise ValueError("Invalid CLIP footer")
    db.execute("PRAGMA trusted_schema=OFF")
    db.execute("PRAGMA query_only=ON")
    if db.execute("PRAGMA quick_check").fetchone()[0] != "ok":
        raise ValueError("Invalid CLIP database")


def _check_page(db, page, options, index):
    row = db.execute("SELECT * FROM Canvas").fetchall()
    if len(row) != 1:
        raise ValueError("Expected one canvas per CLIP")
    canvas = dict(row[0])
    if any(canvas.get(k) != v for k, v in canvas_color(options).items()):
        raise ValueError("CLIP expression color disagrees with the book")
    w, h, dpi, spread = page["width"], page["height"], options["dpi"], page["spread"]
    crop = _frame_values(options.get("frame"), w, h, dpi, spread)
    right, left_page = _layout(options, index)
    unit = canvas["CanvasUnit"]
    if unit not in (0, 2):
        raise ValueError("Unsupported canvas unit")
    scale = 1 if unit == 0 else dpi / 25.4
    # A spread can be two individually rounded paper widths.
    if (canvas["CanvasResolution"] != dpi
            or abs(canvas["CanvasWidth"] * scale - w) > (1 if spread and unit else 0.5)
            or abs(canvas["CanvasHeight"] * scale - h) > 0.5
            or canvas.get("CanvasDoublePage", 0) != int(spread)):
        raise ValueError("CLIP dimensions, DPI or spread disagree with the book")
    if canvas.get("ComicPageIndex") is not None and (
            canvas["ComicPageIndex"] != index or canvas["ComicBindPosition"] != int(right)
            or canvas["ComicIsLeftPage"] != int(left_page)):
        raise ValueError("CLIP page order or binding disagrees with the book")
    if (bool(canvas.get("CropFrameShow")) != bool(crop)
            or crop and (canvas.get("CropFrameUnitKind") != 2
                         or canvas.get("CropFrameOptionFlag") != _crop_flag(crop, spread, left_page)
                         or any(canvas.get("CropFrame" + k) != v for k, v in crop.items()))):
        raise ValueError("CLIP trim, bleed or inner frame disagrees with the book")
    preview = db.execute("SELECT ImageWidth,ImageHeight,ImageData FROM CanvasPreview").fetchone()
    if not preview or not preview[2]:
        raise ValueError("Missing CLIP preview")
    with Image.open(BytesIO(preview[2]), formats=["PNG"]) as image:
        if image.size != (preview[0], preview[1]) or image.width > w or image.height > h:
            raise ValueError("Invalid CLIP preview dimensions")
        image.load()


def _project(options, count, spread, width, height):
    dpi = options["dpi"]
    frame = _frame_values(options.get("frame"), width, height, dpi, False)
    right, left = _layout(options, 0)
    paper_width = _positive(options.get("paperWidth", width * 25.4 / dpi), "paperWidth")
    paper_height = _positive(options.get("paperHeight", height * 25.4 / dpi), "paperHeight")
    if abs(paper_width * dpi / 25.4 - width) > 0.5 or abs(paper_height * dpi / 25.4 - height) > 0.5:
        raise ValueError("Paper size disagrees with CLIP dimensions")
    color = options.get("color", "rgb")
    if color not in ("rgb", "gray", "mono", "halftone"):
        raise ValueError("Invalid book color")
    project = dict(
        ProjectInternalVersion="1.1.0", ProjectRootCanvasNode=1,
        ComicBindPosition=int(right), ComicStartPage=int(not left),
        ComicBindAndStartPageIndeterminate=0, ComicShowStyle=0,
        ComicWebtoonWrapDirection=1, ComicCoverExist=0,
        ComicStoryStoryName="", ComicStoryUseStoryIndex=0, ComicStoryStoryIndex=1,
        ComicStorySubTitle="", ComicStoryStoryPosition=1, ComicStoryAuthorName="",
        ComicStoryAuthorPosition=2, ComicStoryUsePageNumber=0, ComicStoryPageNumberStart=1,
        ComicStoryPageNumberPosition=3, ComicStoryNombreStart=1, ComicStoryNombreFont="",
        ComicStoryNombreFontSize=9.0, ComicStoryNombreFontPostScriptName="",
        ComicStoryUseShownNombre=0, ComicStoryNombrePosition=5, ComicStoryNombrePrefix="",
        ComicStoryNombreSuffix="", ComicStoryUseHiddenNombre=0, ComicStoryNombreColor=0,
        ComicStoryNombreUseEdge=0, ComicStoryNombreEdgeWidth=0.3, ComicStoryNombreEdgeUnit=2,
        ComicStoryYPageNombreOffset=5.0, ComicStoryYPageNombreOffsetUnit=2,
        ComicStoryXPageNombreOffset=0.0, ComicStoryXPageNombreOffsetUnit=2,
        DefaultPageUnit=2, DefaultPageWidth=float(paper_width),
        DefaultPageHeight=float(paper_height), DefaultPageResolution=float(dpi),
        DefaultPageChannelBytes=1, DefaultPageChannelOrder=canvas_color(options)["CanvasDefaultChannelOrder"],
        DefaultPageColorType=canvas_color(options)["CanvasDefaultColorTypeIndex"],
        DefaultPageBlackChecked=1, DefaultPageWhiteChecked=1, DefaultPageToneLine=60.0,
        DefaultPageUsePaper=1, DefaultPagePaperRed=0xFFFFFFFF,
        DefaultPagePaperGreen=0xFFFFFFFF, DefaultPagePaperBlue=0xFFFFFFFF,
        DefaultPageUseTemplate=0, DefaultPageTemplatePath="", DefaultPageTemplatePath2="",
        DefaultPageTemplateName="", DefaultPageIsUserTemplate=0, DefaultPageDoublePage=int(spread),
        DefaultPagePresetID="", DefaultPageCheckBookBinding=0, DefaultPageCelUseTemplate=0,
        DefaultPageCelTemplatePath="", DefaultPageCelTemplatePath2="", DefaultPageCelTemplateName="",
        DefaultPageCelTemplateUUID="", DefaultPageCelIsUserTemplate=0,
        DefaultPageCropOptionFlag=0, DefaultPageCropOffsetX=0.0, DefaultPageCropOffsetY=0.0,
        DefaultPageCropInnerOffsetX=0.0, DefaultPageCropInnerOffsetY=frame.get("InnerOffsetY", 0.0),
        DefaultPageSafeMarginLeft=0.0, DefaultPageSafeMarginTop=0.0,
        DefaultPageSafeMarginRight=0.0, DefaultPageSafeMarginBottom=0.0,
        DefaultPageCropMergeDitch=0.0, DefaultPageUseCropFrame=int(bool(frame)),
        DefaultPageTemplateUUID="", DefaultPageUseDefaultCoverInfo=0, DefaultPageSettingType="Comic",
        DefaultPageRecordTimeLapse=0, DefaultPageTimeLapseCodec=0, MaxCanvasFileIndex=count,
    )
    for key in ("Width", "Height", "InnerWidth", "InnerHeight", "Ditch"):
        project["DefaultPageCrop" + key] = frame.get(key, 0.0)
    if "SafeMarginLeft" in frame:
        project["DefaultPageCropOptionFlag"] = 4096
        for edge in ("Left", "Right", "Top", "Bottom"):
            project["DefaultPageSafeMargin"+edge] = frame["SafeMargin"+edge]
    return project


def _schema(book, page, count):
    """Share only format descriptors with an app-generated CLIP, never its data.

    EX uses the CLIP element registry through CanvasNode. Animation/item-bank
    entries following that node and the per-document Project links do not
    belong to the book. Allocate fresh high-water marks for the book.
    """
    book.executescript("""
        CREATE TABLE CanvasNode(
            _PW_ID INTEGER PRIMARY KEY AUTOINCREMENT, MainId INTEGER, Type INTEGER,
            NextIndex INTEGER, FirstChildIndex INTEGER, SelectedIndex INTEGER,
            CanvasIndex INTEGER, PageFlag INTEGER, Memo TEXT, BookBindMemo TEXT,
            BookBindWarning INTEGER, BookBindWarningDef INTEGER, LinkPath TEXT);
        CREATE INDEX idxCanvasNode ON CanvasNode(MainId);
        CREATE TABLE ElemScheme(
            _PW_ID INTEGER PRIMARY KEY AUTOINCREMENT, TableName TEXT, ElemType INTEGER,
            MaxIndex INTEGER);
        CREATE TABLE ParamScheme(
            _PW_ID INTEGER PRIMARY KEY AUTOINCREMENT, TableName TEXT, LabelName TEXT,
            DataType INTEGER, Flag INTEGER, OwnerType INTEGER, LockType INTEGER,
            LockSpecified INTEGER, AlternativeLockType NULL, AlternativeLockSpecified NULL,
            LinkTable TEXT);
    """)
    elements = {}
    for table, kind in page.execute("SELECT TableName, ElemType FROM ElemScheme ORDER BY _PW_ID"):
        elements[table] = kind
        if table == "CanvasNode":
            break
    if "CanvasNode" not in elements or "Canvas" not in elements:
        raise ValueError("Missing CLIP element descriptors")
    elements["Project"] = 1
    maxima = {"CanvasNode": count + 1, "Project": 1, "ModelData3D": 1}
    book.executemany("INSERT INTO ElemScheme VALUES(NULL,?,?,?)",
                     [(t, kind, maxima.get(t, 0)) for t, kind in elements.items()])
    params = {}
    for row in page.execute("""
            SELECT TableName,LabelName,DataType,Flag,OwnerType,LockType,LockSpecified,
                   AlternativeLockType, AlternativeLockSpecified, LinkTable
            FROM ParamScheme ORDER BY _PW_ID"""):
        table, field = row[:2]
        if table not in elements:
            continue
        if table == "Project" and not field.startswith(("Comic", "Default", "ProjectInternalVersion")):
            continue
        if (not all(s.isascii() and s.isidentifier() for s in (table, field, row[-1] or "_"))
                or any(v is not None and type(v) is not int for v in row[2:9])):
            raise ValueError("Invalid CLIP field descriptor")
        params[table, field] = tuple(row)
    if ("CanvasNode", "LinkPath") not in params:
        raise ValueError("Missing CLIP link descriptor")
    params["Project", "ProjectRootCanvasNode"] = (
        "Project", "ProjectRootCanvasNode", 1, 4, 0, 1, 0, None, None, "CanvasNode")
    for key in ("MaxCanvasFileIndex", "DefaultPageTimeLapseCodec", "ComicBindPosition",
                "ComicStartPage", "ComicCoverExist", "ComicShowStyle", "ComicWebtoonWrapDirection",
                "PrintingCompanyID", "Cover1Prefix", "Cover1Suffix", "Cover4Prefix",
                "Cover4Suffix", "SentencePrefix", "SentenceSuffix"):
        kind = 3 if key.endswith(("ID", "Prefix", "Suffix")) else 1
        params["Project", key] = ("Project", key, kind, 0, 0, 0, 0, None, None, "")
    book.executemany("INSERT INTO ParamScheme VALUES(NULL,?,?,?,?,?,?,?,?,?,?)", params.values())


def _plan(pages, options):
    if not isinstance(pages, list) or not pages or not isinstance(options, dict):
        raise ValueError("At least one CLIP page and book settings are required")
    dpi = _positive(options.get("dpi"), "dpi")
    width = spread_width = height = None
    logical = 0
    for number, page in enumerate(pages, 1):
        if not isinstance(page, dict) or page.get("file") != f"page{number:04d}.clip":
            raise ValueError("Expected consecutive physical page filenames")
        w, h, spread = page.get("width"), page.get("height"), page.get("spread")
        _frame_values(options.get("frame"), w, h, dpi, spread)
        right, left = _layout(options, logical)
        if spread and right == left:
            raise ValueError("Spread must begin on a pair of facing pages")
        if height is None:
            height = h
        if h != height:
            raise ValueError("Inconsistent page height")
        if spread:
            if spread_width is not None and w != spread_width:
                raise ValueError("Inconsistent spread widths")
            spread_width = w
        else:
            if width is not None and w != width:
                raise ValueError("Inconsistent page width")
            width = w
        logical += 2 if spread else 1
    if width is None:
        # Rounding a whole spread and rounding one leaf separately can differ
        # by one pixel in either direction. Prefer the physical size if known.
        if "paperWidth" in options:
            width = math.floor(_positive(options["paperWidth"], "paperWidth") * dpi / 25.4 + 0.5)
        else:
            width = (spread_width + 1) // 2
    if spread_width is not None and abs(spread_width - 2 * width) > 1:
        raise ValueError("Inconsistent spread width")
    return _project(options, len(pages), logical > len(pages), width, height), logical


def _build(project, directory, pages):
    with closing(sqlite3.connect(":memory:")) as book:
        columns = ", ".join(f"{key} {_sql_type(value)}" for key, value in project.items())
        book.execute(f"CREATE TABLE Project(_PW_ID INTEGER PRIMARY KEY AUTOINCREMENT, {columns})")
        book.execute(f"INSERT INTO Project VALUES(NULL,{','.join('?' * len(project))})",
                     tuple(project.values()))
        with closing(sqlite3.connect(":memory:")) as first:
            _read_clip(first, directory / pages[0]["file"])
            _schema(book, first, len(pages))
        book.execute("INSERT INTO CanvasNode VALUES(NULL,1,0,0,2,2,0,0,'','',0,0,NULL)")
        for number, page in enumerate(pages, 1):
            nxt = number + 2 if number < len(pages) else 0
            book.execute("INSERT INTO CanvasNode VALUES(NULL,?,2,?,0,0,0,?,'','',0,1,?)",
                         (number + 1, nxt, int(page["spread"]), ".:" + page["file"]))
        book.commit()
        return book.serialize()


def validate_book(directory, pages, options):
    """Read back a freshly exported book, walking its actual list in EX order."""
    directory = Path(directory)
    project, logical = _plan(pages, options)
    target = directory / "book.cmc"
    if target.is_symlink() or not target.is_file():
        raise ValueError("Missing or unsafe CMC file")
    with closing(sqlite3.connect(":memory:")) as book:
        book.deserialize(target.read_bytes())
        book.execute("PRAGMA trusted_schema=OFF")
        book.execute("PRAGMA query_only=ON")
        book.row_factory = sqlite3.Row
        if book.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise ValueError("Invalid CMC database")
        rows = book.execute("SELECT * FROM Project").fetchall()
        if len(rows) != 1 or any(rows[0][k] != v for k, v in project.items()):
            raise ValueError("CMC settings disagree with the book")
        root_link = book.execute(
            "SELECT Flag, LinkTable FROM ParamScheme "
            "WHERE TableName='Project' AND LabelName='ProjectRootCanvasNode'"
        ).fetchone()
        if not root_link or tuple(root_link) != (4, "CanvasNode"):
            raise ValueError("Invalid CMC root descriptor")
        highest = book.execute("SELECT MaxIndex FROM ElemScheme WHERE TableName='CanvasNode'").fetchone()
        nodes = book.execute("SELECT * FROM CanvasNode").fetchall()
        by_id = {row["MainId"]: row for row in nodes}
        if (not highest or highest[0] != len(pages) + 1 or len(nodes) != len(pages) + 1
                or len(by_id) != len(nodes) or 1 not in by_id or by_id[1]["Type"] != 0
                or by_id[1]["LinkPath"] is not None or by_id[1]["NextIndex"] != 0
                or by_id[1]["FirstChildIndex"] != by_id[1]["SelectedIndex"]):
            raise ValueError("Invalid CMC page tree")
        next_id, index = by_id[1]["FirstChildIndex"], 0
        for page in pages:
            node = by_id.get(next_id)
            if (node is None or node["Type"] != 2 or node["FirstChildIndex"]
                    or node["LinkPath"] != ".:" + page["file"]
                    or node["PageFlag"] != int(page["spread"])):
                raise ValueError("Invalid CMC page order, link or spread")
            with closing(sqlite3.connect(":memory:")) as db:
                _read_clip(db, directory / page["file"])
                db.row_factory = sqlite3.Row
                _check_page(db, page, options, index)
            next_id = node["NextIndex"]
            index += 2 if page["spread"] else 1
        if next_id != 0 or index != logical:
            raise ValueError("Invalid end of CMC page chain")
    return dict(file=target.name, bytes=target.stat().st_size, logicalPages=logical,
                physicalFiles=len(pages), spreads=logical - len(pages),
                binding=options.get("binding", "right"), start=options.get("start", "left"))


def write_book(directory, pages, options):
    """Create and verify a CMC in the caller's staging folder. Never replace a book."""
    directory = Path(directory)
    project, _ = _plan(pages, options)
    target = directory / "book.cmc"
    data = _build(project, directory, pages)
    output = target.open("xb")
    try:
        with output:
            output.write(data)
        return validate_book(directory, pages, options)
    except BaseException:
        target.unlink(missing_ok=True)
        raise
