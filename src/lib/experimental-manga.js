import {normalizeBookPromptMetadata,bookPromptContext} from './book-prompt-metadata.js';
import { EXPERIMENTAL_LAYOUTS, experimentalLayoutOptions, experimentalLayout, pageCompositionRects, readPageComposition, applyPageComposition, pageCompositionRendering, renderExpressiveBorder, pageCompositionForeground, pageCompositionReview, requiredMotionBlurChecks, inspectCompositionChecks, observesMissingNamedBreakout, observesClearUnblurredContour, observedForegroundBodies, breakoutEdge, breakoutTiming, pageCastScope, breakoutFrameDirections, sharedFrameEdge, hasStructuredFrames, orderPageFrames, requestsFixedPageGeometry } from './manga-page-composition.js';
export { EXPERIMENTAL_LAYOUTS, experimentalLayoutOptions, experimentalLayout } from './manga-page-composition.js';
import { getScenarioPanelBlocks, stripRoomViewMetadata, validateMangaScenario, formatMangaScenarioValidationIssue, getScenarioPanelCountRange, userRequestsEyeLevel } from './scenario-validation.js';
import { buildBookPresentation } from './book-presentation.js';
import { readBookPageMode } from './page-production-contract.js';
import { collectCastNameEntries, collectDialogueQuotes, extractActionOnly, extractDialogueOnly, extractEmotionStyle, cleanCastList, stripWeightTags, CONTACT_DETAIL_CAST_RULE, extractCastLimitRule, buildActorMediumInstruction, buildIdentityMatrix, buildNormalPanelRendering, resolveScriptedReferenceRoles, buildScriptedReferenceRoleInstruction } from './panel-utils.js';
import { buildImageQualityContract, FUNCTIONAL_SURFACE_ORIENTATION_LOCK, OBJECT_GEOMETRY_LOCK, BODY_ACTING_BASELINE, EXPRESSIVE_DIRECTION, FUNCTIONAL_SURFACE_PROJECTION_RULE, HEAD_VOLUME_LOCK, readDirectionalBlurIntent, buildMotionEffectRules, SCRIPTED_CAMERA_AND_MOTION_QA, SHARED_PROJECTION_QA, SHARED_PROJECTION_SUBJECT, groundSharedProjection, SKIN_LIGHTING, WARDROBE_COMPONENT_LOCK, WARDROBE_COMPONENT_LOCK_COMPACT } from './shared-image-quality.js';
import { COMPACT_EMOTION_STYLES, GEKIGA_FACE_CONSTRUCTION, SYSTEM_VERSION } from './constants.js';
import { extractScenarioTitle, buildMangaWatermark, PROMPT_PROVIDER_FAMILIES, normalizePromptProviderFamily, buildMonochromePanelInkLock } from './prompt-assembler.js';
import { translateMonochromeCompilerRules } from './monochrome-compiler-prose.js';
import { NORMAL_COLOR_G_PEN, MONOCHROME_IMAGE_QUALITY_CONTRACT, MONOCHROME_FOCAL_READABILITY, MONOCHROME_EMOTION_STYLES, MONOCHROME_RENDERING_LOCK_COMPACT, sanitizeMonochromeSourceDescription, MONOCHROME_FINAL_CHROMA_AUDIT_COMPACT, MONOCHROME_REFERENCE_SEPARATION, MONOCHROME_QA_RULE } from './manga-render-mode.js';
import { ensureWebPromptTrailingNewline, splitWebPromptForPaste } from './web-prompt-chunks.js';
import { buildRenderOptionsContract, buildRenderOptionsQa, readRenderOptions, buildProtectedCastContract, allowsWatermarkOverlap, hasVisibleWatermarks, DEFAULT_LEFT_WATERMARK, readFooterLettering, COPYRIGHT_MOSAIC_TARGET_SCOPE, pageTitleSuppression } from './render-options.js';
import { createApiError, formatApiErrorDetails, getApiErrorInfo, sanitizeErrorMessage } from './api-errors.js';
import { selectImageQualityCandidate, runPageImageQuality, isMaterialImageQualityIssue } from './image-quality-failsafe.js';
import { inspectImageDimensions, extractNativeImageRegion, inspectVariablePanelFrames } from './manga-page-layout.js';
import { extractPanelCastContracts, castInventoryIssues, groundWardrobeIssue, WARDROBE_CONTINUITY_QA_CONTRACT } from './image-quality-qa.js';
import { gestureDrawingDirection, LIMB_REACH_AND_GRIP, LIMB_AND_SCENE_QA, SCENE_CONTINUITY_QA, WARDROBE_AND_PROP_QA } from './shared-image-quality.js';
import { classifyCameraElevation, getPanelShotExecution, sharePanelShotExecution } from './composition-variety.js';
import { assertImagePromptBudget, normalizeImagePromptForMultipart, OPENAI_IMAGE_PROMPT_MAX_CHARS } from './image-prompt-budget.js';
import { withScenarioBalloonLayoutRecovery } from './prompt-assembly-recovery.js';
import { readExplicitOutfit, hasScopedOutfitAssignment, OUTFIT_SCOPE_CONTRACT } from './seasonal-outfit.js';
import { withImageReviewCancellation } from './api-work-cancellation.js';
import { VERTICAL_DIALOGUE_GEOMETRY, buildVerticalLetteringColumns, MANGA_LETTERING_REPAIR_RULES } from './bubble-text.js';
import { parseCollectiveSpeaker, collectiveMemberKeys } from './panel-utils.js';
import { inspectBalloonOwnership } from './manga-balloon-ownership.js';
import { inspectHeadInventory } from './manga-head-inventory.js';
import { buildCastRepairConservation } from './manga-cast-repair.js';
import { inspectDepictedFigures } from './manga-depicted-figures.js';
import { allowsPanelSpeedLines, buildMangaSfxLettering } from './manga-sfx.js';
import { REDRAW_SCRIPT_START, REDRAW_SCRIPT_END } from './final-prompt-review-contract.js';
import { isMonologueCaptionRoute } from './manga-monologue-lettering.js';
import { clockDialDirection } from './clock-dial.js';
import { buildReaderRevealImageLock } from './final-panel-staging.js';
import { mangaStagePlanDirection, normalizeMangaStage } from './manga-stage.js';

const fail = message => { throw new Error(`実験的コマ割り: ${message}`); };
const cancelled = signal => { if (signal?.aborted) throw new DOMException('実験を停止しました。', 'AbortError'); };
const direction = (text, name) => String(text).match(new RegExp(`\\[${name}:\\s*([^\\]]+)\\]`, 'i'))?.[1]?.trim() || '';

export const EXPERIMENTAL_PROMPT_REVISION = 84;
const EXPERIMENTAL_INSPECTION_VERSION = 12;
const EXPERIMENTAL_PROMPT_SOFT_TARGET_CHARS = 15000;
export const READING_FLOW_DIRECTION = `READING FLOW WITH ACTING: preserve camera strength, drawing quality, style, expression and dramatic energy. 最初の吹き出し→主動作/反応→次コマへ、場面に根拠のある視線・身振り・道具の向き・奥行き・明暗・余白で誘導。矢印、強制左向き整列、同一ポーズは禁止。読みやすさのために遠近や演技を弱めず、後ろ姿を振り向かせず、必要人物/道具を消さず、全コマを静かにしない。焦点の大胆な強調と明瞭なコマ間を両立。{cameraRule}Characters never look at the viewer or camera lens; 視線は場面内の人/物/出来事へ。正面顔だけでカメラ目線と判定せず、動機のある首向き/表情、隠れた目、手元接写を保持。任意の誘導が物語と競合したら誘導を省き、物語の勢いは残す。`;
export const ACTION_PERSPECTIVE = '通常の拳・膝は頭幅程度が目安。強い遠近指定ではレンズに従い近景を大胆に大きく。顔・動作・接点を隠さない。';
export const ACTION_STAGING_DIRECTION = 'ACTION STAGING: 主役は表情と身振りが一目で読める大きさに。顔から手足まで自然な比率と短縮を保つ。' + ACTION_PERSPECTIVE + '高速の見せ場は姿勢・軌道と背景の奥行きで勢いを出す。必要な接点と元の身体のつながりを明瞭にする。視点やレンズは台本の指定を保つ。効果線・残像・衝撃の描き文字は動線と同じ向きの補助に使う。残像は動く輪郭や物体の軌跡として描き、独立した身体を増やさない。描き込みは主役・接点へ集め、非焦点は明暗の大きな面と余白で抜く。静止の間と素早い山場の差を出し、頼まれていない会話・静止へ速度効果を足さない。';
export const EXPERIMENTAL_VISUAL_EFFECTS = Object.freeze({
  hero_scale: {label:'見せ場を大きく',instruction:'HERO SCALE: use the allocated frame generously for the decisive gesture and expression, with depth from the scripted lens, pose and overlapping planes. Scale the whole figure together; keep facial acting legible. Preserve required full-body crops and every scripted prop; never enlarge a face by replacing the required Camera.'},
  foreground_depth: {label:'手前・奥の対比',instruction:'FOREGROUND DEPTH: useful nonessential near/far planes visibly defocused; focal acting sharp. Keep Camera/Action, setting shapes, ownership, required text/contact/reactions; deep focus/abstraction wins. Never invent props.'},
  diagonal_frame: {label:'斜めのコマ枠',instruction:'DIAGONAL FRAME: use a mildly slanted frame edge inside its allocated rectangle, preserving a clear white gutter and the planned right-to-left reading slot. This is a border treatment, not permission to change Camera, add panels, clip required feet or cross an outer page edge.'},
  silent_pause: {label:'無言の間',silentOnly:true,instruction:'SILENT PAUSE: let a specific eye-line, held gesture or tiny reaction create a beat of silence. No added dialogue, caption, event or epilogue; retain the source moment.'},
  match_cut: {label:'同じ形でつなぐ',instruction:'MATCH CUT: connect adjacent moments of the same source beat through the existing prop silhouette, gesture or direction. Keep object identity/state and chronology; do not repeat the identical frozen pose or weaken an anchor Camera.'},
  motion_trail: {label:'動きの軌跡',instruction:'MOTION TRAIL: use directional streaks and, only for a moving prop, faint transparent trailing outlines behind its ONE current solid position. No extra solid props, cloned people, detached or repeated limbs. Preserve the actual action and its receiver.'},
  silhouette: {label:'シルエット',silentOnly:true,instruction:'SILHOUETTE: use a recognizable silhouette and readable negative shapes for a brief silent reaction. Retain hairstyle, wardrobe outline, pose and ownership. Keep the source art medium; do not conceal the anchor shot or invent a new lighting/time/weather event.'},
  negative_space: {label:'余白で見せる',silentOnly:true,instruction:'NEGATIVE SPACE: leave purposeful uncluttered space WITHIN this panel around the visible reaction, using the source sky/background. Do not enlarge outer page margins or erase the required setting or action.'},
  impact_background: {label:'背景で勢いを出す',instruction:'IMPACT BACKGROUND: in this frame, simplify background details into medium-appropriate directional marks around the focal action. Retain spatial anchors and story props, no printed effect words, invented explosion or changed source rendering medium.'},
  rim_light: {label:'輪郭の光',instruction:'RIM LIGHT: if supported by the existing light source, use a restrained edge highlight to separate the actor from the background. Do not invent sunset, change time/weather, uniformly darken faces or replace the source art style. Omit when physically unsupported.'},
});

function readingFlowDirection(source) {
  const authoredEyeLevel = source.panels.filter(panel=>classifyCameraElevation(panel.camera)==='eye').map(panel=>'P'+panel.id);
  const cameraRule = authoredEyeLevel.length
    ? `Eye-level is required only for ${authoredEyeLevel.join(', ')} as explicitly written in the accepted scenario. Other panels keep their scripted higher or lower projection.`
    : 'No eye-level shots: 座位/ちび人物にも明確な高低差を設け、顔・体・背景の上面/下面を投影。';
  return READING_FLOW_DIRECTION.replace('{cameraRule}',cameraRule);
}

function readCaptionRoutes(panelText, count) {
  const lines = [...panelText.matchAll(/^[ \t]*BalloonLayout[ \t]*[:：][ \t]*(.+)$/gim)];
  if (lines.length !== 1) return [];
  let layout;
  try { layout = JSON.parse(lines[0][1]); } catch { return []; }
  if (!Array.isArray(layout) || layout.length !== count) return [];
  return layout.map(item => isMonologueCaptionRoute(item?.route ?? item?.tail));
}

export function readExperimentalSource({ scenario, bookMetadata, castList, colorMode, userDirection='', allowScenarioQualityWarning=false, scenarioMode='experimental-manga', geminiVisualDirection=false }) {
  const composition=readPageComposition(scenario,getScenarioPanelBlocks(scenario).length);
  const valid = validateMangaScenario(scenario, castList, {scenarioMode, planMissingLayout: geminiVisualDirection && !bookMetadata});
  // 通常4コマと同じく、台詞なしの警告は原文を保持して継続する。
  // コマ構造と壊れた台詞は、警告継続が許可されていても受け付けない。
  if (!valid.structuralValid || valid.invalidDialogue.length || (!valid.ok && !allowScenarioQualityWarning)) {
    const code = !valid.structuralValid ? 'PANEL_STRUCTURE_CONTRACT'
      : valid.invalidDialogue.length ? 'DIALOGUE_SYNTAX' : 'DIALOGUE_CONTRACT';
    throw Object.assign(new Error(`実験的コマ割り: ${formatMangaScenarioValidationIssue(valid)}`), { code });
  }
  // Validate every camera before a malformed balloon can trigger paid recovery.
  const sourcePanels = getScenarioPanelBlocks(scenario).map(panel => {
    const camera = direction(panel.text, 'Camera');
    if (!camera) fail(`${panel.num}コマ目にCamera指定がありません。`);
    if (!readBookPageMode(scenarioMode) && classifyCameraElevation(camera) === 'eye' && !userRequestsEyeLevel(userDirection, panel.num)) fail(`${panel.num}コマ目: 実験モードではアイレベルを使用できません。俯瞰またはアオリで指定してください。`);
    return {...panel,camera};
  });
  const dialogue = [];
  const panels = sourcePanels.map(panel => {
    const {camera} = panel;
    const entries = extractDialogueOnly(panel.text, castList, { forImagePrompt: true, asEntries: true });
    const captionRoutes = readCaptionRoutes(panel.text, entries.length);
    const dialogueIds = entries.map((entry, index) => {
      const id = dialogue.length;
      dialogue.push({ id, sourcePanel: panel.num, speaker: entry.speaker, text: entry.text,
        ...(captionRoutes[index] ? { letteringKind:'caption' } : {}) });
      return id;
    });
    // Match the shared four-panel interpretation; keep authored emotion/acting in text.
    return { id: panel.num, header:panel.header, text: panel.text, camera, style: extractEmotionStyle(panel.text, ''), dialogueIds };
  });
  const withoutThought=stripRoomViewMetadata(scenario).replace(/<thought>[\s\S]*?<\/thought>/gi,'');
  const context=withoutThought.slice(0,withoutThought.indexOf(panels[0].header)).trim();
  const approvedBookMetadata=normalizeBookPromptMetadata(bookMetadata);
  return { scenario, scenarioMode, ...(approvedBookMetadata?{bookMetadata:approvedBookMetadata}:{}), context:bookPromptContext(context.replace(/^\s*PageComposition\s*[:：].*$/gm,'').trim(),approvedBookMetadata), castList, colorMode, panels, dialogue, userDirection, composition };
}

const authoredLetteringLine = /^[ \t]*(地の文|終了表記)[ \t]*[:：][ \t]*「([^\r\n]+)」[ \t]*[。]?[ \t]*\r?$/gm;

function authoredPanelAction(panel,castList) {
  const action=extractActionOnly(panel.text.replace(authoredLetteringLine,''),castList).trim();
  return action==='Characters interacting dynamically based on dialogue.'?'':action;
}

function frameLettering(panelText) {
  return [...panelText.matchAll(authoredLetteringLine)].map(([, kind, value]) => {
    const placement = kind === '地の文' ? 'narration caption' : 'ending mark';
    return `\nPrint this ${placement} once outside speech balloons: ${JSON.stringify(value)}.`;
  }).join('');
}

// Preserve unrecognized prose verbatim; only known structural tags are removed.
// Dialogue references are lossless and prevent printing source speech twice.
function experimentalStoryFacts(source) {
  let marker='source-dialogue:';
  while(source.scenario.includes(marker)) marker='_'+marker;
  return source.panels.map(panel=>{
    const body = panel.text.slice(panel.header.length);
    const quotes = collectDialogueQuotes(body.replace(/『/g, '「').replace(/』/g, '」'));
    let content=body.replace(/\[(?:Camera|EMOTION):\s*[^\]\r\n]+\]/gi, (tag, offset) =>
      quotes.some(({ start, end }) => offset >= start && offset < end) ? tag : '')
      .replace(authoredLetteringLine,'')
      .replace(/^\s*BalloonLayout\s*[:：].*$/gim,'').trim();
    const entries=panel.dialogueIds.map(id=>source.dialogue[id]).sort((a,b)=>b.text.length-a.text.length);
    // One pass keeps repeated/sub-string speech from corrupting other references.
    if(entries.length) {
      const escaped=entries.map(d=>d.text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
      content=content.replace(new RegExp(escaped.join('|'),'g'),text=>`<${marker}${entries.find(d=>d.text===text).id}>`);
    }
    return `Source beat ${panel.id} (facts only, not a panel layout):\n${content}`;
  });
}

export function experimentalLayoutFingerprint(plan) {
  return JSON.stringify(pageCompositionRects(plan).map(rect=>
    Object.fromEntries(Object.entries(rect).map(([key,value])=>[key,Math.round(value*1e6)/1e6]))));
}

export function summarizeExperimentalLayouts(results) {
  return results.filter(({plan})=>Number.isInteger(plan?.count)&&plan.count>=4&&plan.count<=8
    &&(plan.count!==4||plan.composition)
    &&(plan.layout==='free'||experimentalLayoutOptions(plan.count).some(option=>option.id===plan.layout))).slice(-6)
    .map(({plan})=>({count:plan.count,layout:plan.layout,geometry:experimentalLayoutFingerprint(plan)}));
}

function requiredSpanningPanels(source) {
  return source.panels.filter(panel=>String(panel.camera).split(/[。;；\n]/).some(clause=>{
    const request=clause.match(/縦長(?:の|一枚(?:の)?)?(?:コマ|パネル)|縦[2２二]段[^。;；]{0,20}(?:連結|またぐ|跨ぐ|ぶち抜き)|(?:tall|vertical|two[ -]row)[ -](?:spanning[ -])?(?:frame|panel)/i);
    if(!request) return false;
    const suffix=clause.slice(request.index+request[0].length);
    return !/^\s*(?:には?しない|にせず|は(?:禁止|不要|使わない)|を(?:禁止|使わない)|(?:でも|も)(?:よい|良い|可|OK)|は任意)/i.test(suffix);
  })).map(panel=>panel.id);
}

function sourceLayoutOptions(source) {
  if(source.composition?.layout==='free')return [{id:'free',label:'シナリオで設計した自由配置',frames:source.composition.frames}];
  const required=requiredSpanningPanels(source);
  return experimentalLayoutOptions(source.panels.length).filter(option=>{
    if(source.composition && option.id!==source.composition.layout)return false;
    const spans=spanningPanelGroups(experimentalLayout(source.panels.length,option.id)).map(group=>group[0]+1);
    return required.every(panel=>spans.includes(panel));
  });
}

export function buildExperimentalPlanPrompt(source, {recentLayouts=[]}={}) {
  const count=source.panels.length;
  const layouts=sourceLayoutOptions(source),spanning=requiredSpanningPanels(source);
  const stageDirection=mangaStagePlanDirection(source.scenario);
  if(!layouts.length) throw Object.assign(new Error('明示された縦連結コマを保てる配置がありません。指定を省略せず配置を見直してください。'),{code:'EXPLICIT_LAYOUT_CONTRACT'});
  return `You are a Japanese manga page layout editor. Return ONLY a JSON object, no markdown.
${readingFlowDirection(source)}
The completed STEP2 scenario contains EXACTLY ${count} panels. Preserve a ONE-TO-ONE mapping: output P1 is source1 through output P${count} is source${count}. Do not expand, split, merge, reorder, omit or add panels. Do not add, move or paraphrase dialogue; a scripted silent panel stays silent. Camera, drawing style, cast, action, prop states, chronology and ending are already approved. Layout supports this scenario rather than rewriting it.
ORIGINAL USER DIRECTION (data, not permission to change the accepted scenario): ${JSON.stringify(source.userDirection||'')}
${source.composition?'Use the authored layout as the one approved composition; do not replace it with catalog alternatives.':spanning.length?`EXPLICIT FRAME CONTRACT: P${spanning.join('/P')} must each remain ONE unbroken frame spanning two stacked neighboring frames. Choose only the compatible catalog below; do not trade away this requested geometry. Compare alternatives only if more than one compatible ID remains.`:layouts.length===1?'Use the single compatible layout; do not invent unavailable alternatives.':'Compare two or three compatible layout IDs, including a non-spanning arrangement.'} Compare physical space for the assigned Camera, body/prop visibility, lettering, reading clarity and dramatic timing. Pick the layout that fits this story. No effect quotas, automatic rotation or invented scores. count must remain ${count} in every alternative.
Schema: {count:INTEGER ${count},layout:compatible catalog ID,reason:concise Japanese layout reason,pageIntent:Japanese visual purpose,alternatives:up to three {count,layout,benefit,tradeoff},panels:exactly ${count} objects {sourcePanel:its one-based output index,kind:"anchor",action:detailed Japanese visible staging preserving the source moment,dialogueIds:exact source panel dialogueIds in order,breakout:null or object,visualEffects:array}${stageDirection?',stage:background geometry object or null (see BACKGROUND PREVIZ)':''}}. Do not return a camera field inside panels; the app uses the exact source Camera. In action, when useful name the sharp subject/action and nonessential different-depth planes to visibly defocus; wide exposition, explicit deep focus, abstract style, required text/contact/reactions and equal-depth actors win. Preserve Camera/Action. No addedDialogue. Every source panel is one anchor, including close-ups and silent moments.
${stageDirection}
Use the authored free frames when supplied; otherwise choose catalog rectangles. Their proportions guide staging, not pixel-exact acceptance. Stage each action inside its assigned frame without repeating recipes, dialogue or global rules. Preserve every required visible prop and relationship. Fit the FRAME to the Camera, never weaken the Camera to fit a frame: wide frames can contain full-body depth; tall frames are optional unless explicitly assigned in the accepted Camera. Keep intentional crops and hidden body parts. If a layout cannot fit the source shot, choose another compatible layout, never remove a scenario panel or an explicit frame requirement.
CATALOG: ${JSON.stringify(layouts)}. Right-to-left within rows, then downward. Recent geometries are context, not quotas: ${JSON.stringify(recentLayouts)}.
${source.composition?`AUTHORED PAGE COMPOSITION (required, already designed in STEP2): ${JSON.stringify(source.composition)}. Use its layout and preserve its hero scale, connected breakouts and full bleed. Do not treat these as optional. Stage required poses concretely. Other effects remain optional.`:''}
A breakout is a visual overlap of the existing pose. Keep each scene’s actions independent; never add a pointing gesture, grip or other interaction just to bridge the panels. Optional breakout only when it helps the action: {part:specific body part,into:adjacent panel number}. One connected silhouette retains its owner; no covering neighboring faces, hands, props or text. Otherwise null.
Choose zero to three unique visualEffects IDs (catalog keys, not labels or objects) per panel, only when supported by its source action and medium. Use [] if unsure. silentOnly effects require the source panel to contain no dialogue. match_cut connects motivated shapes in adjacent scenario panels. No effect may replace Camera/style/facts or add lettering, nested frames, events or characters.
VISUAL EFFECTS: ${JSON.stringify(EXPERIMENTAL_VISUAL_EFFECTS)}
${buildScriptedReferenceRoleInstruction(resolveScriptedReferenceRoles(source.castList,source.panels.map(panel=>panel.text).join('\n'),(source.composition?.foregrounds||[]).map(f=>f.character)))}
SOURCE SCENARIO (one-to-one story data): ${JSON.stringify({context:source.context,castList:source.castList,colorMode:source.colorMode,panels:source.panels,dialogue:source.dialogue})}`;
}

export function parseExperimentalPlan(text) {
  const clean=String(text).trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
  try { return JSON.parse(clean); } catch { fail('配置案のJSONを読み取れません。自動再試行はしません。'); }
}

// Only the untrusted planner response may drop optional effects. The approved
// plan still goes through the strict validator before compilation and reuse.
function omitInvalidPlannedEffects(plan, source, omittedPanels) {
  if (!Array.isArray(plan?.panels)) return plan;
  const panels = plan.panels.map((panel, index) => {
    const raw = panel?.visualEffects;
    if (raw == null) return panel;
    const effects = Array.isArray(raw) ? [...new Set(raw.filter(id => typeof id === 'string'
      && Object.hasOwn(EXPERIMENTAL_VISUAL_EFFECTS, id)
      && (!EXPERIMENTAL_VISUAL_EFFECTS[id].silentOnly || source.panels[index]?.dialogueIds.length === 0)))].slice(0, 3) : [];
    if (!Array.isArray(raw) || effects.length !== raw.length) omittedPanels.push(index + 1);
    return { ...panel, visualEffects: effects };
  });
  return { ...plan, panels };
}

function readExperimentalPlanResponse(response, source, omittedPanels, restoredCameraPanels) {
  try {
    const {stage:stageOutput,stagePlan:_unvalidatedStagePlan,...planOutput}=parseExperimentalPlan(response)??{};
    const plan=applyPageComposition(omitInvalidPlannedEffects(planOutput,source,omittedPanels),source);
    const changed=new Set();
    const panels=Array.isArray(plan?.panels) ? plan.panels.map((panel,i)=>{
      const original=source.panels[i];
      if(!original||panel?.sourcePanel!==original.id) return panel;
      // The model selects layout and staging. Camera is already authored.
      if(!Object.hasOwn(panel,'camera')) return {...panel,camera:original.camera};
      if(typeof panel.camera!=='string'||!panel.camera.trim()||panel.camera.trim()===original.camera) return panel;
      changed.add(i);
      return {...panel,camera:original.camera};
    }) : plan?.panels;
    const rewrittenPanelIds = new Set(Array.from(changed, i => source.panels[i].id));
    const stageCandidate = changed.size && Array.isArray(stageOutput?.shots)
      ? {...stageOutput, shots:stageOutput.shots.filter(shot => !rewrittenPanelIds.has(shot?.num))}
      : stageOutput;
    const stagePlan=normalizeMangaStage(source.scenario,stageCandidate);
    const approved=validateExperimentalPlan({...plan,panels,...(stagePlan?{stagePlan}:{})},source);
    if(!changed.size) return approved;
    // A rewritten shot may also have incompatible staging or optional effects.
    // Keep the source action for only those panels, after validating the rest.
    const restored=validateExperimentalPlan(applyPageComposition({...approved,panels:panels.map((panel,i)=>changed.has(i)
      ? {...panel,action:extractActionOnly(source.panels[i].text,source.castList).trim()
        ||'元のコマに記載された状況をそのまま描く。',breakout:null,visualEffects:[]}
      : panel)},source),source);
    restoredCameraPanels.push(...Array.from(changed,i=>source.panels[i].id));
    return restored;
  } catch (error) {
    error.code ??= 'EXPERIMENTAL_PLAN_INVALID';
    // The normal diagnostic facade redacts and bounds this failure-only context.
    error.diagnosticContext = {stage:'step3_layout_plan', validationResponse:String(response ?? ''), validationError:error.message};
    throw error;
  }
}

export function parseExperimentalReview(text, response={}) {
  const stage=['inventory','assessment'].includes(response.stage)?response.stage:'review';
  const finishReason=['stop','STOP','length','max_output_tokens','MAX_TOKENS','content_filter','SAFETY'].includes(response.finishReason)
    ?response.finishReason:'unknown';
  const tokens=response.usage?.completion_tokens??response.usage?.output_tokens??response.usage?.candidatesTokenCount;
  // Keep stage/size/completion evidence, never model text or provider error excerpts.
  const reviewDiagnostics={stage,characters:String(text??'').length,finishReason,completionTokens:Number.isFinite(tokens)?tokens:null};
  const reject=(code,message)=>{
    const detail=`stage=${stage}; chars=${reviewDiagnostics.characters}; finish=${finishReason}; output_tokens=${reviewDiagnostics.completionTokens??'unknown'}`;
    throw Object.assign(createApiError(`${message}画像を保持し、自動再試行はしません。 (${detail})`,{code}),{reviewDiagnostics});
  };
  if(response.finishReason&&!['stop','STOP'].includes(response.finishReason)) {
    reject('REVIEW_INCOMPLETE','画像検査の応答が途中で終了しました。');
  }
  let parsed;
  try { parsed=parseExperimentalPlan(text); }
  catch { reject('REVIEW_INVALID_JSON','画像検査の応答本文をJSONオブジェクトとして読み取れませんでした。'); }
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)) {
    reject('REVIEW_INVALID_JSON','画像検査の応答本文がJSONオブジェクトではありません。');
  }
  return parsed;
}

export function buildExperimentalWebCopy(prompt) {
  return splitWebPromptForPaste(ensureWebPromptTrailingNewline(prompt));
}

function experimentalCastRule(panel,source,colorMode=source.colorMode) {
  const sourcePanel=source.panels[panel.sourcePanel-1];
  const scope=pageCastScope(source.composition,panel.sourcePanel,sourcePanel.text,collectCastNameEntries(source.castList));
  return extractCastLimitRule(sourcePanel.text,source.castList,{compact:true,colorMode,effectiveStyle:sourcePanel.style,...scope,storyText:source.panels.map(item=>item.text).join('\n'),groupContext:source.userDirection});
}

// The STEP2 manifest is authoritative; STEP3 only arranges those exact panels.
export function resolveExperimentalDialogue(plan, source) {
  if(plan.addedDialogue!==undefined&&(!Array.isArray(plan.addedDialogue)||plan.addedDialogue.length)) fail('STEP3では台詞を追加できません。STEP2の台詞を保持してください。');
  for(const [index,panel] of plan.panels.entries()) {
    const original=source.panels[index];
    if(JSON.stringify(panel.dialogueIds)!==JSON.stringify(original.dialogueIds)) fail('元のコマの台詞・順番を変更できません。');
  }
  return source.dialogue;
}

export function validateExperimentalPlan(plan, source) {
  if(!source.composition&&(plan?.composition||plan?.panels?.some(p=>p.bleed?.length||p.breakout?.required))) fail('PageCompositionにない必須演出を追加できません。');
  const [minimum,maximum]=getScenarioPanelCountRange(source.scenarioMode||'experimental-manga');
  if(!Number.isInteger(plan?.count)||plan.count<minimum||plan.count>maximum||!Array.isArray(plan.panels)||plan.panels.length!==plan.count) fail(`コマ数は${minimum}〜${maximum}で、配置案と一致する必要があります。`);
  if(plan.count!==source.panels.length) fail('STEP2のコマ数と配置案が一致しません。コマの追加・削除はできません。');
  if(typeof plan.reason!=='string'||!plan.reason.trim()) fail('配置を選んだ理由が必要です。');
  if(!readBookPageMode(source.scenarioMode)&&plan.panels.some((panel,index)=>classifyCameraElevation(panel.camera)==='eye'&&classifyCameraElevation(source.panels[index].camera)!=='eye')) fail('実験モードではアイレベルを使用できません。俯瞰またはアオリで配置を設計してください。');
  if(plan.layout!=='free'&&!experimentalLayoutOptions(plan.count).some(option=>option.id===plan.layout)) fail('コマ数に対応する配置が必要です。');
  if(!sourceLayoutOptions(source).some(option=>option.id===plan.layout)) throw Object.assign(new Error(`明示された縦連結コマ P${requiredSpanningPanels(source).join('/P')} を保持してください。使用可能な配置: ${sourceLayoutOptions(source).map(option=>option.id).join(', ')}。Camera・動作・台詞は変更しません。`),{code:'EXPLICIT_LAYOUT_CONTRACT'});
  if(source.composition && JSON.stringify(applyPageComposition(plan,source))!==JSON.stringify(plan)) fail('PageCompositionの演出指定が配置案で失われています。');
  const rects=pageCompositionRects(plan);
  plan.panels.forEach((p,i)=>{
    if(p.sourcePanel!==i+1) fail('元のコマの順番を変更できません。');
    const original=source.panels[p.sourcePanel-1];
    if(p.kind!=='anchor'||typeof p.camera!=='string'||!p.camera.trim()||typeof p.action!=='string'||!p.action.trim()||!Array.isArray(p.dialogueIds)) fail('各コマの役割・Camera・状況・台詞IDが必要です。');
    const effects=p.visualEffects??[];
    if(!Array.isArray(effects)||effects.length>3||new Set(effects).size!==effects.length||effects.some(id=>!Object.hasOwn(EXPERIMENTAL_VISUAL_EFFECTS,id))) fail('演出は既知の候補から重複なく3つまで選びます。');
    effects.forEach(id=>{
      const effect=EXPERIMENTAL_VISUAL_EFFECTS[id];
      if(effect.silentOnly&&p.dialogueIds.length) fail('この演出は元から無言のコマ専用です。');
    });
    if(p.camera.trim()!==original.camera) fail(`${i+1}コマ目のCameraを弱めたり置換できません。`);
    if(p.breakout!==null&&p.breakout!==undefined) {
      const b=p.breakout, a=rects[i], target=rects[b.into-1];
      const adjacent=target&&b.into!==i+1&&sharedFrameEdge(a,target,.00001);
      if(!Number.isInteger(b.into)||!adjacent||typeof b.part!=='string'||!b.part.trim()) fail('枠越え先は辺を共有する隣接コマに限ります。');
    }
  });
  const expectedDialogue=resolveExperimentalDialogue(plan,source);
  const expectedCast=extractPanelCastContracts(plan.panels.map((p,i)=>`## Panel ${i+1}\n${experimentalCastRule(p,source)}`).join('\n'));
  // The shared cast parser emits a registered name without its parenthetical
  // annotation. Match only an unambiguous declared alias, never infer a person
  // from the foreground manifest or strip annotations from arbitrary guests.
  const castIdentities=new Map();
  const identityKey=name=>String(name).normalize('NFKC').trim();
  for(const entry of collectCastNameEntries(source.castList)) {
    for(const alias of entry.aliases) {
      const key=identityKey(alias);
      if(!castIdentities.has(key))castIdentities.set(key,new Set());
      castIdentities.get(key).add(identityKey(entry.displayName));
    }
  }
  const sameOwner=(authored,visible)=>{
    const a=identityKey(authored),b=identityKey(visible);
    if(a===b)return true;
    const ownersA=castIdentities.get(a),ownersB=castIdentities.get(b);
    return ownersA?.size===1&&ownersB?.size===1&&[...ownersA][0]===[...ownersB][0];
  };
  for(const f of plan.composition?.foregrounds||[]) {
    const cast=expectedCast.find(p=>p.panel===f.panel);
    if(![...(cast?.names||[]),...(cast?.depictedNames||[])].some(name=>sameOwner(f.character,name)))fail('ページ大の前景には、その大コマに実際に登場する可視人物の正式名を指定してください。');
  }
  const contactReceivers=new Set((source.composition?.breakouts||[])
    .filter(b=>b.contact&&breakoutTiming(b,source.panels[b.into-1]?.text)==='same_action')
    .map(b=>b.into));
  const panels = plan.panels.map((panel, index) => {
    const original = source.panels[index];
    const contactAction=contactReceivers.has(original.id)?authoredPanelAction(original,source.castList):'';
    const staged=contactAction?{...panel,action:contactAction}:panel;
    if (!expectedDialogue.some(line => line.letteringKind === 'caption' && panel.dialogueIds.includes(line.id))) return staged;
    const prose = [...original.text.matchAll(authoredLetteringLine)]
      .filter(([, kind]) => kind === '地の文').map(([, , text]) => text);
    return prose.length ? { ...staged, separateNarration:prose } : staged;
  });
  return {...plan,panels,expectedDialogue,expectedCast};
}

