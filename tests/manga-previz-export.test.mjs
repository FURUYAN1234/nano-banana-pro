import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { encode } from 'fast-png';
import { createMangaPrevizRecord, MANGA_PREVIZ_REFERENCE_ROLE, selectMangaPrevizExport } from '../src/lib/manga-previz-export.js';
import { prepareMangaBackgroundReference } from '../src/lib/manga-background-reference.js';
import { readAuthoredRoomViews } from '../src/lib/room-view.js';

const makePng = (width,height,tone=190) => {
  const bytes=encode({width,height,channels:1,data:new Uint8Array(width*height).fill(tone)});
  return {bytes,dataUrl:`data:image/png;base64,${Buffer.from(bytes).toString('base64')}`};
};
const png=makePng(20,44);
const sha256=createHash('sha256').update(png.bytes).digest('hex');
const plan={
  rooms:[
    {id:'温室',anchors:[
      {name:'花台',center:[0,.5,0],size:[1,1,.4],originalGlb:'private-original.glb'},
      {name:'前壁',center:[0,1.5,2],size:[3,3,.1],kind:'wall'},
      {name:'形状未指定',center:[0,.3,-1]},
    ],scenario:'private script'},
    {id:'別室',anchors:[{name:'棚',center:[0,0,0],size:[1,1,1]}]},
  ],
  shots:[
    {num:1,view:{room:'温室',from:[0,1,4],at:[0,.5,0],hfov:67,rollDeg:-13,cutaway:['前壁'],originalGlb:'private-and-not-printed.glb'}},
    {num:2,view:{room:'別室',from:[0,2,3],at:[0,0,0]}},
    {num:3,view:{room:'温室',from:[2,2,3],at:[0,0,0]}},
  ],
  script:'private original text',apiKey:'fixture that must never be copied',
};
const sheet={room:'温室',dataUrl:png.dataUrl,width:20,height:44,panels:[1,3],frames:[
  {num:1,x:0,y:0,width:20,height:20},
  {num:3,x:0,y:24,width:20,height:20},
]};

test('the actual reference receives a copy of only its reusable drawn positions, frames and cameras',()=>{
  const prepared=prepareMangaBackgroundReference(()=>plan,0,14,{render:()=>sheet});
  assert.equal(prepared.role,MANGA_PREVIZ_REFERENCE_ROLE);
  assert.equal(prepared.dataUrl,png.dataUrl);
  assert.match(prepared.direction,/P1, P3/);
  const record=prepared.previz;
  assert.deepEqual(record,createMangaPrevizRecord(plan,sheet));
  assert.deepEqual(record.panels.map(panel=>panel.num),[1,3]);
  assert.deepEqual(record.roomLayout.anchors.map(anchor=>anchor.name),['花台','前壁']);
  assert.deepEqual(record.panels[0].roomView,{room:'温室',from:[0,1,4],at:[0,.5,0],hfov:67,rollDeg:-13,cutaway:['前壁']});
  assert.equal(record.panels[1].roomView.hfov,55);
  assert.equal(record.panels[1].roomView.rollDeg,0);
  const serialized=JSON.stringify(record);
  assert.doesNotMatch(serialized,/private|\.glb|apiKey|別室|data:image/);
  const script=`RoomLayout: ${JSON.stringify(record.roomLayout)}\n`+record.panels.map(panel=>
    `[${panel.num}コマ目: 再利用]\nRoomView: ${JSON.stringify(panel.roomView)}\n`).join('');
  assert.deepEqual(readAuthoredRoomViews(script),{
    rooms:[record.roomLayout],shots:record.panels.map(panel=>({num:panel.num,view:panel.roomView})),
  });
  const edited=structuredClone(plan);
  edited.shots[0].view.from[0]=5;
  assert.equal(record.panels[0].roomView.from[0],0);
  assert.equal(prepareMangaBackgroundReference(()=>plan,14,14,{render:()=>sheet}),null);
});

test('browser and MCP export uniquely select the captured generation rather than other images or edited state',()=>{
  const previz=createMangaPrevizRecord(plan,sheet);
  previz.image.sha256=sha256;
  const browser={role:MANGA_PREVIZ_REFERENCE_ROLE,dataUrl:png.dataUrl,previz};
  const raw=selectMangaPrevizExport([{role:'character_reference',dataUrl:makePng(10,24).dataUrl},browser]);
  assert.deepEqual(raw,{dataUrl:png.dataUrl,record:previz});
  raw.record.panels[0].roomView.from[0]=100;
  assert.equal(previz.panels[0].roomView.from[0],0,'export must not mutate the history record');
  const assetRef={__mangaAsset:true,id:sha256,sha256,mimeType:'image/png',width:20,height:44,bytes:png.bytes.length,
    relativePath:`objects/${sha256}.png`,resourceUri:`manga://assets/${sha256}`};
  assert.deepEqual(selectMangaPrevizExport([{...browser,dataUrl:assetRef}]),{assetRef,record:previz});
  const other='a'.repeat(64);
  assert.equal(selectMangaPrevizExport([{...browser,dataUrl:{...assetRef,sha256:other,id:other}}]),null);
  assert.equal(selectMangaPrevizExport([{...browser,dataUrl:makePng(10,24).dataUrl}]),null);
  assert.equal(selectMangaPrevizExport([browser,browser]),null);
  assert.equal(selectMangaPrevizExport([{role:'edit_source',dataUrl:png.dataUrl,previz}]),null);
  assert.equal(selectMangaPrevizExport([{role:MANGA_PREVIZ_REFERENCE_ROLE,dataUrl:png.dataUrl}]),null);
  assert.equal(selectMangaPrevizExport(undefined),null);
});

test('bad frame order, redundant PNG positions and geometry for the wrong room produce no previz',()=>{
  assert.equal(createMangaPrevizRecord(plan,{...sheet,panels:[3,1]}),null);
  assert.equal(createMangaPrevizRecord(plan,{...sheet,panels:[1,2],frames:[sheet.frames[0],{...sheet.frames[1],num:2}]}),null);
  assert.equal(createMangaPrevizRecord(plan,{...sheet,frames:[sheet.frames[0],{...sheet.frames[1],y:10}]}),null);
  assert.equal(createMangaPrevizRecord(plan,{...sheet,dataUrl:sheet.dataUrl.slice(0,-16)}),null);
});
