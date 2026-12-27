import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { createMangaStageRecord, getMangaStageForPrompt, mangaStagePlanDirection, normalizeMangaStage } from '../src/lib/manga-stage.js';
import { readInkFinish, setInkFinish } from '../src/lib/ink-finish.js';
import {
  buildRenderOptionsQa, readMangaBackgroundMode, setMangaBackgroundMode, setMangaBackgroundSimplification,
} from '../src/lib/render-options.js';
import { assertAppliedMcpPage, resolvePageSettings } from '../src/lib/mcp/contract.js';
import { appendRoomViewNotes, getRoomRevealChecks, projectRoomView, readAuthoredRoomViews, removeLegacyStageNotes } from '../src/lib/room-view.js';
import { buildGeminiImageApiPrompt, buildGeminiReferencePlan } from '../src/lib/gemini-image-references.js';
import { ensureWebPromptTrailingNewline } from '../src/lib/web-prompt-chunks.js';
import {
  assertImagePromptBudget, normalizeImagePromptForMultipart, OPENAI_IMAGE_PROMPT_MAX_CHARS,
} from '../src/lib/image-prompt-budget.js';

const room = {id:'時計工房', anchors:[
  {name:'作業台', center:[0,1,1], size:[1.1,2,0.6]},
  {name:'柱時計', center:[0,1,-2], size:[0.2,1.2,0.2]},
  {name:'窓', center:[2,1,0], size:[0.5,0.8,0.1]},
]};
const front = {room:room.id, from:[0,1,4], at:[0,1,0], hfov:80, rollDeg:0};
const reveal = {...front, from:[3,1,3], at:[0,1,-1], rollDeg:-17};
const reverse = {...front, from:[0,1,-3], at:[0,1,1], hfov:48, rollDeg:undefined};
const frames = [
  {title:'工房の入口', camera:'入口から低い広角。', action:'澪が作業台へ進む。', line:'澪「止まってる？」', view:front},
  {title:'時計の発見', camera:'横から広角。反時計回り17度のダッチアングル。', action:'遥が作業台の端を回る。柱時計の針は十一時に止まっている。', line:'遥「十一時だ。」', view:reveal},
  {title:'無言の間', camera:'指先の接写。', action:'真っ白な余白に澪の手が止まる。', line:'セリフなし'},
  {title:'切り返し', camera:'工房の奥から望遠のダッチアングル。', action:'澪が振り返る。手が枠を越え、指先だけ局所モーションブラー。', line:'澪「誰かいる。」', view:reverse},
];
const scenario = 'Location: 時計工房\nRoomLayout: ' + JSON.stringify(room) + '\n' + frames.map((f,i) =>
  [`[${i+1}コマ目: ${f.title}]`, `[Camera: ${f.camera}]`, '[EMOTION: NORMAL]', `状況: ${f.action}`, f.line,
    ...(f.view ? ['RoomView: '+JSON.stringify(f.view)] : [])].join('\n')).join('\n');
const rawPrompt = [
  '- Render a rich physical setting with meaningful environmental anchors and layered foreground, midground, and background; do not default to empty walls, flat gradients, or generic blank rooms unless physical emptiness is explicitly requested.',
  '- 意味のある環境の手掛かりと前景・中景・背景の層を豊かに描く。物理的な空虚さの明示指定がなければ、空の壁・平坦なグラデーション・無個性な空室へ簡略化しない。',
  ...frames.flatMap((f,i) => [`## Panel ${i+1}`, `Camera: ${f.camera}`, `Action: ${f.action}`,
    `Dialogue: ${f.line}`, 'ACTOR MEDIUM: NORMAL 白黒の人物。']),
].join('\n')+'\n';

