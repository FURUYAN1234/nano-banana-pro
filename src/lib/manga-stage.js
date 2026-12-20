import { getScenarioPanelBlocks } from './scenario-validation.js';
import { projectRoomView, readAuthoredRoomViews } from './room-view.js';
import { alignRoomViewCamera, readRoomCameraText } from './room-camera-alignment.js';
import { isFisheyeCamera } from './composition-variety.js';

const locationIn = text => text.match(/^[ \t]*(?:Location|場所|舞台)[ \t]*[:：][ \t]*([^\r\n]+)/im)?.[1].trim();
const sceneChange = /場面転換|場面が変|別の場所|別室|屋外へ(?:出|移)|屋外に(?:出|移)|scene change|cut to another|(?:moves?|goes?) (?:to another (?:room|place)|outside)/i;
const cameraBasis = /俯瞰|フカン|アオリ|煽り|俯角|仰角|真上|真下|水平|アイレベル|見上げ|見下ろ|広角|望遠|撮影(?:位置|地点)|斜め[上下]|[上下]方から|高所|床(?:付近|すれすれ)|[左右](?:前|後)?方から|\d\s*mm\b|overhead|top[ -]down|straight (?:up|down)|high[ -]angle|low[ -]angle|eye[ -]level|wide[ -]angle|telephoto|camera (?:above|below)|from (?:the )?(?:left|right|rear)/i;
const fixedFurniture = /(?:作業台|花台|陳列台|平台|調理台|卓子|テーブル|カウンター|ベンチ|椅子|腰掛け|机|(?:作り付け|造り付け|備え付け)(?:の)?棚|サーバーラック|収納ラック|スチールラック|壁面(?:収納)?ラック|ラック|棚|柱時計|窓柱|窓枠|窓|支柱|柱|隔壁|壁面|壁|扉枠|扉|ドア枠|ドア|手すり|階段|段差|床面|床|天井|梁|建物|柵|フェンス|門|水槽|流し台|暖炉|\b(?:workbench|bench|desk|table|counter|chair|built[ -]in (?:shelf|shelves|shelving)|server rack|equipment rack|rack|shelf|shelves|bookcase|column|pillar|window(?: frame)?|(?:partition |door )?wall|door(?:way| frame)?|railing|stairs|floor|ceiling|beam|fence|gate|fireplace|sink)\b)/gi;
const unfurnished = /(?:白地|白い背景|真っ白な背景|白抜き|無地の背景|抽象背景|背景なし|黒ベタ(?:の)?背景|背景(?:を)?省略(?!しない|せず|禁止)|blank (?:background|backdrop)|solid(?:-colou?r)? background|abstract background|no background)/i;

function stageScenario(scenario) {
  const panels = getScenarioPanelBlocks(scenario);
  const firstPanelAt = scenario.indexOf(panels[0]?.header ?? '');
  const pageText = firstPanelAt < 0 ? '' : scenario.slice(0,firstPanelAt);
  let room = locationIn(pageText);
  const shots = panels.map(panel=>{
    room = locationIn(panel.text) ?? (sceneChange.test(panel.text) ? undefined : room);
    const camera = readRoomCameraText(panel.text);
    return {...panel,room,eligible:Boolean(room && cameraBasis.test(camera) && !isFisheyeCamera(camera) && !unfurnished.test(panel.text))};
  });
  return {shots,pageText};
}

const inContinuousRoom = (shots,shot,index) => [shots[index-1],shots[index+1]].some(neighbor=>
  neighbor?.room===shot.room && Math.abs(neighbor.num-shot.num)===1);
const stageEvidence = text => String(text).replace(/「[^」]*」|『[^』]*』|【[^】]*】/g,'')
  .replace(/(?:手持ち|携帯|可搬)(?:式|用)?(?:の)?(?:サーバー|収納)?ラック|\b(?:portable|handheld) (?:server |equipment )?racks?\b/gi,'');
const fixedNames = text => [...new Set(stageEvidence(text).match(fixedFurniture) ?? [])];

export function mangaStagePlanDirection(scenario) {
  const script = String(scenario ?? '');
  if (script.includes('RoomView:')) return '';
  const {shots,pageText} = stageScenario(script);
  const eligible = shots.filter(shot=>shot.eligible);
  const continuous = eligible.filter((shot,index)=>inContinuousRoom(eligible,shot,index));
  const rooms = [...new Set(continuous.map(shot=>shot.room))].map(id=>{
    const candidates = continuous.filter(shot=>shot.room===id);
    const landmarks = fixedNames([locationIn(pageText)===id?pageText:'',...candidates.map(shot=>shot.text)].join('\n'));
    return {id,landmarks,panels:candidates.map(shot=>shot.num)};
  }).filter(room=>room.landmarks.length);
  if (!rooms.length) return '';
  return `BACKGROUND PREVIZ — required top-level member "stage". Use it to map the same fixed place in at least two consecutive source panels. Candidates with authored Location and named fixed landmarks: ${JSON.stringify(rooms)}. Produce approximate 3D geometry for these repeat locations in this same response. Shape: stage={rooms:[{id,anchors:[{name,center:[x,y,z],size:[w,h,d],kind?:"wall"|"floor"}]}],shots:[{num,view:{room,from:[x,y,z],at:[x,y,z],hfov,rollDeg}}]}. Use the exact listed room ID and landmark labels. In each eligible room reuse the same landmark coordinates across all its shots. Choose only named furniture, architectural surfaces and fixtures. Exclude cast, body parts, clothing, held/loose props and portable references; do not turn an aisle or open space into a block. Estimate coherent landmark dimensions and relative positions once per room in metres; +Y is up, hfov is horizontal degrees, positive roll turns the image clockwise. Calculate a separate from, aim, focal length/field and roll for every evidenced Camera. Keep the focal contact/setting in the lens; a close crop alone does not mean no background. Skip individual shots with insufficient camera evidence, omit rooms with fewer than two consecutive usable shots, and return stage:null only when no listed room supports a useful view. Preserve all approved story, Camera, Action, effect, and lettering fields.`;
}

