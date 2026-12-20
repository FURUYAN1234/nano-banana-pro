import { VERTICAL_DIALOGUE_GEOMETRY } from '../../src/lib/bubble-text.js';
import { readFileSync } from 'node:fs';

// Exact inverse mappings from the reviewed pre-change commit. Never strip a
// unknown recipe or prompt line: an unlisted change must fail.
const selectionContracts = JSON.parse(readFileSync(new URL('../fixtures/selection-shared-contract-normalization.json', import.meta.url), 'utf8'));

// v7.4.2: the user permits hidden/overlaid footer credits. Invert only the
// reviewed compiler clauses so older art/actor hashes still detect any other
// change. Keep the frozen baselines and real prompt budgets unchanged.
const reviewedFooterPriority = 'WATERMARK ART PRIORITY: 下部注記のみ重なり/全隠れ/見切れ/判読不能可。可視文言保持。絵/台詞/題字/タチキリ優先、露出用縮小/白帯/修復禁止。';
const reviewedFooterLines = new Map([
  ["PANEL RENDERING MAP: 各PnのStyleが媒体を指定。コマ順保持。", "PANEL RENDERING MAP: each Pn's Style field assigns its medium; never reorder frames."],
  ['FOOTER ONLY: both intended credits once near page bottom; not on in-scene paper. WATERMARK ART PRIORITY applies.', 'FOOTER ONLY: both exact watermarks once outside panels; no watermark/credit inside panels or on in-scene paper.'],
  ['Watermarks horizontal. Apply WATERMARK ART PRIORITY.', 'Watermarks standard horizontal, fully inside the footer with visible safe margins. Keep left/right text separate; never touch, overlap or clip against the image edges.'],
  ['- Footer credits: horizontal; apply WATERMARK ART PRIORITY.', '- Keep every watermark glyph fully inside the footer, inset from the image edges. The text must be oriented horizontally (left-to-right).'],
]);
export const restoreFooterPolicyBefore742 = value => String(value).split('\n').flatMap(line => {
  if(line === reviewedFooterPriority) return [];
  if(reviewedFooterLines.has(line)) return [reviewedFooterLines.get(line)];
  const native = line.match(/^FOOTER ONLY: (Bottom-left EXACTLY .+\. Bottom-right EXACTLY .+\.) 横書き各1回、作中道具転載禁止。$/);
  return [native ? `FOOTER ONLY, below the last panel: 両クレジットを一度ずつ、小さな横書きで安全域内に全文読めるよう重なりなく配置。${native[1]} コマ内/道具上への転載禁止。` : line];
}).join('\n');

// v7.2.9 changes only the shared lettering policy. Keep the frozen actor-media
// snapshots useful by inverting these exact compiler clauses, not art recipes.
export const restoreRequiredStaging = value => String(value)
  .replace('\nコマ割り（必須・非印字）: 利用者が明示した枠の並び・大きさと、各PAGE FRAMEの位置関係を保持する。\n', '\n')
  .replace('\nコマ割り（必須・非印字）: 格子状のコマ割りは禁止。全段を水平な帯にそろえず、斜めの境界・段をまたぐ大コマ・差し込み・開放辺のうち、PAGE FRAMEで指定した形を絵に出す。コマの大小差や全幅コマだけで格子を崩した扱いにしない。各枠の位置、頂点、重なり、読順を保ち、別の段へ境界線を延長しない。\n', '\n')
  .replace('\nPANEL CUTS: 各コマを独立したカットとして撮影し、床・棚・壁・背景の透視線や効果線をそれぞれの枠の位置で止める。枠越えは元のCameraと身体の長さを保つ一続きの前景。別カットを先に描き、その空いた部分の手前に前景を重ね、輪郭の背後だけ枠と溝を隠す。接触指定がない枠越えでは受け側の顔・手・道具から間をあけ、接触に見える接線を避ける。指定のない接触・受け渡し・動作の続きは作らない。\n', '\n')
  .replace('\n撮影と動作（必須・非印字）: 左右・前後と高さは各Cameraの撮影位置を厳守。アオリ・フカンは見える下面・上面、広角・望遠は遠近の強調・圧縮、ダッチアングルは画面の傾きで描き分ける。モーションブラーは指定の動く輪郭に沿わせ、枠越えは指定部位が指定の辺を越えて受け側まで一続きに見えるよう描く。出力前に配置・撮影・動作を台本と照合する。\n', '\n');
