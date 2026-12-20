const repeatedCompilerLines = new Set([
  'コマ割り（必須・非印字）: 格子禁止。指定の斜辺・段またぎ・差し込み・開放辺を描く。大小差/全幅のみでは不可。コマの位置/頂点/重なり/読順を保ち、境界を別段へ延長しない。',
  '撮影と動作（必須・非印字）: Cameraの左右/前後/高さを厳守。アオリ・フカン=下面・上面、広角/望遠=遠近強調/圧縮、ダッチ=光軸回り。指定の動く輪郭だけにブラー。指定部位は指定辺から受入枠まで一続きに越境。台本と照合。',
  'PANEL CUTS: 各枠は別カット。背景透視・効果線は各枠で止める。越境は元Camera・身体寸法のまま、受け側の空間に重ね輪郭の背後だけ枠/溝を隠す。必要な顔/手/道具を避け、指定のない接触・受け渡し・動作の続きは禁止。',
  '画材・線・省略の指示を該当場面に適用し、出力のカラー／白黒設定、台本の動作・台詞・Cameraを保持。',
  'ACTION STAGING: Camera/レンズ固定。高速の山場は軌道・極端な短縮・近遠の大小差で、手前の部位と接点を大きく一続きに。指定の効果線/残像/描き文字は動線に沿わせ、分身なし。主役・接点に描き込み、静止と動きを対比。',
  'SOURCE PRIORITY: 各ActionはSource beat原文の事実。原文のCamera/台詞/衣装が正本で、plannerの言換えで上書きしない。全出来事/物の状態/時点を保持、結末先取り/捏造禁止。source-dialogue IDはDialogue原文を参照。',
  '人物設定テキストが正本。未添付シート不要。描法/背景見本の人物へ置換しない。',
  'WARDROBE COMPONENT LOCK: 人物別Outfit/状況/Actionの初回服/付属品を同場面は省略後も継続。参照服へ戻さず移さない。有無/数/形/色/取付/重ね着/身体左右/遮蔽再露出固定。コマ限定/着脱/転換/受渡し優先。しわ等は動作/視点へ。服のため振向き/全身化せず、Camera/演技/表情/構図/各コマの画風/線/塗り/描込保持。',
  'FRAME MEDIUM: 全可視人物/顔/髪/服/道具/背景を各レシピで再構築。年齢/髪/眼鏡/同一性保持、全ページ同じ墨へ均さない。越境前景は受入枠でなくSOURCE媒体/Cameraを保持。',
  'LETTERING: Dialogueの引用符内Bn本文だけ原文通り各一回、漫画明朝の縦書き。ID/話者名/metadata/Camera/Style/Actionは非印字。B1右端→左へ。TAIL TIP LOCK: 近さで話者を変えない。SILENTは発話なし。',
  'DIALOGUE WRITING POLICY: prefer_vertical: 正立で上→下、列は右→左。短句/叫び/横長も縦組。文節改行/列数/吹出形を先に調整。横組は縦組の判読不能・絵の遮蔽時か明示指定のみ。構図/人物保持。絵の縮小/簡素化禁止。',
  '隣接/席順・向かい関係は保ち、画面左右は固定しない。指定の移動・アオリ/フカン・切返し・寄引き・望遠圧縮・遮蔽を保つ。登場指定を守り横一列にしない。',
  'FOCAL READABILITY: Camera・頭向・可視範囲固定。後姿は頭/肩/重心。媒体別に輪郭の太細と顔/手の細線・白抜き、接触/道具/文字は鮮明。同じ奥行は同じ焦点。非焦点を抑え、場の遠近・光・斜線・視線・眼鏡・余白を保つ。発光なし。',
  'BODY ACTING: 身振り/視線/表情、頭・肩、重心/支持/接触・強い短縮、Cameraと切取りを保持。参照ポーズ反復、正面水平化、後姿の顔の捏造禁止。',
  'LIMB OWNERSHIP CHECK: 手→手首→肘→本人の肩、足→足首→膝→本人の腰を辿る。自然な遮蔽は隠す。余分/融合/分離/道具貫通/全身画角強制禁止。手足は元の長さと向きで枠に重ねる。前腕と掌・親指の向きをつなぐ。握るときは物の形に沿い、指先と爪は見える分だけ。自然な短縮・遮蔽・誇張を保つ。 情報操作面は作中の読者/操作者/受取人へ向け、Camera通り表裏と文字を投影。漫画読者へ回転しない。',
  'PANEL EDGE CONTINUITY LOCK: 指定タチキリ以外は外周保持。必要な越境は一身体の輪郭・衣服・髪を保ち枠と溝を背後で止める。受け側の余白で顔/手/道具/台詞を守る。切断・複製・別時点の融合なし。',
  'MONOCHROME FINAL CHROMA AUDIT: no tint/grey/veil; lit light skin=unprinted; screen only inside assigned masks.',
  'BACKGROUND: AUTO BG: 必要な環境形状/遠近/手掛かりのみ残し、省けるコマは紙白や単純なトーンで仕上げる。背景一面の網点膜は禁止。非焦点defocusは輪郭/細部の焦点差で、紙白へ薄灰を掛けない。ペンかすれは局所、紙全体の汚れ/粒子にしない。',
  'No watermark/footer text; leave footer blank.',
  '非印字確認: 正確なコマ数/順序/原文出来事/結末/全台詞/話者、強いCamera/演技、各指定媒体、明瞭な墨と紙白。',
  'INK ECONOMY: NORMALは副次の毛束・しわ・背景を整理、最暗ベタと白抜き。細線・肌/素材トーン・光・立体・場所・各画風を保つ。指定のブラーは局所の墨と白で表現。',
]);

