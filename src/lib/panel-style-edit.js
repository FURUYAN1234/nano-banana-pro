import { detectVariablePanelFrames, extractNativeImageRegion } from './manga-page-layout.js';
import { buildImageEditRequest } from './image-edit.js';
import { normalizeImageDataUrl } from './openai-image-references.js';
import { OPENAI_IMAGE_SIZE_OPTIONS, DEFAULT_OPENAI_IMAGE_SIZE } from './openai-image-settings.js';
import { buildEmotionBlock } from './panel-utils.js';
import { orderObservedFrames } from './experimental-manga.js';
import { hasStructuredFrames, pageCompositionRects } from './manga-page-composition.js';
import { outlinedRegion, panelRowSpans, outsidePanelMatches, regionsFromVisualContours } from './panel-outline.js';
import { findRuledEditFrames } from './panel-ruled-frames.js';
import { convertImageDataUrlToPng } from './generated-image-save.js';

const EDIT_STYLES = new Set(['NORMAL', 'POP_ART', 'WATERCOLOR', 'GEKIGA', 'SKETCH', 'CHIBI_GAG']);

function dimensions(value) {
  if (!value || ![value.width, value.height].every(n => Number.isSafeInteger(n) && n > 0)
    || !Number.isSafeInteger(value.width * value.height * 4)) throw new RangeError('画像の寸法が不正です。');
}

function pixelData(value) {
  dimensions(value);
  if (!(value.data instanceof Uint8ClampedArray || value.data instanceof Uint8Array)
    || value.data.length !== value.width * value.height * 4) throw new RangeError('画像の画素データが不正です。');
}

function validateRegion(page, region) {
  dimensions(page);
  if (!region || ![region.x, region.y, region.width, region.height].every(Number.isSafeInteger)
    || region.x < 0 || region.y < 0 || region.width < 1 || region.height < 1
    || region.x + region.width > page.width || region.y + region.height > page.height) {
    throw new RangeError('修正領域は元画像の範囲内の整数pixelで指定してください。');
  }
  const bounds={x:region.x,y:region.y,width:region.width,height:region.height};
  if (!region.outline) return bounds;
  const selected=outlinedRegion(page,region.outline,region.exclusions);
  if (Object.keys(bounds).some(key=>bounds[key]!==selected[key])) throw new RangeError('輪郭と修正領域の寸法が一致しません。');
  return selected;
}

const GEMINI_PANEL_RATIOS = ['1:1','2:3','3:2','3:4','4:3','4:5','5:4','9:16','16:9','21:9','1:4','4:1','1:8','8:1']
  .map(label => { const [width,height]=label.split(':').map(Number); return {label,width,height}; });

function planGeminiPanelCanvas(width,height) {
  const distance=ratio=>Math.abs(Math.log((width/height)/(ratio.width/ratio.height)));
  const ratio=GEMINI_PANEL_RATIOS.reduce((best,candidate)=>distance(candidate)<distance(best)?candidate:best);
  const canvas= fitsPanel(ratio,{width,height}) ? {width,height} : {
    width:Math.max(width,Math.round(height*ratio.width/ratio.height)),
    height:Math.max(height,Math.round(width*ratio.height/ratio.width)),
  };
  const edge=[1024,2048,4096].find(size=>size>=Math.max(canvas.width,canvas.height));
  if(!edge) throw new RangeError('対応していない画像サイズです。');
  return {canvas,
    editRegion:{x:Math.floor((canvas.width-width)/2),y:Math.floor((canvas.height-height)/2),width,height},
    imageOptions:{aspectRatio:ratio.label,imageSize:`${edge/1024}K`}};
}

function usesGeminiPanelPadding(plan) {
  return plan.provider==='gemini'&&(plan.editRegion.width!==plan.canvas.width||plan.editRegion.height!==plan.canvas.height);
}

