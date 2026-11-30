import { getScenarioPanelBlocks } from './scenario-validation.js';
import { OPENAI_IMAGE_PROMPT_MAX_CHARS, normalizeImagePromptForMultipart } from './image-prompt-budget.js';
import { classifyCameraElevation } from './composition-variety.js';

const triple = value => Array.isArray(value) && value.length === 3
  && value.every(n => Number.isFinite(n) && Math.abs(n) <= 100000);
const label = value => typeof value === 'string' && value.trim().length > 0
  && value.length <= 72 && !/[\r\n]/.test(value);
const difference = (a, b) => a.map((n, i) => n - b[i]);
const dot = (a, b) => a.reduce((sum, n, i) => sum + n * b[i], 0);

// Intersect the eye-to-landmark segment with an explicitly supplied opaque box.
// A blocked centre is evidence about that point, never about the entire silhouette.
function hitDistance(eye, ray, box) {
  let near = 0, far = 1;
  for (let i = 0; i < 3; i++) {
    const low = box.center[i] - box.size[i] / 2 - eye[i];
    const high = low + box.size[i];
    if (Math.abs(ray[i]) < 1e-10) {
      if (low > 0 || high < 0) return Infinity;
    } else {
      const a = low / ray[i], b = high / ray[i];
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
      if (near >= far) return Infinity;
    }
  }
  return near < 1 - 1e-8 && far > 0 ? near : Infinity;
}

export function projectRoomView(layout, view, {placeOnScreen = true} = {}) {
  if (!label(layout?.id) || view?.room !== layout.id) throw new Error('RoomView の部屋名を RoomLayout と一致させてください。');
  const anchors = layout.anchors;
  if (!Array.isArray(anchors) || !anchors.length || anchors.length > 24 || anchors.some(item =>
    !label(item?.name) || !triple(item.center) || (item.size !== undefined && (!triple(item.size) || item.size.some(v => v <= 0))))
    || new Set(anchors.map(item => item.name)).size !== anchors.length) throw new Error('RoomLayout の目印には一意の名前、中心座標、必要なら正の寸法を指定してください。');
  if (!triple(view.from) || !triple(view.at)) throw new Error('撮影地点と注視点を3つの数値で指定してください。');
  if (view.hfov !== undefined && (!Number.isFinite(view.hfov) || view.hfov <= 0 || view.hfov >= 180)) throw new Error('水平画角は0度より大きく180度未満で指定してください。');
  if (view.rollDeg !== undefined && !Number.isFinite(view.rollDeg)) throw new Error('ロール角は度単位の数値で指定してください。');
  const cutaway = view.cutaway ?? [];
  if (!Array.isArray(cutaway) || cutaway.some(name => !anchors.some(a => a.name === name && a.kind === 'wall'))) throw new Error('取り外す壁は RoomLayout の壁から選んでください。');
  const direction = difference(view.at, view.from);
  const length = Math.hypot(...direction);
  if (!length) throw new Error('撮影地点と注視点には異なる座標を指定してください。');
  const forward = direction.map(value => value / length);
  const horizontal = Math.hypot(forward[0], forward[2]);
  // Looking straight up/down uses world +X for screen right.
  const right = horizontal > 1e-8 ? [-forward[2] / horizontal, 0, forward[0] / horizontal] : [1, 0, 0];
  const up = [right[1]*forward[2]-right[2]*forward[1], right[2]*forward[0]-right[0]*forward[2], right[0]*forward[1]-right[1]*forward[0]];
  // Positive roll rotates the *image* clockwise. Camera position and ray tests stay fixed.
  const roll = ((view.rollDeg ?? 0) % 360) * Math.PI / 180;
  const screenRight = right.map((value, i) => value * Math.cos(roll) + up[i] * Math.sin(roll));
  const halfWidth = view.hfov === undefined ? null : Math.tan(view.hfov * Math.PI / 360);
  const objects = anchors.filter(item => !cutaway.includes(item.name));
  const solid = objects.filter(item => item.size);
  return objects.map(item => {
    const sightline = difference(item.center, view.from);
    const distance = dot(sightline, forward);
    if (distance <= 0) return {name:item.name, side:'outside'};
    let side = 'ahead';
    if (placeOnScreen && halfWidth !== null) {
      const position = dot(sightline, screenRight) / (distance * halfWidth);
      if (Math.abs(position) > 1) return {name:item.name, side:'outside'};
      side = Math.abs(position) < .08 ? 'center' : position < 0 ? 'left' : 'right';
    }
    let nearest = Infinity, occludedBy;
    for (const box of solid) {
      if (box === item) continue;
      const t = hitDistance(view.from, sightline, box);
      if (t < nearest) { nearest = t; occludedBy = box.name; }
    }
    return occludedBy ? {name:item.name, side, occludedBy} : {name:item.name, side};
  });
}

function taggedData(text, tag) {
  const lines = String(text).split(/\r?\n/).filter(line => line.trimStart().startsWith(tag + ':'));
  if (!lines.length) return null;
  if (lines.length === 1 && lines[0].length <= 12000) {
    try { return JSON.parse(lines[0].slice(lines[0].indexOf(':') + 1)); } catch { /* report the author-facing tag */ }
  }
  throw new Error(tag + ' は有効なJSONを1行で指定してください。');
}