test('authored RoomLayout and RoomView retain the existing projection and use only a continuous location for the 3D reference', () => {
  const authored = readAuthoredRoomViews(scenario);
  assert.deepEqual(authored.shots.map(shot => shot.num), [1,2,4]);
  const landmark = (view, name) => projectRoomView(room, view).find(item => item.name === name);
  assert.equal(landmark(front, '柱時計').occludedBy, '作業台');
  assert.equal(landmark(reveal, '柱時計').occludedBy, undefined);
  assert.equal(landmark(front, '窓').side, 'right');
  assert.deepEqual(getRoomRevealChecks(scenario), [{panel:2, landmark:'柱時計', previousBlocker:'作業台'}]);
  const prompt = appendRoomViewNotes(rawPrompt, scenario);
  assert.match(prompt, /P1[^\n]*"柱時計"[^\n]*centre hidden by "作業台"/);
  assert.doesNotMatch(prompt, /P3[^\n]*landmark/);
  assert.doesNotMatch(prompt, /^\[3D STAGE\]/);
  const record = createMangaStageRecord(scenario, prompt);
  assert.deepEqual(record.plan.shots.map(shot=>shot.num), [1,2]);
  assert.deepEqual(getMangaStageForPrompt(JSON.parse(JSON.stringify(record)), scenario, prompt), record.plan);
  assert.equal(getMangaStageForPrompt(record, scenario.replace('無言の間','休符'), prompt), null);
  assert.equal(getMangaStageForPrompt(record, scenario, prompt.replace('入口から低い広角。','望遠へ変更。')), null);
  assert.equal(removeLegacyStageNotes('[3D STAGE]\nold trial note\n[END 3D STAGE]\n'+rawPrompt), rawPrompt);
});

test('a native optional stage uses literal locations and fixed scenery, with safe rejection of incomplete or invalid data', () => {
  const unmarked = scenario.replace(/^Room(?:Layout|View):[^\n]*\n?/gm,'');
  const authoredRoom= {...room, anchors:room.anchors.slice(0,2)};
  const candidate = {rooms:[authoredRoom],shots:[front,reveal].map((view,i)=>({num:i+1,view}))};
  assert.equal(mangaStagePlanDirection(scenario), '');
  assert.match(mangaStagePlanDirection(unmarked), /at least two consecutive source panels/);
  assert.equal(mangaStagePlanDirection(unmarked.replace(/^Location:.*\n/, '')), '');
  const aligned=normalizeMangaStage(unmarked,candidate);
  assert.equal(aligned.shots[0].view.at,front.at);
  assert.ok(aligned.shots[0].view.from[1]<front.at[1]);
  assert.deepEqual(aligned.shots[1],candidate.shots[1]);
  assert.deepEqual(normalizeMangaStage(unmarked,aligned),aligned);
  assert.equal(normalizeMangaStage(unmarked.replace('状況: 遥が','場所: 駅\n状況: 遥が'), candidate), null);
  assert.equal(normalizeMangaStage(unmarked.replace('状況: 遥が','状況: 別室へ。遥が'), candidate), null);
  assert.deepEqual(normalizeMangaStage(unmarked, {...candidate, rooms:[room]}), aligned, 'an inferred window is dropped');
  assert.equal(normalizeMangaStage(unmarked), null, 'legacy route does not invent geometry');
  for (const invalid of [
    {...candidate, shots:candidate.shots.slice(1)},
    {...candidate, shots:[...candidate.shots].reverse()},
    {...candidate, rooms:[authoredRoom,{...authoredRoom}]},
    {...candidate, shots:[{num:1, view:{...front, hfov:180}}, ...candidate.shots.slice(1)]},
    {...candidate, shots:[{num:1, view:{...front, at:front.from}}, ...candidate.shots.slice(1)]},
  ]) assert.equal(normalizeMangaStage(unmarked,invalid), null);
});

test('overlapping anchor boxes leave occlusion uncertain instead of asserting an incorrect order', () => {
  const crowded = {...room, anchors:[
    {name:'鉢列',center:[0,1,1],size:[1,1,2]},
    {name:'苗棚',center:[0,1,1.4],size:[1,1,1.7]},
  ]};
  const plants=projectRoomView(crowded,front).find(item=>item.name==='鉢列');
  assert.equal(plants.depthUncertain,true);
  assert.equal(plants.occludedBy,undefined);
});