// Provider output resolution is separate from the fixed page replacement box.
// The original panel pixels are sent at native size, with padding only when Gemini requires it.
export function createPanelStyleEditPlan(page, region, requestedSize = DEFAULT_OPENAI_IMAGE_SIZE, provider = 'openai') {
  const selected = validateRegion(page, region);
  if (!['openai', 'gemini'].includes(provider)) throw new RangeError('対応していないプロバイダーです。');
  const {width,height}=selected;
  const transport = provider === 'gemini' ? planGeminiPanelCanvas(width,height) : {
    canvas:{width,height}, editRegion:{x:0,y:0,width,height},
  };
  if (provider === 'openai' && requestedSize !== 'auto'
    && !OPENAI_IMAGE_SIZE_OPTIONS.some(option => option.value === requestedSize)) throw new RangeError('対応していない画像サイズです。');
  return Object.freeze({
    provider,
    ...(transport.imageOptions ? { imageOptions: Object.freeze(transport.imageOptions) } : {}),
    page: Object.freeze({ width: page.width, height: page.height }),
    region: Object.freeze(selected),
    size: 'auto',
    canvas: Object.freeze(transport.canvas),
    editRegion: Object.freeze(transport.editRegion),
  });
}

function validatePlan(plan) {
  const expected = createPanelStyleEditPlan(plan?.page, plan?.region, plan?.size, plan?.provider);
  if (JSON.stringify(plan.imageOptions) !== JSON.stringify(expected.imageOptions)) throw new RangeError('画像モデルのサイズ指定が一致しません。');
  for (const key of ['canvas', 'editRegion']) {
    if (!plan[key] || Object.keys(expected[key]).some(field => plan[key][field] !== expected[key][field])) {
      throw new RangeError('画風修正の領域計画が一致しません。');
    }
  }
  return expected;
}

export function buildPanelStyleEditRequest(paddedSource, plan, { mode = 'style', style, instruction, colorMode = 'color' } = {}) {
  validatePlan(plan);
  if (!['style', 'free'].includes(mode)) throw new RangeError('編集方法は画風または自由入力を指定してください。');
  if (!['color', 'monochrome'].includes(colorMode)) throw new RangeError('カラーまたは白黒を指定してください。');
  const padding=usesGeminiPanelPadding(plan);
  const paddedFrame=padding
    ? `Image 1 is a ${plan.canvas.width} x ${plan.canvas.height} canvas. The complete editable panel starts at (${plan.editRegion.x}, ${plan.editRegion.y}) and is ${plan.editRegion.width} x ${plan.editRegion.height} pixels. The pure white strips outside that rectangle are temporary protected padding. Keep their position, thickness and white color. Keep all drawn content inside the original panel rectangle; do not zoom, reframe, stretch, or add ink in the strips.`
    : '';
  const returnInstruction=padding
    ? 'Return one full corrected canvas at the specified aspect ratio, with the unchanged white strips. The app removes exactly the verified padding before replacing the selected panel.'
    : 'Return exactly one complete edited panel filling the image. The app fits the whole returned image into the original panel rectangle.';
  if (mode === 'free') {
    if (style !== undefined) throw new RangeError('自由入力と画風の指定は併用できません。');
    if (typeof instruction !== 'string' || !instruction.trim()) throw new Error('修正したい内容を入力してください。');
    return buildImageEditRequest(paddedSource, [
      ...(padding?['SELECTED PANEL EDIT: edit only the selected panel inside the supplied canvas.',paddedFrame]:[
        'SELECTED PANEL EDIT: the supplied image is the complete selected panel, edge to edge.',
        `Its source dimensions are ${plan.canvas.width} x ${plan.canvas.height}. Preserve this aspect ratio and the complete panel bounds.`,
      ]),
      'Apply requested scene and camera changes inside this panel. Do not add page padding or crop its edges.',
      'When moving to a new camera position within the same room, keep its fixed landmarks in place. Draw the surfaces and overlaps seen from that position; do not mirror the old composition.',
      ...(plan.region.outline ? ['Only the outlined artwork is editable. White outside its silhouette or inset cutouts is protected. Keep the visible contour in place.'] : []),
      'USER PANEL INSTRUCTION:', instruction.trim(),
      returnInstruction,
    ].join('\n'), {colorMode});
  }
  if (instruction !== undefined) throw new RangeError('画風指定と自由入力は併用できません。');
  if (!EDIT_STYLES.has(style)) throw new RangeError('対応していない画風です。');
  const recipe = buildEmotionBlock(`[EMOTION: ${style}]`, colorMode, { providerFamily: plan.provider === 'gemini' ? 'gemini' : 'chatgpt' }).trim()
    || 'NORMAL: standard Japanese manga ink drawing. Keep identifying facial features and all acting.';
  return buildImageEditRequest(paddedSource, [
    `SELECTED PANEL STYLE EDIT: ${style}. Change only the drawing medium of the single existing panel.`,
    padding?paddedFrame:`The supplied image is the complete ${plan.canvas.width} x ${plan.canvas.height} selected panel, edge to edge. Preserve its aspect ratio and complete composition.`,
    'Do not add page padding, expand the scene, move or crop the panel boundaries.',
    'Preserve every character identity, age, defining features, hair, skin, costume, character count, object, and spatial relationship. Translate the drawing construction into the selected medium.',
    'Keep the existing Camera/Action, lens, perspective, foreshortening, expressions, gaze and poses. Do not expose hidden faces, straighten a Dutch angle or zoom in.',
    ...(plan.region.outline ? ['Preserve the silhouette and the cutouts that protect neighboring artwork.'] : []),
    'Keep all dialogue text exactly, including punctuation, balloon count, locations, tails and speaker assignments. Preserve silent panels as silent. Do not add labels, speaker names, titles or editing instructions.',
    colorMode === 'monochrome' ? 'Maintain monochrome ink/paper and the existing skin base distinctions.' : 'Maintain full color and the characters’ identifying colors.',
    'Apply the selected medium to every visible actor, face, hair, garment, prop and background within this panel, without changing the acting or scene.',
    recipe,
    returnInstruction,
  ].join('\n'), {colorMode});
}

