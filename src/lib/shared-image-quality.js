export const FUNCTIONAL_SURFACE_ORIENTATION_LOCK = `FUNCTIONAL SURFACE ORIENTATION LOCK: Model each direction-dependent information, control, optical, or service face with front/back/target: screens, monitors, phones, nameplates, signs, labels, documents, forms, printed pages, cards, books, maps, receipts, tickets, menus, newspapers, keyboards, control panels, camera lenses, and rear monitors. Derive target from Action, not holder: read/operate=self; submit/present/show=recipient. The target is an in-scene person, not page reader. Monitor rear shows casing/stand, never screen content through it. Explicit Camera fixed. Face-up tabletop pages: visible from above, text upright toward reader. Front faces actual operator/customer/reader; displays/lenses face audience/subject. Never aim toward camera for legibility. Opposite target: back/edge. A rear-facing holder keeping a document or device to their chest may naturally hide it behind their torso: never project its front or hands through the back; show only a physically connected side/back/edge when visible. Fix explicit Camera position/height/pitch/lens/crop; never relocate for legibility. Only when Camera leaves position unspecified, move the camera, never rotate the object toward the viewer; choose the actual reader's rear head/shoulder foreground. Exception: script explicitly says present to camera or viewer (recipient).`;

export const FUNCTIONAL_SURFACE_ORIENTATION_LOCK_COMPACT = `FUNCTIONAL SURFACE ORIENTATION LOCK: directional faces: screens/monitors/controls; documents, forms, printed pages, cards, books, maps. Read/operate=self; show=recipient, an in-scene person, not page reader. Front=target; opposite=back or flat-page text inverted. Monitor rear shows casing/stand, never screen content through it. Rear holder + chest object: occlude/show side/back/edge; never project front/hands through torso. Explicit Camera fixed. If unspecified, move camera, never object. Present to camera/viewer only if scripted.`;

export const FUNCTIONAL_SURFACE_PANEL_CHECK = 'FUNCTIONAL SURFACE PANEL CHECK: solve target-to-front/back geometry before projection.';

export const FUNCTIONAL_SURFACE_PROJECTION_RULE = 'VIEWPOINT: Opposite the reader, show the upright device/page back; flat-page text appears upside-down or rotated, never canvas-upright for legibility. Only when Camera leaves position unspecified, use the actual reader\'s rear head/shoulder foreground to show the front; not the holder\'s shoulder if someone else reads. Preserve explicit camera and dynamic height/tilt/foreshortening. Solve front/back and text projection from that view; do not flatten the shot into a standard shoulder view.';

export const BODY_ACTING_BASELINE = `BODY ACTING BASELINE: A reference-sheet pose is identity evidence, not a recurring action or personality signature. Preserve every explicitly requested action. Allow story-motivated pointing, reaching, surface impact, full-body recoil, leaps and strong foreshortening. Vary their purpose, silhouette and amplitude instead of banning a gesture family. Resolve action phase, support or airborne trajectory, center of gravity, left/right hand roles, and contact target. Keep visible acting and story cues readable within the scripted view.`;

export const BODY_ACTING_BASELINE_COMPACT = 'BODY ACTING BASELINE: allow pointing/reaching/impact/full-body exaggeration; vary silhouette; action phase/support/contact.';

export const OBJECT_GEOMETRY_LOCK = `OBJECT GEOMETRY LOCK: Resolve volume/contact and occlusion: rear contours disappear/resume coherently, no penetration, fusion or edge tangency embedding props in heads, hair, bodies or other objects. Use clear overlap or a gap; preserve scripted contact/action/camera. Identify the printed face (cover, spine, page, page-block edge, label or display) from thickness, binding, folds and corners. Text follows that face's axes and perspective, not the canvas; never bridge faces or turn a page-block edge into a cover. First design print on the UPRIGHT object, including every glyph's top direction; then rotate/project that single printed texture with the object. Never typeset directly onto the finished camera view. Stacking or turning a book must not re-typeset its spine or keep glyphs canvas-upright while rotating only the line of text. Horizontal or vertical writing can both be valid; preserve the established layout. Preserve source-supported surreal gags and transformations; clarify contours, not the event. Comedy does not excuse unrelated drawing defects.`;

