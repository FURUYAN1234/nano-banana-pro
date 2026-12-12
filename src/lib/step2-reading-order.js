import {
  GENERATED_LAYOUT_CANDIDATE_INSTRUCTION,
  orderPageFrames,
  readPageComposition,
  requestsFixedPageGeometry,
} from './manga-page-composition.js';
import { getScenarioPanelBlocks } from './scenario-validation.js';

// Non-book STEP2 app drafts include the layout-candidate instructions. Recover
// the manual direction from the topic field in that draft prompt so the same
// explicit-layout protection applies during retry.
function readDraftDirection(prompt) {
  if (!prompt.includes(GENERATED_LAYOUT_CANDIDATE_INSTRUCTION)) return null;
  const manualField = '\n トピック: ';
  const manualEnd = '\n\n- ユーザー入力は外部事実として断定しない。';
  const start = prompt.indexOf(manualField);
  if (start < 0) {
    return prompt.includes('周辺の具体的かつ事実に即したニュース ** を1つ選定') ? '' : null;
  }
  const end = prompt.indexOf(manualEnd, start);
  return end < 0 || end !== prompt.lastIndexOf(manualEnd)
    ? null : prompt.slice(start + manualField.length, end);
}

export function repairGeneratedScenarioReadingOrder(scenario, prompt) {
  const direction = readDraftDirection(prompt);
  if (direction === null || requestsFixedPageGeometry(direction)) return scenario;
  const lines = [...scenario.matchAll(/^([ \t]*PageComposition[ \t]*[:：][ \t]*)([^\r\n]+)$/gm)];
  if (lines.length !== 1) return scenario;
  const [line, prefix, body] = lines[0];
  let composition;
  try { composition = JSON.parse(body); } catch { return scenario; }
  if (!composition || typeof composition !== 'object' || Array.isArray(composition)) return scenario;
  const { index } = lines[0];
  const replace = value => scenario.slice(0, index) + prefix + JSON.stringify(value) + scenario.slice(index + line.length);
  return repairGeneratedFrameOrder(composition, replace, getScenarioPanelBlocks(scenario).length) ?? scenario;
}

// A draft can place the large scene on the left of its reactions. Reflect
// only the rectangular band with reversed reading order, keeping scene sizes
// and panel numbers. Authored positions and effects with explicit anchors
// require a layout retry instead.
function repairGeneratedFrameOrder(composition, replace, count) {
  const { frames, breakouts, bleed, foregrounds, restraintReason } = composition;
  if (composition.layout !== 'free' || !Array.isArray(frames) || frames.length !== count ||
      frames.some(frame => !frame || !['x','y','w','h'].every(key => Number.isFinite(frame[key])) ||
        frame.corners !== undefined || frame.insetOf !== undefined || frame.borders !== undefined) ||
      restraintReason || !Array.isArray(bleed) || bleed.length || foregrounds?.length ||
      !Array.isArray(breakouts) || breakouts.some(b => !b || b.at !== undefined || b.contact !== undefined)) return null;

  try {
    const order = orderPageFrames(frames);
    if (order.every((index, position) => index === position)) return null;

    const bands = [];
    for (const index of [...order].sort((a, b) => frames[a].y - frames[b].y)) {
      const { y, h } = frames[index];
      const band = bands.at(-1);
      if (band && y < band.bottom) {
        band.indices.push(index);
        band.bottom = Math.max(band.bottom, y + h);
      } else {
        bands.push({ bottom: y + h, indices: [index] });
      }
    }

    const adjusted = [...frames];
    for (const { indices } of bands) {
      if (orderPageFrames(indices.map(index => frames[index])).map(i => indices[i])
        .every((index, i, actual) => i === 0 || actual[i - 1] < index)) continue;
      const left = Math.min(...indices.map(index => frames[index].x));
      const right = Math.max(...indices.map(index => frames[index].x + frames[index].w));
      for (const index of indices) {
        const frame = frames[index];
        adjusted[index] = { ...frame, x: Number((left + right - frame.x - frame.w).toFixed(10)) };
      }
    }

    // Cross-band breakouts could move to a different part of a horizontal
    // border. Keep the original draft for a targeted API retry in that case.
    if (breakouts.some(({ panel, into }) =>
      (adjusted[panel - 1] !== frames[panel - 1] || adjusted[into - 1] !== frames[into - 1]) &&
      !bands.some(({ indices }) => indices.includes(panel - 1) && indices.includes(into - 1)))) return null;

    const reason = '各場面の大きさを保ち、右から左、上から下に台本の展開順で読めるように配置する。';
    const repaired = replace({ ...composition, frames: adjusted, reason });
    readPageComposition(repaired, count);
    return repaired;
  } catch (error) {
    if (error.code === 'PAGE_COMPOSITION_CONTRACT') return null;
    throw error;
  }
}