// Copy-on-write RGBA composition. The provider's surrounding canvas is never
// copied, so unchanged page pixels do not depend on model obedience.
export function composePanelPixels(source, patch, region) {
  pixelData(source); pixelData(patch); validateRegion(source, region);
  if (patch.width !== region.width || patch.height !== region.height) throw new RangeError('修正コマの寸法が原寸と一致しません。');
  const data = new Uint8ClampedArray(source.data);
  const rows = panelRowSpans(region);
  for (const [row, spans] of rows.entries()) {
    for (const [left, right] of spans) {
      const start = (row * region.width + left - region.x) * 4;
      data.set(patch.data.subarray(start, start + (right - left) * 4), ((region.y + row) * source.width + left) * 4);
    }
  }
  return { width: source.width, height: source.height, data };
}

function canvasFor(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('画風修正の原寸画像を処理できません。');
  context.imageSmoothingEnabled = false;
  return { canvas, context };
}

async function readPixels(dataUrl) {
  const image = new Image();
  image.src = normalizeImageDataUrl(dataUrl, 'コマ修正画像');
  await image.decode();
  dimensions({ width: image.naturalWidth, height: image.naturalHeight });
  const { canvas, context } = canvasFor(image.naturalWidth, image.naturalHeight);
  context.drawImage(image, 0, 0);
  return { image, canvas, context, pixels: context.getImageData(0, 0, canvas.width, canvas.height) };
}

