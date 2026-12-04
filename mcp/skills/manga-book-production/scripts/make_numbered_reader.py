"""Build a separate reader copy from verified MCP PNGs, numbering only specified omissions."""
import argparse
import hashlib
import io
import tempfile
from pathlib import Path

from check_book_artwork import read_json, require, saved_file


def make_reader(manifest, targets, output, missing):
    from PIL import Image, ImageDraw, ImageFont

    project = read_json(manifest)
    pages = project.get("project", project)["pages"]
    request = read_json(targets)
    numbers = request["pageNumbers"]
    order = list(range(1, request["pageCount"] + 1))
    require([page["index"] for page in pages] == order and len(numbers) == len(pages)
            and all(n is None or type(n) is int and 1 <= n <= 999 for n in numbers),
            "全ページの読順と指定番号を照合してください")
    require(len(set(missing)) == len(missing)
            and all(index in order and numbers[index - 1] is not None for index in missing),
            "印字漏れを目視で確認したページだけを指定してください")
    require(not output.exists(), "閲覧版の出力先には新しいフォルダーを指定してください")
    root = manifest.resolve().parent
    with tempfile.TemporaryDirectory(prefix=".reader-", dir=output.parent) as temporary:
        stage = Path(temporary) / "pages"
        stage.mkdir()
        for page, number in zip(pages, numbers):
            index = page["index"]
            export = page["export"]
            source = saved_file(root, export["pngRelativePath"], ".png")
            original = source.read_bytes()
            require(hashlib.sha256(original).hexdigest() == export["imageSha256"], f"{index}ページの保存PNGが変わっています")
            destination = stage / f"{index:03d}.png"
            if index not in missing:
                destination.write_bytes(original)
                continue
            with Image.open(io.BytesIO(original)) as image:
                width, height = image.size
                footer = max(24, round(height * .028))
                reader = Image.new("RGBA", (width, height + footer), "white")
                reader.alpha_composite(image.convert("RGBA"))
                font = ImageFont.load_default(size=max(12, round(footer * .55)))
                ImageDraw.Draw(reader).text((width / 2, height + footer / 2), str(number),
                                           font=font, fill="#222222", anchor="mm")
                reader.convert("RGB").save(destination)
        require(not output.exists(), "閲覧版の出力先はすでに存在します")
        stage.rename(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("targets", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--missing", nargs="+", required=True, type=int)
    args = parser.parse_args()
    try:
        make_reader(args.manifest, args.targets, args.output, args.missing)
    except (ImportError, OSError, ValueError, KeyError, TypeError) as error:
        parser.exit(1, f"{error}\n")
