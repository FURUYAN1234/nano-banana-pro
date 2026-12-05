const hands = /時針|分針|秒針|短針|長針|文字盤|アナログ(?:式)?時計|時計の針|\b(?:analog(?:ue)? (?:clock|watch)|(?:hour|minute|second)[ -]hands?|clock hands?)\b/i;
const japaneseTime = /([0-9〇零一二三四五六七八九十]+)時(?:(半)|([0-9〇零一二三四五六七八九十]+)分)?(?:ちょうど|丁度)?(?:を(?:指|示)|で(?:止|停止)|に合わせ)/g;
const numericTime = /(?:時計|文字盤)[^。!?！？\n]{0,22}?(\d{1,2}):(\d{2})(?=\D|$)|\b(?:clock|dial|watch)\s+(?:reads?|shows?|is (?:set|stopped) at)\s+(\d{1,2}):(\d{2})\b/gi;

function readNumber(value) {
  const digits = value.replace(/[〇零一二三四五六七八九]/g, digit => String('〇一二三四五六七八九'.indexOf(digit === '零' ? '〇' : digit)));
  if (/^\d+$/.test(digits)) return Number(digits);
  const tens = /^(\d?)十(\d?)$/.exec(digits);
  return tens ? Number(tens[1] || 1) * 10 + Number(tens[2] || 0) : NaN;
}

function describeHands(hour, minute) {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) return '';
  const mark = hour % 12 || 12;
  const shortHand = minute ? String(mark) + 'と' + (mark % 12 + 1) + 'の間（' + minute + '/60だけ先）' : String(mark);
  const longHand = minute % 5 ? minute + '分目盛' : String(minute / 5 || 12);
  return hour + ':' + String(minute).padStart(2, '0') + 'なら短針は' + shortHand + '、長針は' + longHand;
}

// Describe the clock face only when the story asks the reader to see its hands.
// A meeting time, spoken time or camera roll must not introduce a clock.
export function clockDialDirection(text) {
  const readings = new Set();
  const prose = String(text || '').normalize('NFKC').replace(/「[^」\n]*」|"[^"\n]*"/g, '');
  const clauses = prose.split(/[。\n!?！？]/).filter(clause => hands.test(clause));
  if (!clauses.length) return '';
  for (const clause of clauses) {
    for (const match of clause.matchAll(japaneseTime)) {
      const minute = match[2] ? 30 : readNumber(match[3] || '0');
      readings.add(describeHands(readNumber(match[1]), minute));
    }
    for (const match of clause.matchAll(numericTime)) {
      readings.add(describeHands(Number(match[1] ?? match[3]), Number(match[2] ?? match[4])));
    }
  }
  readings.delete('');
  const positions = [...readings].join('。');
  const laggingSecond = clauses.some(clause =>
    /(?:秒針|second[ -]hand)[^。.!?\n]{0,35}(?:遅れ(?:る|た|気味|て(?!い?な|おらず))|\blags?\b|\bbehind\b)/i.test(clause)
    && !/逆回転|反時計回りの時計|counterclockwise clock|\bnot\b|\bnever\b/i.test(clause));
  const lagDirection = laggingSecond ? '通常の時計で秒針一本が遅れるとき、その先は文字盤上の基準位置より反時計回り側の、台本で指定した時間差に当たる目盛にある。追いつく場面の指定があれば、そこで初めて同じ目盛にそろう。時針と分針は本来の時刻を示す。' : '';
  return '文字盤の読み取り（作画用・非印字）。普通の12時間時計は文字盤自身の12を基準に、短針は時と経過分、長針は分の目盛を指す。正時の長針は12。秒針の遅れや故障は指定された針だけで表す。'
    + (positions ? positions + '。' : '') + lagDirection;
}
