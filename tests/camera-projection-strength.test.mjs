import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'vite';
import { classifyCameraElevation, getPanelShotExecution } from '../src/lib/composition-variety.js';
import { restoreReviewedShotExecution } from './helpers/prompt-policy-normalization.mjs';

const assertStrength = cue => assert.match(cue, /指定角を弱めず強めない/);

test('an oblique camera tilt expressed without a technique name receives the roll cue', () => {
  const camera = '右上の俯瞰から左へ傾けたOver The Shoulder。';
  assert.match(getPanelShotExecution(camera,{compact:true}), /俯瞰:.*ロール:/);
});

test('a rejected camera angle before ではなく does not override the chosen projection', () => {
  const low = '作業台の右上から深く俯瞰するDominant Lowではなく、床に近い右奥から斜めに見上げるOver The Shoulder。';
  assert.equal(classifyCameraElevation(low), 'low');
  for (const compact of [false, true]) {
    const cue = getPanelShotExecution(low, { compact });
    assert.match(cue, /見上げて顎|look up: chin/);
    assert.doesNotMatch(cue, /俯瞰:|look down from/);
  }
  assert.equal(classifyCameraElevation('床近くから見上げるのではなく、正面アイレベルから撮る。'), 'eye');
  assert.equal(classifyCameraElevation('作業台の右上から見下ろす。手前には箱ではなく、紙を置く。'), 'high');
  assert.equal(classifyCameraElevation('左上から見下ろす。左の人物ではなく、右の人物を主役にする。'), 'high');
});

test('noun-ended high camera placement receives projection cues without rewriting the authored camera', () => {
  const camera = '作業卓の端より少し高い位置、正面から左へ振った超広角の引き。卓の上面が手前から奥へ収束する。';
  assert.equal(classifyCameraElevation(camera), 'high');
  assert.match(getPanelShotExecution(camera), /look down.*head\/shoulder tops/);
  assert.doesNotMatch(getPanelShotExecution('主人公の手が高い位置、正面からの中景。'), /look down/);
});

test('noun-ended camera heights keep low/high symmetry and reject subject heights and negated placements', () => {
  for (const [camera, expected] of [
    ['低い位置、正面からの広角', 'low'],
    ['カメラは高い位置、正面からの広角', 'high'],
    ['撮影位置は低い位置、右前からの中景', 'low'],
    ['視点が高い位置、左後方からの引き', 'high'],
  ]) assert.equal(classifyCameraElevation(camera), expected, camera);
  for (const camera of [
    '小道具は低い位置、正面からの広角',
    '人物の手が低い位置、右からの中景',
    '小道具は高い位置、正面からの広角',
    'カメラは高い位置ではなく、正面からの中景',
    '撮影位置は低い位置ではない。正面からの中景',
  ]) {
    assert.equal(classifyCameraElevation(camera), 'unspecified', camera);
    assert.doesNotMatch(getPanelShotExecution(camera), /look down|look up|below faces/, camera);
  }
  assert.equal(classifyCameraElevation('カメラは高い位置、正面からアイレベルで撮る'), 'eye');
  assert.equal(classifyCameraElevation('カメラは高い位置ではなく、床から見上げる'), 'low');
});
const assertRoll = cue => {
  assertStrength(cue);
  assert.match(cue, /場面の鉛直\/水平.*光軸回り/);
  assert.match(cue, /机の遠近線だけで代用せず/);
  assert.match(cue, /透視収束.*保持/);
  assert.doesNotMatch(cue, /(?:all|every) vertical lines? (?:must be )?parallel|全(?:ての)?[鉛垂]直線.*平行|\d+\s*(?:度|°|degrees)/i);
};

test('full and compact high shots retain both strong and gentle authored pitch', () => {
  for (const compact of [false, true]) for (const camera of [
    '右上から強い俯瞰、俯角60度。二人を腰まで捉える。',
    '左上から浅い俯瞰、俯角12度。二人を腰まで捉える。',
    'strong high-angle view from the right, 60 degrees downward',
    'gentle high-angle view from the left, 12 degrees downward',
  ]) {
    const cue = getPanelShotExecution(camera, { compact });
    assertStrength(cue, compact);
    assert.match(cue, compact ? /人物\/場は同じ俯角/ : /actors and setting share downward projection/);
    assert.doesNotMatch(cue, /急俯瞰の強制禁止|never force steep overhead/);
    assert.doesNotMatch(cue, /\d+\s*(?:度|°|degrees)/i, 'compiler must not invent or replace an angle');
  }
});

