import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_SHOW_BUBBLE_PERIODS, formatBubblePeriods, readBubbleTextValues } from '../src/lib/bubble-text.js';
import { extractDialogueOnly } from '../src/lib/panel-utils.js';

const cast = '## 1. ミオ\n外見: 黒髪。\n服装: 長い上着。';

test('periods default on and preserve other kinds of dialogue punctuation', () => {
  assert.equal(DEFAULT_SHOW_BUBBLE_PERIODS, true);
  assert.equal(formatBubblePeriods('橋に着いた', true), '橋に着いた。');
  assert.equal(formatBubblePeriods('橋に着いた。', true), '橋に着いた。');
  assert.equal(formatBubblePeriods('あっ！', true), 'あっ！');
  assert.equal(formatBubblePeriods('どこ？', true), 'どこ？');
  assert.equal(formatBubblePeriods('もう少し……', true), 'もう少し……');
  assert.equal(formatBubblePeriods('もしも、', true), 'もしも、');
  assert.equal(formatBubblePeriods('Wait', true), 'Wait');
  assert.equal(formatBubblePeriods('読んでいる\nところだよ', true), '読んでいる\nところだよ。');
});

test('off omits bubble periods and keeps sentence boundaries and all other marks', () => {
  assert.equal(formatBubblePeriods('着いた。ここだよ。', false), '着いた　ここだよ');
  assert.equal(formatBubblePeriods('待って。\nどこ？', false), '待って\nどこ？');
  assert.equal(formatBubblePeriods('そう……。', false), 'そう……');
  assert.equal(formatBubblePeriods('どういうこと！？', false), 'どういうこと！？');
});

test('only printable speech is styled, while a caption and the original panel are preserved', () => {
  const panel = [
    '[1コマ目: 到着]',
    '状況: 「橋。」と書いた案内板を見上げる。',
    'ミオ:「着いた」',
    'ミオ:「長かった。」',
    'BalloonLayout: [{"speaker":"ミオ","x":0.8,"anchor":"口元","route":"口元へ"},{"speaker":"ミオ","x":0.3,"anchor":"上端","route":"尾なしの心内語枠"}]',
  ].join('\n');
  const on = extractDialogueOnly(panel, cast, { forImagePrompt: true, showBubblePeriods: true });
  const off = extractDialogueOnly(panel, cast, { forImagePrompt: true, showBubblePeriods: false });
  assert.deepEqual(readBubbleTextValues(on).map(item => item.text), ['着いた。', '長かった。']);
  assert.deepEqual(readBubbleTextValues(off).map(item => item.text), ['着いた', '長かった。']);
  assert.match(panel, /「橋。」/u);
  assert.match(panel, /ミオ:「着いた」/u);
});