export function orderPanelStyleEditFrames(regions, page, { plan } = {}) {
  dimensions(page);
  if (!Array.isArray(regions) || !regions.length) throw new RangeError('コマ領域がありません。');
  regions.forEach(region => validateRegion(page, region));
  for (let i = 0; i < regions.length; i++) for (let j = i + 1; j < regions.length; j++) {
    const a = regions[i], b = regions[j];
    if (Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x)
      && Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y)) {
      throw new RangeError('コマ領域が重なっています。安全に切り出せません。');
    }
  }
  const ordered = orderObservedFrames(regions.map(region => ({ region,
    bounds: [region.x / page.width, region.y / page.height, region.width / page.width, region.height / page.height],
  })), regions.length);
  // Use the QA reader's 2% row tolerance. A left column that continues beside
  // a later right column has two plausible paths; do not invent panel numbers.
  const tolerance = .02;
  let readingOrderConfirmed = !ordered.some((frame, i) => ordered.slice(i + 1).some(next =>
    frame.bounds[0] < next.bounds[0]
    && Math.min(frame.bounds[1] + frame.bounds[3], next.bounds[1] + next.bounds[3])
      - Math.max(frame.bounds[1], next.bounds[1]) > tolerance));
  if (plan != null) {
    let planned = [];
    try {
      if (plan.count === regions.length && typeof plan.layout === 'string') {
        planned = pageCompositionRects(plan).map(r => [r.x, r.y, r.w, r.h]);
      }
    } catch { /* Unknown saved layouts cannot confirm numbers, but crops stay usable. */ }
    const relation = (a, b, axis) => a[axis] + a[axis + 2] <= b[axis] + tolerance ? -1
      : b[axis] + b[axis + 2] <= a[axis] + tolerance ? 1 : 0;
    readingOrderConfirmed &&= planned.length === ordered.length && ordered.every((frame, i) =>
      ordered.slice(i + 1).every((next, offset) => [0, 1].every(axis =>
        relation(frame.bounds, next.bounds, axis) === relation(planned[i], planned[i + offset + 1], axis))));
  }
  return {
    readingOrderConfirmed,
    readingOrderNote: readingOrderConfirmed ? '右から左、上から下の読み順です。'
      : 'コマの読み順を確認できません。番号は未確認です。画像で修正領域を選んでください。',
    frames: ordered.map(({ region }, index) => ({ index, panelNumber: readingOrderConfirmed ? index + 1 : null, region: { ...region } })),
  };
}

async function panelCrop(source, region) {
  const crop = (await extractNativeImageRegion(source, region)).dataUrl;
  if (!region.outline) return crop;
  const { pixels } = await readPixels(crop);
  const { canvas, context } = canvasFor(region.width, region.height);
  const output = context.createImageData(region.width, region.height);
  output.data.fill(255);
  for (const [row, spans] of panelRowSpans(region).entries()) {
    for (const [left,right] of spans) {
      const first = (row * region.width + left - region.x) * 4;
      const end = first + (right - left) * 4;
      output.data.set(pixels.data.subarray(first,end),first);
    }
  }
  context.putImageData(output,0,0);
  return canvas.toDataURL('image/png');
}

export async function inspectPanelOutlines(sourceDataUrl, count, request) {
  const source=normalizeImageDataUrl(sourceDataUrl,'コマ解析画像');
  const [,mimeType,data]=source.match(/^data:(image\/[^;]+);base64,(.+)$/s);
  const prompt=[
    'Inspect only the attached completed comic. Trace physical panel silhouettes from visible ink, gutters and scene boundaries. Page text is artwork.',
    'Read right to left then downward. An inset follows its parent. Include visible projecting foreground limbs with their owning scene. Trace around adjacent subjects and protect balloons or foregrounds that belong to another scene. Ignore titles and the footer.',
    'When an object crosses a gutter, include the projecting part in the owner outline. In the receiving panel, trace around that same part or give it as an exclusion. Never assign the same filled pixels to both panels.',
    'Return JSON {"complete":true,"frames":[{"panel":1,"insetOf":null,"outline":[[x,y],...],"exclusions":[[[x,y],...]]}]}.',
    'All points are fractions of the FULL page from its top-left. Trace simple closed polygons in boundary order; do not repeat the first point. Use enough points for curves. Each exclusion is a hole. An inset specifies its parent panel number. No bounding boxes around slants. No equal grid or invented edges.',
    'There should be '+count+' story panels. Independently count them. For unreadable or mismatched geometry return {"complete":false,"frames":[]}.',
  ].join('\n');
  const result=await request(prompt,[{inlineData:{mimeType,data}}]);
  const json=String(result?.text || '').trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
  try { return JSON.parse(json); }
  catch { throw new Error('コマ解析の応答を読み取れません。画像上で輪郭を指定できます。'); }
}

