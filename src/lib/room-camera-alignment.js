import { classifyCameraElevation, isFisheyeCamera } from './composition-variety.js';

const RAD = Math.PI / 180;
const round = value => Math.round(value * 1e8) / 1e8;
const normalizeRoll = value => ((value % 360 + 540) % 360) - 180;
const contradiction = /俯瞰|フカン|見下ろ|ハイアングル|アオリ|煽り|見上げ|ローアングル|high[ -]angle|low[ -]angle|look(?:ing)? (?:down|up)/i;
const rollSign = /(反時計回り|左回り|counter[ -]?clockwise|anti[ -]?clockwise|時計回り|右回り|\bclockwise\b)/i;
const rollTerm = /ダッチ(?:アングル)?|ロール(?:角)?|dutch(?:[ -]angle)?|\broll(?:ed)?\b|cant(?:ed)? (?:shot|angle)|tilted horizon/i;

export function readRoomCameraText(panel) {
  return String(panel ?? '').match(/^[ \t]*\[Camera\s*[:：]\s*([^\]]+)\]/im)?.[1].trim()
    ?? String(panel ?? '').match(/^[ \t]*Camera\s*[:：]\s*([^\r\n]+)/im)?.[1].trim()
    ?? '';
}

function explicitLens(text) {
  const fields = [...text.matchAll(/(?:水平(?:画角|視野角)|horizontal (?:field(?: of view)?|fov)|\bhfov)\s*(?:[:=]|は|を|約|of|\s)*(\d+(?:\.\d+)?)\s*(?:度|°|deg(?:rees?)?)?/gi)].map(match=>Number(match[1]));
  const opticalText = text.replace(/\b35\s*mm\s*(?:判(?:換算)?|換算|format(?: equivalent)?|equivalent(?: focal length)?)\s*(?:で|の|:|is|of)?(?=\s*\d+(?:\.\d+)?\s*mm\b)/gi,'');
  const focal = [...opticalText.matchAll(/(\d+(?:\.\d+)?)\s*mm\b(?:\s*(?:相当|換算|equivalent))?(?=\s*(?:[。、,.；;]|$|の?(?:広角|望遠|長焦点|短焦点|標準|レンズ|で|に|へ)|lens|wide[ -]angle|telephoto))/gi)].map(match=>Number(match[1]));
  if (fields.some(value=>value <= 0 || value >= 180) || focal.some(value=>value <= 0)) return null;
  const fov = fields[0] ?? (focal.length ? 2 * Math.atan(18/focal[0]) / RAD : undefined);
  if (fields.some(value=>Math.abs(value-fov)>1) || focal.some(value=>Math.abs(2*Math.atan(18/value)/RAD-fov)>2.5)) return null;
  const wide = /広角|wide[ -]angle|短焦点/i.test(text);
  const tele = /望遠|telephoto|long[ -](?:focal length|lens)|長焦点/i.test(text);
  if (wide && tele) return null;
  if (fov !== undefined) return {fov:round(fov)};
  if (wide) return /超広角|ultra[ -]?wide/i.test(text) ? {min:74,max:140,preferred:90} : {min:58,max:140,preferred:74};
  if (tele) return /超望遠|super[ -]?telephoto/i.test(text) ? {min:1,max:21,preferred:15} : {min:1,max:36,preferred:24};
  if (/標準(?:レンズ|画角)|normal lens|standard lens/i.test(text)) return {min:36,max:60,preferred:45};
  return {};
}

function explicitRoll(text, current) {
  if (/(?:no (?:camera |image )?(?:roll|dutch)|(?:傾き|ロール)(?:なし|無し|0度)|水平を保|level horizon)/i.test(text)) return {roll:0};
  const clauses = text.split(/[。、,;；\n]/).filter(clause=>rollTerm.test(clause)||rollSign.test(clause)||
    /(?:画面|カメラ|地平線|鉛直|窓柱|水平)[^。]{0,20}(?:傾く|傾け|傾斜)/i.test(clause));
  if (!clauses.length) return {};
  const signed = clauses.map(clause=>rollSign.exec(clause)?.[1]).filter(Boolean)
    .map(word=>/反時計|左回り|counter|anti/i.test(word)?-1:1);
  if (!signed.length) {
    for (const clause of clauses) {
      const side = clause.match(/([左右])(?:へ|に)(?:約\s*)?(?:\d+(?:\.\d+)?\s*(?:度|°))?(?:少し|軽く)?(?:傾く|傾け|傾斜)/)?.[1];
      if (side) signed.push(side==='右'?1:-1);
    }
  }
  const matches = clauses.flatMap(clause=>[...clause.replace(/(?:俯角|仰角|真上|真下)\s*(?:[:=約]\s*)?\d+(?:\.\d+)?\s*(?:度|°)/g,'')
    .matchAll(/([+-]?\d+(?:\.\d+)?)\s*(?:度|°|deg(?:rees?)?)/gi)].map(match=>match[1]));
  const values = matches.map(Number);
  if (new Set(signed).size>1 || new Set(values).size>1 || values.some(value=>Math.abs(value)>180)) return null;
  const value = values[0];
  const sign = signed[0] ?? (matches[0]?.startsWith('-') ? -1 : matches[0]?.startsWith('+') ? 1 : Math.sign(current ?? 0));
  if (value===0) return {roll:0};
  if (!sign || (value===undefined && !current)) return null;
  return {roll:sign*Math.abs(value ?? current)};
}

