import test from 'node:test';
import assert from 'node:assert/strict';
import { projectRoomView, buildRoomViewNotes, appendRoomViewNotes, getRoomRevealChecks } from '../src/lib/room-view.js';
import { getScenarioPanelBlocks, stripRoomViewMetadata } from '../src/lib/scenario-validation.js';

const layout = { id:'workshop', anchors:[
  {name:'cabinet', center:[0,1,1], size:[1.1,2,0.6]},
  {name:'clock', center:[0,1,-2]},
  {name:'window', center:[2,1,0]},
  {name:'south wall', kind:'wall', center:[0,1,4.5], size:[6,3,0.2]},
]};
const view = {room:'workshop', from:[0,1,4], at:[0,1,0], hfov:80};

test('moving a viewpoint reveals an occluded landmark, and turning reverses screen order',()=>{
  const front = projectRoomView(layout,view);
  assert.equal(front.find(a=>a.name==='clock').occludedBy,'cabinet');
  assert.equal(front.find(a=>a.name==='window').side,'right');
  const side = projectRoomView(layout,{...view,from:[3,1,3],at:[0,1,-1]});
  assert.equal(side.find(a=>a.name==='clock').occludedBy,undefined);
  const reverse = projectRoomView(layout,{...view,from:[0,1,-3],at:[0,1,1]});
  assert.equal(reverse.find(a=>a.name==='window').side,'left');
  assert.equal(reverse.find(a=>a.name==='cabinet').occludedBy,undefined);
});

test('elevation and explicit wall cutaways respect occluder volume, camera direction and crop',()=>{
  const high = projectRoomView(layout,{...view,from:[0,5,4],at:[0,1,-2]});
  assert.equal(high.find(a=>a.name==='clock').occludedBy,undefined);
  const outside = {...view,from:[0,1,6]};
  assert.equal(projectRoomView(layout,outside).find(a=>a.name==='clock').occludedBy,'south wall');
  assert.equal(projectRoomView(layout,{...outside,cutaway:['south wall']}).find(a=>a.name==='clock').occludedBy,'cabinet');
  assert.throws(()=>projectRoomView(layout,{...view,cutaway:['cabinet']}),/壁/);
  assert.equal(projectRoomView(layout,{...view,hfov:25}).find(a=>a.name==='window').side,'outside');
});

test('only explicitly mapped panels acquire projection notes; invalid numeric directions stop before an image call',()=>{
  const page = 'Location: Workroom\nRoomLayout: '+JSON.stringify(layout)+'\n[1コマ目: 室内]\nRoomView: '+JSON.stringify(view)+'\n[2コマ目: 別の場所]\n屋外。';
  assert.match(buildRoomViewNotes(page),/P1.*clock.*cabinet/);
  assert.doesNotMatch(buildRoomViewNotes(page),/P2/);
  assert.equal(buildRoomViewNotes('[1コマ目: 入口] 普通のカメラ指示'), '');
  assert.throws(()=>projectRoomView(layout,{...view,at:view.from}),/注視/);
  assert.throws(()=>projectRoomView(layout,{...view,hfov:180}),/画角/);
  assert.throws(()=>projectRoomView(layout,{...view,room:'different'}),/部屋/);
  assert.throws(()=>buildRoomViewNotes(page.replace('RoomLayout: {','RoomLayout: !{')),/RoomLayout/);
});

test('signed screen roll rotates landmarks even with an elevated or vertical camera; occlusion stays in world space', () => {
  const map = {id:'room', anchors:[
    {name:'ceiling lamp',center:[0,2,-4]}, {name:'floor mark',center:[0,-2,-4]},
    {name:'wall mark',center:[3,0,-4]},
  ]};
  const shot = {room:'room', from:[0,0,0],at:[0,0,-4],hfov:70};
  const sides = options => projectRoomView(map,{...shot,...options}).map(p=>p.side);
  assert.deepEqual(sides({rollDeg:90}), ['right','left','center']);
  assert.deepEqual(sides({rollDeg:-90}), ['left','right','center']);
  assert.deepEqual(sides({rollDeg:0}), ['center','center','outside']);
  const upward = {room:'room',from:[0,-5,0],at:[0,0,0],hfov:120};
  // Looking straight up with screen right at +X puts world -Z below image centre.
  assert.equal(projectRoomView(map,{...upward,rollDeg:90})[0].side,'left');
  assert.equal(projectRoomView(layout,{...view,rollDeg:37}).find(p=>p.name==='clock').occludedBy,'cabinet');
  assert.throws(()=>projectRoomView(map,{...shot,rollDeg:'90'}),/ロール/);
});

