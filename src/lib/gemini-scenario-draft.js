import { classifyCameraElevation } from './composition-variety.js';
import { assertGeneratedPageComposition, requestsFixedPageGeometry } from './manga-page-composition.js';
import { getScenarioPanelBlocks } from './scenario-validation.js';

export const GEMINI_DRAFT_CHECK = [
  '出力前に全コマを点検。各[Camera:]で、指定された視点を守り、指定がなければ俯瞰かアオリの撮影位置と見える面を具体化。肩越し・傾き・レンズだけで終えない。',
  '自由配置では段幅だけを変えた水平格子を避け、段をまたぐ大コマや斜めの境界を使う。利用者の指定配置は優先。',
  '最終コマまでBalloonLayoutのJSON配列を閉じ、状況と必要な台詞を省略しない。'
].join('\n');

// A partial array at the end of a response is a broken draft, not a silent panel.
export function assertGeminiDraftComplete(scenario) {
  const tail = scenario.trimEnd().split(/\r?\n/).at(-1);
  if (/^\s*BalloonLayout\s*[:：]\s*\[/i.test(tail) && !tail.endsWith(']')) {
    throw Object.assign(new Error('最終コマのBalloonLayoutが途中で切れています。配列を閉じ、状況と台詞を含む完全な台本を返してください。'),
      { code: 'GEMINI_INCOMPLETE_BALLOONS', qualityScore: -1, scenario });
  }
}

const explicitView = /カメラ|撮影位置|アングル|俯瞰|フカン|ふかん|アオリ|あおり|煽り|見上げ|見下ろ|目線の高さ|アイレベル|水平|仰角|俯角|視点|構図|camera|perspective|angle|eye.level/i;
function completeCamera(line, prefix, shot) {
  if (/禁止|避け|なし|ない|ではなく|使わず|せず|不要|除く|without|\bno\b/i.test(shot)) return line;
  const normalized = shot.replace(/あおり(?=の|構図|撮影|アングル|[、,。]|$)/g, 'アオリ');
  const elevation = classifyCameraElevation(normalized);
  if (elevation !== 'unspecified') return prefix + normalized + ']';
  // A horizontal shot invented by the model has no authorized eye-level exception.
  const base = normalized.replace(/水平アングル(?=[。、,]|$)/, '');
  if (!base.trim() || /俯瞰|アオリ|煽り|あおり|高い位置|低い位置|水平|仰角|俯角|見下ろ|見上げ|アイレベル|上から|下から|high.angle|low.angle|overhead|eye.level/i.test(base)) return line;
  const pitch = /Hyper Perspective|低いアングル|跳び|跳ね|突き上げ/i.test(base)
    ? '被写体より低い位置からアオリで見上げ、手前の下面を見せる'
    : '被写体より少し高い位置から俯瞰し、手前の上面と奥行きを見せる';
  return prefix + base.replace(/からの(?=。|$)/, 'から').replace(/。$/, '') + '。' + pitch + ']';
}

// Shift a shared horizontal seam as a single line across the page. Use frame-local
// coordinates for both rows, even when the column boundaries differ.
function slantRows(frames, seam) {
  const adjacent = frames.filter(f => Math.abs(f.y - seam) < 1e-6 || Math.abs(f.y + f.h - seam) < 1e-6);
  const slope = Math.min(.09, ...adjacent.map(f => f.h * .32));
  return frames.map(f => {
    const top = Math.abs(f.y - seam) < 1e-6;
    if (!top && Math.abs(f.y + f.h - seam) >= 1e-6) return f;
    const left = slope * (.5 - f.x);
    const right = slope * (.5 - f.x - f.w);
    const h = top ? f.h - right : f.h + left;
    const offset = (left - right) / h;
    return top
      ? {...f, y:f.y + right, h, corners:[[0,offset],[1,0],[1,1],[0,1]]}
      : {...f, h, corners:[[0,0],[1,0],[1,1-offset],[0,1]]};
  });
}

function repairGrid(text, sourceDirection) {
  if (requestsFixedPageGeometry(sourceDirection)) return text;
  const count = getScenarioPanelBlocks(text).length;
  const options = {scenarioMode:'experimental-manga', sourceDirection};
  try {
    assertGeneratedPageComposition(text, count, options);
    return text;
  } catch (error) {
    if (!error.message.includes('格子状は禁止')) return text;
  }
  return text.replace(/^([ \t]*PageComposition\s*[:：][ \t]*)([^\r\n]+)$/m, (line, prefix, json) => {
    let page;
    try { page = JSON.parse(json); } catch { return line; }
    if (!Array.isArray(page?.frames) || page.layout !== 'free' || page.restraintReason || page.frames.some(f => f.corners || f.borders || f.insetOf)) return line;
    for (const seam of new Set(page.frames.map(f => f.y))) {
      if (!page.frames.some(f => Math.abs(f.y + f.h - seam) < 1e-6)) continue;
      const replacement = prefix + JSON.stringify({...page, frames:slantRows(page.frames, seam)});
      try {
        assertGeneratedPageComposition(text.replace(line, () => replacement), count, options);
        return replacement;
      } catch { /* Keep the original for normal retry if no seam is safe. */ }
    }
    return line;
  });
}

export function prepareGeminiDraft(text, sourceDirection = '') {
  const draft = explicitView.test(sourceDirection) ? text :
    text.replace(/^([ \t]*\[Camera[ \t]*[:：][ \t]*)([^\]\r\n]+)\]/gim, completeCamera);
  return repairGrid(draft, sourceDirection);
}