export const OBJECT_GEOMETRY_LOCK_COMPACT = 'OBJECT GEOMETRY LOCK: solid volume/contact/occlusion; no penetration or fused/tangent contours. Text follows actual cover/spine/page/label face axes and perspective, not canvas. glyph tops follow object axes; never re-typeset stacked books or bridge faces; keep surreal gags.';

export const LOCAL_MOTION_SHAPE = 'Fast beats only: extend the moving shape’s trailing edge backwards along its projected path in the same ink or pigment, as one continuous tapered shape. Loose speed strokes alone do not create a shape trail. Keep Camera side, height, distance, lens, roll and crop. Keep the leading edge, joints, contact and text legible. Omit in still beats.';

export const DIRECTIONAL_MOTION_BLUR = 'For motion blur, streak the selected shape’s own moving contour along its projected path; keep the underlying form, camera, contact, faces and text readable. Keep still areas sharp; blur the background only if requested.';

export const SCRIPTED_CAMERA_AND_MOTION_QA = [
  'EXPLICIT CAMERA AND MOTION:',
  'When the panel requests a vertical top-down view, check the action surface itself: parallel physical edges stay parallel. A table apron, underside or receding aisle that the requested crop excludes can reveal camera tilt.',
  'For telephoto compression, compare the visible scale and overlap of equally sized subjects at different depths. A long corridor with strong near/far shrink is evidence against compression; blur or close framing alone is insufficient.',
  'For a Dutch angle, compare the depicted verticals or horizon with the page axes; a diagonal frame edge alone provides no evidence.',
  'When local motion blur is explicitly requested, inspect whether the specified moving contour or painted color smears along the motion axis and the stated stationary details stay sharp. Separate speed strokes or a uniformly softened frame are insufficient.',
  'Accept a subtle, readable effect when the image is coherent. Small differences in strength, angle or extent need no correction. A clearly missing or reversed requested effect can be material; an ambiguous or too-small observation stays uncertain.',
].join(' ');

export const SHARED_PROJECTION_QA = 'SHARED CAMERA PROJECTION: When people and a fixed setting are both clearly visible, compare the person and room as viewed from one camera. Check head and shoulder tops or planted feet against horizontal floor and shelf planes at their actual heights, the common horizon and vanishing directions, visible foot-to-floor contact, and whether background and upright world geometry share the scripted roll. A moving or leaning actor’s body axis is not the horizon. A lifted sole and a distant shelf top can legitimately be visible together. A missing or simplified background, an authored frame crossing, coherent foreshortening or deliberate motion exaggeration is not a defect. A crossing foreground follows its source panel’s camera. Report a material contradiction only if separate, localized person and setting cues visibly cannot share that camera and the mismatch breaks contact, depth or the intended view. State the observed consequence. Otherwise return aligned, uncertain or not_applicable. For a defect, return both visible observations with distinct panel-normalized points [x,y], the affected axis and the material impact.';

export const SHARED_PROJECTION_SUBJECT = 'camera_geometry.shared_projection';

export function groundSharedProjection(observation,panel) {
  if (observation?.status !== 'defect' || observation.material_impact !== 'material'
    || !['elevation','perspective','ground_contact','roll'].includes(observation.axis)) return null;
  const {actor,setting,impact_reason:impactReason} = observation;
  const visible = cue => typeof cue?.observed === 'string' && cue.observed.trim().length >= 6
    && Array.isArray(cue.point) && cue.point.length === 2 && cue.point.every(value=>Number.isFinite(value)&&value>=0&&value<=1);
  if (!visible(actor) || !visible(setting) || actor.observed.trim()===setting.observed.trim()
    || actor.point.every((value,index)=>value===setting.point[index])
    || typeof impactReason !== 'string' || impactReason.trim().length < 6) return null;
  return {type:'camera_geometry',panel,subject:SHARED_PROJECTION_SUBJECT,materialImpact:'material',impactReason,
    reason:`Shared projection (${observation.axis}): person at [${actor.point}] — ${actor.observed}; setting at [${setting.point}] — ${setting.observed}.`};
}

