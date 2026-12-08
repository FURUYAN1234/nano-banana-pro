"""Build the Japanese guides for the two public manga production skills."""
from argparse import ArgumentParser
import json
from pathlib import Path
from xml.sax.saxutils import escape

from PIL import Image, ImageDraw, ImageFont
from pypdf import PdfReader
import pypdfium2 as pdfium
from reportlab.lib.colors import HexColor, white
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph


ROOT = Path(__file__).resolve().parents[2]
SPECS = Path(__file__).with_name("skill-guides-ja.json")
FONT_ROOT = Path("C:/Windows/Fonts")
REGULAR = FONT_ROOT / "BIZ-UDGothicR.ttc"
BOLD = FONT_ROOT / "BIZ-UDGothicB.ttc"
W, H = A4
M = 49
CW = W - 2 * M
INK = HexColor("#15283a")
GRAY = HexColor("#4c6071")
PAPER = HexColor("#f5f7fa")
LINE = HexColor("#d8e0e8")


def style(font="JP", size=11, leading=18, color=INK):
    return ParagraphStyle(
        "text", fontName=font, fontSize=size, leading=leading,
        alignment=TA_LEFT, wordWrap="CJK", textColor=color,
    )


def write(c, text, x, y, width=CW, *, format=None):
    paragraph = Paragraph(escape(text).replace("\n", "<br/>"), format or style())
    _, height = paragraph.wrap(width, H)
    paragraph.drawOn(c, x, y - height)
    return y - height


def foot(c, guide, page, pages, version):
    c.setStrokeColor(LINE)
    c.line(M, 46, W - M, 46)
    c.setFont("JP", 8)
    c.setFillColor(GRAY)
    c.drawString(M, 30, guide["edition"] + "  /  アプリ対応版 " + version)
    c.drawRightString(W - M, 30, f"{page} / {pages}")


def cover(c, guide, version):
    accent = HexColor(guide["color"])
    c.setFillColor(accent)
    c.rect(0, H - 258, W, 258, fill=1, stroke=0)
    c.setFont("JPB", 11)
    c.setFillColor(white)
    c.drawString(M, H - 51, "Super FURU AI 4-koma System")
    y = write(c, guide["coverName"], M, H - 89, format=style("JPB", 34, 47, white))
    write(c, guide["edition"], M, y - 13, format=style("JPB", 13, 20, white))
    y = write(c, guide["intro"], M, H - 284, format=style(size=12, leading=21))
    y -= 15
    for heading, text in guide["coverNotes"]:
        c.setFillColor(PAPER)
        c.roundRect(M, y - 58, CW, 58, 7, fill=1, stroke=0)
        write(c, heading, M + 13, y - 9, CW - 26, format=style("JPB", 11, 16, accent))
        write(c, text, M + 13, y - 28, CW - 26, format=style(size=10, leading=15))
        y -= 66
    y -= 5
    y = write(c, "内容", M, y, format=style("JPB", 13, 20, accent)) - 4
    for i, chapter in enumerate(guide["chapters"], 2):
        label = f"{i:02d}　{chapter['title']}"
        write(c, label, M, y, format=style(size=10, leading=16))
        c.linkRect("", f"page-{i}", (M, y - 16, W - M, y), relative=0, thickness=0)
        y -= 21
    if y < 52:
        raise ValueError("Cover overflow")
    foot(c, guide, 1, len(guide["chapters"]) + 1, version)
    c.showPage()


def chapter(c, guide, section, page, urls, version):
    accent = HexColor(guide["color"])
    c.bookmarkPage(f"page-{page}")
    c.addOutlineEntry(section["title"], f"page-{page}")
    c.setFillColor(accent)
    c.rect(M, H - 53, 32, 3, fill=1, stroke=0)
    write(c, guide["name"], M + 42, H - 46, format=style("JPB", 9, 14, accent))
    y = write(c, section["title"], M, H - 72, format=style("JPB", 22, 32))
    y = write(c, section["lead"], M, y - 11, format=style(size=11, leading=19, color=GRAY)) - 18
    for heading, text in section["blocks"]:
        c.setStrokeColor(LINE)
        c.line(M, y + 5, W - M, y + 5)
        y = write(c, heading, M, y - 3, format=style("JPB", 12, 18, accent))
        y = write(c, text, M, y - 5) - 15
    for label, dest in section.get("links", []):
        write(c, "・" + label, M, y, format=style("JPB", 10, 15, accent))
        c.linkURL(urls[dest], (M, y - 15, W - M, y), relative=0, thickness=0)
        y -= 18
    if y < 55:
        raise ValueError(f"Page overflow at {section['title']}: {y}")
    foot(c, guide, page, len(guide["chapters"]) + 1, version)
    c.showPage()


