import { ACTION_STAGING_DIRECTION, EXPERIMENTAL_VISUAL_EFFECTS, READING_FLOW_DIRECTION } from './experimental-manga.js';
import { assertImagePromptBudget, normalizeImagePromptForMultipart, OPENAI_IMAGE_PROMPT_MAX_CHARS } from './image-prompt-budget.js';
import { isMonochromePrompt, MONOCHROME_FOCAL_READABILITY, MONOCHROME_INK_ECONOMY, MONOCHROME_RENDERING_LOCK, MONOCHROME_RENDERING_LOCK_COMPACT } from './manga-render-mode.js';
import { OPENAI_MONOCHROME_REFERENCE_FINISH, usesOpenAIImageMultipart } from './openai-image-references.js';
import { describeOpenAIFrameSlants, stripTransportRedundancy } from './openai-manga-page-compaction.js';
import { WARDROBE_COMPONENT_LOCK, WARDROBE_COMPONENT_LOCK_COMPACT } from './shared-image-quality.js';

// Start compacting before the observed rejection. This is a local target,
// not an additional provider limit. Keep any text we cannot safely compact.
const TRANSPORT_COMPACTION_TARGET_BYTES = 15000;
const TRANSPORT_COMPACTION_TARGET_CHARS = 8000;
const utf8 = new TextEncoder();

const compactManuscriptLock = `[ MONOCHROME THREE-TONE MANUSCRIPT LOCK ]
白紙#FFFFFF・墨#000000・割当網点。先に筆圧と入り抜きの墨線、次に最暗ベタ、最後に素材/影の単層網。灰色塗り、原色、もや、全体膜なし。白肌・壁・明るい服の明部と吹出は紙白。褐色肌は明部も固有の均一網を保持し広い白抜き・色戻し禁止。髪の最暗部は黒ベタに狭い白光。目蓋・瞳・鼻・口と手の線は細く分離、頬網は明示赤面/化粧のみ。光源に沿う影、局所ブラーの墨と白抜き、狭い光点は可。遠景は線を間引き、網点膜を足さない。媒体ごとに描き分け、劇画の彫りとカケアミは残す。参照の色境界は墨/白/網へ、同一性と衣装・全身演技・奥行・撮影・台詞は保持。縦長吹出と縦書き優先、文字中の色名は原文通り。指示非印字。`;

const compactEffects = {
  motion_trail:'MOTION TRAIL: 動線と局所残像だけ。静止位置を一つに保ち、人物・四肢・小物を複製しない。',
  hero_scale:'HERO SCALE: 配分された枠に決めの動作・表情を大きく。近遠の大小差を効かせ、Camera・必要な接点・文字を保つ。',
  diagonal_frame:'DIAGONAL FRAME: 指定枠の斜辺と白溝・読順を維持し、絵の傾きはCameraの演出に従う。',
};

