import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyCameraElevation, getPanelShotExecution } from '../src/lib/composition-variety.js';
import { assertGeneratedScenarioCameraContract } from '../src/lib/scenario-validation.js';
import { requestSafeScenario } from '../src/lib/location-policy.js';
import { alignRoomViewCamera } from '../src/lib/room-camera-alignment.js';

const scenario = camera => Array.from({ length: 4 }, (_, i) => `[${i + 1}コマ目]\n[Camera: ${i === 2 ? camera : '右上から見下ろす広角'}]\n[EMOTION: NORMAL]\n状況: 成人の作業員が箱を確認する。\n作業員「確認します。」`).join('\n');

test('relative camera origins accept full front/rear azimuth names without requiring a stock projection phrase', () => {
  for (const height of ['低', '高']) for (const direction of ['右前方', '左前方', '右後方', '左後方']) {
    const camera = `作業台の天面より${height}い${direction}からの広角。成人の作業員と持った箱を大きく捉える。`;
    assert.equal(classifyCameraElevation(camera), height === '低' ? 'low' : 'high', camera);
    assert.doesNotThrow(() => assertGeneratedScenarioCameraContract(scenario(camera), '', { scenarioMode: 'four-panel' }));
    const cue = getPanelShotExecution(camera, { compact: true });
    assert.match(cue, /指定角を弱めず強めない|指定高\/角度\/体格を保持/);
    assert.match(cue, /広角|近遠/);
  }
});

test('relative actor/prop height, rejected placement and real eye-level do not authorize a generated camera', () => {
  for (const camera of ['箱が座面より低い右前方に置かれている。', '人物が座面より低い右前方から箱を押す。',
    '人物は天面より高い左前方から手を伸ばす。', '座面より低い右前方からは撮らない。正面の中景。',
    '座面より低い右前方からの広角だが、座った人物のアイレベルで撮る。']) {
    assert.throws(() => assertGeneratedScenarioCameraContract(scenario(camera), camera, { scenarioMode: 'four-panel' }), { code: 'CAMERA_CONTRACT' }, camera);
  }
});

test('relative origins also accept a front/back direction without a side and a leading diagonal modifier', () => {
  for (const height of ['低', '高']) for (const direction of ['前方', '後方', '斜め右前方', '斜め左後方']) {
    assert.equal(classifyCameraElevation(`基準面より${height}い${direction}からの広角。`), height === '低' ? 'low' : 'high');
  }
  for (const camera of ['人物が基準面より低い前方から箱を押す。', '人物は基準面より高い斜め右前方から手を伸ばす。', '基準面より低い斜め右前方からは撮らない。']) {
    assert.equal(classifyCameraElevation(camera), 'unspecified');
  }
});

test('an actor relative clause can precede the camera origin, but actor peeking alone is not a camera', () => {
  assert.equal(classifyCameraElevation('人物が座る作業台より低い右前方からの広角。'), 'low');
  assert.equal(classifyCameraElevation('カメラは作業台より高い左前方から撮影する。'), 'high');
  assert.equal(classifyCameraElevation('人物が作業台より低い右前方からのぞく。'), 'unspecified');
});

test('a relative height followed by a comma and an explicit shot is a usable camera origin', () => {
  const high = '来館者用コメント端末の高さより少し上、左前斜めからの広角。右手前の人物を大きく、左奥の人物と端末を小さく置く。';
  assert.equal(classifyCameraElevation(high), 'high');
  assert.doesNotThrow(() => assertGeneratedScenarioCameraContract(scenario(high)));
  assert.equal(classifyCameraElevation('机の高さよりわずかに下、右後方からの望遠。'), 'low');
  assert.equal(classifyCameraElevation('目線の高さよりやや上、左前方から撮影する。'), 'high');
  for (const camera of [
    '人物の手は端末の高さより少し上、左前斜めから端末へ伸びる。',
    '端末の高さより少し上、左前斜めからの広角は使わない。正面から捉える。',
    '端末の高さより少し上、左前斜めからの広角。座った人物のアイレベルで撮る。',
  ]) assert.throws(() => assertGeneratedScenarioCameraContract(scenario(camera)), {code:'CAMERA_CONTRACT'}, camera);
});

test('a close crop after a relative height and azimuth keeps its high or low camera', () => {
  for (const [camera, height, projection] of [
    ['作業台の高さより少し上、右斜めからの寄り。手がボタンに触れる場面。', 'high', /look down from/],
    ['棚板の高さよりわずかに下、左前方からの寄りで工具を捉える。', 'low', /look up: chin/],
  ]) {
    assert.equal(classifyCameraElevation(camera), height, camera);
    assert.doesNotThrow(() => assertGeneratedScenarioCameraContract(scenario(camera)));
    const execution = getPanelShotExecution(camera);
    assert.match(execution, /tight crop on focal subject/);
    assert.match(execution, projection);
  }
});

