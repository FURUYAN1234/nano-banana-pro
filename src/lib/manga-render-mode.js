import { HAND_INK_ACCENTS, FOCAL_DEPTH_HIERARCHY, FOCAL_READABILITY, FOCAL_SUBJECT_SEPARATION_FALLBACK, SKIN_LIGHTING, SHARED_IMAGE_QUALITY_CONTRACT, readDirectionalBlurIntent } from './shared-image-quality.js';
import { GEKIGA_FACE_CONSTRUCTION } from './constants.js';
import { describeOpenAIFrameSlants } from './openai-manga-page-compaction.js';

export const NORMAL_COLOR_G_PEN = '通常のカラーコマは強いGペンタッチ。筆圧で手前の輪郭と重なりを太く、顔・髪・指先の線は細く鋭く抜く。墨の黒ベタを接触・落ち影に効かせ、固有色・顔立ち・衣装・演技を保つ。台本やコマの明示画風を優先し、全線を均一に太くしない。';

const REFERENCED_COLOR_G_PEN = 'COLOR G-PEN（通常カラーコマのみ・非印字）: 人物設定画の顔立ち・固有色・衣装は保ち、細い主線は継承しない。手前の袖・膝・手の外縁は筆圧で太く入り鋭く抜く。袖口・重なりの裏・上まぶた・髪の根元に墨溜まりと楔形の黒ベタ。光側の輪郭、髪先・顔・指の内部は繊細に抜き、一律太線にしない。背景線は一段軽くし、見せ場の明暗と立体を締める。明示画風・参照描法固定、Camera・演技・枠越え優先。';
const OPENAI_REFERENCED_COLOR_G_PEN = 'COLOR G-PEN（通常カラーコマのみ・非印字）: 人物設定画の顔立ち・固有色・衣装は保ち、細い主線は継承しない。手前の明るい袖・手にも短く太く入り極細へ抜く墨線。袖口・膝裏・接触側に小さな楔形の黒、上まぶた・髪の根元に墨溜まり。布の明色と顔・指の内部の細線を残す。背景線は一段軽く、一律太線なし。明示画風・参照描法固定、Camera・演技・枠越え優先。';

function focusOpenAIColorManga(prompt) {
  const slants = describeOpenAIFrameSlants(prompt);
  if (!slants) return `${OPENAI_REFERENCED_COLOR_G_PEN}\n\n${prompt}`;
  // A page foreground is drawn above two scenes. Keep the authored slopes, but
  // allow the seam behind the actor to move just as in the text-only path.
  if (/^PAGE DOMINANT FIGURE /m.test(prompt)) {
    return `指定コマ境界（非印字）: ${slants}。斜辺の向きと傾きを保ち、前景を受ける辺は人物に合わせて位置を調整。前景の背後だけ枠線と白溝を中断。該当辺を水平化しない。絵のダッチ角とは別。\n${OPENAI_REFERENCED_COLOR_G_PEN}\n\n${prompt}`;
  }
  const prepared = prompt
    .replace(/^AUTHORED PAGE COMPOSITION:[^\r\n]*/m,line=>line.replace('境界と輪郭を自然に調整。','指定斜辺を保持。'))
    .replace(/^(PAGE PLAN layout=[^\r\n]*?)台詞・演技・主役の大きさを保つ自然な境界調整を許容。/m,'$1指定斜辺を保ち、文字と演技が読める空間を取る。');
  return `指定コマ境界（非印字）: ${slants}。その白溝もcornersどおり。該当辺を水平化しない。絵のダッチ角とは別。\n${OPENAI_REFERENCED_COLOR_G_PEN}\n\n${prepared}`;
}

function readGeminiColorBlur(text) {
  const explicit=readDirectionalBlurIntent(text);
  if(explicit!==undefined)return explicit;
  const description=String(text??'').replace(/「[^」]*」|『[^』]*』|“[^”]*”|"[^"\r\n]*"/gu,'');
  return description.match(/(?:輪郭|後ろ?縁|前縁|袖口|毛先|髪先|裾|端)(?:に|へ|を)?(?:だけ|のみ)(?:に|を)?[^。！？\r\n]{0,40}(?:モーションブラー|方向ブラー|半透明の軌跡|半透明の残像)/u)?.[0];
}