export const restoreWritingPolicyBefore729 = value => restoreRequiredStaging(restoreFooterPolicyBefore742(value))
  .replace(/^(Create ONE complete Japanese manga page with EXACTLY [5-8] framed panels\.[^\n]*)コマ間は白溝で明瞭に分離し、外余白で代用しない。$/m, '$1Internal white gutters は明瞭に分離し、外余白で代用しない。')
  .replace('\nPHYSICAL READING PATH（非印字）:', '\nPHYSICAL READING PATH (not printed):')
  .replace(`${VERTICAL_DIALOGUE_GEOMETRY}\nPHYSICAL READING PATH (not printed):`, 'PHYSICAL READING PATH (not printed):')
  .replace(/^(PHYSICAL READING PATH \(not printed\): P1[^\n]*\. )各場面は指定枠へ。結末の台詞\/反応はP([5-8])。$/gm, '$1PAGE FRAME内の一場面をその位置に描く。FINAL ENDING is P$2; 結末の台詞/反応はそこに置く。')
  .replace(/^台詞IDは参照専用、印字\/重複発話禁止。source beat番号は配置指定でない。$/gm, '原文条件は対応枠直前に一度だけ記載。台詞トークンは正確なID参照で、印字/重複発話禁止。source beat番号は配置指定ではない。')
  .replaceAll(VERTICAL_DIALOGUE_GEOMETRY, 'DIALOGUE WRITING POLICY: prefer_vertical: upright top-to-bottom glyphs; columns right-to-left. Horizontal allowed if best for composition/readability.')
  .replaceAll('- Only Dialogue becomes white bubbles: prefer_vertical Japanese tategaki, verbatim character-by-character; fit vertical columns first and use horizontal only under DIALOGUE WRITING POLICY exceptions; no paraphrase, synonyms, softening, added/omitted words.', '- Only Dialogue becomes white bubbles: prefer_vertical Japanese tategaki, verbatim character-by-character; horizontal is allowed for composition/readability; no paraphrase, synonyms, softening, added/omitted words.');