const shotCues = new Map([
  ['人物/注視先を配置→指定の体/首/顔向き・首傾げ・表情保持、注視先明示かつ顔向き未指定なら対象に応じた自然な頭向きを補う（明示の横目/目だけの移動/顔上げ/背面を優先、顔/対象の遮蔽保持）、可視瞳を指定先へ（対象未指定/閉眼/明示の読者目線保持）→独立Cameraで立体投影→画風', '人物/注視先→体・首向きと表情→可視瞳→独立Camera投影→画風。明示の視線・閉眼/遮蔽優先'],
  ['投影後に見えない眉・目・口は描き足さない。感情は見える後頭部/肩/重心で表し、吹き出しは話者の頭側へ向けて口を露出させない。表情集・媒体の顔指示より、この可視範囲を優先', '非可視の目鼻口は描かない。後頭/肩/重心で演技、吹出の尾は頭側。可視範囲優先'],
  ['指定高から頭/肩の上面・胴の短縮・道具上面/床/卓面を可視範囲で投影。人物/場は同じ俯角、背景省略時も維持。', '同じ指定俯角で頭/肩/道具の上面と胴の短縮。背景省略時も投影保持。'],
  ['座位/ちびの顔より下。見上げて顎/道具下面、後退する額、顔より低い地平線と上方収束。顔/体/場を同じ仰角にし、背景だけ傾けない。指定高/角度/体格を保持', '座位/ちびの顔より下。指定仰角で顎/道具下面、低い地平線と上方収束。顔/体/場を同じ投影'],
  ['指定側、体の近遠面/場の縁/床の奥行を保持。平坦な正面整列は禁止', '指定側から体の近遠面/床の奥行、正面整列禁止'],
  ['遠い撮影位置+長焦点で奥行圧縮。背景は相対的に大きく近く、近遠面は似た尺度で重なり、奥行線の収束は弱い。ぼかしだけは不可', '遠位置・長焦点で奥行圧縮、背景近く大きく、近遠は同寸に重なり弱収束。ぼかしだけ不可'],
  ['望遠でも指定の俯角を保持。頭頂・肩上面・床を上から同じ角度で見る。圧縮するのは奥行きで、高さを水平へ戻さない。低い姿勢にCameraを下げない', '望遠でも同じ俯角で頭頂・肩上・床。奥行だけ圧縮し、Cameraを水平/低所へ戻さない'],
]);

const compactShot = line => [...shotCues].reduce((text,[cue,short])=>text.replace(cue,short),line);