test('old backgrounds resolve at the same precedence as modern MCP settings', () => {
  assert.equal(resolvePageSettings({}, {}).backgroundMode, 'auto');
  assert.equal(resolvePageSettings({backgroundSimplification:false}, {}).backgroundMode, 'detailed');
  assert.equal(resolvePageSettings({backgroundSimplification:true}, {}).backgroundMode, 'simplified');
  assert.equal(resolvePageSettings({backgroundSimplification:true}, {backgroundMode:'auto'}).backgroundMode, 'auto');
  assert.equal(resolvePageSettings({backgroundMode:'auto'}, {backgroundSimplification:false}).backgroundMode, 'detailed');
  assert.equal(resolvePageSettings({backgroundMode:'detailed',backgroundSimplification:true}, {}).backgroundMode, 'detailed');
  assert.equal(readMangaBackgroundMode(setMangaBackgroundSimplification(rawPrompt,true)), 'simplified');
  assert.throws(()=>resolvePageSettings({}, {backgroundMode:'force'}), {code:'INVALID_SETTINGS'});
  assert.throws(()=>resolvePageSettings({colorMode:'color'}, {inkFinish:'bold'}), {code:'INVALID_SETTINGS'});
});

test('MCP previz defaults on, accepts an explicit page override and rejects non-booleans', () => {
  assert.equal(resolvePageSettings(undefined, undefined).previzEnabled, true);
  assert.equal(resolvePageSettings({previzEnabled:false}, {}).previzEnabled, false);
  assert.equal(resolvePageSettings({previzEnabled:false}, {previzEnabled:true}).previzEnabled, true);
  assert.equal(resolvePageSettings({previzEnabled:true}, {previzEnabled:false}).previzEnabled, false);
  assert.throws(()=>resolvePageSettings({}, {previzEnabled:'false'}), {code:'INVALID_SETTINGS'});
});

test('API generation omits the stage reader and progress when previz is off, retaining the stage record', () => {
  const workflow = readFileSync(new URL('../src/hooks/useMangaWorkflow.js', import.meta.url), 'utf8');
  const binding = workflow.match(/await generateImageCandidate\(currentPrompt, (\{\s*readBackgroundStage:[^}]+\})\)/)?.[1];
  assert.ok(binding);
  assert.match(workflow, /const \[previzEnabled, setPrevizEnabled\] = useState\(true\)/);
  assert.match(workflow, /setPrevizEnabled\(settings\.previzEnabled !== false\)/);
  assert.match(workflow, /engine:effectiveEngine,useBackground360:bg360Enabled,previzEnabled,/);
  const record = createMangaStageRecord(scenario, rawPrompt);
  const state = {promptAssemblyRunRef:{stage:record},generationScenario:scenario,editablePrompt:rawPrompt,
    generationSignal:new AbortController().signal,updatePrevizProgress:()=>{},
    getMangaStageForPrompt};
  const enabled = runInNewContext(`(${binding})`, {...state,previzEnabled:true});
  const disabled = runInNewContext(`(${binding})`, {...state,previzEnabled:false});
  assert.deepEqual(enabled.readBackgroundStage(),record.plan);
  assert.equal(enabled.onBackgroundProgress,state.updatePrevizProgress);
  assert.equal(disabled.readBackgroundStage,null);
  assert.equal(disabled.onBackgroundProgress,undefined);
  assert.equal(disabled.backgroundSignal,state.generationSignal);
  assert.equal(state.promptAssemblyRunRef.stage,record);
});