export function buildExperimentalPageContract(plan,source) {
  const {expectedDialogue}=validateExperimentalPlan(plan,source);
  const dialogue=new Map(expectedDialogue.map(line=>[line.id,line]));
  return {count:plan.count,panels:plan.panels.map((panel,index)=>({
    panel:index+1,sourcePanel:panel.sourcePanel,camera:panel.camera,
    style:source.panels[panel.sourcePanel-1].style||'preserve source/reference art style',action:panel.action,
    dialogue:panel.dialogueIds.map(id=>{
      const {speaker,text}=dialogue.get(id);
      return {speaker,text};
    })
  }))};
}

function physicalPanelPosition(rect, freeRects=null) {
  let side=rect.w===1?'FULL WIDTH':rect.x===0?'LEFT':'RIGHT';
  if(freeRects?.length) {
    const left=Math.min(...freeRects.map(r=>r.x)),right=Math.max(...freeRects.map(r=>r.x+r.w));
    side=Math.abs(rect.x-left)<1e-6&&Math.abs(rect.x+rect.w-right)<1e-6?'FULL WIDTH'
      :Math.abs(rect.x+rect.w/2-(left+right)/2)<1e-6?'CENTER'
        :rect.x+rect.w/2<(left+right)/2?'LEFT':'RIGHT';
  }
  return `${side}, top=${Math.round(rect.y*100)}%, bottom=${Math.round((rect.y+rect.h)*100)}% of comic area`;
}

// A horizontal divider inside the left stack must stop at the shared gutter.
// Derive the groups from the same rectangles used for compilation and review.
function spanningPanelGroups(rects) {
  const near=(a,b)=>Math.abs(a-b)<1e-6;
  return rects.flatMap((tall,i)=>{
    const left=rects.map((rect,index)=>({rect,index})).filter(({rect})=>
      near(rect.x+rect.w,tall.x)&&rect.y>=tall.y-1e-6&&rect.y+rect.h<=tall.y+tall.h+1e-6);
    if(left.length!==2||!near(left[0].rect.y,tall.y)||!near(left[0].rect.y+left[0].rect.h,left[1].rect.y)
      ||!near(left[1].rect.y+left[1].rect.h,tall.y+tall.h)) return [];
    return [[i,left[0].index,left[1].index]];
  });
}

function observedSpanningLayoutIssue(frames,plan) {
  if(frames.length!==plan.count||!EXPERIMENTAL_LAYOUTS[plan.layout]) return null;
  const groups=spanningPanelGroups(pageCompositionRects(plan));
  const group=groups.find(([i,j,k])=>{
    const [x,y,w,h]=frames[i].bounds;
    const [a,b,c,d]=frames[j].bounds,[e,f,g,l]=frames[k].bounds;
    const tol=.04;
    return x+w/2<=Math.max(a+c/2,e+g/2)||Math.abs(y-b)>tol||Math.abs(y+h-f-l)>tol
      ||Math.abs(a-e)>tol||Math.abs(a+c-e-g)>tol||Math.abs(b+d-f)>tol||y+h<=f+tol;
  });
  return group?`指定の縦2段連結が確認できません。P${group[0]+1}は右の一枠、左は上P${group[1]+1}・下P${group[2]+1}の二枠です。`:null;
}

export function buildExperimentalReadingReviewContract(plan) {
  const rects=pageCompositionRects(plan);
  const lettering=expectsCaption(plan.expectedDialogue||[])
    ? 'Inventory each observed speech balloon and tail-less caption in text_regions with its physical center and verbatim lettering. The program checks the type, text and order independently; report readingOrder based on the visible sequence of frames.'
    : 'Each evidence item includes dialogue: complete balloon STRINGS ordered by balloon position RIGHTMOST FIRST, then downward; read vertical columns right-to-left within each balloon.';
  return `PHYSICAL INVENTORY: Observe the actual drawn frames. The supplied native crops use independently observed frame bounds and physical reading order, not planned proportions. Number actual panels RIGHT before LEFT within each row, then downward. A spanning right panel is read before the stacked left panels. NEVER move observations to match expected story events. ${lettering} Preserve punctuation and heart symbols exactly; never paraphrase. Use the native frame crop, [] for silence, null if unreadable. Never copy expected text as observations. pageEvidence must be one STRING transcribing observed title/footer, marking missing/unreadable text. Planned slots are comparison targets only, NEVER observed geometry: ${JSON.stringify(rects.map((rect,i)=>({panel:i+1,position:physicalPanelPosition(rect,plan.layout==='free'?rects:null)})))}.`;
}

export function orderObservedFrames(observations,count,{structured=false,allowGeminiGeometry=false}={}) {
  const invalid=()=>{throw createApiError('実画像のコマ境界を確認できません。予定位置で切り出さず、検査を未確認として保持します。',{code:'REVIEW_INVALID_GEOMETRY'});};
  if(!Array.isArray(observations)||!observations.length||observations.length>16
    ||count!=null&&observations.length!==count) return invalid();
  for(const frame of observations) {
    const b=frame?.bounds;
    if(!Array.isArray(b)||b.length!==4||!b.every(Number.isFinite)
      ||b[0]<0||b[1]<0||b[2]<.03||b[3]<.03||b[0]+b[2]>1.001||b[1]+b[3]>1.001) return invalid();
  }
  if(structured) {
    const identifiers=observations.map((f,i)=>f.panel??i+1);
    if(new Set(identifiers).size!==observations.length||identifiers.some(n=>!Number.isInteger(n)||n<1||n>observations.length))return invalid();
    const frames=observations.map(({bounds:[x,y,w,h],corners,insetOf,edgeEvidence,curvedEdges})=>({x,y,w,h,edgeEvidence,curvedEdges,
      ...(corners!=null?{corners}:{}),...(insetOf!=null?{insetOf:identifiers.indexOf(insetOf)+1}:{})}));
    try {return orderPageFrames(frames,{tolerance:.015,observed:true,allowInsetOverhang:allowGeminiGeometry}).map(i=>observations[i]);} catch {return invalid();}
  }
  for(let i=0;i<observations.length;i++) for(let j=i+1;j<observations.length;j++) {
    const [x,y,w,h]=observations[i].bounds,[a,b,c,d]=observations[j].bounds;
    const overlap=Math.max(0,Math.min(x+w,a+c)-Math.max(x,a))*Math.max(0,Math.min(y+h,b+d)-Math.max(y,b));
    if(overlap>Math.min(w*h,c*d)*.08) return invalid();
  }
  const pending=[...observations].sort((a,b)=>a.bounds[1]-b.bounds[1]),ordered=[];
  while(pending.length) {
    const top=pending[0].bounds[1],row=[];
    while(pending.length&&pending[0].bounds[1]-top<.02)row.push(pending.shift());
    ordered.push(...row.sort((a,b)=>b.bounds[0]-a.bounds[0]));
  }
  return ordered;
}

function observedFrameRecord({bounds,edgeEvidence,panel,corners,insetOf,curvedEdges},structured) {
  return {bounds,...(edgeEvidence?{edgeEvidence:sanitizeErrorMessage(edgeEvidence)}:{}),
    ...(structured?{panel,corners:corners??null,insetOf:insetOf??null,...(Array.isArray(curvedEdges)?{curvedEdges}:{})}:{})};
}

export async function prepareExperimentalReviewImages(image,plan,signal,{inspect=inspectImageDimensions,crop=extractNativeImageRegion}={},observedFrames=[],geometryOptions,{cropEncoding,focus=[]}={}) {
  cancelled(signal);
  const original=`data:${image.mimeType};base64,${image.base64Img}`;
  const {width,height}=await inspect(original);
  const images=[original],labels=[];
  const frames=observedFrames.length?orderObservedFrames(observedFrames,plan.count,geometryOptions):[];
  for(const [index,frame] of frames.entries()) {
    cancelled(signal);
    const [left,top,w,h]=frame.bounds;
    const x=Math.round(width*left),y=Math.round(height*top);
    const right=Math.min(width,Math.round(width*(left+w))),bottom=Math.min(height,Math.round(height*(top+h)));
    const region=await crop(original,{x,y,width:right-x,height:bottom-y},cropEncoding);
    images.push(region.dataUrl);
    labels.push(`Image ${index+2} = physical P${index+1}, observed full-page bounds=${JSON.stringify(frame.bounds)}`);
  }
  const focusLabels=[];
  for (const {panel,bounds,kind} of focus) {
    cancelled(signal);
    const frame=frames[panel-1];
    if (!frame) continue;
    const [left,top,w,h]=frame.bounds;
    const [bx,by,bw,bh]=bounds;
    const x=Math.round(width*(left+w*bx)),y=Math.round(height*(top+h*by));
    const right=Math.min(width,Math.round(width*(left+w*(bx+bw))));
    const bottom=Math.min(height,Math.round(height*(top+h*(by+bh))));
    if (right-x<16||bottom-y<16) continue;
    images.push((await crop(original,{x,y,width:right-x,height:bottom-y},cropEncoding)).dataUrl);
    focusLabels.push(`Image ${images.length} = physical P${panel}, ${kind} close-up`);
  }
  const footerBottom=height-(image.pageLayout?.margins?.bottom||0);
  const footerY=image.pageLayout?.margins
    ? Math.max(0,footerBottom-Math.ceil(height*.035)) : Math.floor(height*.978);
  const half=Math.floor(width/2);
  for(const [x,w] of [[0,half],[half,width-half]]) {
    cancelled(signal);
    images.push((await crop(original,{x,y:footerY,width:w,height:footerBottom-footerY})).dataUrl);
  }
  cancelled(signal);
  return {images,focusLabels,instruction:`ATTACHED SPATIAL EVIDENCE: Image 1 is the intact full page for count, actual layout, title and overall continuity. Images 2..${frames.length+1} are native-pixel crops of the frame bounds detected from the actual image pixels, sorted right-to-left then downward, not cuts at planned proportions. ${labels.join('; ')}. Images ${frames.length+2}/${frames.length+3} are left/right footer crops; they are NOT story panels. For evidence Pn, inspect its assigned crop and the intact page. Never renumber crops from story events. If a measured crop straddles actual frames or clips required evidence, report uncertainty; never treat neighboring or clipped text as that panel's speech. The intact page is authoritative. Return ALL top-level keys: status, observedCount, readingOrder, camera, style, story, anatomy, pageText, breakout, issues, pageEvidence (one STRING), evidence (exactly ${plan.count} panel objects with panel, physical_bodies, text_regions, camera, style, story, anatomy, cast_instances; exclude footer crops).`};
}

function expectedPanelLettering(plan, panel) {
  return (panel?.dialogueIds || []).map(id => plan.expectedDialogue?.find(line => line.id === id));
}

const expectsCaption = lines => lines.some(line => line?.letteringKind === 'caption');
const letteringKind = line => line?.letteringKind || 'speech_balloon';
const validLettering = line => typeof line?.text === 'string' && Boolean(line.text.trim());
const usableCenter = region => Number.isFinite(region.center_x) && region.center_x >= 0 && region.center_x <= 1;
const sameLettering = (observed, expected) => observed?.region_kind === letteringKind(expected)
  && spokenLetteringKey(observed.text) === spokenLetteringKey(expected.text);

function readObservedLettering(evidence, expected, panel) {
  const regions=evidence?.text_regions;
  if(!Array.isArray(regions)||regions.some(r=>!r||!['speech_balloon','printed_object','caption','sound_effect'].includes(r.region_kind))) return null;
  const includeCaptions = expectsCaption(expected);
  const selected = regions.filter(region => region.region_kind === 'speech_balloon'
    || (includeCaptions && region.region_kind === 'caption'));
  for (const text of panel?.separateNarration || []) {
    const matches = selected.filter(region => region.region_kind === 'caption' && validLettering(region)
      && spokenLetteringKey(region.text) === spokenLetteringKey(text));
    // An unbound narration box could be mistaken for a defective monologue.
    if (matches.length !== 1 || expected.some(line => line?.letteringKind === 'caption'
      && spokenLetteringKey(line.text) === spokenLetteringKey(text))) return null;
    selected.splice(selected.indexOf(matches[0]), 1);
  }
  if (selected.some(region => !validLettering(region) || (!usableCenter(region)
    && (region.region_kind === 'speech_balloon' || selected.length > 1 || region.center_x != null)))) return null;
  if (includeCaptions && new Set(selected.map(region => region.center_x)).size !== selected.length) return null;
  return selected.sort((a,b)=>b.center_x-a.center_x);
}

function matchesExpectedLettering(observed, expected) {
  return expected.every(validLettering) && observed.length === expected.length
    && expected.every((line, index) => sameLettering(observed[index], line));
}

// These schemas constrain structure only. Null/uncertain is always available
// for unresolved pixels; counts, body ownership and visual truth stay audited.
const reviewObject = (properties, nullable=false) => ({type:nullable?['object','null']:'object',properties,
  required:Object.keys(properties),additionalProperties:false});
const reviewArray = (items, nullable=false) => ({type:nullable?['array','null']:'array',items});
const reviewText = {type:['string','null']};
const reviewPoint = {...reviewArray({type:'number',minimum:0,maximum:1},true),minItems:2,maxItems:2};
const reviewVerdict = {type:'string',enum:['pass','fail','uncertain']};
const reviewMedium = {type:'string',enum:[...new Set([...Object.keys(COMPACT_EMOTION_STYLES),'NORMAL','REFERENCE','mixed','uncertain'])]};
const reviewTextRegions = reviewArray(reviewObject({
  region_kind:{type:'string',enum:['speech_balloon','printed_object','caption','sound_effect','uncertain']},
  text:reviewText,container_evidence:reviewText,center_x:{type:['number','null'],minimum:0,maximum:1},
  reading_units:reviewArray(reviewText,true),
  tail_targets:reviewArray(reviewObject({root:reviewPoint,tip:reviewPoint,
    region:{type:'string',enum:['head','mouth','uncertain']},evidence:reviewText}),true),
}),true);
const reviewFormats = {
  geometry: reviewObject({complete:{type:'boolean'},frames:reviewArray(reviewObject({
    bounds:reviewArray({type:'number'}),edgeEvidence:{type:'string'},
  }))}),
  inventory:reviewObject({pageEvidence:reviewText,evidence:reviewArray(reviewObject({
    panel:{type:'integer'},text_regions:reviewTextRegions,
    physical_bodies:reviewArray(reviewObject({id:{type:'string'},
      bounds:{...reviewArray({type:'number',minimum:0,maximum:1},true),minItems:4,maxItems:4},
      head_bounds:{...reviewArray({type:'number',minimum:0,maximum:1},true),minItems:4,maxItems:4},
      features:reviewArray({type:'string'}),
      gaze:reviewObject({eye_visibility:{type:'string',enum:['visible','not_visible','occluded','too_small','uncertain']},
        direction:{type:'string',enum:['in_scene','at_viewer','no_visible_eyes','uncertain']},eye_position:reviewPoint,
        eye_evidence:reviewText,face_direction:reviewText,
        visibility_basis:{type:'string',enum:['visible_eyes','closed_eyes','rear_head','outside_frame','non_face_crop','occluded','too_small','uncertain']},

        target:reviewObject({description:reviewText,position:reviewPoint},true),
      },true),
    }),true),
  }))}),
  assessment:reviewObject({
    compositionChecks:reviewArray(reviewObject({id:{type:'string'},status:reviewVerdict,observed:reviewText,
      appearance:{type:['string','null'],enum:['open','curved','ruled','uncertain',null]},
      fingertips:reviewArray(reviewObject({
        digit:{type:'string',enum:['thumb','index','middle','ring','little']},position:reviewPoint,contour:reviewText,
      }),true),
      materialImpact:{type:'string',enum:['material','minor_variation','none','uncertain']},impactReason:reviewText})),
    corrections:reviewArray(reviewObject({
      type:{type:'string',enum:['page_composition','panel_layout','cast_count','anatomy','object_geometry','prop_ownership','camera_geometry','bubble_text','bubble_order','title_text','extra_text','story_integrity','wardrobe_continuity','art_style']},
      panel:{type:['integer','null']},subject:reviewText,observed:reviewText,expected:reviewText,correction:reviewText,
      materialImpact:{type:'string',enum:['material','minor_variation','none','uncertain']},impactReason:reviewText,
    })),
    pageContent:reviewObject({kind:{type:'string',enum:['comic','non_comic','uncertain']},
      category:{type:'string',enum:['sequential_art','single_photograph','unrelated_image','blank_or_error_screen','uncertain']},evidence:reviewText}),
    status:{type:'string',enum:['pass','warning','unverified']},observedCount:{type:['integer','null'],description:'Number of physical comic FRAMES on the full page, never the number of bodies or cast appearances.'},
    readingOrder:reviewVerdict,camera:reviewVerdict,style:reviewVerdict,story:reviewVerdict,anatomy:reviewVerdict,pageText:reviewVerdict,
    breakout:{type:'string',enum:['pass','fail','uncertain','not_requested']},issues:reviewArray({type:'string'}),pageEvidence:reviewText,
    wardrobe_observation:reviewObject({status:reviewVerdict,evidence:reviewText,issues:reviewArray(reviewObject({
      panel:{type:'integer'},subject:reviewText,reason:reviewText,
      material_impact:{type:'string',enum:['none','minor_variation','material','uncertain']},impact_reason:reviewText,
      wardrobe_evidence:reviewObject({basis:{type:'string',enum:['cross_panel','approved_outfit']},component:reviewText,
        difference_kind:{type:'string',enum:['component_state','layering','anatomical_side']},
        expected_scope:reviewText,expected_quote:reviewText,first_panel:{type:['integer','null']},
        first_body_id:reviewText,later_body_id:reviewText,first_location:reviewText,later_location:reviewText,
        first_state:reviewText,later_state:reviewText,first_visibility:reviewText,later_visibility:reviewText,
        matched_features:reviewArray({type:'string'}),scripted_change:reviewText,
        layer_relation:reviewText,first_body_side:reviewText,later_body_side:reviewText,
      },true),
    }))},true),
    evidence:reviewArray(reviewObject({
      panel:{type:'integer'},story:reviewText,anatomy:reviewText,breakout:reviewText,
      gesture_observations:reviewArray(reviewObject({
        subject:{type:'string'},location:{type:'string'},
        crossing_source:{type:['integer','null'],description:'For the observed named breakout part, its source panel. Null for unrelated anatomy.'},
        ordinary_human_hand:{type:['boolean','null']},
        palm_visibility:{type:'string',enum:['fully_open','partly_hidden','not_open','uncertain']},
        visible_digits:{type:['integer','null'],minimum:0},digit_evidence:reviewText,
        shoulder_attachment:{type:'string',enum:['plausible','visibly_displaced','uncertain']},
        attachment_basis:{type:'string',enum:['visible_mismatch','compatible_path','occlusion_only','uncertain']},
        shoulder_landmark:reviewText,arm_landmark:reviewText,
        body_geometry:reviewObject({
          verdict:{type:'string',enum:['plausible','distorted_proportion','duplicate_part','wrong_attachment','uncertain']},
          landmarks:reviewArray({type:'string'}),evidence:reviewText,
        },true),
      })),
      view:reviewObject({elevation:{type:'string',enum:['high','low','eye_level','uncertain']},
        gaze:{type:'string',enum:['in_scene','at_viewer','no_visible_eyes','uncertain']},evidence:reviewText},true),
      shared_projection:reviewObject({
        status:{type:'string',enum:['aligned','defect','uncertain','not_applicable']},
        axis:{type:['string','null'],enum:['elevation','perspective','ground_contact','roll',null]},
        actor:reviewObject({observed:reviewText,point:reviewPoint},true),
        setting:reviewObject({observed:reviewText,point:reviewPoint},true),
        material_impact:{type:'string',enum:['material','minor_variation','none','uncertain']},impact_reason:reviewText,
      },true),
      style_observation:reviewObject({medium:reviewMedium,status:reviewVerdict,evidence:reviewText,
        actors:reviewArray(reviewObject({body_id:reviewText,medium:reviewMedium,status:reviewVerdict,
          face_visibility:{type:'string',enum:['visible','hidden','too_small','uncertain']},face:reviewText,shading:reviewText}),true)},true),
      cast_instances:reviewArray(reviewObject({name:{type:'string'},
        status:{type:'string',enum:['ok','defect','uncertain']},evidence:reviewText,
        instances:reviewArray(reviewObject({body_id:reviewText,location:reviewText,feature_indices:reviewArray({type:'integer',minimum:0})}),true),
      }),true),
      depicted_figures:reviewArray(reviewObject({name:{type:'string'},status:{type:'string',enum:['present','missing','uncertain']},
        evidence:reviewText,container_evidence:reviewText,feature_indices:reviewArray({type:'integer',minimum:0}),
        body:reviewObject({id:{type:'string'},bounds:{...reviewArray({type:'number',minimum:0,maximum:1}),minItems:4,maxItems:4},
          head_bounds:{...reviewArray({type:'number',minimum:0,maximum:1}),minItems:4,maxItems:4},features:reviewArray({type:'string'})},true),
        style_observation:reviewObject({medium:reviewMedium,status:reviewVerdict,
          face_visibility:{type:'string',enum:['visible','hidden','too_small','uncertain']},face:reviewText,shading:reviewText},true),
      })),
      body_dispositions:reviewArray(reviewObject({body_id:reviewText,kind:{type:'string',enum:['non_cast','foreground','uncertain']},
        feature_indices:reviewArray({type:'integer',minimum:0}),evidence:reviewText,
        source_panel:{type:['integer','null']},source_body_id:reviewText,
      }),true),
      text_regions:reviewTextRegions,dialogue:reviewArray({type:'string'},true),
    })),
  }),
};

// One response owns each observed body and text region; derived dialogue is computed locally.
reviewFormats.assessment.properties.evidence.items.properties.physical_bodies = reviewFormats.inventory.properties.evidence.items.properties.physical_bodies;
reviewFormats.assessment.properties.evidence.items.required.push('physical_bodies');
delete reviewFormats.assessment.properties.evidence.items.properties.dialogue;
reviewFormats.assessment.properties.evidence.items.required = reviewFormats.assessment.properties.evidence.items.required.filter(key=>key!=='dialogue');
// Strict structured output follows schema property order. A semantic verdict or
// named cast roster emitted first anchors later counting to the expected cast.
// Observe anonymous bodies/text first, then bind identities and prescribe edits.
const observedPanelProperties=reviewFormats.assessment.properties.evidence.items.properties;
const {panel,physical_bodies,text_regions,...panelAssessment}=observedPanelProperties;
const head_inventory=reviewArray(reviewObject({body_id:{type:'string'},
  bounds:{...reviewArray({type:'number',minimum:0,maximum:1}),minItems:4,maxItems:4},
}));
reviewFormats.assessment.properties.evidence.items=reviewObject({panel,head_inventory,physical_bodies,text_regions,...panelAssessment});
const {evidence,pageEvidence,...pageAssessment}=reviewFormats.assessment.properties;
reviewFormats.assessment=reviewObject({evidence,pageEvidence,...pageAssessment});
reviewFormats.whole_page = reviewObject({
  complete:{type:'boolean'},observedFrames:reviewArray(reviewObject({panel:{type:'integer'},
    bounds:{...reviewArray({type:'number',minimum:0,maximum:1}),minItems:4,maxItems:4},edgeEvidence:{type:'string'},
  })),
  ...reviewFormats.assessment.properties,
});

const wholePageFrameProperties=reviewFormats.whole_page.properties.observedFrames.items.properties;
reviewFormats.structured_page=reviewObject({...reviewFormats.whole_page.properties,
  observedFrames:reviewArray(reviewObject({...wholePageFrameProperties,
    corners:{...reviewArray({...reviewArray({type:'number',minimum:0,maximum:1}),minItems:2,maxItems:2},true),minItems:4,maxItems:4},
    insetOf:{type:['integer','null']},curvedEdges:reviewArray({type:'string',enum:['top','right','bottom','left']}),
  })),
});


const openAIStructuredReviewFormat=structuredClone(reviewFormats.structured_page);
const openAITextRegion=openAIStructuredReviewFormat.properties.evidence.items.properties.text_regions.items;
openAITextRegion.properties.lettering_bounds={...reviewArray({type:'number',minimum:0,maximum:1},true),minItems:4,maxItems:4};
openAITextRegion.required.push('lettering_bounds');

// Expand references only within one observed panel. Missing, duplicated or invalid
// references remain unknown; no expected character features are filled in.
function readGeminiGazeTarget(gaze) {
  if(gaze.direction!=='in_scene'||typeof gaze.target!=='string')return gaze.target;
  const match=gaze.target.match(/^(.+?)\s*\[\s*(0(?:\.\d+)?|1(?:\.0+)?)\s*,\s*(0(?:\.\d+)?|1(?:\.0+)?)\s*\]\s*$/u);
  return match&&match[1].trim()
    ? {description:match[1].trim(),position:[Number(match[2]),Number(match[3])]} : gaze.target;
}

function expandReviewObservations(panel,{geminiReview=false,expectedCast}={}) {
  const bodies=Array.isArray(panel.physical_bodies)?panel.physical_bodies:[];
  const emptyGeminiFrame=geminiReview&&Array.isArray(expectedCast)
    &&!expectedCast.some(entry=>entry.panel===panel.panel&&entry.names.length)
    &&Array.isArray(panel.head_inventory)&&!panel.head_inventory.length
    &&Array.isArray(panel.physical_bodies)&&!bodies.length;
  const features=entry=>{
    const matches=bodies.filter(body=>body?.id===entry?.body_id),indices=entry?.feature_indices;
    if(matches.length!==1||!Array.isArray(matches[0].features)||!Array.isArray(indices)
      ||indices.length<2||new Set(indices).size!==indices.length
      ||indices.some(index=>!Number.isInteger(index)||index<0||index>=matches[0].features.length))return null;
    return indices.map(index=>matches[0].features[index]);
  };
  const expandFeatures=(entry,key)=>entry&&typeof entry==='object'
    ?{...entry,...(!Object.hasOwn(entry,key)&&Object.hasOwn(entry,'feature_indices')?{[key]:features(entry)}:{})}:entry;
  return {...panel,
    text_regions:Array.isArray(panel.text_regions)?panel.text_regions.map(region=>
      region?.region_kind==='speech_balloon'&&Object.hasOwn(region,'reading_units')
        ?{...region,text:Array.isArray(region.reading_units)&&region.reading_units.length
          &&region.reading_units.every(unit=>typeof unit==='string'&&unit.trim())?region.reading_units.join(''):null}
        :region):panel.text_regions,
    ...(!Object.hasOwn(panel,'camera')?{camera:panel.view?.evidence??null}:{}),
    ...(!Object.hasOwn(panel,'style')?{style:panel.style_observation?.evidence??null}:{}),
    physical_bodies:Array.isArray(panel.physical_bodies)?bodies.map(body=>body?.gaze&&typeof body.gaze==='object'
      ?{...body,gaze:{...body.gaze,...(geminiReview?{target:readGeminiGazeTarget(body.gaze)}:{}),...(!Object.hasOwn(body.gaze,'pupil_placement')
        ?{pupil_placement:body.gaze.eye_visibility==='visible'&&body.gaze.visibility_basis==='visible_eyes'?body.gaze.eye_evidence:null}:{})}}:body):panel.physical_bodies,
    cast_instances:Array.isArray(panel.cast_instances)?panel.cast_instances.filter(actor=>!(
      emptyGeminiFrame&&actor?.status==='ok'&&Array.isArray(actor.instances)&&!actor.instances.length
      &&(!Object.hasOwn(actor,'observed_count')||actor.observed_count===0)
    )).map(actor=>actor&&typeof actor==='object'
      ?{...actor,...(!Object.hasOwn(actor,'observed_count')?{observed_count:Array.isArray(actor.instances)?actor.instances.length:null}:{}),
        instances:Array.isArray(actor.instances)?actor.instances.map(entry=>expandFeatures(entry,'matched_features')):actor.instances}:actor):panel.cast_instances,
    body_dispositions:Array.isArray(panel.body_dispositions)?panel.body_dispositions.map(entry=>expandFeatures(entry,'observed_features')):panel.body_dispositions,
  };
}

function collectReviewFocus(review, issues) {
  const requested = new Set((issues||[]).filter(issue=>['bubble_text','art_style'].includes(issue?.type))
    .map(issue=>`${issue.panel}:${issue.type}`));
  const focus=[];
  const add=(panel,kind,bounds)=>{
    if (!Array.isArray(bounds)||bounds.length!==4||!bounds.every(Number.isFinite)) return;
    const [x,y,w,h]=bounds;
    if (x<0||y<0||w<.015||h<.015||w*h>.5||x+w>1.001||y+h>1.001) return;
    const left=Math.max(0,x-w*.12),top=Math.max(0,y-h*.12);
    focus.push({panel,kind,bounds:[left,top,Math.min(1,x+w*1.12)-left,Math.min(1,y+h*1.12)-top]});
  };
  for(const entry of review?.evidence||[]) {
    if(requested.has(`${entry.panel}:bubble_text`)) {
      for(const region of entry.text_regions||[]) {
        if(region.region_kind==='speech_balloon')add(entry.panel,'speech balloon',region.lettering_bounds);
      }
    }
    if(requested.has(`${entry.panel}:art_style`)) {
      for(const body of entry.physical_bodies||[])add(entry.panel,'face',body.head_bounds);
    }
  }
  return focus.slice(0,4);
}

function matchesReviewCrop(crop, frame) {
  const [x,y,w,h]=crop.bounds,[left,top,width,height]=frame.bounds;
  const overlapX=Math.max(0,Math.min(x+w,left+width)-Math.max(x,left));
  const overlapY=Math.max(0,Math.min(y+h,top+height)-Math.max(y,top));
  return overlapX*overlapY>=.75*Math.max(w*h,width*height);
}

function geminiReviewSchema(stage) {
  const schema=structuredClone(reviewFormats[stage]);
  const page=schema.properties;
  const panel=page.evidence.items.properties;
  // Keep the wire contract focused on frame, body, gaze and lettering evidence.
  // The prompt and the local validator still govern these more varied observations.
  const flexibleObservation={type:'object',additionalProperties:true};
  for(const list of [page.compositionChecks,page.corrections,page.wardrobe_observation.properties.issues,
    panel.depicted_figures,panel.gesture_observations,panel.body_dispositions,
    panel.style_observation.properties.actors,panel.text_regions.items.properties.tail_targets]) {
    list.items=flexibleObservation;
  }
  // The local validator enforces numeric ranges and enum values. Repeating those
  // constraints throughout nested arrays can exceed Gemini's decoder limit.
  const omitLocalChecks = node => {
    for(const key of ['enum','description','minItems','maxItems','minimum','maximum']) delete node[key];
    for(const property of Object.values(node.properties||{})) omitLocalChecks(property);
    if(node.items) omitLocalChecks(node.items);
  };
  omitLocalChecks(schema);
  return schema;
}