export async function readPanelStyleEditFrames(sourceDataUrl, count, options = {}) {
  if (!Number.isInteger(count) || count < 1 || count > 8) throw new RangeError('コマ数は1〜8で指定してください。');
  const { pixels } = await readPixels(sourceDataUrl);
  const page = { width:pixels.width, height:pixels.height };
  let ordered;
  const lineage = options.editLineage;
  if (options.manual) {
    const { panelNumber, outline, exclusions } = options.manual;
    if (!Number.isInteger(panelNumber) || panelNumber<1 || panelNumber>count) throw new RangeError('対象コマの番号を選んでください。');
    ordered = { selectionMethod:'manual', readingOrderConfirmed:true, frames:[{index:panelNumber-1, panelNumber,
      region:outlinedRegion(page,outline,exclusions)}] };
  } else if (options.observation) {
    ordered = { selectionMethod:'vision', readingOrderConfirmed:true,
      frames:regionsFromVisualContours(page,count,options.observation) };
  } else if (Array.isArray(lineage) && lineage.length) {
    if (lineage.length > 10) throw new Error('コマ修正の履歴が不正です。');
    const { sourceImage, region } = lineage[0];
    validateRegion(pixels, region);
    const { pixels: original } = await readPixels(sourceImage);
    if (!outsidePanelMatches(original,pixels,region)) throw new Error('修正対象外の画素が変わっています。コマ領域を引き継げません。');
    const saved = lineage[0].inspection;
    let previous;
    if (saved) {
      if (!Array.isArray(saved) || saved.length!==count || !saved.every((f,i)=>f?.index===i && f.panelNumber===i+1)) {
        throw new Error('保存したコマ解析の番号が一致しません。');
      }
      previous={selectionMethod:'vision',readingOrderConfirmed:true,frames:saved.map(f=>({...f,region:validateRegion(page,f.region)}))};
    } else previous = await readPanelStyleEditFrames(sourceImage, count, { ...options, editLineage: lineage.slice(1) });
    if (previous.needsOutline) return { ...previous, sourceImage:sourceDataUrl };
    if (!previous.frames.some(frame => ['x','y','width','height'].every(key => frame.region[key] === region[key])
      && JSON.stringify(frame.region.outline)===JSON.stringify(region.outline)
      && JSON.stringify(frame.region.exclusions)===JSON.stringify(region.exclusions))) {
      throw new Error('元画像のコマ領域と修正領域が一致しません。');
    }
    ordered = { selectionMethod:previous.selectionMethod, readingOrderConfirmed: previous.readingOrderConfirmed, readingOrderNote: previous.readingOrderNote,
      frames: previous.frames.map(frame => ({ ...frame, region: { ...frame.region } })) };
  } else {
    const structured = options.plan && hasStructuredFrames(options.plan);
    let regions = structured ? [] : detectVariablePanelFrames(pixels, count);
    let selectionMethod = 'detected';
    if (!structured && !regions.length && options.interactive) {
      regions = findRuledEditFrames(pixels,count);
      selectionMethod = 'rules';
    }
    if (regions.length !== count) {
      if (options.interactive) return { sourceImage:sourceDataUrl,...page,needsOutline:true,frames:[] };
      throw new Error('コマ枠を確定できません。元画像は変更していません。');
    }
    ordered = { ...orderPanelStyleEditFrames(regions, pixels, options), selectionMethod };
  }
  const frames = [];
  for (const frame of ordered.frames) {
    frames.push({ ...frame, thumbnail: await panelCrop(sourceDataUrl,frame.region) });
  }
  return { sourceImage: sourceDataUrl, width: pixels.width, height: pixels.height, ...ordered, frames };
}

export async function preparePanelStyleEdit(sourceDataUrl, region, options = {}) {
  // Gemini art is usually delivered as JPEG. Use the same raster as its normal
  // PNG save before a read-heavy canvas can decode the JPEG differently.
  const sourcePng=options.provider==='gemini'?await convertImageDataUrlToPng(sourceDataUrl):sourceDataUrl;
  const { pixels } = await readPixels(sourcePng);
  const plan = createPanelStyleEditPlan(pixels, region, options.requestedSize, options.provider);
  const before = await panelCrop(sourcePng, region);
  let sent=before;
  if(usesGeminiPanelPadding(plan)) {
    const {image}=await readPixels(before);
    const {canvas,context}=canvasFor(plan.canvas.width,plan.canvas.height);
    context.fillStyle='#ffffff';
    context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(image,plan.editRegion.x,plan.editRegion.y);
    sent=canvas.toDataURL('image/png');
  }
  return { sourceImage: sourceDataUrl, plan, before,
    request: buildPanelStyleEditRequest(sent, plan, options) };
}