test('a graded relative height directly before the azimuth preserves elevation and close framing', () => {
  for (const [camera, expected] of [
    ['作業台の天面より少し高い右前方からの寄り。手元を大きく捉える。', 'high'],
    ['棚板よりもわずかに低い左後方からの寄り。', 'low'],
    ['前コマよりやや高い右前方からの中景。', 'high'],
    ['基準面よりほんの少し低い斜め左前方から、工具を大きく写す。', 'low'],
    ['作業台より少し高い左前方から広角で捉える。', 'high'],
    ['作業台より高い左前方から望遠で撮る。', 'high'],
    ['作業台より少し低い右前方から測定器を捉える。', 'low'],
    ['作業台より少し高い右前方からの寄り。高い棚へ仰角15度で撮る。', 'low'],
  ]) {
    assert.equal(classifyCameraElevation(camera), expected, camera);
    assert.doesNotThrow(() => assertGeneratedScenarioCameraContract(scenario(camera)));
    assert.match(getPanelShotExecution(camera), expected === 'high' ? /look down from/ : /look up: chin/);
    if (camera.includes('寄り')) assert.match(getPanelShotExecution(camera), /tight crop on focal subject/);
  }
});

test('a relative height with a modifier still needs a current, affirmative camera origin', () => {
  for (const camera of [
    '箱は台面よりやや高い右前方に置く。標準レンズ。',
    '人物が棚板より少し低い右前方から道具を押す。正面の中景。',
    '棚板よりわずかに高い右前方からのぞく人物の顔を正面で撮る。',
    '棚板より少し低い斜め右前方からのぞく人物の顔を正面で撮る。',
    '台面より少し高い右前方からの寄りではなく、広角で撮る。',
    '台面よりやや低い右前方からは撮らない。正面の中景。',
  ]) {
    assert.equal(classifyCameraElevation(camera), 'unspecified', camera);
    assert.throws(() => assertGeneratedScenarioCameraContract(scenario(camera)), {code:'CAMERA_CONTRACT'}, camera);
  }
  const eye = '台面より少し高い右前方からの寄り。光軸は人物のアイレベル。';
  assert.equal(classifyCameraElevation(eye), 'eye');
  assert.throws(() => assertGeneratedScenarioCameraContract(scenario(eye)), {code:'CAMERA_CONTRACT'});
});

test('the shared elevation gives previz a shallow physical pitch without moving its aim or reversing its azimuth', () => {
  const view = {room:'workshop',from:[3,2,-4],at:[0,2,0],hfov:48,rollDeg:0};
  for (const [height, direction] of [['高',1], ['低',-1]]) {
    const panel = `[Camera: 作業台の天面より少し${height}い右前方からの寄り。]`;
    const aligned = alignRoomViewCamera(view, panel, {requireCamera:true});
    assert.deepEqual(aligned.at, view.at);
    assert.equal(aligned.hfov, view.hfov);
    assert.equal(aligned.rollDeg, view.rollDeg);
    const delta = aligned.from.map((coordinate,index)=>coordinate-aligned.at[index]);
    assert.equal(Math.sign(delta[0]), 1);
    assert.equal(Math.sign(delta[2]), -1);
    assert.ok(Math.abs(delta[0]/delta[2] + 0.75) < 1e-6);
    assert.ok(Math.abs(Math.atan2(delta[1],Math.hypot(delta[0],delta[2])) * 180 / Math.PI - 10*direction) < 1e-6);
  }
});

test('close framing alone or a rejected relative close shot cannot set camera elevation', () => {
  for (const camera of [
    '右斜めからの寄り。手元だけを捉える。',
    '作業台の高さより少し上、右斜めからの寄りは使わない。正面の中景。',
    '工具は棚板の高さより少し下、左側の手前寄りに置く。正面から撮る。',
    '作業台の高さより少し上、右斜めからの寄り。カメラはアイレベル。',
  ]) {
    assert.throws(() => assertGeneratedScenarioCameraContract(scenario(camera)), { code: 'CAMERA_CONTRACT' }, camera);
  }
});

test('eye height used as a relative benchmark does not make the shot eye-level', () => {
  for (const [camera, expected] of [
    ['客席前列、人物の正面で目の高さよりわずかに低い位置から丸眼鏡と口元へ見上げる浅いアオリ、望遠寄り。', 'low'],
    ['目線の高さよりも少し高い位置から見下ろす浅い俯瞰。', 'high'],
    ['視線の高さよりやや上の位置から俯瞰する。', 'high'],
    ['目の高さよりほんの少し下から見上げる。', 'low'],
  ]) {
    assert.equal(classifyCameraElevation(camera), expected, camera);
    assert.doesNotThrow(() => assertGeneratedScenarioCameraContract(scenario(camera)));
    assert.match(getPanelShotExecution(camera), expected === 'low' ? /look up: chin/ : /look down from/);
  }
});

