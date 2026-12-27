import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareGeminiDraft, assertGeminiDraftComplete } from '../src/lib/gemini-scenario-draft.js';
import { assertGeneratedPageComposition } from '../src/lib/manga-page-composition.js';
import { assertGeneratedScenarioCameraContract } from '../src/lib/scenario-validation.js';

const page = {
  layout:'free', heroPanels:[5], breakouts:[{panel:5,part:'花の手',into:4}], bleed:[], foregrounds:[], reason:'結末を大きく見せる',
  frames:[
    {x:.52,y:0,w:.48,h:.3}, {x:0,y:0,w:.52,h:.3},
    {x:.47,y:.3,w:.53,h:.28}, {x:0,y:.3,w:.47,h:.28},
    {x:0,y:.58,w:1,h:.42}
  ]
};
const cameras = ['正面あおりの広角', '肩越しに遠くの看板', '左下がりの斜め構図', '真横からの水平アングル。街全体', '床近くからのアオリ'];
const script = 'PageComposition: '+JSON.stringify(page)+'\n'+cameras.map((camera,i) =>
  '['+(i+1)+'コマ目: 演技]\n[Camera: '+camera+']\n状況: 店の前を走る\n花「行こう」').join('\n');
const options = {scenarioMode:'experimental-manga', sourceDirection:''};

test('Gemini: repair camera placement and a grid without changing dialogue, hero or order', () => {
  assert.throws(()=>assertGeneratedPageComposition(script,5,options),/格子/);
  assert.throws(()=>assertGeneratedScenarioCameraContract(script,'',options),/俯瞰/);
  const repaired = prepareGeminiDraft(script);
  const layout = assertGeneratedPageComposition(repaired,5,options);
  assertGeneratedScenarioCameraContract(repaired,'',options);
  assert.match(repaired,/正面アオリの広角/);
  assert.match(repaired,/床近くからのアオリ\]/);
  assert.doesNotMatch(repaired,/水平アングル/);
  assert.deepEqual(layout.heroPanels,[5]);
  assert.deepEqual(layout.breakouts,page.breakouts);
  assert.deepEqual(layout.frames[4],page.frames[4]);
  assert.ok(layout.frames.slice(0,4).every(f=>f.corners));
  const body = text => text.split('\n').filter(s=>!s.startsWith('PageComposition:')&&!s.startsWith('[Camera:'));
  assert.deepEqual(body(repaired),body(script));
  assert.equal(prepareGeminiDraft(repaired),repaired);
});

test('Gemini: respect directed geometry, elevation, negation and incomplete input', () => {
  assert.equal(prepareGeminiDraft(script,'均等なコマ割り。カメラは指定どおり'),script);
  for (const shot of ['アオリではなく肩越し','俯瞰とアオリ','アイレベル','あおり禁止','']) {
    const line = '[Camera: '+shot+']';
    assert.equal(prepareGeminiDraft(line),line);
  }
  assert.equal(prepareGeminiDraft('PageComposition: {'), 'PageComposition: {');
});

test('Gemini: a truncated final balloon array is not an intentionally silent panel', () => {
  assert.throws(()=>assertGeminiDraftComplete(script+'\nBalloonLayout: [{"speaker":"花","x":0.48,"'),
    error=>error.code==='GEMINI_INCOMPLETE_BALLOONS' && error.qualityScore<0);
  for(const tail of ['BalloonLayout: []','状況: 無言で立ち止まる','花「行こう」']) {
    assert.doesNotThrow(()=>assertGeminiDraftComplete(script+'\n'+tail));
  }
});