const MOTION_EFFECTS = [
  {
    name: 'LOCAL MOTION', japaneseName: '局所の動き',
    cue: /(?:形の尾|スミア(?:作画|表現)?|輪郭の流れ)を(?:使う|添える|加える|入れる|つける|付ける)|(?:輪郭|動く端)を[^。、「」]{0,18}流す|\b(?:use|add|draw) (?:a |the )?(?:local )?shape trail\b/iu,
    rule: LOCAL_MOTION_SHAPE,
    japaneseRule: '高速動作の輪郭を投影した軌道の後方へ伸ばす。動く形の後縁から同じ墨や色の面を切れ目なく細く引き、離れた速度線は補助にする。撮影側・高さ・距離・レンズ・傾き・トリミングを保持し、先端の形・接続・接点・文字を読ませる。静止コマでは省く。',
  },
  {
    name: 'DIRECTIONAL BLUR', japaneseName: '方向ブラー',
    scopedCue: /(?:だけ|のみ)に[^。！？、「」\n]{0,20}(?:モーションブラー|方向ブラー)(?=\s*(?:[。！？]|$))/iu,
    cue: /(?:モーションブラー|方向ブラー)(?:を(?:使(?:う|って|い(?=[、。]|$))|(?:添え|加え|入れ|つけ|付け)(?:る|て|(?=[、。]|$))|残す)|で[^。！？、\n]{0,32}(?:流す|ぼかす|にじませる|伸ばす)|は(?![^。！？、\n]{0,35}(?:なし|無し|禁止|入れない|加えない|使わない|不要|省く|限定しない|制限しない|限らない))[^。！？、\n]{1,35}(?:だけ|のみ)(?=[。！？、\s]|$|に(?:限定|制限|限[るり])))|\b(?:use|add|apply) (?:a |the )?(?:directional |local )?motion blur\b/iu,
    geminiCue: /(?:モーションブラー|方向ブラー)を[^。！？、「」\n]{0,40}(?:沿わせ|効かせ)(?:る|て|(?=[。！？、]|$))/iu,
    rule: DIRECTIONAL_MOTION_BLUR,
    japaneseRule: '指定部位の後縁から同じ墨や色を移動軸に沿って柔らかく流す。離れた速度線は補助。背景は指定時だけぼかす。元の形・指定Camera・接点・表情・文字を読ませ、静止部分は鮮明に保つ。',
  },
];