const compactPageRules = '描画規則（非印字）: 台本・設定・Camera/Action/台詞/衣装・読順優先。非格子・指定斜辺/差し込み/開放辺/タチキリ。各枠は別カット。上下左右前後を守りアオリ=下面、フカン=上面、広角=短縮、望遠=圧縮、ダッチ=光軸回り。指定輪郭だけにモーションブラー。斜線・重心・表情・静動差。\n越境は元関節・画角/長さ/媒体、輪郭の裏だけ枠/溝を止める。別時点を分け顔/手/文字/道具を守る。自然な遮蔽・手足の所属/接触・道具の表裏、実体各一人、作中へ視線。各媒体を描き分け、同一性・眼鏡・髪・服の左右/重なり/連続、コマ別指定を保持。\nBn引用内を原文一回、漫画明朝縦書き・右列から。無言/指定話者の尾を守る。横書きは明示か可読性上必要時のみ。指示/ID非印字。';

const exactShotCue = new Set([
  '人物/注視先→体・首向きと表情→可視瞳→独立Camera投影→画風。明示の視線・閉眼/遮蔽優先',
  '非可視の目鼻口は描かない。後頭/肩/重心で演技、吹出の尾は頭側。可視範囲優先',
  '俯瞰: 同じ指定俯角で頭/肩/道具の上面と胴の短縮。背景省略時も投影保持。指定角を弱めず強めない',
  '床付近: 座位/ちびの顔より下。指定仰角で顎/道具下面、低い地平線と上方収束。顔/体/場を同じ投影',
  '斜め: 指定側から体の近遠面/床の奥行、正面整列禁止',
  '望遠でも同じ俯角で頭頂・肩上・床。奥行だけ圧縮し、Cameraを水平/低所へ戻さない',
]);