test('manual ordering and the resolved MCP override keep dialogue, camera, actor medium and stage intact', () => {
  const detailed = setMangaBackgroundMode(rawPrompt,'detailed');
  const record = createMangaStageRecord(scenario, detailed);
  const auto = setMangaBackgroundMode(detailed, 'auto');
  assert.equal(readMangaBackgroundMode(auto),'auto');
  assert.match(buildRenderOptionsQa(auto), /AUTOMATIC BACKGROUND CHECK/);
  assert.match(auto,/^- AUTO BG:/m);
  assert.doesNotMatch(auto,/^- Render a rich physical setting/m);
  assert.equal(setMangaBackgroundMode(auto,'detailed'), detailed);
  assert.deepEqual(getMangaStageForPrompt(record, scenario, auto), record.plan);

  const manual = setInkFinish(setMangaBackgroundMode(detailed,'simplified'), 'bold', 'monochrome');
  const settings=resolvePageSettings({colorMode:'monochrome',backgroundSimplification:false},
    {backgroundMode:'simplified',inkFinish:'bold'});
  const page={id:'workroom',kind:'manga',panelCount:4,settings:settings};
  const job={project:{pages:[page],settings:{}},projectId:'test-book',pageId:page.id,operation:'image'};
  const mcp = setInkFinish(setMangaBackgroundMode(rawPrompt,settings.backgroundMode),settings.inkFinish,settings.colorMode);
  const state={bookPageContext:{
    projectId:job.projectId,pageId:job.pageId,kind:page.kind,panelCount:page.panelCount,
    presentation:{},appliedSettings:settings,appliedEngine:'gemini',assetSignature:[],appliedImages:[],
  },settings:{...settings,engine:'gemini'},images:[],finalPrompt:mcp};
  assert.equal(assertAppliedMcpPage(job,state),true);
  assert.throws(()=>assertAppliedMcpPage(job,{...state,settings:{...state.settings,backgroundMode:'auto'}}), {code:'PAGE_SETTINGS_STALE'});
  for (const prompt of [manual,mcp]) {
    assert.equal(readInkFinish(prompt),'bold');
    assert.equal(readMangaBackgroundMode(prompt),'simplified');
    assert.deepEqual(getMangaStageForPrompt(record, scenario, prompt), record.plan);
    assert.match(prompt,/AI SCENE EDITOR.*EACH panel independently/);
    assert.match(buildRenderOptionsQa(prompt),/BACKGROUND-ONLY MODE CHECK/);
    for (const label of ['Camera','Action','Dialogue','ACTOR MEDIUM']) {
      const lines = new RegExp('^'+label+':[^\\n]*$','gm');
      assert.deepEqual(prompt.match(lines),rawPrompt.match(lines));
    }
    const disabled = setInkFinish(setMangaBackgroundMode(prompt,'detailed'),'standard','monochrome');
    assert.equal(disabled,detailed);
    assert.equal(readInkFinish(setInkFinish(prompt,'bold','color')),'standard');
  }
});

test('the combined prompt respects the multipart 32,000-character limit without cutting authored text', () => {
  const adorn = prompt => setInkFinish(setMangaBackgroundMode(prompt,'simplified'),'airy','monochrome');
  const base = adorn(rawPrompt);
  const withNotes = prompt => appendRoomViewNotes(prompt, scenario, {enforceOpenAIBudget:false});
  const measured = normalizeImagePromptForMultipart(withNotes(base)+'\n').length;
  const nearLimit = base + '余'.repeat(OPENAI_IMAGE_PROMPT_MAX_CHARS-measured);
  assert.equal(assertImagePromptBudget(normalizeImagePromptForMultipart(withNotes(nearLimit)+'\n')).length,32000);
  assert.match(appendRoomViewNotes(nearLimit,scenario), /ROOM VIEW NOTES/);
  const overLimit = nearLimit+'白';
  assert.equal(appendRoomViewNotes(overLimit,scenario), overLimit, 'optional notes must yield without truncating authored text');
  assert.throws(()=>assertImagePromptBudget(normalizeImagePromptForMultipart(withNotes(overLimit)+'\n')), {code:'IMAGE_PROMPT_BUDGET',promptLength:32001});
});

