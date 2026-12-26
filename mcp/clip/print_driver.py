"""Isolated local print worker. Accept only a fixed task and paths owned by the server."""
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parent
sys.path[:0] = [str(root), str(root / 'clipvec')]


def main():
    task = json.loads(sys.stdin.buffer.read(4 * 1024 * 1024).decode('utf-8'))
    if task['action'] == 'fonts':
        from native_text import list_fonts
        return list_fonts()
    if task['action'] == 'ink':
        from print_ink import write_ink
        return write_ink(Path(sys.argv[1]), Path(sys.argv[2]))
    if task['action'] == 'page':
        from print_page import write_page
        return write_page(Path(sys.argv[1]), Path(sys.argv[2]), task['options'], task['texts'])
    if task['action'] == 'book':
        from print_book import write_book
        return write_book(Path(sys.argv[1]), task['pages'], task['options'])
    raise ValueError('invalid-action')


if __name__ == '__main__':
    try:
        result = main()
        print(json.dumps(result, ensure_ascii=True))
    except Exception as exc:
        # No paths, dialogue, input bytes or font names in logs.
        reason = str(exc)
        allowed = {'text-overflow', 'font-unavailable', 'font-missing-glyph', 'missing-glyph',
                   'invalid-image', 'invalid-size', 'missing-font', 'invalid-frame'}
        print(reason if reason in allowed else type(exc).__name__, file=sys.stderr)
        sys.exit(1)
