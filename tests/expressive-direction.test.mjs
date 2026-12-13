import assert from 'node:assert/strict';
import {buildMotionEffectRules} from '../src/lib/shared-image-quality.js';
import {extractActionOnly} from '../src/lib/panel-utils.js';
import test, { after, before } from 'node:test';
import { createServer } from 'vite';
import { readFileSync } from 'node:fs';
import { getPanelShotExecution as renderShot } from '../src/lib/composition-variety.js';

test('short authored directions retain vertical overhead and scoped motion blur',()=>{
  assert.match(renderShot('作業台の真上90度からフカン、台が水平',{compact:true}),/光軸を鉛直下向きに固定/);
  assert.doesNotMatch(renderShot('左の高所から軽くフカン',{compact:true}),/光軸を鉛直下向き/);
  assert.deepEqual(buildMotionEffectRules([
    '左袖だけに水平方向のモーションブラー。',
    '左袖だけに水平方向のモーションブラーは入れない。',
    'ナギ「左袖だけにモーションブラー。」',
  ],{japanese:true}).map(rule=>rule.split(':')[0]),['方向ブラー（P1のみ）']);
});

test('Gemini binds a natural instruction to follow the motion path without affecting the shared default',()=>{
  const action=[
    '青い紙の輪郭だけに短いモーションブラーを画面左への移動軌道に沿わせる。',
    'モーションブラーを紙の輪郭に沿わせない。',
  ];
  assert.deepEqual(buildMotionEffectRules(action,{japanese:true}),[]);
  const rules=buildMotionEffectRules(action,{japanese:true,geminiDirection:true});
  assert.equal(rules.length,1);
  assert.match(rules[0],/方向ブラー（P1のみ）/);
});

test('natural direction and motion blur in continued action lines bind only the moving panel',()=>{
  const panels=[
    '状況: 布が左へはためく。\n布の後縁を短いモーションブラーで流す。\nセリフなし',
    '状況: 窓を見る。\nユウ「モーションブラーを入れる？」',
    '状況: 髪は止まっている。モーションブラーで輪郭を流さない。',
    '状況: 紙は左へ飛ぶ。紙の後縁に短いモーションブラーを入れ、紙面と接点はくっきり描く。',
    '状況: 靴が手前へ滑る。モーションブラーは速く動く靴の輪郭だけ。',
    '状況: 人物は静止。方向ブラーは入れない。',
    '状況: 残像のモーションブラーは風を孕む右袖口の縁だけに限定され、顔と紙は鮮明。',
    '状況: モーションブラーは袖口だけに限定しない。',
  ];
  const rules=buildMotionEffectRules(panels.map(panel=>extractActionOnly(panel,'## ユウ')),{japanese:true});
  assert.deepEqual(rules.map(rule=>rule.split(':')[0]),['方向ブラー（P1、P4、P5、P7のみ）']);
});

let server;
let buildMangaPrompt;
let validateScenarioEnhancement;
let getScenarioPrompt;
let singleImagePrompt;
let quality;
let extractCastLimitRule;
let getPanelShotExecution;
let buildScenarioEnhancementPrompt;

before(async () => {
  server = await createServer({ appType: 'custom', logLevel: 'silent', server: { middlewareMode: true } });
  ({ buildMangaPrompt } = await server.ssrLoadModule('/src/lib/prompt-assembler.js'));
  ({ validateScenarioEnhancement } = await server.ssrLoadModule('/src/lib/scenario-enhancement.js'));
  ({ getScenarioPrompt } = await server.ssrLoadModule('/src/lib/prompts.js'));
  singleImagePrompt = await server.ssrLoadModule('/src/lib/single-image-prompt.js');
  quality = await server.ssrLoadModule('/src/lib/image-quality-qa.js');
  ({ extractCastLimitRule } = await server.ssrLoadModule('/src/lib/panel-utils.js'));
  ({ getPanelShotExecution } = await server.ssrLoadModule('/src/lib/composition-variety.js'));
  ({ buildScenarioEnhancementPrompt } = await server.ssrLoadModule('/src/lib/scenario-enhancement.js'));
});
after(async () => { await server?.close(); });

test('scenario planning and enhancement preserve camera and acting for every medium', () => {
  const planning = getScenarioPrompt({ inputMode: 'manual', manualTopic: '二人の相談', targetDate: '2026-09-29', punchlineType: 'Auto', comedyTone: 'standard', customLocation: '', customOutfit: '', newsContext: '', ragReactions: '' });
  const enhancement = buildScenarioEnhancementPrompt({ scenario, selectedCategories: ['camera', 'body', 'effects'] });
  for (const prompt of [planning, enhancement]) {
    assert.match(prompt, /どの画風でも、カメラ・動作の支点・表情を保ち/);
    assert.match(prompt, /ユーザーの明示的な頭身・画風指定は保持/);
    assert.match(prompt, /主役を片側に寄せ.*既存の反応や小道具.*余白/);
    assert.match(prompt, /動作に必要な距離や位置関係.*対称構図.*読順を保つ/);
  }
});

test('planning and enhancement keep back-view acting without inventing a visible face', () => {
  const planning = getScenarioPrompt({ inputMode: 'manual', manualTopic: '二人の相談', targetDate: '2026-09-29', punchlineType: 'Auto', comedyTone: 'standard', customLocation: '', customOutfit: '', newsContext: '', ragReactions: '' });
  for (const prompt of [planning, buildScenarioEnhancementPrompt({ scenario, selectedCategories: ['camera', 'body'] })]) {
    assert.match(prompt, /後頭部.*肩.*重心/);
    assert.match(prompt, /横顔.*振り向き.*追加しない/);
    assert.match(prompt, /明示された振り向き.*保持/);
  }
});