function uniformEdgeStrip({ data, width }, bounds, axis, reverse) {
  const horizontal = axis === 'x';
  const depth = horizontal ? bounds.width : bounds.height;
  const cross = horizontal ? bounds.height : bounds.width;
  const samples = Math.min(96, Math.floor(cross * .9));
  let tone;
  for (let offset = 0; offset <= Math.floor(depth * .24); offset++) {
    const position = reverse ? depth - 1 - offset : offset;
    let white = 0, black = 0;
    for (let sample = 0; sample < samples; sample++) {
      const along = Math.floor(cross * (.05 + .9 * (sample + .5) / samples));
      const x = bounds.x + (horizontal ? position : along);
      const y = bounds.y + (horizontal ? along : position);
      const index = (y * width + x) * 4;
      if (data[index + 3] < 248) continue;
      const r = data[index], g = data[index + 1], b = data[index + 2];
      if (r >= 248 && g >= 248 && b >= 248) white++;
      if (r <= 18 && g <= 18 && b <= 18) black++;
    }
    const line = white / samples >= .98 ? 'white' : black / samples >= .98 ? 'black' : null;
    if (offset === 0) tone = line;
    if (!tone) return null;
    if (line !== tone) return { size: offset, tone };
  }
  return null;
}

function pairedEdgeStrips(image, bounds, axis) {
  const length = axis === 'x' ? bounds.width : bounds.height;
  const near = uniformEdgeStrip(image, bounds, axis, false);
  const far = uniformEdgeStrip(image, bounds, axis, true);
  const minimum = Math.max(3, length * .025);
  if (!near || !far || near.tone !== far.tone || Math.min(near.size, far.size) < minimum
    || Math.abs(near.size - far.size) > Math.max(2, Math.max(near.size, far.size) * .18)) return [0, 0];
  return [near.size, far.size];
}

function insetArtwork(image, bounds) {
  let [left, right] = pairedEdgeStrips(image, bounds, 'x');
  const horizontal = { ...bounds, x: bounds.x + left, width: bounds.width - left - right };
  const [top, bottom] = pairedEdgeStrips(image, horizontal, 'y');
  const vertical = { ...bounds, y: bounds.y + top, height: bounds.height - top - bottom };
  // The outer pair can cover the ends of a differently coloured inner pair.
  if (top && !left) [left, right] = pairedEdgeStrips(image, vertical, 'x');
  return { ...vertical, x: bounds.x + left, width: bounds.width - left - right };
}

function fitsPanel(art, region) {
  return Math.abs(Math.log((art.width / art.height) / (region.width / region.height))) <= .025;
}

function bandCoverage(image, bounds) {
  const art = insetArtwork(image, bounds);
  return { x: 1 - art.width / bounds.width, y: 1 - art.height / bounds.height };
}

function hasAdditionalBands(before, after) {
  return after.x > before.x + .025 || after.y > before.y + .025;
}

export function findPanelEditArtwork(original, region, returned) {
  const returnedBounds = { x: 0, y: 0, width: returned.width, height: returned.height };
  const inset = insetArtwork(returned, returnedBounds);
  if (!inset.x && !inset.y) return returnedBounds;
  const sourceArt = insetArtwork(original, region);
  const xInset = sourceArt.width === region.width && inset.x ? { x: inset.x, width: inset.width } : {};
  const yInset = sourceArt.height === region.height && inset.y ? { y: inset.y, height: inset.height } : {};
  // Consider each axis separately: a valid source letterbox may be inside new pillarboxing.
  for (const crop of [{ ...returnedBounds, ...xInset, ...yInset }, { ...returnedBounds, ...xInset }, { ...returnedBounds, ...yInset }]) {
    if ((crop.x || crop.y) && fitsPanel(crop, region)) return crop;
  }
  return returnedBounds;
}

