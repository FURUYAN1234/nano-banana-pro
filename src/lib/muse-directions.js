// Short drawing directions. Keep the keys in sync with EMOTION_STYLES (tested).
export const media = {
  NORMAL: '通常の漫画。Gペンの強弱、鋭い抜きと明快な面の塗り。線を均一にしない',
  CHIBI_GAG: 'ちびギャグ。太く丸い線と明快なベタ、短い胴と大きな頭。通常頭身に戻さない',
  GEKIGA: '劇画。骨格を刻む硬い線、密な斜線と深い影で量感を出し、平板にしない',
  SHOUJO: '少女漫画。細く繊細な線と淡い階調、瞳の光と柔らかな余白。重い影を避ける',
  HORROR: 'ホラー。荒い細線と濃いベタ、ざらつく陰影で不気味に。均一な明るさを避ける',
  BLANK: '脱力の間。簡潔な輪郭と白い余白、淡い平塗り。描き込み過多を避ける',
  IMPACT: '衝撃。鋭い集中線と大胆な明暗の対比、強いベタ。ぼかさない',
  WATERCOLOR: '水彩。細い線、透明な重ね塗り、紙目とにじみを残し、均一なセル塗りを避ける',
  RETRO: 'レトロ漫画。力のある丸い線、限られた色面と古い印刷の粒子。光沢を抑える',
  GLITTER: 'きらめく細線、輝くハイライトと星粒、澄んだ階調で濁らせない',
  SHADOW: '陰影を主役に、硬い輪郭と大きな暗部、逆光の縁取り。平坦な光を避ける',
  SPEED: '疾走感。鋭く流れる描線と速度線、方向のある塗り。静止した印象を避ける',
  FLASHBACK: '回想。柔らかな輪郭、褪せた階調と粒子、白く霞む光。硬い境界を避ける',
  UKIYOE: '浮世絵。木版の流麗な輪郭と平らな色面、和紙の質感。写実的な光沢を避ける',
  POP_ART: 'ポップアート。極太の黒い輪郭と大胆なベタ面、肉眼で粒が分かる規則的なBen-Day網点。滑らかなグラデーションは禁止',
  SKETCH: '鉛筆スケッチ。走る鉛筆線、擦れた紙目とハッチングで陰影を作り、均一に塗り潰さない',
  NEON: 'ネオン。細い発光線と暗い面、強い光のにじみ。昼光の平坦さを避ける',
  THICK_PAINT: '厚塗り。輪郭を筆致になじませ、不透明な絵具の重みと立体感。薄い均一塗りを避ける',
  PASTEL: 'パステル。柔らかな線と淡い粉の重なり、紙の粒子を残し、強い黒を抑える',
  CEL: 'セル画。切れのよい均質な輪郭、境界の明確な段階影と平塗り。筆跡を残さない',
  DARK_ANIME: 'ダークアニメ。鋭い輪郭、低い明度の面と硬い逆光。影を淡くしない',
  THIN_LINE: '極細の線、軽い面と透明感のある階調。太い主線を避ける',
  HIGH_SATURATION: '高彩度。くっきりした線と鮮烈な色面、強い対比で濁りを避ける',
  SUMI_INK: '墨絵。筆の強弱とかすれ、墨の濃淡と紙白。機械的な均一線を避ける',
  MONOCHROME_ACCENT: '白黒の線とベタを基調に一点だけ差し色。全面を着彩しない',
  GOLDEN_HOUR: '夕方の斜光。柔らかな線と金色の縁光、長い影と空気感。真昼の光を避ける',
};
const lens = [
  [/アオリ|煽り|ローアングル|low.angle/i,'低い位置から見上げて下面と迫力を強調'],
  [/フカン|俯瞰|ハイアングル|high.angle/i,'高い位置から見下ろして配置を見せる'],
  [/広角|wide.angle/i,'手前を大きくし奥行きを強調'], [/望遠|telephoto/i,'遠近を圧縮して背景を近く見せる'],
  [/ダッチ|dutch/i,'画面全体を傾ける'], [/肩越し|over.the.shoulder/i,'肩や後頭部越しに相手を見る'],
  [/全身|full.body/i,'頭から靴まで入れる'], [/バストアップ|bust.shot/i,'胸から上を中心に入れる'],
];
export function cameraText(camera) {
  const effects=lens.filter(([re])=>re.test(camera)).map(([,text])=>text);
  if(!effects.length)return camera;
  return camera+(/[。、]$/.test(camera)?'':'、')+effects.join('、');
}
export const edges = {top:'上辺', bottom:'下辺', left:'左辺', right:'右辺'};
export function frameLabels(rect, count) {
  if (!rect) return {};
  const {x,y,w,h,corners,insetOf,borders={}}=rect;
  const cx=x+w/2, cy=y+h/2;
  const position=(cy<.335?'上段':cy>.665?'下段':'中段')+(w>.92?'全面幅':cx<.4?'左':cx>.6?'右':'中央');
  const shape=[];
  if (corners?.length===4) {
    const v=corners.map(([a,b],i)=>[corners[(i+1)%4][0]-a,corners[(i+1)%4][1]-b]);
    const parallel=([a,b],[c,d])=>Math.abs(a*d-b*c)<.0001;
    if (v.some(([a,b])=>Math.abs(a*b)>.00001)) shape.push(parallel(v[0],v[2])!==parallel(v[1],v[3])?'斜辺のある台形':'斜辺のある四角形');
  }
  if(insetOf) shape.push('差し込み枠');
  if(h>.49 && w<.7 && count>3) shape.push('段をまたぐ');
  for(const [side,kind] of Object.entries(borders))shape.push(edges[side]+(kind==='open'?'を開放':'を曲線に'));
  return {positionLabel:position,sizeLabel:(w*h*count>1.22?'大きい':w*h*count<.78?'小さい':'')+(w>h*1.75?'横長':w<h*.94?'縦長':''),shapeLabel:shape.join('、')};
}