function facesBack(previous, view) {
  if (!previous || previous.room !== view.room) return false;
  const [ax,,az] = difference(previous.at, previous.from);
  const [bx,,bz] = difference(view.at, view.from);
  const lengths = Math.hypot(ax, az) * Math.hypot(bx, bz);
  return lengths > 1e-8 && (ax * bx + az * bz) / lengths < -.5;
}

function describeRoomCamera(view, camera) {
  const [dx, dy, dz] = difference(view.at, view.from);
  const pitch = Math.round(Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI);
  const authored = classifyCameraElevation(camera);
  const calculated = pitch === 0 ? 'eye' : pitch > 0 ? 'low' : 'high';
  const cues = [];
  // The room may have been mapped approximately. A scripted shot takes priority.
  if (authored === 'unspecified' || authored === calculated) {
    cues.push(pitch === 0 ? 'level sightline' : `looking ${pitch > 0 ? 'up' : 'down'} ${Math.abs(pitch)}°`);
  }
  if (view.hfov !== undefined) cues.push(`horizontal field ${view.hfov}°`);
  if (view.rollDeg !== undefined) {
    const roll = view.rollDeg % 360;
    cues.push(roll === 0 ? 'zero image roll'
      : `image roll ${Math.abs(roll)}° ${roll > 0 ? 'clockwise' : 'counterclockwise'}`);
  }
  return cues.join(', ');
}

function mappedRoomShots(scenario) {
  if (!String(scenario ?? '').includes('RoomView:')) return [];
  const layout = taggedData(scenario, 'RoomLayout');
  const shots = [];
  let previous;
  for (const panel of getScenarioPanelBlocks(scenario, {includeRoomData:true})) {
    const view = taggedData(panel.text, 'RoomView');
    if (!view) { previous = undefined; continue; }
    // A regular long-lens shot can exclude a landmark that is still in front of the eye.
    // A prose-only roll, however, has no known angle from which to compute a screen side.
    const camera = panel.text.match(/\[Camera\s*[:：]([^\]\n]+)\]/i)?.[1];
    const artisticTilt = /ダッチ|傾[けいきく]|傾斜|ロール|回転|斜めに傾|dutch|cant(?:ed)?\b|roll\b|tilted horizon/i.test(panel.text);
    const placeOnScreen = view.rollDeg !== undefined || (Boolean(camera) && !artisticTilt);
    const landmarks = projectRoomView(layout, view, {placeOnScreen});
    const reveals = [];
    if (previous?.view.room === view.room) {
      for (const landmark of landmarks) {
        if (landmark.occludedBy || landmark.side === 'outside' || landmark.side === 'ahead') continue;
        const blocker = previous.landmarks.find(item => item.name === landmark.name)?.occludedBy;
        if (blocker) reveals.push({panel:panel.num, landmark:landmark.name, previousBlocker:blocker});
      }
    }
    const shot = {num:panel.num, view, landmarks, reveals, reverse:facesBack(previous?.view, view), cameraCue:describeRoomCamera(view, camera)};
    shots.push(shot);
    previous = shot;
  }
  return shots;
}

export function getRoomRevealChecks(scenario) {
  return mappedRoomShots(scenario).flatMap(shot => shot.reveals);
}

export function buildRoomViewNotes(scenario) {
  const notes = mappedRoomShots(scenario).map(({num, landmarks, reveals, reverse, cameraCue}) => {
    const labels = landmarks.map(({name, side, occludedBy}) => {
      const reveal = reveals.find(item => item.landmark === name);
      const sightline = occludedBy ? ' (centre hidden by ' + JSON.stringify(occludedBy) + ')'
        : reveal ? ' (now clear of ' + JSON.stringify(reveal.previousBlocker) + '; show the same identifiable landmark when the story reveals it)' : '';
      return JSON.stringify(name) + ' ' + side + sightline;
    });
    const turn = reverse ? 'reverse view: show the side of the room now facing the lens. ' : '';
    return 'P' + num + ': ' + turn + labels.join(', ') + (cameraCue ? '. ' + cameraCue + '.' : '');
  });
  return notes.length ? ['[ROOM VIEW NOTES — do not print]', 'Fixed background landmarks only. Outside means the landmark centre falls outside this shot. Ahead gives bearing only. Follow the panel’s authored lens and roll. Keep the visible cues for the authored movement, including its origin and direction, frame breakouts, exaggerated foreshortening and motion blur. A hidden centre can leave an edge visible.', ...notes].join('\n') : '';
}

export function appendRoomViewNotes(preparedPrompt, scenario) {
  const notes = buildRoomViewNotes(scenario);
  if (!notes || preparedPrompt.includes(notes)) return preparedPrompt;
  const candidate = preparedPrompt + '\n' + notes;
  // Leave room for the Web export's final newline and the multipart serializer.
  // Never shorten a camera instruction, effect or line of dialogue to fit an optional note.
  return normalizeImagePromptForMultipart(candidate + '\n').length <= OPENAI_IMAGE_PROMPT_MAX_CHARS
    ? candidate : preparedPrompt;
}