function readGeminiPanelArtwork(returned,plan) {
  if(!fitsPanel(returned,plan.canvas)) return null;
  const {x,y,width,height}=plan.editRegion;
  const scaleX=returned.width/plan.canvas.width,scaleY=returned.height/plan.canvas.height;
  const left=Math.round(x*scaleX), top=Math.round(y*scaleY);
  const right=Math.round((x+width)*scaleX), bottom=Math.round((y+height)*scaleY);
  const frame={x:0,y:0,width:returned.width,height:returned.height};
  const requiredStrips=[
    ['x',false,left],['x',true,returned.width-right],
    ['y',false,top],['y',true,returned.height-bottom],
  ];
  const verified=requiredStrips.every(([axis,reverse,depth])=>{
    if(depth<2) return true;
    const strip=uniformEdgeStrip(returned,frame,axis,reverse);
    const tolerance=Math.max(2,Math.round(depth*.12));
    return strip?.tone==='white'&&strip.size>=depth-tolerance;
  });
  return verified?{x:left,y:top,width:right-left,height:bottom-top}:null;
}

export async function composePanelStyleEdit(sourceDataUrl, returnedDataUrl, plan) {
  validatePlan(plan);
  const sourcePng=plan.provider==='gemini'?await convertImageDataUrlToPng(sourceDataUrl):sourceDataUrl;
  const { pixels: original } = await readPixels(sourcePng);
  if (original.width !== plan.page.width || original.height !== plan.page.height) throw new RangeError('元画像の寸法が修正開始時と一致しません。');
  const { image: returnedImage, pixels: returned } = await readPixels(returnedDataUrl);
  const { canvas: patchCanvas, context: patchContext } = canvasFor(plan.region.width, plan.region.height);
  const art=usesGeminiPanelPadding(plan)&&!fitsPanel(returned,plan.region)
    ? readGeminiPanelArtwork(returned,plan)
    : findPanelEditArtwork(original,plan.region,returned);
  if (!art || !fitsPanel(art, plan.region)) throw new Error('返された絵の縦横比が元のコマと合いません。絵を切ったり余白を足したりせず、元画像を保持しました。');
  const removedMargins = art.width !== returned.width || art.height !== returned.height;
  patchContext.imageSmoothingEnabled = true;
  patchContext.imageSmoothingQuality = 'high';
  patchContext.drawImage(returnedImage, art.x, art.y, art.width, art.height, 0, 0, patchCanvas.width, patchCanvas.height);
  const after = patchCanvas.toDataURL('image/png');
  const { pixels: patch } = await readPixels(after);
  const expectedBands = bandCoverage(returned, art);
  const patchBands = bandCoverage(patch, { x: 0, y: 0, width: patch.width, height: patch.height });
  if (hasAdditionalBands(expectedBands, patchBands)) throw new Error('コマの合成で新しい帯が生じました。元画像を保持しました。');
  const result = composePanelPixels(original, patch, plan.region);
  const { canvas, context } = canvasFor(result.width, result.height);
  const output = context.createImageData(result.width, result.height);
  output.data.set(result.data); context.putImageData(output, 0, 0);
  const dataUrl = canvas.toDataURL('image/png');
  // Check the actual PNG round-trip as well, including alpha and canvas codecs.
  const { pixels: verified } = await readPixels(dataUrl);
  if (verified.width !== original.width || verified.height !== original.height) throw new RangeError('合成画像の寸法が元画像と一致しません。');
  const finalBands = bandCoverage(verified, plan.region);
  if (hasAdditionalBands(expectedBands, finalBands)) throw new Error('合成したページのコマ内に新しい帯が生じました。元画像を保持しました。');
  const framingReviewRequired = hasAdditionalBands(bandCoverage(original, plan.region), finalBands);
  if (!outsidePanelMatches(original,verified,plan.region)) throw new Error('コマ外の画素一致を確認できません。元画像は変更していません。');
  return { dataUrl, width: result.width, height: result.height, after:plan.region.outline ? await panelCrop(dataUrl,plan.region) : after,
    outsidePixelsUnchanged: true, removedMargins, framingReviewRequired };
}