test('Dutch roll projects scene references around the optical axis with authored strength', () => {
  for (const compact of [false, true]) for (const camera of [
    '床近くから見上げ、強いダッチ25度。二人の膝まで捉える。',
    '目線の高さから、軽いダッチ5度。二人の胸まで捉える。',
    'strong Dutch tilt, 25 degrees, low-angle view',
    'slight Dutch angle, 5 degrees, eye-level view',
  ]) assertRoll(getPanelShotExecution(camera, { compact }), compact);
});

test('level, prohibited Dutch and actor-only head tilts gain no roll or high-shot instruction', () => {
  for (const compact of [false, true]) for (const camera of [
    '正面アイレベル、水平に撮る。',
    'ダッチなし。正面アイレベル。',
    '非ダッチ。正面アイレベル。',
    '正面アイレベル。首を軽く傾げる。',
    'eye-level camera; head slightly tilted',
    'eye-level camera, avoid Dutch tilt',
    'eye-level camera, table edges receding diagonally',
  ]) assert.doesNotMatch(getPanelShotExecution(camera, { compact }), /ロール:|光軸回り|俯瞰:|look down/);
});

test('roll remains independent of pitch and preserves explicit head acting', () => {
  for (const compact of [false, true]) {
    const cue = getPanelShotExecution('アイレベル、軽いダッチ。首を軽く傾げる。', { compact });
    assertRoll(cue, compact);
    assert.doesNotMatch(cue, /俯瞰:|look down|見上げ|look up/);
    const high = getPanelShotExecution('強い俯瞰。ダッチなし。首を軽く傾げる。', { compact });
    assertStrength(high, compact);
    assert.doesNotMatch(high, /ロール:|光軸回り/);
  }
});

test('fixed shot instructions stay within the reviewed size instead of growing with repeated explanations', () => {
  const cameras = [
    '右上から俯瞰、全身を捉える。',
    '床近くから広角・軽いダッチで見上げる。',
    '左上から俯瞰、顔のアップ。',
    '低い位置から望遠で見上げる。',
    '背後の右上から肩越しに見下ろす。',
    '高い位置から広く見下ろす。',
  ];
  // Frozen pre-strengthening compiler lengths for these six unchanged cameras:
  // full 3298, compact 1633. The concise roll geometry adds at most 18 compact
  // characters overall; ordinary output must fit within the previous total.
  for (const [compact, ceiling] of [[false, 3298], [true, 1651]]) {
    const fixed = cameras.map(camera => getPanelShotExecution(camera, { compact })).join('\n');
    assert.ok(fixed.length <= ceiling, `fixed camera instructions ${fixed.length} > ${ceiling} (compact=${compact})`);
  }
});

test('reviewed camera normalization inverts only the exact compiler clauses and preserves unknown changes', () => {
  const mappings = [
    ['指定角を弱めず強めない',
      'pitch strength follows script, never force steep overhead'],
    ['ロール: 場面の鉛直/水平を光軸回りに投影。机の遠近線だけで代用せず透視収束保持。指定角を弱めず強めない',
      'tilt scene axes, not only faces'],
  ];
  const wrap = cue => `## Panel 1\nCamera: USER CAMERA 12度\nSHOT EXECUTION: ${cue}.\nStyle: USER STYLE\nAction (visual only): USER ACTION\nDialogue: "USER SPEECH"`;
  for (const [current, previous] of mappings) {
    assert.equal(restoreReviewedShotExecution(wrap(current)), wrap(previous));
    for (const unknown of [current + ' UNAUTHORIZED', current.replace('弱めず', '弱めて')]) {
      assert.notEqual(restoreReviewedShotExecution(wrap(unknown)), wrap(previous));
    }
    for (const authored of [`Camera: ${current}`, `Action (visual only): ${current}`, `Dialogue: "${current}"`]) {
      assert.equal(restoreReviewedShotExecution(authored), authored);
    }
    for (const field of ['USER CAMERA', 'USER STYLE', 'USER ACTION', 'USER SPEECH']) {
      assert.notEqual(restoreReviewedShotExecution(wrap(current).replace(field, 'CHANGED FIELD')), wrap(previous));
    }
  }
});