export function readDirectionalBlurIntent(action, { geminiDirection = true } = {}) {
  const effect = MOTION_EFFECTS.find(item => item.rule === DIRECTIONAL_MOTION_BLUR);
  const text = String(action ?? '').replace(/「[^」]*」|『[^』]*』|“[^”]*”|"[^"\r\n]*"/gu, '');
  const denied = /(?:モーションブラー|方向ブラー)(?:は|を)?\s*(?:なし|無し|禁止|不要|付けない|入れない|使わない|省く)|\b(?:no|without|never|do not|don’t|don't)\s+(?:(?:use|add|apply)\s+)?(?:directional |local )?motion blur\b/iu;
  let prohibited = false;
  for (const clause of text.split(/(?<=[。！？!?])|[\r\n]+/u).map(value => value.trim())) {
    if (denied.test(clause)) {
      prohibited = true;
      continue;
    }
    if (effect.cue.test(clause) || effect.scopedCue.test(clause) || (geminiDirection && effect.geminiCue.test(clause))) return clause;
  }
  return prohibited ? null : undefined;
}

export function buildMotionEffectRules(panelActions, { japanese = false, geminiDirection = false } = {}) {
  const actions = panelActions.map(action => action
    .replace(/「[^」]*」|『[^』]*』|“[^”]*”|"[^"\r\n]*"/gu, '')
    .replace(/\b(?:do not|don't|never)\s+(?:use|add|draw|apply)\s*/giu, ''));
  return MOTION_EFFECTS.flatMap(({ name, japaneseName, cue, scopedCue, geminiCue, rule, japaneseRule }) => {
    const panels = actions.flatMap((action, index) =>
      (rule === DIRECTIONAL_MOTION_BLUR ? readDirectionalBlurIntent(panelActions[index], { geminiDirection })
        : cue.test(action) || scopedCue?.test(action) || (geminiDirection && geminiCue?.test(action))) ? [`P${index + 1}`] : []);
    if (!panels.length) return [];
    return [japanese ? `${japaneseName}（${panels.join('、')}のみ）: ${japaneseRule}` : `${name} — ${panels.join(', ')} only: ${rule}`];
  });
}

export const EXPRESSIVE_DIRECTION = 'EXPRESSIVE DIRECTION: clear/lively manga; bold height/tilt/foreshortening, full-body exaggeration, weight/silhouette/faces. Actual Camera/Action; speed lines never substitute for motion/perspective. Optional directional motion blur: scripted motion path; focal action/contact/text readable; never invent motion in still scenes. No default eye-level tableau. Build panel contrast: scale/light/VFX. Keep explicit quiet beats, Camera/Action, identity, verbatim dialogue, limbs, prop ownership/facing; exaggeration is not a drawing defect.';

// Keep the same short contract at every compression tier and in single images.
// These are generation goals, not additional paid-regeneration predicates.
export const FOCAL_DEPTH_HIERARCHY = 'FOCUS PLAN: useful sharp/blur planes: speaker/reaction/action sharp; nonessential near/far defocused, not pale/thin. Camera/Action fixed; same depth=same focus. Text/contact/reactions readable; exposition/deep focus/abstraction wins; setting shapes.';

export const HAND_INK_ACCENTS = 'HAND INK: 水彩/鉛筆に墨強制なし。墨は筆圧太細/入り抜き/自然な微小揺らぎ。影/ハッチングのみかすれ。描込/省略差、眼鏡明瞭。一律太線なし。';

export const FOCAL_READABILITY = `FOCAL READABILITY: readability never changes shot scale or elevation, camera side or head turn; visible features only. Rear acting: head pitch, shoulder tension, weight; keep scripted profiles/turns. Focal G-pen: strongest pressure-tapered thick-to-hairline strokes, bold outer silhouette/hair/jaw/shoulder and overlap accents, fine eyes/mouth/fingers. Never uniform thick outlines or black-clogged features. Story-critical reactions/required props/lettering stay sharp; other props follow depth. Support/BG thinner, lower contrast; local light/dark value and warm/cool color planes, motivated edge light and clear gaps at faces/hands. If depth-of-field blur still merges focal, lighten/desaturate BG or deepen behind light silhouettes; strengthen focal G-pen. Keep setting texture/shadow depth, no glow over ink; identity/light/mono and gaze/diagonal/negative-space flow. ${HAND_INK_ACCENTS} ${FOCAL_DEPTH_HIERARCHY}`;

export const HEAD_VOLUME_LOCK = 'skull, face edge, ear and eyewear share one head volume; keep scripted head turn and occlusion. One anatomical ear per side; occlude far ear. No stretched/stacked skulls; jaw/neck align. Rear head has no invented face; allow profiles/stylization/foreshortening. Rigid headwear shares skull rotation: view-correct front/back/edge; explicit two-sided designs allowed.';

export const LOCAL_ANATOMY_REPAIR = 'LOCAL ANATOMY REPAIR: only when requested or a concrete anatomy defect is listed, rebuild the defective connection locally. For an overstretched limb, bring the source shoulder/hip and contact within plausible reach at the same camera angle. For a displaced pointing arm, align the upper sleeve with its own shoulder and the forearm across any balloon. For an extra digit, rebuild one thumb and four fingers on the same human palm. Rebuild only the affected grip around the visible edge; preserve hidden fingers and intentional crossing. For a head defect, connect cranium, face, ear, jaw and neck as one projected volume. Preserve camera, perspective, foreshortening, head turn, gaze, expression, pose, focus/blur and linework; keep coherent stylization and intended transformations. Do not expose hidden features or turn the subject toward the viewer to simplify the repair.';

export const SHARED_IMAGE_QUALITY_CONTRACT_COMPACT = `SHARED IMAGE QUALITY CONTRACT: one primary focal subject; keep anatomy/props; ${HEAD_VOLUME_LOCK}`;

export const CHEEK_RENDERING = 'CHEEK RENDERING: story/reference identity cues and panel medium (watercolor=skin-integrated wash); no default blush stamps/stripes across cast. Preserve expressive blush, makeup and ink/shadow planes; never copy incidental reference-sheet blush as a permanent facial trait.';

export const SKIN_LIGHTING = `SKIN LIGHT: colored facial skin keeps its base hue with small, soft, modest highlights; no chalk-white nose/cheek blobs. Preserve key/fill/rim, shadow depth and eye/hair glints. Explicit wet/glossy or stylized lighting wins; monochrome keeps white-paper rules. ${CHEEK_RENDERING}`;

export const FOCAL_SUBJECT_SEPARATION_FALLBACK = 'FOCAL SUBJECT SEPARATION FALLBACK: If depth-of-field blur still leaves a focal person merged into the background, further lighten and desaturate background colors and strengthen that person\'s G-pen contour. Preserve requested lighting, setting evidence, and monochrome tone rules.';

export const PANEL_EDGE_CONTINUITY_LOCK = 'PANEL EDGE CONTINUITY LOCK: PAGE CONTAINMENT: keep all four outer frame sides and corners fully inside the canvas with a visible margin; never crop or expand the page past the image edge. Explicit borderless/full-bleed layout wins. Internal panel breakout never authorizes cropping the outer page. Props/screens/lettering stay in their own panel; no spill into the next scene unless explicitly scripted. Default to keeping each visible head and complete hair silhouette inside its panel with clear headroom. When a panel-border breakthrough is artistically motivated, render it only as one deliberate continuous foreground layer: the frame line and gutter both stop where the continuous silhouette overlaps them, including limbs, clothing, face and hair, and resume only beyond it. Never draw a border through that silhouette, sever it, duplicate an outside fragment, or shift the inside and outside segments. Preserve authored crossings by adjusting nearby open space. An optional crossing may be omitted if it would obscure the story.';

export const PANEL_EDGE_CONTINUITY_LOCK_COMPACT = 'EDGE breakout: uncut body/clothes; gutter/line behind. PAGE CONTAINMENT: all four outer frame sides/corners inside canvas with margin; no crop. Explicit borderless/full-bleed wins. Props/screens/lettering stay in-panel; cross-scene spill only if scripted.';

export const WARDROBE_ENVIRONMENT_CONTRAST_LOCK = `WARDROBE / ENVIRONMENT CONTRAST LOCK: When the user explicitly specifies clothing, that explicit outfit overrides the setting's era, culture, and genre for the character wardrobe. Preserve a deliberate mismatch as intentional contrast; the setting era must not restyle the explicit outfit, and do not replace it with period-appropriate clothing. Apply the setting's era and culture to the environment, incidental background people, and unspecified wardrobes. When no outfit is specified, infer period-appropriate clothing naturally from the setting.`;

export const WARDROBE_ENVIRONMENT_CONTRAST_LOCK_COMPACT = 'WARDROBE/ENVIRONMENT CONTRAST: explicit outfit overrides setting era/culture; preserve intentional mismatch; never period-substitute. No outfit: infer from setting.';

// コマ間の衣装構成。特定の人物・衣服に依存せず、単一場面には適用しない。
export const WARDROBE_COMPONENT_LOCK_COMPACT = 'WARDROBE COMPONENT LOCK: 人物別Outfit/状況/Actionの初回服/付属品を同場面は省略後も継続。参照服へ戻さず移さない。有無/数/形/色/取付/重ね着/身体左右/遮蔽再露出固定。コマ限定/着脱/転換/受渡し優先。しわ等は動作/視点へ。服のため振向き/全身化せず、Camera/演技/表情/構図/各コマの画風/線/塗り/描込保持。';
export const WARDROBE_COMPONENT_LOCK = 'WARDROBE COMPONENT LOCK: 全体Outfitと状況/Actionの衣装を人物別に合わせ、未指定の服・付属品の構成/色も初登場時に一度決める。同じ連続場面の後続コマで衣装の記述が省略されても未指定扱いに戻さず、その人物の衣装を引き継ぐ。台本にない参照衣装の混入や他人への衣装移動をしない。明示された参照服との重ね着や衣装の受け渡しは保持。服・付属品の有無/数/形/取付位置、上着と内側の服、肩掛けの身体基準の左右を人物別に固定。未指定も同じ。カメラ/ポーズ・画風/光で身体側や服を変えない。変更は台本の着脱等のみ。明示のコマ限定Outfitはその範囲だけ、着替え/場面転換による衣装変更は台本に従う。遮蔽/画面外/短縮後の再露出も同じ構成。しわ・なびき・短縮・隠れ方は動作と視点に合わせる。衣装を見せるために振り向かせたり全身へ引いたりしない。演技・動き・表情・構図とコマ指定の画風/線/塗り/描き込みを保つ。上下左右前後・望遠/広角・ダッチアングルのCameraを変えない。演技・表情・構図は自由。';

export function gestureDrawingDirection(actions) {
  const openHand = /手の(?:ひら|平)|掌|[指手腕]を(?:広げ|差し出|突き出)|open palm|splayed fingers/i;
  const pointing = /指(?:差|さ|し示|を[指差さ]|す)|\bpoint(?:ing|s|ed)? (?:at|to|toward)/i;
  const armPath = /上腕|前腕|肩(?:口|から)|袖(?:口から|から)|腕を(?:伸ば|伸べ)|吹き出し.{0,12}(?:隠|遮)|shoulder|forearm|outstretched arm|behind (?:a |the )?(?:speech )?(?:balloon|bubble)/i;
  const directions = [];
  if (actions.some(action => openHand.test(action))) directions.push('開いた人の掌は親指1本とほかの4本。');
  if (actions.some(action => pointing.test(action) && armPath.test(action))) directions.push('指差す腕は本人の肩・袖口から描き、吹き出しの前後で上腕・肘・前腕の向きと太さをつなぐ。');
  return directions.join('');
}

export const LIMB_REACH_AND_GRIP = '手足は元の長さと向きで枠に重ねる。前腕と掌・親指の向きをつなぐ。握るときは物の形に沿い、指先と爪は見える分だけ。自然な短縮・遮蔽・誇張を保つ。';

export const LIMB_OWNERSHIP_CHECK = 'LIMB OWNERSHIP CHECK (internal; never print): For each person in every panel, account for left/right arms, hands, legs and feet as visible, naturally occluded or outside the frame. Trace each visible hand via wrist/elbow to its own shoulder, and each foot via ankle/knee to its own hip; hidden segments must connect plausibly. No ownerless, extra, fused, detached or inexplicably missing limbs; no stray hand/foot emerging from furniture or another body. Preserve scripted anatomy, pose, contact, Camera/crop and foreshortening; do not expose naturally hidden limbs or force full-body framing. Before finishing, correct unclear ownership/connections without changing the action or composition.';

export const LIMB_OWNERSHIP_CHECK_COMPACT = 'LIMB OWNERSHIP CHECK: Each person: hands-wrists-elbows-shoulders, feet-ankles-knees-hips connected; L/R limbs visible/occluded/cropped plausibly. No stray/extra/missing/merged/detached/mirrored/malformed limbs, even by furniture. Keep Action/crop/foreshortening; never expose hidden limbs. Never print.';

// Existing callers retain the exact legacy contract. Mixed-media pages opt in
// to medium-neutral rendering; their per-panel recipes supply ink/paint details.
export function buildImageQualityContract({ panelMedia = false } = {}) {
  return `
[ SHARED IMAGE QUALITY CONTRACT — CURRENT NANO BANANA QUALITY BASELINE ]
- Preserve the user's requested cast, action, setting, and camera. Quality enrichment must support those directions, never replace them.
- Render a rich physical setting with meaningful environmental anchors and layered foreground, midground, and background; do not default to empty walls, flat gradients, or generic blank rooms unless physical emptiness is explicitly requested.
- ${panelMedia ? 'Establish one primary focal subject or action and at most one supporting cue per panel. Use scale, placement, value and medium-appropriate edges to make the acting face, hand and story prop readable. Render actors, faces, clothing, props AND background in that panel\'s assigned medium; do not apply one generic ink or paint treatment across the page. Simplify secondary detail without erasing required setting evidence.' : 'Establish one primary focal subject or action per image/panel and at most one supporting focal cue. Make the primary subject the first read through scale, placement, light and contrast. Give its silhouette, acting face, important hand and story prop the strongest G-pen-like contour: visibly heavier pressure-tapered strokes with the boldest contact/overlap accents on that focal path. Render secondary figures and background detail with a clear step down to lighter, thinner, lower-contrast lines or controlled depth-of-field. Omit nonessential micro-detail instead of making every object equally sharp.'}
- ${panelMedia ? `FOCAL READABILITY: preserve shot scale, elevation, side, gaze, head turn and required body/prop visibility. Keep reactions, lettering and contact readable using the assigned medium's edges, pigment or ink, not an imposed contour style. Never turn a rear head toward the viewer for clarity. ${HAND_INK_ACCENTS} ${FOCAL_DEPTH_HIERARCHY}` : FOCAL_READABILITY}
- Keep lighting and color coherent between cast and setting: use a motivated key light, fill, and rim or equivalent emotional lighting, with the cast clear against a softer, lower-contrast background.
- ${SKIN_LIGHTING}
- Keep coherent anatomy and joint direction at the neck, shoulder, elbow, wrist, hip, knee, and ankle. Use exactly the limbs implied by each visible character; preserve natural prop ownership, grip, contact, support, and left/right orientation.
- ${HEAD_VOLUME_LOCK}
- ${BODY_ACTING_BASELINE}
- ${EXPRESSIVE_DIRECTION}
- ${FUNCTIONAL_SURFACE_ORIENTATION_LOCK}
- ${FUNCTIONAL_SURFACE_PROJECTION_RULE}
- ${OBJECT_GEOMETRY_LOCK}
- ${panelMedia ? 'Model clothing folds at real overlaps, pinches and intersections using the assigned medium: transparent pigment for watercolor, ink planes for ink-based recipes. Preserve natural material texture; do not impose opaque cel-fill on transparent painting.' : 'Add clothing-fold shadows only where fabric overlaps, pinches, or intersects: use clean, localized cel-shaded shadow planes, never random geometric patterns or texture noise.'}
- Do not duplicate, merge, or replace main characters. Allow ordinary background people suited to the setting; no main-cast clones or new dominant characters.
- ${panelMedia ? 'Keep focal surfaces legible; avoid accidental compression noise, moire and decorative particles. Preserve deliberate pigment pooling, paper grain, pencil texture or hatching belonging to the assigned medium. VFX never replace physical setting or story evidence.' : 'Keep surfaces clean: no grain, speckles, dithering, moire, glitter, floating dust, or noisy micro-texture. Do not let decorative VFX replace physical setting or story evidence.'}`;
}

export const SHARED_IMAGE_QUALITY_CONTRACT = buildImageQualityContract();

export const LIMB_AND_SCENE_QA = `LIMB OWNERSHIP AND JOINTS: For each acting figure, including gestures that are hard to read, locate the body and trace the visible shoulder and sleeve through upper arm, elbow, forearm, wrist and hand; trace pelvis and hip through thigh, knee, shin, ankle and foot. Distinguish the actor's side from screen left/right. Locate any visible broken attachment, impossible joint axis, or a visible limb that cannot be assigned to a plausible owner, making an important action unreadable. Preserve coherent stylization, foreshortening, occlusion and border crossings. Use the intact page across horizontal and vertical gutters: compare each projected limb segment with its own torso, joint path and depth. A connected but implausibly elongated limb or a limb joined to the next moment can still be a material anatomy defect. Count distinct fingertips including the thumb on exposed human palms. Trace a pointing sleeve back to the same shoulder on the intact page. If a balloon hides the joint, compare visible sleeve and forearm landmarks on both sides; a hidden joint alone is not a defect. For a held object, locate the visible thumb/finger contact, which edge occludes which digits, and whose hand supports it. Report only a visibly impossible grip or reach that damages the action. Hidden fingertips or nails, strong perspective and scripted exaggeration alone are valid.
SCENE RELATIONSHIPS: Check torso and face orientation, visible gaze, gesture vector and actual endpoint. Locate foreground, middle ground and background. Trace the observed overlap or boundary that tells whether the subject is inside, in front of or behind an object; check contact, containment, or an effect's visible connection when required by the action. State the visible cue, actor and target of any clear material conflict with the source. A hidden surface or a small readable staging variation alone is not a defect.`;

export const SCENE_CONTINUITY_QA = `CONTINUITY: In a continuous scene, when adjacent panels are available, track the same actor or object against a visible landmark and check its relative location and state from one action to the next. Allow camera-side reversal and scripted movement. Report a disconnect only when visible evidence contradicts the action, containment, positioning or cause and effect.`;

export const WARDROBE_AND_PROP_QA = `VISIBLE WARDROBE AND PROPS: In each relevant view, use elbow and wrist landmarks to check left and right sleeve length and cuff position, sleeve layers (including a visible inner garment), rolls, tears and missing fastenings against the applicable approved outfit. Check collars, bows, hosiery, shoes and visible glasses, hair accessories, jewelry and straps. Verify their owner and wearer-relative attachment. Use anatomical sides, never screen-left/right. Use the approved event and adjacent visible views to confirm a change. Allow coherent folds, perspective shortening and occlusion.
For a story-required prop, record its owner and actual location: held, worn, set down or handed off. Compare shape, functional markings, attachment and state when they affect the action. Track both ends of a visible handover. Report a material contradiction using the specific observable detail and its effect; hidden details and incidental variation alone cannot justify repair.`;