test('unspecified lens or screen roll gives sightline evidence without interpreting the authored staging', () => {
  const direction = '[Camera: 高い後方から望遠で圧縮、次は床から超広角。ダッチアングルで見上げる。]\n状況: 手が枠を越え、強パースとモーションブラー。';
  const scenario = shot => 'RoomLayout: '+JSON.stringify(layout)+'\n[1コマ目: 工房]\n'+direction+'\nRoomView: '+JSON.stringify(shot);
  const {hfov,...noLens} = view;
  for (const shot of [view, noLens, {...noLens,rollDeg:-25}]) {
    const notes=buildRoomViewNotes(scenario(shot));
    assert.match(notes,/clock.*cabinet/);
    assert.doesNotMatch(notes,/"window" (?:right|left|center|outside)/);
  }
  assert.match(buildRoomViewNotes(scenario({...view,rollDeg:0})),/"window" right/);
  const script=scenario(view);
  assert.match(getScenarioPanelBlocks(script)[0].text,/モーションブラー/);
  assert.doesNotMatch(getScenarioPanelBlocks(script)[0].text,/RoomView:/);
  assert.ok(stripRoomViewMetadata(script).includes(direction));
  const full='動作'.repeat(15800)+direction;
  const crowded=full+'台'.repeat(250);
  assert.equal(appendRoomViewNotes(crowded,script),crowded);
  const normal=appendRoomViewNotes(direction,script);
  assert.equal(appendRoomViewNotes(normal,script),normal);
});

test('a scripted long-lens reverse faces the opposite side and uses its tight field; unmeasured Dutch shots keep the free tilt', () => {
  const first={room:'workshop',from:[0,1,4],at:[0,1,0],hfov:90};
  const reverse={room:'workshop',from:[0,3,-4],at:[0,1,0],hfov:24};
  const page=['RoomLayout: '+JSON.stringify(layout),'[1コマ目: 入口]','[Camera: 入口から広角で見る。]','RoomView: '+JSON.stringify(first),
    '[2コマ目: 切り返し]','[Camera: 奥の高所から入口に望遠で振り返る。]','RoomView: '+JSON.stringify(reverse)].join('\n');
  const notes=buildRoomViewNotes(page);
  assert.match(notes,/P2[^\n]*reverse/i);
  assert.match(notes,/P2[^\n]*"window" outside/);
  const free=buildRoomViewNotes(page.replace('高所から入口に望遠','高所からダッチアングルの望遠'));
  assert.match(free,/P2[^\n]*"window" ahead/);
});

test('optical pitch follows the target, independently of camera height, field of view and signed image roll', () => {
  const rays = [
    {from:[0,8,2], at:[0,8,0]},
    {from:[0,4,2], at:[0,2,0], hfov:30},
    {from:[0,0,2], at:[0,2,0], hfov:110, rollDeg:25},
    {from:[0,0,0], at:[0,3,0], rollDeg:-25},
    {from:[0,8,0], at:[0,0,0]},
  ];
  const scenario = ['RoomLayout: '+JSON.stringify(layout), ...rays.flatMap((ray,i) =>
    ['['+(i+1)+'コマ目: 部屋]', 'RoomView: '+JSON.stringify({room:layout.id,...ray})])].join('\n');
  const notes = buildRoomViewNotes(scenario);
  assert.match(notes,/P1:[^\n]*level sightline/);
  assert.match(notes,/P2:[^\n]*looking down 45°[^\n]*horizontal field 30°/);
  assert.match(notes,/P3:[^\n]*looking up 45°[^\n]*horizontal field 110°[^\n]*image roll 25° clockwise/);
  assert.match(notes,/P4:[^\n]*looking up 90°[^\n]*image roll 25° counterclockwise/);
  assert.match(notes,/P5:[^\n]*looking down 90°/);
  assert.doesNotMatch(notes,/P1:[^\n]*(image roll|horizontal field)/);
});

test('a background estimate cannot flatten or reverse an authored low, high or eye-level shot', () => {
  const shots = [['床からアオリで見上げる。', 1], ['俯瞰で机を見下ろす。', 2], ['アイレベル。', 0]];
  for (const [camera, targetY] of shots) {
    const ray = {...view, at:[0,targetY,0]};
    const page = ['RoomLayout: '+JSON.stringify(layout), '[1コマ目: 机]',
      '[Camera: '+camera+']', 'RoomView: '+JSON.stringify(ray)].join('\n');
    const prompt = appendRoomViewNotes(camera, page);
    assert.ok(prompt.startsWith(camera));
    assert.match(prompt,/horizontal field 80°/);
    assert.doesNotMatch(prompt,/looking (?:up|down) \d+°|level sightline/);
  }
});

test('a clear sightline after stepping past an obstruction identifies the same landmark for drawing and review', () => {
  const step = (n,shot) => '['+n+'コマ目: 通路]\n[Camera: 中景の広角。]\nRoomView: '+JSON.stringify(shot);
  const first = step(1,view), second = step(2,{...view,from:[3,1,3],at:[0,1,-1]});
  const map = 'RoomLayout: '+JSON.stringify(layout)+'\n';
  const scenario = map+first+'\n'+second;
  assert.deepEqual(getRoomRevealChecks(scenario),[{panel:2,landmark:'clock',previousBlocker:'cabinet'}]);
  assert.match(buildRoomViewNotes(scenario),/P2:[^\n]*"clock"[^\n]*clear of "cabinet"/);
  assert.deepEqual(getRoomRevealChecks(map+first+'\n[2コマ目: 屋外]\n外。\n'+step(3,{...view,from:[3,1,3]})),[]);
});