def image_button(guide, path):
    im = Image.new("RGB", (540, 108), "#ffffff")
    draw = ImageDraw.Draw(im)
    accent = guide["color"]
    draw.rounded_rectangle((6, 6, 534, 102), radius=21, fill=accent)
    draw.rounded_rectangle((23, 25, 77, 83), radius=10, outline="#eaf4ff", width=2)
    draw.line((34, 43, 65, 43), fill="#eaf4ff", width=2)
    draw.line((34, 51, 65, 51), fill="#eaf4ff", width=2)
    small = ImageFont.truetype(str(BOLD), 13)
    large = ImageFont.truetype(str(BOLD), 22)
    draw.text((38, 59), "PDF", font=small, fill="#ffffff")
    draw.text((96, 27), guide["button"], font=large, fill="#ffffff")
    draw.text((97, 61), "導入から最初の制作・保存まで", font=ImageFont.truetype(str(REGULAR), 15), fill="#e2eef6")
    im.save(path, optimize=True)


def render_previews(files, destination):
    destination.mkdir(parents=True, exist_ok=True)
    covers = []
    for file in files:
        book = pdfium.PdfDocument(file)
        for index in range(len(book)):
            picture = book[index].render(scale=1.35).to_pil().convert("RGB")
            picture.save(destination / f"{file.stem}-{index + 1:02}.png", optimize=True)
            if index == 0:
                picture.thumbnail((440, 630))
                covers.append(picture.copy())
    width = sum(im.width for im in covers) + 56
    height = max(im.height for im in covers) + 32
    sheet = Image.new("RGB", (width, height), "#edf2f8")
    x = 16
    for im in covers:
        sheet.paste(im, (x, 16))
        x += im.width + 24
    sheet.save(destination / "manga-skill-guide-samples.png", optimize=True)


def main():
    parser = ArgumentParser()
    parser.add_argument("--pdf-output", type=Path, default=ROOT / "public/downloads")
    parser.add_argument("--buttons", type=Path, default=ROOT / "docs/assets")
    parser.add_argument("--previews", type=Path)
    opts = parser.parse_args()
    version = "v" + json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    spec = json.loads(SPECS.read_text(encoding="utf-8-sig"))
    opts.pdf_output.mkdir(parents=True, exist_ok=True)
    opts.buttons.mkdir(parents=True, exist_ok=True)
    pdfmetrics.registerFont(TTFont("JP", str(REGULAR), subfontIndex=0))
    pdfmetrics.registerFont(TTFont("JPB", str(BOLD), subfontIndex=0))
    files = []
    for guide in spec["guides"]:
        target = opts.pdf_output / guide["filename"]
        c = canvas.Canvas(str(target), pagesize=A4, invariant=1)
        c.setTitle(guide["name"] + " 説明書")
        c.setSubject("公開汎用の漫画制作スキルを導入して使う")
        cover(c, guide, version)
        for index, section in enumerate(guide["chapters"], 2):
            chapter(c, guide, section, index, spec["urls"], version)
        c.save()
        reader = PdfReader(target)
        if len(reader.pages) != len(guide["chapters"]) + 1:
            raise ValueError("Unexpected page count")
        if not any("/Annots" in page for page in reader.pages[1:]):
            raise ValueError("Missing PDF links")
        image_button(guide, opts.buttons / (target.stem.removesuffix("-ja") + "-button.png"))
        files.append(target)
        print(f"{target.name}\t{len(reader.pages)} pages")
    if opts.previews:
        render_previews(files, opts.previews)


if __name__ == "__main__":
    main()
