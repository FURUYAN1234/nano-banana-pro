import {
  GENERATED_LAYOUT_CANDIDATE_INSTRUCTION,
  INSET_EDGE_EPSILON,
  orderPageFrames,
  readPageComposition,
  requestsFixedPageGeometry,
} from './manga-page-composition.js';
import { getScenarioPanelBlocks } from './scenario-validation.js';

// A text-only review can omit unchanged layout settings when it rewrites the
// script. Copy only absent metadata from the already accepted source. Explicit
// changes, ambiguous directives and invalid layouts still go to validation.
export function inheritOmittedPageCompositionFields(original, candidate) {
  const prior = readPageComposition(original, getScenarioPanelBlocks(original).length);
  if (!prior) return candidate;
  const lines = [...candidate.matchAll(/^([ \t]*PageComposition[ \t]*[:：][ \t]*)([^\r\n]+)$/gm)];
  if (lines.length !== 1) return candidate;
  const { 0: line, 1: prefix, 2: json, index } = lines[0];
  let composition;
  try { composition = JSON.parse(json); } catch { return candidate; }
  if (!composition || typeof composition !== 'object' || Array.isArray(composition)) return candidate;
  const omitted = ['heroPanels', 'breakouts', 'bleed', 'foregrounds', 'restraintReason']
    .filter(field => Object.hasOwn(prior, field) && !Object.hasOwn(composition, field));
  if (!omitted.length) return candidate;
  for (const field of omitted) composition[field] = prior[field];
  return candidate.slice(0, index) + prefix + JSON.stringify(composition) + candidate.slice(index + line.length);
}

const GENERATED_INSET_GAP = .001;
const GENERATED_BLEED_MARGIN = .02;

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

export function repairGeneratedScenarioLayout(scenario, prompt) {
  const direction = readDraftDirection(prompt);
  if (direction === null || requestsFixedPageGeometry(direction)) return scenario;
  const lines = [...scenario.matchAll(/^([ \t]*PageComposition[ \t]*[:：][ \t]*)([^\r\n]+)$/gm)];
  if (lines.length !== 1) return scenario;
  const [line, prefix, body] = lines[0];
  let composition;
  try { composition = JSON.parse(body); } catch { return scenario; }
  if (!composition || typeof composition !== 'object' || Array.isArray(composition)) return scenario;
  if (composition.restraintReason) return scenario;
  const { index } = lines[0];
  const replace = value => scenario.slice(0, index) + prefix + JSON.stringify(value) + scenario.slice(index + line.length);
  const count = getScenarioPanelBlocks(scenario).length;
  return repairGeneratedFrameMargins(composition, replace, count)
    ?? repairGeneratedFrameOrder(composition, replace, count)
    ?? scenario;
}

// Generated rectangles can touch the host outline after decimal rounding.
// Keep the inset's size and only translate by the clearance needed at that edge.
function insetAxis(start, size, hostStart, hostSize, perpendicularSize) {
  const startGap = start - hostStart;
  const endGap = hostStart + hostSize - (start + size);
  if (Math.min(startGap, endGap) < -GENERATED_INSET_GAP - Number.EPSILON) return null;
  if (Math.min(startGap, endGap) * perpendicularSize > INSET_EDGE_EPSILON) return start;
  if (hostSize - size < 2 * GENERATED_INSET_GAP) return null;
  const first = hostStart + GENERATED_INSET_GAP;
  const last = hostStart + hostSize - size - GENERATED_INSET_GAP;
  return Number(Math.min(Math.max(start, first), last).toFixed(10));
}

const plainRectangle = frame => frame && frame.corners === undefined && frame.borders === undefined
  && ['x', 'y', 'w', 'h'].every(key => Number.isFinite(frame[key]));

function extendGeneratedBleed(frame, edges) {
  if (!plainRectangle(frame) || frame.insetOf !== undefined || !Array.isArray(edges)) return frame;
  const nearPageEdge = distance => distance > 1e-6 && distance <= GENERATED_BLEED_MARGIN + Number.EPSILON;
  const right = frame.x + frame.w;
  const bottom = frame.y + frame.h;
  const x = edges.includes('left') && nearPageEdge(frame.x) ? 0 : frame.x;
  const y = edges.includes('top') && nearPageEdge(frame.y) ? 0 : frame.y;
  const endX = edges.includes('right') && nearPageEdge(1 - right) ? 1 : right;
  const endY = edges.includes('bottom') && nearPageEdge(1 - bottom) ? 1 : bottom;
  if (x === frame.x && y === frame.y && endX === right && endY === bottom) return frame;
  return { ...frame, x, y, w: Number((endX - x).toFixed(10)), h: Number((endY - y).toFixed(10)) };
}

function repairGeneratedFrameMargins(composition, replace, count) {
  const { layout, frames, bleed, breakouts } = composition;
  if (layout !== 'free' || !Array.isArray(frames) || frames.length !== count
    || !Array.isArray(bleed) || !Array.isArray(breakouts)) return null;
  // Leave explicit crossings between distinct panels on their original edges.
  const crossingPanels = new Set(breakouts.flatMap(crossing => [crossing?.panel, crossing?.into]));
  const bleedEdges = new Map(bleed.map(entry => [entry?.panel, entry?.edges]));
  const extended = frames.map((frame, index) => crossingPanels.has(index + 1)
    ? frame : extendGeneratedBleed(frame, bleedEdges.get(index + 1)));
  const adjusted = extended.map((frame, index) => {
    if (!Number.isInteger(frame?.insetOf) || crossingPanels.has(index + 1)) return frame;
    const host = extended[frame.insetOf - 1];
    if (!plainRectangle(host) || !plainRectangle(frame) || index === frame.insetOf - 1
      || host.insetOf !== undefined) return frame;

    const x = insetAxis(frame.x, frame.w, host.x, host.w, host.h);
    const y = insetAxis(frame.y, frame.h, host.y, host.h, host.w);
    return x === null || y === null || (x === frame.x && y === frame.y) ? frame : { ...frame, x, y };
  });
  if (adjusted.every((frame, index) => frame === frames[index])) return null;
  const repaired = replace({ ...composition, frames: adjusted });
  try {
    readPageComposition(repaired, count);
    return repaired;
  } catch (error) {
    if (error.code === 'PAGE_COMPOSITION_CONTRACT') return null;
    throw error;
  }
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