const [readingBeforeCamera, readingAfterCamera] = READING_FLOW_DIRECTION.split('{cameraRule}');
const compactLines = new Map([
  [WARDROBE_COMPONENT_LOCK, WARDROBE_COMPONENT_LOCK_COMPACT],
  ['[MANGA BACKGROUND: AUTO] Choose scenery density separately in each panel after reading the whole sequence. Use as much finished perspective, setting and depth as the story needs for place, movement, contact, required text, clues or reveals. Dialogue, reaction and pauses can use open paper, tone or graphic shapes without a literal set when those cues are unnecessary. Honour explicit script directions first. Preserve cast, actor rendering, lighting, action, props, camera and all required lettering. Do not print these directions.',
    '[MANGA BACKGROUND: AUTO] コマごとに密度を選ぶ。場所・遠近・光・接触・伏線・文字が必要な場面は描き込み、会話/反応/間は必要に応じ無地/網/図形。明示背景・Camera・演技・人物描法優先。非印字。'],
  ['コマ割り（必須・非印字）: 格子状のコマ割りは禁止。全段を水平な帯にそろえず、斜めの境界・段をまたぐ大コマ・差し込み・開放辺のうち、PAGE FRAMEで指定した形を絵に出す。コマの大小差や全幅コマだけで格子を崩した扱いにしない。各枠の位置、頂点、重なり、読順を保ち、別の段へ境界線を延長しない。',
    'コマ割り（必須・非印字）: 格子禁止。指定の斜辺・段またぎ・差し込み・開放辺を描く。大小差/全幅のみでは不可。コマの位置/頂点/重なり/読順を保ち、境界を別段へ延長しない。'],
  ['撮影と動作（必須・非印字）: 左右・前後と高さは各Cameraの撮影位置を厳守。アオリ・フカンは見える下面・上面、広角・望遠は遠近の強調・圧縮、ダッチアングルは画面の傾きで描き分ける。モーションブラーは指定の動く輪郭に沿わせ、枠越えは指定部位が指定の辺を越えて受け側まで一続きに見えるよう描く。出力前に配置・撮影・動作を台本と照合する。',
    '撮影と動作（必須・非印字）: Cameraの左右/前後/高さを厳守。アオリ・フカン=下面・上面、広角/望遠=遠近強調/圧縮、ダッチ=光軸回り。指定の動く輪郭だけにブラー。指定部位は指定辺から受入枠まで一続きに越境。台本と照合。'],
  ['PANEL CUTS: 各コマを独立したカットとして撮影し、床・棚・壁・背景の透視線や効果線をそれぞれの枠の位置で止める。枠越えは元のCameraと身体の長さを保つ一続きの前景。別カットを先に描き、その空いた部分の手前に前景を重ね、輪郭の背後だけ枠と溝を隠す。接触指定がない枠越えでは受け側の顔・手・道具から間をあけ、接触に見える接線を避ける。指定のない接触・受け渡し・動作の続きは作らない。',
    'PANEL CUTS: 各枠は別カット。背景透視・効果線は各枠で止める。越境は元Camera・身体寸法のまま、受け側の空間に重ね輪郭の背後だけ枠/溝を隠す。必要な顔/手/道具を避け、指定のない接触・受け渡し・動作の続きは禁止。'],
  [ACTION_STAGING_DIRECTION, 'ACTION STAGING: Camera/レンズ固定。表情と身振りを主役に自然な比率と短縮。誇張は表情と動作が主役の範囲まで。手前の拳・膝は本人の頭幅程度まで、腰・太ももの大写しを避ける。高速の山場は姿勢・軌道で、接点まで一続きに。指定の効果線/残像/描き文字は動線に沿わせ、分身なし。主役・接点に描き込み、静止と動きを対比。'],
  [MONOCHROME_FOCAL_READABILITY, 'FOCAL READABILITY: Camera・頭向・可視範囲固定。後姿は頭/肩/重心。媒体別に輪郭の太細と顔/手の細線・白抜き、接触/道具/文字は鮮明。同じ奥行は同じ焦点。非焦点を抑え、場の遠近・光・斜線・視線・眼鏡・余白を保つ。発光なし。'],
  ['場面内の隣接/前後/向かい/席位置を移動/転換の根拠なく入替えない。画面左右の固定ではない。俯瞰/アオリ/切返し/アップ/望遠の奥行圧縮/寄引き/遮蔽と自然な移動を許容。登場指定を守り、全員を毎回横一列にしない。',
    '隣接/席順・向かい関係は保ち、画面左右は固定しない。指定の移動・アオリ/フカン・切返し・寄引き・望遠圧縮・遮蔽を保つ。登場指定を守り横一列にしない。'],
  ['BODY ACTING: 原文の身振り/視線/表情、head pitch/shoulder tension、重心/四肢支持/接触/強い短縮を保持。参照ポーズを反復しない。Camera距離/高低/側/レンズ/切取り固定。high/low/wide/telephoto/fisheye/rearを正面水平バストへ均さない。後姿に顔を捏造しない。',
    'BODY ACTING: 身振り/視線/表情、頭・肩、重心/支持/接触・強い短縮、Cameraと切取りを保持。参照ポーズ反復、正面水平化、後姿の顔の捏造禁止。'],
  ['PANEL EDGE CONTINUITY LOCK: 明示タチキリ以外の外周保持。越境は元人物の一続きの層。腕/脚/衣装/頭を含む越境輪郭の後ろで枠/溝を止め、輪郭の外で再開。身体の切断/複製、必要顔/手/道具/台詞の遮蔽禁止。大前景/REQUIRED BREAKOUTを省かず、身体でなく隣の余白を調整。別時点間の干渉禁止。',
    'PANEL EDGE CONTINUITY LOCK: 指定タチキリ以外は外周保持。必要な越境は一身体の輪郭・衣服・髪を保ち枠と溝を背後で止める。受け側の余白で顔/手/道具/台詞を守る。切断・複製・別時点の融合なし。'],
]);