test('manual and MCP preparation preserve room notes and apply the text budget only to the OpenAI path', () => {
  const workflow = readFileSync(new URL('../src/hooks/useMangaWorkflow.js',import.meta.url),'utf8');
  const helpers = workflow.slice(workflow.indexOf('  const prepareFinalPrompt = '),workflow.indexOf('  let webCopyPartLengths = '));
  const finalPrompt=setInkFinish(setMangaBackgroundMode(rawPrompt,'detailed'),'relief','monochrome');
  const bind = (settings) => {
    const scope = {
      scenario,finalPrompt,bookPageContextRef:{current:settings?{appliedSettings:settings}:null},
      setDrawingPaperLine,drawingPaper:{profile:'original'},
      assertImagePromptBudget,normalizeImagePromptForMultipart, readMangaBackgroundMode,setMangaBackgroundMode,
      readInkFinish,setInkFinish,colorMode:'monochrome',buildGeminiImageApiPrompt,getGeminiPageReferences:()=>buildGeminiReferencePlan(),
      appendRoomViewNotes,ensureWebPromptTrailingNewline,getCurrentPromptProviderFamily:()=>'gemini',
      PROMPT_PROVIDER_FAMILIES:{CHATGPT:'chatgpt'},isExperimentalPage:()=>false,inferImageQualityMode:()=>'single-image',
      applyOpenAIImageEngineWatermark:text=>text, buildOpenAIReferencePlan:()=>({}),appendOpenAIWebReferencePrompt:text=>text,
      images:[],bg360Image:null,bg360Enabled:false,referenceAssetsRef:{current:[]},
      openAIImageQuality:'max',styleJson:null,punchlineType:'Auto',getBuiltinPanelMediumReference:()=>null,
    };
    return new Function(...Object.keys(scope),helpers+'return {prepareFinalPrompt,prepareWebCopyPrompt};')(...Object.values(scope));
  };
  const manual=bind(), mcp=bind(resolvePageSettings({}, {
    colorMode:'monochrome', inkFinish:'relief', backgroundMode:'detailed',
  }));
  const prepared=mcp.prepareFinalPrompt(rawPrompt);
  assert.equal(readInkFinish(prepared),'relief');
  assert.equal(readMangaBackgroundMode(prepared),'detailed');
  assert.equal(prepared,manual.prepareFinalPrompt(rawPrompt));
  assert.equal(manual.prepareWebCopyPrompt(prepared),prepared);
  assert.match(prepared,/\[ROOM VIEW NOTES/);
  assert.doesNotMatch(prepared,/^\[3D STAGE\]/);
  const longPrompt=rawPrompt+'\nAction: '+ '灯'.repeat(OPENAI_IMAGE_PROMPT_MAX_CHARS);
  const longGemini=mcp.prepareFinalPrompt(longPrompt,{providerFamily:'gemini'});
  assert.ok(normalizeImagePromptForMultipart(longGemini).length>OPENAI_IMAGE_PROMPT_MAX_CHARS);
  assert.ok(longGemini.includes(longPrompt));
  assert.match(longGemini,/\[ROOM VIEW NOTES/);
  assert.throws(()=>mcp.prepareFinalPrompt(longPrompt,{providerFamily:'chatgpt'}),{code:'IMAGE_PROMPT_BUDGET'});
});

test('authored and STEP3 background cameras correct pitch, lens and roll before computing the visible landmarks', () => {
  const stageRoom={id:'温室',anchors:[{name:'花台',center:[0,.6,0],size:[1,1.2,1]}]};
  const at=[1,2,1];
  const conflicting={room:stageRoom.id,from:[3,2,5],at,hfov:85,rollDeg:-18};
  const shots=[
    {num:1,camera:'作業台の真上90度。光軸を鉛直真下に固定。木目は平行。水平画角47度。',view:conflicting},
    {num:2,camera:'ナギの右後方から35mm換算で135mmの望遠で俯瞰。',view:conflicting},
    {num:3,camera:'ナギの左前方、床から20mmの広角で仰角15度のアオリ。魚眼歪みなし。',view:{...conflicting,hfov:15,from:[3,3,5]}},
    {num:4,camera:'俯角23度、時計回り18度のダッチアングル。',view:conflicting},
    {num:5,camera:'アイレベル。水平画角42度。明示的な正投影。',view:{...conflicting,from:[3,3,5],rollDeg:0}},
    {num:6,camera:'方向・角度とも不明のダッチアングル。',view:{...conflicting,rollDeg:0}},
  ];
  const base='Location: 温室\n';
  const script=shots.map(({num,camera})=>'['+num+'コマ目: 温室]\n[Camera: '+camera+']\n状況: 花台を整える。');
  const plain=base+script.join('\n');
  const authored=base+'RoomLayout: '+JSON.stringify(stageRoom)+'\n'+script.map((body,index)=>body+'\nRoomView: '+JSON.stringify(shots[index].view)).join('\n');
  const suggested={rooms:[stageRoom],shots:shots.map(({num,view})=>({num,view}))};
  const normalized=normalizeMangaStage(authored);
  assert.deepEqual(normalizeMangaStage(plain,suggested),normalized);
  assert.deepEqual(normalized.shots.map(({num})=>num),[1,2,3,4,5]);
  const angle = ({from,at})=>Math.round(Math.atan2(at[1]-from[1],Math.hypot(at[0]-from[0],at[2]-from[2]))*180/Math.PI);
  const focalDistance=({from,at})=>Math.hypot(...from.map((point,i)=>point-at[i]));
  const views=normalized.shots.map(({view})=>view);
  assert.deepEqual(views.map(angle),[-90,-25,15,-23,0]);
  assert.deepEqual(views.map(v=>Math.round(v.hfov)),[47,15,84,85,42]);
  assert.equal(views[3].rollDeg,18);
  assert.equal(views[4].projection,'orthographic');
  assert.deepEqual([views[0].from[0],views[0].from[2]],[at[0],at[2]]);
  for (const [index,view] of views.entries()) {
    assert.deepEqual(view.at,at);
    assert.ok(Math.abs(focalDistance(view)-focalDistance(shots[index].view))<1e-6);
    if (index>0) assert.equal(Math.sign(view.from[0]-at[0]),1,'retain camera azimuth in world space');
  }
  const notes=appendRoomViewNotes('approved',authored);
  assert.match(notes,/P1:[^\n]*looking down 90°[^\n]*horizontal field 47°/);
  assert.match(notes,/P2:[^\n]*looking down 25°[^\n]*horizontal field 15.2°/);
  assert.match(notes,/P3:[^\n]*looking up 15°[^\n]*horizontal field 84°/);
  assert.match(notes,/P4:[^\n]*looking down 23°[^\n]*18° clockwise/);
  assert.match(notes,/P5:[^\n]*level sightline[^\n]*orthographic image/);
  assert.doesNotMatch(notes,/^P6:/m);
});


test('auto-stage accepts named server racks and built-in shelving as fixed objects',()=>{
  const location='サーバー室';
  const script=[
    'Location: '+location,
    '[1コマ目]','[Camera: 作業場所の真上90度。広角。]','状況: サーバーラックとラックに沿って保守員が歩く。',
    '[2コマ目]','[Camera: 低い位置から広角アオリ。]','状況: 作り付けの棚の横で携帯用ラックを持つ。',
  ].join('\n');
  const names=['サーバーラック','ラック','作り付けの棚','携帯用ラック','保守員'];
  const anchors=names.map((name,index)=>({name,center:[index,.8,0],size:[.5,1.6,.5]}));
  const shots=[1,2].map(num=>({num,view:{room:location,from:[0,1,3],at:[0,1,0],hfov:80,rollDeg:0}}));
  const direction=mangaStagePlanDirection(script);
  assert.match(direction,/"landmarks":\["サーバーラック","ラック","作り付けの棚"\]/);
  assert.deepEqual(normalizeMangaStage(script,{rooms:[{id:location,anchors}],shots}).rooms[0].anchors.map(item=>item.name),names.slice(0,3));
  assert.doesNotMatch(mangaStagePlanDirection(scenario.replace(/^Room(?:Layout|View):[^\n]*\n?/gm,'')),/ラック|作り付け/);
});
import {setDrawingPaperLine} from '../src/lib/drawing-paper.js';