test('planning and render prompts allow local shape trails only where motion helps the panel', () => {
  const planning = getScenarioPrompt({ inputMode: 'manual', manualTopic: '工房で風に飛んだ紙を受け止める', targetDate: '2026-11-29', punchlineType: 'Auto', customLocation: '', customOutfit: '' });
  assert.match(planning, /撮影位置・レンズ・傾き.*投影.*高速動作/);
  assert.match(planning, /状況.*部位.*軌道/);
  assert.match(planning, /高速の山場では.*局所モーションブラー.*誰のどの部位や物.*画面上でどちらへ動くか/);
  assert.match(planning, /静止.*形を流さない/);

  for (const providerFamily of ['chatgpt', 'gemini']) {
    for (const colorMode of ['color', 'monochrome']) {
      const withMotion = scenario.replace(/^(?:状況|Action):[^\n]+/m,'$& 素早く横に動かす袖口に、台の縁へ向かう形の尾を添える。')
        .replace(/(\[2コマ目:[^\]]*\][\s\S]*?^(?:状況|Action):[^\n]+)/m,'$1 袖口が画面左へ跳ねる。袖口だけにモーションブラーを使う。')
        .replace(/(\[3コマ目:[^\]]*\][\s\S]*?^(?:状況|Action):[^\n]+)/m,'$1 動きが止まる。モーションブラーを入れない。');
      const prompt = buildMangaPrompt({ providerFamily, colorMode, scenario: withMotion, castList, punchlineType: 'Auto' });
      assert.match(prompt, /LOCAL MOTION — P1 only:/);
      assert.match(prompt, /DIRECTIONAL BLUR — P2 only:.*moving contour along its projected path.*keep the underlying form/i);
      assert.match(prompt, /袖口が画面左へ跳ねる。袖口だけにモーションブラーを使う/);
      assert.match(prompt, /動きが止まる。モーションブラーを入れない/);
      assert.match(prompt, /same ink or pigment/);
      assert.match(prompt, /(?:shape trail|形の尾|輪郭を流す)/i);
      assert.match(prompt, /(?:projected path|投影した軌道)/i);
      assert.match(prompt, /(?:side, height, distance, lens, roll and crop|側・高さ・距離・レンズ・傾き・トリミング)/i);
      assert.match(prompt, /(?:omit in still beats|静止コマでは省く)/i);
      const noMotion = withMotion.replace('形の尾を添える', '形の尾は付けない');
      assert.doesNotMatch(buildMangaPrompt({ providerFamily, colorMode, scenario: noMotion, castList, punchlineType: 'Auto' }), /LOCAL MOTION —/);
    }
  }
  const single = singleImagePrompt.buildSingleImageEmotionalPrompt();
  assert.match(single, /shape trail/i);
  assert.match(single, /motion blur.*moving contour along its projected path/i);
});

test('both image paths and single-image copy keep visibility subordinate to the scripted view', () => {
  for (const [route, prompt] of [['chatgpt', build('chatgpt')], ['gemini', build('gemini')], ['single', singleImagePrompt.buildSingleImageEmotionalPrompt()]]) {
    if (route === 'single') {
      assert.match(prompt, /Preserve explicit camera position, side, height, tilt, lens, crop and head turns/);
      assert.match(prompt, /Never change them merely to reveal a face, hand, object or text/);
      assert.match(prompt, /rear-view emotion through head pitch, shoulder tension and weight/);
      assert.match(prompt, /Allow coherent profiles, stylization and foreshortening/);
      assert.match(prompt, /Rigid headwear follows skull rotation with correct front\/back\/edge/);
      assert.match(prompt, /explicitly two-sided designs remain valid/);
      continue;
    }
    assert.match(prompt, route === 'chatgpt'
      ? /keep shot scale\/elevation\/camera side\/head turn/
      : /readability never changes shot scale or elevation, camera side or head turn/);
    assert.match(prompt, /visible features only/);
    assert.match(prompt, /rear acting.*head.*shoulder.*weight/i);
    assert.match(prompt, /keep scripted profiles\/turns/);
    assert.match(prompt, /Rigid headwear shares skull rotation/);
    assert.match(prompt, /view-correct front\/back\/edge/);
    assert.match(prompt, /explicit two-sided designs allowed/);
  }
});