function compactCompilerLine(line) {
  const compiled = compactLines.get(line);
  if (compiled) return compiled;
  if (/^SHOT P\d+(?:\/P\d+)* ONLY: /.test(line)) return compactShot(line);
  const effect = line.match(/^(Applies only to P\d+(?:, P\d+)*: )(.+)$/);
  if (effect) {
    const style = Object.keys(compactEffects).find(key=>EXPERIMENTAL_VISUAL_EFFECTS[key]?.instruction===effect[2]);
    if (style) return effect[1]+compactEffects[style];
    if (effect[2] === 'CAST INSTANCE LOCK: allocate each named actor one physical body silhouette at scripted depth, including background actors. Every Camera/Action/dialogue/reaction mention updates that same physical body; never clone, omit a required actor, or substitute a depicted replica. Preserve scripted crops, hidden faces and expressive depth.') {
      return effect[1]+'CAST INSTANCE LOCK: 指定奥行に名前ごと実体一人。Camera/動作/台詞/反応は同じ身体へ。分身・欠員・図像による代用なし。切取り・遮蔽・奥行を保つ。';
    }
    if (effect[2] === "CAST DEPTH: Action contact wins if Camera depth conflicts; move that actor's sole body within reach of the prop, never borrow another actor's hand. Keep the shot and other layers; no speaker-based FG slots or duplicates.") {
      return effect[1]+'CAST DEPTH: 奥行が接触と競合時、本人の唯一の身体を届く距離へ。Camera/他層を保持し他人の手・話者の前景固定・複製禁止。';
    }
  }
  if (/^SLANTED FRAME P\d+: follow the four comic-area vertices /.test(line)) {
    return line.replace('follow the four comic-area vertices (top-left, top-right, bottom-right, bottom-left):', '漫画領域の頂点（左上→右上→右下→左下）:')
      .replace('Keep the visibly diagonal sides and adjoining gutter; preserve the authored camera inside the frame.', '斜辺・溝とコマ内Cameraを保つ。');
  }
  if (/^AUTHORED PAGE COMPOSITION: layout=/.test(line)) {
    return line.replace('Production metadata, NEVER printed. Draw the PAGE AS A WHOLE: one dominant character/action, smaller story beats, clear reading path and lettering. Coordinates guide space allocation; adapt boundaries and silhouette naturally while preserving panel count, order, visual hierarchy, camera, story and legibility. Never shrink the dominant figure to make every rectangle an isolated box.', '非印字。大小の場面でページを構成し、主役を縮めず、境界と輪郭を自然に調整。場面数/順序/Camera/物語/文字を保持。');
  }
  if (line.startsWith(readingBeforeCamera) && line.endsWith(readingAfterCamera)) {
    const camera = line.slice(readingBeforeCamera.length, -readingAfterCamera.length);
    const onlyNamedEyeLevel = /^Eye-level is required only for P\d+(?:, P\d+)* as explicitly written in the accepted scenario\. Other panels keep their scripted higher or lower projection\.$/.test(camera);
    if (onlyNamedEyeLevel || camera === 'No eye-level shots: 座位/ちび人物にも明確な高低差を設け、顔・体・背景の上面/下面を投影。') {
      const projection = onlyNamedEyeLevel ? camera : 'アイレベルなし。座位/ちびも上面/下面を投影。';
      return `READING FLOW WITH ACTING: 吹出→動作/反応→次コマを視線・身振り・道具・奥行・明暗・余白で導く。矢印・強制整列・遠近や演技の弱化・背面の振向きなし。${projection} 視線は場面内へ。正面顔だけでカメラ目線としない。必要人物/道具、見える顔と手元接写、静と動を保持。物語優先。`;
    }
  }
  if (/^ACTION CLIMAX P\d+: 力の起点は奥に小さく。/.test(line)) {
    return line
      .replace('力の起点は奥に小さく。台本の動作の最中、支持点から重心が移る瞬間を選ぶ。腰と肩をずらし、胴の傾きと手前へ重なる形で一続きの強い斜線を描く。輪郭だけでも起点・進行方向・接近が読める姿勢にする。', '奥に小さい起点。重心移動で腰と肩をずらし、胴と手前の重なりで太い斜線を作る。輪郭で進行方向と接近を示す。')
      .replace('台本の動きと指定通過点を合わせ、送り側の関節から受け枠の絵の中まで輪郭を通す。届く位置に元の身体を構え、受け側には先端の周りまで背景の空きを取る。', '指定の軌道・通過点で元関節から輪郭をつなぎ、受け側の先端を空ける。')
      .replace('枠と白い溝は輪郭の背後で途切れ、輪郭の外で再開する。このシルエットを先に決め、受け側の顔・動作・台詞をその脇へ置く。', '枠/溝は輪郭の裏で止め、外で再開。受け側の顔・動作・台詞を守る。');
  }
  if (/^PAGE FOREGROUND F\d+: /.test(line)) {
    return line
      .replace('Draw this actor as ONE physical body with ONE head across the crossing.', 'One body/head across seam.')
      .replace('Keep the source pose. Let the frame pass behind its silhouette. No target, pointing or interaction with the other scene is implied.', '元の姿勢。枠は輪郭の裏。他場面との接触・指差しなし。')
      .replace('Place the whole body near the shared edge before drawing the crossing. Set the joint positions in the source camera, including shoulder, elbow and wrist for a crossing arm. A large near hand comes from camera depth and foreshortening. Keep natural limb lengths as the body or boundary moves. Show the named part beyond the edge; hide BOTH frame line and gutter under its outline and resume them beyond it.', '元のCameraで関節と自然な長さを投影。奥行・短縮で近い部位を大きく。指定部位が越え、枠と溝は輪郭の背後で止め外で再開。')
      .replace(/retain source Camera and pose on the foreground layer\. The receiving-panel Camera and medium do not reproject or redraw (F\d+)\. Keep the receiving scene’s own action and Camera\. Use one frame for that scene: the crossing is a layer, with no separate border or shot\. Aim only into the named receiving frame, keeping any other inset distinct\./, '$1は元Camera/姿勢/描法を保持。受け側のCamera/動作は別。指定の受入枠のみ、層を新コマにせず他の差し込みと分ける。');
  }
  return line;
}