function explicitPitch(text, pitch) {
  const top = /真俯瞰|真上(?:から|90\s*(?:度|°)?)|(?:鉛直|垂直)(?:真)?下(?:向き|に)|(?:真下(?:に|を)(?:見る|見下ろ|捉え|撮))|directly overhead|straight down|\bnadir\b/i.test(text);
  const bottom = /真下から(?:真上|垂直)|(?:鉛直|垂直)(?:真)?上(?:向き|に)|straight up|\bzenith view\b/i.test(text);
  const level = /(?:水平(?:に|へ)(?:見る|撮る|向け|構え)|(?:光軸|視線|レンズ|向き)(?:は|を|が)水平|level sightline|horizontal (?:optical axis|aim)|aim(?:ed|ing)? level)/i.test(text);
  const degrees = [...text.matchAll(/(俯角|仰角|look(?:ing)? down|look(?:ing)? up|downward pitch|upward pitch)\s*(?:(?:[:=]|約|は|で|of|about)\s*)*(\d+(?:\.\d+)?)\s*(?:度|°|deg(?:rees?)?)/gi)]
    .map(([,direction,value]) => Number(value)*(/俯角|down/i.test(direction)?-1:1));
  if (top) degrees.push(-90);
  if (bottom) degrees.push(90);
  if (level) degrees.push(0);
  if (degrees.some(value=>Math.abs(value)>90 || Math.abs(value-degrees[0])>1)) return null;
  if (degrees.length) return {pitch:degrees[0]};
  const normalized = text.replace(/フカン/g,'俯瞰').replace(/低い(?:広角|望遠)/g,'低い位置から');
  const elevation = classifyCameraElevation(normalized);
  if (elevation==='eye') return {pitch:0};
  if (elevation==='unspecified') return contradiction.test(text) ? null : {};
  const sign = elevation==='high' ? -1 : 1;
  const mild = /(?:緩い|浅い|軽い|弱い|わずか|少し|gentle|slight|shallow)/i.test(text);
  const steep = /(?:急角度|極端な|強い(?:俯瞰|アオリ)|強い角度|steep|extreme)/i.test(text);
  const min = steep ? 34 : mild ? 3 : 8;
  if (pitch*sign >= min && Math.abs(pitch)<89) return {};
  return {pitch:sign*(steep ? 48 : mild ? 10 : 25)};
}

// Camera tags describe the current panel. Camera-relative cast directions
// cannot be converted to world axes without a fixed actor orientation.
export function alignRoomViewCamera(view, panel, { floorY = 0, requireCamera = false } = {}) {
  const camera = readRoomCameraText(panel);
  if (!camera) return requireCamera ? null : view;
  if (isFisheyeCamera(camera)) return null;
  const text = camera.normalize('NFKC')
    .replace(/(?:広角|望遠|超広角|標準レンズ|フカン|俯瞰|アオリ)(?:ではなく|ではない|を避け(?:る)?|なし|無し)|俯角\s*\d+(?:\.\d+)?\s*(?:度|°)(?:ではなく|ではない)|(?:no|without)\s+(?:a\s+)?(?:wide[ -]angle|telephoto|high[ -]angle|low[ -]angle)\b/gi,'');
  const [dx,dy,dz] = view.from.map((value,index)=>value-view.at[index]);
  const run = Math.hypot(dx,dz);
  const distance = Math.hypot(run,dy);
  const currentPitch = Math.atan2(-dy,run)/RAD;
  const angle = explicitPitch(text,currentPitch);
  const lens = explicitLens(text);
  const roll = explicitRoll(text,view.rollDeg);
  if (!angle || !lens || !roll) return null;
  const orthographic = /(?:正投影|直交投影|平行投影|orthographic|parallel projection)/i.test(text);
  if (orthographic && /広角|望遠|wide[ -]angle|telephoto/i.test(text)) return null;
  // Focal distance and aim survive corrections. Azimuth remains in the same
  // world direction. Vertical shots use the shared world +X screen-right basis.
  let {from,hfov} = view;
  if (angle.pitch!==undefined && Math.abs(angle.pitch-currentPitch) > 1e-6) {
    if (Math.abs(angle.pitch)===90) {
      from = [view.at[0],round(view.at[1] - Math.sign(angle.pitch)*distance),view.at[2]];
    } else {
      if (run<1e-8) return null;
      let elevation = angle.pitch;
      if (view.at[1]-Math.sin(elevation*RAD)*distance<floorY && view.from[1]>=floorY) {
        // A qualitative upward angle can get shallower, provided the lens stays inside the scene.
        if (/仰角\s*[:=約]?\s*\d|look(?:ing)? up\s+\d|upward pitch\s+\d/i.test(text)) return null;
        elevation = Math.asin((view.at[1]-floorY)/distance)/RAD;
        if (elevation < 3) return null;
      }
      const scale = distance*Math.cos(elevation*RAD)/run;
      from = [round(view.at[0]+dx*scale),round(view.at[1]-Math.sin(elevation*RAD)*distance),round(view.at[2]+dz*scale)];
    }
  }
  if (Math.abs(angle.pitch)===90 && from[1]<floorY && view.from[1]>=floorY) return null;
  if (lens.fov!==undefined) hfov = lens.fov;
  else if (lens.preferred!==undefined && !(hfov>=lens.min && hfov<=lens.max)) hfov = lens.preferred;
  const rollDeg = roll.roll ?? (view.rollDeg===undefined ? undefined : normalizeRoll(view.rollDeg));
  return {...view,from,...(hfov===undefined?{}:{hfov}),...(rollDeg===undefined?{}:{rollDeg}),
    ...(orthographic?{projection:'orthographic'}:{})};
}