test('ordinary and native assembly preserve exact camera strengths, numeric angles, Action and styles', async () => {
  const server = await createServer({ appType: 'custom', logLevel: 'silent', server: { middlewareMode: true } });
  try {
    const { buildMangaPrompt } = await server.ssrLoadModule('/src/lib/prompt-assembler.js');
    const native = await server.ssrLoadModule('/src/lib/experimental-manga.js');
    const castList = '## 甲\n## 乙';
    const cameras = [
      '右上から強い俯瞰、俯角60度。甲と乙を腰まで捉える。',
      '左上から浅い俯瞰、俯角12度。甲と乙を腰まで捉える。',
      '床近くから見上げ、強いダッチ25度。甲と乙の膝まで捉える。',
      '目線の高さから、軽いダッチ5度。甲と乙の胸まで捉える。',
      '正面アイレベル、水平に撮る。甲と乙の胸まで捉える。',
    ];
    const styles = ['NORMAL', 'WATERCOLOR', 'POP_ART', 'GEKIGA', 'SKETCH'];
    const action = '甲と乙が向かい合う。甲は首を少し傾げ、乙は穏やかに笑う。';
    const scenarioFor = selected => selected.map((camera, index) => `[${index + 1}コマ目]\n[EMOTION: ${styles[index]}]\n[Camera: ${camera}]\n状況: ${action}\n甲「続けよう。」`).join('\n');
    for (const providerFamily of ['chatgpt', 'gemini']) {
      const prompt = buildMangaPrompt({ scenario: scenarioFor(cameras.slice(0, 4)), castList, colorMode: 'color', providerFamily, promptMaxChars: 32000, showWatermarks: false });
      for (const camera of cameras.slice(0, 4)) assert.ok(prompt.includes(camera), `Camera preserved for ${providerFamily}: ${camera}`);
      assert.ok(prompt.includes(action));
      assert.ok(prompt.includes('続けよう。'));
      for (const style of styles.slice(1, 4)) assert.ok(prompt.includes(style));
      assertRoll(prompt.match(/^SHOT EXECUTION:.*光軸回り.*$/m)?.[0] || '');
    }
    // Native planning requires elevated/depressed shots; level/eye-level behavior
    // is covered above through the ordinary compiler and direct shared helper.
    const nativeCameras = cameras.slice(0, 3).concat([
      '左上から浅い俯瞰、軽いダッチ5度。甲と乙の胸まで捉える。',
      '左前の高い位置から俯瞰。甲と乙の胸まで捉える。',
    ]);
    const input = { enabled: true, scenario: scenarioFor(nativeCameras), castList, colorMode: 'color' };
    const source = native.readExperimentalSource(input);
    const plan = { count: 5, layout: 'two_columns', reason: '同じ二人の会話を原文の視点で描く', panels: source.panels.map(panel => ({
      sourcePanel: panel.id, kind: 'anchor', camera: panel.camera, action, dialogueIds: panel.dialogueIds, breakout: null,
    })) };
    const prepared = await native.prepareExperimentalManga(input, async () => JSON.stringify(plan));
    for (const camera of nativeCameras) assert.ok(prepared.prompt.includes(camera));
    for (const style of styles) assert.ok(prepared.prompt.includes(style));
    assertRoll(prepared.prompt.match(/^SHOT EXECUTION:.*光軸回り.*$/m)?.[0] || '', true);
    assert.equal(prepared.source.scenario, input.scenario);
  } finally { await server.close(); }
});


test('physical approximate pitch and ceiling bird-eye from rejected live scenarios are accepted',()=>{
 assert.equal(classifyCameraElevation('ソファ座面ほどの低さから左前方へ仰角約25度、広角の全身ショット。アカリの支持脚からひねった胴体までを大きく捉え、床や家具の直線が彼女の回る動きを囲む。'),'low');
 assert.equal(classifyCameraElevation('リビングの天井近くから真下へ見るバードアイ。低いテーブル上のタブレットを中央に置き、五人がその周りに作る輪を一目で読める全景にする。'),'high');
 for(const [s,e] of [['俯角およそ３０度で撮る。','high'],['仰角 約 20° の全身ショット。','low'],['天井付近から鉛直下向きに撮る。','high'],['バードアイで机上を写す。','high']])assert.equal(classifyCameraElevation(s),e,s);
 for(const s of ['人物が天井を見上げる。','机の上の模型を真下へ動かす。','仰角0度。','肩越しの広角。'])assert.equal(classifyCameraElevation(s),'unspecified',s);
 assert.equal(classifyCameraElevation('バードアイは使わず、アイレベルで撮る。'),'eye');
});