function compactFrame(frame) {
  const castNames = frame.match(/^CAST COUNT: (.+) each EXACTLY ONCE; no named-character duplicates\./m)?.[1];
  return frame.replace(/^([^\r\n]*)(\r?\n|$)/gm,(row,line,end)=>{
    if (line===`CAST LIMIT: required cast ${castNames}; focus follows Camera/Action.`) return '';
    if (line===`SOLO: only ${castNames}; no other people or second copy.` && /^NO OTHER ACTORS: exactly 1 bodies\.$/m.test(frame)) return '';
    if (line==='PANEL INK:white/black;no veil. CHEEKS: none.') return 'PANEL INK: 墨/白、膜・頬網なし。'+end;
    if (line.startsWith('SHOT EXECUTION: ')) return compactShot(line)+end;
    if (/^FRAME MEDIUM P\d+ — ([A-Z_]+): Apply the shared \1 recipe in this frame\./.test(line)) {
      return line.replace('Apply the shared ','Use shared ').replace(' recipe in this frame.','.').trimEnd()+end;
    }
    if (/^OFFSCREEN VOICE: B\d+=>\[[^\]]+\] frame_edge\./.test(line)) {
      return line.replace('This panel overrides global visible mouth/head tail rules: point the tail toward the scripted frame edge/direction; retain speech ownership, never expose the offscreen body or face.', '尾は指定枠外へ。話者を保ち身体/顔を足さない。')
        .replace(/This panel overrides global visible mouth\/head tail rules: point the tail toward the scripted frame edge\/direction; retain speech ownership\. For (\[[^\]]+\]), keep the head outside the frame and preserve the scripted visible body parts\./, '尾は指定枠外へ。$1の頭は枠外、指定の可視部のみ保持。')+end;
    }
    return row;
  });
}