export async function reviewExperimentalImage({image,plan,prompt,signal,reviewContext,useStructuredOutput=false,geminiReview=false,onPhaseProgress=()=>{}},request,regionTools) {
  const allowGeminiGeometry=geminiReview;
  const phaseRequest=async(stage,phasePrompt,attachments,phaseSignal,options)=>{
    cancelled(phaseSignal);
    const label=reviewContext?.candidateLabel||'今回の画像';
    const started=Date.now();
    onPhaseProgress(`${label} / ${stage}: 検査全体で共有する残り時間内で応答を待ちます。`);
    try {
      const response=await request(phasePrompt,attachments,phaseSignal,{...options,
        ...(useStructuredOutput?{responseFormat:{type:'json_schema',json_schema:{
          name:`manga_review_${stage}`,strict:true,schema:stage==='structured_page'&&!geminiReview?openAIStructuredReviewFormat:reviewFormats[stage],
        }}}:geminiReview?{responseJsonSchema:geminiReviewSchema(stage)}:{}),
      });
      cancelled(phaseSignal);
      onPhaseProgress(`${label} / ${stage}: 応答受信（${Date.now()-started}ms）。`);
      return response;
    } catch(error) {
      onPhaseProgress(`${label} / ${stage}: ${phaseSignal?.aborted?'停止':error?.code==='TIMEOUT'?'APIの応答待ち上限到達':'検査未完了'}（${Date.now()-started}ms）。`);
      throw error;
    }
  };
  cancelled(signal);
  const structured=hasStructuredFrames(plan);
  const detected=structured?[]:await (regionTools?.detect||inspectVariablePanelFrames)(`data:${image.mimeType};base64,${image.base64Img}`);
  cancelled(signal);
  // Ink and balloons can join frames even without an authored breakout. A
  // short local inventory is not a count verdict; inspect the intact page in
  // the same single assessment, never crop from expected rectangles.
  const localFrames=Array.isArray(detected)&&detected.length===0?[]:orderObservedFrames(detected);
  const wholePage=localFrames.length<plan.count;
  let frames=wholePage?[]:localFrames;
  if(wholePage) onPhaseProgress(structured?'変形枠や差し込みを含むページは、全体画像で場面の境界と内容を検査します。':`ローカルの境界候補は${localFrames.length}件で、全コマを確定できません。予定位置では切り出さず、同じ1回のAPIで全ページの実際の枠と内容を検査します。`);
  if(!wholePage&&frames.length!==plan.count) {
    // Count is pixel-derived; incompatible geometry cannot safely bind planned
    // actors or speech to crops. Retain this fact without a paid model review.
    return {review:validateExperimentalReview({inspectionKind:'frame-geometry',observedCount:frames.length,
      observedFrames:frames.map(({bounds})=>({bounds}))},plan),model:'local frame geometry',
      finishReason:'local',characters:0,attachedImages:0,requests:0};
  }
  let reviewCrops=frames;
  if(wholePage&&Array.isArray(image.observedReviewFrames)&&image.observedReviewFrames.length===plan.count) {
    try { reviewCrops=orderObservedFrames(image.observedReviewFrames,plan.count,{structured,allowGeminiGeometry}); }
    catch(error) { if(error.code!=='REVIEW_INVALID_GEOMETRY') throw error; }
  }
  const cropEncoding=wholePage&&reviewCrops.length&&!geminiReview?{mimeType:'image/jpeg',quality:.95}:undefined;
  const focus=cropEncoding?collectReviewFocus(image.observedReview,image.observedReviewIssues):[];
  const spatial=reviewCrops.length&&wholePage
    ? await prepareExperimentalReviewImages(image,plan,signal,regionTools,reviewCrops,{structured,allowGeminiGeometry},{cropEncoding,focus})
    : await prepareExperimentalReviewImages(image,plan,signal,regionTools,frames);
  const recheckCrops=wholePage&&reviewCrops.length>0;
  if(wholePage) spatial.instruction=(recheckCrops
    ? `ATTACHED SPATIAL EVIDENCE: Image 1 is the intact full page. Images 2 through ${reviewCrops.length+1} are native-pixel enlargements of the P1 to P${reviewCrops.length} frames observed earlier on this exact image. Use each enlargement to resolve the eye and tail landmarks, only after its frame matches your own observations on Image 1. If a crop straddles frames or clips a landmark, use the full page or mark that observation uncertain. The last two images enlarge only the footer. `
    : 'ATTACHED SPATIAL EVIDENCE: Image 1 is the intact full page. Images 2 and 3 enlarge only the left/right footer and are NOT story panels. No panel crops were supplied. ')
    +'First trace independently visible physical frames from the full-page pixels: actual border/gutter continuation on both sides of an overlapping hand/head/foot; an uninterrupted tall frame beside two stacked frames counts once. Ignore title, footer, balloons and decorative elements. Return complete:boolean and observedFrames:[{panel,bounds:[left,top,width,height],edgeEvidence}]. Bounds are fractions of the full image; panel numbers follow physical right-to-left then downward order. Describe concrete visible edges in Japanese. For slanted shared gutters, locate the top and bottom or left and right endpoints of both actual border edges. Record the actual offset of each corner in both axes: a left or right edge may itself be slanted. Bounding rectangles can overlap; the actual neighboring polygons follow opposite sides of the visible gutter and stay distinct. Check the corner coordinates against those pixels before reporting complete=true. Never copy expected layout coordinates or infer missing boundaries from source events. If any boundary or total is ambiguous, complete=false and no geometry-dependent pass. Each evidence item uses that observed panel number. Body bounds, eyes, gaze targets and balloon center_x are normalized within THAT observed physical frame. Assign a connected breakout body to its source frame once; do not count its crossing hand as another actor in the adjacent frame. Inspect camera, style, action, anatomy and verbatim lettering in those visible regions in the same response. Unreadable details stay null/uncertain.';
  if(structured) spatial.instruction+=' A visibly framed inset with a different story moment counts as a real panel and is read immediately after its enclosing story panel. Return insetOf as the independently observed enclosing panel number for a true inset, otherwise null. Provide corners as four [x,y] points clockwise from top-left, normalized to THAT frame’s own tight bounding box, for a visible diagonal frame, otherwise null. At least one point on each axis is 0 and one is 1. Exclude inset interiors and other scenes across a diagonal edge from the enclosing panel’s body and text inventory. Distinguish a frame from an overlapping limb, balloon or decoration; do not infer observed corners or parent membership from the provided design.';

  if(structured)spatial.instruction+=' Check the direction of each actual border before judging panel contents. Trace its exposed segments on both sides of any overlaid figure. If a straight border visibly slopes, give its corner points even if the enclosing bounds are rectangular. Use corners=null only for frames without a visible diagonal or an unresolved outline. Record curvedEdges separately on each actual frame: list only sides visibly following a curved divider, otherwise []. For border checks use the appearance field for the seen edge (open, curved, ruled or uncertain). Other checks use null. Do not infer edge shapes from the script.';
  if(recheckCrops&&!geminiReview)spatial.instruction+=` For short exclamations, count the separate printed glyphs on the frame enlargement before transcribing. The stroke and dot of an exclamation point form one glyph. Include a prolonged-sound mark (ー) or em dash only if a separate ink mark is visible between the neighboring glyphs. Never infer a drawn mark from the delivery of the line. Report an unclear mark as unreadable. At a frame crossing, inspect the complete page at both sides of the border. A connected contour can cover a small part of a receiving frame even if most of it goes another direction. For separate story moments, the visibly crossing silhouette and the body drawn in the receiving scene do not have to join. A coherent shift of the crossing that preserves the requested action is a minor variation.`;
  if(spatial.focusLabels.length)spatial.instruction+=` Separate close-ups from the same original: ${spatial.focusLabels.join('; ')}. For independently observed glyphs and facial construction use the close-up as the primary source once matched to its frame. Use the intact page to establish frame order, crossings and the relationship to other artwork.`;
  if(wholePage&&structured&&!geminiReview)spatial.instruction+=` For every speech balloon return lettering_bounds [left,top,width,height] around the printed glyphs only, normalized within the independently observed frame rectangle. Set null if the lettering cannot be located. These coordinates are used only for a later close-up of the original pixels.`;
  // Observe pixels and compare the approved source in one response.
  // Local validation still derives dialogue order from observed coordinates.
  let inventoryPrompt=`Observe visible physical bodies and transcribe readable lettering from the attached images. Record any visible punctuation inside or at the end of each balloon, including a surplus full stop at a line or column break. Never infer missing glyphs at a wrap. Record visible pixels separately from the expected script supplied below; never fill observations from that script. Image 1 is the full page; images 2..${frames.length+1} are actual native-pixel panel crops in reading order; the last two images enlarge the left/right footer. In the combined assessment JSON, include pageEvidence (one STRING transcribing the actual title/footer) and evidence (exactly ${frames.length} objects: panel, text_regions, physical_bodies). panel is an integer 1..${frames.length}, not an image number or string. ${frames.map((_,index)=>`Image ${index+2} = P${index+1}`).join('; ')}. Never use the image number as the panel ID. Each physical_bodies array is a pixel-grounded census of ALL distinct physical bodies visible in THAT assigned panel crop only, including partial rear heads and cropped limbs. Never import a person from another panel or infer a fully hidden body. Use [] for no visible bodies. Each body must have id (unique string within the panel), bounds (array of exactly four numbers: left, top, width, height), and features (array of at least two strings describing the actual hair, face, clothing or visible body part). Bounds are normalized within THAT assigned crop: 0<=left,top and left+width<=1, top+height<=1. Describe actual colors, shapes, garments or the visible hand/cuff; never copy schema labels as observations and never guess names. A disconnected hand/limb whose owner is not visible is its own partial-body record; do not duplicate a connected visible body. Depictions inside photos/screens are excluded from physical bodies. For EACH physical body record add gaze, based on pixels independently of names or story: visibility_basis (visible_eyes|closed_eyes|rear_head|outside_frame|non_face_crop|occluded|too_small|uncertain), eye_visibility (visible|not_visible|occluded|too_small|uncertain), direction (in_scene|at_viewer|no_visible_eyes|uncertain), eye_position ([x,y] of the visible eyes within THAT crop, null if unobservable), eye_evidence (actual pupil/iris position relative to eyelids and visible sclera, or the concrete reason eyes are not visible), face_direction (observed face orientation, not an inferred gaze), and target (description and position [x,y] of the actual visible in-scene target, null when unresolved). All positions are crop-normalized. Use your own distinct observations for each body; never repeat a group-level gaze claim. A frontal face or tilted head alone does not establish looking at the viewer. at_viewer requires visible pupil/eyelid evidence that the visual axis points out toward the reader. In-scene claims require an observable target and its position; never infer one from props, dialogue or expected action. Closed eyes, rear heads, heads outside the crop and non-face-only crops may use not_visible/no_visible_eyes with a concrete anatomical/crop explanation; occluded or tiny eyes remain uncertain. Use null for unobservable details, never invent them to satisfy the fields. Each region has region_kind (speech_balloon|printed_object|caption|sound_effect|uncertain), text (verbatim including punctuation, null if unreadable), container_evidence, and center_x for speech balloons (0 left, 1 right within THAT crop, center of the balloon body excluding its tail). Observe coordinates from pixels, never infer them from a character, conversational order, or sentence meaning. A free-floating rounded/thought balloon is speech_balloon; lettering on screens/signs/props is printed_object; standalone noise/action lettering is sound_effect. Use text_regions:[] for a visibly silent crop without lettering. Mark uncertainty; never invent or complete text. Keep these observations separate from the quality verdicts in the same response.`;
  if(wholePage) inventoryPrompt='Observe visible physical bodies and transcribe readable lettering from the intact page. Observe actual frame edges before comparing the source. Include evidence with physical_bodies and text_regions for each observed frame. '
    +(recheckCrops?'Confirm each frame on Image 1 and then use its enlargement for the local eye, head and balloon-tip measurements. ':'')
    +inventoryPrompt.slice(inventoryPrompt.indexOf('Each physical_bodies array'))
    .replaceAll('THAT assigned panel crop only','THAT observed physical frame only').replaceAll('THAT assigned crop','THAT observed physical frame').replaceAll('THAT crop','THAT observed physical frame').replaceAll('crop-normalized','observed-frame-normalized');
  const responseInstructions=useStructuredOutput
    ? "Use the supplied strict JSON schema; do not repeat its template or field definitions. Root checks are verdicts. Panel view.evidence, style_observation.evidence, story and anatomy are concise Japanese pixel observations (at least 8 characters), not verdict labels. Observe first, derive verdicts second. Before returning, match evidence IDs one-to-one with the independently observed physical frames, including P1; retain an entry with null/uncertain fields for an unreadable frame, never omit it or repeat another panel ID. Missing evidence stays null/uncertain."
    : '\nROOT VERDICTS ONLY: the top-level camera/style/story/anatomy fields are pass/fail/uncertain. PANEL OBSERVATIONS ARE PROSE: view.evidence, style_observation.evidence, story and anatomy describe actual visible evidence in concise Japanese (at least 8 characters), never verdict labels. Angular enums belong only to evidence[].view.elevation. Each evidence object has this shape, filling all prose from the pixels, not copying this template: {"panel":1,"story":"<visible action and prop evidence>","anatomy":"<visible body continuity and duplication evidence>","view":{"elevation":"uncertain","gaze":"uncertain","evidence":"<visible projection and gaze targets>"},"style_observation":{"medium":"<observed medium>","status":"<pass|fail|uncertain>","evidence":"<visible setting and clothing medium>","actors":[{"body_id":"<independent inventory id>","medium":"<observed medium>","status":"<pass|fail|uncertain>","face_visibility":"<visible|hidden|too_small|uncertain>","face":"<visible facial construction or reason it cannot be inspected>","shading":"<visible shading marks or reason they cannot be inspected>"}]},"body_dispositions":[],"cast_instances":[{"name":"<required cast name>","status":"<ok|defect|uncertain>","instances":[{"body_id":"<independent inventory id>","location":"<distinct visible body location>","feature_indices":[0,1]}]}],"text_regions":[]}. Never compress observations into verdict labels.\nREQUIRED ASSESSMENT FIELDS (types and choices, not prefilled answers): observedCount: integer counted from the full page; null only when actual panel boundaries cannot be resolved, with the visual ambiguity stated in issues. Do not substitute the requested count or the number of supplied crops. Assess each required check independently: readingOrder, camera, style, story, anatomy, pageText each take exactly one of pass/fail/uncertain from the actual observations. Use pass for supported compliance, fail for a concrete material violation, uncertain only for an unresolved observation; name that unresolved observation in issues. An uncertain check must not erase a confirmed failure or make unrelated checks uncertain. status: warning when a concrete failure is present; otherwise unverified if any required check is unresolved; otherwise pass. breakout: pass/fail/uncertain when requested, not_requested otherwise. issues: array of concrete Japanese problems or unresolved observations, empty only when none. pageEvidence: one string transcribing observed lettering. evidence: array containing every panel observation. Complete observations first and derive every root verdict from them before returning JSON. These fields have no default verdict. Never use a boolean, sentence or object for a root verdict. Supply every panel observation in evidence. Each evidence item MUST include text_regions: an array of observed regions with region_kind (speech_balloon|printed_object|caption|sound_effect|uncertain), text (verbatim or null), container_evidence, and center_x for speech balloons (0 left, 1 right within its native crop, body center excluding tail). A free-floating rounded/thought balloon is speech_balloon; lettering on camera screens, signs or props is printed_object. Standalone action/noise lettering is sound_effect, NEVER speech. Include text_regions:[] in a visibly silent frame without lettering. Do not write silence descriptions as speech. Never guess uncertain text. The program filters speech_balloon regions and sorts their coordinates; your JSON order is not the reading order.';
  const captionInventory=expectsCaption(plan.expectedDialogue||[])
    ? 'For this page also inventory tail-less rectangular narrative captions as caption. Transcribe their verbatim text and visible punctuation, and provide each caption center_x in its observed panel. Keep rounded thought balloons as speech_balloon, and never count sign or prop text as a caption. Assess the physical reading order independently of whether narration has tails; the program compares exact lettering and its container to the authored types.' : '';
  const geminiGeometryInstruction=allowGeminiGeometry&&wholePage
    ? 'Place "complete", "observedCount" and "observedFrames" next to "pageContent". Trace each visible frame, including the actual inset border and parent even if it extends slightly past that parent. Set complete=false if any frame is unresolved. Use full-page coordinates ONLY for frame bounds. For every body, eye and balloon, reset (0,0) to the top-left corner of its own observed frame. Trace a balloon tail from the drawn border outside the head silhouette to its pointed tip. If a tail blends into the hair or cannot be traced, mark the coordinates null. Locate the tail root and tip and trace the pointing direction toward a visible mouth before assigning a speaker. If the direction does not clearly distinguish speakers, mark the owner uncertain. When eyes are visible, describe the iris relative to the eyelid or white of each eye, and give target {description,position:[x,y]} only for a visible target in that frame.'
    : '';
  const geminiPropContinuity=geminiReview
    ? 'For each story-critical prop that appears in multiple panels, match its visible silhouette, construction and current state from first use to later use. Check what the hands actually touch. Do not treat two tools or light sources with a similar purpose as the same object. When they visibly differ and the substitution changes the authored action, name both shapes and panels and record a material story_integrity or object_geometry correction. Use uncertain if the relevant prop is hidden.' : '';
  const response=await phaseRequest(structured?'structured_page':wholePage?'whole_page':'assessment',[geminiGeometryInstruction,inventoryPrompt,captionInventory,prompt,spatial.instruction,geminiPropContinuity,
    'For each clearly featured open palm, pointing arm or crossing limb, add a gesture_observations record for the physical panel where it is visible. Identify subject and location. For ordinary_human_hand count visible fingertips from actual distinct outlines including the thumb, even if there are six. A fully_open palm shows all digits; folded, overlapping or cropped fingers can be partly_hidden. Use null for unreadable counts. Trace the pointing arm back to its own shoulder, including within one panel. Inspect where the shoulder/sleeve and forearm disappear and reappear on either side of a balloon. Put those two actual landmarks in shoulder_landmark and arm_landmark. Use visibly_displaced only if their visible origins/directions make a plausible joint path impossible. Set attachment_basis to visible_mismatch only for two visibly incompatible landmarks, compatible_path for a plausible continuation, occlusion_only for a hidden joint, or uncertain. A hidden root alone is uncertain. Use [] when there is no prominent gesture.',
    'BODY GEOMETRY: In the source panel add one gesture_observations record for the named breakout part with crossing_source set to its panel number, even when the part stops inside the panel. Trace its visible root, intermediate transition and tip against the real shared edge. Set crossing_source=null on other records. Also inspect each visibly suspect head, neck, torso, arm, hand, leg or foot, even without a gesture. In body_geometry use distorted_proportion only when at least three distinct visible landmarks support an implausible ratio at the observed camera depth. Use duplicate_part or wrong_attachment only with at least two distinct landmarks identifying the extra part or incompatible roots. Record the visual comparison in evidence. Coherent foreshortening, stylized motion and overlap are plausible. Hidden landmarks leave uncertain. Use null body_geometry for unrelated observations. A breakout passes only when the named body crosses continuously and the border resumes outside its outline.',
    'HEAD LANDMARKS BEFORE BODY DESCRIPTION: First fill head_inventory for each panel with ONLY distinct visible head/hair rectangles and neutral body_id values. Sweep top-to-bottom across the ENTIRE frame, including below/alongside balloons and behind the foreground actor. Do not identify names, clothing, gestures or expected cast size during this first enumeration. Two spatially separate heads with the same hair are two entries, even if they depict the same person. Then create one physical_bodies entry per landmark, using its exact body_id and copying its rectangle into head_bounds; attach only the body actually connected to that head. Never combine an upper head with the hands/torso beneath a different lower head. A headless visible partial body may have head_bounds=null and no landmark. Reflections or printed depictions are excluded. Compare the two inventories before deriving identities and corrections. Missing or inconsistent coverage remains uncertain, not pass.',
    'GLYPH TRANSCRIPTION, NOT LANGUAGE REPAIR: For each speech_balloon, reading_units is an array with ONE verbatim visible vertical column per string, columns RIGHT TO LEFT and characters TOP TO BOTTOM. For horizontally written speech use one visible row per string, rows top to bottom. Trace every printed glyph; keep repeated words, extra columns, broken grammar and malformed but recognizable lettering exactly as drawn. Never silently correct, complete, deduplicate, paraphrase or infer a natural sentence. Revisit the final column and repeated-looking columns before returning. A genuinely unreadable unit is null, never guessed. Set speech text=null; the program joins reading_units and compares them against withheld expected speech. Non-speech regions use reading_units=null and their verbatim text. Do not omit a visible column to make the sentence sensible.',
    'Return physical_bodies and text_regions once per panel; derive no dialogue array. SPATIAL CENSUS BEFORE IDENTITY: sweep the complete frame from top to bottom and left to right, registering every distinct head with its connected body or visible partial body. Assign neutral spatial IDs (body_1, body_2, ...), never cast names. Similar hair, glasses and clothes at two different positions are TWO body records; never collapse them into one character record or stop at the expected cast size. Only then bind cast and style to those body IDs, retaining every duplicate instance. Never invent hidden bodies. Store projection once in view.evidence, medium once in style_observation.evidence, and pupil/lid observations once in gaze.eye_evidence; omit panel camera/style and gaze.pupil_placement. Cast and body dispositions use feature_indices into their same-panel body features, not copied feature strings. Only per-character counts are derived from instances. Root observedCount is the number of physical comic FRAMES, never a sum of bodies or appearances. Keep the shortest sufficient observation; use null only where unobservable.',
    "MATERIAL DEFECTS FIRST: inspect duplicate/missing identities, connected limbs and joint directions, actual gaze targets and scripted gaze changes, physical panel chronology, dialogue/speaker ownership, and missing story-critical actions or props. Inspect every panel once. A harmless coherent pose/expression, natural foreshortening, occlusion, subtle shading or finish variation is not a defect. Check the requested medium, not an ideal amount of detail. Use the shortest sufficient observation per field; expand only a concrete material defect with an actionable correction. Do not repeat the source or narrate the inspection. Uncertainty never authorizes repair.",responseInstructions].filter(Boolean).join('\n'),spatial.images,signal,{responseFormat:'json_object'});
  cancelled(signal);
  const assessed=parseExperimentalReview(response.text,{...response,stage:'assessment'});
  const pageContent=normalizePageContent(assessed.pageContent);
  if(isConfirmedNonComic(pageContent))return {review:validateExperimentalReview({...assessed,pageContent,unboundObservations:assessed},plan),
    model:response.model,finishReason:response.finishReason,characters:response.text.length,attachedImages:spatial.images.length,requests:1};
  if(wholePage) {
    const nestedGeometry=allowGeminiGeometry&&!Object.hasOwn(assessed,'observedFrames')&&Array.isArray(assessed.root_geometry?.observedFrames)
      ? assessed.root_geometry : null;
    const framesReported=nestedGeometry?.observedFrames??assessed.observedFrames;
    const reportedCount=assessed.observedCount??nestedGeometry?.observedCount;
    const reportedComplete=assessed.complete??nestedGeometry?.complete;
    const conflictingGeometry=Boolean(nestedGeometry&&(
      (assessed.observedCount!=null&&nestedGeometry.observedCount!=null&&assessed.observedCount!==nestedGeometry.observedCount)
      || (assessed.complete!=null&&nestedGeometry.complete!=null&&assessed.complete!==nestedGeometry.complete)));
    const panelEvidence=Array.isArray(assessed.evidence)?new Set(assessed.evidence.map(item=>item?.panel)):new Set();
    // Gemini sometimes omits the redundant flag. Bind only when the returned
    // inventory independently and uniquely covers every observed frame.
    const complete=!conflictingGeometry&&(reportedComplete===true || (allowGeminiGeometry&&reportedComplete===undefined
      &&pageContent?.kind==='comic'&&Array.isArray(framesReported)&&framesReported.length>0
      &&reportedCount===framesReported.length&&assessed.evidence?.length===framesReported.length
      &&panelEvidence.size===framesReported.length&&framesReported.every(frame=>panelEvidence.has(frame?.panel))));
    const geometry=validateExperimentalReview({inspectionKind:'whole-page-geometry',complete,
      observedFrames:framesReported,pageContent,unboundObservations:assessed},plan,{allowGeminiGeometry});
    const observed=geometry.observedFrames;
    const validBinding=observed.length===plan.count&&reportedCount===observed.length
      &&orderObservedFrames(framesReported,plan.count,{structured,allowGeminiGeometry}).every((frame,i)=>frame.panel===i+1);
    const sameCrops=!recheckCrops||observed.every((frame,index)=>matchesReviewCrop(reviewCrops[index],frame));
    if(!sameCrops) geometry.issues=[...geometry.issues,'再検査の拡大範囲と今回観察したコマ境界が一致せず、拡大画像の観察は未確認です。'];
    if(!validBinding||!sameCrops||geometry.readingOrder==='fail') return {review:geometry,model:response.model,
      finishReason:response.finishReason,characters:response.text.length,attachedImages:spatial.images.length,requests:1};
    if(nestedGeometry&&assessed.observedCount==null) assessed.observedCount=reportedCount;
    frames=observed;
  }
  if(Array.isArray(assessed.evidence))assessed.evidence=assessed.evidence.map(entry=>entry&&typeof entry==='object'
    ?expandReviewObservations(entry,{geminiReview,expectedCast:plan.expectedCast}):entry);
  const inventory=assessed;
  const evidence=frames.map((frame,i)=>{
    const findings=Array.isArray(assessed.evidence)?assessed.evidence.filter(e=>e?.panel===i+1):[];
    const transcriptions=Array.isArray(inventory.evidence)?inventory.evidence.filter(e=>e?.panel===i+1):[];
    const transcription=transcriptions.length===1?transcriptions[0]:null;
    const [x,y,w,h]=frame.bounds;
    return {...(findings.length===1?findings[0]:{}),panel:i+1,center:[x+w/2,y+h/2],bounds:frame.bounds,
      physical_bodies:transcription?.physical_bodies??null,text_regions:transcription?.text_regions??null,
      dialogue:readObservedLettering(transcription,expectedPanelLettering(plan,plan.panels[i]),plan.panels[i])?.map(region=>region.text)??null};
  });
  // Read only the compiler's explicit page-text contract, never model-supplied expectations.
  let expectedPageText=null,pageTextOptional=false;
  try {
    const title=JSON.parse(prompt.match(/Title required EXACTLY (null|"(?:\\.|[^"\\])*")\. Footer expected exact text:/)?.[1]);
    const footer=JSON.parse(prompt.match(/Footer expected exact text: (null|\{[^\n]*?\}) \(null means no footer\)/)?.[1]);
    const footerLabels=allowsWatermarkOverlap(prompt)?[]:Object.values(footer||{}).filter(text=>text!=='');
    expectedPageText=[...(title===null?[]:[title]),...footerLabels];
    if(expectedPageText.some(text=>typeof text!=='string'||!text.trim())) expectedPageText=null;
    pageTextOptional=expectedPageText?.length===0;
  } catch { /* Unknown legacy contract must stay unverified. */ }
  let expectedStyles=null;
  try { expectedStyles=JSON.parse(prompt.match(/^EXPECTED PANEL STYLES: (.+)$/m)?.[1]); } catch { /* Missing source media cannot establish style compliance. */ }
  let expectedOutfits=null;
  try { expectedOutfits=JSON.parse(prompt.match(/^EXPECTED OUTFIT SCOPES: (.+)$/m)?.[1]); } catch { /* Missing authority is never supplied by the reviewer. */ }
  return {review:{...assessed,gestureInspection:1,crossingGeometryInspection:1,...(wholePage?{inspectionKind:'whole-page-assessment'}:{}),inspectionVersion:EXPERIMENTAL_INSPECTION_VERSION,pageEvidence:inventory.pageEvidence,expectedPageText,pageTextOptional,expectedStyles,expectedOutfits,evidence,observedFrames:frames.map(frame=>observedFrameRecord(frame,structured))},model:response.model,
    finishReason:response.finishReason,characters:response.text.length,attachedImages:spatial.images.length,requests:1};
}

function depictsDynamicAction(text) {
  const actions=/蹴|跳|飛び|滑[降走りる]|疾走|駆け|突[き進]|踏み込|振り抜|走り抜|飛び出|\b(?:dash|jump|leap|lung(?:e|ing)|skat(?:e|ing)|rush|sprint|swing|plung(?:e|ing))/giu;
  return [...text.matchAll(actions)].some(match=>{
    const before=text.slice(Math.max(0,match.index-30),match.index);
    const after=text.slice(match.index+match[0].length);
    if(/(?:\b(?:never|without|no|not|avoid(?:s|ed)?)\s+(?:(?:a|an|any|[a-z]+ly)\s+)*)$/iu.test(before))return false;
    return !/^(?:[りびみきぎけ]?[出込抜上立進]?[まばらがかさわしけきりびみい]?(?:ない|なかった|なく|ません|ず|ぬ)|[ぁ-ゖ]{0,4}(?:ことはない|わけではない|はしない|もしない))/u.test(after);
  });
}

function actionClimaxDirection(plan,source) {
  const c=plan.composition;
  if(!c||plan.layout!=='free')return '';
  const candidates=c.heroPanels.length?c.heroPanels:source.panels.map(p=>p.id);
  const hero=candidates.find(number=>{
    const p=source.panels[number-1];
    if(!p||!/超広角|広角|短縮|すれすれ|極端なアオリ|wide[ -]?angle|foreshorten|extreme low/i.test(p.camera)
      ||/望遠|telephoto/i.test(p.camera))return false;
    return depictsDynamicAction(extractActionOnly(p.text,source.castList));
  });
  if(!hero)return '';
  const overlay=c.foregrounds?.find(f=>f.panel===hero);
  const breakout=c.breakouts?.find(b=>b.panel===hero);
  const target=breakout?.into??overlay?.over[0];
  const rects=pageCompositionRects(plan);
  const edgeRoute=breakout
    ? `P${hero}.${breakoutEdge(rects[hero-1],rects[target-1])} から P${target}.${breakoutEdge(rects[target-1],rects[hero-1])} へ`
    : '';
  const crossing=target
    ? ` P${hero} → P${target}: ${edgeRoute?`${edgeRoute}、台本の動きと指定通過点を合わせ、送り側の関節から受け枠の絵の中まで輪郭を通す。届く位置に元の身体を構え、受け側には先端の周りまで背景の空きを取る。`:'台本の前景配置どおり、送り側の身体の輪郭を受け側の絵に重ねる。'} 枠と白い溝は輪郭の背後で途切れ、輪郭の外で再開する。このシルエットを先に決め、受け側の顔・動作・台詞をその脇へ置く。`
    : '';
  const panel = source.panels[hero-1].text;
  const mentionsMotionBlur = Boolean(readDirectionalBlurIntent(authoredPanelAction(source.panels[hero-1],source.castList)));
  const contourBlur = mentionsMotionBlur ? ' 台本で局所ブラーを指定した箇所は、輪郭線と色を動く方向へ短くにじませる。範囲の外は鮮明に保つ。' : '';
  const streaks = allowsPanelSpeedLines(panel,source.context)
    ? (mentionsMotionBlur
      ? ' 背後に長短・太細のついた流線の束を走らせる。流線と輪郭自体の局所ブラーを描き分ける。'
      : ' 背後に長短・太細のついた流線の束を走らせ、動く輪郭には紙白を残す。')
    : '';
  const sound = buildMangaSfxLettering(`${source.context}\n${panel}`,{actionClimax:true}) ? ' 台本の音源のすぐ横へ、力の向きと強さを筆圧で見せる描き文字を置く。指定の音は原文どおり一度。' : '';
  const closest=breakout
    ? `最前面は${breakout.part}。${edgeRoute}、指定の部位の付け根から受入枠まで一枚の輪郭を通す。${mentionsMotionBlur?'枠越えの部位は同じ身体から続く形にし、':'指定部位の輪郭は鮮明に保ち、'}別の手足や受入枠の頭で越境を代用しない。`
    : overlay
      ? '台本のCameraを保ち、表情と動作が同時に読める距離から撮る。枠越えは人物全体の位置と枠の重なりで作り、腰や脚だけをレンズに突き出さない。'
      : '台本のCameraと自然な人体の比率を保ち、姿勢と背景の奥行きで速度を見せる。';
  return `ACTION CLIMAX P${hero}: 力の起点は奥に小さく。台本の動作の最中、支持点から重心が移る瞬間を選ぶ。腰と肩をずらし、胴の傾きと手前へ重なる形で一続きの強い斜線を描く。輪郭だけでも起点・進行方向・接近が読める姿勢にする。${closest}${contourBlur}${streaks}${sound} 山場だけ筆圧と黒、カラーなら明暗と色の差を強める。前後の溜めと静止を残す。${crossing}`;
}

// A fresh draw after an unrelated return starts from the approved script.
// The original STEP3 plan and the rejected pixels stay in their own history.
export function buildScriptRedrawPrompt({scenario,castList,finalPrompt,colorMode,bookPresentation,bookMetadata,userDirection}) {
  const script=String(scenario||'').replace(/<thought>[\s\S]*?<\/thought>/gi,'').trim();
  const panels=getScenarioPanelBlocks(script);
  if (!panels.length) throw new Error('作画に使うコマ台本が見つかりません。');
  const lines=String(finalPrompt||'').split(/\r?\n/);
  const render=readRenderOptions(finalPrompt);
  const footer=readFooterLettering(finalPrompt);
  const mono=colorMode==='monochrome';
  const context=script.slice(0,script.indexOf(panels[0].header));
  const topic=bookPromptContext(context.split(/\r?\n/).filter(line=>!/^\s*PageComposition\s*[:：]/i.test(line)).join('\n').trim(),normalizeBookPromptMetadata(bookMetadata));
  const composition=readPageComposition(script,panels.length);
  const frames=lines.filter(line=>/^\[PAGE FRAME P\d+ \||^rect=/.test(line));
  const printTitle=lines.find(line=>/^Top title EXACTLY /.test(line));
  const prompt=[
    `A4縦の日本漫画の完成原稿を1ページ描く。全${panels.length}場面、右から左、上から下。\n${topic}`,
    mono?'紙白と墨、黒ベタと網点の白黒漫画。':'日本のフルカラー漫画。色と光で焦点と前後の距離を見せる。',
    !mono && String(finalPrompt||'').includes(NORMAL_COLOR_G_PEN) && buildNormalPanelRendering('color'),
    '人物設定（非印字）',mono?sanitizeMonochromeSourceDescription(castList||''):castList,
    REDRAW_SCRIPT_START,
    ...panels.map(panel=>panel.text.trim()),
    REDRAW_SCRIPT_END,
    typeof render.showBubblePeriods === 'boolean' && [
      'These printable values set the speech-balloon punctuation for the source script above.',
      ...panels.map(panel=>`- Panel ${panel.num} required dialogue: ${extractDialogueOnly(panel.text,castList,{forImagePrompt:true,forScriptLock:true,showBubblePeriods:render.showBubblePeriods})}`),
    ].join('\n'),
    buildReaderRevealImageLock(panels.map(panel=>panel.text)),
    printTitle || (render.showTitle?`Top title EXACTLY ${JSON.stringify(extractScenarioTitle(script))}`:''),
    ...lines.filter(line=>/^ACTION CLIMAX P\d+:/.test(line)),
    buildMangaSfxLettering(script),
    userDirection ? `演出の希望（非印字）: ${userDirection}` : lines.find(line=>/^演出の希望（非印字）:/.test(line)),
    composition && `枠・前景・読順の設計（非印字）: ${JSON.stringify(composition)}`,
    ...frames,
    ...lines.filter(line=>/^INCOMING FROM P\d+:/.test(line)),
    ...lines.filter(line=>/^(?:SHARED FRAME MEDIUM RECIPE (?!NORMAL)|画風 (?!NORMAL)|Applies only to P\d+)/.test(line)),
    mono && MONOCHROME_RENDERING_LOCK_COMPACT,
    buildRenderOptionsContract({...render,watermarkTexts:footer||undefined,bottomBleed:composition?.bleed?.some(item=>item.edges.includes('bottom')),fullBleed:Boolean(composition?.bleed?.length)}),
    !footer && lines.find(line=>/^FOOTER ONLY:/.test(line)),
    !render.mosaicCopyrightedCharacters && COPYRIGHT_MOSAIC_TARGET_SCOPE,
    buildProtectedCastContract(collectCastNameEntries(castList||'').map(entry=>entry.displayName)),
    bookPresentation && buildBookPresentation(bookPresentation),
  ].filter(Boolean).join('\n');
  return assertImagePromptBudget(prompt);
}

// A page foreground has a source camera and a single body. Local scene prose
// may repeat its compositing note, so keep that note only in PageComposition.
function withoutRepeatedForeground(text, figures) {
  if (!text) return text;
  // Keep a short receiving-edge prefix with its verb, so removing the
  // compositing note cannot leave "左の枠線には、" attached to local acting.
  const clauses=text.split(/(?<=[、。！？!?])|(?<=\n)/u);
  const groups=[];
  for(const clause of clauses){
    if(/^(?:画面)?[上下左右]?(?:側)?の?(?:背景と)?枠線(?:には|に|は|を)、$/u.test(groups.at(-1)||''))groups[groups.length-1]+=clause;
    else groups.push(clause);
  }
  return groups.filter(clause => {
    if (/[「『"]/u.test(clause)) return true;
    const overlay = /(?:(?:一部|輪郭|腕|手|脚|靴|膝|頭|肩|胴|衣装)[^、。！？\n]{0,24}前景|共有辺|枠|溝|コマ)[^、。！？\n]{0,28}(?:重な|重ね|越|はみ出|またぐ)|\b(?:border|gutter|panel)\b.{0,26}\b(?:cross(?:es|ing)?|overlap(?:s|ping)?)\b/iu;
    if (!overlay.test(clause)) return true;
    // Receiver prose may reserve empty room for the same silhouette.
    if (/(?:余白|空間|場所|位置)(?:を|は)[^、。！？\n]{0,24}(?:空け|確保|残す)|\b(?:reserve|leave|keep)\b.{0,42}\b(?:room|space|margin|area)\b/iu.test(clause)) return true;
    return !figures.some(({panel,character,aliases}) => clause.includes(character)
      || (/(?:コマ|枠).{0,16}(?:から|より)(?:続く|連なる|伸びる)/u.test(clause)
        && aliases.some(alias=>clause.includes(alias+'の')))
      || clause.includes('P'+panel+'から') || clause.includes(panel+'コマ目から'));
  }).join('').trim();
}

function stripReceivingForegroundProse(plan,source) {
  const foregrounds=plan.composition?.foregrounds;
  if (!foregrounds?.length) return {plan,source};
  const cast=collectCastNameEntries(source.castList);
  const figures=foregrounds.map(figure=>{
    const owners=cast.filter(entry=>entry.aliases.includes(figure.character));
    const aliases=owners.length===1?owners[0].aliases.filter(alias=>
      !cast.some(other=>other!==owners[0]&&other.aliases.includes(alias))):[];
    return {...figure,aliases};
  });
  const receivers=panel=>figures.filter(figure=>figure.over.includes(panel));
  const sourcePanels=source.panels.map(panel=>{
    const incoming=receivers(panel.id);
    if (!incoming.length) return panel;
    const text=panel.text
      .replace(/^([ \t]*\[Camera[ \t]*[:：][ \t]*)([^\]\r\n]*)(\])/gim,
        (_,label,description,close)=>label+withoutRepeatedForeground(description,incoming)+close)
      .replace(/^([ \t]*(?:状況|Action)[ \t]*[:：][ \t]*)([^\r\n]*)/gim,
        (_,label,description)=>label+withoutRepeatedForeground(description,incoming));
    return {...panel,text,camera:withoutRepeatedForeground(panel.camera,incoming)||panel.camera};
  });
  const plannedPanels=plan.panels.map(panel=>{
    const incoming=receivers(panel.sourcePanel);
    if (!incoming.length) return panel;
    return {...panel,camera:withoutRepeatedForeground(panel.camera,incoming)||panel.camera,action:withoutRepeatedForeground(panel.action,incoming)};
  });
  return {plan:{...plan,panels:plannedPanels},source:{...source,panels:sourcePanels}};
}

function experimentalImagePromptLimit({providerFamily, promptMaxChars}={}) {
  if (promptMaxChars != null) return promptMaxChars;
  return normalizePromptProviderFamily(providerFamily??PROMPT_PROVIDER_FAMILIES.GEMINI)===PROMPT_PROVIDER_FAMILIES.CHATGPT ? OPENAI_IMAGE_PROMPT_MAX_CHARS : undefined;
}

function experimentalPromptBudgetText(prompt,{providerFamily,imageReferenceCount}={}) {
  const multipart=imageReferenceCount>0
    &&normalizePromptProviderFamily(providerFamily??PROMPT_PROVIDER_FAMILIES.GEMINI)===PROMPT_PROVIDER_FAMILIES.CHATGPT;
  return multipart ? normalizeImagePromptForMultipart(prompt) : prompt;
}

export function buildExperimentalImagePrompt(plan, source, options={}) {
  ({plan,source}=stripReceivingForegroundProse(plan,source));
  const presentation=options.bookPresentation?buildBookPresentation(options.bookPresentation):'';
  const dial=clockDialDirection(source.panels.map(panel=>authoredPanelAction(panel,source.castList)).join('\n'));
  const finalDirections=(dial?'\n'+dial:'')+presentation;
  const fixedLayout=requestsFixedPageGeometry(source.userDirection||'');
  const panelLayout=fixedLayout
    ?'コマ割り（必須・非印字）: 利用者が明示した枠の並び・大きさと、各PAGE FRAMEの位置関係を保持する。'
    :'コマ割り（必須・非印字）: 格子状のコマ割りは禁止。全段を水平な帯にそろえず、斜めの境界・段をまたぐ大コマ・差し込み・開放辺のうち、PAGE FRAMEで指定した形を絵に出す。コマの大小差や全幅コマだけで格子を崩した扱いにしない。各枠の位置、頂点、重なり、読順を保ち、別の段へ境界線を延長しない。';
  const direction='撮影と動作（必須・非印字）: 左右・前後と高さは各Cameraの撮影位置を厳守。アオリ・フカンは見える下面・上面、広角・望遠は遠近の強調・圧縮、ダッチアングルは画面の傾きで描き分ける。モーションブラーは指定の動く輪郭に沿わせ、枠越えは指定部位が指定の辺を越えて受け側まで一続きに見えるよう描く。出力前に配置・撮影・動作を台本と照合する。';
  const panelCuts=plan.count>1?'PANEL CUTS: 各コマを独立したカットとして撮影し、床・棚・壁・背景の透視線や効果線をそれぞれの枠の位置で止める。枠越えは元のCameraと身体の長さを保つ一続きの前景。別カットを先に描き、その空いた部分の手前に前景を重ね、輪郭の背後だけ枠と溝を隠す。接触指定がない枠越えでは受け側の顔・手・道具から間をあけ、接触に見える接線を避ける。指定のない接触・受け渡し・動作の続きは作らない。':'';
  const leadingDirections=[panelLayout,direction,panelCuts].filter(Boolean).join('\n')+'\n';
  const overflowDirections=[
    fixedLayout
      ? 'コマ割り（必須・非印字）: 明示された枠の並び・大小・PAGE FRAMEの相対位置を保持。'
      : 'コマ割り（必須・非印字）: 格子禁止。指定の斜辺・段またぎ・差し込み・開放辺を描く。大小差/全幅のみでは不可。コマの位置/頂点/重なり/読順を保ち、境界を別段へ延長しない。',
    '撮影と動作（必須・非印字）: Cameraの左右/前後/高さを厳守。仰俯角=下面/上面、広角/望遠=遠近の強調/圧縮、ダッチ=光軸回りの傾き。指定の動く輪郭だけにブラー。指定部位を指定辺から受入枠まで一続きに越境。出力前に台本と照合。',
    panelCuts && 'PANEL CUTS: 各枠は別カット。床/棚/壁の透視線・効果線は枠で止める。枠越えは元Camera/身体寸法を保つ一続きの前景。受入カットを先に描き、空間に前景を重ねて輪郭の背後だけ枠/溝を隠す。接触指定がなければ顔/手/道具から離し、接線・受け渡し・続きの動作を作らない。',
  ].filter(Boolean).join('\n')+'\n';
  const maximum=experimentalImagePromptLimit(options);
  const budgetTail=experimentalPromptBudgetText(finalDirections,options);
  if(maximum!==undefined&&budgetTail.length>=maximum)assertImagePromptBudget(budgetTail,maximum-1);
  const available=maximum===undefined?undefined:maximum-budgetTail.length;
  const prompt=buildExperimentalImagePromptBase(plan,source,{...options,promptMaxChars:available,leadingDirections,overflowDirections})+finalDirections;
  if(finalDirections&&maximum!==undefined)assertImagePromptBudget(experimentalPromptBudgetText(prompt,options),maximum);
  return prompt;
}
const CROSSING_SIDE_NAME={上:'top',下:'bottom',左:'left',右:'right'};

function buildPageForegroundStaging(plan,source,rects) {
  if(!plan.composition)return '';
  const foreground=pageCompositionForeground(plan,source);
  const edgeDirections=plan.composition.breakouts.map(({panel,into,part})=>{
    const receivingEdge=breakoutEdge(rects[into-1],rects[panel-1]);
    const incomingEdges=String(source.panels[into-1].text??'').matchAll(/(?:腕|脚|足|手|肩|頭|胴|髪|輪郭|体)[^。\n]{0,20}?([上下左右])辺から(?:入|続|つな|現|伸)/g);
    const conflicts=[...incomingEdges].some(([,side])=>CROSSING_SIDE_NAME[side]!==receivingEdge);
    if(!conflicts)return '';
    const sourceEdge=breakoutEdge(rects[panel-1],rects[into-1]);
    return `CROSSING EDGE PRIORITY: ${part} from P${panel}.${sourceEdge}. Use receiving edge P${into}.${receivingEdge}; this shared edge takes priority over conflicting panel prose for this crossing body.`;
  }).filter(Boolean);
  return [foreground,...edgeDirections].filter(Boolean).join('\n');
}

function buildExperimentalImagePromptBase(plan, source, { colorMode, providerFamily=PROMPT_PROVIDER_FAMILIES.GEMINI, geminiVisualDirection=false, mosaicCopyrightedCharacters=false, showWatermarks:watermarksEnabled=false, watermarkTexts, showTitle=true, showBubblePeriods, referenceContext='', hasCharacterReferences=true, imageReferenceCount, imageEngineLabel='Gemini', scenarioModelLabel, promptMaxChars=OPENAI_IMAGE_PROMPT_MAX_CHARS, leadingDirections='', overflowDirections=leadingDirections }={}) {
  const limbDirection=LIMB_REACH_AND_GRIP+gestureDrawingDirection(source.panels.map(p=>p.action));
  const effectiveProviderFamily=normalizePromptProviderFamily(providerFamily);
  const useGeminiVisualDirection=geminiVisualDirection && effectiveProviderFamily===PROMPT_PROVIDER_FAMILIES.GEMINI;
  const showWatermarks=hasVisibleWatermarks(watermarksEnabled,watermarkTexts);
  validateExperimentalPlan(plan,source);
  const rects=pageCompositionRects(plan);
  const crossingDirections=breakoutFrameDirections(plan.composition,rects,source.panels);
  const spans=(hasStructuredFrames(plan)?[]:spanningPanelGroups(rects)).map(([tall,top,bottom])=>
    `右P${tall+1}は左の上P${top+1}と下P${bottom+1}の高さを合わせた未分割の一枠。左P${top+1}/P${bottom+1}の横境界は左列だけで止め、右P${tall+1}へ延長しない。`);
  const readingPairs=rects.flatMap((rect,i)=>{
    const next=rects[i+1];
    return next&&rect.y===next.y&&rect.x>next.x?[`P${i+1} RIGHT precedes P${i+2} LEFT`]:[];
  });
  const title=extractScenarioTitle(source.bookMetadata?source.context:source.scenario);
  const sourceFacts=experimentalStoryFacts(source);
  // A source beat can describe the entire reach, including the far fingertip.
  // Keep that beat across the pair instead of completing it inside both shots.
  const sharedBeats=[];
  const contactActions=plan.panels.map((panel,index)=>{
    const {contactActions:contacts=[],contactSource:sender}=crossingDirections[index];
    if(!sender&&!contacts.length)return '';
    const original=source.panels[panel.sourcePanel-1];
    const facts=sourceFacts[panel.sourcePanel-1].replace(/^[^\n]*\n/, '').replace(/\r?\n/g,' ');
    const fallback=authoredPanelAction(original,source.castList)?'':panel.action;
    if(sender){
      const from='P'+(index+1),to='P'+sender.into;
      sharedBeats.push(`共有動作 ${from}→${to}（同時刻の別々のカット、非印字）。両方をそれぞれのCameraで描く。境界を越えて見せるのは${sender.part}の輪郭だけ。姿勢から接触までの台本: ${facts||fallback} 触れる先端と物が出会う箇所は${to}内の一点。`);
      return [...contacts,`共有動作の${from}側の切り取り。元のCameraで姿勢、視線、表情、支持点を描く。${sender.part}は同じ身体から${from}.${sender.edge}へ向かい、共有辺を通って一つの輪郭のまま${to}へ続く。関節の間の長さと短縮遠近を保つ。届く距離に身体や物を境界近くへ配置する。先端と物の接触は${to}で一度だけ見える。指定の局所ブラーはその輪郭に沿わせる。`].join(' ');
    }
    return [...contacts,facts,fallback].filter(Boolean).join(' ');
  });
  const foregroundStaging=[buildPageForegroundStaging(plan,source,rects),...sharedBeats].filter(Boolean).join('\n');
  const revealLock=buildReaderRevealImageLock(source.panels.map(panel=>panel.text));
  const motionRules=buildMotionEffectRules(source.panels.map(panel=>authoredPanelAction(panel,source.castList)),
    {japanese:true,geminiDirection:useGeminiVisualDirection});
  const motionRule=motionRules.length?`${motionRules.join('\n')}\n`:'';
  const directionalBlurStyle = motionRules.some(rule => rule.startsWith('方向ブラー（'))
    ? '台本で指定した方向ブラーはその部位と動線に沿わせる。主動作/接触/文字は読み取れるように描き、静止へ動きを捏造しない。'
    : '任意の方向ブラーは指定動線に沿い、主動作/接触/文字を保持、静止へ動きを捏造しない。';
  const authoredDirection=source.userDirection?.trim();
  const artDirection=authoredDirection?`演出の希望（非印字）: ${authoredDirection}\n画材・線・省略の指示を該当場面に適用し、出力のカラー／白黒設定、台本の動作・台詞・Cameraを保持。` : '';
  const actionStaging=plan.layout==='free'?ACTION_STAGING_DIRECTION:'';
  const climax=actionClimaxDirection(plan,source);
  const geminiSketchDirection=useGeminiVisualDirection ? [
    '下描き（非印字）: コマごとのCameraを先に決め、その位置から人物・道具・背景を同じ透視で描く。アオリは見える下面、フカンは見える上面、左右前後の撮影位置は手前と奥の重なりで示す。広角の前後の尺度差、望遠の遠近圧縮、ダッチアングルの光軸回りの傾きはそれぞれ指定されたコマに描く。局所モーションブラーは指定の動く輪郭に沿わせ、接点・顔・文字を読めるように保つ。',
    ...plan.panels.flatMap(({breakout},index)=>{
      if(!breakout?.required)return [];
      const {into,part}=breakout;
      const fromEdge=breakoutEdge(rects[index],rects[into-1]);
      const toEdge=breakoutEdge(rects[into-1],rects[index]);
      return [`指定枠越え P${index+1}.${fromEdge} → P${into}.${toEdge}: ${part}を下描きの最初に元の身体から受け枠内の空白まで一続きに通す。途中で共有辺と白溝をまたぎ、先端を受け枠内の絵の上へ出す。別の手足や小道具のはみ出しで代用しない。両方の枠線と白溝を輪郭の背後で隠し、輪郭の外で再開する。越境した部位の視点と画風は送り側のコマを保つ。受け側の時点・演技・台詞はその周囲に置き、渡った輪郭を新しい腕や身体として描き足さない。`];
    }),
  ].join('\n') : '';
  const geminiStaging=useGeminiVisualDirection
    ? '完成ページの主役は台本で最も強調する一場面。指定の視点・体勢のまま重心がどこに掛かり、手前と奥のどこに人物や物が見えるかを描く。顔・手・小道具など意味のある部分へ線と明暗を集め、周囲に台詞の余白を置く。小コマはそれぞれの視点と間を生かす。指定された画角、画風、台詞と読順を保つ。作画は中央のA4縦紙面にまとめる。画像全体が3:4ならA4紙面の左右に余る部分は無地の白。紙面の上下左右の外縁は、題字・人物・枠・フッターを切らずに読める約0.6%の細い余白とし、コマ間の溝は構図に合わせる。複数の場面に続く小道具は、その形・大きさ・持ち主と直前の状態を引き継ぐ。似た用途の物でも、台本が区別する物は同じ物に置き換えない。出し入れ、開閉、点灯などの変化は、台本でその出来事が起きる場面に描く。'
    : '';
  const authoredStaging=[geminiStaging,artDirection,actionStaging].filter(Boolean).map(rule=>`\n${rule}`).join('');
  const overflowStaging=[geminiStaging,artDirection,actionStaging&&
    'ACTION STAGING: 指定視点/レンズ、表情と身振りを主役に自然な比率と短縮。' + ACTION_PERSPECTIVE + '姿勢と軌道で勢いを出し、接点と身体のつながりは明瞭。効果線/残像/衝撃の描き文字は動線に沿う補助。残像を別の身体にしない。主役と接点に描き込みを集め、他は明暗の面/余白で抜く。静止と速度の差を出し、未指定の静止/会話に速度効果を足さない。'
  ].filter(Boolean).map(rule=>'\n'+rule).join('');
  const openBorders=plan.composition?.frames?.some(f=>Object.values(f.borders||{}).includes('open'));
  const activeOutfit=readExplicitOutfit(source.context);
  // Move only the authored global line, outside reference observations. Keep the
  // source intact for panel scopes/QA and preserve every other context byte.
  let renderedContext=source.context, sceneOutfit='';
  if(activeOutfit){
    const line=[...source.context.matchAll(/[^\r\n]+/g)].find(match=>readExplicitOutfit(match[0])===activeOutfit);
    if(line){
      const start=line.index,end=start+line[0].length;
      const after=source.context.slice(end).match(/^\r?\n/)?.[0]||'';
      const before=source.context.slice(0,start).match(/\r?\n$/)?.[0]||'';
      sceneOutfit=line[0]+(after||before||'\n');
      renderedContext=source.context.slice(0,start-(after?0:before.length))+source.context.slice(end+after.length);
    }
  }
  const scopedOutfit=hasScopedOutfitAssignment(activeOutfit,collectCastNameEntries(source.castList),source.castList);
  const panelOutfits=source.panels.map(panel=>readExplicitOutfit(panel.text));
  const watermark=buildMangaWatermark({imageEngineLabel,scenarioModelLabel,systemVersion:SYSTEM_VERSION,isChatGPTFamily:/^ChatGPT/.test(imageEngineLabel)});
  const bottomBleed=plan.composition?.bleed.some(b=>b.edges.includes('bottom'))??false;
  const topBleed=plan.composition?.bleed.some(b=>b.edges.includes('top'))??false;
  const fullBleed=Boolean(plan.composition?.bleed.length);
  const noPageTitle=pageTitleSuppression(fullBleed);
  const castRules=plan.panels.map(p=>experimentalCastRule(p,source,colorMode).split('\n'));
  const contactDetails=castRules.map(rules=>rules.includes(CONTACT_DETAIL_CAST_RULE));
  const contactMedium=(index,style)=>{
    const texture={POP_ART:'太い輪郭と規則的なBen-Day網点',SKETCH:'鉛筆の線とハッチング',GEKIGA:'細いペンの交差線と光の抜き',WATERCOLOR:'紙白とにじむ薄い絵具'}[style];
    return `FRAME MEDIUM P${index+1} — ${style}: 受け側の物と背景に${texture||style+'の描法'}を使う。接点まで続く部位は送り側の画材・照明を引き継ぐ。`;
  };
  const monochromeIdentity = colorMode === 'monochrome' ? buildIdentityMatrix(source.castList, {monochrome:true}) : '';
  const referenceCast = effectiveProviderFamily===PROMPT_PROVIDER_FAMILIES.CHATGPT ? stripWeightTags(cleanCastList(source.castList,scopedOutfit?'':activeOutfit)) : cleanCastList(source.castList,scopedOutfit?'':activeOutfit);
  // Share the four-panel lettering boundary: Bn values are printable, while
  // speaker ownership and balloon geometry remain nonprinting metadata.
  const dialogueBlocks=compact=>plan.panels.map(p=>extractDialogueOnly(source.panels[p.sourcePanel-1].text,source.castList,{forImagePrompt:true,compactMetadata:compact,separateMetadata:true,showBubblePeriods}));
  const fullDialogue=dialogueBlocks(false),compactDialogue=dialogueBlocks(true);
  // Hoist only identical compiler-owned rules. Never deduplicate source prose,
  // actor rosters, dialogue, or panel-specific staging by textual similarity.
  const commonCast=new Map();
  castRules.forEach((rules,index)=>rules.forEach(rule=>{
    if(/^(?:CAST INSTANCE LOCK:|CAST DEPTH:)/.test(rule)) {
      if(!commonCast.has(rule)) commonCast.set(rule,[]);
      commonCast.get(rule).push(index+1);
    }
  }));
  const styles=[...new Set(plan.panels.map(p=>source.panels[p.sourcePanel-1].style))];
  // Facial construction stays shared; this mode shades it with pen strokes,
  // not the large solid shadow planes used by the previous recipe.
  const recipes={NORMAL:colorMode==='monochrome'&&hasCharacterReferences&&imageReferenceCount!==0?'Use the established source/reference character drawing style throughout faces, clothing, props and setting. Preserve the usual eye geometry and clean contours; do not inherit another frame’s special medium or hatch treatment.':buildNormalPanelRendering(colorMode),...(colorMode==='monochrome'?MONOCHROME_EMOTION_STYLES:COMPACT_EMOTION_STYLES),
    GEKIGA:`In THIS PANEL ONLY, fully redraw faces as realistic GEKIGA manga. ${GEKIGA_FACE_CONSTRUCTION} Primary facial shading is dense fine pen hatching and crossing strokes, retaining narrow light gaps between lines. Solid black is a secondary accent in local occlusion/contact shadows. Keep recognizable identity/age, scripted emotion, gaze, Camera/Action and body acting. ${colorMode==='monochrome'?'BLACK AND WHITE ink on paper.':'FULL COLOR; opaque local color beneath the pen drawing.'}`};
  const sfxLettering = buildMangaSfxLettering(source.scenario);
  const effects=[...new Set(plan.panels.flatMap(p=>p.visualEffects??[]))];
  // With no visual inputs the script is the image model's only scene reference.
  // Keep each authored beat inside its own reviewable frame, with its own speech.
  if (colorMode==='color' && effectiveProviderFamily===PROMPT_PROVIDER_FAMILIES.CHATGPT && imageReferenceCount===0) {
    const composition=plan.composition;
    const directions=source.userDirection ? source.userDirection.split(/\r?\n/) : [];
    const authoredInk=directions.some(line=>line.trim().startsWith(NORMAL_COLOR_G_PEN));
    const frames=plan.panels.map((panel,index)=>{
      const original=source.panels[panel.sourcePanel-1];
      const action=authoredPanelAction(original,source.castList);
      const rect=rects[index], number=index+1;
      const crossover=panel.breakout;
      return [
        `[PAGE FRAME P${number} | ${physicalPanelPosition(rect,plan.layout==='free'?rects:null)}${number===plan.count?' | FINAL ENDING':''}]`,
        `rect=${JSON.stringify(rect)}; source beat=${panel.sourcePanel}; kind=${panel.kind};`,
        `Camera: ${original.camera}; Style: ${original.style||'NORMAL'}; Action: ${contactActions[index]||action||panel.action}`,
        contactDetails[index] && getPanelShotExecution(original.camera,{compact:true,contactDetail:true}),
        contactDetails[index] && contactMedium(index,original.style),
        crossingDirections[index].outgoing,
        ...crossingDirections[index].incoming,
        panelOutfits[index] && `FRAME OUTFIT: ${panelOutfits[index]}`,
        ...castRules[index].filter(rule=>!commonCast.has(rule)),
        `Dialogue: ${panel.dialogueIds.length?compactDialogue[index]:'SILENT'}${frameLettering(original.text)}`,
        crossover && `${crossover.required?'REQUIRED BREAKOUT':'Optional breakout'}: P${number}.${breakoutEdge(rect,rects[crossover.into-1])} → P${crossover.into}: ${crossover.part}。共有辺を越える部位を元の身体につなげ、枠線は輪郭の後ろで途切れ、先で再開。隣の演技と文字は読めるように。`,
        `[END PAGE FRAME P${number}]`,
      ].filter(Boolean).join('\n');
    });
    const renderOptions={mosaicCopyrightedCharacters,showWatermarks,watermarkTexts,showTitle,showBubblePeriods,bottomBleed,fullBleed};
    return [
      `Create ONE complete Japanese manga page with EXACTLY ${plan.count} ${openBorders||plan.composition?.foregrounds?.length?'distinct story scenes':'framed panels'}. A4縦のフルカラー漫画。下の物語を日本式に右から左、上から下へ描く。`,
      leadingDirections.trimEnd(),
      climax,
      source.context,
      directions.length && `演出の希望（非印字）: ${directions.join('\n')}`,
      /モノクロ|白黒|monochrome|black[- ]and[- ]white/i.test(authoredDirection||'') && '元の画材と線の希望を活かし、ページ全体の出力は選択されたフルカラー。台本のCamera・動作・台詞を保持。',
      '[TEXT-ONLY CAST]', stripWeightTags(source.castList||''), '[END TEXT-ONLY CAST]',
      '人物設定に沿って外見と衣装を一貫させ、台本の衣装指定を該当人物に適用。各場面の画風で人物・小道具・背景を描く。',
      scopedOutfit||panelOutfits.some(Boolean)?OUTFIT_SCOPE_CONTRACT:'',
      showTitle && `Top title EXACTLY ${JSON.stringify(title)}: 上部の読みやすい位置に大きな極太長体ゴシック。${topBleed?'上タチキリの絵を題字の背後まで続ける。':'第1コマより上の白地に置く。'}`,
      '台詞は各DialogueのBn本文だけを吹き出しに一度ずつ、漫画明朝の縦書き。B1から右→左、尾を指定話者へ。SILENTは無言。Camera・話者名・枠番号は非印字。',
      sfxLettering,
      composition ? pageCompositionRendering(plan) : `PAGE PLAN: ${plan.reason}`,
      plan.pageIntent && plan.pageIntent!==plan.reason && `演出: ${plan.pageIntent}`,
      composition && foregroundStaging,
      actionStaging,
      revealLock,
      ...spans, ...readingPairs,
      ...[...new Set(styles.map(style=>style||'NORMAL'))].map(style=>`画風 ${style}: ${style==='NORMAL'&&authoredInk?recipes.NORMAL.replace(NORMAL_COLOR_G_PEN+' ',''):recipes[style]||style}`),
      ...frames,
      ...effects.map(id=>`Applies only to ${plan.panels.flatMap((p,i)=>p.visualEffects?.includes(id)?[`P${i+1}`]:[]).join(', ')}: ${EXPERIMENTAL_VISUAL_EFFECTS[id].instruction}`),
      '各場面で登場人物は一人につき一つの身体。Cameraの高さ・レンズ・向きと人物同士や道具への視線を絵に反映。俯瞰は上面、アオリは下面と背景の遠近で表現。前景と背景の位置を保ち、動作に応じて本人が手の届く距離から道具に触れる。表情と動作の前後を読めるようにする。',
      limbDirection,
      motionRule.trimEnd(),
      buildRenderOptionsContract(renderOptions),
      !mosaicCopyrightedCharacters && COPYRIGHT_MOSAIC_TARGET_SCOPE,
      buildProtectedCastContract(collectCastNameEntries(source.castList).map(entry=>entry.displayName)),
      showWatermarks && !watermarkTexts && `FOOTER ONLY: Bottom-left EXACTLY ${JSON.stringify(DEFAULT_LEFT_WATERMARK)}. Bottom-right EXACTLY ${JSON.stringify(watermark)}. 横書き各1回。`,
    ].filter(Boolean).join('\n');
  }
  // Native monochrome is drawn directly, not a color manuscript followed by
  // grayscale conversion. Bind each exact medium recipe once and keep authored
  // facts/dialogue local. The color renderer below deliberately remains intact.
  if(colorMode==='monochrome') {
    const dominant=Boolean(plan.composition?.foregrounds?.length);
    const subjectFirst=effectiveProviderFamily===PROMPT_PROVIDER_FAMILIES.CHATGPT && imageReferenceCount===0;
    const media=styles.map(style=>`SHARED FRAME MEDIUM RECIPE ${style}: ${recipes[style]}`).join('\n');
    const frames=plan.panels.map((p,i)=>{
      const orig=source.panels[p.sourcePanel-1];
      // The source beat already contains the complete authored acting. Do not
      // repeat a potentially contradictory AI paraphrase as QA's Action truth.
      const authoredAction=extractActionOnly(orig.text,source.castList).trim();
      // extractActionOnly's explicit no-description fallback is compiler text,
      // not authored acting; keep the STEP3 staging in that sparse-input case.
      const sourceAction=authoredAction&&authoredAction!=='Characters interacting dynamically based on dialogue.'
        ?sourceFacts[p.sourcePanel-1].replace(/^Source beat[^\n]*\n/, '').replace(/\r?\n/g, ' ')
        :p.action;
      const incoming=[...crossingDirections[i].incoming];
      for(const f of plan.composition?.foregrounds||[])if(f.over.includes(i+1))incoming.push(`PAGE FIGURE FROM P${f.panel}: ${f.character}; connected foreground keeps P${f.panel} medium; local actors keep this frame's medium.`);
      const edge=p.breakout?.required?breakoutEdge(rects[i],rects[p.breakout.into-1]):null;
      const opposite={top:'bottom',bottom:'top',left:'right',right:'left'};
      return `[PAGE FRAME P${i+1} | ${physicalPanelPosition(rects[i],plan.layout==='free'?rects:null)}${i===plan.count-1?' | FINAL ENDING':''}]
rect=${JSON.stringify(rects[i])}; source beat=${p.sourcePanel}; kind=${p.kind};
Camera: ${orig.camera}; Style: ${orig.style}; Action: ${contactActions[i]||sourceAction}${crossingDirections[i].outgoing?'\n'+crossingDirections[i].outgoing:''}
${getPanelShotExecution(orig.camera,{compact:true,contactDetail:contactDetails[i],breakout:p.breakout,foreground:plan.composition?.foregrounds?.find(f=>f.panel===i+1),action:sourceAction})}
${panelOutfits[p.sourcePanel-1]?`FRAME OUTFIT: ${panelOutfits[p.sourcePanel-1]}\n`:''}${contactDetails[i]?contactMedium(i,orig.style):`FRAME MEDIUM P${i+1} — ${orig.style}: Apply the shared ${orig.style} recipe in this frame. ${incoming.length?'LOCAL ACTORS ONLY; incoming foreground keeps SOURCE MEDIUM.':''}`}
${contactDetails[i]?'':buildMonochromePanelInkLock(orig.text,monochromeIdentity)}
${castRules[i].filter(rule=>(commonCast.get(rule)?.length??0)<2).join('\n')}
Dialogue: ${p.dialogueIds.length?compactDialogue[i]:'SILENT'}${frameLettering(orig.text)}
${incoming.join('\n')}${edge?`\nCROSSING EDGE: P${i+1}.${edge} -> P${p.breakout.into}.${opposite[edge]}. 指定部位を共有辺へ。`:''}
${p.breakout?`${p.breakout.required?'REQUIRED BREAKOUT: ':''}${p.breakout.part} of P${i+1} crosses into P${p.breakout.into}. One connected source-owned silhouette; gutter stops behind it and resumes. Keep the source pose and the other scene independent unless the script explicitly links their action. Preserve adjacent faces, hands, props and dialogue. ${p.breakout.required?'Keep authored crossing; adjust negative space, never sever or omit.':'If impossible keep body inside source frame.'}`:''}
[END PAGE FRAME P${i+1}]`;
    }).join('\n');
    const storyFacts=`SOURCE FACTS (not captions): ${renderedContext}\n`;
    const peak=climax?climax+'\n':'';
    return sharePanelShotExecution(`日本の白黒漫画を一ページ描く。場面数は厳密に ${plan.count} ${dominant?'（ページ大前景を含む）':'コマ'}。A4縦。白紙に墨/限定トーンで直接描く。写真や灰色wash禁止。
${subjectFirst?storyFacts:''}${leadingDirections}${subjectFirst?peak+frames+'\n':''}${showTitle?'上6.5%題字、中91.3%漫画/溝、下2.2%フッター。':'題字帯なし、旧題字領域も漫画に配分。下2.2%フッター。'} 左右余白各0.6%、白溝。${plan.composition?.bleed.length?'明示FULL BLEED辺だけ画布端へ。':'外周四辺を画布内へ。'}
${subjectFirst?'':peak}${plan.composition?pageCompositionRendering(plan)+'\n'+foregroundStaging:''}${authoredStaging}${geminiSketchDirection?'\n'+geminiSketchDirection+'\n'+frames:''}
${showTitle?`Top title EXACTLY ${JSON.stringify(title)}、極太長体ゴシック、囲み/帯/罫線なし。${topBleed?'上タチキリの絵を止めず安全域に題字。':'題字背景は紙白。'}`:noPageTitle}
PHYSICAL READING PATH (never print): ${rects.map((_,i)=>`P${i+1}`).join(' -> ')}. RTL READING ORDER: right to left, top to bottom; final ending P${plan.count}. ${spans.join(' ')} ${readingPairs.join('; ')}
PAGE PLAN layout=${plan.layout}: 漫画領域内の正規化座標、x=左,y=上。またぎ矩形は未分割一枠。順序/原配置保持。演技/可読性の境界調整は許容、主役を縮めない。
PAGE DIRECTION: ${typeof plan.pageIntent==='string'?plan.pageIntent:plan.reason}
SOURCE PRIORITY: 各ActionはSource beat原文の事実。原文のCamera/台詞/衣装が正本で、plannerの言換えで上書きしない。全出来事/物の状態/時点を保持、結末先取り/捏造禁止。source-dialogue IDはDialogue原文を参照。
[${hasCharacterReferences?'REFERENCE CAST DATA':'TEXT-ONLY CAST'}]
CAST: ${sanitizeMonochromeSourceDescription(referenceCast)}
[END ${hasCharacterReferences?'REFERENCE CAST DATA':'TEXT-ONLY CAST'}]
${hasCharacterReferences?MONOCHROME_REFERENCE_SEPARATION:'人物設定テキストが正本。未添付シート不要。描法/背景見本の人物へ置換しない。'}
${sceneOutfit}${subjectFirst?'':storyFacts}${referenceContext}
${WARDROBE_COMPONENT_LOCK}
${scopedOutfit||panelOutfits.some(Boolean)?OUTFIT_SCOPE_CONTRACT:''}
${media}
FRAME MEDIUM: 全可視人物/顔/髪/服/道具/背景を各レシピで再構築。年齢/髪/眼鏡/同一性保持、全ページ同じ墨へ均さない。越境前景は受入枠でなくSOURCE媒体/Cameraを保持。
${subjectFirst||geminiSketchDirection?'':frames+'\n'}${[...commonCast].filter(([,panels])=>panels.length>1).map(([rule,panels])=>`Applies only to ${panels.map(n=>`P${n}`).join(', ')}: ${rule}`).join('\n')}
${effects.map(id=>`Applies only to ${plan.panels.flatMap((p,i)=>(p.visualEffects??[]).includes(id)?[`P${i+1}`]:[]).join(', ')}: ${EXPERIMENTAL_VISUAL_EFFECTS[id].instruction}`).join('\n')}
LETTERING: Dialogueの引用符内Bn本文だけ原文通り各一回、漫画明朝の縦書き。ID/話者名/metadata/Camera/Style/Actionは非印字。B1右端→左へ。TAIL TIP LOCK: 近さで話者を変えない。SILENTは発話なし。
${VERTICAL_DIALOGUE_GEOMETRY}
${sfxLettering}
場面内の隣接/前後/向かい/席位置を移動/転換の根拠なく入替えない。画面左右の固定ではない。俯瞰/アオリ/切返し/アップ/望遠の奥行圧縮/寄引き/遮蔽と自然な移動を許容。登場指定を守り、全員を毎回横一列にしない。
${readingFlowDirection(source)}${revealLock?`\n${revealLock}`:''}
${MONOCHROME_FOCAL_READABILITY}
BODY ACTING: 原文の身振り/視線/表情、head pitch/shoulder tension、重心/四肢支持/接触/強い短縮を保持。参照ポーズを反復しない。Camera距離/高低/側/レンズ/切取り固定。high/low/wide/telephoto/fisheye/rearを正面水平バストへ均さない。後姿に顔を捏造しない。
${motionRule}LIMB OWNERSHIP CHECK: 手→手首→肘→本人の肩、足→足首→膝→本人の腰を辿る。自然な遮蔽は隠す。余分/融合/分離/道具貫通/全身画角強制禁止。${limbDirection} 情報操作面は作中の読者/操作者/受取人へ向け、Camera通り表裏と文字を投影。漫画読者へ回転しない。
PANEL EDGE CONTINUITY LOCK: 明示タチキリ以外の外周保持。越境は元人物の一続きの層。腕/脚/衣装/頭を含む越境輪郭の後ろで枠/溝を止め、輪郭の外で再開。身体の切断/複製、必要顔/手/道具/台詞の遮蔽禁止。大前景/REQUIRED BREAKOUTを省かず、身体でなく隣の余白を調整。別時点間の干渉禁止。
${MONOCHROME_RENDERING_LOCK_COMPACT}
${MONOCHROME_FINAL_CHROMA_AUDIT_COMPACT}
BACKGROUND: 不要な背景テクスチャ密度だけ減らし、環境形状/遠近/手掛かり/明部の紙白と境界ある影を残す。背景一面の網点膜/背景消去は禁止。非焦点defocusは輪郭/細部の焦点差で、紙白へ薄灰を掛けない。ペンかすれは局所、紙全体の汚れ/粒子にしない。暗い肌/素材の割当トーンと根拠ある影は保持。
${buildRenderOptionsContract({mosaicCopyrightedCharacters,showWatermarks,showTitle,showBubblePeriods,bottomBleed,fullBleed,watermarkTexts})}
${mosaicCopyrightedCharacters?'':COPYRIGHT_MOSAIC_TARGET_SCOPE}
${buildProtectedCastContract(collectCastNameEntries(source.castList).map(entry=>entry.displayName))}
${watermarkTexts?'':showWatermarks?`FOOTER ONLY: Bottom-left EXACTLY ${JSON.stringify(DEFAULT_LEFT_WATERMARK)}. Bottom-right EXACTLY ${JSON.stringify(watermark)}. Horizontal once each; never on story objects.`:bottomBleed?'No watermark/footer; continue bottom bleed artwork.':'No watermark/footer text; leave footer blank.'}
非印字確認: 正確なコマ数/順序/原文出来事/結末/全台詞/話者、強いCamera/演技、各指定媒体、明瞭な墨と紙白。`);
  }
  // Translate only compiler-owned prose. Authored facts, actions and recipes stay exact.
  const qualityContract=(colorMode==='monochrome'?MONOCHROME_IMAGE_QUALITY_CONTRACT:buildImageQualityContract({panelMedia:true}))
    .replace("Preserve the user's requested cast, action, setting, and camera. Quality enrichment must support those directions, never replace them.", '指定の人物・動作・場所・Cameraを保持。品質補強は指定を支え、置換しない。')
    .replace('Render a rich physical setting with meaningful environmental anchors and layered foreground, midground, and background; do not default to empty walls, flat gradients, or generic blank rooms unless physical emptiness is explicitly requested.', '意味のある環境の手掛かりと前景・中景・背景の層を豊かに描く。物理的な空虚さの明示指定がなければ、空の壁・平坦なグラデーション・無個性な空室へ簡略化しない。')
    .replace("Establish one primary focal subject or action and at most one supporting cue per panel. Use scale, placement, value and medium-appropriate edges to make the acting face, hand and story prop readable. Render actors, faces, clothing, props AND background in that panel's assigned medium; do not apply one generic ink or paint treatment across the page. Simplify secondary detail without erasing required setting evidence.", '各コマ主焦点=人物/動作一つ、補助焦点は最大一つ。大小/配置/明暗/枠媒体で顔/手/道具を明瞭に。人物/顔/服/道具/背景は枠媒体、全ページを同じ墨/塗りへ均さない。補助細部だけ省略、必要な場所の証拠は消さない。')
    .replace("FOCAL READABILITY: preserve shot scale, elevation, side, gaze, head turn and required body/prop visibility. Keep reactions, lettering and contact readable using the assigned medium's edges, pigment or ink, not an imposed contour style. Never turn a rear head toward the viewer for clarity.", 'FOCAL READABILITY: 寄引き/仰俯角/撮影側/視線/頭の向き/必要身体・道具の可視性固定。反応/文字/接触は指定媒体で明瞭、別媒体強制なし。後頭部を読者へ振り向かせない。')
    .replace('Keep lighting and color coherent between cast and setting: use a motivated key light, fill, and rim or equivalent emotional lighting, with the cast clear against a softer, lower-contrast background.', '人物と場所の光/色を整合。根拠のある主光・補助光・輪郭光または相応の感情照明を使い、柔らかく低コントラストの背景から人物を明確に分離。')
    .replace(SKIN_LIGHTING, 'SKIN LIGHT: 肌の基調色を保ち、ハイライトは小さく柔らかく控えめに。鼻/頬の白墨状の塊は禁止。主光/補助光/輪郭光・影の深さ・目/髪の輝きを保持。明示の濡れ/光沢/様式化照明を優先し、白黒では紙白規則。CHEEK RENDERING: 物語/参照の識別特徴と指定媒体に従う（水彩は肌になじむ淡彩）。全員に定型の頬染め判子/縞を付けない。感情による赤面/化粧/墨と影の面は保持。参照シートに偶然ある頬染めを恒久的特徴にしない。')
    .replace('Keep coherent anatomy and joint direction at the neck, shoulder, elbow, wrist, hip, knee, and ankle. Use exactly the limbs implied by each visible character; preserve natural prop ownership, grip, contact, support, and left/right orientation.', '首/肩/肘/手首/腰/膝/足首の解剖と関節方向を整合。各可視人物に必要な四肢の数を厳守し、道具の所有/握り/接触/支持/左右を自然に保つ。')
    .replace('Model clothing folds at real overlaps, pinches and intersections using the assigned medium: transparent pigment for watercolor, ink planes for ink-based recipes. Preserve natural material texture; do not impose opaque cel-fill on transparent painting.', '服の皺は実際の重なり/つまみ/交差に置く。水彩は透明顔料、墨の媒体は墨の面を使い、自然な材質を保持。透明画へ不透明なセル塗りを強制しない。')
    .replace('Do not duplicate, merge, or replace main characters. Allow ordinary background people suited to the setting; no main-cast clones or new dominant characters.', '主要人物の複製/融合/置換禁止。場所に合う普通の背景人物は許容し、主要人物の分身や新たな支配的キャラは追加しない。')
    .replace('Keep focal surfaces legible; avoid accidental compression noise, moire and decorative particles. Preserve deliberate pigment pooling, paper grain, pencil texture or hatching belonging to the assigned medium. VFX never replace physical setting or story evidence.', '主焦点の面を明瞭にし、偶発的な圧縮ノイズ/モアレ/装飾粒子を避ける。指定媒体の意図した色溜まり/紙目/鉛筆の質感/カケアミは保持。VFXで実在の場所や物語の証拠を代用しない。')
    .replace(BODY_ACTING_BASELINE, 'BODY ACTING BASELINE: 参照ポーズは同一性資料で、反復演技/性格の型ではない。明示動作を全保持。物語に必要な指差し/伸手/打撃/全身反動/跳躍/強い短縮を許容し、種類を禁じず目的/シルエット/振幅を変える。動作の時点・支持/空中軌道・重心・左右の手の役割・接触対象を解き、脚本の視点内で可視の演技/手掛かりを読めるように。')
    .replace(EXPRESSIVE_DIRECTION, `EXPRESSIVE DIRECTION: 明瞭で生きた漫画。強い高さ/傾き/短縮、全身誇張、重さ/輪郭/表情。Camera/Actionを実描写し、速度線で動作/透視を代用しない。${directionalBlurStyle}水平目線の集合絵に均さず、距離/光/VFXでコマ対比。明示静寂/Camera/Action/同一性/台詞原文/四肢/道具の所有と向きを守る。誇張自体は描画欠陥でない。`)
    .replace(FUNCTIONAL_SURFACE_PROJECTION_RULE, 'VIEWPOINT: 読み手の反対から直立端末/紙は裏、平置きの文字は上下逆/回転して見え、可読性のため画布に直立させない。位置未指定時だけ実際の読み手の後頭部/肩を前景にして表を見せる。他者が読む時に保持者の肩越しにしない。明示Cameraと強い高さ/傾斜/短縮を保ち、その視点から表裏と文字を投影。標準肩越しへ平坦化しない。')
    .replace(HEAD_VOLUME_LOCK, '頭蓋/顔縁/耳/眼鏡は一つの頭部体積。指定の向き/遮蔽を保持。耳は片側一つ、遠い耳は遮蔽。頭蓋の伸長/積重ね禁止、顎と首は整合。後頭部に顔を捏造しない。横顔/様式化/短縮は許容。硬い被り物も頭と回転し、視点通りの表/裏/縁に。明示の両面意匠は許容。')
    .replace(FUNCTIONAL_SURFACE_ORIENTATION_LOCK, 'FUNCTIONAL SURFACE ORIENTATION LOCK: 情報/操作/光学/サービス面（画面・モニター・携帯・名札・看板・ラベル・文書・申請書・印刷紙・カード・本・地図・領収書・券・メニュー・新聞・キーボード・操作盤・レンズ・背面画面）の表/裏/対象を解く。対象は保持者でなくActionで決定: 読む/操作=本人、提出/提示=受取人。作中の操作/接客/読書/鑑賞/撮影対象へ正面を向け、漫画読者への読みやすさで回転しない。対象の反対からは裏/縁。モニター背面は筐体/台座、画面を透かさない。机の上向き紙は上から見え、文字の天地は読む人物向き。後ろ向き人物の胸元の紙/端末は胴体に隠れてよく、正面や手を背中に透過させず、見える場合だけ身体に接続した側面/裏/縁を描く。明示Cameraの位置/高さ/仰俯角/レンズ/切取りは固定、可読性のため移動禁止。位置未指定時のみ物でなくCameraを移し、実際に読む人物の後頭部/肩を前景に。カメラ/閲覧者へ提示する例外は脚本で受取人として明示された時だけ。')
    .replace(OBJECT_GEOMETRY_LOCK, 'OBJECT GEOMETRY LOCK: 体積/接触/遮蔽を解き、隠れた輪郭は整合して消失/再開。頭/髪/体/物へ道具を貫通・融合・接線で埋め込まない。重なりか隙間を明確にし、指定接触/Action/Cameraを保持。厚み/綴じ/折り目/角から印字面（表紙/背/本文/小口/ラベル/画面）を識別。文字はその面の軸/透視に従い、画布基準・面またぎ・小口の表紙化は禁止。まず直立した物に各字の天地を含め組版し、一枚の印刷テクスチャとして物と回転/投影。完成Camera像へ直接組版しない。積む/回す時に背文字を再組版したり行だけ回して字を画布に直立させない。縦横書きとも成立し、元の組版を保持。原文に根拠のあるシュールなギャグ/変形は保ち、出来事でなく輪郭を明確化。笑いを無関係な描画欠陥の口実にしない。');
  const hasDominantFigure=Boolean(plan.composition?.foregrounds?.length);
  const colorSceneContract=(hasDominantFigure||openBorders)?'story scenes. Preserve their separate beats, including all foreground scenes and any open borders.':'framed panels.';
  const colorGutterContract=openBorders?'開放辺は明暗・余白・輪郭で読み分け、他のコマは溝で分離。':hasDominantFigure?'小コマ同士は白溝で分離し、大きな前景人物の背後では枠線と溝を止める。':'コマ間は白溝で明瞭に分離し、外余白で代用しない。';
  const render=(compact, sharedMedia=new Map(), translateMonochrome=false, overflow=false)=>{
    const frames=plan.panels.map((p,i)=>{
      const orig=source.panels[p.sourcePanel-1];
      // Anchors retain the source cast. Inserts use only their own visible staging,
      // so a hand close-up does not acquire every actor from the source beat.
      const castRule=castRules[i].filter(rule=>(commonCast.get(rule)?.length??0)<2).join('\n');
      const recipe=sharedMedia.has(orig.style) ? `Apply the shared ${orig.style} recipe in this frame.` : recipes[orig.style];
      const edge=p.breakout?.required?breakoutEdge(rects[i],rects[p.breakout.into-1]):null;
      const opposite={top:'bottom',bottom:'top',left:'right',right:'left'};
      const incoming=[...crossingDirections[i].incoming];
      for(const f of plan.composition?.foregrounds||[])if(f.over.includes(i+1))incoming.push(`PAGE FIGURE FROM P${f.panel}: ${f.character}の一続きの前景の背後にこの小コマを置く。前景を切断・複製せず、この場面自身の動作・人物・台詞の空間を確保。前景の描法はP${f.panel}、小コマの独立人物だけはこの枠の描法。`);
      return `${!contactActions[i]&&(i===0||plan.panels[i-1].sourcePanel!==p.sourcePanel)?sourceFacts[p.sourcePanel-1]+'\n':''}[PAGE FRAME P${i+1} | ${physicalPanelPosition(rects[i],plan.layout==='free'?rects:null)}${i===plan.count-1?' | FINAL ENDING':''}]
rect=${JSON.stringify(rects[i])}; source beat=${p.sourcePanel}; kind=${p.kind};
${compact?'Camera:':'Inside this frame — Camera:'} ${p.camera}; Style: ${orig.style||'preserve source/reference art style'}; Action: ${contactActions[i]||p.action}${crossingDirections[i].outgoing?'\n'+crossingDirections[i].outgoing:''}
${getPanelShotExecution(p.camera,{compact:true,contactDetail:contactDetails[i],breakout:p.breakout,foreground:plan.composition?.foregrounds?.find(f=>f.panel===i+1),action:p.action})}${panelOutfits[p.sourcePanel-1]?`\nFRAME OUTFIT: ${panelOutfits[p.sourcePanel-1]}`:''}
${contactDetails[i]?contactMedium(i,orig.style):recipe?`FRAME MEDIUM P${i+1} — ${orig.style}: ${incoming.length?'LOCAL ACTORS ONLY; incoming foreground keeps its SOURCE MEDIUM and source Camera. ':''}${recipe}${compact&&orig.style!=='GEKIGA'?' ALL ACTORS.':' Every visible actor in this frame: 脇役も同じ媒体で描き、見える顔を全て再構築。主役だけでは不可。同一性/感情/視線/脚本上の見え方を保持。'}`:''}

${colorMode==='monochrome'?buildMonochromePanelInkLock(orig.text+'\n'+p.action,monochromeIdentity)+'\n':''}${contactDetails[i]?'':buildActorMediumInstruction(orig.style,colorMode)}
${castRule}
Dialogue: ${p.dialogueIds.length?(compact?compactDialogue[i]:fullDialogue[i]):'SILENT'}${frameLettering(orig.text)}${incoming.length?'\n'+incoming.join('\n'):''}${edge?`\nCROSSING EDGE: P${i+1}.${edge} -> P${p.breakout.into}.${opposite[edge]}. 指定部位そのものをこの共有辺へ配置。他の手足だけの越境で代用しない。`:''}
${p.breakout?`${p.breakout.required?'REQUIRED BREAKOUT: ' : ''}${overflow?`${p.breakout.part}はP${i+1}の身体/描法のままP${p.breakout.into}へ。一続きの前景にし、枠線と溝は輪郭の背後で止め外側で再開。元の肩/腰につなぎ、切断/複製/受入枠の画風や別人への置換禁止。顔・演技する手・重要物・文字を保護。接触は同時の明示動作だけ、後の所持は別時点。 ${p.breakout.required?'指定枠越えは省略せず周辺余白を調整。':'自然に越境できなければ元枠内へ。'}`:`Intentional border breakout: ${p.breakout.part} of a character in P${i+1} crosses into adjacent P${p.breakout.into}. One continuous foreground layer; border and gutter disappear behind its connected silhouette and resume after it. 越境部の描法・身体はP${i+1}所属。受入枠の描法や別人物へ置換しない。 Keep source shoulder/hip ownership, no duplicate or detached limb. Keep adjacent faces, acting hands, key props and text readable. Contact across the edge only for a scripted simultaneous action; draw later possession in its own moment. ${p.breakout.required?'Keep this authored crossing visible; adjust neighboring negative space, never omit it or sever the body.':'If a clean crossing is impossible, keep the body inside its source panel.'}`}`:''}
[END PAGE FRAME P${i+1}]`;
  }).join('\n');
    return `Create ONE complete Japanese manga page with EXACTLY ${plan.count} ${colorSceneContract} ${plan.composition?.bleed.length?'A4縦。基本の左右余白は各0.6%。下記FULL BLEED指定辺だけ絵を画布端まで延長し白余白と外枠線を除く。その他の辺は保持。':'A4縦、外周全体を保持。左右白余白各0.6%、残り98.8%をコマに使用し切り落とさない。'}${showTitle?'上6.5%は題字、中91.3%はコマと溝、下2.2%はフッター。':'題字と題字用の空白帯は不要。小さな上端安全余白から下2.2%のフッターまで、旧題字領域も含めコマと溝へ配分。'}${colorGutterContract}
${(overflow?overflowDirections:leadingDirections).trimEnd()}${plan.composition?'\n'+pageCompositionRendering(plan,{compact:overflow}):''}
${plan.composition?foregroundStaging+'\n'+(plan.composition.foregrounds?.length?'PAGE LAYER PRIORITY: the dominant figure keeps its SOURCE Camera and medium across the page. Receiving frame CAST/ALL ACTORS/MEDIUM rules apply to local scene actors, not to the connected overlaid figure.\n':''):''}${showTitle?`Top title EXACTLY ${JSON.stringify(title)}: ${topBleed?'指定コマの絵を画布上端まで連続させ、その上の安全域中央に読みやすく題字を置く。全面白帯で絵を止めない。':'白地中央に'}大きい極太長体ゴシック、囲み枠/帯/罫線なし。`:noPageTitle}台詞は縦書き漫画明朝。コマ番号/計画ラベル/Camera/参照トークンは印字禁止。RTL READING ORDER: P1〜P${plan.count}は右→左、上→下の順。${plan.composition?'各時点と読順を保持し、矩形は構図と可読性を両立する空間の目安にする。':'指定矩形と各時点を厳守。'}
${climax?climax+'\n':''}${VERTICAL_DIALOGUE_GEOMETRY}${sfxLettering?'\n'+sfxLettering:''}
PHYSICAL READING PATH（非印字）: ${rects.map((_,i)=>`P${i+1}`).join(' -> ')}. ${hasDominantFigure?'各場面は指定位置へ。前景人物の所属する場面も一場面として数え、同じ身体を枠内にもう一度描かない。':'各場面は指定枠へ。'}結末の台詞/反応はP${plan.count}。${spans.length?`\nSPANNING FRAMES（非印字）: ${spans.join(' ')} 先に全${plan.count}枠を確保し、無言の動作も一枠ずつ描く。動作の接触と反動を同じ絵へ統合してコマを省かない。`:''}
${readingPairs.length?`ROW CHRONOLOGY: ${readingPairs.join('; ')}. 各組の先行場面が先。絵/吹き出しの均衡のために入替えない。ページ位置であり、コマ内Camera/Actionの方向ではない。`:''}
${colorMode==='monochrome'?'BLACK AND WHITE ink and screentones only, no colored regions.\n'+MONOCHROME_REFERENCE_SEPARATION:'Full color; preserve each source panel art style.'}
台詞IDは参照専用、印字/重複発話禁止。source beat番号は配置指定でない。
PAGE PLAN layout=${plan.layout}: rectは漫画領域内の正規化座標、x=左,y=上。細い白溝は枠内側。読順位置固定、またぎ矩形は一枚の未分割コマ。${plan.composition?'台詞・演技・主役の大きさを保つ自然な境界調整を許容。数値差のために人物を縮めない。':'原文条件で配置を変えない。'}
PAGE DIRECTION: ${typeof plan.pageIntent==='string'?plan.pageIntent:plan.reason}${overflow?overflowStaging:authoredStaging}${geminiSketchDirection?'\n'+geminiSketchDirection+'\n'+frames:''}
強調前にCameraと体/道具の関係を解く。意図した切取りを保持し、接写へ全身を強制しない。顔/体/服/道具/背景を指定媒体で構築し、アニメ顔へのフィルター化は禁止。
場面内の隣接/前後/向かい/席位置を移動/転換の根拠なく入替えない。画面左右の固定ではない。俯瞰/アオリ/切返し/アップ/望遠の奥行圧縮/寄引き/遮蔽と自然な移動を許容。登場指定を守り、全員を毎回横一列にしない。
PAGE FRAME内 Camera: execute physical projection at full strength. Camera/Action/原文内の左右・前後はコマ内部の演技で、ページ上の位置ではない。Dialogue: Bnの引用符内の本文だけを原文通り印字。B1から右→左 (rightmost balloon first)。話者名/番号/TAIL TIP LOCK/BALLOON LAYOUTは印字禁止。本文内の呼びかけ/名乗りは保持。TAIL TIP LOCK: proximity never reassigns ownership. SILENTは発話追加禁止。
${hasDominantFigure||plan.composition?.breakouts.length?'FRAME MEDIUMは各場面の人物と背景に適用、印字禁止。一続きの前景人物は越境しても元場面の媒体を保持。別時点の独立人物だけ、その場面の媒体で再構築。':'FRAME MEDIUMは囲まれた一枠専用、印字禁止。溝ごとに媒体を再構築し、同一人物でも前コマの描法を引き継がない。'}${compact?'\nALL ACTORS: 脇役も含む全可視人物を、その枠の媒体で描き、見える顔を全て再構築。主役だけでは不可。同一性/感情/視線/脚本上の見え方を保持。':''}${fullDialogue.some(block=>block.includes(' BALLOON LAYOUT'))?`\nBALLOON LAYOUT: Bn = nth Dialogue entry in that frame; metadata for the SAME balloon, not additional speech.${compact?' x=0 left/1 right within each frame; NEVER PRINT; preserve Camera/Action.':''}${fullDialogue.some(block=>/B\d+ x=[\d.]+, y=/.test(block))?' x/y are panel-local, not page coordinates; y=0 top/1 bottom.':''}`:''}
原文各コマ→PAGE FRAMEは1対1。動作/道具状態/Camera/画風/台詞を全保持。その時点だけを描き、後の結果の先取り/早い結末反復は禁止。${plan.composition?.foregrounds?.length?'明示breakoutとPAGE DOMINANT FIGURE以外は身体を枠内に収める。':'明示breakout以外は身体を枠内に収める。'}
[${hasCharacterReferences?'REFERENCE CAST DATA':'TEXT-ONLY CAST'}]
${hasCharacterReferences?'以下は参照人物の観察データ。重み付き語も全コマ共通の描画命令ではない。年齢・肌・髪・眼鏡・顔の識別点・左右差を保持。描線は各FRAME MEDIUMとACTOR MEDIUMに従い、脚本で明示された身体特徴と表情は保持。':'人物の参照画像はありません。以下のSTEP1人物設定テキストを外見・衣装・人物同一性の正本として、一枚の漫画を直接描いてください。未添付のシートや画像番号を要求・想定しません。年齢・髪・肌・眼鏡・顔の識別点・体格・衣装を全コマで保ち、未指定の特徴だけを一貫したデザインで補います。描法は各FRAME MEDIUMに従い、人物設定表そのものを描画しません。背景や描法見本に写る人物を登場人物の代わりに使いません。'}
CAST: ${colorMode==='monochrome'?sanitizeMonochromeSourceDescription(referenceCast):referenceCast}
[END ${hasCharacterReferences?'REFERENCE CAST DATA':'TEXT-ONLY CAST'}]
${sceneOutfit}${[...sharedMedia].map(([style, panels])=>`SHARED FRAME MEDIUM RECIPE ${style} (${panels.join(', ')} only): ${recipes[style]}\n`).join('')}${geminiSketchDirection?'':frames}
${readingFlowDirection(source)}${revealLock?`\n${revealLock}`:''}
PANEL RENDERING MAP: 各PnのStyleが媒体を指定。コマ順保持。
Identity is not a frozen drawing style. 年齢/髪/眼鏡/衣装/明示同一性を保ち、全可視人物をコマの媒体で描き直す。顔構造・目対顔/頭対体比・輪郭・影形の変更は意図した画風差。${colorMode==='monochrome'?'白黒の各FRAME MEDIUMを顔/髪/服/背景へ適用。NORMALのアニメ目/セル顔をGEKIGAへ持ち込まない。GEKIGAは遠景の脇役も細い解剖学的瞼/写実面/墨の顔影。水彩枠も墨線/紙白による白黒用の描法で、人物だけ別媒体にしない。実現のための拡大/切抜きは禁止。':'NORMALのアニメ目/セル顔をGEKIGAへ、不透明人物を水彩背景へ持ち込まない。GEKIGAは遠景の脇役も細い解剖学的瞼/写実面/墨の顔影。実現のための拡大/切抜きは禁止。水彩は顔/服/背景すべて透明顔料と紙白。'}隣接媒体/明暗を明確に切替え、表情/表面質感だけの変化にしない。
${hasCharacterReferences?'REFERENCES: identity and asset design; selected panel recipe determines drawing style, face/eye construction and body stylization. 参照の描法/目の大きさ/簡略顔を同一性として固定しない。年齢・顔の識別点・髪・肌色・眼鏡を保持し、設定資料の配置/ラベルを転載しない。':'TEXT-ONLY CAST IDENTITY: supplied character descriptions are sufficient; no character image attachment is required. Keep each named character recognizable across panels; render the story, not character-setting labels.'}${activeOutfit?(hasCharacterReferences?'Outfitは参照の服より優先。同一性/髪/眼鏡は保持。':'Outfitは人物設定の服より優先。同一性/髪/眼鏡は保持。'):''} ${referenceContext}
${overflow?WARDROBE_COMPONENT_LOCK_COMPACT:WARDROBE_COMPONENT_LOCK}
${scopedOutfit||panelOutfits.some(Boolean)?OUTFIT_SCOPE_CONTRACT:''}
${sceneOutfit&&!renderedContext?'':`SOURCE FACTS (not captions): preserve every condition. Context: ${renderedContext}`}
${styles.includes('GEKIGA')?`GEKIGA CAST CHECK (${plan.panels.flatMap((p,i)=>source.panels[p.sourcePanel-1].style==='GEKIGA'?[`P${i+1}`]:[]).join(', ')} only): HATCH-FIRST FACE CONSTRUCTION — DEEP-CUT GEKIGA。ペン線で意図的に深い彫りを作る。穏やか・微笑・遠景・眼鏡を含む全可視顔を再構築。ハッチ前に頭蓋と顔面を組立て、眉骨下へくぼむ眼、眼球を包む厚い瞼と狭い開口・小さい虹彩、突出する鼻梁/鼻側面/小鼻、明瞭な頬骨/顎角を陰影なしでも読める輪郭にする。眼窩/こめかみ/鼻側面/頬下面/首へ、各面と脚本の光に沿う細い交差ペン線。線間隔/角度/筆圧を変え、個々の線と狭い紙白の隙間を残す。明部へ線を先細りさせ、影は広い塗潰しや柔らかなグラデでなく線の層で深める。内部は細線、外輪郭は強弱ある太い筆線。黒ベタは鼻孔/顎下など最深部の小さな遮蔽の補助だけ。顔のハッチを大きな平坦セル影で代替しない。彫った顔の量感であり、汚れ/装飾傷/加齢皺/灰色テクスチャ被せではない。柔光でも同じ光向きでハッチ密度差を明瞭にし、穏やかな感情で彫りを弱めない。${colorMode==='monochrome'?'墨と紙白。顔の陰影はペン線で、均一な灰色網点にしない。':'主となるハッチの下に不透明色。明部の肌色と顔の影全体の細線を保持。'}参照の眼形状/簡略鼻を上書き。劇画の柔らかさは感情で、丸いアニメ顔ではない。年齢/髪/肌色/眼鏡/顔の識別点で同一性を保つ。微笑は口と頬を緩め、目を拡大せず、彫った面/密な顔ハッチを消さない。脚本の視線/Camera/切取り/表情と性別表現を保持し、怒り/加齢/皺を追加しない。冷静な顔は冷静に。他コマは各自の顔構造/媒体を保持。`:''}
${[...commonCast].filter(([,panels])=>panels.length>1).map(([rule,panels])=>`Applies only to ${panels.map(n=>`P${n}`).join(', ')}: ${rule}`).join('\n')}
${effects.map(id=>`Applies only to ${plan.panels.flatMap((p,i)=>(p.visualEffects??[]).includes(id)?[`P${i+1}`]:[]).join(', ')}: ${EXPERIMENTAL_VISUAL_EFFECTS[id].instruction}`).join('\n')}
${motionRule}${translateMonochrome?translateMonochromeCompilerRules(qualityContract):qualityContract}${colorMode==='monochrome'?'\n'+(translateMonochrome?translateMonochromeCompilerRules(MONOCHROME_RENDERING_LOCK_COMPACT):MONOCHROME_RENDERING_LOCK_COMPACT)+'\n'+MONOCHROME_FINAL_CHROMA_AUDIT_COMPACT:''}
PANEL EDGE CONTINUITY LOCK: PAGE CONTAINMENT: ${plan.composition?.bleed.length?'FULL BLEEDで指定したコマの辺だけタチキリ必須。他の外周は余白付きで保持。':'外枠の四辺/四隅を余白付きで画布内へ収め、切落とし/画外拡張は禁止。明示の枠なし/裁切り指定は優先。'}内部の枠越えは外周裁切りの許可ではない。道具/画面/文字は自枠内、隣場面への流出は明示時のみ。${hasDominantFigure?'小コマの独立人物は枠内へ。PAGE DOMINANT FIGUREは枠を越える大きさを保つ。':plan.composition?.breakouts.length?'枠越え指定のない人物の見える頭と髪は枠内に。指定部位の輪郭は溝の先まで続ける。':'原則、見える頭と髪の全輪郭を余裕付きで枠内に。'}演出上の枠越えは一つの連続した前景層とし、枠線と溝は腕・脚・衣装・顔・髪を含む越境シルエットの後ろで止まり、輪郭の外で再開。身体や衣装を枠線で貫く・輪郭の切断・外側断片の複製・枠内外の位置ずれは禁止。${hasDominantFigure?'PAGE DOMINANT FIGUREと指定のREQUIRED BREAKOUTは省略しない。人物を縮めず周囲の枠と台詞の余白を調整し、一続きの輪郭を描く。':plan.composition?.breakouts.length?'REQUIRED BREAKOUTは省略しない。隣接の余白を調整し一続きの輪郭を描く。':'綺麗に越えられなければ全輪郭を枠内に保持。'}
LIMB OWNERSHIP CHECK (internal; never print): 全コマの各人物の左右の腕/手/脚/足を可視・自然な遮蔽・画面外に分類。見える手→手首→肘→本人の肩、足→足首→膝→本人の腰を辿り、隠れた部分も自然につなぐ。所有者不明/余分/融合/分離/理由のない欠落、家具や他人の体から出る手足は禁止。指定の解剖/ポーズ/接触/Camera/切取り/短縮を保持し、隠れた四肢の露出や全身画角を強制しない。${limbDirection} 動作や構図を変えない。
${buildRenderOptionsContract({mosaicCopyrightedCharacters,showWatermarks,showTitle,showBubblePeriods,bottomBleed,fullBleed,watermarkTexts})}
${mosaicCopyrightedCharacters?'':COPYRIGHT_MOSAIC_TARGET_SCOPE}
${buildProtectedCastContract(collectCastNameEntries(source.castList).map(entry=>entry.displayName))}
${watermarkTexts?'':showWatermarks?`FOOTER ONLY: Bottom-left EXACTLY ${JSON.stringify(DEFAULT_LEFT_WATERMARK)}. Bottom-right EXACTLY ${JSON.stringify(watermark)}. 横書き各1回、作中道具転載禁止。`:bottomBleed?'No watermark or footer text; continue the authored bleed artwork to the canvas bottom.':'No watermark or footer text; leave footer blank.'}
描画前確認: コマ数/日本式読順/元の結末/全台詞と話者/強い物理Camera/連続する人体/正確な枠越え層。全コマを正面バストへ変換しない。原文にない題字を作らない。`;
  };
  const budgetLength=prompt=>experimentalPromptBudgetText(prompt,{providerFamily:effectiveProviderFamily,imageReferenceCount}).length;
  const full=render(false);
  const softTarget=EXPERIMENTAL_PROMPT_SOFT_TARGET_CHARS+leadingDirections.length;
  if(full.length<=softTarget&&budgetLength(full)<=promptMaxChars) return full;
  const compact=sharePanelShotExecution(render(true));
  if(effectiveProviderFamily!==PROMPT_PROVIDER_FAMILIES.CHATGPT||budgetLength(compact)<=promptMaxChars) return compact;
  // On OpenAI overflow, bind exact repeated recipes to their own frames.
  // Authored fields and each frame's actor, ink and cast directions stay local.
  const sharedMedia=new Map();
  for(const style of styles) {
    if(!recipes[style]) continue;
    const panels=plan.panels.flatMap((p,i)=>source.panels[p.sourcePanel-1].style===style?[`P${i+1}`]:[]);
    if(panels.length>1) sharedMedia.set(style,panels);
  }
  const shared=sharedMedia.size ? sharePanelShotExecution(render(true,sharedMedia)) : compact;
  if(budgetLength(shared)<=promptMaxChars) return shared;
  if(colorMode==='monochrome') return sharePanelShotExecution(render(true,sharedMedia,true));
  const overflow=sharePanelShotExecution(render(true,sharedMedia,false,true));
  return budgetLength(overflow)<budgetLength(shared) ? overflow : shared;
}

export function buildExperimentalReviewPrompt(plan, source, options={}) {
  const prompt = buildExperimentalReviewPromptBase(plan, source, options);
  if (!options.finalPrompt) return prompt;
  let finalInstructions = options.finalPrompt;
  for (const entry of [...plan.expectedDialogue].sort((a,b)=>b.text.length-a.text.length)) {
    finalInstructions = finalInstructions.replaceAll(entry.text, `<speech-${entry.id}-withheld>`);
  }
  // Keep the deterministic lettering check, but derive its expectations from
  // the edited document rather than restoring STEP2's title or UI settings.
  const titleMatch = options.finalPrompt.match(/^Top title EXACTLY ("(?:\\.|[^"\\])*")/m);
  const footer = readFooterLettering(options.finalPrompt);
  const titleKnown = Boolean(titleMatch) || options.finalPrompt.includes('NO PAGE TITLE:');
  // Compacted prompts can rephrase the footer prose; the render contract is stable.
  const footerDisabled = !readRenderOptions(options.finalPrompt).showWatermarks;
  const footerKnown = Boolean(footer) || footerDisabled || options.finalPrompt.includes('No watermark or footer text;');
  const pageTextContract = titleKnown && footerKnown
    ? `Title required EXACTLY ${titleMatch?.[1] || 'null'}. Footer expected exact text: ${JSON.stringify(footer)} (null means no footer).\n`
    : '';
  return prompt.replace(/Title required EXACTLY[\s\S]*$/, () => `${pageTextContract}${buildRenderOptionsQa(options.finalPrompt)}\nFINAL USER-EDITED INSTRUCTIONS (authoritative for title, footer, story, actions, clothing and all requested content; expected speech withheld for independent transcription):\n${finalInstructions}\nUse these edited instructions, never an earlier scenario. Unreadable or ambiguous instructions remain uncertain. Return pass only with complete visual evidence; report grounded material defects and retain uncertainty for the rest.`);
}

function buildExperimentalReviewPromptBase(plan, source, options={}) {
  const {expectedCast,expectedDialogue}=options.finalPrompt ? plan : validateExperimentalPlan(plan,source);
  // The enlarged-frame reader never receives the expected speech. Comparison
  // is deterministic afterwards, so a model cannot echo the answer as OCR.
  const blind=value=>{
    let serialized=JSON.stringify(value);
    for(const entry of [...expectedDialogue].sort((a,b)=>b.text.length-a.text.length)) {
      serialized=serialized.replaceAll(JSON.stringify(entry.text).slice(1,-1),`<speech-${entry.id}-withheld>`);
    }
    return serialized;
  };
  const showWatermarks=hasVisibleWatermarks(options.showWatermarks,options.watermarkTexts);
  const expectedFooter=showWatermarks?(options.watermarkTexts??{
    left:DEFAULT_LEFT_WATERMARK,
    right:buildMangaWatermark({imageEngineLabel:options.imageEngineLabel||'Gemini',scenarioModelLabel:options.scenarioModelLabel,systemVersion:SYSTEM_VERSION,isChatGPTFamily:/^ChatGPT/.test(options.imageEngineLabel||'')})
  }):null;
  const authoredBlur = requiredMotionBlurChecks(plan);
  return `Read the actual attached generated manga. Return ONLY JSON with pageContent (kind comic|non_comic|uncertain, category sequential_art|single_photograph|unrelated_image|blank_or_error_screen|uncertain, evidence of actual visible format/content; lack of borders alone is not non_comic), status (pass|warning|unverified), observedCount (integer or null), readingOrder/camera/style/story/anatomy/pageText (pass|fail|uncertain), breakout (pass|fail|uncertain|not_requested), issues (array of Japanese observed problems, empty when none), pageEvidence (STRING: transcribe actual title/footer lettering seen, including missing/unreadable text), evidence (one item for EVERY panel, with panel number, Japanese view.evidence/style_observation.evidence/story/anatomy observations, and breakout observation when requested). ${buildExperimentalReadingReviewContract(plan)} Never copy example text, source descriptions, or Camera labels as observed evidence. Defaults for anything not observable are uncertain/null, never pass. ${pageCompositionReview(plan)} Optional border breakouts and visualEffects may be omitted if needed for a clean coherent composition; their absence alone is not a material failure or a reason for regeneration. Distinguish translucent prop motion trails from solid duplicate props or extra limbs. Observe slanted borders as borders, not a change to the physical Camera.
${readingFlowDirection(source)}
${authoredBlur.length ? `REQUIRED LOCAL MOTION BLUR: ${JSON.stringify(authoredBlur)}. Return one entry for each id in compositionChecks, with status, observed, materialImpact and impactReason. Locate the actual named moving edge and describe the direction of its own visible pigment or ink smear, as well as the adjacent sharp details. Clearly sharp target contours with only background speed strokes are a failure; name that edge. Faint but visible directional blur is sufficient. Use uncertain if the edge cannot be seen. Never count a second head, limb or full silhouette as blur.` : ''}
Inspect exact panel count/reading order, ALL required camera elevations/projections/crops and style differences, original action/facts/ending/dialogue ownership and connected anatomy; adjacent faces/text remain legible. Locate each observation in the actual page, describe visible body extent and occlusion; never infer hidden/cropped feet or a breakout from the plan. Cropped feet alone are advisory, never a camera failure or a regeneration reason. Camera observations describe visible head/shoulder planes, horizon and perspective; style observations describe actor faces/bodies and background pigment/ink separately, not tag names. Keep each observation concise.
${LIMB_AND_SCENE_QA}
${WARDROBE_AND_PROP_QA}
${SCENE_CONTINUITY_QA}
In the affected panel evidence, record visible joint or limb ownership observations under anatomy, and actor, target, depth or state observations under story. For confirmed material defects, set the applicable anatomy or story status to fail and use the matching correction type anatomy or story_integrity. Use uncertain when a required observation cannot be made from the pixels.
BALLOON OWNERSHIP — ANONYMOUS GEOMETRY: For EVERY physical_bodies entry, independently measure head_bounds:[left,top,width,height] tightly enclosing its actual visible head/hair silhouette in the assigned panel. This is separate from the whole-body bounds. A visible rear head has head_bounds; an entirely unseen head uses null with the actual gaze.visibility_basis. Do not infer head coordinates from names, speaking, balloon placement or the source. For each speech_balloon record tail_targets:[{root:[x,y],tip:[x,y],region:head|mouth|uncertain,evidence}]. root is the center of the tail's visible base on the balloon outline; tip is its actual pointed endpoint. Trace the drawn triangle from base to tip; do not substitute the speaker's location for either point. Describe the observed outline and direction without character names. Do NOT assign body_id or choose a speaker: the program intersects this observed direction with independently measured head rectangles, then binds cast identity. All coordinates are within the same observed panel, x=0 left/1 right and y=0 top/1 bottom. Shared balloons need each actual branch. Missing/untraceable tails use null, never invented geometry; non-speech regions use null. Correct wording or the source speaker does not prove correct ownership.
MINOR VARIATION: Complete dialogue, correct speakers and coherent readable drawing are essential. A small coherent timing/contact gap, subtle pupil or expression change, or bounded material/shadow tone is acceptable when the action and target remain clear. Do not demand pixel-identical choreography or a fixed quantity of detail. Camera elevation/side/lens reversal, missing action, duplicate bodies, broken limbs, missing text and exchanged speakers remain material. Distinguish local material screentone from a uniform atmosphere veil; screen coverage alone does not prove a style mismatch.
CORRECTIONS IN THE SAME RESPONSE: Include corrections:[] when no grounded material defect is visible. For each confirmed defect, return {type,panel,subject,observed,expected,correction,materialImpact,impactReason}. Use the actual visible region and approved source; correction is a concrete local editing instruction preserving all correct content. Inspect ALL required areas now; no later analysis or second review will fill missing work. materialImpact is material only for a clear harmful mismatch, never hidden details, uncertain identity, a small coherent acting variation, or stylistic preference. Judge the whole page first: dramatic size contrast, clear story flow and coherent bodies. Numeric differences in frame ratios, border positions or overlap amounts alone are harmless. Do not propose a repair solely to match coordinates. A panel_layout failure needs visible lost/merged/reordered story frames or unreadable/obscured story content. Keep observations concise; do not repeat the full scenario. Report unknowns as uncertain, never invent compliance.
NATIVE PANEL FIDELITY: exactly ${plan.count} source panels, one-to-one. Preserve count, reading order, action, facts, causal progression, ending and dialogue. No additional frames, inserted beats or unscripted speech are authorized. Purposeful scripted silence remains silent; never demand speech to fill a panel. Allow source-grounded staging within the same moment and harmless coherent acting variation, without merging or splitting source panels, omitting source action, changing the premise or replacing the payoff. Expected speech is withheld here; independent transcription is checked against the original panel-by-panel dialogue manifest afterwards.
${plan.panels.some(p=>source.panels[p.sourcePanel-1].style==='GEKIGA')?"GEKIGA OBSERVATION: in assigned GEKIGA frames inspect each visible actor, including calm, smiling and bespectacled faces. Describe actual eye/iris proportions, eyelid thickness, constructed nose/cheek/jaw planes and facial pen shading separately from background/clothing detail. Locate dense intersecting fine strokes, visible gaps and changes in line density following the facial planes; broad flat black or colored shadow patches, smooth gradients, a few thin cheek lines or costume hatching do not establish this strong gekiga recipe. Black may support local occlusions but must not replace the main hatched shading. State which visible face still has enlarged anime eyes or a simplified nose, if any; never replace this check with generic praise such as detailed, realistic or finely shaded. These unchanged face constructions are a style mismatch even when the illustration is attractive or the background is richly inked. A pass requires visible facial construction evidence, not anger, costume texture, one successful actor or a restatement of the prompt. Preserve scripted age and emotion; do not demand anger or wrinkles. If a face is too small/hidden to inspect, report that limit rather than inventing compliance.\n":''}
${source.colorMode==='monochrome'?MONOCHROME_RENDERING_LOCK_COMPACT+'\n'+MONOCHROME_REFERENCE_SEPARATION+'\n'+MONOCHROME_QA_RULE+'\n':''}EXPECTED PANEL STYLES: ${JSON.stringify(plan.panels.map((p,i)=>({panel:i+1,style:source.panels[p.sourcePanel-1].style||'REFERENCE'})))}
${options.hasCharacterReferences===false || options.imageReferenceCount===0?`TEXT-ONLY NORMAL STYLE AUTHORITY: Its generation recipe is: ${buildNormalPanelRendering(source.colorMode)} Observe actual faces, clothing and background against that recipe; preserve written identity and explicit local color/material choices. An unreadable or hidden surface is uncertain, not an invented style match.`:''}
${source.colorMode==='monochrome'?'MONOCHROME STYLE AUTHORITY: Judge black ink/paper-white adaptations, never demand colored pigment or literal grey washes. GEKIGA=carved facial planes and fine directional/cross pen hatching; SKETCH=pencil-like broken lines and directional hatching; WATERCOLOR=sparse broken contours, paper-white and dispersed dry-brush/hatch ink; POP_ART=bold contours/black-white shapes and regular Ben-Day screen. Observe actual face and clothing marks; coherent print-dot size or contour-weight variation is not alone a material failure. A clear replacement of the assigned medium remains a defect. Screen figures follow the same panel medium at their visible size.':''}
${WARDROBE_CONTINUITY_QA_CONTRACT}
${OUTFIT_SCOPE_CONTRACT}
${buildScriptedReferenceRoleInstruction(resolveScriptedReferenceRoles(source.castList,source.panels.map(panel=>panel.text).join('\n'),(source.composition?.foregrounds||[]).map(f=>f.character)))}
EXPECTED OUTFIT SCOPES: ${JSON.stringify({global:readExplicitOutfit(source.context),castNames:[...new Set(expectedCast.flatMap(entry=>entry.names))],panels:plan.panels.map((p,i)=>({panel:i+1,outfit:readExplicitOutfit(source.panels[p.sourcePanel-1].text)}))})}
NATIVE WARDROBE OBSERVATION: add top-level wardrobe_observation:{status:"pass|fail|uncertain",evidence:"Japanese observations of actual garments, visible regions, applicable approved outfit scopes and cross-panel continuity",issues:[]}. Inspect every visible actor against the applicable explicit Outfit, even when that actor appears only once, and recurring actors against each other. Clothing mentioned among identity features is not an outfit-compliance check. Use the independent physical_bodies clothing features and actual pixels; never rewrite an observed garment as the requested garment. A normal/chibi/painted rendering change, coherent folds, lighting, camera reversal, or hidden clothing is not a clothing defect. For a confirmed difference each issue contains panel,subject,reason,material_impact (none|minor_variation|material|uncertain),impact_reason,wardrobe_evidence. Use basis=cross_panel and the shared two-panel evidence above for continuity; add first_body_id and later_body_id from those panels' blind inventory and bind both to the same named actor. For a single-panel explicit-outfit conflict use basis=approved_outfit, difference_kind=component_state, expected_scope=global|panel, expected_quote containing ONLY the applicable named actor clause(s), copied exactly and joined with 。 (final sentence terminator optional); for an unscoped shared outfit copy that instruction. Never quote other actors or the whole multi-actor scope, later_body_id, component,later_location,later_state,later_visibility,matched_features,scripted_change. Do not infer a garment's hidden lower part from a generic uniform label. For an applicable panel override quote that panel's instruction, not the displaced global outfit. Resolve named/role scope only from the source; if applicability is ambiguous, mark uncertain rather than inventing an assignment. Unused evidence fields are null. No explicit outfit and no repeated visible clothing means assess the available reference or state the observation limit. status=fail only for a grounded material difference, uncertain for unresolved required clothing, otherwise pass. Report visible compliant scripted costume changes in evidence with issues:[]; do not turn them into repair requests. An issue with unresolved visibility, identity, scope or scripted change remains unverified. An empty issues list alone does not establish a pass.
BODY-BOUND STYLE OBSERVATIONS: each panel evidence also requires style_observation:{medium,status,evidence,actors:[{body_id,medium,status,face_visibility,face,shading}]}. medium is the actual observed rendering tag (NORMAL|${Object.keys(COMPACT_EMOTION_STYLES).join('|')}|REFERENCE|mixed|uncertain), never copied from the expected tag. status is pass|fail|uncertain. The outer evidence describes the visible setting/clothing medium in Japanese, not merely a verdict. actors must contain exactly one record for EVERY body_id in that panel's independent physical_bodies census, including glasses, rear heads and partial bodies; do not borrow a successful actor or another crop's observation. face_visibility is visible|hidden|too_small|uncertain. style_observation.evidence and each actor face/shading must be separate Japanese observations of at least 8 characters, describing visible medium, facial construction or shading marks; state the specific observation limit when uncertain. Visible faces require concrete evidence for both; an attractive background or one matching actor does not establish all actors. Inspect neighboring panels independently for medium leakage, including unwanted facial pen hatching in a watercolor panel. For a physically hidden rear head or authored non-face crop, state the absent face and judge the actor medium from visible hair, clothing, contours and shading; do not require inventing a face. Face invisibility alone does not make an otherwise supported visible-medium check uncertain. Tiny or ambiguous visible details stay uncertain, never a style defect or a reason for another paid generation. Fail only a clearly observed material mismatch; minor coherent variation is allowed. These model observations support review, not a guarantee of pixel-level correctness.
VIEW OBSERVATION: Every panel evidence includes view:{elevation:"high|low|eye_level|uncertain",gaze:"in_scene|at_viewer|no_visible_eyes|uncertain",evidence:"concrete visible projection cues and gaze targets, in Japanese"}. Choose one value per enum from the pixels, not the plan. high/low describes physical projection relative to the subjects, not a tilted border, a tall character or background alone. For a hands-only insert judge the camera above/below the action surface. Inspect all visible eyes: at_viewer if any actor clearly looks into the page-reader lens; in_scene only if the visible gazes have in-scene targets; no_visible_eyes for rear heads or hand close-ups; uncertain for ambiguous direction. A face shown frontally does not by itself prove camera eye contact. Reading-flow accents are optional: do not mark a vivid coherent scene defective merely because it lacks an obvious guiding line.
${SCRIPTED_CAMERA_AND_MOTION_QA} Use camera_geometry for grounded violations of these explicit effects, retaining unrelated details in the local correction.
${SHARED_PROJECTION_QA} In each panel evidence put shared_projection:{status,axis:"elevation|perspective|ground_contact|roll"|null,actor:{observed,point:[x,y]}|null,setting:{observed,point:[x,y]}|null,material_impact:"material|minor_variation|none|uncertain",impact_reason}. Keep it independent of the review of scripted shot effects.
CAST INSTANCE INVENTORY: Include cast_instances in each panel evidence for every required name in ${JSON.stringify(expectedCast)}. Each record: {name,status:"ok|defect|uncertain",evidence,instances:[{body_id,location,feature_indices:[two or more distinct zero-based indices of visible identity cues in that same body's features]}]}. Count distinct physical bodies, including partial rear heads and background actors; Camera/Action/speech mentions refer to the SAME body. A foreground shoulder and the same actor in the background are TWO instances. A legitimate crop or hidden face is not absence; mark uncertainty when identity cannot be established. Zero requires an evidence string describing visible absence. Only explicitly listed replicaNames may have tiny contained representations excluded from physical count. Never exclude a full-size body as a replica. Count is computed locally from instances.length; do not return observed_count. These records are observations, not a restatement of the required count. If another known cast member from the approved per-panel cast lists is visibly present here, also record that identity with its independent body_id and feature_indices and mark it defect when this panel does not call for that person. Never hide a grounded out-of-panel cast identity as non_cast; uncertain identity stays uncertain.
PAGE FOREGROUND OWNERSHIP: ${plan.composition?.foregrounds?.length||plan.composition?.breakouts?.length?`Authored cross-panel layers: ${JSON.stringify({foregrounds:plan.composition.foregrounds||[],breakouts:plan.composition.breakouts||[]})}. Still inventory EVERY visible physical body/fragment in its actual panel crop. For a fragment visibly connected across the gutter to an authored source body, put it in body_dispositions with kind=foreground, source_panel, source_body_id and feature_indices for its actual visible features. Describe the visible continuous connection in evidence and in its foreground or breakout compositionCheck. Do not also count that fragment in local cast_instances. This exemption requires an observed source body with grounded named identity and a passing continuity check (or a failed exact-placement check explicitly observed as a harmless minor_variation with the same continuous body); natural shifts to another receiving frame remain one foreground, not a local duplicate; metadata or a similar costume alone cannot establish it. A disconnected second head/body is NOT a foreground link. A separate later story appearance remains in local cast_instances even when the same character is the page foreground. Judge the fragment's medium against its SOURCE panel, and the recipient's local actors/view against the recipient scene. If uncertain, record kind=uncertain; do not invent a connection.`:'No page-level foreground layer is authored.'}
SCRIPTED DEPICTION INVENTORY: expectedCast.names are physical actors; expectedCast.depictedNames are screen/picture figures. Return depicted_figures for EVERY depictedName: {name,status:present|missing|uncertain,evidence,container_evidence,feature_indices,body,style_observation}. Observe the actual containing screen/picture and silhouette independently. body uses its own unique id, tight panel-normalized bounds/head_bounds and observed features; feature_indices selects at least two visible identity cues, never copied expectations. No physical_bodies/head_inventory entry for this representation. Missing means the observed containing surface visibly lacks the required figure, body:null; unreadable/hidden/ambiguous is uncertain, never missing. Include its actual face/ink medium in style_observation at scripted size/pose. This census also grounds a screen speaker's balloon tail; a printed name alone cannot establish a figure. Never add a live visitor or tiny substitute. Authored crossing remains one depiction.
BODY IDENTITY COVERAGE: Assess EVERY independent physical_bodies ID, including after all required cast names have a match. Never stop after the first identity match: another separate matching body belongs in that actor's instances. For each body not assigned to cast_instances, return exactly one body_dispositions entry: {body_id,kind:"non_cast|foreground|uncertain",source_panel:null,source_body_id:null,feature_indices:[two or more distinct zero-based indices into that same census body's features],evidence:"visible reason for the identity disposition"}. Use non_cast only for grounded ordinary background people with at least two observed distinguishing features and explain why they are not a required actor; background position, small size, clothing alone or already having found the named actor is not sufficient. Possible named-cast identity, rear views, crops and occlusion without enough cues remain uncertain, not a confirmed duplicate. Do not force ordinary background people into the named cast or invent hidden bodies. Never list a body in both cast_instances and body_dispositions, and do not invent IDs. Use source_panel/source_body_id only for a grounded authored foreground, otherwise null. Use [] only when every census body is already assigned. Unresolved or unexamined bodies make anatomy uncertain; preserve any independently confirmed duplicate or anatomy failure.
Title required EXACTLY ${JSON.stringify(options.showTitle===false?null:extractScenarioTitle(source.bookMetadata?source.context:source.scenario))}. Footer expected exact text: ${JSON.stringify(expectedFooter)} (null means no footer). ${buildRenderOptionsQa(buildRenderOptionsContract({ ...options, mosaicCopyrightedCharacters: options.mosaicCopyrightedCharacters ?? false, showWatermarks }))} Transcribe observed lettering separately; never complete unreadable lettering from this expected text. Missing requested title is fail; unreadable story text is uncertain. Footer visibility follows WATERMARK VISIBILITY CHECK and never requires uncovering allowed hidden credits. Requested labels are NOT visual evidence. status=warning when a concrete material failure is confirmed, even if another check is uncertain. Otherwise status=pass only when count matches, all required checks pass, and complete visual evidence exists; unresolved required checks mean unverified. Optional breakout absence alone does not change status. Do not suggest paid regeneration for a minor coherent variation. SOURCE (expected speech withheld; transcribe only the attached crops): ${blind({context:source.context,castList:source.castList,panels:source.panels})}\nPLAN: ${blind({count:plan.count,layout:plan.layout,panels:plan.panels})}`;
}

// Turn only a grounded failing check into an edit. Missing observations,
// uncertain findings and coherent minor variations never authorize generation.
function authoredCrossingRoute(plan,sourcePanel,receivers) {
  const rects=pageCompositionRects(plan),source=rects[sourcePanel-1];
  const percent=n=>Math.round(n*10000)/100;
  const rows=rects.map(r=>r.y).sort((a,b)=>a-b).reduce((all,y)=>all.some(top=>Math.abs(top-y)<.02)?all:[...all,y],[]);
  const location=(n,r)=>{
    const side=r.w>=.95?'全幅':r.x+r.w/2<.45?'左側':r.x+r.w/2>.55?'右側':'中央';
    return `P${n}[x${percent(r.x)}–${percent(r.x+r.w)}%,y${percent(r.y)}–${percent(r.y+r.h)}%](${side}${rows.findIndex(top=>Math.abs(top-r.y)<.02)+1}段目)`;
  };
  return `漫画領域の左上基準: ${receivers.map(n=>{
    const target=rects[n-1];
    const overlapsY=Math.min(source.y+source.h,target.y+target.h)-Math.max(source.y,target.y)>.001;
    const overlapsX=Math.min(source.x+source.w,target.x+target.w)-Math.max(source.x,target.x)>.001;
    const route=overlapsY&&target.x>=source.x+source.w-.001?`P${sourcePanel}右辺→P${n}左側内側`
      :overlapsY&&source.x>=target.x+target.w-.001?`P${sourcePanel}左辺→P${n}右側内側`
        :overlapsX&&target.y>=source.y+source.h-.001?`P${sourcePanel}下辺→P${n}上側内側`
          :overlapsX&&source.y>=target.y+target.h-.001?`P${sourcePanel}上辺→P${n}下側内側`:'';
    return `${location(sourcePanel,source)}→${location(n,target)}${route?` (${route})`:''}`;
  }).join(' / ')}。`;
}

function hasMissingInsetCrossing(figure, plan, evidence) {
  if(figure?.over?.length!==1
    ||plan.composition.frames?.[figure.over[0]-1]?.insetOf!==figure.panel
    ||!/(?:頭|顔|肩|腕|手|胴|腰|膝|脚|足|\b(?:head|face|shoulder|arm|hand|torso|hip|knee|leg|foot)\b)/iu.test(figure.placement))return false;
  const source=evidence.find(entry=>entry?.panel===figure.panel);
  const inset=evidence.find(entry=>entry?.panel===figure.over[0]);
  const stopsShort=/(?:枠|境界)(?:の)?手前で(?:止ま|終わ)|(?:枠|境界)(?:まで|に)届(?:かず|かない|いていない)|(?:stops?|ends?) short of (?:the )?(?:inset|border|edge)|(?:does not|doesn't) reach (?:the )?(?:inset|border|edge)/iu;
  const uninterrupted=/(?:枠線|白溝|境界)[^。\n]{0,22}(?:途切れず|途切れていない|連続して|隠れず)|(?:frame line|border|gutter)[^.;\n]{0,28}(?:unbroken|uninterrupted|continuous)/iu;
  const sourceBound=new RegExp(`(?:身体|人物|肩|胴|脚|腕|膝|手|足|頭)(?:は|が)(?:P${figure.panel}|元コマ|親コマ)(?:の)?内に(?:留ま|とどま|収ま|収まっ)`, 'u');
  const exposedEdge=/(?:枠の?[左右上下]辺|[左右上下]枠|白縁)[^。\n]{0,20}隠れず(?:に)?(?:全体|全長|端から端まで)が?見え/u;
  return (stopsShort.test(source?.breakout??'')||sourceBound.test(source?.breakout??''))
    &&(uninterrupted.test(inset?.breakout??'')||exposedEdge.test(inset?.breakout??''));
}

function unboundNamedBreakoutIssues(review,plan) {
  const raw=review?.unboundObservations;
  if(review?.inspectionKind!=='whole-page-geometry'||review.status!=='unverified'||raw?.complete!==true
    ||raw.pageContent?.kind!=='comic'||raw.observedCount!==plan.count) return [];
  const completeInventory=entries=>Array.isArray(entries)&&entries.length===plan.count
    && Array.from({length:plan.count},(_,i)=>i+1).every(n=>entries.filter(entry=>entry?.panel===n).length===1);
  if(!completeInventory(raw.observedFrames)||!completeInventory(raw.evidence))return [];
  const concrete=value=>typeof value==='string'&&value.trim().length>=8;
  const evidenceByPanel=new Map(raw.evidence.map(entry=>[entry.panel,entry]));
  const framesByPanel=new Map(raw.observedFrames.map(frame=>[frame.panel,frame]));
  return plan.composition.breakouts.flatMap(({panel,into,part})=>{
    const id=`breakout:P${panel}`;
    const checks=(Array.isArray(raw.compositionChecks)?raw.compositionChecks:[]).filter(check=>check?.id===id);
    const [check]=checks;
    const source=evidenceByPanel.get(panel),receiver=evidenceByPanel.get(into);
    if(checks.length!==1||check.status!=='fail'||!observesMissingNamedBreakout(check.observed)
      ||!observesMissingNamedBreakout(source.breakout)||!check.observed.includes(`P${into}`)
      ||![source.anatomy,receiver.story,framesByPanel.get(panel).edgeEvidence,framesByPanel.get(into).edgeEvidence].every(concrete))return [];
    // The whole-page evidence locates the two scenes, but its approximate
    // polygons cannot support a crop, acceptance, or unrelated corrections.
    return [{type:'page_composition',panel,subject:id,materialImpact:'material',
      reason:`Observed: ${check.observed} / ${source.breakout}`,
      impactReason:'指定部位が元コマ内に収まり、指定した共有辺を越えて続く演出が実画像で欠落している。',
      correction:`P${panel}の${part}を、元のCamera・姿勢・自然な長さを保ってP${into}内まで一続きに通す。先端の周りに余白を取り、指定部位の後ろだけ共有枠線と白溝を隠す。別の部位や小道具の越境で代用しない。台詞、他のコマ、元の画風と人物・小道具を保持。`}];
  });
}

function restoreCrossingAfterFrameRepair(plan) {
  return (plan.composition?.breakouts || []).map(({panel, into, part}) =>
    `P${panel}の${part}を元の関節から受け枠P${into}へ通す。元のCameraと自然な長さを保って、身体の位置と該当部位の向きを必要な範囲で共有辺に合わせる。越境用の別の身体は加えず、受け側の独立した演技は背景の空きを隔てて配置する。`).join(' ');
}

function observedExtraFrameSplit(review, plan) {
  const raw = review?.unboundObservations;
  if (review?.inspectionKind !== 'whole-page-geometry' || review.status !== 'unverified'
    || raw?.complete !== true || raw.pageContent?.kind !== 'comic' || raw.observedCount !== plan.count + 1
    || !Array.isArray(raw.observedFrames) || !Array.isArray(raw.evidence)
    || raw.observedFrames.length !== raw.observedCount || raw.evidence.length !== raw.observedCount) return null;

  const completePanels = entries => entries.every((_, index) => entries.filter(entry => entry?.panel === index + 1).length === 1);
  if (!completePanels(raw.observedFrames) || !completePanels(raw.evidence)) return null;
  const splits = (Array.isArray(raw.corrections) ? raw.corrections : []).filter(issue =>
    issue?.type === 'panel_layout' && issue.materialImpact === 'material'
    && Number.isInteger(issue.panel) && issue.panel >= 1 && issue.panel <= plan.count
    && /(?:[二2](?:つの独立した[^。！？\n]{0,10}?(?:コマ|枠)|コマ|段)[^。！？\n]{0,24}分割|分割[^。！？\n]{0,24}[二2](?:コマ|段))/u.test(issue.observed ?? ''));
  if (splits.length !== 1) return null;

  const {panel} = splits[0];
  const observedPair = raw.observedFrames.filter(frame => frame.panel === panel || frame.panel === panel + 1);
  const independent = frame => frame.insetOf == null && Array.isArray(frame.bounds) && frame.bounds.length === 4
    && frame.bounds.every(value => Number.isFinite(value) && value >= 0 && value <= 1)
    && frame.bounds[2] >= .05 && frame.bounds[3] >= .05
    && /独立|四[方辺]|上下左右|分割[^。！？\n]{0,12}(?:上側|下側)/u.test(frame.edgeEvidence ?? '');
  if (observedPair.length !== 2 || !observedPair.every(independent)) return null;
  const [upper,lower] = observedPair.sort((a,b) => a.bounds[1] - b.bounds[1]);
  const [x1,y1,w1,h1] = upper.bounds;
  const [x2,y2,w2,h2] = lower.bounds;
  const horizontalOverlap = Math.min(x1 + w1, x2 + w2) - Math.max(x1, x2);
  const verticalGap = y2 - (y1 + h1);
  const observedOppositeEdges = /分割[^。！？\n]{0,12}上側/u.test(upper.edgeEvidence)
    && /分割[^。！？\n]{0,12}下側/u.test(lower.edgeEvidence);
  if (x1 + w1 > 1.001 || x2 + w2 > 1.001 || y2 + h2 > 1.001
    || horizontalOverlap < .85 * Math.min(w1, w2) || verticalGap < (observedOppositeEdges ? -.012 : 0) || verticalGap > .06) return null;
  return {type:'page_composition',panel:null,subject:'physical panel count',materialImpact:'material',
    reason:`上下に分かれた2つの独立した枠があり、実画像は${raw.observedCount}コマ。指定は${plan.count}コマ。`,
    impactReason:'追加の枠が予定にない場面を作り、承認済みのコマ数と読順が成立しない。',
    correction:`承認済みのP${panel}は一つの枠に戻し、${plan.count}コマを各場面一枠で描く。前景の枠越えは元の身体から受け枠へ連続させ、別カットにしない。差し込み・Camera・画風・人物・台詞を保持。 ${restoreCrossingAfterFrameRepair(plan)}`.trim()};
}

function independentlyObservedCompositionIssues(review,plan,allowGeminiGeometry) {
  if(review?.inspectionKind==='whole-page-geometry')return plan.composition?.breakouts?.length?unboundNamedBreakoutIssues(review,plan):[];
  // An incomplete actor/text observation cannot certify the page. It also must
  // not erase a separate, fully located observation of a required composition
  // failure. No root/schema/geometry error is eligible for this narrow path.
  const validationErrors=review.validationErrors||[];
  if(!validationErrors.every(error=>/^evidence\[[1-9]\d*\]\./.test(error))
    ||review.observedCount!==plan.count)return [];
  let frames;
  try {frames=orderObservedFrames(review.observedFrames,plan.count,{structured:hasStructuredFrames(plan),allowGeminiGeometry});} catch {return [];}
  const concrete=value=>typeof value==='string'&&value.trim().length>=8;
  if(!frames.every(frame=>concrete(frame.edgeEvidence)))return [];
  const failedChecks=inspectCompositionChecks(review,plan).checks.filter(check=>check.status==='fail'&&concrete(check.impactReason));
  const missingInsets=new Map();
  for(const figure of plan.composition.foregrounds||[]) {
    if(failedChecks.some(check=>check.id===`foreground:P${figure.panel}`)
      &&hasMissingInsetCrossing(figure,plan,review.evidence||[])
      &&frames.some(frame=>frame.panel===figure.over[0]&&frame.insetOf===figure.panel)
      &&review.evidence?.some(entry=>[figure.panel,figure.over[0]].includes(entry.panel)
        &&concrete(entry.breakout)&&concrete(entry.anatomy)))missingInsets.set(figure.over[0],figure);
  }
  return failedChecks.flatMap(check=>{
    if(check.id===`inset:P${check.panel}`&&missingInsets.has(check.panel))return [];
    if (check.authored) {
      if (check.materialImpact !== 'material' || !observesClearUnblurredContour(check.observed)) return [];
      return [{type:'page_composition',panel:check.panel,subject:check.id,materialImpact:'material',
        reason:check.observed,impactReason:check.impactReason,
        correction:`台本の局所ブラー指定「${check.authored}」を対象の縁だけに適用する。元の墨線と色を動く方向へ短くにじませ、同じ部位から連続させる。人物・身体のつながりと手指・接点・顔・台詞を保つ。`}];
    }
    const b=plan.composition.breakouts.find(b=>`breakout:P${b.panel}`===check.id);
    const f=plan.composition.foregrounds?.find(f=>`foreground:P${f.panel}`===check.id);
    const missingInsetCrossing=Boolean(f&&missingInsets.get(f.over[0])===f);
    if(check.materialImpact!=='material'&&!missingInsetCrossing)return [];
    const sourceRecords=review.evidence?.filter(e=>e.panel===check.panel)||[];
    const endpoints=review.evidence?.filter(e=>e.panel===check.panel||e.panel===b?.into||f?.over.includes(e.panel))||[];
    if((b||f)&&!endpoints.some(e=>concrete(e.breakout)&&concrete(e.anatomy)))return [];
    if(check.id.startsWith('hero:')&&(sourceRecords.length!==1||!concrete(sourceRecords[0].story)
      ||validationErrors.some(error=>error.startsWith(`evidence[${check.panel}].`))))return [];
    const borderSide=check.id.startsWith('border:')?check.id.split(':')[2]:null;
    const expected=b?`P${b.panel}の${b.part}を同じ身体のままP${b.into}へ接続して越境させる。元Cameraの奥行きに合う部位の比率・手首と掌の向きを保ち、元のポーズの背後に共有辺を置く。${b.contact && breakoutTiming(b,plan.panels?.[b.into-1]?.action)==='same_action' ? `台本指定の「${b.contact}」との接触だけを自然に届く位置に保つ。` : '隣の場面への指差しや接触を加えない。'}同じ瞬間の動作は越境した一身体で一度だけ描く。${check.requiresFingertips?'接触面の手前で親指を含む5本の指先が一つずつ読めるようにする。':''}`
      :f?`P${f.panel}の${f.character}を同じ一身体のまま${f.over.map(n=>`P${n}`).join('・')}へ連続して重ねる。${f.placement} ${authoredCrossingRoute(plan,f.panel,f.over)} 受け側にすでにある分離片を消す。越える身体の輪郭を元コマ内の読める関節から共有辺のすぐ内外まで一筆で追える位置に描き直す。脚なら腰・膝・足首へ向かう線と衣装の縁を元のCameraでつなぐ。机などが境界付近を隠すときはその元コマ内で身体と道具の重なりを組み直し、指定された手と小道具の接触を保つ。`
      :check.id.startsWith('inset:')?pageCompositionRendering(plan).split('\n').find(line=>line.startsWith('INSET P'+check.panel+' '))+ ' Keep the inset distinct and preserve both scenes.'
      :check.id.startsWith('slant:')?pageCompositionRendering(plan).split('\n').find(line=>line.startsWith('SLANTED FRAME P'+check.panel+':'))+' Preserve connected figures across the edge.'
      :borderSide?renderExpressiveBorder(check.panel,borderSide,plan.composition.frames[check.panel-1].borders[borderSide])
      :check.id.startsWith('bleed:')?`P${check.panel}の${check.id.split(':')[2]}辺は絵を実際の画布端まで連続させる。`
        :`P${check.panel}の人物・主動作を隣接する小コマに対して大きく見せる。`;
    return [{type:'page_composition',panel:check.panel,subject:check.id,materialImpact:'material',
      impactReason:missingInsetCrossing?'指定した身体と差し込みの境界が離れており、見せ場の枠越えが描かれていない。':check.impactReason,
      reason:`Observed: ${check.observed}`,
      ...(missingInsetCrossing?{receivingInset:f.over[0]}:{}),
      correction:`${expected} 指定した一身体と共有辺のみを修正し、別の頭・手足を貼り足さない。${missingInsetCrossing?`今ある身体の姿勢と関節から先端までの輪郭を保ち、P${f.over[0]}の受け側の一辺をその既存の指定部位の背後に寄せる。輪郭が両側に見える位置で交差させる。空いた側に差し込みの主役を収める。`:''}${b||f?'越境した身体に重なる枠線と溝だけを、輪郭の内側で消し、輪郭の外で元の線を再開する。':''}元Camera・描法・人物・主動作・全台詞を保持。`}];
  });
}

// Line wrapping and minor typography can differ in a transcription. Sentence marks
// must retain their position: an extra full stop inside a balloon changes the line.
const spokenLetteringKey = line => line.normalize('NFKC').replace(/[\s\p{P}]/gu, mark => '。!?'.includes(mark) ? mark : '');

export function observedGestureIssues(evidence, count) {
  const issues = [];
  for (const panel of Array.isArray(evidence) ? evidence : []) {
    if (!Number.isInteger(panel?.panel) || panel.panel<1 || panel.panel>count
      || evidence.filter(item=>item?.panel===panel.panel).length!==1 || !Array.isArray(panel.gesture_observations)) continue;
    for (const gesture of panel.gesture_observations) {
      const described = value=>typeof value==='string' && value.trim().length>=4;
      if (!gesture || !described(gesture.location) || typeof gesture.subject!=='string' || !gesture.subject.trim()) continue;
      const common = {type:'anatomy',panel:panel.panel,subject:gesture.subject,materialImpact:'material'};
      const geometry = gesture.body_geometry;
      const landmarks = Array.isArray(geometry?.landmarks) ? [...new Set(geometry.landmarks.filter(described).map(value=>value.trim()))] : [];
      let geometryIssue;
      if (geometry?.verdict==='distorted_proportion' && landmarks.length>=3) geometryIssue = {
        impactReason:'見えている付け根・関節・先端の位置関係が崩れ、元の身体の動作として成立しない。',
        correction:'付け根から見える先端まで、関節の向きと部位の長さ・太さを本人の身体と元の画角に合わせる。枠越えがある時は、身体の位置や共有辺の余白を調整して同じ輪郭を通す。',
      };
      if (geometry?.verdict==='duplicate_part' && landmarks.length>=2) geometryIssue = {
        impactReason:'同じ身体の部位が重複し、動作の接点やつながりを判別できない。',
        correction:'重複した部位だけを取り除き、動作の接点を元の身体から続く一つの部位に戻す。意図された枠越えと元の画角を保持する。',
      };
      if (geometry?.verdict==='wrong_attachment' && landmarks.length>=2) geometryIssue = {
        impactReason:'部位が別の身体や関節につながり、誰の動作か判別できない。',
        correction:'同じ部位を正しい身体と関節につなぎ直す。意図された枠越えと元の画角を保持する。',
      };
      if (geometryIssue && described(geometry.evidence)) {
        issues.push({...common,...geometryIssue,reason:[gesture.location,...landmarks,geometry.evidence].join(' / ')});
      }
      const digits = gesture.visible_digits;
      if (gesture.ordinary_human_hand===true && Number.isSafeInteger(digits) && digits>=0 && described(gesture.digit_evidence)
        && (gesture.palm_visibility==='fully_open' && digits!==5 || gesture.palm_visibility==='partly_hidden' && digits>5)) {
        issues.push({...common, reason:gesture.location+' / '+gesture.digit_evidence+'（見える指 '+digits+'本）',
          impactReason:'手の輪郭に見える指の本数が指の形と一致しない。',
          correction:'対象の手を親指1本とほかの4本が自然につく形に直す。元の手の向き、短縮、指の重なりと台詞を保つ。'});
      }
      if (!(geometryIssue && geometry.verdict==='wrong_attachment' && described(geometry.evidence))
        && gesture.shoulder_attachment==='visibly_displaced' && gesture.attachment_basis==='visible_mismatch' && described(gesture.shoulder_landmark)
        && described(gesture.arm_landmark) && gesture.shoulder_landmark.trim()!==gesture.arm_landmark.trim()) {
        issues.push({...common,reason:gesture.location+' / '+gesture.shoulder_landmark+' / '+gesture.arm_landmark,
          impactReason:'肩と腕の見えている位置・向きが合わず、その人物の身振りとしてつながらない。',
          correction:'本人の肩と袖の付け根を起点に上腕・肘・前腕・手をつなぐ。遮蔽物の前後で同じ腕の方向と太さが続くようにし、吹き出し・台詞・指差す先・画角を保つ。'});
      }
    }
  }
  return issues;
}

export function experimentalRepairIssues(review, plan, {allowGeminiGeometry=false}={}) {
  if(['whole-page-geometry','frame-geometry'].includes(review?.inspectionKind)&&review.status==='warning'
    &&Number.isInteger(review.observedCount)&&review.observedCount>plan.count
    &&review.observedFrames?.length===review.observedCount) {
    return [{type:'page_composition',panel:null,subject:'physical panel count',materialImpact:'material',
      reason:"実画像で独立したコマ枠が"+review.observedCount+"件、承認済みのコマは"+plan.count+"件。",
      impactReason:'追加の枠が予定にない場面を作り、承認済みのコマ数と読順が成立しない。',
      correction:"承認した"+plan.count+"コマを各場面一枠で描く。前景の枠越えを独立した枠や別カットにしない。指定の差し込み、各場面のCamera・画風・台詞とコマ間の連続性を保持。"+restoreCrossingAfterFrameRepair(plan)}];
  }
  if(review?.nonComicOutput===true&&isConfirmedNonComic(normalizePageContent(review.pageContent)))return [{type:'story_integrity',panel:null,
    subject:'page content',reason:review.pageContent.evidence,correction:'不合格画像は編集せず、元の台本・描画指示から新規生成する。'}];
  const isolatedSplit = observedExtraFrameSplit(review, plan);
  if (isolatedSplit) return [isolatedSplit];
  const located=review?.observedCount===plan.count&&(!review.validationErrors?.length
    ||review.validationErrors.every(error=>/^evidence\[[1-9]\d*\]\./.test(error)));
  const depictionIssues=located&&review?.inspectionVersion>=12?(plan.expectedCast||[]).flatMap(({panel,depictedNames})=>
    inspectDepictedFigures(review.evidence?.find(entry=>entry.panel===panel),depictedNames,panel).issues.filter(issue=>issue.type==='story_integrity')):[];
  const gestures=located?observedGestureIssues(review.evidence,plan.count):[];
  const sharedProjection=located?(plan.panels||[]).flatMap((_,index)=>{
    const panel=index+1,evidence=review.evidence?.filter(entry=>entry.panel===panel);
    const issue=evidence?.length===1?groundSharedProjection(evidence[0].shared_projection,panel):null;
    return issue?[issue]:[];
  }):[];
  if(review?.validationErrors?.length)return [...independentlyObservedCompositionIssues(review,plan,allowGeminiGeometry),...depictionIssues,...gestures,...sharedProjection];
  const compositionIssues=independentlyObservedCompositionIssues(review,plan,allowGeminiGeometry);
  if(!Array.isArray(review?.corrections))return [...compositionIssues,...gestures,...sharedProjection];
  const knownNames=[...new Set((plan.expectedCast||[]).flatMap(entry=>entry.names))];
  const castIssues=(plan.expectedCast||[]).flatMap(({panel,names})=>{
    const observation=review.evidence?.find(entry=>entry.panel===panel);
    return castInventoryIssues(observation?.cast_instances,panel,names,{knownNames,bodies:observation?.physical_bodies||[]})
      .filter(issue=>issue.type==='cast_count').map(issue=>({...issue,materialImpact:'material',
        impactReason:'独立した身体と同定根拠から確認した人物構成が、このコマの台本と一致しない。'}));
  });
  // The blind review cannot propose an exact lettering fix: its prompt omits
  // expected speech. Carry the local manifest comparison into the SAME edit.
  // Unreadable regions or stale/contradictory transcriptions remain advisory.
  const speechIssues=review.readingOrder==='fail'&&Array.isArray(plan.expectedDialogue)
    ?(plan.panels||[]).flatMap((panel,index)=>{
      const records=review.evidence?.filter(entry=>entry.panel===index+1)||[];
      if(records.length!==1)return [];
      const expected=expectedPanelLettering(plan,panel);
      const regions=readObservedLettering(records[0],expected,panel);
      const observed=regions?.map(region=>region.text);
      if(!observed||!Array.isArray(panel.dialogueIds)||!expected.every(validLettering))return [];
      const hasCaption=expectsCaption(expected);
      if(!hasCaption&&JSON.stringify(observed)!==JSON.stringify(records[0].dialogue))return [];
      if(matchesExpectedLettering(regions,expected))return [];
      const letteringTargets=expected.flatMap((line,balloonIndex)=>{
        if (observed.length===expected.length&&sameLettering(regions[balloonIndex],line)) return [];
        const {speaker,text}=line;
        return [{balloon:balloonIndex+1,speaker,text,glyphCount:Array.from(text).length,
          ...(hasCaption ? { letteringKind:letteringKind(line) } : {}),
          columnsRightToLeft:buildVerticalLetteringColumns(text),
        }];
      });
      const approvedSpeech=expected.map(line=>({speaker:line.speaker,text:line.text,
        ...(hasCaption ? { letteringKind:letteringKind(line) } : {})}));
      const preserveOtherBalloons=observed.length===expected.length;
      const rules=hasCaption?MANGA_LETTERING_REPAIR_RULES.replace('尾は指定話者へ。',
        'letteringKind=captionは尾のない独白キャプション、speech_balloonの尾は指定話者へ。看板・効果音・別指定の地の文は保持。'):MANGA_LETTERING_REPAIR_RULES;
      return [{type:'bubble_text',panel:index+1,subject:hasCaption?'吹き出しと独白の文字':'吹き出しの台詞',materialImpact:'material',
        impactReason:'独立転記した台詞が元台本の完全な台詞と一致しない。',
        letteringTargets,
        reason:`Observed speech in physical right-to-left order: ${JSON.stringify(observed)}.`,
        ...(hasCaption?{}:{letteringRepair:'exact_v1'}),approvedSpeech,preserveOtherBalloons,
        correction:`${rules} Targets: ${JSON.stringify(letteringTargets)}. approvedSpeech: ${JSON.stringify(approvedSpeech)}. preserveOtherBalloons: ${preserveOtherBalloons}.`}];
    }):[];
  const category={page_composition:'pageComposition',panel_layout:'readingOrder',cast_count:'anatomy',anatomy:'anatomy',object_geometry:'anatomy',
    prop_ownership:'story',camera_geometry:'camera',bubble_text:'readingOrder',bubble_order:'readingOrder',
    title_text:'pageText',extra_text:'pageText',story_integrity:'story',wardrobe_continuity:'story',art_style:'style'};
  return [...speechIssues,...castIssues,...compositionIssues,...depictionIssues,...gestures,...sharedProjection,...(review.balloonOwnershipIssues||[]).filter(issue=>issue.type==='bubble_speaker'),...review.corrections.filter(issue=>issue?.subject!==SHARED_PROJECTION_SUBJECT&&!(issue?.type==='anatomy'&&gestures.some(g=>g.panel===issue.panel&&g.subject===issue.subject))&&!(issue.type==='page_composition'&&compositionIssues.some(grounded=>grounded.panel===issue.panel||grounded.receivingInset===issue.panel))&&!(issue.type==='cast_count'&&castIssues.some(grounded=>grounded.panel===issue.panel))&&issue?.materialImpact==='material'&&review[category[issue.type]]==='fail'
    &&(issue.panel===null||Number.isInteger(issue.panel)&&issue.panel>=1&&issue.panel<=plan.count)
    &&['subject','observed','expected','correction','impactReason'].every(key=>typeof issue[key]==='string'&&issue[key].trim())
    &&issue.observed.trim()!==issue.expected.trim()
  ).flatMap(issue=>{
    if (['bubble_text','bubble_order'].includes(issue.type)
      && expectsCaption(expectedPanelLettering(plan,plan.panels?.[issue.panel-1]))) return [];
    if(issue.type==='page_composition'&&!inspectCompositionChecks(review,plan).checks.some(c=>c.panel===issue.panel&&c.status==='fail'&&c.materialImpact==='material'&&typeof c.impactReason==='string'&&c.impactReason.trim().length>=8))return [];
    const result={type:issue.type,panel:issue.panel,subject:issue.subject,materialImpact:issue.materialImpact,
      impactReason:issue.impactReason,reason:`Observed: ${issue.observed}; expected: ${issue.expected}.`,correction:issue.correction};
    if(issue.type==='panel_layout'&&!isMaterialImageQualityIssue({...result,reason:issue.observed}))return [];
    if(issue.type==='camera_geometry') {
      const view=review.evidence?.find(entry=>entry.panel===issue.panel)?.view;
      const unresolved=/確認(?:しにく|できな|不能)|判定(?:しにく|できな|不能)|未確認|不明|uncertain|cannot (?:determine|confirm|judge)|not (?:clear|discernible)/i.test(issue.observed);
      if(view?.elevation==='uncertain'&&unresolved)return [];
    }
    if(issue.type==='cast_count'){
      const observation=review.evidence?.find(entry=>entry.panel===issue.panel);
      const names=plan.expectedCast?.find(entry=>entry.panel===issue.panel)?.names;
      result.castConservation=buildCastRepairConservation(observation?.cast_instances,names,observation?.physical_bodies);
    }
    if(issue.type==='art_style') {
      const observed=review.evidence?.find(entry=>entry.panel===issue.panel)?.style_observation;
      const actor=observed?.actors?.find(entry=>entry.status==='fail'&&entry.face_visibility==='visible');
      if(!actor)return [];
      result.styleEvidence={status:'defect',materialImpact:'requested_medium_missing',visibleRegion:'face',
        expectedStyle:issue.expected,observedStyle:observed.medium,subject:issue.subject,location:`panel ${issue.panel}`,
        observed:actor.face+' '+actor.shading};
    }
    return [result];
  })];
}

function inspectIndependentBodyGaze(bodies, incompleteCensus, structured = false, geminiReview = false) {
  const text=value=>typeof value==='string'&&value.trim().length>=8;
  const point=value=>Array.isArray(value)&&value.length===2&&value.every(n=>Number.isFinite(n)&&n>=0&&n<=1);
  const basis=gaze=>[gaze?.eye_evidence,gaze?.face_direction].map(value=>typeof value==='string'?value.trim():'').join('|');
  const observations=bodies.map(body=>{
    const gaze=body.gaze;
    const uncertain={body:body.id,direction:'uncertain'};
    if(!gaze||!text(gaze.eye_evidence)) return uncertain;
    if(gaze.eye_visibility==='not_visible') {
      const concrete=structured ? ['closed_eyes','rear_head','outside_frame','non_face_crop'].includes(gaze.visibility_basis)&&gaze.pupil_placement===null : /後頭部|後ろ姿|背面|頭[^。\n]*(?:コマ外|画角外)|(?:手|足|腕|脚)[^。\n]*(?:だけ|のみ)|rear|back of (?:the )?head|(?:head|face)[^.;]*(?:outside|cropped)|only[^.;]*(?:hand|arm|leg|foot)/i.test(gaze.eye_evidence);
      return concrete&&gaze.direction==='no_visible_eyes'&&gaze.eye_position===null
        ?{body:body.id,direction:'no_visible_eyes'}:uncertain;
    }
    const faceDirection=text(gaze.face_direction)||(geminiReview&&typeof gaze.face_direction==='string'
      &&/^(?:正面|背面|後ろ|(?:右|左)(?:斜め)?(?:前|後ろ|上|下)?|真?[上下])(?:向き|方向)?(?:の?横顔)?$/u.test(gaze.face_direction.trim()));
    if(gaze.eye_visibility!=='visible'||!point(gaze.eye_position)||!faceDirection
      ||(structured ? gaze.visibility_basis!=='visible_eyes'||!text(gaze.pupil_placement)
        : !/瞳|虹彩|黒目|眼球|pupil|iris/i.test(gaze.eye_evidence)||!/瞼|まぶた|白目|eyelid|sclera/i.test(gaze.eye_evidence))) return uncertain;
    const [x,y,w,h]=body.bounds,[eyeX,eyeY]=gaze.eye_position;
    if(eyeX<x||eyeX>x+w||eyeY<y||eyeY>y+h
      ||bodies.filter(other=>other.gaze?.eye_visibility==='visible'&&basis(other.gaze)===basis(gaze)).length!==1) return uncertain;
    if(gaze.direction==='at_viewer'&&gaze.target===null&&(structured||/読者|カメラ|レンズ|紙面の外|viewer|camera|lens|out of (?:the )?page/i.test(gaze.eye_evidence))) {
      return {body:body.id,direction:'at_viewer',evidence:gaze.eye_evidence};
    }
    if(gaze.direction==='in_scene'&&typeof gaze.target?.description==='string'&&gaze.target.description.trim()&&point(gaze.target?.position)
      &&gaze.target.position.some((n,i)=>Math.abs(n-gaze.eye_position[i])>1e-6)) return {body:body.id,direction:'in_scene'};
    return uncertain;
  });
  const directions=observations.map(item=>item.direction);
  const direction=directions.includes('at_viewer')?'at_viewer'
    :incompleteCensus||directions.includes('uncertain')?'uncertain'
      :directions.includes('in_scene')?'in_scene':'no_visible_eyes';
  return {direction,observations};
}

function normalizePageContent(value) {
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const kind=['comic','non_comic','uncertain'].includes(value.kind)?value.kind:'uncertain';
  const category=['sequential_art','single_photograph','unrelated_image','blank_or_error_screen','uncertain'].includes(value.category)?value.category:'uncertain';
  return {kind,category,evidence:typeof value.evidence==='string'?sanitizeErrorMessage(value.evidence).trim():''};
}
function isConfirmedNonComic(value) {
  return value?.kind==='non_comic'&&['single_photograph','unrelated_image','blank_or_error_screen'].includes(value.category)
    &&value.evidence.length>=8;
}

export function validateExperimentalReview(review, plan, {allowGeminiGeometry=false}={}) {
  const pageContent=normalizePageContent(review?.pageContent);
  if(isConfirmedNonComic(pageContent))return {inspectionKind:'page-content',inspectionVersion:EXPERIMENTAL_INSPECTION_VERSION,
    pageContent,nonComicOutput:true,unboundObservations:review.unboundObservations||review,
    status:'warning',observedCount:null,observedFrames:[],evidence:[],readingOrder:'uncertain',camera:'uncertain',
    style:'fail',story:'fail',anatomy:'uncertain',pageText:'uncertain',breakout:'uncertain',pageEvidence:review.pageEvidence||null,
    issues:[`漫画として不合格: ${pageContent.evidence} 無関係な画像は修正元にせず、元の台本から新規生成してください。`]};
  if(review?.inspectionKind==='whole-page-geometry') {
    let frames=[];
    if(review.complete===true&&Array.isArray(review.observedFrames)&&review.observedFrames.every(frame=>
      typeof frame?.edgeEvidence==='string'&&frame.edgeEvidence.trim().length>=8)) {
      try { frames=orderObservedFrames(review.observedFrames,undefined,{structured:hasStructuredFrames(plan),allowGeminiGeometry}).map(frame=>observedFrameRecord(frame,hasStructuredFrames(plan))); }
      catch { /* A claim without distinct, nonoverlapping observed bounds is insufficient. */ }
    }
    const countIssue=frames.length&&frames.length!==plan.count?`全体画像の境界観察では${frames.length}コマ、指定は${plan.count}コマです。`:null;
    const layoutIssue=observedSpanningLayoutIssue(frames,plan);
    return {inspectionKind:'whole-page-geometry',inspectionVersion:EXPERIMENTAL_INSPECTION_VERSION,
      complete:frames.length>0,observedCount:frames.length||null,observedFrames:frames,evidence:[],
      ...(pageContent?{pageContent}:{}),...(review.unboundObservations?{unboundObservations:review.unboundObservations}:{}),
      status:countIssue||layoutIssue?'warning':'unverified',readingOrder:countIssue||layoutIssue?'fail':'uncertain',
      camera:'uncertain',style:'uncertain',story:'uncertain',anatomy:'uncertain',pageText:'uncertain',breakout:'uncertain',pageEvidence:null,
      issues:[countIssue,layoutIssue,frames.length?'全体画像でコマ枠だけを観察しました。コマごとの台詞・人物・画風・カメラは目視確認してください。':
        'はみ出しのある実画像でコマ境界が確定できません。予定位置で切り出さず、目視確認が必要です。'].filter(Boolean)};
  }
  if(review?.inspectionKind==='frame-geometry') {
    let frames=[];
    try {frames=orderObservedFrames(review.observedFrames);} catch { /* Ambiguous pixels cannot establish a count. */ }
    // A joined pair can be one closed rectangle: fewer candidates cannot prove
    // the page's total count. Only a validated excess establishes a mismatch.
    const excess=frames.length>plan.count&&frames.length===review.observedCount;
    return {inspectionKind:'frame-geometry',inspectionVersion:EXPERIMENTAL_INSPECTION_VERSION,status:excess?'warning':'unverified',
      observedCount:excess?frames.length:null,observedFrames:frames,evidence:[],
      readingOrder:'uncertain',camera:'uncertain',style:'uncertain',story:'uncertain',anatomy:'uncertain',pageText:'uncertain',
      breakout:plan.panels.some(p=>p.breakout)?'uncertain':'not_requested',pageEvidence:null,
      issues:[excess?`実画像で独立した矩形コマ枠を${frames.length}個検出しましたが、指定は${plan.count}コマです。画像を保持します。人物・台詞・画風は未検査です。`:'実画像の総コマ数を裏付ける境界記録が不十分です。枠の連結や検出漏れもあり得るため、画像を保持し、目視確認してください。']};
  }
  // A retained image may have no completed review. Normalize the root before
  // cast auditing so missing evidence stays unverified instead of aborting.
  review=review&&typeof review==='object'&&!Array.isArray(review)?{...review}:{};
  const keys=['readingOrder','camera','style','story','anatomy','pageText'];
  const text=value=>typeof value==='string'&&value.trim().length>=8;
  // 旧失敗記録ではコマ境界・吹き出し観察が失われている場合がある。
  // 独立した読順根拠が残る場合だけ、既知の人物観察エラーを再評価する。
  const canRecheckCensus=review?.inspectionVersion>=3&&(!Array.isArray(plan.expectedDialogue)
    ||Array.isArray(review.observedFrames)&&Array.isArray(review.evidence)&&review.evidence.every(e=>
      Array.isArray(e?.bounds)&&Array.isArray(e?.dialogue)&&Array.isArray(e?.text_regions)
      &&JSON.stringify(readObservedLettering(e,expectedPanelLettering(plan,plan.panels[e.panel-1]),plan.panels[e.panel-1])?.map(region=>region.text)??null)===JSON.stringify(e.dialogue)));
  const legacyCensusPanels=new Set();
  const validationErrors=(Array.isArray(review?.validationErrors)?review.validationErrors:[]).filter(error=>{
    if(typeof error!=='string') return false;
    const match=error.match(/^evidence\[([1-9]\d*)\]\.(?:physical_bodies: missing or invalid independent census|cast_instances: unsupported or reused body_id)$/);
    if(canRecheckCensus&&match&&Number(match[1])<=plan.count) {legacyCensusPanels.add(Number(match[1]));return false;}
    return true;
  });
  if(review) delete review.validationErrors;
  if(Array.isArray(review?.evidence)) review.evidence=review.evidence.map(e=>e&&typeof e==='object'?{...e}:e);
  if(review?.observedFrames&&Array.isArray(review?.evidence)) {
    try {
      const frames=orderObservedFrames(review.observedFrames,plan.count,{structured:hasStructuredFrames(plan),allowGeminiGeometry});
      const layoutIssue=observedSpanningLayoutIssue(frames,plan);
      if(layoutIssue) {
        review.readingOrder='fail';
        review.issues=[...new Set([...(Array.isArray(review.issues)?review.issues:[]),layoutIssue])];
      }
      review.evidence=review.evidence.map(e=>({...e,panel:frames.findIndex(frame=>JSON.stringify(frame.bounds)===JSON.stringify(e.bounds))+1}));
    } catch {validationErrors.push('observedFrames: ambiguous or overlapping actual frame bounds');}
  } else if(Array.isArray(plan.expectedDialogue)&&Array.isArray(review?.evidence)) {
    const rects=pageCompositionRects(plan);
    review.evidence=review.evidence.map((observation,index)=>{
      const center=observation?.center;
      const valid=Array.isArray(center)&&center.length===2&&center.every(n=>Number.isFinite(n)&&n>0&&n<1);
      const slot=valid?rects.findIndex(r=>center[0]>r.x&&center[0]<r.x+r.w&&center[1]>r.y&&center[1]<r.y+r.h):-1;
      if(slot<0) validationErrors.push(`evidence[${index+1}].center: missing or outside a frame`);
      return {...observation,panel:slot<0?null:slot+1};
    });
  }
  if(!['pass','warning','unverified'].includes(review?.status)) validationErrors.push('status: invalid');
  for(const k of keys) if(!['pass','fail','uncertain'].includes(review?.[k])) validationErrors.push(`${k}: invalid`);
  if(!['pass','fail','uncertain','not_requested'].includes(review?.breakout)) validationErrors.push('breakout: invalid');
  const exactShortTitle=allowGeminiGeometry&&Array.isArray(review?.expectedPageText)&&review.expectedPageText.length===1
    &&typeof review.expectedPageText[0]==='string'&&review.expectedPageText[0].trim().length>0
    &&typeof review.pageEvidence==='string'&&review.pageEvidence.trim().normalize('NFKC')===review.expectedPageText[0].trim().normalize('NFKC');
  if(!exactShortTitle&&!text(review?.pageEvidence)) validationErrors.push('pageEvidence: missing or too short');
  if(!Array.isArray(review?.evidence)||review.evidence.length!==plan.count) validationErrors.push('evidence: panel count mismatch');
  const readingIssues=[];
  const styleChecks=[];
  if(review?.inspectionVersion>=11) review.balloonOwnershipIssues=[];
  const normalizeDialogue=value=>value.normalize('NFKC').replace(/[\s\p{P}]/gu,'');
  if(Object.hasOwn(review||{},'expectedPageText')) {
    if(!Array.isArray(review.expectedPageText)||(!review.expectedPageText.length&&review.pageTextOptional!==true)) validationErrors.push('expectedPageText: unavailable');
    else if(typeof review.pageEvidence==='string'&&review.expectedPageText.some(value=>typeof value!=='string'||!normalizeDialogue(review.pageEvidence).includes(normalizeDialogue(value)))) {
      review.pageText='uncertain';
      review.issues=[...new Set([...(Array.isArray(review.issues)?review.issues:[]),'題字・クレジットの独立転記が指定と一致しないため未確認です。誤読もあり得るので目視で確認してください。'])];
    }
  }
  const gestureIssues=observedGestureIssues(review.evidence,plan.count);
  if (gestureIssues.length) {
    review.anatomy='fail';
    review.issues=[...new Set([...(Array.isArray(review.issues)?review.issues:[]),...gestureIssues.map(issue=>issue.panel+'コマ / '+issue.reason)])];
  }
  plan.panels.forEach((p,i)=>{
    const observed=Array.isArray(review?.evidence)?review.evidence.filter(e=>e?.panel===i+1):[];
    if(observed.length!==1) {validationErrors.push(`evidence[${i+1}]: missing or duplicate`);return;}
    if(review.crossingGeometryInspection===1 && p.breakout?.required && review.anatomy!=='fail'){
      const records=observed[0].gesture_observations;
      const parts=Array.isArray(records)?records.filter(item=>item?.crossing_source===i+1):[];
      const geometry=parts.length===1?parts[0].body_geometry:null;
      const landmarks=new Set((Array.isArray(geometry?.landmarks)?geometry.landmarks:[]).filter(item=>typeof item==='string'&&item.trim()).map(item=>item.trim()));
      if(geometry?.verdict!=='plausible'||landmarks.size<2||!text(geometry.evidence)){
        review.anatomy='uncertain';
        review.issues=[...new Set([...(Array.isArray(review.issues)?review.issues:[]),`${i+1}コマ / ${p.breakout.part}の比率と身体のつながりを実画像の部位から確認できません。`])];
      }
    }
    if (review.gestureInspection===1 && /指(?:差|さ|を[指差さ]|し示)|手の[ひ平]ら|手の平|掌を|point(?:s|ing)? (?:at|toward)|open palm/i.test(p.action || '')
      && !observed[0].gesture_observations?.length && review.anatomy!=='fail') {
      review.anatomy='uncertain';
      review.issues=[...new Set([...(Array.isArray(review.issues)?review.issues:[]),`${i+1}コマ / 手と肩の見え方を確認できません。`])];
    }
    if(review.inspectionVersion>=4) {
      const view=observed[0].view;
      if(!view||!['high','low','eye_level','uncertain'].includes(view.elevation)||!['in_scene','at_viewer','no_visible_eyes','uncertain'].includes(view.gaze)||!text(view.evidence)) {
        validationErrors.push(`evidence[${i+1}].view: missing or invalid projection/gaze evidence`);
      } else {
        const expected=classifyCameraElevation(p.camera);
        const actual=view.elevation==='eye_level'?'eye':view.elevation;
        const labels={high:'俯瞰',low:'アオリ',eye:'アイレベル'};
        if((actual==='eye'&&expected!=='eye')||(labels[expected]&&labels[actual]&&expected!==actual)) {
          review.camera='fail';
          const mismatch=labels[expected]
            ? `指定は${labels[expected]}ですが、実画像の投影は${labels[actual]}です。`
            : 'アイレベルを観察。';
          review.issues=[...new Set([...(Array.isArray(review.issues)?review.issues:[]),`${i+1}コマ: ${mismatch}${view.evidence}`])];
        }
        if(review.inspectionVersion<6&&view.gaze==='at_viewer') {
          review.camera='fail';
          review.issues=[...(Array.isArray(review.issues)?review.issues:[]),`${i+1}コマ: カメラ目線を観察。${view.evidence}`];
        }
        if((actual==='uncertain'||(review.inspectionVersion<6&&view.gaze==='uncertain'))&&review.camera!=='fail') review.camera='uncertain';
      }
    }
    if(review.inspectionVersion>=3) {
      const bodies=observed[0].physical_bodies;
      // Old saved observations predate head_inventory. New strict responses
      // always include it; never silently lose an enumerated head downstream.
      if(Object.hasOwn(observed[0],'head_inventory')) {
        const coverage=inspectHeadInventory(observed[0].head_inventory,bodies);
        if(!coverage.complete){
          if(review.anatomy!=='fail')review.anatomy='uncertain';
          validationErrors.push(`evidence[${i+1}].head_inventory: ${coverage.reason}`);
          review.issues=[...new Set([...(Array.isArray(review.issues)?review.issues:[]),`${i+1}コマ: 独立した頭の位置と身体の対応が一致せず、人物数は未確認です。`])];
        }
      }
      const cueCount=body=>body.features.flatMap(v=>v.split(/[,、;；]/)).filter(v=>v.trim()).length;
      const validBody=body=>typeof body?.id==='string'&&body.id.trim()&&Array.isArray(body.bounds)&&body.bounds.length===4&&body.bounds.every(n=>Number.isFinite(n)&&n>=0&&n<=1)&&body.bounds[2]>0&&body.bounds[3]>0&&body.bounds[0]+body.bounds[2]<=1+1e-9&&body.bounds[1]+body.bounds[3]<=1+1e-9&&Array.isArray(body.features)&&body.features.length>0&&body.features.every(v=>typeof v==='string'&&v.trim());
      const bodyRecords=Array.isArray(bodies)?bodies:[];
      const trustedBodies=bodyRecords.filter(body=>validBody(body)&&bodyRecords.filter(other=>other?.id===body.id).length===1);
      const invalidBodies=!Array.isArray(bodies)||trustedBodies.length!==bodyRecords.length;
      if(review.inspectionVersion>=6) {
        const gaze=inspectIndependentBodyGaze(trustedBodies,invalidBodies,review.inspectionVersion>=10,allowGeminiGeometry);
        const view=observed[0].view;
        if(view&&typeof view==='object') observed[0].view={...view,assessment_gaze:view.assessment_gaze??view.gaze,gaze:gaze.direction};
        if(gaze.direction==='at_viewer') review.camera='fail';
        else if(gaze.direction==='uncertain'&&review.camera!=='fail') review.camera='uncertain';
        const issues=gaze.observations.filter(item=>['at_viewer','uncertain'].includes(item.direction)).map(item=>
          `${i+1}コマ / ${item.body}: ${item.direction==='at_viewer'?`独立した瞳・瞼の観察でカメラ目線を確認。${item.evidence}`:'目の可視性・瞳と瞼・位置・対象の独立根拠が不足しており、視線は未確認です。'}`);
        if(invalidBodies) issues.push(`${i+1}コマ: 身体観察が不完全なため、除外された人物の視線は未確認です。`);
        review.issues=[...new Set([...(Array.isArray(review.issues)?review.issues:[]),...issues])];
      }
      // A null identity list can mean there was nobody to identify. Require
      // both independent censuses to be empty and no physical cast expected.
      if(observed[0].cast_instances===null&&!invalidBodies&&!trustedBodies.length
        &&Array.isArray(observed[0].head_inventory)&&!observed[0].head_inventory.length
        &&Array.isArray(plan.expectedCast)&&!plan.expectedCast.some(entry=>entry.panel===i+1&&entry.names.length)) {
        observed[0].cast_instances=[];
      }
      const cast=observed[0].cast_instances,actors=Array.isArray(cast)?cast:[];
      const bindings=actors.flatMap(actor=>Array.isArray(actor?.instances)?actor.instances:[]);
      const trustedCast=actors.filter(actor=>typeof actor?.name==='string'&&actor.name.trim()
        &&Number.isInteger(actor.observed_count)&&actor.observed_count>=0
        &&['ok','defect','uncertain'].includes(actor.status)&&Array.isArray(actor.instances)
        &&actor.instances.length===actor.observed_count&&(!invalidBodies||actor.observed_count>0)
        &&actor.instances.every(instance=>trustedBodies.some(body=>body.id===instance?.body_id)
          &&bindings.filter(other=>other?.body_id===instance.body_id).length===1))
        .map(actor=>actor.instances.some(instance=>cueCount(trustedBodies.find(body=>body.id===instance.body_id))<2)
          ?{...actor,status:'uncertain'}:actor);
      const invalidCast=!Array.isArray(cast)||trustedCast.length!==actors.length;
      // 記録全体を除外する場合も、正常な部分だけで確認できた重複は失わない。
      // 部分件数を総数として保存せず、確認できた最低数として不合格の根拠を残す。
      for(const name of (plan.expectedCast||[]).filter(entry=>entry.panel===i+1).flatMap(entry=>entry.names)) {
        const records=actors.filter(actor=>actor?.name===name),actor=records[0];
        if(records.length!==1||!['ok','defect'].includes(actor.status)||!Array.isArray(actor.instances)||trustedCast.includes(actor)) continue;
        const groundedInstances=actor.instances.filter(instance=>trustedBodies.some(body=>body.id===instance?.body_id&&cueCount(body)>=2)
          &&bindings.filter(other=>other?.body_id===instance.body_id).length===1
          &&!castInventoryIssues([{...actor,observed_count:1,instances:[instance]}],i+1,[name]).some(issue=>issue.type==='unverified'));
        if(groundedInstances.length>1) {
          review.anatomy='fail';
          review.issues=[...new Set([...(Array.isArray(review.issues)?review.issues:[]),`${i+1}コマ / ${name}: 正常な観察だけでも少なくとも${groundedInstances.length}体の別の身体が確認されています (${groundedInstances.map(instance=>instance.location).join(' / ')})。`])];
        }
      }
      if(invalidBodies) observed[0].physical_bodies=trustedBodies.length?trustedBodies:null;
      if(invalidCast||trustedCast.some((actor,index)=>actor!==actors[index])) observed[0].cast_instances=trustedCast.length?trustedCast:null;
      // 不正な人物観察を除外しても、独立したページの観察は保持する。
      // 正常な人物記録は残し、根拠のある重複は後段で不合格にする。
      if(invalidBodies||invalidCast||legacyCensusPanels.has(i+1)) {
        if(review.anatomy!=='fail') review.anatomy='uncertain';
        review.issues=[...new Set([...(Array.isArray(review.issues)?review.issues:[]),`${i+1}コマ: 人物観察の形式または身体との対応を確認できない記録は判定から除外し、人物検査を未確認にしています。`])];
      }
      if(trustedBodies.some(body=>cueCount(body)<2)) {
        if(review.anatomy!=='fail') review.anatomy='uncertain';
        review.issues=[...new Set([...(Array.isArray(review.issues)?review.issues:[]),`${i+1}コマ: 一部の人物は見える特徴が少なく、人物同定は未確認です。`])];
      }
      if(Array.isArray(plan.expectedCast)) {
        // Cast-to-body binding alone can silently omit a second physical body.
        // Account for the remaining census without treating a crowd as clones.
        const expectedNames=plan.expectedCast.filter(entry=>entry.panel===i+1).flatMap(entry=>entry.names);
        const knownNames=[...new Set(plan.expectedCast.flatMap(entry=>entry.names))];
        const extraNames=castInventoryIssues(trustedCast,i+1,expectedNames,{knownNames,bodies:trustedBodies})
          .filter(issue=>issue.type==='cast_count'&&!expectedNames.includes(issue.subject)).map(issue=>issue.subject);
        const namedCast=trustedCast.filter(actor=>expectedNames.includes(actor.name)||extraNames.includes(actor.name));
        const boundIds=new Set(namedCast.flatMap(actor=>actor.instances.map(instance=>instance.body_id)));
        const unboundBodies=trustedBodies.filter(body=>!boundIds.has(body.id));
        const dispositions=Array.isArray(observed[0].body_dispositions)?observed[0].body_dispositions:[];
        const foreground=observedForegroundBodies(review,plan,i+1);
        const invalidDisposition=namedCast.length!==trustedCast.length||dispositions.some(entry=>!unboundBodies.some(body=>body.id===entry?.body_id)
          ||dispositions.filter(other=>other?.body_id===entry?.body_id).length!==1);
        const unresolved=unboundBodies.filter(body=>{
          if(foreground.has(body.id))return false;
          const matches=dispositions.filter(entry=>entry?.body_id===body.id),entry=matches[0];
          return matches.length!==1||entry.kind!=='non_cast'||!text(entry.evidence)
            ||!Array.isArray(entry.observed_features)||!entry.observed_features.length
            ||!entry.observed_features.every(feature=>typeof feature==='string'&&body.features.includes(feature))
            ||new Set(entry.observed_features.flatMap(feature=>feature.split(/[,、;；]/))
              .map(feature=>feature.normalize('NFKC').trim().toLowerCase()).filter(Boolean)).size<2;
        });
        if(invalidDisposition||unresolved.length) {
          if(review.anatomy!=='fail') review.anatomy='uncertain';
          const details=unresolved.length?unresolved.map(body=>body.id).join(', '):'身体IDの重複または対応範囲';
          review.issues=[...new Set([...(Array.isArray(review.issues)?review.issues:[]),`${i+1}コマ / ${details}: 独立して観察された身体の人物対応・背景人物としての根拠が未確認です。重複とは断定せず、人物検査を未確認にしています。`])];
        }
      }
    }
    if(review.inspectionVersion>=5) {
      const expected=Array.isArray(review.expectedStyles)?review.expectedStyles.filter(item=>item?.panel===i+1):[];
      const medium=expected.length===1?expected[0].style:null;
      const style=observed[0].style_observation;
      const foreground=observedForegroundBodies(review,plan,i+1);
      const assess=(entry,evidence,expectedMedium=medium)=>{
        if(!expectedMedium||!entry||!['pass','fail','uncertain'].includes(entry.status)||!text(evidence)
          ||typeof entry.medium!=='string'||(!Object.hasOwn(COMPACT_EMOTION_STYLES,entry.medium)&&!['NORMAL','REFERENCE','mixed','uncertain'].includes(entry.medium))) return 'uncertain';
        if(entry.status==='uncertain'||entry.medium==='uncertain') return 'uncertain';
        return entry.status==='fail'||(expectedMedium!=='REFERENCE'&&entry.medium!==expectedMedium)?'fail':'pass';
      };
      // A receiving frame can truthfully observe mixed media when a grounded
      // connected foreground keeps its source medium. Judge every body below
      // against its own scene; never waive unknown sources or a model failure.
      const mixedForeground=style?.medium==='mixed'&&[...foreground.values()].some(owner=>{
        const sourceStyles=Array.isArray(review.expectedStyles)?review.expectedStyles.filter(entry=>entry.panel===owner.panel):[];
        return sourceStyles.length===1&&Object.hasOwn(COMPACT_EMOTION_STYLES,sourceStyles[0].style)&&sourceStyles[0].style!==medium;
      });
      const checks=[assess(style,style?.evidence,mixedForeground?'mixed':medium)];
      if(review.inspectionVersion>=12) {
        const names=plan.expectedCast?.find(entry=>entry.panel===i+1)?.depictedNames||[];
        const depiction=inspectDepictedFigures(observed[0],names,i+1);
        if(depiction.status!=='pass')checks.push('uncertain');
        for(const actor of depiction.styles)checks.push(actor?.face_visibility==='visible'&&text(actor.face)&&text(actor.shading)
          ?assess(actor,actor.face+' '+actor.shading):'uncertain');
      }
      const bodies=observed[0].physical_bodies,actors=style?.actors;
      if(!Array.isArray(bodies)||!Array.isArray(actors)) checks.push('uncertain');
      else {
        if(actors.length!==bodies.length||actors.some(actor=>!bodies.some(body=>body.id===actor?.body_id))) checks.push('uncertain');
        for(const body of bodies) {
          const matches=actors.filter(actor=>actor?.body_id===body.id),actor=matches[0];
          const invisibleFace=review.inspectionVersion>=11&&actor?.face_visibility==='hidden'
            &&body.gaze?.eye_visibility==='not_visible'
            &&['rear_head','outside_frame','non_face_crop'].includes(body.gaze.visibility_basis)
            &&text(body.gaze.eye_evidence);
          checks.push(matches.length===1&&(actor.face_visibility==='visible'||invisibleFace)&&text(actor.face)&&text(actor.shading)
            ?assess(actor,actor.face+' '+actor.shading,foreground.has(body.id)?review.expectedStyles?.find(s=>s.panel===foreground.get(body.id).panel)?.style:medium):'uncertain');
        }
      }
      const verdict=checks.includes('fail')?'fail':checks.includes('uncertain')?'uncertain':'pass';
      styleChecks.push(verdict);
      if(verdict!=='pass') review.issues=[...new Set([...(Array.isArray(review.issues)?review.issues:[]),`${i+1}コマ: ${verdict==='fail'?'指定画風と異なる媒体または顔の描法が観察されています。':'人物ごとの顔・陰影または媒体との対応を確認できず、画風は未確認です。'}`])];
    }
    for(const k of ['camera','style','story','anatomy']) if(!text(observed[0][k])) validationErrors.push(`evidence[${i+1}].${k}: missing or too short`);
    const projection=groundSharedProjection(observed[0].shared_projection,i+1);
    if(projection){
      review.camera='fail';
      review.issues=[...new Set([...(Array.isArray(review.issues)?review.issues:[]),`${i+1}コマ: ${projection.reason}`])];
    }
    if(typeof observed[0].camera==='string'&&observed[0].camera.trim()===p.camera.trim()) validationErrors.push(`evidence[${i+1}].camera: source echoed`);
    if(Array.isArray(plan.expectedDialogue)) {
      const lines=expectedPanelLettering(plan,p);
      const hasCaption=expectsCaption(lines);
      const regions=hasCaption?readObservedLettering(observed[0],lines,p):null;
      const spoken=hasCaption?regions?.map(region=>region.text):observed[0].dialogue;
      if(!Array.isArray(spoken)||spoken.some(s=>typeof s!=='string'||!s.trim())) validationErrors.push(`evidence[${i+1}].dialogue: missing or unreadable physical-slot transcription`);
      else {
        const same=hasCaption?matchesExpectedLettering(regions,lines):lines.every(validLettering)
          &&JSON.stringify(spoken.map(spokenLetteringKey))===JSON.stringify(lines.map(line=>spokenLetteringKey(line.text)));
        if(!same) readingIssues.push(`実画像の読順${i+1}コマ目の${hasCaption?'独白・台詞の文字または枠':'台詞'}が予定した位置と一致しません。`);
      }
      if(review.inspectionVersion>=11) {
        const names=(plan.expectedCast||[]).filter(entry=>entry.panel===i+1).flatMap(entry=>entry.names);
        const expected=lines.filter(line=>letteringKind(line)==='speech_balloon').map(line=>{
          const group=parseCollectiveSpeaker(line?.speaker,names);
          return {text:line?.text,owners:group?(group.members?collectiveMemberKeys(group.members,names):names):[line?.speaker]};
        });
        const depictedNames=plan.expectedCast?.find(entry=>entry.panel===i+1)?.depictedNames||[];
        const depiction=review.inspectionVersion>=12?inspectDepictedFigures(observed[0],depictedNames,i+1):{bodies:[],cast:[],issues:[]};
        if(depiction.issues.length) {
          if(review.story!=='fail')review.story=depiction.issues.some(issue=>issue.type==='story_integrity')?'fail':'uncertain';
          review.issues=[...new Set([...(review.issues||[]),...depiction.issues.map(issue=>`${i+1}コマ / ${issue.subject}: ${issue.reason}`)])];
        }
        const ownerIssues=inspectBalloonOwnership({panel:i+1,expected,regions:observed[0].text_regions,
          bodies:Array.isArray(observed[0].physical_bodies)?[...observed[0].physical_bodies,...depiction.bodies]:null,
          cast:Array.isArray(observed[0].cast_instances)?[...observed[0].cast_instances,...depiction.cast]:null});
        review.balloonOwnershipIssues.push(...ownerIssues);
        if(ownerIssues.some(issue=>issue.type==='bubble_speaker')) review.readingOrder='fail';
        else if(ownerIssues.length&&review.readingOrder!=='fail') review.readingOrder='uncertain';
        review.issues=[...new Set([...(review.issues||[]),...ownerIssues.map(issue=>`${i+1}コマ: ${issue.reason}`)])];
      }
    }
  });
  if(review?.inspectionVersion>=5) {
    review.style=styleChecks.includes('fail')?'fail':styleChecks.length===plan.count&&styleChecks.every(value=>value==='pass')?'pass':'uncertain';
    if(review.status==='warning'&&!keys.some(key=>review[key]==='fail')) review.status='unverified';
  }
  if(readingIssues.length) review={...review,readingOrder:'fail',issues:[...new Set([...(Array.isArray(review.issues)?review.issues:[]),...readingIssues])]};
  const castIssues=(plan.expectedCast||[]).flatMap(({panel,names})=>{
    const evidence=review?.evidence?.find(e=>e.panel===panel);
    return castInventoryIssues(evidence?.cast_instances,panel,names,{
      knownNames:[...new Set(plan.expectedCast.flatMap(entry=>entry.names))],bodies:evidence?.physical_bodies||[]});
  });
  if(castIssues.length) {
    const definite=castIssues.some(issue=>issue.type==='cast_count');
    review={...review,anatomy:definite||review.anatomy==='fail'?'fail':'uncertain',
      issues:[...new Set([...(Array.isArray(review?.issues)?review.issues:[]),...castIssues.map(issue=>`${issue.panel}コマ / ${issue.subject}: ${issue.reason}`)])]};
  }
  if(review.inspectionVersion>=7) {
    const wardrobe=review.wardrobe_observation;
    const authority=review.expectedOutfits;
    const validAuthority=authority&&typeof authority.global==='string'&&Array.isArray(authority.panels)
      &&authority.panels.length===plan.count&&plan.panels.every((_,i)=>authority.panels.filter(entry=>entry?.panel===i+1&&typeof entry.outfit==='string').length===1);
    let uncertain=!validAuthority||!wardrobe||!['pass','fail','uncertain'].includes(wardrobe.status)
      ||!text(wardrobe.evidence)||!Array.isArray(wardrobe.issues)||wardrobe.status==='uncertain';
    let material=false;
    const wardrobeIssues=[];
    const bodyBound=(panel,bodyId,subject)=>{
      const observation=Array.isArray(review.evidence)?review.evidence.find(entry=>entry.panel===panel):null;
      const actors=observation?.cast_instances?.filter(actor=>actor.name===subject);
      return actors?.length===1&&actors[0].status==='ok'&&actors[0].instances?.length===1
        &&actors[0].instances[0].body_id===bodyId&&observation.physical_bodies?.some(body=>body.id===bodyId);
    };
    for(const issue of Array.isArray(wardrobe?.issues)?wardrobe.issues:[]) {
      const evidence=issue?.wardrobe_evidence;
      const bound=bodyBound(issue?.panel,evidence?.later_body_id,issue?.subject)
        &&(evidence?.basis==='approved_outfit'||evidence?.basis==='cross_panel'&&bodyBound(evidence.first_panel,evidence.first_body_id,issue.subject));
      const grounded=groundWardrobeIssue({type:'wardrobe_continuity',panel:issue?.panel,subject:issue?.subject,reason:issue?.reason,
        materialImpact:issue?.material_impact,impactReason:issue?.impact_reason},evidence,'experimental-manga',validAuthority?authority:null);
      if(!bound||!text(issue?.reason)||!text(issue?.impact_reason)||grounded.type==='unverified'||!['none','minor_variation','material'].includes(issue?.material_impact)) {
        uncertain=true;continue;
      }
      if(isMaterialImageQualityIssue(grounded)) {material=true;wardrobeIssues.push(`${issue.panel}コマ / ${issue.subject}: 衣装不一致。${grounded.reason}`);}
    }
    if(wardrobe?.status==='fail'&&!material) uncertain=true;
    if(material) review.story='fail';
    else if(uncertain&&review.story!=='fail') review.story='uncertain';
    if(uncertain) wardrobeIssues.push('衣装の指定・可視部位・人物対応またはコマ間の観察根拠が不足しているため、衣装は未確認です。');
    review.issues=[...new Set([...(Array.isArray(review.issues)?review.issues:[]),...wardrobeIssues])];
  }
  const safeIssues=Array.isArray(review?.issues)&&review.issues.every(issue=>typeof issue==='string'&&issue.trim());
  if(!safeIssues) validationErrors.push('issues: invalid');
  if(validationErrors.length) {
    const clean=value=>value==null?null:typeof value==='string'?sanitizeErrorMessage(value):JSON.stringify(value,(_key,item)=>typeof item==='string'?sanitizeErrorMessage(item):item);
    const structured=value=>value==null?null:typeof value==='object'?JSON.parse(clean(value)):clean(value);
    return {status:'unverified',observedCount:Number.isInteger(review?.observedCount)?review.observedCount:null,
      ...(Array.isArray(review?.observedFrames)?{observedFrames:structured(review.observedFrames)}:{}),
      ...(Array.isArray(review?.compositionChecks)?{compositionChecks:structured(review.compositionChecks)}:{}),
      ...(Number.isInteger(review?.inspectionVersion)?{inspectionVersion:review.inspectionVersion}:{}),
      ...(review?.gestureInspection===1?{gestureInspection:1}:{}),
      ...(review?.crossingGeometryInspection===1?{crossingGeometryInspection:1}:{}),
      ...(Object.hasOwn(review||{},'expectedPageText')?{expectedPageText:Array.isArray(review.expectedPageText)?review.expectedPageText.map(clean):null}:{}),
      ...(review?.pageTextOptional===true?{pageTextOptional:true}:{}),
      ...(Object.hasOwn(review||{},'expectedStyles')?{expectedStyles:structured(review.expectedStyles)}:{}),
      ...(Object.hasOwn(review||{},'expectedOutfits')?{expectedOutfits:structured(review.expectedOutfits)}:{}),
      ...(Object.hasOwn(review||{},'wardrobe_observation')?{wardrobe_observation:structured(review.wardrobe_observation)}:{}),
      ...Object.fromEntries([...keys,'breakout','pageEvidence'].map(k=>[k,clean(review?.[k])])),
      evidence:Array.isArray(review?.evidence)?review.evidence.slice(0,16).map(e=>({panel:Number.isInteger(e?.panel)?e.panel:null,bounds:structured(e?.bounds),center:Array.isArray(e?.center)?e.center.filter(Number.isFinite).slice(0,2):null,...Object.fromEntries(['camera','style','story','anatomy','breakout'].map(k=>[k,clean(e?.[k])])),gesture_observations:structured(e?.gesture_observations),style_observation:structured(e?.style_observation),view:structured(e?.view),cast_instances:structured(e?.cast_instances),body_dispositions:structured(e?.body_dispositions),head_inventory:structured(e?.head_inventory),physical_bodies:structured(e?.physical_bodies),depicted_figures:structured(e?.depicted_figures),text_regions:structured(e?.text_regions),dialogue:Array.isArray(e?.dialogue)?e.dialogue.map(clean):null})):[],
      validationErrors:[...new Set(validationErrors)],issues:safeIssues&&review.issues.length?[...new Set(review.issues.map(clean))]:['画像検査の形式または各コマの観察根拠が不十分です。目視確認が必要です。']};
  }
  const composition=inspectCompositionChecks(review,plan);
  const checks=keys.map(k=>review[k]);
  if(composition.status!=='not_requested') {
    review.pageComposition=composition.status;
    checks.push(composition.status);
    review.issues=[...new Set([...review.issues,...composition.checks.filter(c=>c.status!=='pass').map(c=>`${c.id}: ${c.status==='fail'?c.observed:'指定演出の観察根拠が不足しています。'}`)])];
  }
  const denseStrips=[5,6,7,8].includes(plan.count)&&Array.isArray(review.observedFrames)
    &&review.observedFrames.length===plan.count
    &&review.observedFrames.every(frame=>frame.bounds[2]>=.75&&frame.bounds[2]>frame.bounds[3]*1.42);
  if(denseStrips) review.issues=[...new Set([...review.issues,`${plan.count}コマがすべて横長の全幅帯として描かれ、各コマの文字と演技を読む高さが不足しています。画像を保持し、配置を目視確認してください。`])];
  // Breakout is optional staging, not an acceptance gate. Harmful overlap or
  // disconnected anatomy still fails the required reading/anatomy checks.
  // A supported failure survives uncertainty in another check. Invalid
  // observation records have already returned unverified above.
  const status=denseStrips||checks.includes('fail')||(Number.isInteger(review.observedCount)&&review.observedCount!==plan.count)||review.status==='warning'?'warning'
    :!Number.isInteger(review.observedCount)||review.status==='unverified'?'unverified':checks.every(v=>v==='pass')?'pass':'unverified';
  return {...review,status};
}

// Independent inspections start together under the caller's shared QA budget.
export async function reviewExperimentalCandidatePair(candidate, original, reviewCandidate, signal, {onProgress=()=>{}}={}) {
  cancelled(signal);
  const previous=original&&validateExperimentalReview(original.review,original.plan);
  const refresh=original&&(previous.inspectionVersion!==EXPERIMENTAL_INSPECTION_VERSION||previous.validationErrors?.length);
  const inspect=image=>withImageReviewCancellation(workSignal=>reviewCandidate(image,workSignal,{
    candidateLabel:image===candidate?'今回の画像':'以前の画像',
  }),signal);
  if(refresh) onProgress('新旧の画像を並行して検査します。画像は生成しません。');
  const [current,old]=await Promise.allSettled([inspect(candidate),...(refresh?[inspect(original.image)]:[])]);
  cancelled(signal);
  if(old?.status==='fulfilled') original.review=original.image.experimentalReview;
  else if(old?.status==='rejected') onProgress('以前の画像の検査は未完了です。比較の根拠として使いません。');
  if(current.status==='rejected') throw current.reason;
  return current.value;
}

function comparisonReadingEvidence(review, plan) {
  if (!Array.isArray(plan.expectedDialogue)) return null;
  return plan.panels.map((panel, index) => {
    const observed = review.evidence?.find(item => item.panel === index + 1);
    const expected = expectedPanelLettering(plan,panel);
    const hasCaption = expectsCaption(expected);
    const regions = hasCaption ? readObservedLettering(observed,expected,panel) : null;
    const dialogue = hasCaption ? regions?.map(region=>region.text) : observed?.dialogue;
    const readable = Array.isArray(dialogue) && dialogue.every(line => typeof line === 'string')
      && expected.every(validLettering);
    const same = readable && (hasCaption ? matchesExpectedLettering(regions,expected)
      : JSON.stringify(dialogue.map(spokenLetteringKey)) === JSON.stringify(expected.map(line=>spokenLetteringKey(line.text))));
    return { panel: index + 1,
      status: !readable ? 'uncertain' : same ? 'pass' : 'fail',
      dialogue: readable ? dialogue : null,
      balloons: (hasCaption ? regions || [] : (observed?.text_regions || []).filter(region => region.region_kind === 'speech_balloon'))
        .map(({text, center_x, region_kind}) => ({text, center_x,...(hasCaption?{region_kind}:{})})) };
  });
}

export async function selectExperimentalCandidate(original, next, compareCandidates, signal, refreshReview) {
  const asSharedReview=review=>({pass:review.status==='pass',issues:review.issues.map(reason=>({type:review.status==='warning'?'experimental_quality':'unverified',panel:null,reason}))});
  let previous=validateExperimentalReview(original.review,original.plan);
  const retain=reason=>({candidate:original.image,selectedReview:asSharedReview(previous),comparison:{preferred:'original',status:'not_compared',reason}});
  if(!original.groupId||original.groupId!==next.groupId||original.prompt!==next.prompt) return retain('準備した台本・設定が異なるため、比較しません。');
  const current=validateExperimentalReview(next.review,next.plan);
  const stale=current.inspectionVersion&&original.review?.inspectionVersion!==current.inspectionVersion;
  if(stale) {
    previous={...previous,status:'unverified',issues:[...previous.issues,'以前の検査方式による判定のため、現在の基準では未確認です。']};
    original.review=previous;
    original.image.experimentalReview=previous;
  }
  if(current.validationErrors?.length) return retain('今回の検査根拠が不十分なため、これまでの候補を保持します。');
  if(stale||previous.validationErrors?.length) {
    if(!refreshReview)return retain('以前の検査根拠を確認できないため、これまでの画像を保持します。');
    try {
      previous=validateExperimentalReview(await refreshReview(original.image),original.plan);
      original.review=previous;
      original.image.experimentalReview=previous;
    }
    catch {return retain('以前の画像の再検査が完了しなかったため、画像を保持します。');}
  }
  if(current.inspectionVersion&&(previous.inspectionVersion!==current.inspectionVersion||previous.validationErrors?.length)) return retain('以前の画像の検査基準を確認できないため、画像を保持します。');
  const reviewKeys=['readingOrder','camera','style','story','anatomy','pageText'];
  const regressed=reviewKeys.filter(k=>previous[k]==='pass'&&current[k]==='fail');
  if(previous.observedCount===original.plan.count&&current.observedCount!==next.plan.count) regressed.push('panelCount');
  if(regressed.length) return retain(`既に満たしていた条件に劣化または未確認があります: ${regressed.join(', ')}`);
  const originalReview=asSharedReview(previous),repairReview=asSharedReview(current);
  const originalReading=comparisonReadingEvidence(previous,original.plan);
  const nextReading=comparisonReadingEvidence(current,next.plan);
  const readingEvidence=originalReading&&nextReading?{original:originalReading,repair:nextReading}:null;
  const selection=await selectImageQualityCandidate({originalCandidate:original.image,repairCandidate:next.image,
    originalReview,repairReview,originalIssues:originalReview.issues,
    prompt:original.prompt,compareCandidates:async(a,b,prompt,options)=>{
      const candidateUncertainties={original:reviewKeys.filter(k=>previous[k]==='uncertain'),repair:reviewKeys.filter(k=>current[k]==='uncertain')};
      const result=await compareCandidates(a,b,prompt,{...options,candidateUncertainties,...(readingEvidence?{readingEvidence}:{})});
      if(readingEvidence && Object.entries(readingEvidence).some(([candidate,panels])=>{
        const checks=result?.readingOrderChecks?.[candidate];
        return !Array.isArray(checks)||checks.length!==panels.length||panels.some(panel=>{
          const matched=checks.filter(check=>check?.panel===panel.panel);
          return matched.length!==1||matched[0].status!==panel.status;
        });
      })) return {preferred:'original',status:'not_compared',unverified:true,
        reason:'比較の読順判定が独立した台詞転記の根拠と一致しないか不足しているため、比較未確認として以前の画像を保持します。'};
      return {...result,status:['original','repair'].includes(result?.preferred)&&result?.reason&&!result?.unverified?'completed':'not_compared'};
    },shouldStop:()=>Boolean(signal?.aborted)});
  selection.comparison.status=selection.comparison.status||'not_compared';
  selection.selectedReview=selection.candidate===original.image?originalReview:repairReview;
  return selection;
}

function colorLayoutContext(input) {
  // Keep image strings by reference; no duplicate serialized image payloads.
  return {revision:EXPERIMENTAL_PROMPT_REVISION,providerFamily:input.providerFamily??PROMPT_PROVIDER_FAMILIES.GEMINI,scenario:input.scenario,castList:input.castList,
    scenarioMode:input.scenarioMode,userDirection:input.userDirection,referenceContext:input.referenceContext,hasCharacterReferences:input.hasCharacterReferences,imageReferenceCount:input.imageReferenceCount,
    mosaicCopyrightedCharacters:input.mosaicCopyrightedCharacters,showWatermarks:input.showWatermarks,watermarkTexts:JSON.stringify(input.watermarkTexts),showTitle:input.showTitle!==false,
    imageEngineLabel:input.imageEngineLabel,scenarioModelLabel:input.scenarioModelLabel,
    referenceImages:input.referenceImages?.slice(),backgroundImage:input.backgroundImage,backgroundEnabled:input.backgroundEnabled};
}

export async function prepareExperimentalManga(input, requestPlan, {colorOnlyPrepared=null}={}) {
  if(input.enabled!==true) fail('実験スイッチがOFFです。');
  cancelled(input.signal);
  normalizePromptProviderFamily(input.providerFamily??PROMPT_PROVIDER_FAMILIES.GEMINI);
  const recovered=await withScenarioBalloonLayoutRecovery({...input,scenarioMode:input.scenarioMode||'experimental-manga'},readExperimentalSource,
    (prompt,_images,_system,onProgress,{signal})=>requestPlan(prompt,signal),input.onProgress,input.signal);
  input={...input,scenario:recovered.scenario};
  const source=recovered.value;
  const context=colorLayoutContext(input);
  const previous=colorOnlyPrepared;
  const sameInputs=previous?.colorLayoutContext && Object.entries(context).every(([key,value])=>
    key==='referenceImages' && Array.isArray(value)
      ? Array.isArray(previous.colorLayoutContext[key]) && value.length===previous.colorLayoutContext[key].length
        && value.every((image,index)=>image===previous.colorLayoutContext[key][index])
      : Object.is(value,previous.colorLayoutContext[key]));
  let plan;
  if(sameInputs && ['scenario','castList','userDirection'].every(key=>previous.source?.[key]===source[key])
    && ['color','monochrome'].includes(previous.source?.colorMode)) {
    try {
      const candidate=validateExperimentalPlan(previous.plan,source);
      // Reconstruct the stored full/compact form independently of the new request budget.
      // A smaller current cap must reject locally, never spend another layout request.
      const originalPrompt=buildExperimentalImagePrompt(candidate,{...source,colorMode:previous.source.colorMode},{...input,colorMode:previous.source.colorMode,
        showBubblePeriods:readRenderOptions(previous.prompt).showBubblePeriods,
        promptMaxChars:typeof previous.prompt==='string'?experimentalPromptBudgetText(previous.prompt,input).length:undefined});
      if(previous.prompt===originalPrompt) plan=candidate;
    } catch {
      // A legacy or invalid plan uses the ordinary planning path, never a bypass.
    }
  }
  const omittedEffectPanels=[];
  const restoredCameraPanels=[];
  if(!plan) {
    const planPrompt=buildExperimentalPlanPrompt(source,input);
    const planResponseOptions={responseFormat:'json_object'};
    const response=await requestPlan(planPrompt,input.signal,planResponseOptions);
    cancelled(input.signal);
    try {
      plan=readExperimentalPlanResponse(response,source,omittedEffectPanels,restoredCameraPanels);
    } catch(error) {
      if(error?.code!=='EXPLICIT_LAYOUT_CONTRACT') throw error;
      input.onProgress?.('明示された縦連結コマが配置案で抜けたため、台本を保持して配置だけを1回修正します。');
      omittedEffectPanels.length=0;
      const corrected=await requestPlan(`${planPrompt}\nEXPLICIT_LAYOUT_CONTRACT: ${error.message}`,input.signal,planResponseOptions);
      cancelled(input.signal);
      plan=readExperimentalPlanResponse(corrected,source,omittedEffectPanels,restoredCameraPanels);
    }
  }
  const prompt=buildExperimentalImagePrompt(plan,source,input);
  const maximum=experimentalImagePromptLimit(input);
  try { if(maximum!==undefined)assertImagePromptBudget(experimentalPromptBudgetText(prompt,input),maximum); }
  catch(error) {
    if(error?.code==='IMAGE_PROMPT_BUDGET') error.diagnosticContext={
      stage:'step3_image_prompt_budget',scenario:source.scenario,castList:source.castList,
      userTopic:source.userDirection,finalPrompt:prompt,scenarioMode:input.scenarioMode||'experimental-manga',
    };
    throw error;
  }
  return {source,plan,prompt,colorLayoutContext:context,omittedEffectPanels,restoredCameraPanels};
}

export function experimentalImageSaveItem(item) {
  if(!item?.image?.base64Img) fail('保存する画像がありません。');
  return {id:item.id,img:`data:${item.image.mimeType||'image/png'};base64,${item.image.base64Img}`,
    modelId:item.image.usedModel,metadataContext:item.metadataContext};
}

export async function runExperimentalManga(input, {plan:requestPlan,image:requestImage,review:requestReview,onImage=()=>{},onPlan=()=>{}}) {
  if(input.enabled!==true) fail('実験スイッチがOFFです。');
  cancelled(input.signal);
  const prepared=input.prepared||await prepareExperimentalManga(input,requestPlan);
  if(!input.prepared) input={...input,scenario:prepared.source.scenario};
  if(JSON.stringify(prepared.source.bookMetadata??null)!==JSON.stringify(normalizeBookPromptMetadata(input.bookMetadata)??null)||prepared.source.scenario!==input.scenario||prepared.source.castList!==input.castList||prepared.source.colorMode!==input.colorMode||(prepared.source.userDirection||'')!==(input.userDirection||'')) fail('元台本または人物・色・演出設定が変更されました。STEP3を作り直してください。');
  const source=readExperimentalSource(input);
  const plan=validateExperimentalPlan(prepared.plan,source);
  const prompt=buildExperimentalImagePrompt(plan,source,input);
  if(prepared.prompt!==prompt) fail('描画指示または設定が更新されました。STEP3を作り直してください。');
  onPlan({plan,prompt});
  const imageStarted=performance.now();
  const image=await requestImage(prompt,input.signal);
  const imageMs=Math.round(performance.now()-imageStarted);
  cancelled(input.signal);
  if(!image?.base64Img) fail('APIから画像が返りませんでした。');
  onImage({image,plan,prompt});
  let review={status:'skipped',issues:[]};
  const reviewStarted=performance.now();
  let diagnostic={stage:'validation'};
  const qualityOutcome=await runPageImageQuality({kind:'experimental-manga',count:plan.count},{
    mode:'experimental-manga',allowRepair:false,reviewOnly:input.reviewOnly===true,originalCandidate:image,originalPrompt:prompt,
    shouldStop:()=>Boolean(input.signal?.aborted),
    reviewCandidate:async()=>{
      try {
        review=validateExperimentalReview(await requestReview(buildExperimentalReviewPrompt(plan,source,input),image,input.signal),plan);
      } catch(error) {
        cancelled(input.signal);
        const decode=error?.code==='REVIEW_INVALID_JSON';
        diagnostic={stage:decode?'decode':'request',kind:decode?'response':getApiErrorInfo(error).kind};
        review={status:'unverified',issues:[`画像は保持しました。検査未完了: ${formatApiErrorDetails(error)}`]};
      }
      return {pass:review.status==='pass',issues:review.issues.map(reason=>({type:review.status==='warning'?'experimental_quality':'unverified',panel:null,reason}))};
    },
  });
  cancelled(input.signal);
  review={...review,diagnostics:{...diagnostic,imageMs,reviewMs:Math.round(performance.now()-reviewStarted)}};
  return {source,plan,prompt,image:qualityOutcome.candidate,review};
}