function getContinuousFrameVertices(prompt) {
  const vertices = new Map();
  for(const match of prompt.matchAll(/^\[PAGE FRAME P(\d+) \|[^\r\n]*\r?\nrect=(\{[^\r\n]+?\});/gm)){
    try{
      const r=JSON.parse(match[2]);
      if(Array.isArray(r.corners)&&r.corners.length===4) {
        vertices.set(match[1],r.corners.map(([x,y])=>[r.x+x*r.w,r.y+y*r.h]));
      }
    }catch{
      // Keep a separate vertex description if the frame rectangle cannot be read.
    }
  }
  return vertices;
}

export function describeOpenAIFrameSlants(prompt, describedPanels = new Set()) {
  const directions = new Map();
  const sides = ['上辺','右辺','下辺','左辺'];
  for (const [panel,points] of getContinuousFrameVertices(prompt)) {
    if (describedPanels.has(panel)) continue;
    for (const [index,[x,y]] of points.entries()) {
      const [nextX,nextY] = points[(index+1)%points.length];
      if (![x,y,nextX,nextY].every(Number.isFinite)) continue;
      const dx = nextX-x, dy = nextY-y;
      if (Math.abs(dx)<.001 || Math.abs(dy)<.001) continue;
      const sameSign = Math.sign(dx)===Math.sign(dy);
      const direction = index%2 ? (sameSign ? '下端が右寄り' : '下端が左寄り') : (sameSign ? '右下がり' : '右上がり');
      const members = directions.get(direction) ?? [];
      members.push(`P${panel}${sides[index]}`);
      directions.set(direction,members);
    }
  }
  return Array.from(directions,([direction,members])=>`${members.join('・')}は${direction}`).join('。');
}

function duplicatesFrameVertices(line,vertexMap) {
  const match=line.match(/^SLANTED FRAME P(\d+): 漫画領域の頂点（左上→右上→右下→左下）: (\[\[.+\]\])\. 斜辺・溝とコマ内Cameraを保つ。$/);
  const intended=match&&vertexMap.get(match[1]);
  if(!intended)return false;
  try{
    const given=JSON.parse(match[2]);
    return given.length===4&&given.every((pair,i)=>Array.isArray(pair)&&pair.length===2&&pair.every((value,j)=>typeof value==='number'&&Math.abs(value-intended[i][j])<=0.00005));
  }catch{return false;}
}

function stripTransportRedundancy(prompt) {
  if (!/^\[PAGE FRAME P\d+ \|/m.test(prompt)) return prompt;
  // Exact compiler prose only. Keep arbitrary edits and the source fields.
  const vertexMap=getContinuousFrameVertices(prompt);
  let protectedBlock = false, inStage=false, inFrame = false, replaced = false;
  let frameStyle;
  const output = [];
  for (const row of prompt.split(/(?<=\n)/)) {
    const eol = row.match(/\r?\n$/)?.[0] ?? '';
    const line = eol ? row.slice(0,-eol.length) : row;
    if(line==='[3D STAGE]')inStage=true;
    if (/^\[(?:3D STAGE\]|TEXT-ONLY CAST\]|REFERENCE CAST DATA\]|SOURCE SCRIPT)/.test(line)) protectedBlock=true;
    if (/^\[PAGE FRAME P\d+ \|/.test(line)) {inFrame=true;frameStyle=undefined;}
    if(inFrame)frameStyle??=line.match(/^Camera: .*; Style: ([A-Z_]+); Action:/)?.[1];
    if (protectedBlock) {
      let data=line;
      if(inStage){
        data=data.replace('印字禁止。箱の中心を投影した配置の目安。中心が隠れても輪郭が見える場合がある。台本の可視・画角外指定、動き・レンズ・枠越えを優先。台本で画角外にした物を、投影に出ていても描かない。背景省略時は必要な接点・伏線のみ残し、家具を無理に追加しない。','非印字。中心の投影値。輪郭は中心と別。可視範囲/レンズ/演技/越境・背景密度は台本優先。');
        if(/^P\d+ "[^"]+" 仰角-?\d/.test(data)){
          data=data.split(/("(?:\\.|[^"\\])*")/g).map((part,index)=>{
            if(index%2)return part;
            return part.replaceAll('水平画角','水平FOV').replaceAll('中心は画角外','中心枠外')
              .replace(/中心は$/,'中心陰:').replace(/^の陰/,'');
          }).join('');
        }
      }
      if(data!==line)replaced=true;
      output.push(data+eol);
      if(line==='[END 3D STAGE]')inStage=false;
      if (/^\[END (?:3D STAGE|TEXT-ONLY CAST|REFERENCE CAST DATA|SOURCE SCRIPT)\]/.test(line)) protectedBlock=false;
      continue;
    }
    if (/^\[END PAGE FRAME P\d+\]/.test(line)) inFrame=false;
    if (!inFrame && (repeatedCompilerLines.has(line)||duplicatesFrameVertices(line,vertexMap))) { replaced=true;continue; }
    if (inFrame && line==='PANEL INK: 墨/白、膜・頬網なし。' && prompt.includes('[ MONOCHROME THREE-TONE MANUSCRIPT LOCK ]')) {replaced=true;continue;}
    const redundantMedium=line.match(/^FRAME MEDIUM P\d+ — ([A-Z_]+): Use shared \1\.$/)?.[1];
    if (inFrame && frameStyle && redundantMedium===frameStyle && prompt.includes(`SHARED FRAME MEDIUM RECIPE ${frameStyle}:`)) {replaced=true;continue;}
    if (/^SHOT P\d+(?:\/P\d+)* ONLY: 人物\/注視先→体・首向きと表情→可視瞳→独立Camera投影→画風。明示の視線・閉眼\/遮蔽優先\.$/.test(line)) {replaced=true;continue;}
    if (inFrame && line.startsWith('SHOT EXECUTION: ')) {
      const cues=line.slice('SHOT EXECUTION: '.length).replace(/\.$/,'').split('; ');
      const kept=cues.filter(cue=>!exactShotCue.has(cue)).map(cue=>cue
        .replace('俯瞰: 同じ指定俯角で頭/肩/道具の上面と胴の短縮。背景省略時も投影保持。','フカン: 上面/胴短縮。')
        .replace('真俯瞰: 光軸を鉛直下向きに固定。焦点の上面と床/卓面。水平面に実在する平行辺は画面でも平行。地平線・奥へすぼまる卓・斜めの肩越しに置換しない。指定の切取り保持','真俯瞰: 鉛直真下。水平面の平行辺は平行。地平線・卓の奥すぼまり・肩越しなし。')
        .replace('望遠: 遠位置・長焦点で奥行圧縮、背景近く大きく、近遠は同寸に重なり弱収束。ぼかしだけ不可','望遠: 背景を大きく近く、近遠同寸・弱収束。ぼかしだけ不可')
        .replace('ロール: 場面の鉛直/水平を光軸回りに投影。机の遠近線だけで代用せず透視収束保持。指定角を弱めず強めない','ロール: 場の鉛直/水平を指定角だけ回す。透視収束保持'));
      if (kept.join('; ')!==cues.join('; ')) {
        replaced=true;
        if(kept.length)output.push('SHOT EXECUTION: '+kept.join('; ')+'.'+eol);
        continue;
      }
    }
    let short=line;
    if(inFrame){
      short=short
        .replace(/^LOCAL CAST SCOPE: 以下はこの場面の独立人物のみ。\[([^\]]+)\]の越境身体は元コマで一度だけ数え、この人数・不在・描法の規則から除外。別身体を追加せず一続きの前景を保持。この小コマ自身の別時点の登場は下記人数に含み、前景と混同して消さない。$/,'LOCAL CAST SCOPE: 越境の[$1]は元枠で一人。受入枠の別時点の登場は下に数える。')
        .replace(/^(INCOMING FROM P\d+:[^.]*\.[^。]+重なる。)前景は一度だけ描く。共有辺の送り側から同じ付け根と先端をたどれる一枚の輪郭を重ねる。受け側の別の位置や画面端から同じ部位が現れる描写を加えない。/,'$1元関節から連続、一回のみ。')
        .replace('このコマは別時点。越えた輪郭の脇に独立した演技を置き、後の人物や物と接続しない。越える輪郭が通る位置とその先端の周りを先に背景だけの空きとし、受け側の人物・動作・道具をその空きの外に置く。受け側の髪・顔・手・道具との間に背景が見える隙間を残す。受け側の画角・動作を保ち、先端が相手の身体に向かって止まる構図を避ける。','別時点。先端/輪郭の周りに背景の空き。受け側の髪・顔・手・道具との接触なし。Camera/演技は別。')
        .replace(/^(CAST COUNT: .+ each EXACTLY ONCE); no named-character duplicates\.$/,'$1.')
        .replace(/^OFFSCREEN VOICE: (B\d+=>\[[^\]]+\] frame_edge)\. 尾は指定枠外へ。話者を保ち身体\/顔を足さない。$/,'OFFSCREEN VOICE: $1。身体/顔なし。')
        .replace(/^OFFSCREEN VOICE: (B\d+=>\[[^\]]+\] frame_edge)\. 尾は指定枠外へ。\[[^\]]+\]の頭は枠外、指定の可視部のみ保持。$/,'OFFSCREEN VOICE: $1。頭は枠外、指定の可視部のみ。')
        .replace('One connected source-owned silhouette; gutter stops behind it and resumes. Keep the source pose and the other scene independent unless the script explicitly links their action. Preserve adjacent faces, hands, props and dialogue. Keep authored crossing; adjust negative space, never sever or omit.','元の身体と姿勢を連続。受け側は別カット。空間を調整し省略しない。');
    }else{
      if(/^ACTION CLIMAX P\d+: /.test(short)) {
        short=short
          .replace('奥に小さい起点。重心移動で腰と肩をずらし、胴と手前の重なりで太い斜線を作る。輪郭で進行方向と接近を示す。','奥の起点から重心・肩腰と手前の重なりで強い斜線。')
          .replace('指定の部位の付け根から受入枠まで一枚の輪郭を通す。指定部位の輪郭は鮮明に保ち、別の手足や受入枠の頭で越境を代用しない。','指定部位を元関節から一続きに。別部位で代用なし。')
          .replace('台本の音源のすぐ横へ、力の向きと強さを筆圧で見せる描き文字を置く。指定の音は原文どおり一度。','音源の脇に指定音を一度。筆圧で方向と勢い。')
          .replace('山場だけ筆圧と黒、カラーなら明暗と色の差を強める。前後の溜めと静止を残す。','山場は筆圧・明暗強く、前後の溜めを保持。')
          .replace('枠/溝は輪郭の裏で止め、外で再開。受け側の顔・動作・台詞を守る。','枠/溝は輪郭の裏。受け側の演技/文字を守る。');
      }
      if(/^PAGE FOREGROUND F\d+: /.test(short)) {
        short=short
          .replace('One body/head across seam. 元の姿勢。枠は輪郭の裏。他場面との接触・指差しなし。 元のCameraで関節と自然な長さを投影。奥行・短縮で近い部位を大きく。指定部位が越え、枠と溝は輪郭の背後で止め外で再開。','元の身体一つ。元Camera・姿勢のまま関節と短縮をつなぐ。他場面との接触・指差しなし。')
          .replace('Keep other actors, props and text readable. A later appearance stays visibly separate in time and space.','別時点を分け、顔・道具・文字を避ける。');
      }
      short=short
        .replace('MOSAIC TARGET SCOPE: No targets => NO MOSAIC. Sheets/names/style/likeness never prove copyright. Only existing-work depictions in Action/prints; no name-only mentions, originals or text. Explicit cast subject/region masks only.','MOSAIC TARGET SCOPE: 明示した既存作品の作中描写と対象領域のみ。名前・見た目・設定画・創作人物・文字は対象外。対象なしならモザイクなし。')
        .replace('対象限定で版権キャラクターにおおきなモザイクをかける。特大モザイク（顔幅4〜6個の不透明正方形）で全身・印刷人物の目・口・顔の細部を判読できなくする。ドット絵化ではなく遮蔽。名前/役割/行動保持。指示非印字。','対象限定で顔幅4〜6個の不透明モザイク、全身・印刷人物の顔細部を遮蔽。名前/役割/行動保持。非印字。')
        .replace("READING FLOW WITH ACTING: 吹出→動作/反応→次コマを視線・身振り・道具・奥行・明暗・余白で導く。矢印・強制整列・遠近や演技の弱化・背面の振向きなし。アイレベルなし。座位/ちびも上面/下面を投影。 視線は場面内へ。正面顔だけでカメラ目線としない。必要人物/道具、見える顔と手元接写、静と動を保持。物語優先。",'READING FLOW: 吹出→演技→次枠を視線/奥行/明暗/余白で。矢印・目線高さ・整列・背面の振向きなし。座位/ちびも上下投影。')
        .replace("白紙#FFFFFF・墨#000000・割当網点。先に筆圧と入り抜きの墨線、次に最暗ベタ、最後に素材/影の単層網。灰色塗り、原色、もや、全体膜なし。白肌・壁・明るい服の明部と吹出は紙白。褐色肌は明部も固有の均一網を保持し広い白抜き・色戻し禁止。髪の最暗部は黒ベタに狭い白光。目蓋・瞳・鼻・口と手の線は細く分離、頬網は明示赤面/化粧のみ。光源に沿う影、局所ブラーの墨と白抜き、狭い光点は可。遠景は線を間引き、網点膜を足さない。媒体ごとに描き分け、劇画の彫りとカケアミは残す。参照の色境界は墨/白/網へ、同一性と衣装・全身演技・奥行・撮影・台詞は保持。縦長吹出と縦書き優先、文字中の色名は原文通り。指示非印字。",'白紙#FFFFFF・黒墨#000000・割当網。筆圧線→最暗ベタ→素材/影の網。灰塗り・色・全体膜なし。白肌/壁/服の明部と吹出は紙白、褐色肌は固有の網。黒髪はベタに白光。頬網は指定のみ。原色の境界を白/黒/網へ。細線・劇画の彫り/カケアミを保持。色名の台詞は原文。')
        .replace("BACKGROUND: AUTO BG: 必要な環境形状/遠近/手掛かりのみ残し、省けるコマは紙白や単純なトーンで仕上げる。背景一面の網点膜は禁止。非焦点defocusは輪郭/細部の焦点差で、紙白へ薄灰を掛けない。ペンかすれは局所、紙全体の汚れ/粒子にしない。",'BACKGROUND: 紙白と限定網。遠景は細部を減らす。全面膜・灰色かぶり・汚れなし。')
        .replace(/^FOOTER: leave the bottom margin blank. Do not draw either footer watermark, credit, signature or attribution URL. Preserve the title, dialogue and scripted in-scene lettering.$/,'FOOTER: 白地。クレジット/署名/URLなし。題字と作中の文字は原文。')
        .replace(/^\[BALLOON PERIODS: on\] Print the supplied speech-balloon values exactly. Keep punctuation in captions, signs and sound effects unchanged.$/,'[BALLOON PERIODS: on] 吹出は指定原文。地の文・看板・効果音の句読点を保つ。')
        .replace(/^(PHYSICAL READING PATH \(never print\): P\d+(?: -> P\d+)*\.) RTL READING ORDER: right to left, top to bottom; final ending (P\d+)\.$/,'$1 右→左、上→下、結末$2。')
        .replace(/^(Applies only to P\d+(?:, P\d+)*: CAST INSTANCE LOCK:) 指定奥行に名前ごと実体一人。Camera\/動作\/台詞\/反応は同じ身体へ。分身・欠員・図像による代用なし。切取り・遮蔽・奥行を保つ。$/,'$1 奥行に沿う実体各一人。欠員・図像代用不可。')
        .replace(/^(Applies only to P\d+(?:, P\d+)*: CAST DEPTH:) 奥行が接触と競合時、本人の唯一の身体を届く距離へ。Camera\/他層を保持し他人の手・話者の前景固定・複製禁止。$/,'$1 接点へ本人だけ届かせ、他層/Cameraを保持。')
        .replace(/^\[MANGA BACKGROUND: AUTO\] コマごとに密度を選ぶ。場所・遠近・光・接触・伏線・文字が必要な場面は描き込み、会話\/反応\/間は必要に応じ無地\/網\/図形。明示背景・Camera・演技・人物描法優先。非印字。$/,'[MANGA BACKGROUND: AUTO] コマごとに密度を選ぶ。場所/遠近/接触/伏線/文字を保ち、会話・反応・間に無地/網/図形可。明示背景・人物描法優先。')
        .replace(/^PAGE PLAN layout=([a-z_]+): 漫画領域内の正規化座標、x=左,y=上。またぎ矩形は未分割一枠。順序\/原配置保持。演技\/可読性の境界調整は許容、主役を縮めない。$/,'PAGE PLAN layout=$1: 座標x左/y上、またぎ矩形は一枠。主役を縮めず順序/配置を保持。');
    }
    if(short!==line)replaced=true;
    output.push(short+eol);
  }
  return replaced ? compactPageRules+'\n'+output.join('') : prompt;
}

export {stripTransportRedundancy};