function preserveMonochromeFrameDirection(prompt, textForTransport) {
  if (!isMonochromePrompt(prompt) || prompt.startsWith('指定コマ境界（非印字）:')) return prompt;
  const describedPanels = new Set(Array.from(prompt.matchAll(/^SLANTED FRAME P(\d+):/gm), ([,panel])=>panel));
  const slants = describeOpenAIFrameSlants(prompt,describedPanels);
  if (!slants) return prompt;
  const requiredCrossing = /^(?:PAGE DOMINANT FIGURE |REQUIRED BREAKOUT:|指定枠越え P\d+\.[a-z]+ → P\d+\.[a-z]+:)/m.test(prompt);
  const crossing = requiredCrossing
    ? ' 指定の越境は元の身体の輪郭を先に一続きに通し、先端まで受け枠の絵の内側へ出す。枠線と白溝は輪郭の裏で止め、外で再開。'
    : '';
  const directed = `指定コマ境界（非印字）: ${slants}。各cornersの斜辺に白溝を合わせ、傾きを逆にしない。枠の斜辺とコマ内Cameraは別。${crossing}\n${prompt}`;
  return textForTransport(directed).length <= OPENAI_IMAGE_PROMPT_MAX_CHARS ? directed : prompt;
}

export function prepareOpenAIMangaImagePrompt(prompt, imageInputs = []) {
  const multipart = usesOpenAIImageMultipart(imageInputs);
  const textForTransport = value => multipart ? normalizeImagePromptForMultipart(value) : value;
  assertImagePromptBudget(textForTransport(prompt));
  const transportText = textForTransport(prompt);
  if ((transportText.length <= TRANSPORT_COMPACTION_TARGET_CHARS && utf8.encode(transportText).byteLength <= TRANSPORT_COMPACTION_TARGET_BYTES)
      || !/^(?:\[PAGE FRAME P\d+ \||## Panel \d+\s*$)/m.test(prompt)) return preserveMonochromeFrameDirection(prompt,textForTransport);

  // Frame data, cast descriptions and redraw scripts retain the original
  // wording. A second pass condenses only recognized panel scaffolding.
  let inSource = false;
  let compact = prompt.split(/(?<=\n)/).map(row => {
    const end = row.match(/\r?\n$/)?.[0] ?? '';
    const line = end ? row.slice(0, -end.length) : row;
    if (/^\[(?:PAGE FRAME P\d+ \||TEXT-ONLY CAST\]|REFERENCE CAST DATA\]|SOURCE SCRIPT)/.test(line)) inSource = true;
    const result = inSource ? line : compactCompilerLine(line);
    if (/^\[END (?:PAGE FRAME P\d+|TEXT-ONLY CAST|REFERENCE CAST DATA|SOURCE SCRIPT)\]/.test(line)) inSource = false;
    return result + end;
  }).join('');
  compact = compact.replace(/^\[PAGE FRAME P(\d+) \|[^\r\n]*\r?\n[\s\S]*?^\[END PAGE FRAME P\1\]/gm, compactFrame);
  compact = compact.replace(MONOCHROME_RENDERING_LOCK,compactManuscriptLock).replace(MONOCHROME_RENDERING_LOCK_COMPACT,compactManuscriptLock);

  // The reference footer also serves workflows without a manuscript lock.
  // Only condense this exact generated duplicate attached to a locked page.
  const referenceFinish = `${OPENAI_MONOCHROME_REFERENCE_FINISH}\n\n${MONOCHROME_INK_ECONOMY}`;
  const withoutTrailingSpace = compact.trimEnd();
  if (isMonochromePrompt(compact) && withoutTrailingSpace.endsWith(referenceFinish)) {
    compact = withoutTrailingSpace.slice(0, -referenceFinish.length) + 'INK ECONOMY: NORMALは副次の毛束・しわ・背景を整理、最暗ベタと白抜き。細線・肌/素材トーン・光・立体・場所・各画風を保つ。指定のブラーは局所の墨と白で表現。' + compact.slice(withoutTrailingSpace.length);
  }
  const compactTransport = textForTransport(compact);
  const result = compactTransport.length > TRANSPORT_COMPACTION_TARGET_CHARS
    || utf8.encode(compactTransport).byteLength > TRANSPORT_COMPACTION_TARGET_BYTES
    ? stripTransportRedundancy(compact)
    : compact;
  return preserveMonochromeFrameDirection(result,textForTransport);
}
