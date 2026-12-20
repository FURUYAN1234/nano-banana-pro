export const INK_FINISHES = {
  standard: ['標準', '紙の白と墨線、網点で仕上げる。'],
  airy: ['光の余白', '輪郭の抜きと紙の白で、表情に光を集める。'],
  relief: ['彫りの陰影', '斜線の向きと太さを面ごとに変え、立体感を出す。'],
  bold: ['墨の重心', '深い影をひとつの黒い形にまとめ、動きと輪郭を際立てる。'],
};

const rule = /^\[INK FINISH (airy|relief|bold)\] [^\r\n]*(?:\r?\n|$)/m;
export const readInkFinish = text => rule.exec(text)?.[1] ?? 'standard';

export function setInkFinish(text, finish, colorMode) {
  if (!Object.hasOwn(INK_FINISHES, finish)) throw new Error('白黒の仕上げを選び直してください。');
  const base = text.replace(rule, '');
  if (colorMode !== 'monochrome' || finish === 'standard' || !base.trim()) return base;
  const direction = '[INK FINISH ' + finish + '] 印字禁止。通常画風の白黒仕上げ：' + INK_FINISHES[finish][1]
    + ' 光源・顔の細部・肌と衣装の固有トーン・物語の手掛かりを保つ。劇画など各コマ固有の画風と演出指定を優先。';
  if (text.match(rule)?.[0].trimEnd() === direction) return text;
  return direction + '\n' + base;
}