test('focal ink, sharp story cues and actual exaggerated acting survive every output route', () => {
  const outputs = [{ prompt: singleImagePrompt.buildSingleImageEmotionalPrompt(), colorMode: 'color' }];
  for (const providerFamily of ['chatgpt', 'gemini']) {
    for (const colorMode of ['color', 'monochrome']) {
      outputs.push({ prompt: buildMangaPrompt({ providerFamily, colorMode, scenario, castList,
        analysis: castList + '\n' + 'Consistent identity detail. '.repeat(200),
        currentTitle: '演出検証', activeLocation: '作業室', activeOutfit: '作業服', punchlineType: 'Auto' }), colorMode, providerFamily });
    }
  }
  for (const { prompt, colorMode, providerFamily } of outputs) {
    if (!providerFamily) {
      assert.match(prompt, /G-pen-like line hierarchy.*pressure-tapered thick-to-hairline strokes.*bold contact\/overlap accents and fine eyes, mouth and fingers/);
      assert.match(prompt, /Avoid uniform heavy outlines or black-clogged features/);
      assert.match(prompt, /Keep story-critical reactions, required props\/contact and lettering sharp/);
      assert.match(prompt, /lighten\/desaturate the background or deepen values behind a light silhouette/);
      assert.match(prompt, /local light\/dark separation and emotion-appropriate warm\/cool contrast/);
      assert.match(prompt, /clear overlaps or gaps near faces and hands/);
      assert.match(prompt, /Speed lines cannot replace actual motion or perspective/);
      assert.match(prompt, /preserve quiet moments/);
      assert.match(prompt, /Lead the eye.*gaze, diagonals, negative space/);
      continue;
    }
    const panelColorMedia = providerFamily === 'chatgpt' && colorMode === 'color';
    assert.match(prompt, /FOCAL READABILITY:/);
    if (colorMode === 'monochrome') {
      assert.match(prompt, /墨は媒体通り、NORMALは筆圧先細り/);
      assert.match(prompt, /輪郭\/接触を強く、顔\/手の細線を分離/);
      assert.match(prompt, /一律太線\/潰れ禁止/);
      assert.match(prompt, /反応\/道具\/文字を鮮明に/);
    } else if (panelColorMedia) {
      assert.match(prompt, /NORMAL\/unmarked[^\n]*pressure[^\n]*thick-to-hairline[^\n]*(?:contour|silhouette|outline|accents)/i);
      assert.match(prompt, /Focal strokes follow panel medium/);
      assert.match(prompt, /Legible faces in that medium/);
      assert.doesNotMatch(prompt, /Focal G-pen:|fine eyes\/mouth\/fingers/);
      assert.match(prompt, /story-critical reactions.*(?:sharp|crisp)/i);
    } else {
      assert.match(prompt, /G-pen.*pressure|pressure.*G-pen/i);
      assert.match(prompt, /thick-to-hairline strokes/);
      assert.match(prompt, /bold outer silhouette.*overlap accents, fine eyes\/mouth\/fingers/);
      assert.match(prompt, /Never uniform thick outlines or black-clogged features/);
      assert.match(prompt, /story-critical reactions.*(?:sharp|crisp)/i);
    }
    if (colorMode === 'monochrome') {
      assert.match(prompt, /白黒面・輪郭光・線間の白/);
      assert.match(prompt, /融合時は背景線を減らす\/明るい形の背後に局所黒/);
      assert.doesNotMatch(prompt, /lighten\/desaturate BG|warm\/cool (?:color )?planes/);
    } else {
      assert.match(prompt, /(?:pale|lighten).*desaturat/i);
      assert.match(prompt, panelColorMedia ? /light\/dark and warm\/cool planes/ : /local light\/dark value and warm\/cool color planes/);
    }
    assert.match(prompt, /clear gaps at faces\/hands|face\/hand gaps|顔\/手の細線を分離/);
    assert.match(prompt, /speed lines.*(?:substitute|replace)|(?:substitute|replace).*speed lines/i);
    assert.match(prompt, /actual.*(?:projection|pose)|(?:projection|pose).*actual/i);
    assert.match(prompt, /explicit quiet/);
    assert.match(prompt, /reader|reading|flow/i);
  }
});

test('scenario direction seeks expressive readable manga without performance quotas', () => {
  const prompt = getScenarioPrompt({ inputMode: 'manual', manualTopic: '資料を調べる二人', targetDate: '2026-09-27', punchlineType: 'Auto', comedyTone: 'standard', customLocation: '', customOutfit: '', newsContext: '', ragReactions: '' });
  assert.match(prompt, /【漫画の表現優先】/);
  assert.match(prompt, /重心.*シルエット/);
  assert.match(prompt, /視線誘導/);
  assert.match(prompt, /生成時の演出目標.*再生成/);
  assert.doesNotMatch(prompt, /最低2つ選択|少なくとも2人が.*物理アクション/);
});

test('case-by-case near/far focus and required background text survive every prompt route', () => {
  const outputs = [singleImagePrompt.buildSingleImageEmotionalPrompt()];
  for (const providerFamily of ['chatgpt', 'gemini']) for (const colorMode of ['color', 'monochrome']) {
    for (const extra of ['', ' Consistent identity detail.'.repeat(300)]) {
      outputs.push(buildMangaPrompt({ scenario, castList: castList + extra,
        colorMode, providerFamily, punchlineType: 'Auto', systemVersion: 'test' }));
    }
  }
  for (const prompt of outputs) {
    if (prompt.startsWith('[ ANTIGRAVITY EMOTIONAL CINEMA ENGINE')) {
      assert.match(prompt, /Optional near\/far softness or thinner\/paler detail may separate depth planes/);
      assert.match(prompt, /Keep story-critical reactions, required props\/contact and lettering sharp; equal depths share focus; honor explicit deep focus or abstraction/);
      assert.match(prompt, /Preserve explicit camera position, side, height, tilt, lens, crop and head turns/);
      assert.doesNotMatch(prompt, /Clean finish: crisp foreground, softer background/);
      continue;
    }
    assert.ok(prompt.includes('FOCUS PLAN:'), 'FOCUS PLAN missing from generated prompt');
    assert.match(prompt, /nonessential near\/far defocused, not pale\/thin/);
    assert.match(prompt, /Text\/contact\/reactions readable; exposition\/deep focus\/abstraction wins/);
    assert.match(prompt, /shot scale|Camera scale|Camera距離/);
    assert.doesNotMatch(prompt, /Clean finish: crisp foreground, softer background/);
  }
});