test('an actual eye-level camera remains eye-level even when another clause compares heights', () => {
  for (const camera of ['目の高さから正面の中景。', '人物と同じ目線の高さで撮影する。',
    '目の高さよりわずかに低い位置の小道具も入れ、カメラはアイレベルで撮影する。']) {
    assert.equal(classifyCameraElevation(camera), 'eye', camera);
    assert.throws(() => assertGeneratedScenarioCameraContract(scenario(camera)), { code: 'CAMERA_CONTRACT' });
  }
});

test('discarding a relative origin keeps eye height a benchmark instead of promoting it to eye level', () => {
  const camera = '目の高さより高い右後方から30度俯瞰';
  assert.equal(classifyCameraElevation(camera), 'high');
  assert.match(getPanelShotExecution(camera), /look down from/);
  assert.doesNotThrow(() => assertGeneratedScenarioCameraContract(scenario(camera)));
  for (const rejected of [
    '視線の高さより少し低い斜め右前方からのぞく人物を正面で写す。',
    '目の高さよりやや高い右後方からの寄りは使わない。正面の望遠。',
  ]) {
    assert.equal(classifyCameraElevation(rejected), 'unspecified', rejected);
    assert.throws(() => assertGeneratedScenarioCameraContract(scenario(rejected)), {code:'CAMERA_CONTRACT'}, rejected);
  }
  assert.equal(classifyCameraElevation('目の高さから右後方の寄り。'), 'eye');
  assert.equal(classifyCameraElevation('目の高さより高い右後方からの寄りは使わない。アイレベルで撮る。'), 'eye');
});

test('an upward shot can start at a position close to the floor or ground', () => {
  for (const camera of [
    '床に近い位置から左前斜めへ仰ぎ、広角で全身を捉える。',
    '地面に近い撮影位置から斜め右後方に仰いで、荷物を持つ作業員を捉える。',
  ]) {
    assert.equal(classifyCameraElevation(camera), 'low', camera);
    assert.doesNotThrow(() => assertGeneratedScenarioCameraContract(scenario(camera)));
    assert.match(getPanelShotExecution(camera), /floor-level camera below faces.*look up: chin/);
  }
});

test('a near-floor object, gaze, or rejected upward direction does not specify the shot', () => {
  for (const camera of [
    '床に近い位置からランプで照らす。正面の広角。',
    '床に近い位置から人物が左前斜めへ仰ぎ、棚を見る。広角で全身を捉える。',
    '床に近い位置から左前斜めへ仰がない。正面の中景。',
  ]) {
    assert.equal(classifyCameraElevation(camera), 'unspecified', camera);
    assert.throws(() => assertGeneratedScenarioCameraContract(scenario(camera)), { code: 'CAMERA_CONTRACT' });
  }
});

test('the gaze modifying a filmed actor does not compete with camera pitch', () => {
  const low = '卓上より低い左前方からのローアングル。モニターの側面と、画面を見下ろす作業員の顔を斜めに捉える。';
  const high = '天井隅の右後方からのハイアングル。棚を見上げた作業員の横顔を画面の端に収める。';
  assert.equal(classifyCameraElevation(low), 'low');
  assert.equal(classifyCameraElevation(high), 'high');
  assert.doesNotThrow(() => assertGeneratedScenarioCameraContract(scenario(low)));
  assert.match(getPanelShotExecution(low), /look up: chin/);
  assert.doesNotMatch(getPanelShotExecution(low), /look down from/);
  assert.equal(classifyCameraElevation('画面を見下ろす人物の顔を正面から捉える。'), 'unspecified');
  assert.equal(classifyCameraElevation('床近くから展示物を見下ろす。'), 'high');
  for (const conflict of [
    'ローアングルと俯瞰を同じ画面に指定する。',
    'ローアングル。上から見下ろす作業員の顔を捉える。',
    'ローアングル。天井カメラが画面を見下ろす作業員の顔を捉える。',
    'ローアングル。画面を見下ろす位置から作業員の顔を捉える。',
  ]) {
    assert.equal(classifyCameraElevation(conflict), 'unspecified', conflict);
    assert.throws(() => assertGeneratedScenarioCameraContract(scenario(conflict)), {code:'CAMERA_CONTRACT'});
  }
});

test('the existing provider retry gate accepts a valid relative origin unchanged after one response', async () => {
  const accepted = scenario('作業台の天面より低い右前方からの広角。成人の作業員と箱を捉える。');
  let requests = 0;
  const result = await requestSafeScenario({ initialPrompt: 'A neutral workshop scene', maxAttempts: 3,
    requestScenario: async () => { requests++; return { text: JSON.stringify({ location: '工房', scenario: accepted }) }; },
    parseScenario: response => JSON.parse(response.text),
    validateScenario: parsed => assertGeneratedScenarioCameraContract(parsed.scenario),
  });
  assert.equal(requests, 1, 'an already valid camera must not consume a repair request');
  assert.equal(result.parsed.scenario, accepted);
  assert(!result.validationWarning);
});