function normalizeStage(raw, scenario, authored) {
  const {shots:panels,pageText} = stageScenario(scenario);
  const {rooms,shots} = raw ?? {};
  if (!Array.isArray(rooms)||!rooms.length||rooms.length>8||!Array.isArray(shots)||shots.length>panels.length) return null;
  if (new Set(rooms.map(room=>room?.id)).size!==rooms.length) return null;
  try {
    const roomText = id => [locationIn(pageText)===id?pageText:'',...panels.filter(panel=>panel.room===id).map(panel=>panel.text)].join('\n');
    const normalizedRooms=rooms.map(({id,anchors})=>{
      const text = stageEvidence(roomText(id));
      const fixed = fixedNames(text);
      const eligible = authored ? anchors : anchors.filter(anchor=>{
        if (!anchor?.size || typeof anchor.name!=='string' || !text.includes(anchor.name)) return false;
        const noun = anchor.name.replace(/^(?:手前|奥|左側|右側|左|右|中央|木製)?(?:の|側の)?/,'');
        return fixed.some(name=>name.toLowerCase()===noun.toLowerCase());
      });
      return {id,anchors:eligible.map(({name,center,size,kind})=>({
        name,center,...(size===undefined?{}:{size}),...(['wall','floor'].includes(kind)?{kind}:{}),
      }))};
    });
    const eligibleShots=[];
    for (const [index,shot] of shots.entries()) {
      const {num,view}=shot;
      const room=normalizedRooms.find(item=>item.id===view.room);
      const panel=panels.find(item=>item.num===num);
      if (!room||!panel||(index>0&&shots[index-1].num>=num)) return null;
      const {from,at,hfov,rollDeg,cutaway,projection}=view;
      const cleanView={room:room.id,from,at,...(hfov===undefined?{}:{hfov}),...(rollDeg===undefined?{}:{rollDeg}),
        ...(authored&&cutaway!==undefined?{cutaway}:{}),...(projection!==undefined?{projection}:{})};
      if (!authored && (!panel.eligible || panel.room!==room.id || !room.anchors.length || !Number.isFinite(hfov))) continue;
      projectRoomView(room,cleanView);
      const floor = room.anchors.find(anchor=>anchor.kind==='floor' && anchor.size);
      const floorY = floor ? floor.center[1]+floor.size[1]/2 : 0;
      const aligned = alignRoomViewCamera(cleanView,panel.text,{floorY,requireCamera:!authored});
      if (!aligned) continue;
      projectRoomView(room,aligned);
      eligibleShots.push({num,view:aligned});
    }
    const connectedShots=eligibleShots.filter((shot,index)=>[eligibleShots[index-1],eligibleShots[index+1]].some(neighbor=>
      neighbor?.view.room===shot.view.room&&Math.abs(neighbor.num-shot.num)===1));
    if (!connectedShots.length) return null;
    return {rooms:normalizedRooms.filter(room=>connectedShots.some(shot=>shot.view.room===room.id)),shots:connectedShots};
  } catch { return null; }
}

export function normalizeMangaStage(scenario, suggested) {
  try {
    const authored=readAuthoredRoomViews(scenario);
    return normalizeStage(authored??suggested,scenario,Boolean(authored));
  } catch { return null; }
}

function stagePromptBinding(prompt) {
  return prompt.split(/\r?\n/).filter(line=>/^(?:## Panel \d|\[PAGE FRAME P\d|\[END PAGE FRAME P\d|rect=|\[\d+コマ目|\[Camera\s*[:：]|(?:Inside this frame — )?Camera:|(?:Action|Location|PageComposition|状況)\s*[:：])/.test(line)).join('\n');
}

export function createMangaStageRecord(scenario, finalPrompt, suggested) {
  const plan=normalizeMangaStage(scenario,suggested);
  const promptBinding=stagePromptBinding(finalPrompt);
  return plan&&promptBinding?{sourceScenario:scenario,promptBinding,plan}:null;
}

export function getMangaStageForPrompt(record, scenario, finalPrompt) {
  if (record?.sourceScenario!==scenario||record.promptBinding!==stagePromptBinding(finalPrompt)) return null;
  return normalizeMangaStage(scenario,record.plan);
}