// Reviewed 2026-10-16 additions, frozen independently of the production helper.
// Remove only these complete compiler lines, never a prefix or an unknown edit.
const reviewedActorMediumLines = new Set([
  'ACTOR MEDIUM GEKIGA: 顔は眉骨/眼窩→張り出す鼻→頬骨/顎の面から構築。個人の識別点を保ち、参照の目の大きさをこの骨格へ翻訳。dense fine multi-directional facial kakeami with visible line gaps が各面に沿う。穏やかな笑顔も同じ立体描法。加齢/怒りを足さない。 全可視人物に適用。Camera/Action・表情・切取りを保持、隠れた顔の露出や寄りへの変更禁止。',
  'ACTOR MEDIUM WATERCOLOR: 顔の頬/鼻・髪の束・服の量感を透明顔料の重なりで構築。肌と髪にも紙白、途切れた縁の色溜まり、目/口は少数の色線。セル塗り顔への質感上乗せにしない。 全可視人物に適用。Camera/Action・表情・切取りを保持、隠れた顔の露出や寄りへの変更禁止。',
  'ACTOR MEDIUM POP_ART: 顔の頬/鼻・髪・服を太い墨輪郭と不透明な印刷色面で構築。顔の影も間隔の明瞭なBen-Day網点で造形。目口の判読を保ち、人物の滑らかなセル陰影を印刷面へ置換。背景だけの網点では不可。 全可視人物に適用。Camera/Action・表情・切取りを保持、隠れた顔の露出や寄りへの変更禁止。',
  'ACTOR MEDIUM GEKIGA: 全人物の顔を劇画骨格で描く。',
  'ACTOR MEDIUM WATERCOLOR: 顔の頬/鼻・髪の束・服を疎な途切れ墨線と限定した網点の形で構築。白紙・指定肌ベース・判読できる目口を保持。灰色の紙下地や一様なセル顔を継承しない。',
  'ACTOR MEDIUM POP_ART: 顔の頬/鼻・髪・服を太い墨輪郭と白黒の印刷面で構築。指定肌ベースを守り、顔の影も間隔の明瞭なBen-Day網点。目口を明瞭に保ち、背景だけの網点では不可。',
]);
// Invert only the reviewed local construction + immediately following compiler
// roster. A different style, instruction, name or authored field remains visible.
export const restoreReviewedActorBindings = value => {
  const oldSuffix = ' 全可視人物に適用。Camera/Action・表情・切取りを保持、隠れた顔の露出や寄りへの変更禁止。';
  const colorLines = [...reviewedActorMediumLines].filter(line => line.endsWith(oldSuffix));
  let style = '', reviewed = false;
  return restoreWritingPolicyBefore729(value).split('\n').map((line, index, lines) => {
    if (/^(?:## Panel \d+|\[PAGE FRAME P\d+ \|)/.test(line)) { style = ''; reviewed = false; }
    const scope = line.match(/^(?:PANEL STYLE LOCK: |FRAME MEDIUM P\d+ — )(POP_ART|WATERCOLOR|GEKIGA)(?:;|:)/);
    if (scope) { style = scope[1]; reviewed = false; }
    const oldLine = colorLines.find(candidate => candidate.startsWith(`ACTOR MEDIUM ${style}: `));
    if (oldLine && line === oldLine.replace(`ACTOR MEDIUM ${style}:`, 'ACTOR MEDIUM:').slice(0, -oldSuffix.length)) {
      reviewed = true;
      return oldLine;
    }
    if (reviewed && /^(?:CAST LIMIT: required cast |CRITICAL CAST PLACEMENT: Include )/.test(lines[index - 1] || '')) {
      const roster = `\\[[^\\]\\n]+\\]=${style}(?:, \\[[^\\]\\n]+\\]=${style})*`;
      const compact = new RegExp(`^CAST COUNT: ${roster} each EXACTLY ONCE(?:; no named-character duplicates)?\\.$`);
      const full = new RegExp(`^ANTI-CLONE REMINDER: ${roster} — each appears EXACTLY ONCE\\. If a character is mentioned in both the placement rule AND the visual action, they are the SAME person — do NOT draw a second copy\\.$`);
      if (compact.test(line) || full.test(line)) return line.replaceAll(`]=${style}`, ']');
    }
    return line;
  }).join('\n');
};

export const restoreReviewedActorMedium = value => restoreReviewedActorBindings(value).split('\n')
  .filter(line => !reviewedActorMediumLines.has(line)).join('\n');

// Existing compaction can omit this global-rule reminder. These two exact
// normalized recipes are the only newly reached variants; old hashes stay fixed.
const reviewedCompactMonoRecipes = new Set([
  'MONOCHROME PANEL STYLE LOCK: CHIBI_GAG; Super-deformed chibi anatomy: normally 2-3 heads tall, unless explicit proportions override. Enlarge the skull; compress torso and jointed limbs, not merely eyes. Preserve Camera/Action, body acting, individual gaze/reactions, hair/glasses. Project this redesigned body into the same shot, not a zoom or lineup. Black accents on white.',
  'MONOCHROME PANEL STYLE LOCK: WATERCOLOR; Painterly softness through sparse broken ink contours and open white paper. Screen only inside assigned material/shadow masks; never wash or dots over lit light skin.',
]);
export const restoreReviewedMonoStyleReminder = value => String(value).split('\n')
  .map(line => reviewedCompactMonoRecipes.has(line)
    ? `${line} Preserve script/Camera/Action, cast, glasses and wardrobe tone assignments.` : line).join('\n');

export const restoreActionProjectionBefore737 = value => String(value).replace(/^SHOT P\d+(?:\/P\d+)* ONLY: 投影後に見えない眉・目・口は描き足さない。感情は見える後頭部\/肩\/重心で表し、吹き出しは話者の頭側へ向けて口を露出させない。表情集・媒体の顔指示より、この可視範囲を優先\.\n/gm, '').replace(/^(SHOT (?:EXECUTION:|P\d+(?:\/P\d+)* ONLY:) [^\n]*)$/gm, line => line
  .replace('SHOT EXECUTION: 投影後に見えない眉・目・口は描き足さない。感情は見える後頭部/肩/重心で表し、吹き出しは話者の頭側へ向けて口を露出させない。表情集・媒体の顔指示より、この可視範囲を優先; ', 'SHOT EXECUTION: ')
  .replace('; 投影後に見えない眉・目・口は描き足さない。感情は見える後頭部/肩/重心で表し、吹き出しは話者の頭側へ向けて口を露出させない。表情集・媒体の顔指示より、この可視範囲を優先', '')
  .replace('; 望遠でも指定の俯角を保持。頭頂・肩上面・床を上から同じ角度で見る。圧縮するのは奥行きで、高さを水平へ戻さない。低い姿勢にCameraを下げない', ''));

export const restoreReviewedShotExecution = value => {
  let result = restoreActionProjectionBefore737(value);
  // Invert only reviewed generated clauses and their exact panel scope.
  // Unknown shared rules and authored text must still fail the old style hashes.
  const order = '人物/注視先を配置→指定の体/首/顔向き・首傾げ・表情保持、可視の瞳を指定先へ（対象未指定/閉眼/明示の読者目線は保持）→独立Cameraで立体投影→画風';
  const conditionalOrder = '人物/注視先を配置→指定の体/首/顔向き・首傾げ・表情保持、注視先明示かつ顔向き未指定なら対象に応じた自然な頭向きを補う（明示の横目/目だけの移動/顔上げ/背面を優先、顔/対象の遮蔽保持）、可視瞳を指定先へ（対象未指定/閉眼/明示の読者目線保持）→独立Cameraで立体投影→画風';
  const naturalRear = '後方は基準対象に対して保持。人物の指定向きを保持し、見える正面/側面/背面はCamera/Actionの位置関係から投影。場所/道具の向きで全員を回さない。距離/切取り保持、肩越し接写を強制しない';
  const projectionOrder = conditionalOrder + '; 投影後に見えない眉・目・口は描き足さない。感情は見える後頭部/肩/重心で表し、吹き出しは話者の頭側へ向けて口を露出させない。表情集・媒体の顔指示より、この可視範囲を優先';
  const previousRear = '後方は基準対象に対して保持。背面指定の人物だけ背面を描く。場所/道具の向きで全員を回さない。距離/切取り保持、肩越し接写を強制しない';
  // Exact inverse at compiler-owned shot boundaries only. An altered exception,
  // unknown clause, or the same words inside authored Action must stay visible.
  result = result.replace(/^(## Panel \d+\nCamera:[^\n]*\n)(SHOT EXECUTION: [^\n]*)$/gm,
    (_line, prefix, shot) => prefix + shot
      .replace(`SHOT EXECUTION: ${projectionOrder}; `, `SHOT EXECUTION: ${order}; `)
      .replace(`SHOT EXECUTION: ${conditionalOrder}; `, `SHOT EXECUTION: ${order}; `)
      .replace(`rear view: ${naturalRear}`, `rear view: ${previousRear}`)
      .replace('ロール: 場面の鉛直/水平を光軸回りに投影。机の遠近線だけで代用せず透視収束保持。指定角を弱めず強めない',
        'tilt scene axes, not only faces')
      .replace('指定角を弱めず強めない', 'pitch strength follows script, never force steep overhead'));
  const high = 'look down from the scripted higher viewpoint, not eye-level: head/shoulder tops, shortened torsos, upper prop faces, floor/table planes as visible';
  const shared = [];
  result = result.replace(/^SHOT (P\d+(?:\/P\d+)*) ONLY: (.+)\.\n/gm, (line, panels, cue) => {
    if (cue === conditionalOrder || cue === projectionOrder) cue = order;
    if (![order, high].includes(cue)) return line;
    shared.push({panels:panels.split('/'),cue});return '';
  });
  result = result.replace(/^(## Panel (\d+)\nCamera:[^\n]*\n)(SHOT EXECUTION: [^\n]*)$/gm, (_line, prefix, number, shot) => {
    const rules=shared.filter(rule=>rule.panels.includes(`P${number}`));
    if(rules.some(rule=>rule.cue===high)) shot=shot.replace('actors and setting share downward projection',`${high}; actors and setting share downward projection`);
    if(rules.some(rule=>rule.cue===order)) shot=shot.replace('SHOT EXECUTION: ',`SHOT EXECUTION: ${order}; `);
    return prefix+shot;
  });
  return result;
};

// Invert only the two reviewed CHIBI drawing recipes at their compiler-owned
// style boundary. Unknown additions and authored Camera/Action remain visible.
const reviewedChibiColor = '色は不透明な塗りで鮮明に置き、淡い水彩下地を継承しない。明示された淡色指定は優先。';
const reviewedChibiRecipes = new Map([
  [`Style: THIS PANEL ONLY: 大きな頭・短い胴・関節ある手足へ再構成した表情豊かなちび。通常体の目だけを拡大しない。Camera/Action・身体演技・視線・表情・髪/眼鏡を保ち、誇張と透視を両立。通常頭身への戻しや可愛さ目的のズーム禁止。適用Outfit優先、未指定は継続/参照服。服種/色/重ね着はちび化で変えず、明示の着替えは反映。服の描法・しわは画風と動作に従う。 ${reviewedChibiColor}`,
    `Style: In THIS PANEL ONLY, redraw the actors as expressive chibi: enlarged heads above shortened torsos and jointed limbs, not just bigger eyes on normal bodies. Preserve Camera/Action, body acting, gaze, facial reactions, hair and glasses. Adapt deformation to keep acting and perspective readable; never replace chibi with unchanged anime or zoom for cuteness. ${reviewedChibiColor}`],
  [`Style: 大頭・短い胴・関節ある手足の表情豊かなちびへ再構成。通常アニメのまま不可。Camera/Action・演技/視線/髪/眼鏡と透視を保持、可愛さ目的のズーム禁止。適用Outfit優先、未指定は継続/参照服。服種/色/重ね着をちび化で変えず明示着替えは反映。服の描法/しわは画風/動作に従う。 ${reviewedChibiColor}`,
    `Style: Redraw enlarged heads, shortened torsos and jointed limbs as expressive chibi, not unchanged anime. Keep Camera/Action, acting/gaze/hair/glasses; readable perspective, no zoom for cuteness. ${reviewedChibiColor}`],
]);
export const restoreReviewedChibiWardrobe = value => String(value).replace(
  /^(PANEL STYLE LOCK: CHIBI_GAG;[^\n]*\n)(Style: [^\n]*)$/gm,
  (line, prefix, recipe) => reviewedChibiRecipes.has(recipe) ? prefix + reviewedChibiRecipes.get(recipe) : line);

// Reverse only the approved NORMAL recipe, leaving all other color bytes in
// the frozen isolation checks. Keep these strings independent of production.
const reviewedNormalColorInk = '通常のカラーコマは強いGペンタッチ。筆圧で手前の輪郭と重なりを太く、顔・髪・指先の線は細く鋭く抜く。墨の黒ベタを接触・落ち影に効かせ、固有色・顔立ち・衣装・演技を保つ。台本やコマの明示画風を優先し、全線を均一に太くしない。';
const reviewedNormalColorRecipe = `${reviewedNormalColorInk} ${reviewedChibiColor}`;

export const restoreReviewedNormalColor = value => String(value).split('\n').map(line =>
  line === `NORMAL PANEL RENDERING: ${reviewedNormalColorRecipe}`
    ? `NORMAL PANEL RENDERING: Chic cinematic full-color TV anime style; polished Japanese animation finish. ${reviewedChibiColor}`
    : line).join('\n');

export const restoreReviewedNativeNormalColor = (value, {hasCharacterReferences = true} = {}) => String(value).split('\n').map(line => {
  if(line === '以下は参照人物の観察データ。重み付き語も全コマ共通の描画命令ではない。年齢・肌・髪・眼鏡・顔の識別点・左右差を保持。描線は各FRAME MEDIUMとACTOR MEDIUMに従い、脚本で明示された身体特徴と表情は保持。') {
    return '以下は参照人物の観察データ。重み付き語も全コマ共通の描画命令ではない。年齢・肌・髪・眼鏡・顔の識別点・左右差を保持。資料の描法と様式的な目対顔/頭対体比はNORMALで採用し、特殊媒体では各FRAME MEDIUMとACTOR MEDIUMで描き直す。脚本で明示された身体特徴と表情は保持。';
  }
  const medium = line.match(/^(FRAME MEDIUM P\d+ — NORMAL: )(.+?)( ALL ACTORS\.| Every visible actor in this frame: 脇役も同じ媒体で描き、見える顔を全て再構築。主役だけでは不可。同一性\/感情\/視線\/脚本上の見え方を保持。)$/);
  if (medium?.[2] !== reviewedNormalColorRecipe) return line;
  const original = hasCharacterReferences
    ? 'Use the established source/reference character drawing style throughout faces, clothing, props and setting. Preserve the usual eye geometry and clean contours; do not inherit another frame’s special medium or hatch treatment.'
    : `NORMAL PANEL RENDERING: Chic cinematic full-color TV anime style; polished Japanese animation finish. ${reviewedChibiColor}`;
  return medium[1] + original + medium[3];
}).join('\n');

// Invert only the reviewed fold lines inside an identified compiler output.
// Author text, unknown suffixes and unsupported wording remain byte-visible.
export const restoreReviewedFoldRendering = value => {
  const text = String(value);
  const reference = /^REFERENCE-SHEET STYLE QA LOCK:$/m.test(text);
  const gemini = /^GEMINI STABILITY \/ QUALITY LOCK:$/m.test(text);
  const fixed = 'Keep reference fold/shadow treatment; no new method.';
  const color = 'FOLD PRIORITY: 2-4 triangular overlap/pinch shadows in panel medium; hard cel edges NORMAL/unmarked only; no geometric patterns.';
  const legacyQuality = '- Add clothing-fold shadows only where fabric overlaps, pinches, or intersects: use clean, localized cel-shaded shadow planes, never random geometric patterns or texture noise.';
  const legacyAssist = 'for full-color clothing only, render overlapping, pinched, and intersecting fabric folds with a few crisp wedge-shaped triangular cel-shaded shadow planes. Make a distinct small dark triangular fill at each selected crease junction, not merely a soft fold gradient. Use them as form shadows, not printed patterns or random geometric marks; preserve the outfit, material, and scene lighting.';
  const legacyPriority = 'When a panel shows folded clothing, render 2-4 distinct small dark triangular shadow fills at visible crease junctions. Use hard cel-shaded edges, especially on light shirts, blouses, jackets, and sleeves. These are localized form shadows only: never scatter triangles across smooth fabric or turn them into a print/pattern.';
  const mappings = gemini ? new Map(reference ? [
    [`- ${fixed}`, legacyQuality],
    [`- CLOTHING FOLD SHADOW ASSIST: ${fixed}`, "- CLOTHING FOLD SHADOW ASSIST: follow the character sheet's existing fold-line and shadow treatment; do not impose a different cel-shading, ink or painting method."],
    [`PANEL-BY-PANEL CLOTHING FOLD PRIORITY: ${fixed}`, "PANEL-BY-PANEL CLOTHING FOLD PRIORITY: Follow the character sheet's existing fold-line and shadow treatment in every panel; do not introduce a new rendering method."],
  ] : [
    [`- ${color}`, legacyQuality],
    ['- CLOTHING FOLD SHADOW ASSIST: Follow panel medium and FOLD PRIORITY below.', `- CLOTHING FOLD SHADOW ASSIST: ${legacyAssist}`],
    [`PANEL-BY-PANEL CLOTHING FOLD PRIORITY: ${color}`, `PANEL-BY-PANEL CLOTHING FOLD PRIORITY: ${legacyPriority}`],
  ]) : new Map(reference ? [
    [`- FOLD SHADOWS: ${fixed}`, '- FOLD SHADOWS: crisp triangular overlap shadows; no geometric patterns.'],
    [`FOLD PRIORITY: ${fixed}`, /^CHARACTER QA: (?:identity\/wardrobe\/ink\/tone|preserve identity\/wardrobe)\.$/m.test(text)
      ? 'FOLD PRIORITY: 2-4 dark triangular crease shadows at overlap/pinch only.' : 'FOLD PRIORITY: 2-4 dark triangular crease shadows.'],
  ] : []);
  return text.split('\n').map(line => mappings.get(line) ?? line).join('\n');
};

export const restorePreSelectionContracts = (value, context = {}) => {
  let result = restoreReviewedFoldRendering(restoreReviewedChibiWardrobe(restoreReviewedShotExecution(restoreReviewedActorMedium(restorePanelEdgePolicyBefore820(restoreReviewedNormalColor(value))))));
  const compact = result.includes('TYPE: title ');
  for (const contract of selectionContracts.entries) {
    if (contract.providerFamily && contract.providerFamily !== context.providerFamily) continue;
    if (contract.colorMode && contract.colorMode !== context.colorMode) continue;
    result = result.replaceAll(contract.current, compact ? contract.compactPrevious ?? contract.previous : contract.previous);
  }
  result = result
    .replaceAll('look down from the scripted higher viewpoint, not eye-level: head/shoulder tops, shortened torsos, upper prop faces, floor/table planes as visible', 'look down from physically above heads, not eye-level: head/shoulder tops, short torsos, upper prop faces, floor/table planes')
    .replaceAll('; pitch strength follows script, never force steep overhead', '')
    .replaceAll('natural occlusion allowed; keep Camera/cast, never expose hidden limbs', 'hips/knees/feet unobscured')
    .replaceAll('Story-critical reactions/required props/lettering stay sharp; other props follow depth.', 'Story-critical reactions/visible props/lettering stay sharp.')
    .replace(/^CAST LIMIT: required cast ([^\n]+?)(?:; focus follows Camera\/Action)?\.$/gm, 'CAST LIMIT: focus $1.')
    .replace(/^CRITICAL CAST PLACEMENT: Include ([^\n]+?); optical focus follows Camera\/Action, not cast count\.$/gm, 'CRITICAL CAST PLACEMENT: Ensure $1 are the main focus.')
    .replaceAll('IDENTITY CONTINUITY: same hair/wardrobe/glasses/identity anchors; expressions and panel drawing styles may vary.', 'IDENTITY CONTINUITY: keep each character recognizable through hairstyle, wardrobe, glasses and other identity anchors; facial expression and drawing style may vary with the scene without creating a new person.');
  if (compact && !result.includes('BODY ACTING BASELINE:')) {
    result = result.replace(/^EXPRESSIVE DIRECTION:/m, 'BODY ACTING BASELINE: allow pointing/reaching/impact/full-body exaggeration; vary silhouette; action phase/support/contact.\nEXPRESSIVE DIRECTION:');
  }
  if (compact && !result.includes('KEY PROP / OBJECT CONSISTENCY:')) {
    result = result.replace(/^- Only Dialogue becomes white bubbles:/m, 'KEY PROP / OBJECT CONSISTENCY:\n- Props: preserve identity; scripted state/holder changes only.\n- Only Dialogue becomes white bubbles:');
  }
  return result;
};

// These older snapshots freeze art-style isolation. The user has since changed
// the shared writing policy and required physical-cast allocation. Normalize ONLY
// those accepted shared contracts; all other prompt bytes remain frozen.
export const restorePrePolicyContracts = value => restoreFooterPolicyBefore742(restorePanelEdgePolicyBefore820(value))
  // Exact inverse of the separately tested rear-anchor correction. Preserve the
  // media-isolation baseline; unknown cue or authored-content changes still fail.
  .replaceAll('rear view: 後方は基準対象に対して保持。背面指定の人物だけ背面を描く。場所/道具の向きで全員を回さない。距離/切取り保持、肩越し接写を強制しない', 'show back planes of the scripted subject; preserve crop/distance, no forced close OTS')
  .replaceAll('PROMPT PRIORITY: cast/count/identity/glasses/wardrobe, exact script/Camera/panel medium/layout. 人数のため顔出し/横並び/画風・投影変更不可。', 'PROMPT PRIORITY: protect cast/count/identity/glasses, wardrobe, exact script, Camera geometry, layout/style/medium.')
  .replaceAll(VERTICAL_DIALOGUE_GEOMETRY, 'Upright glyphs top-to-bottom; columns right-to-left. No horizontal/rotated rows, including single-balloon shouts.')
  .replaceAll('DIALOGUE WRITING POLICY: prefer_vertical: upright top-to-bottom glyphs; columns right-to-left. Horizontal allowed if best for composition/readability.', 'Upright glyphs top-to-bottom; columns right-to-left. No horizontal/rotated rows, including single-balloon shouts.')
  .replaceAll('- Prefer vertical Japanese tategaki in regular manga Mincho: slender black strokes on white, clear counters and readable spacing.', '- Render every Japanese dialogue bubble in vertical Japanese tategaki using regular-weight Japanese manga Mincho-style type: slender, even strokes, clear counters, tight but readable vertical spacing, and black text on a white bubble.')
  .replaceAll('- Only Dialogue becomes white bubbles: prefer_vertical Japanese tategaki, verbatim character-by-character; fit vertical columns first and use horizontal only under DIALOGUE WRITING POLICY exceptions; no paraphrase, synonyms, softening, added/omitted words.', '- Only Dialogue becomes white bubbles: vertical Japanese tategaki, verbatim character-by-character; no paraphrase, synonyms, softening, added/omitted words, or horizontal text.')
  .replaceAll('- Only Dialogue becomes white bubbles: prefer_vertical Japanese tategaki, verbatim character-by-character; horizontal is allowed for composition/readability; no paraphrase, synonyms, softening, added/omitted words.', '- Only Dialogue becomes white bubbles: vertical Japanese tategaki, verbatim character-by-character; no paraphrase, synonyms, softening, added/omitted words, or horizontal text.')
  .replaceAll('- Only Dialogue becomes white bubbles: verbatim・言換/軟化/追加/省略禁止。TYPE準拠。', '- Only Dialogue becomes white bubbles: vertical Japanese tategaki, verbatim; no paraphrase/synonyms/softening/addition/omission/horizontal text.')
  .replaceAll('CAST INSTANCE LOCK: 各人物は背景も実体1人。紙/画面の像で代替不可。\n', '')
  .replaceAll('below all faces (crouched/chibi too); look up: chin/jaw/prop undersides, forehead recedes, low horizon, upward convergence. Face/body/setting share projection, no frontal face on tilted BG; keep scripted height/pitch/proportions', 'low camera below faces including crouched/chibi; look up: chin/jaw undersides, prop undersides from below; forehead recedes, horizon below faces, upward convergence; facial planes, body and setting share projection, not frontal faces on a tilted background; preserve scripted height/pitch/proportions')
  .replaceAll('CAST INSTANCE LOCK: allocate each named actor one physical body silhouette at scripted depth, including background actors. Every Camera/Action/dialogue/reaction mention updates that same physical body; never clone, omit a required actor, or substitute a depicted replica. Preserve scripted crops, hidden faces and expressive depth.', 'CAST INSTANCE LOCK: allocate each named actor one body silhouette (a full-size physical actor), in one depth position, one time in this panel. Every Camera/Action/dialogue/reaction mention updates that same physical body; never create another full-size body from a repeated mention, even across foreground/background or panel-edge occlusion.');

// v7.5.6: invert only the reviewed compiler focus clauses for older isolation
// snapshots. Actual focus, cameras, media and budgets have separate regressions.
const focus756 = JSON.parse(readFileSync(new URL('../fixtures/focus-756-normalization.json', import.meta.url), 'utf8'));
export const restoreFocusBefore756 = (value, { hierarchy = true } = {}) => String(value).split('\n').map(line => {
  for (const { scope, current, previous } of focus756) {
    if (!hierarchy && current.startsWith('FOCUS PLAN:')) continue;
    if (new RegExp(scope).test(line)) line = line.replace(current, previous);
  }
  return line;
}).join('\n');

// Local hand-ink experiment: exact inverse of its bounded compiler-only delta.
// Frozen historical hashes still reject any other camera, style, actor or source change.
const handInkContracts = JSON.parse(readFileSync(new URL('../fixtures/hand-ink-normalization.json', import.meta.url), 'utf8'));
// Invert only the reviewed cross-panel grip clauses on compiler-owned lines.
// The frozen art hashes and the length of the actual API prompt are still checked.
const gripChanges = JSON.parse(readFileSync(new URL('../fixtures/cross-panel-grip-normalization.json', import.meta.url), 'utf8'));
const restoreGripBefore831 = value => String(value).split('\n').map(line => {
  if (!/^(?:HAND \/ PROP KINEMATICS LOCK:|LIMB OWNERSHIP CHECK|PAGE FOREGROUND F\d+:|(?:REQUIRED BREAKOUT: )?Intentional border breakout:)/.test(line)) return line;
  return gripChanges.reduce((text, [current, previous]) => text.replace(current, previous), line);
}).join('\n');
// v8.0.4: neutral body counts replace human-only nouns with equal-length text.
// Preserve every numeric count, actor name and other instruction in old art
// snapshots; only these five reviewed output clauses have an inverse mapping.
export function restoreCastCountWordingBefore804(value) {
  return value.replace(/NO OTHER ACTORS: exactly (\d+) bodies\./g,'NO OTHER HUMANS: exactly $1 people.')
    .replace(/TOTAL (\d+) bodies; no others\./g,'TOTAL $1 people; no others.')
    .replace(/PHYSICAL TOTAL (\d+) full-size bodies; no other full-size actors\./g,'PHYSICAL TOTAL $1 full-size people; no other full-size humans.')
    .replace(/ABSOLUTELY NO OTHER ACTORS ALLOWED\./g,'ABSOLUTELY NO OTHER HUMANS ALLOWED.')
    .replace(/Total EXACTLY (\d+) distinct cast bodies\./g,'Total EXACTLY $1 distinct individuals.');
}
export const restoreHandInkBeforeLocal = value => handInkContracts.mappings.reduce(
  (text, [current, previous]) => text.replaceAll(current, previous),
  restoreCastCountWordingBefore804(restoreGripBefore831(value)).replaceAll(handInkContracts.cue + ' ', ''));

export const restorePanelEdgePolicyBefore820 = value => restoreGripBefore831(value)
  .replaceAll('the frame line and gutter both stop where the continuous silhouette overlaps them, including limbs, clothing, face and hair, and resume only beyond it. Never draw a border through that silhouette, sever it, duplicate an outside fragment, or shift the inside and outside segments. Preserve authored crossings by adjusting nearby open space. An optional crossing may be omitted if it would obscure the story.', 'the border line stops behind the complete head/hair silhouette and resumes after it. Never run a border through the face or hair, sever the silhouette, duplicate an outside fragment, or shift the inside and outside segments. If a clean breakthrough cannot be rendered, keep the complete silhouette inside the panel.')
  .replaceAll('EDGE breakout: uncut body/clothes; gutter/line behind.', 'EDGE breakout: line behind hair; uncut/aligned.')
  .replaceAll('枠線と溝は腕・脚・衣装・顔・髪を含む越境シルエットの後ろで止まり、輪郭の外で再開。身体や衣装を枠線で貫く', '枠線は頭/髪の全輪郭の後ろで止まり、その後に再開。顔/髪を枠線で貫く')
  .replaceAll('腕/脚/衣装/頭を含む越境輪郭の後ろで枠/溝を止め、輪郭の外で再開。身体の切断/複製', '輪郭後ろで枠/溝を止め再開。頭の切断/複製');