function focusGeminiColorManga(prompt) {
  const hero = prompt.match(/^AUTHORED PAGE COMPOSITION: [^\r\n]*?hero scenes=([^.;\r\n]+)/m)?.[1] ?? '';
  const focal = new Set(hero.match(/\bP\d+\b/g) ?? []);
  for (const [,panel] of prompt.matchAll(/^指定枠越え (P\d+)\.[a-z]+ → P\d+\./gm)) focal.add(panel);
  const slanted = new Set(Array.from(prompt.matchAll(/^SLANTED FRAME (P\d+):/gm), ([,panel])=>panel));
  const sourceBeats = new Map(Array.from(prompt.matchAll(/^Source beat (\d+) \(facts only, not a panel layout\):\r?\n([\s\S]*?)(?=^\[PAGE FRAME P\d+ \||^Source beat \d+ \(|(?![\s\S]))/gm),
    ([,beat,source])=>[beat,source]));
  const blur = new Set();
  let prepared = prompt.replace(/^\[PAGE FRAME (P\d+) \|[^\r\n]*(?:\r?\n)[\s\S]*?^\[END PAGE FRAME \1\]/gm, (frame,panel)=>{
    const fields = frame.match(/^(?:Inside this frame — )?Camera: ([^\r\n]*?); Style: [^\r\n]*?; Action: ([^\r\n]*)/m);
    const sourceBeat = frame.match(/^rect=[^\r\n]*; source beat=(\d+); kind=anchor;/m)?.[1];
    const blurIntent = [fields?.[2],fields?.[1],sourceBeats.get(sourceBeat)].map(readGeminiColorBlur).find(intent=>intent!==undefined);
    if (blurIntent) blur.add(panel);
    return frame.replace(/^(CROSSING EDGE: P\d+\.[a-z]+ -> P\d+\.[a-z]+\.) 指定部位そのものをこの共有辺へ配置。/m,
      '$1 指定部位をこの共有辺から受け枠内へ。記述が競合してもページ上の越境方向はこの辺を優先し、身体の左右と演技はActionを保つ。')
      .replace(/^FRAME MEDIUM P\d+ — ([A-Z_]+):[^\r\n]*/m,(line,medium)=>{
        if (line.includes('LOCAL ACTORS ONLY; incoming foreground keeps')) {
          line = line.replace(/ ALL ACTORS\.$/,'').replace(' Every visible actor in this frame:', ' Every local actor in this frame:');
        }
        if (medium!=='NORMAL' || !line.includes('通常カラーの墨は COLOR G-PEN を適用。')) return line;
        const ink = focal.has(panel) ? '手前の輪郭は筆圧差を強く。袖口や膝裏など見える重なりを、小さく明瞭な楔形の黒ベタで締める。' : '';
        const motion = blurIntent ? '指定の動く輪郭だけ短く流し、手・道具・接触側の墨は鮮明に。' : '';
        return line.replace('通常カラーの墨は COLOR G-PEN を適用。',`通常カラーの墨は COLOR G-PEN を適用。${ink}${motion}`);
      });
  });
  prepared = prepared.replace(/^Applies only to (P\d+(?:, P\d+)*): ((?:DIAGONAL FRAME: use a mildly slanted frame edge inside its allocated rectangle|MOTION TRAIL: use directional streaks and, only for a moving prop)[^\r\n]*)(\r?\n|$)/gm,
    (_line,scope,direction,end)=>{
      const overridden = direction.startsWith('DIAGONAL FRAME:') ? slanted : blur;
      const keep = scope.split(', ').filter(panel=>!overridden.has(panel));
      return keep.length ? `Applies only to ${keep.join(', ')}: ${direction}${end}` : '';
    });
  if (slanted.size) {
    prepared = prepared.replace(/^ROW CHRONOLOGY: ([^\r\n]*)/m,'READING CHRONOLOGY: $1')
      .replace(/^(PAGE PLAN layout=[^\r\n]*?)台詞・演技・主役の大きさを保つ自然な境界調整を許容。/m,
        '$1指定の斜辺と共有辺を保持し、台詞や演技のための微調整もこの形の中で行う。');
  }
  const pagePlan = /^PAGE PLAN layout=[^\r\n]*/m;
  return pagePlan.test(prepared)
    ? prepared.replace(pagePlan,line=>`${line}\n${REFERENCED_COLOR_G_PEN}`)
    : `${REFERENCED_COLOR_G_PEN}\n\n${prepared}`;
}

export function applyReferencedColorMangaInk(prompt,{gemini=false}={}) {
  if (!prompt.includes(NORMAL_COLOR_G_PEN) || prompt.includes(REFERENCED_COLOR_G_PEN) || isMonochromePrompt(prompt)) return prompt;
  const compact = prompt.replace(/^(?:FRAME MEDIUM P\d+ — NORMAL:|SHARED FRAME MEDIUM RECIPE NORMAL:|NORMAL PANEL RENDERING:|画風 NORMAL:)[^\r\n]*/gm,
    line => line.replace(NORMAL_COLOR_G_PEN, '通常カラーの墨は COLOR G-PEN を適用。'));
  if(compact===prompt)return prompt;
  return gemini ? focusGeminiColorManga(compact) : focusOpenAIColorManga(compact);
}

const MONOCHROME_PRINT_FINISH = '墨と網点の最終仕上げ（非印字）: 明部は紙白で抜き、髪の裏側と服の重なり・接触影を黒で締める。背景の墨・網点は主役より一段軽くし、必要な奥行・手掛かりと指定の劇的な明暗は保つ。割当面ごとに一濃度の単層網。点径・間隔・角度を揃え輪郭で切り、点を離して紙白を見せる。点をつないだ縞・模様・重ね網は禁止。肌・素材の固有濃度、目口と手の細線、光源とコマの画風・演出は保つ。';

export function applyMonochromeMangaPrintFinish(prompt) {
  return isMonochromePrompt(prompt) && !prompt.includes(MONOCHROME_PRINT_FINISH)
    ? `${prompt}\n\n${MONOCHROME_PRINT_FINISH}`
    : prompt;
}

export const normalizeMangaColorMode = (value) => value === 'monochrome' ? 'monochrome' : 'color';

// The same style-scoped direction is shared by normal API and Web output.
export const MONOCHROME_INK_ECONOMY = `INK ECONOMY — READABILITY REFINEMENT:
In NORMAL panels, reduce redundant individual hair strands, incidental fabric wrinkles and background micro-texture. Group the deepest existing shadows into coherent solid-black shapes while retaining light direction and body volume. Preserve clean white gaps around focal silhouettes and between facial/hand strokes. Concentrate detail on the acting face, important hand and story-critical prop; simplify secondary detail while keeping recognizable setting anchors and perspective. Preserve characteristic hair shapes, garment designs and patterns, assigned skin/material screentones, cast, dialogue, framing, camera, action and expression.
Each selected panel medium wins: retain the intentional fine directional/crosshatching and carved facial planes of GEKIGA, and the characteristic marks of other explicitly selected styles. Do not apply a generic thick G-pen treatment across all panels. Never erase necessary facial strokes, flatten shadows, whiten canonically dark skin, remove story evidence or alter the approved layout to obtain more white space.`;

export const isMonochromePrompt = (prompt) => {
  const value = String(prompt || '');
  return value.includes('[ MONOCHROME THREE-TONE MANUSCRIPT LOCK ]')
    || value.includes('[ MONOCHROME TWO-VALUE RENDERING LOCK ]');
};

// Character analysis intentionally records source colors for full-color output.
// In monochrome mode those chroma adjectives must not travel downstream as
// reproduction commands. This vocabulary is medium metadata, not a cast- or
// sample-specific exception; names/headings are kept untouched.
const SOURCE_CHROMA_WORDS = Object.freeze([
  'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'violet', 'pink',
  'brown', 'black', 'white', 'gray', 'grey', 'blond', 'blonde', 'ginger',
  'auburn', 'silver', 'gold', 'golden', 'navy', 'cyan', 'magenta', 'teal',
  'turquoise', 'emerald', 'amber', 'beige', 'cream', 'ivory', 'maroon',
  'burgundy', 'indigo', 'lavender', 'lilac', 'peach', 'coral', 'salmon',
  'khaki', 'scarlet', 'crimson', 'vermilion', 'ochre', 'sepia', 'multicolor',
  'multicolored', 'rainbow', 'pastel', 'neon'
]);
const SOURCE_CHROMA_TOKEN_RE = new RegExp(`\\b(?:${SOURCE_CHROMA_WORDS.join('|')})\\b`, 'gi');
const SOURCE_CHROMA_QUALIFIER_RE = /\b(?:very\s+)?(?:light|dark|deep|bright|vivid|muted)\b(?=\s+(?:hair|eyes?|iris|irises|skin|complexion|tips?|ends?|streaks?|highlights?|shirt|blouse|jacket|coat|vest|dress|skirt|uniform|cardigan|hoodie|sweater|tie|ribbon|shoes?|socks?))/gi;
const SOURCE_CHROMA_JA_BEFORE_FEATURE_RE = /(?:黒|白|赤|青|緑|黄|橙|紫|桃|茶|灰|銀|金|紺|藍|水色|ピンク|ベージュ)(?:色)?(?=\s*(?:髪|毛|目|瞳|肌|シャツ|ブラウス|上着|ジャケット|コート|ベスト|服|制服|スカート|リボン|靴|靴下))/g;

const stripChromaFromDescriptorLine = (line) => String(line || '')
  .replace(SOURCE_CHROMA_QUALIFIER_RE, '')
  .replace(SOURCE_CHROMA_TOKEN_RE, '')
  .replace(SOURCE_CHROMA_JA_BEFORE_FEATURE_RE, '')
  .replace(/\(\s*:\s*\d+(?:\.\d+)?\s*\)/g, '')
  .replace(/\s{2,}/g, ' ')
  .replace(/\s+,/g, ',')
  .replace(/,\s*,+/g, ',')
  .replace(/:\s*,/g, ': ')
  .replace(/,\s*$/g, '')
  .trim();

export const sanitizeMonochromeSourceDescription = (value = '') => String(value)
  .split('\n')
  .map((line) => {
    if (/^\s*##/.test(line)) return line;
    const castPrefix = line.match(/^(\s*-\s*Character\s*\[[^\]]+\]\s*:)(.*)$/i);
    if (!castPrefix) return stripChromaFromDescriptorLine(line);
    return `${castPrefix[1]} ${stripChromaFromDescriptorLine(castPrefix[2])}`.trimEnd();
  })
  .join('\n')
  .trim();

// This contract travels in the final prompt itself: API and manual Web paste
// must not depend on an API-only suffix or an image post-processing step.
// 短縮版にも同じ参照解釈を残す。色の境界は形状情報として網点へ置き換える。
export const MONOCHROME_REFERENCE_SEPARATION = `BLACK INK PLATE: redraw. Colored references: identity, not palette.
SOURCE COLOR BOUNDARIES: fix regions/accents/gradients/tips/streaks as black/white/screens.
SCENE COLOR PRIORITY: keep story and verbatim text; source hues yield to assigned ink/skin bases.`;

// 全体・Web短縮の両方で、白地と網点を置ける領域を同じ条件で固定する。
const MONOCHROME_SCREEN_MASK = `SCREEN MASK: bounded; unassigned=white; no dots/grain. Never convert brightness to dots; area alone is not a defect.
TONE PLACEMENT: lit light skin/light materials=paper white; middle shadows=screentone; deepest shadows=solid black. Never substitute flat-gray paint for screentone.`;
const MONOCHROME_SCREEN_FINISH = '網点仕上げ: 雑誌原稿。単層網の点径・間隔・角度を揃え、輪郭で切る。点間は白。潰れ・にじみ・重ね網・モアレ・汚れ禁止。指定画風の墨線と網点を保持。';
const MONOCHROME_PAPER = 'PAPER: unassigned areas match balloon white; no scan haze/fibers. Change style with ink construction, never a page-wide texture layer.';
const MONOCHROME_INK_LIGHT_SOURCE = 'INK LIGHT SOURCE: glow/transparency/fog=white cutouts+black contours; no glow/screen veil. Preserve light direction/perspective/drama.';
const MONOCHROME_NEUTRAL_INK = 'NEUTRAL INK: R=G=B everywhere; no tint, including fine lines/screens/reflections/highlights.';
const MONOCHROME_SCREENED_SKIN_BASE = 'SCREENED SKIN BASE: dark/tanned=screen before lighting; light keeps base; shade=black/hatching. Small light-driven highlights allowed; no broad white islands/base drift. Overrides style lighting.';
const MONOCHROME_SKIN_PAPER_BASE = 'SKIN PAPER BASE: lit light skin=#FFFFFF, identical to balloon interiors. No base wash/texture. Form and cast shadows use bounded screen/black shapes.';
// 肌の白地処理は線画を消す指示ではない。長文短縮後も描画工程を分離する。
const MONOCHROME_NATIVE_INKING = 'NATIVE MANGA INKING: black pen lines first, then bounded blacks, then screen masks; never trace painted luminance into grey contours. Facial strokes are ink, not skin fill: crisp eyelids/pupils/nose/mouth; never erase them for white skin or highlights. Separate strokes with white gaps; selected soft styles vary strokes, never fade facial anchors.';
const MONOCHROME_NATIVE_INKING_COMPACT = 'NATIVE MANGA INKING: 墨線→ベタ→網点マスク。輝度トレス禁止。目蓋・瞳・鼻・口は肌と別の墨線。白肌・光・柔らかい画風でも消さず。';
const MONOCHROME_TONE_ALLOCATION = `MONOCHROME THREE-TONE MANUSCRIPT: white paper, black ink and purpose-assigned Japanese screentone. These are drawing materials, not a fixed density quota or a three-color pixel limit. Not desaturated painted art.
WHITE PAPER RESERVE: keep unprinted white light planes. Lit areas of light skin, light walls, ceilings and light fabric stay pure white; no base tone/dots/hatching. Screentone only in assigned material midtones or bounded shadows. Never screen a whole light-skin face, panel or background as a default veil. Preserve intentional material bases and motivated shadows even when broad. Hatching describes form as ink strokes.
${MONOCHROME_SCREEN_MASK}
${MONOCHROME_PAPER}
VALUE DESIGN: distinguish paper, ink and assigned tone areas; preserve skin identity, volume and focal contrast without global brightening.`;
const MONOCHROME_DEFOCUS = 'DEPTH OF FIELD / DEFOCUS: reduce distant line density and widen white gaps; never add screentone for distance or blur.';

// 色の制限と演出の強度を分離し、Web短縮版にも同一の変換指示を残す。
export const MONOCHROME_DRAMATIC_LIGHTING = 'INK LIGHT / ACTING: full-body action amplitude; directional solid-black cast shadows, white rim cutouts. Background simplification preserves perspective, contact shadows and depth. Scripted peak/quiet contrast.';

export const MONOCHROME_RENDERING_LOCK = `[ MONOCHROME THREE-TONE MANUSCRIPT LOCK ]
${MONOCHROME_NATIVE_INKING}
LETTERING SPACE: tall balloons; vertical text wins over available space. Reflow balloon columns before staging art; never turn Japanese speech horizontal to fit.
REQUIRED OUTPUT MEDIUM: finished Japanese black-and-white manga manuscript. Draw black #000000 ink on white #FFFFFF paper, then apply regular screentone within assigned masks. Not grayscale conversion, not desaturated color and not whole-page halftone rendering.
${MONOCHROME_REFERENCE_SEPARATION}
${MONOCHROME_TONE_ALLOCATION}
G-PEN INK DIRECTION: NORMAL default; panel recipe wins. Decisive thick-to-thin strokes, sharp tapered entry/exit, springy curved contours and forceful black accents. Use a clear hierarchy: bold near-side silhouettes and contact/overlap accents, medium structural contours, fine face/eye/finger details and lighter distant lines. Solid blacks and crisp white cutouts anchor the composition. Never uniformly thicken every line, merge fingers/features into black blobs, or replace clean ink with scratchy noise. Lit light skin remains unprinted even in the most forceful panel.
BLACK-HAIR INK LOCK: hair that is black or among the darkest hair in the references uses a substantial solid-black mass as its base. Preserve form with only narrow, intentional white highlight/shine cutouts and a few directional strand lines; never replace the dark hair base with uniform grey or screentone.
INK-DRIVEN COMPOSITION: actively exploit foreshortened foreground forms, diagonal staging, strong camera height/tilt, layered depth and asymmetrical black/white mass balance. Direct the eye to the acting face, important hand and story prop; let tapered action lines follow physical movement without obscuring them. Vary scale and viewpoint across panels; reserve the strongest black mass and stroke accents for the story's emphatic beat. Preserve explicit Camera/Action, quiet beats and readable silhouettes: do not force every panel into an impact frame, close-up, fisheye or speed-line burst. Keep the four-panel grid intact.
${MONOCHROME_SKIN_PAPER_BASE}
CHEEK SCREEN: explicit blush/flush or canonical makeup only; small, else white; no default/peak or copied sheet blush.
CANONICAL SKIN TONE MAP: light skin uses white-paper base, with bounded shadows. Dark/tanned face, neck, limbs, hands and palms share a uniform screen base; preserve reference-specific palm/sole differences, never invent them. Blush on screened skin uses expression lines, not extra screen density.
${MONOCHROME_SCREENED_SKIN_BASE}
SCREENTONE: consistent bases across panels, separate bounded shadows. Keep paper reserves, black masses and directional hatching distinct.
${MONOCHROME_SCREEN_FINISH}
FORBIDDEN: No broad grey base wash, grayscale gradients, soft airbrush, translucent washes, colored pixels, sepia, selective-color accents, colored light, bloom or tinted paper. Preserve natural crisp ink edges; never erase facial strokes to expose white paper.
${MONOCHROME_DEFOCUS}
${MONOCHROME_INK_LIGHT_SOURCE}
${MONOCHROME_NEUTRAL_INK}
REFERENCE / PRIORITY: preserve identity, hair, glasses, clothing, props and anatomy; panel recipes may redraw facial construction unless reference-style locked. Replace source hues/paint, retaining light direction, contrast and dramatic ink/white/line weight. Never restore source colors.
${MONOCHROME_DRAMATIC_LIGHTING}
Keep exact dialogue/title/required lettering, script events, cast, camera, poses and acting. Color words inside required text remain verbatim; they do not authorize colored pixels. Do not print this contract or its labels. Inspect the entire page before delivering; remove any tint/grey wash and leave lit light skin pure white.`;

// Manual ChatGPT Web prompts have a conservative empirical copy budget. This
// keeps the same medium invariants when only our explanatory wording is folded.
export const MONOCHROME_RENDERING_LOCK_COMPACT = `[ MONOCHROME THREE-TONE MANUSCRIPT LOCK ]
${MONOCHROME_NATIVE_INKING_COMPACT}
縦長フキダシ。空間より縦書き優先。
MONOCHROME THREE-TONE MANUSCRIPT: #000000/#FFFFFF + screentone; drawing materials, not a pixel limit; no grayscale/color.
BLACK INK PLATE: redraw; refs=identity, not palette.
WHITE PAPER RESERVE: unassigned lit planes=white; no face/panel/BG veil. Assigned bases and motivated shadows may be broad.
${MONOCHROME_SKIN_PAPER_BASE}
SCREENED SKIN BASE: dark/tanned=screen; keep base in light; shade=black/hatching. 小さい光点は可。広い白抜き・ベース漂流は禁止。画風の光効果より肌割当を優先。
CHEEK SCREEN: 明示された赤面・化粧だけ小さく表す。既定の頬模様・見本の赤面の転写は禁止。
SCREENTONE: consistent bases; bounded shadows; no grey wash/gradient/tint/moire; 全体膜禁止。
${MONOCHROME_SCREEN_FINISH}
${MONOCHROME_SCREEN_MASK}
PAPER: unassigned areas match balloon white; no scan haze/fibers. 画風=墨の構築、全体質感膜禁止。
INK LIGHT SOURCE: white cutouts+black contours; no glow/screen veil. 光源・遠近・演出保持。
NEUTRAL INK: R=G=B; no tint in ink/screen/light/reflections.
DEPTH-OF-FIELD DEFOCUS: fewer far lines/wider white gaps; 遠近・ぼけで網点を足さない。
G-PEN INK DIRECTION: NORMAL default; panel recipe wins. BLACK-HAIR INK LOCK: darkest hair=solid black; white shine, no screen.
INK LIGHT / ACTING: full-body action amplitude; directional solid-black cast shadows, white rim cutouts; keep depth/beats.
台本・Camera・Action・台詞は保持。原色は再現せず、文字中の色名は原文保持。指示非印字。`;

// Editing starts from assigned image tones. Initial-generation reference ranking
// must not reclassify medium-tone hair as black when a crop excludes darker hair.
export const MONOCHROME_EDIT_MEDIUM = `[ MONOCHROME THREE-TONE MANUSCRIPT LOCK ]
${MONOCHROME_NATIVE_INKING_COMPACT}
${MONOCHROME_SCREEN_MASK}
${MONOCHROME_SCREEN_FINISH}
${MONOCHROME_SKIN_PAPER_BASE}
${MONOCHROME_SCREENED_SKIN_BASE}
${MONOCHROME_NEUTRAL_INK}
EDIT TONE LOCK: source hair/skin/garment base assignments stay fixed. Keep their base-tone family and relative darkness; selected style may change strokes and screen geometry, not recolor regions. Screened hair must not become an all-black fill; black hair must not become white or a lighter screen. Do not rerank visible hair by darkness. Preserve small highlights and light-driven shadows. No gray wash/gradient/veil. Camera/Action/acting/text stay exact; never print these rules.`;

export const MONOCHROME_FINAL_CHROMA_AUDIT = 'MONOCHROME FINAL CHROMA AUDIT (MANDATORY): source colors are identity metadata, never output color. Inspect every panel, including hair roots/ends/highlights, irises, lips, cheeks, skin shadows, clothing, props, reflections, VFX, backgrounds, antialiased edges and tiny details. Visible hue, tint, sepia or broad grey base wash outside assigned masks is a defect; natural neutral ink-edge antialiasing is allowed: redraw with pure black, pure white and regular black-on-white dots/hatching. Leave lit light skin unprinted; keep screens inside assigned masks. Do not deliver until it passes.';
export const MONOCHROME_FINAL_CHROMA_AUDIT_COMPACT = 'MONOCHROME FINAL CHROMA AUDIT: no tint/grey/veil; lit light skin=unprinted; screen only inside assigned masks.';

// The editor accepts user-authored briefs as well as assembled prompts. Carry
// the selected medium into generation and QA even when that brief has no marker.
export const ensureMangaColorModeContract = (prompt, colorMode) => {
  if (!prompt.trim() || normalizeMangaColorMode(colorMode) !== 'monochrome' || isMonochromePrompt(prompt)) return prompt;
  return `${prompt}\n\n${MONOCHROME_RENDERING_LOCK_COMPACT}\n${MONOCHROME_FINAL_CHROMA_AUDIT}`;
};

export const MONOCHROME_WARDROBE_LOCK = `CROSS-PANEL WARDROBE TONE LOCK:
- Assign each character's garment items, patterns and white/solid-black/screentone regions once; keep the same assignment in all panels. Style changes affect ink treatment, not identity, wardrobe or which garment region uses which tone.`;

export const MONOCHROME_STYLE_QA = 'MONOCHROME STYLE DIFFERENCE QA: Selected panel recipes override default linework and facial construction. Keep script/identity/wardrobe/layout/camera/acting/tones; no numeric quota.';

const SCREEN_ROLES = Object.freeze(['assigned-material', 'canonical-dark-skin', 'bounded-shadow']);

export const resolveMonochromeRenderIntent = ({ style = 'NORMAL', preserveReferenceStyle = false, seriousTone = false, skinBases = [] } = {}) => {
  const selected = preserveReferenceStyle ? 'REFERENCE'
    : seriousTone && /CHIBI|COMEDY/i.test(style) ? 'NORMAL'
      : Object.hasOwn(MONOCHROME_EMOTION_STYLES, style) ? style : 'NORMAL';
  return Object.freeze({
    medium: 'native-monochrome', style: selected,
    preserveReferenceStyle, seriousTone,
    skinBases: Object.freeze(skinBases.map(({ subject, base }) => Object.freeze({
      subject, base: ['paper', 'screen'].includes(base) ? base : 'reference',
    }))),
    screenRoles: SCREEN_ROLES, paperRule: MONOCHROME_PAPER,
    lineRule: selected === 'REFERENCE'
      ? 'Preserve reference-sheet linework, facial construction and proportions; translate palette to assigned ink/skin bases.'
      : selected === 'NORMAL'
        ? 'Pressure-taper black penwork; bold focal silhouettes, distinct fine face/hand strokes and purposeful black accents.'
        : MONOCHROME_EMOTION_STYLES[selected],
  });
};

export const MONOCHROME_BACKGROUND_LOCK = 'MONOCHROME BACKGROUND CLARITY LOCK: prioritize focal faces, hands, key props, action silhouettes and lettering. Explicitly scripted abstract beats may omit scenery, never story evidence or contacts. In physical-setting shots simplify nonessential textures and reduce background contrast while retaining recognizable environmental shapes, perspective/depth and every story-required object or clue. Reduce line density in distant planes; preserve white light planes and bounded tone regions. Equal-depth objects share focus. Keep setting light/dark masses; no background-wide screen veil.';
export const MONOCHROME_BACKGROUND_LOCK_COMPACT = 'MONOCHROME BACKGROUND CLARITY LOCK: omit optional textures; keep setting/depth/story evidence/white planes.';

// Adapt only our authored quality text, never replace words in user dialogue,
// Actions, cast descriptions or other source data.
export const MONOCHROME_FOCAL_READABILITY = `FOCAL READABILITY: 墨は媒体通り、NORMALは筆圧先細り。Camera距離/高さ/側/頭向固定、可視部のみ。 後姿=後頭/肩/重心、指定横顔優先。輪郭/接触を強く、顔/手の細線を分離し一律太線/潰れ禁止。反応/道具/文字を鮮明に。白黒面・輪郭光・線間の白。融合時は背景線を減らす/明るい形の背後に局所黒/媒体の墨を強める。場所/奥行/光/同一性/トーン/視線/斜線構図/余白を保持、発光禁止。 ${HAND_INK_ACCENTS} ${FOCAL_DEPTH_HIERARCHY}`;
export const MONOCHROME_SKIN_LIGHTING = 'BODY VOLUME: connected form shadows turn with limbs/torso; hair/jaw/clothing cast shadows. Follow light direction; no fixed shadow quota. Shade=bounded screen/black; lit=canonical base, no wash. FACE INK: tapered eyes/nose/mouth; white gaps, no feature merging or disappearing hairlines. Bold silhouettes/fine face lines; keep expression.';
export const MONOCHROME_IMAGE_QUALITY_CONTRACT = SHARED_IMAGE_QUALITY_CONTRACT
  .replace(FOCAL_READABILITY, MONOCHROME_FOCAL_READABILITY)
  .replace('the strongest G-pen-like contour: visibly heavier pressure-tapered strokes', 'the strongest contour within its panel recipe: clear style-specific strokes')
  .replace(`- ${FOCAL_SUBJECT_SEPARATION_FALLBACK}\n`, '')
  .replace(SKIN_LIGHTING, MONOCHROME_SKIN_LIGHTING)
  .replace(/- Render a rich physical setting[^\n]*/, '- Physical shots retain recognizable setting anchors and depth; scripted abstract beats may omit scenery, never story evidence. Simplify nonessential detail; keep focal actions and required reactions readable.')
  .replace(/- Keep lighting and color coherent[^\n]*/, '- Keep light direction coherent through bounded ink shadows and white light planes; simplify distant line density while keeping environmental shapes and focal subjects readable.')
  .replace(/- Keep surfaces clean:[^\n]*/, '- Keep surfaces clean: intentional regular black-on-white screentone and hatching are allowed, never random noise, moire or floating dust. Keep lit light skin, bubbles and gutters pure white. Scripted abstract beats may omit scenery, never story evidence.');

// Medium-specific interpretations retain the selected expressive register;
// colored recipes are not included and then contradicted by a later warning.
export const MONOCHROME_EMOTION_STYLES = Object.freeze({
  CHIBI_GAG: 'Super-deformed chibi anatomy: normally 2-3 heads tall, unless explicit proportions override. Enlarge the skull; compress torso and jointed limbs, not merely eyes. Preserve Camera/Action, body acting, individual gaze/reactions, hair/glasses. Project this redesigned body into the same shot, not a zoom or lineup. Black accents on white.',
  GEKIGA: `Fully redraw GEKIGA faces with carved facial planes. ${GEKIGA_FACE_CONSTRUCTION} Brush contours; fine directional hatching is primary, small solid-black accents secondary. Keep identity/age, scripted gaze, Camera/Action/body acting and skin bases.`,
  SHOUJO: 'Romantic delicate black penwork, outlined flowers and airy white highlights; sparse regular screen dots behind the cast and star-shaped eye highlights. Keep faces, glasses and dialogue readable.',
  HORROR: 'Tense horror-manga penwork, jagged contours and strong black shadow masses with sparse hatching; preserve the existing cast, readable faces and scripted comedic exaggeration.',
  BLANK: 'Frozen deadpan expression, blank white eyes and stiff posture; clean sparse ink contours and canonical facial bases. Preserve glasses around the blank eyes.',
  IMPACT: 'Explosive impact composition with bold ink contours, radial black speed lines and white burst shapes. Keep every scripted participant visible; never replace a multi-character scene with one giant face or crack panel borders.',
  WATERCOLOR: 'Painterly softness through sparse broken ink contours and open white paper. Screen only inside assigned material/shadow masks; never wash or dots over lit light skin.',
  RETRO: 'Classic retro manga, thick bold black outlines, the same assigned screentone and exaggerated sweat/shock symbols; clean canonical facial bases.',
  GLITTER: 'Triumphant confident expression, black star outlines and white cutout highlights against controlled black/screentone shapes; retain original hairstyle and canonical facial base.',
  SHADOW: 'Scheming expression framed by solid black cast shadows and white eye highlights; preserve enough facial contour for identity and keep light-skin lit planes white. No additional silhouette character.',
  SPEED: 'Extreme speed through directional black strokes and panning-like hatching; sharp focal faces/eyes, clear moving limbs and wind-blown clothing. Background defocus follows depth; no duplicate people.',
  FLASHBACK: 'Memory scene with delicate ink lines, wavy but separate panel boundaries and sparse regular black dots toward the edges; airy white centers, crisp marks and canonical lit facial bases.',
  UKIYOE: 'Woodblock-like bold black carved contours, flat black and white shapes, elegant elongated figures and patterned hatching integrated with the existing physical setting.',
  POP_ART: '顔/髪/服/小物/背景を極太の黒い輪郭、大胆な白黒のflat面、大粒で明瞭な規則的Ben-Day網点で印刷絵へ再構築。白肌明部は白、網点は許可された影/素材面のみ。Camera/Action・演技/表情・同一性/既定トーン・台詞/吹出配置を保持。',
  SKETCH: 'Loose energetic pen sketch with crisp black strokes and deliberate crosshatching separated by white gaps; retain recognizable faces, clear acting and clean lit skin.',
  NEON: 'Electric night atmosphere via white cutout light strips and crisp white rim highlights against controlled black masses and regular screen dots; wet reflections as hard ink/white shapes.',
  THICK_PAINT: 'Weighty sculptural brush-ink rendering: broad solid black brush shapes, decisive white highlights and dense controlled hatching in shadows. Keep light-skin lit planes unprinted.',
  PASTEL: 'Gentle airy mood, fine black lines, large white regions and sparse regular screen dots on background/shadows; light-skin lit planes remain white.',
  CEL: 'Bold animation-like black outlines and crisp solid black cel-shadow shapes with restrained regular screen dots; clear silhouettes and pure white light-skin lit planes.',
  DARK_ANIME: 'Tense low-key scene with deep solid blacks, narrow white rim highlights and controlled hatching; faces remain identifiable and light-skin lit planes stay white.',
  THIN_LINE: 'Ultra-fine precise black penwork for hair, facial features and fabric folds; delicate sparse hatching and regular dots only in shadows, with pure white light-skin lit planes.',
  HIGH_SATURATION: 'Translate explosive visual energy into maximum black/white graphic contrast, bold ink line-weight changes and alternating solid-black/white background shapes; preserve physical setting and readable faces.',
  SUMI_INK: 'Bold solid-black brush strokes and bounded ink splashes behind the cast, contrasted with crisp white shapes; preserve setting anchors and clean canonical lit facial bases.',
  MONOCHROME_ACCENT: 'Emphasize the key element by isolated solid black or pure white contrast against regular screened surroundings. The accent itself is also strictly black and white.',
  GOLDEN_HOUR: 'Low-angle sunset translated into long solid-black cast shadows and sharp white rim highlights; nostalgic atmosphere via sparse regular screen dots and delicate ink lines.',
});

export const MONOCHROME_QA_RULE = 'MONOCHROME REVIEW: the approved manuscript uses white paper, black ink and purpose-assigned Japanese screentone. Canonical dark skin, assigned materials and light-driven bounded shadows may occupy broad areas. Screen coverage alone is not a defect. A page-wide base tint or unsupported atmosphere veil over reserved white planes is a monochrome_rendering defect. Judge semantic regions, not an exact pixel-value count; natural edge antialiasing is allowed. It is not desaturated painted art; hatching is ink linework. Do not restore reference colors or reject intentional tone mapping as character_reference. Compare identity by hairstyle, glasses, design and stable tone assignments; facial construction follows the panel style unless reference-style locked. Hair that is black or among the darkest in the reference uses substantial solid black with only narrow white highlight/shine cutouts; a grey or screened dark-hair base is a monochrome_rendering defect. Light skin uses white base. Check form and cast shadows on visible anatomy: erased light-driven planes that flatten volume into flat bodies need review. Diffuse light or intentional flat stylization alone is not a defect; ambiguous shade is unverified. Do not reject light-driven screen or solid-black shadows for having area; judge their boundary and direction, not a tiny-shadow quota. Report merged eyes/nose/mouth or lost facial strokes when they obscure expression; preserve intentional stylization and use unverified for resizing ambiguity. Compare lit light-skin interiors with nearby white balloon interiors, away from ink edges: a broad light-grey base is a defect even without visible dots. Do not confuse bounded cast shadows or canonical dark-skin bases with this defect; uncertain edge/resizing shades are unverified. Canonically dark/tanned skin retains its uniform screen base in light, with black/hatching for shadow. Small light-driven highlights and reference-specific palm/sole differences are allowed when the base identity remains clear. Report broad white islands, conspicuous patchiness, face/body mismatch or cross-panel base changes that alter the assigned skin tone. Check tone at native scale inside each assigned mask. Report visibly clumped or doubled dots, moire or stray grain that materially obscures a form or white margin. Preserve the intentional marks of special panel media. Do not regenerate for a tiny highlight or ambiguous screen marks; use unverified for resized or unclear dot patterns. Report monochrome_rendering for visible color, flat grey washes/gradients, variable-density or stacked screens, screened/grey lit light skin, repeated default cheek tone without explicit blush/flush/red-cheek Action or canonical makeup, light walls, ceilings or light fabric, and a background-wide screen veil. Separate bounded shadows, the allowed small localized cheek exception, and assigned material midtones from reserved white light planes. Glow and depth never justify a screen veil or warm/cool tint. This is visual review, not a file bit-depth verification; use unverified for ambiguous marks.';