test('focus separation preserves scripted cameras, acting and panel media under compaction', () => {
  const cameras = ['high overhead wide fisheye view', 'rear right telephoto close-up',
    'left low upward view, 25 degree Dutch tilt', 'front high-angle zoomed-out view'];
  const styles = ['NORMAL', 'WATERCOLOR', 'GEKIGA', 'CHIBI_GAG'];
  let index = 0;
  const input = scenario.replace(/\[Camera:[^\]]+\]/g,
    () => `[EMOTION: ${styles[index]}]\n[Camera: ${cameras[index++]}]`);
  assert.equal(index, 4);
  for (const providerFamily of ['chatgpt', 'gemini']) {
    const prompt = buildMangaPrompt({ scenario: input, castList: castList + ' Consistent identity detail.'.repeat(300),
      colorMode: 'color', providerFamily, punchlineType: 'Auto', systemVersion: 'test' });
    for (const camera of cameras) assert.ok(prompt.includes(camera), camera);
    assert.ok(prompt.includes('FOCUS PLAN:'), 'FOCUS PLAN missing after compaction');
    assert.match(prompt, /shot scale|Camera scale|Camera距離/);
    for (const action of ['予定表を指さす', '椅子を引く', '資料を拾う', '静かに目を伏せる']) {
      assert.ok(prompt.includes(action), `scripted acting missing: ${action}`);
    }
    const normalPanel = prompt.split('## Panel 1')[1].split('## Panel 2')[0];
    assert.doesNotMatch(normalPanel, /PANEL STYLE LOCK: (?:WATERCOLOR|GEKIGA|CHIBI_GAG)/);
    assert.match(prompt, /PANEL STYLE LOCK: WATERCOLOR/);
    assert.match(prompt, /PANEL STYLE LOCK: GEKIGA/);
    assert.match(prompt, /PANEL STYLE LOCK: CHIBI_GAG/);
  }
});

test('visual review audits focus without forcing blur on readable background text or paid repair', () => {
  const prompt = quality.buildImageQualityQaPrompt({ scenario, castList,
    finalPrompt: build('chatgpt'), panelCropCount: 4 });
  assert.ok(prompt.includes('FOCUS EVIDENCE:'), 'Focus evidence audit missing');
  assert.match(prompt, /near foreground, focal plane and distant background/);
  assert.match(prompt, /required background text\/screens and explicit deep focus are valid/);
  assert.match(prompt, /minor or uncertain focus differences cannot trigger paid repair/);
});

test('compressed monitor geometry, gaze and reading flow retain the in-scene recipient', () => {
  for (const provider of ['chatgpt', 'gemini']) {
    const input = scenario.replace('椅子を引く', 'モニタを操作し、SpeakerBへ顔を向ける');
    const prompt = build(provider, input, castList + '\n' + 'Consistent appearance. '.repeat(400));
    assert.match(prompt, /in-scene person, not page reader/);
    assert.match(prompt, /Monitor rear shows casing\/stand, never screen content through it/);
    assert.match(prompt, /Explicit Camera fixed/);
    assert.match(prompt, /Eye-line is gaze, not camera height/);
    assert.match(prompt, /right-to-left|RIGHT-TO-LEFT/);
    assert.match(prompt, /No default eye-level tableau/);
    assert.match(prompt, /extreme low angle, 25 degree Dutch tilt/);
  }
});

test('panel props and lettering cannot spill into another scene, while explicit breakout stays allowed', () => {
  for (const providerFamily of ['chatgpt', 'gemini']) {
    for (const colorMode of ['color', 'monochrome']) {
      const prompt = buildMangaPrompt({ scenario, castList, colorMode, providerFamily, punchlineType: 'Auto', systemVersion: 'test' });
      assert.match(prompt, /Props\/screens\/lettering stay (?:in their own panel|in-panel)/);
      assert.match(prompt, /no spill into the next scene unless explicitly scripted|cross-scene spill only if scripted/);
      assert.match(prompt, /breakout|breakthrough/);
      assert.match(prompt, /uncut|continuous/);
    }
  }
});

