"""Check the prompt formats produced by STEP3 and the drawing transports."""
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mcp/skills/manga-book-production/scripts"))
from check_page_composition import check


class CompositionTest(unittest.TestCase):
    def setUp(self):
        self.frame = dict(x=0, y=0, w=.5, h=.7, corners=[[0, 0], [1, .1], [1, 1], [0, 1]])
        plan = dict(layout="free", frames=[self.frame, dict(x=.5, y=0, w=.5, h=.7),
                                           dict(x=0, y=.7, w=1, h=.3)],
                    breakouts=[dict(panel=1, into=2, part="ユウの肩")])
        self.script = "PageComposition: " + json.dumps(plan) + "\n[1コマ目]\n[2コマ目]\n状況: 1コマ目から続く肩が枠越えする。\n[3コマ目]"
        self.prompt = ("[PAGE FRAME P1 | LEFT]\nrect=" + json.dumps(self.frame) +
                       ";\nREQUIRED BREAKOUT: BODY\n[END PAGE FRAME P1]\n[PAGE FRAME P2 | RIGHT]\n"
                       "INCOMING FROM P1: P2.left\n[END PAGE FRAME P2]\n[PAGE FRAME P3 | bottom]")

    def test_torso_placement_keeps_owner_and_direction(self):
        head, rest = self.script.split("\n", 1)
        plan = json.loads(head.split(": ", 1)[1])
        plan["breakouts"] = []
        plan["foregrounds"] = [dict(panel=1, over=[2], character="ユウ",
                                    placement="肩の輪郭を右上へ大きく伸ばし、隣の左辺をまたぐ。")]
        script = "PageComposition: " + json.dumps(plan) + "\n" + rest
        prompt = self.prompt.replace("REQUIRED BREAKOUT: BODY",
            "PAGE DOMINANT FIGURE F1: ユウ, source=P1, overlapping P2. 肩の輪郭を保ち、人物全体の位置を右上へ寄せ、隣の左辺をまたぐ。")
        check(script, 3, prompt=prompt)
        for wrong in (prompt.replace("右上", "左上"), prompt.replace("ユウ", "アキ"), prompt.replace("overlapping P2", "overlapping P3")):
            with self.assertRaises(ValueError):
                check(script, 3, prompt=wrong)

    def test_variants(self):
        for variant in ("ユウの肩 of P1 crosses into P2.",
                        "Intentional border breakout: ユウの肩 of a character in P1 crosses into adjacent P2.",
                        "ユウの肩はP1の身体/描法のままP2へ。"):
            with self.subTest(variant=variant):
                text = self.prompt.replace("BODY", variant)
                check(self.script, 3, prompt=text)
                for wrong in (text.replace("P2.left", "P3.left"), text.replace("ユウの肩", "ユウの足"),
                              text.replace("0.1", "0.3"), text.replace("P1", "P3")):
                    with self.assertRaises(ValueError):
                        check(self.script, 3, prompt=wrong)


if __name__ == "__main__":
    unittest.main()