test('camera is a protected projection, not movable for face or screen legibility', () => {
  for (const provider of ['chatgpt', 'gemini']) {
    const prompt = build(provider);
    assert.match(prompt, /PROMPT PRIORITY:.*(?:Camera geometry|exact script\/Camera\/panel medium)/);
    assert.match(prompt, /CAMERA FIRST:.*never relocate.*legibility/);
    assert.match(prompt, /(?:Only when Camera leaves position unspecified|If unspecified, move camera)/);
    for (const panel of prompt.split(/## Panel \d/).slice(1)) {
      assert.match(panel, /^\s*Camera:/);
    }
  }
  const low = getPanelShotExecution('floor-level low angle, full body');
  assert.match(low, /horizon below.*face/);
  assert.match(low, /upward convergence/);
  assert.match(low, /preserve (?:the scripted proportions|scripted height\/pitch\/proportions)/);
  assert.doesNotMatch(low, /chibi too/);
  assert.match(getPanelShotExecution('telephoto close-up'), /overlapping depth planes.*similar scale/);
});

test('a distant rear camera preserves back planes without turning the wide shot into OTS', () => {
  for (const camera of ['Observerの左後方から広角の全身ショット', 'wide rear view']) {
    const cue = getPanelShotExecution(camera);
    assert.match(cue, /rear view:.*人物の指定向きを保持.*背面/);
    assert.doesNotMatch(cue, /shoulder foreground|tight crop/);
  }
  assert.doesNotMatch(getPanelShotExecution('ローアングル、背後に稲妻エフェクト'), /rear view:/);
});

test('natural Japanese camera height produces projection cues, not just enlarged foreground', () => {
  for (const camera of [
    'Hyper Perspective／空いた床から右奥へ向けた低い斜めの引き。頭から両足先まで入れる',
    '床すれすれの撮影位置から人物を捉える',
    '地面近くの低い位置から撮る'
  ]) {
    const cue = getPanelShotExecution(camera);
    assert.match(cue, /below.*face|look up/);
    assert.match(cue, /underside|lower surfaces/);
    assert.match(cue, /not eye.level|not frontal faces on a tilted background/);
  }
  assert.match(getPanelShotExecution('天板を浅く見下ろす近めの対面ショット'), /look down.*head\/shoulder tops/);
  const highPosition = getPanelShotExecution('高い位置から会議室右奥へ引いたワイドショット');
  assert.match(highPosition, /look down.*head\/shoulder tops/);
  assert.match(highPosition, /scripted higher viewpoint.*not eye-level/i);
  assert.match(highPosition, /指定角を弱めず強めない/);
  assert.match(getPanelShotExecution('床から低い斜めの引き。頭から両足先まで入れる'), /head-to-feet/);
  assert.doesNotMatch(getPanelShotExecution('アイレベルの肩越し、背景ボケ'), /look up|look down/);
  assert.doesNotMatch(getPanelShotExecution('Bokeh Depth'), /look up|look down|eye.level/);
});

test('floor camera height and viewing pitch remain separate', () => {
  const horizontal = getPanelShotExecution('床すれすれから水平に撮る。ちびキャラを全身で捉える');
  assert.match(horizontal, /floor.level|below.*face/);
  assert.doesNotMatch(horizontal, /look up/);
  const down = getPanelShotExecution('床近くから小物を見下ろす');
  assert.match(down, /look down/);
  assert.doesNotMatch(down, /look up|underside/);
});

test('relative camera height and worms-eye framing keep upward projection without inventing floor height', () => {
  for (const camera of ['机の高さより低い左前からの中景', '棚よりも低い位置から撮る', '卓上すれすれのワームズアイ', "worm's-eye view", 'worms eye view']) {
    const cue = getPanelShotExecution(camera);
    assert.match(cue, /below.*faces|look up/);
    assert.match(cue, /undersides/);
    assert.doesNotMatch(cue, /floor-level/);
  }
  const level = getPanelShotExecution('卓上すれすれから水平に撮る');
  assert.match(level, /below.*faces/);
  assert.doesNotMatch(level, /look up/);
  assert.doesNotMatch(getPanelShotExecution('人物の肩が机より低い、カメラはアイレベル'), /look up/);
});

test('supplied four-panel scenario retains observable height cues after prompt compaction', () => {
  const input = readFileSync(new URL('./fixtures/camera-lettering-conflict-scenario.txt', import.meta.url), 'utf8');
  for (const providerFamily of ['chatgpt', 'gemini']) {
    for (const colorMode of ['color', 'monochrome']) {
      const prompt = buildMangaPrompt({ scenario: input, castList, providerFamily, colorMode, cinematicTechniques: false });
      const panel2 = prompt.match(/## Panel 2[\s\S]*?(?=## Panel 3)/)[0];
      const panel3 = prompt.match(/## Panel 3[\s\S]*?(?=## Panel 4)/)[0];
      assert.match(panel2, /SHOT EXECUTION:.*look down/);
      assert.match(panel3, /SHOT EXECUTION:.*head-to-feet.*(?:below.*face|look up)/);
      assert.match(panel3, /underside|lower surfaces/);
      assert.match(prompt, /eye-line is gaze, not camera height/i);
    }
  }
});

test('scenario direction distinguishes shot labels from physical height and QA checks the pixels', () => {
  const enhanced = buildScenarioEnhancementPrompt({ scenario, selectedCategories: ['camera'] });
  assert.match(enhanced, /俯瞰.*アオリ|アオリ.*俯瞰/);
  assert.match(enhanced, /アイレベル/);
  const qa = quality.buildImageQualityQaPrompt({ scenario, finalPrompt: build('chatgpt') });
  assert.match(qa, /camera_geometry:.*(?:elevation|pitch)/);
  assert.match(qa, /large.*(?:shoe|foreground).*not.*(?:elevation|low.angle)/i);
  assert.match(qa, /eye.level.*(?:crouch|chibi)/i);
});

const castList = '- Character [SpeakerA]: adult, short black hair, no glasses\n- Character [SpeakerB]: adult, blonde hair, glasses';
test('zoom framing and telephoto compression are distinct observable requirements', () => {
  for (const camera of ['ズームインで顔に寄る', 'Deep Emotion Close', 'close-up']) {
    const cue = getPanelShotExecution(camera);
    assert.match(cue, /tight crop/);
    assert.doesNotMatch(cue, /compressed depth/);
  }
  for (const camera of ['ズームアウトの引き', 'Epic Wide']) {
    const cue = getPanelShotExecution(camera);
    assert.match(cue, /wide framing: body extent and continuous setting/);
    assert.match(cue, /foreground may stay large, receding actors smaller/);
    assert.match(cue, /Explicit scale\/crop wins; no uniform shrinking/);
  }
  for (const camera of ['望遠圧縮', 'telephoto close-up', 'long-lens shot']) {
    assert.match(getPanelShotExecution(camera), /distant camera.*compressed depth/);
    assert.match(getPanelShotExecution(camera), /background.*larger.*closer/);
  }
  assert.match(getPanelShotExecution('広角レンズ'), /near.*far.*scale/);
  assert.match(getPanelShotExecution('Innocent High'), /look down/);
  assert.match(getPanelShotExecution('Dominant Low'), /look up/);
});
const scenario = `[1コマ目: 起]
[Camera: extreme low angle, 25 degree Dutch tilt]
状況: SpeakerAが予定表を指さす。SpeakerBが答える。
SpeakerA「ここです。」
SpeakerB「確認します。」
[2コマ目: 承]
[Camera: overhead wide shot]
状況: SpeakerAが椅子を引く。SpeakerBが振り返る。
SpeakerA「待って。」
[3コマ目: 転]
[Camera: side view, strong foreshortening]
状況: SpeakerBが資料を拾う。
SpeakerB「決まりです。」
[4コマ目: 結]
[Camera: wide shot]
状況: SpeakerAが椅子へ座り、SpeakerBも静かに目を伏せる。意図した無言の間。
セリフなし`;
const build = (providerFamily, input = scenario, cast = castList) => buildMangaPrompt({
  scenario: input, castList: cast, colorMode: 'color', providerFamily, punchlineType: 'Auto', systemVersion: 'test'
});

test('dialogue preserves the low tilted shot without inventing a rear-shoulder owner', () => {
  for (const provider of ['chatgpt', 'gemini']) {
    const prompt = build(provider);
    const panel = prompt.match(/## Panel 1[\s\S]*?(?=## Panel 2)/)[0];
    assert.match(panel, /extreme low angle, 25 degree Dutch tilt/);
    assert.match(panel, /EYE-LINE LOCK/);
    assert.doesNotMatch(panel, /VISIBLE REAR DEPTH CHECK|GEMINI REAR-FOREGROUND LOCK|DEPTH ASSIGNMENT \(REQUIRED\)/);
    assert.match(panel, /SpeakerA/);
    assert.match(panel, /SpeakerB/);
  }
});

test('explicit named shoulder and protected words survive freer direction', () => {
  for (const provider of ['chatgpt', 'gemini']) {
    const prompt = build(provider, scenario.replace('extreme low angle, 25 degree Dutch tilt', 'SpeakerAの反射帯付き安全ベストの肩越し、SpeakerBを見る'));
    const panel = prompt.match(/## Panel 1[\s\S]*?(?=## Panel 2)/)[0];
    assert.match(prompt, /EXPLICIT REAR CAMERA/);
    assert.match(prompt, /camera is physically behind \[SpeakerA\]/);
    assert.doesNotMatch(panel, /camera behind \[SpeakerB\]/);
    for (const dialogue of ['ここです。', '確認します。', '待って。', '決まりです。']) assert.ok(prompt.includes(dialogue));
    assert.match(prompt, /NO speech bubbles|NO DIALOGUE|no speech bubbles/i);
  }
});

test('an upward background diagonal does not override a scripted low camera', () => {
  const camera = '掲示板の右下から見上げるローアングルの全身ショット。掲示板の枠と会議室の壁が斜め上へ伸びるHyper Perspective。';
  const cue = getPanelShotExecution(camera);
  assert.match(cue, /look up/);
  assert.doesNotMatch(cue, /look down/);
  assert.match(getPanelShotExecution('斜め上から掲示板を見下ろす'), /look down/);
});

test('wide high-angle shots allow only clean intentional head breakouts or complete headroom', () => {
  const wideHigh = getPanelShotExecution('右奥の天井近くから見下ろす俯瞰ワイド');
  assert.match(wideHigh, /headroom.*breakout/i);
  assert.match(wideHigh, /border behind.*hair.*intact/i);

  const explicitClose = getPanelShotExecution('俯瞰の顔アップ');
  assert.match(explicitClose, /tight crop/i);
  assert.doesNotMatch(explicitClose, /headroom.*border breakout/i);
});

test('named shoulder ownership does not span across another cast member', () => {
  for (const camera of [
    'SpeakerAの顔を見る、SpeakerBの安全ベストの肩越し',
    'SpeakerAの隣に立つSpeakerBの安全ベストの肩越し'
  ]) {
    for (const provider of ['chatgpt', 'gemini']) {
      const prompt = build(provider, scenario.replace('extreme low angle, 25 degree Dutch tilt', camera));
      const panel = prompt.match(/## Panel 1[\s\S]*?(?=## Panel 2)/)[0];
      assert.match(panel, /camera is physically behind \[SpeakerB\]/);
      assert.doesNotMatch(panel, /camera is physically behind \[SpeakerA\]/);
    }
  }
});

test('background effects behind a subject do not request a rear camera', () => {
  for (const provider of ['chatgpt', 'gemini']) {
    const prompt = build(provider, scenario.replace('extreme low angle, 25 degree Dutch tilt', '超ローアングル、背後に稲妻エフェクト'));
    const panel = prompt.match(/## Panel 1[\s\S]*?(?=## Panel 2)/)[0];
    assert.match(panel, /超ローアングル/);
    assert.doesNotMatch(panel, /VISIBLE REAR DEPTH CHECK|GEMINI REAR-FOREGROUND LOCK|camera behind/);
  }
});

test('both providers retain expressive permission and geometry protections after long-prompt compaction', () => {
  for (const provider of ['chatgpt', 'gemini']) {
    const prompt = build(provider, scenario, `${castList}\n${'Appearance detail: plain clothing, consistent hair and face.\n'.repeat(70)}`);
    assert.match(prompt, /EXPRESSIVE DIRECTION:/);
    assert.match(prompt, /foreshortening/);
    assert.match(prompt, /full-body/);
    assert.match(prompt, /PANEL EDGE(?: CONTINUITY LOCK)?|EDGE breakout/i);
    assert.match(prompt, /(?:border )?(?:breakout|breakthrough)/i);
    assert.match(prompt, /border(?: line)?(?: stays| stops)? behind|line behind/i);
    assert.match(prompt, /continuous.*(?:silhouette|hair)|uncut/i);
    assert.match(prompt, /no (?:clip|cut)|uncut|never run a border.*through.*(?:face|hair)/i);
    assert.match(prompt, /if.*blur.*(?:still )?(?:merges|merged|buried).*?(?:pale|lighten).*desaturate.*(?:BG|background)|if.*depth-of-field.*(?:still )?(?:merges|merged|buried).*lighten.*desaturate.*background/i);
    assert.match(prompt, provider === 'chatgpt' ? /strengthen focal separation in the panel medium/i : /strengthen.*G-pen/i);
    assert.match(prompt, /panel contrast/i);
    assert.match(prompt, /OBJECT GEOMETRY LOCK/);
    assert.match(prompt, /FUNCTIONAL SURFACE/);
    assert.doesNotMatch(prompt, /avoid extreme foreshortening|geometry overrides automatic pose\/angle variety|Geometry beats automatic staging|same forward-extension gesture family in no more than one panel/);
  }
});

test('body enhancement accepts pointing, reaching and impact in different panels while protecting dialogue', () => {
  const candidate = scenario.replace('椅子を引く', '片手を画面手前へ大きく突き出す').replace('資料を拾う', '机を叩いて立ち上がる');
  const validate = (text) => validateScenarioEnhancement({ originalScenario: scenario, candidateScenario: text, selectedCategories: ['body'] });
  assert.equal(validate(candidate).ok, true, JSON.stringify(validate(candidate).issues));
  assert.equal(validate(candidate.replace('待って。', 'やめて。')).ok, false);
});

test('normal scenario generation explicitly allows camera and body exaggeration with quiet beats preserved', () => {
  const prompt = getScenarioPrompt({ inputMode: 'manual', manualTopic: '締切を相談する二人', targetDate: '2026-09-12', punchlineType: 'Auto', comedyTone: 'standard', customLocation: '', customOutfit: '', newsContext: '', ragReactions: '' });
  assert.match(prompt, /強い遠近感/);
  assert.match(prompt, /全身.*誇張/);
  assert.match(prompt, /静かな間/);
  assert.doesNotMatch(prompt, /この系統は4コマ中最大1コマ/);
  assert.match(prompt, /静かな会話でも.*アオリ.*望遠/);
  assert.match(prompt, /文字を読むコマ.*身体演技/);
  assert.doesNotMatch(prompt, /この極限カメラを選んだコマのみ|激しい動き、狂気、ギャグの爆発シーンに使用/);
});

test('a rear-facing holder may occlude a chest-held document instead of showing it through their torso', () => {
  const rearDocumentScenario = scenario.replace(
    'extreme low angle, 25 degree Dutch tilt',
    'SpeakerAの反射帯付き安全ベストの肩越し、SpeakerBを見る'
  ).replace(
    'SpeakerAが予定表を指さす。SpeakerBが答える。',
    'SpeakerAが胸元に記録票を抱え、SpeakerBが答える。'
  );
  for (const provider of ['chatgpt', 'gemini']) {
    const prompt = build(provider, rearDocumentScenario);
    if (provider === 'chatgpt') {
      assert.match(prompt, /Rear holder \+ chest object: occlude\/show side\/back\/edge/);
      assert.match(prompt, /never project front\/hands through torso/);
    } else {
      assert.match(prompt, /A rear-facing holder keeping a document or device to their chest may naturally hide it behind their torso/);
      assert.match(prompt, /never project its front or hands through the back/);
    }
  }
});

test('single-speaker modified shoulder camera keeps the named foreground owner', () => {
  const modifiedShoulderScenario = scenario.replace(
    'extreme low angle, 25 degree Dutch tilt',
    'SpeakerAの反射帯付き安全ベストの肩越し、SpeakerBを見る。カメラはSpeakerBの背後へ回り込まない'
  ).replace(
    'SpeakerAが予定表を指さす。SpeakerBが答える。',
    'SpeakerBが背中を向けて胸元に記録票を抱える。'
  ).replace('SpeakerA「ここです。」', '');

  for (const provider of ['chatgpt', 'gemini']) {
    const prompt = build(provider, modifiedShoulderScenario);
    const panel = prompt.match(/## Panel 1[\s\S]*?(?=## Panel 2)/)[0];
    assert.match(panel, /EXPLICIT REAR CAMERA/);
    assert.match(panel, /camera is physically behind \[SpeakerA\]'s shoulder/);
    assert.match(panel, /OTS CAST INSTANCE LOCK:[^\n]*\[SpeakerA\]/);
    assert.doesNotMatch(panel, /camera is physically behind \[SpeakerB\]'s shoulder/);
  }
});

test('lettering is planned per beat and never promoted into an all-panel reading requirement', () => {
  const planning = getScenarioPrompt({ inputMode: 'manual', manualTopic: '二人が掲示を読んで荷物を運ぶ', targetDate: '2026-09-17', punchlineType: 'Auto', comedyTone: 'standard', customLocation: '', customOutfit: '', newsContext: '', ragReactions: '' });
  assert.match(planning, /証拠物の再登場.*全文を再読/);
  assert.match(planning, /読ませる文字列.*コマ.*状況/);
  assert.match(planning, /吹き出し.*カメラ/);

  const input = `VisualEvidence: 掲示板、台車\n${scenario}`
    .replace('SpeakerAが予定表を指さす。', 'SpeakerAが掲示板の「搬入口」を指さす。')
    .replace('SpeakerAが椅子を引く。', 'SpeakerAが台車を引く。背景に同じ掲示板の側面が見える。');
  for (const provider of ['chatgpt', 'gemini']) {
    const prompt = build(provider, input);
    assert.match(prompt, /SCENE LETTERING: scripted object text exact\/readable; repeat only if scripted.*any context-appropriate lettering, length\/density\/readability/i);
    const panel1 = prompt.match(/## Panel 1[\s\S]*?(?=## Panel 2)/)[0];
    const panel2 = prompt.match(/## Panel 2[\s\S]*?(?=## Panel 3)/)[0];
    assert.match(panel1, /搬入口/);
    assert.match(panel1, /extreme low angle/);
    assert.match(panel2, /掲示板の側面/);
    assert.doesNotMatch(panel2, /搬入口/);
  }
});

test('visual evidence follows scripted panels without a numeric quota and style changes keep identity', () => {
  const input = `VisualEvidence: 掲示板、台車\n${scenario}`;
  for (const provider of ['chatgpt', 'gemini']) {
    const prompt = build(provider, input);
    assert.match(prompt, /VISUAL STORY EVIDENCE LOCK:/);
    assert.doesNotMatch(prompt, /at least two distinct evidence items|>=2 distinct items|across at least two panels|across >=2 panels/i);
    assert.match(prompt, /hairstyle.*wardrobe.*recognizable|recognizable.*hairstyle.*wardrobe|same hair\/wardrobe\/glasses\/identity anchors/i);
    assert.match(prompt, /(?:facial )?expressions?.*drawing styles?.*may vary|drawing style.*facial expression.*may vary/i);
  }
  const singleEvidence = build('chatgpt', `VisualEvidence: 掲示板\n${scenario}`);
  assert.match(singleEvidence, /VISUAL STORY EVIDENCE LOCK:/);
});

test('single-image copy text shares expressive permission without a four-panel requirement', () => {
  const text = singleImagePrompt.buildSingleImageEmotionalPrompt();
  assert.ok(text, 'exported single-image prompt');
  assert.match(text, /Allow motivated pointing, reaching, impact, recoil, leaps and strong foreshortening/);
  assert.match(text, /full-body/);
  assert.doesNotMatch(text, /Across the four panels|at least three.*panels/);
});

test('quality review and candidate comparison do not reward flattening expressive staging', () => {
  for (const prompt of [quality.buildImageQualityQaPrompt(), quality.buildImageQualityComparisonPrompt()]) {
    assert.match(prompt, /Preserve expressive staging/);
    assert.match(prompt, /foreshortening/);
    assert.match(prompt, /full-body/);
    assert.match(prompt, /Ordinary background people.*not main-cast duplicates/);
  }
});

test('meeting group actions retain the registered cast without inventing mobs or a solo shot', () => {
  for (const action of ['全員が椅子から立ち上がる。', 'SpeakerAが目覚める。他のメンバーも静かに座っている。']) {
    const rule = extractCastLimitRule(`[Camera: low angle]\n状況: ${action}\nSpeakerA「終わりです。」`, castList, { compact: true });
    assert.match(rule, /CAST COUNT: \[SpeakerA\], \[SpeakerB\] each EXACTLY ONCE/);
    assert.doesNotMatch(rule, /SOLO:|ABSENT:|adult mobs/);
  }
});

test('explicit non-cast groups do not pull all registered characters into the shot', () => {
  const rule = extractCastLimitRule('状況: SpeakerAが社員全員に説明する。\nSpeakerA「終わりです。」', castList, { compact: true });
  assert.match(rule, /ABSENT: do NOT draw \[SpeakerB\]/);
});

test('shot execution makes height and full-body framing visible while respecting close-ups', () => {
  assert.match(getPanelShotExecution('overhead wide shot'), /head\/shoulder tops.*upper prop faces/);
  assert.match(getPanelShotExecution('floor-level low angle, full body'), /head-to-feet/);
  assert.match(getPanelShotExecution('floor-level low angle, full body'), /headroom and floor beyond BOTH shoes/);
  assert.match(getPanelShotExecution('floor-level low angle, full body'), /look up/);
  assert.match(getPanelShotExecution('全員の頭からつま先まで入る俯瞰'), /head-to-feet/);
  assert.match(getPanelShotExecution('足元から上半身まで見上げる'), /head-to-feet/);
  assert.doesNotMatch(getPanelShotExecution('顔の超アップ、ローアングル'), /head-to-feet/);
  for (const provider of ['chatgpt', 'gemini']) {
    const prompt = build(provider);
    assert.match(prompt, /SHOT EXECUTION:/);
    assert.match(prompt, /head\/shoulder tops/);
    assert.match(prompt, /look up|undersides.*low horizon\/upward convergence/);
  }
});

test('combined camera and body enhancement designs shot scale and action as one beat', () => {
  const integrated = buildScenarioEnhancementPrompt({ scenario, selectedCategories: ['camera', 'body', 'effects'] });
  assert.match(integrated, /画角と身体動作の一体設計/);
  assert.match(integrated, /頭から足先/);
  assert.match(integrated, /静かな間/);
  const cameraOnly = buildScenarioEnhancementPrompt({ scenario, selectedCategories: ['camera'] });
  assert.doesNotMatch(cameraOnly, /【画角と身体動作の一体設計】/);
});
