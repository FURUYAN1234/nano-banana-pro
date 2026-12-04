import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { createServer } from 'vite';

let server;
let buildEmotionBlock;
let extractEmotionStyle;
let extractActionOnly;
let extractDialogueOnly;

test('saved single-speaker layouts can recover an omitted owner from an explicit named anchor', () => {
  const layout = { x: 0.72, y: 0.12, anchor: '葵の頭側', tail: '上の余白から短く', text: 'あと少し。' };
  const render = (items, speech = '葵:「あと少し。」') => extractDialogueOnly(
    '[1コマ目]\n状況: 葵が顔を上げる。\n' + speech + '\nBalloonLayout: ' + JSON.stringify(items),
    '## 葵\n## 梓', { forImagePrompt: true });
  assert.match(render([layout]), /B1 x=0.72, y=0.12, \[葵\].*tail=上の余白から短く/);
  assert.match(render([{x:0.72,anchor:'葵（コマ外）',route:'右上へ'}]), /\[葵\]/);
  for (const entry of [{...layout,anchor:'梓の頭側'}, {...layout,text:'違う台詞'}, {...layout,speaker:'梓'},
    {...layout,route:'別の経路'}, {...layout,x:1.3}, {...layout,anchor:'葵の隣の梓の頭側'}]) {
    assert.throws(() => render([entry]), /BalloonLayout/);
  }
  assert.throws(() => render([layout,{x:0.3,anchor:'梓の頭側',route:'左上へ'}], '葵:「あと少し。」\n梓:「うん。」'), /BalloonLayout/);
});

test('explicit inline speech after action keeps owners, order and text without turning labels into bubbles', () => {
  const cast = '## 甲\n## 乙';
  const expected = [{speaker:'甲',text:'準備できた！'}, {speaker:'乙',text:'確認した。'}];
  for (const label of ['状況', '状況演出', 'Action', '物理描写']) {
    const panel = `${label}: 甲はチェック欄の「確認待ち」を指す。乙は壁の「作業中」という表示を見る。甲「準備できた！」乙「確認した。」`;
    assert.deepEqual(extractDialogueOnly(panel, cast, {asEntries:true}), expected, label);
  }
  assert.deepEqual(extractDialogueOnly('状況: 甲は札の「準備できた！」を指す。乙は「確認した。」という記述を見る。', cast, {asEntries:true}), []);
  assert.deepEqual(extractDialogueOnly('Camera: 甲の頭を寄りで描く。甲「準備できた！」', cast, {asEntries:true}), []);
  for (const speaker of ['リオ', '山田元議長', '受付係']) {
    const speech = `${speaker}「私が担当します！」`;
    assert.deepEqual(extractDialogueOnly(`状況: 甲は資料を置く。${speech}`, cast, {asEntries:true}),
      extractDialogueOnly(speech, cast, {asEntries:true}), speaker);
  }
  assert.deepEqual(extractDialogueOnly('状況: 黒板「作業中」と書かれた文字を甲が見る。', cast, {asEntries:true}), []);
});

test('an unclosed explicit inline utterance cannot disappear behind an otherwise valid bubble', () => {
  for (const speaker of ['甲', '山田元議長']) {
    assert.throws(() => extractDialogueOnly(`状況: 甲は手を挙げる。${speaker}「途中のまま\n乙「次です。」`, '## 甲\n## 乙', {asEntries:true}), {code:'DIALOGUE_SYNTAX'});
  }
});

test('writing readable on a prop stays visible without creating a speaker or bubble', () => {
  const cast = '## ナツ\n## トオル';
  const action = '状況: 棚の「予備電球」と読める箱を、ナツが両手で手前へ引き、トオルが箱の底を両手で支えて受け取る。ナツは眉を和らげ、目を箱からトオルへ移し、口を閉じた小さな笑みで受け渡しを確かめる。';
  const silent = `[1コマ目]\nBalloonLayout: []\n${action}\nセリフなし`;
  assert.deepEqual(extractDialogueOnly(silent, cast, { asEntries: true }), []);
  assert.match(extractActionOnly(silent, cast), /「予備電球」と読める箱/);
  const continuation = action.replace('状況: ', '状況:\n');
  assert.deepEqual(extractDialogueOnly(continuation, cast, { asEntries: true }), []);
  assert.match(extractActionOnly(continuation, cast), /「予備電球」と読める箱/);

  const spoken = `${action}ナツ「これを使おう。」`;
  assert.deepEqual(extractDialogueOnly(spoken, cast, { asEntries: true }), [{ speaker: 'ナツ', text: 'これを使おう。' }]);
});

test('compact native metadata preserves literal compiler-like speech and validated rear-tail routes', () => {
  const text='乙、[RIGHTMOST] と TAIL TIP LOCK (NEVER PRINT; proximity never reassigns): は合言葉だ。';
  const cast='## 甲\n## 乙';
  const layout=[{speaker:'甲',x:0.8,anchor:'甲の頭の輪郭',route:'右上から甲の頭へ'},{speaker:'乙',x:0.2,anchor:'乙の口元',route:'左上から乙へ'}];
  const panel='[Camera: 甲の肩越し、甲の後頭部を手前に置く]\nBalloonLayout: '+JSON.stringify(layout)+'\n状況: 甲と乙が向き合う。\n甲「'+text+'」\n乙「私は乙。覚えた。」';
  const full=extractDialogueOnly(panel,cast,{forImagePrompt:true});
  const compact=extractDialogueOnly(panel,cast,{forImagePrompt:true,compactMetadata:true});
  const values=value=>[...value.matchAll(/\bB\d+=("(?:\\.|[^"\\])*")/g)].map(match=>JSON.parse(match[1]));
  assert.deepEqual(values(full),[text,'私は乙。覚えた。']);
  assert.deepEqual(values(compact),values(full));
  assert.ok(compact.endsWith(extractDialogueOnly(panel,cast,{forImagePrompt:true,layoutOnly:true,compactMetadata:true})));
  assert.match(compact,/B1 x=0\.8, \[甲\]/);
  assert.match(compact,/B2 x=0\.2, \[乙\]/);
  assert.ok(compact.length<full.length);
});

test('reported translation panel preserves one utterance and keeps card text in the action', () => {
  const panel = `BalloonLayout: [{"speaker":"ヒカリ","x":0.30,"anchor":"画面左側のヒカリの頭の輪郭","route":"左上の余白からヒカリの口元へ短く結ぶ"}]
状況: 五人は鉢巻きと翻訳家風の服のまま机を囲む。「販売の経緯」のカードは校正刷りから離れ、「翻訳・製本・販売方法」のカードは脇に残る。左側のヒカリは校正刷りの「俺様」という語のそばで赤鉛筆を止め、何も書き込まず、その一枚を机の中央へ滑らせる。右側のサエコはカードから紙へ目を移す。リンは眼鏡越しに該当箇所を見つめ、アカリは紙の端を押さえ、ミクはメモから校正刷りへ視線を移す。確定した評価の印はなく、赤鉛筆だけが紙面の余白で止まっている。
ヒカリ「この『俺様』で、読者の目は物語に進む？ それとも訳に止まる？」`;
  const cast = ['ミク', 'リン', 'サエコ', 'アカリ', 'ヒカリ'].map(name => `## ${name}`).join('\n');
  assert.deepEqual(extractDialogueOnly(panel, cast, {asEntries:true}), [
    {speaker:'ヒカリ', text:'この『俺様』で、読者の目は物語に進む？ それとも訳に止まる？'},
  ]);
  assert.doesNotThrow(() => extractDialogueOnly(panel, cast, {forImagePrompt:true}));
  assert.ok(extractActionOnly(panel, cast).includes('「俺様」という語'));
});

test('attributive quotation grammar does not create speech for arbitrary nouns or speakers', () => {
  for (const speaker of ['甲', '研究員', 'セリナ']) {
    const cast = `## ${speaker}\n## 乙`;
    for (const connector of ['という', 'っていう', 'と言う', 'って言う']) {
      for (const noun of ['語', '単語', '表現', '訳語', '名称', '概念', '仮説', '選択肢', '約束', '問い', '呼称', '人物', '合言葉', 'Z案']) {
        const description = `${speaker}は「未確定」${connector}${noun}のそばに線を引き、乙へ問いかける。`;
        const source = `BalloonLayout: [{"speaker":"乙","x":0.5,"anchor":"乙の頭","route":"上から乙へ"}]\n状況: ${description}\n乙「調べよう。」`;
        assert.deepEqual(extractDialogueOnly(source, cast, {asEntries:true, forImagePrompt:true}), [{speaker:'乙',text:'調べよう。'}], description);
        assert.ok(extractActionOnly(source, cast).includes(`「未確定」${connector}${noun}`), description);
      }
    }
  }
});

test('spoken quote predicates and explicit nested quotations retain the actual utterances', () => {
  for (const ending of ['という。', 'と言う。', 'っていう。', 'って言う。', 'と言い、振り向く。', 'といって振り向く。', 'というと、乙がうなずく。', 'と言うが、乙は首を振る。', 'というけれど、乙は首を振る。', 'と小声で言う。', 'と読み上げる。', 'と尋ねる。']) {
    const source = `状況: 甲は「調べよう」${ending}`;
    assert.deepEqual(extractDialogueOnly(source, '## 甲\n## 乙', {asEntries:true}), [{speaker:'甲',text:'調べよう'}], ending);
  }
  for (const [open, close] of [['「','」'], ['『','』'], ['“','”'], ['"','"']]) {
    const text = `この${open}未確定${close}という語を調べよう。`;
    assert.deepEqual(extractDialogueOnly(`甲「${text}」\n乙「了解。」`, '## 甲\n## 乙', {asEntries:true}), [{speaker:'甲',text}, {speaker:'乙',text:'了解。'}]);
  }
});
let extractPlacementRule;
let extractCastLimitRule;
let cleanCastList;
let buildIdentityMatrix;
let extractActingIdentityNotes;
let getCameraForPanel;

test('visual evidence labels remain scene instructions, not speakers or extra bubbles', () => {
  const dialogue = { speaker: '甲', text: '駅から港まで、個別に走る案だって。' };
  for (const label of ['VisualEvidence', 'visualevidence', '- VisualEvidence']) {
    const source = `[1コマ目: 起]\nBalloonLayout: [{"speaker":"甲","x":0.78,"anchor":"右手前の甲の口元","route":"右上の余白から甲へ"}]\n状況: 甲が模型を指す。\n甲「${dialogue.text}」\n${label}: 模型と「技術検証」「需要予測」と書かれた計画パネル。`;
    assert.deepEqual(extractDialogueOnly(source, '## 甲', { asEntries: true }), [dialogue], label);
    assert.doesNotThrow(() => extractDialogueOnly(source, '## 甲', { forImagePrompt: true }), label);
    const action = extractActionOnly(source, '## 甲');
    assert.match(action, /技術検証/);
    assert.match(action, /需要予測/);
  }
  assert.deepEqual(extractDialogueOnly('甲「VisualEvidenceの「技術検証」を確認した。」', '## 甲', { asEntries: true }), [{ speaker: '甲', text: 'VisualEvidenceの「技術検証」を確認した。' }]);
});

test('explicit offscreen continuity does not reinsert named actors into visible cast', () => {
  const cast = '## 甲\n## 乙\n## 丙\n## 丁';
  for (const compact of [true, false]) {
    const rule = extractCastLimitRule('状況: 甲は窓の前に立ち、乙が横で聞く。丙と丁は画面外の前コマ位置を維持。\n甲「ここだよ。」', cast, { compact });
    const count = rule.split('\n').find(line => /CAST COUNT:|ANTI-CLONE REMINDER:/.test(line));
    assert.match(count, /\[甲\].*\[乙\]/);
    assert.doesNotMatch(count, /\[丙\]|\[丁\]/);
    assert.match(rule, /(?:do NOT draw|Do NOT draw) \[丙\], \[丁\]/);
    const allowed = extractCastLimitRule('状況: 甲は画面外の看板を見る。乙は画面外に出ない。丙は窓の横に立つ。\n甲「ここだよ。」', cast, { compact });
    assert.match(allowed.split('\n').find(line => /CAST COUNT:|ANTI-CLONE REMINDER:/.test(line)), /\[甲\].*\[乙\].*\[丙\]/);
  }
});

test('offscreen locations stay out of physical cast while device photos retain their depicted people',()=>{
  const cast='## 甲\n## 乙\n## 丙\n## 丁';
  const text='[Camera: 甲の肩越しの俯瞰]\n状況: 甲と乙がカメラの再生画面を見る。画面には四人全員の集合写真が写る。丙、丁は画角外の展示板側に残っている。\n乙「写真を見よう。」';
  const rule=extractCastLimitRule(text,cast,{compact:true});
  const count=rule.split('\n').find(line=>line.startsWith('CAST COUNT:'));
  assert.match(count,/\[甲\]|\[乙\]/);assert.doesNotMatch(count,/\[丙\]|\[丁\]/);
  assert.match(rule,/DIEGETIC REPLICA LAYER:.*\[丙\].*\[丁\]/);
  assert.doesNotMatch(rule,/ABSENT: do NOT draw \[丙\], \[丁\]/,'photo representations remain allowed');
  const playback=extractCastLimitRule('[Camera: 甲の肩越し]\n状況: 甲と乙が写真を見る。再生画面を主な注視対象とし、前コマと同じ四人の支持姿勢を表示する。丙、丁は画角外の展示板側に残っている。',cast,{compact:true});
  assert.match(playback,/DIEGETIC REPLICA LAYER:.*\[丙\].*\[丁\]/);
  const detailed=extractCastLimitRule('[Camera: 甲の肩越し]\n状況: 甲と乙がカメラの再生画面を見る。画面には、前コマの位置・衣装・左右の手・踏ん張りをそのまま引き継いだ四人全員が写る。丙、丁は画角外にいる。',cast,{compact:true});
  assert.match(detailed,/DIEGETIC REPLICA LAYER:.*\[丙\].*\[丁\]/);
  const ordinary=extractCastLimitRule('状況: 甲は画角外の展示板を見る。乙は画角外に出ない。丙は写真の横に立つ。丁は画面内に立つ。',cast,{compact:true});
  assert.match(ordinary,/CAST COUNT:.*\[甲\].*\[乙\].*\[丙\].*\[丁\]/);
  assert.doesNotMatch(ordinary,/DIEGETIC REPLICA LAYER/,'a camera-frame position is not a device-screen replica');
});

test('an actors shoulder-over gaze does not silently become the cameras shoulder-over view', () => {
  const cast = '## 甲\n## 乙';
  const panel = '[Camera: 左上からの俯瞰]\n状況: 乙は甲の肩越しに用紙を見つめる。甲は机の向こうで説明する。\n甲「ここだよ。」';
  const rule = extractCastLimitRule(panel, cast);
  assert.doesNotMatch(rule, /OTS CAST INSTANCE LOCK|rear head\/shoulder foreground/);
  const explicit = extractCastLimitRule(panel.replace('左上からの俯瞰', '甲の肩越し'), cast);
  assert.match(explicit, /OTS CAST INSTANCE LOCK/);
  const actionShot = extractCastLimitRule('状況: 甲の肩越しから撮影し、乙を捉える。\n乙「ここだよ。」', cast);
  assert.match(actionShot, /OTS CAST INSTANCE LOCK/);
});

test('a guests shoulder in Camera is not reassigned to the actor whose face is beyond it', () => {
  const cast = '## 甲\n## 乙';
  for (const role of ['職員', '案内人', '整備士']) {
    const panel = `[Camera: ${role}の右肩越しから見下ろす。奥の甲の顔は${role}の肩越しに見せる。]\n状況: ${role}が用紙を示し、甲と乙は説明を聞く。\n${role}「ここです。」\n甲「分かりました。」`;
    const rule = extractCastLimitRule(panel, cast, { compact: true });
    assert.doesNotMatch(rule, /FG(?: only)?: \[甲\]|OTS CAST INSTANCE LOCK: \[甲\]/);
    const dialogue = extractDialogueOnly(panel, cast, { forImagePrompt: true });
    assert.doesNotMatch(dialogue, /B2=>\[甲\] visible rear-head/);
  }
  const actual = extractCastLimitRule('[Camera: 甲の右肩越しから、乙の顔を見せる。]\n状況: 甲と乙が話す。\n乙「はい。」', cast, { compact: true });
  assert.match(actual, /FG(?: only)?: \[甲\]/);
});

test('enumerated chorus speakers retain every owner across STEP3 dialogue, action and cast boundaries', () => {
  const names = ['アカリ', 'ヒカリ', 'ミク', 'リン', 'サエコ'];
  const cast = names.map(name => `## ${name}`).join('\n');
  for (const separator of ['・', '、', ',', '／', '・ ', ' / ']) {
    const speaker = names.join(separator);
    const plan = [{ speaker, x: 0.55, anchor: '五人の顔', route: '各人へ分岐' }];
    const source = `BalloonLayout: ${JSON.stringify(plan)}\n${speaker}「雑な生成AIユーザー、作者の声も聞いて！」`;
    assert.deepEqual(extractDialogueOnly(source, cast, {asEntries:true}), [{speaker, text:'雑な生成AIユーザー、作者の声も聞いて！'}]);
    const prompt = extractDialogueOnly(source, cast, {forImagePrompt:true});
    assert.match(prompt, /members=/);
    for (const name of names) assert.ok(prompt.includes(name));
    assert.doesNotMatch(extractActionOnly(source, cast), /作者の声/);
    const count = extractCastLimitRule(source, cast, {compact:true});
    assert.match(count, /TOTAL 5 bodies|exactly 5 bodies/i);
    assert.doesNotMatch(count, /GUEST CONTINUITY/);
  }
});

test('enumerated owners are compared as identities while an interpunct in one registered name is preserved', () => {
  const cast = '## ジョン・スミス\n## 案内役（旅人）\n## はるか';
  for (const [layout, dialogue, allowed] of [
    ['ジョン・スミス', 'ジョン・スミス', true],
    ['ジョン・スミス・はるか', 'はるか、ジョン・スミス', true],
    ['ジョン スミス・はるか', 'はるか・ジョン・スミス', true],
    ['全員（ジョン・スミス・はるか）', 'はるか、ジョン・スミス', true],
    ['はるか・案内役', '全員（案内役・はるか）', true],
    ['ジョン・スミス・店員', '店員／ジョン・スミス', true],
    ['はるか・案内役', '案内役・はるか', true],
    ['ジョン・スミス・はるか', 'ジョン・スミス', false],
    ['ジョン・スミス・はるか', 'ジョン・スミス・店員', false],
  ]) {
    const source = `BalloonLayout: ${JSON.stringify([{speaker:layout,x:0.6,anchor:'頭',route:'口元へ'}])}\n${dialogue}「確認します。」`;
    if (allowed) assert.doesNotThrow(() => extractDialogueOnly(source, cast, {forImagePrompt:true}), layout);
    else assert.throws(() => extractDialogueOnly(source, cast, {forImagePrompt:true}), {code:'BALLOON_LAYOUT_INVALID',reason:'speaker'});
  }
});

test('long registered chorus labels after another quote remain complete owners', () => {
  const names = ['異世界から長い旅を終えて帰ってきた案内役', '宇宙船の操縦をいつも担当している助手'];
  const cast = ['甲', ...names].map(name => `## ${name}`).join('\n');
  const group = names.join('・');
  const plan = [{speaker:'甲',x:0.8,anchor:'甲の頭',route:'甲へ'}, {speaker:group,x:0.2,anchor:'二人の頭',route:'二人へ'}];
  const source = `BalloonLayout: ${JSON.stringify(plan)}\n甲「始めます。」 ${group}「準備できました。」`;
  assert.deepEqual(extractDialogueOnly(source, cast, {forImagePrompt:true,asEntries:true}), [{speaker:'甲',text:'始めます。'}, {speaker:group,text:'準備できました。'}]);
});

test('an explicit distinct owner is not silently assigned to a cast substring', () => {
  const owner = '甲の同僚';
  const source = `BalloonLayout: ${JSON.stringify([{speaker:owner,x:0.6,anchor:'同僚の頭',route:'同僚へ'}])}\n${owner}「確認します。」`;
  assert.deepEqual(extractDialogueOnly(source, '## 甲', {forImagePrompt:true,asEntries:true}), [{speaker:owner,text:'確認します。'}]);
  assert.match(extractCastLimitRule(source, '## 甲', {compact:true}), /GUEST CONTINUITY: \[甲の同僚\]/);
});

test('collective speakers are not extra bodies while actual guest speakers remain counted', () => {
  const cast = '## 甲\n## 乙\n## 丙';
  for (const group of ['全員', 'みんな', '一同', '二人']) {
    const source = `状況: 甲と乙が机を囲む。\n${group}「確認します。」\n甲「準備できた。」`;
    const rule = extractCastLimitRule(source, cast, { compact: true });
    assert.doesNotMatch(rule, new RegExp(`\\[${group}\\]`), group);
    assert.match(rule, /TOTAL 2 bodies|exactly 2 bodies/i, group);
  }
  const guestRule = extractCastLimitRule('状況: 甲と乙が机を囲む。\n店員「確認します。」', cast, { compact: true });
  assert.match(guestRule, /GUEST CONTINUITY: \[店員\]/);
  assert.match(guestRule, /TOTAL 3 bodies|exactly 3 bodies/i);
});

test('layout and dialogue share exact name typography and explicit acting-label normalization', () => {
  const cast = '## 甲\n## 乙\n## ジョン・スミス';
  for (const [speaker, label, expected] of [
    ['【甲】', '【甲】', '甲'], ['[甲]', '甲', '甲'],
    ['ジョンスミス', 'ジョンスミス', 'ジョン・スミス'],
    ['ジョン スミス', 'ジョン・スミス', 'ジョン・スミス'],
    ['甲（驚いて）', '甲（驚いて）', '甲'],
  ]) {
    const plan = [{ speaker, x: 0.7, anchor: '頭', route: '上から口元へ' }];
    const source = `BalloonLayout: ${JSON.stringify(plan)}\n${label}「確認します。」`;
    assert.deepEqual(extractDialogueOnly(source, cast, { asEntries: true, forImagePrompt: true }), [{ speaker: expected, text: '確認します。' }], label);
  }
});

test('collective layout annotations match collective dialogue without assigning it to one member', () => {
  const cast = '## 甲\n## 乙\n## 丙';
  for (const group of ['全員', 'みんな', '一同', '全キャラ', '全メンバー', '二人']) {
    for (const [open, close] of [['（', '）'], ['(', ')'], ['【', '】'], ['[', ']']]) {
      const speaker = `${group}${open}甲・乙${close}`;
      const plan = [{ speaker, x: 0.7, anchor: '二人の頭', route: '二人へ' }];
      for (const label of [group, speaker]) {
        const source = `BalloonLayout: ${JSON.stringify(plan)}\n${label}「確認します。」`;
        const entries = extractDialogueOnly(source, cast, { asEntries: true, forImagePrompt: true });
        assert.equal(entries.length, 1);
        assert.ok(entries[0].speaker.startsWith(group), `${label}: ${entries[0].speaker}`);
        assert.equal(entries[0].text, '確認します。');
        assert.ok(extractDialogueOnly(source, cast, { forImagePrompt: true }).includes('甲・乙'), 'member routing is retained');
      }
    }
  }
});

test('normalization still rejects different people, titles, group members and missing owners', () => {
  const cast = '## 甲\n## 乙\n## 丙\n## 案内役（旅人）';
  for (const [speaker, label] of [
    ['甲', '乙'], ['甲の同僚', '甲'], ['案内役【別の旅人】', '案内役'],
    ['全員（甲・乙）', '甲'], ['甲', '全員'],
    ['全員（甲・乙）', '全員（乙・丙）'], ['全員（甲・店員）', '全員（乙・店員）'],
    ['', ''], ['全員（甲・乙）', '一同'],
  ]) {
    const plan = [{ speaker, x: 0.7, anchor: '頭', route: '上から' }];
    const source = `BalloonLayout: ${JSON.stringify(plan)}\n${label}「確認します。」`;
    assert.throws(() => extractDialogueOnly(source, cast, { forImagePrompt: true }), error => error.code === 'BALLOON_LAYOUT_INVALID' && error.reason === 'speaker', `${speaker}/${label}`);
  }
});

test('collective members can include a scripted guest outside the reference cast', () => {
  const speaker = '全員（ジョン・スミス・店員）';
  const plan = [{ speaker, x: 0.7, anchor: '二人の頭', route: '二人へ' }];
  for (const label of ['全員', '全員（店員・ジョン・スミス）']) {
    const source = `BalloonLayout: ${JSON.stringify(plan)}\n状況: ジョン・スミスと店員が声をそろえる。\n${label}「確認します。」`;
    assert.deepEqual(extractDialogueOnly(source, '## ジョン・スミス', { asEntries: true, forImagePrompt: true }), [{ speaker: '全員', text: '確認します。' }]);
  }
});

test('bracketed cast titles preserve all three reported salt-scene speakers', () => {
  const names = ['ガルーナ【ガル】', 'エムバ・ババトゥンデ【黒き守護者・ババ】', 'ユウ【スミレ】'];
  const words = ['塩一粒が、交渉の札か。', '命に要るものほど、棚の主が強い。', '生き物には欠かせないものね。'];
  const cast = names.map(name => `## ${name}`).join('\n');
  const plan = names.map((speaker, i) => ({ speaker, x: [0.82, 0.53, 0.23][i], anchor: '頭の輪郭', route: '上の余白から口元へ' }));
  const source = `[1コマ目: 起]\nBalloonLayout: ${JSON.stringify(plan)}\n状況: 棚の小さな塩皿を三人が見る。\n${names.map((name, i) => `${name}「${words[i]}」`).join('\n')}`;
  assert.deepEqual(extractDialogueOnly(source, cast, { asEntries: true, forImagePrompt: true }), names.map((speaker, i) => ({ speaker, text: words[i] })));
  const action = extractActionOnly(source, cast);
  assert.ok(action.includes('棚の小さな塩皿'));
  for (const text of words) assert.ok(!action.includes(text), text);
});

test('registered long names and bracketed titles survive speaker parsing without admitting narration', () => {
  for (const name of ['アレクサンドリア・フォン・ヴェストファーレン', '旅人【遠い海より来た案内人】', '旅人[遠い海より来た案内人]']) {
    const cast = `## ${name}\n## 同行者`;
    for (const label of [name, `【${name}】`, `[${name}]`]) {
      const source = `${label}「確かめよう。」\n状況: ${name}は「受付終了」という看板を見る。\n同行者「戻ろう。」`;
      assert.deepEqual(extractDialogueOnly(source, cast, { asEntries: true }), [
        { speaker: name, text: '確かめよう。' }, { speaker: '同行者', text: '戻ろう。' }
      ], label);
      assert.ok(!extractActionOnly(source, cast).includes('確かめよう。'), label);
      assert.ok(extractActionOnly(source, cast).includes('受付終了'), label);
    }
  }
});

test('unknown bracketed names retain their full label while real balloon mismatches still fail', () => {
  const speaker = '旅人【海より来た人】';
  const entry = { speaker, x: 0.7, anchor: '頭の輪郭', route: '上から口元へ' };
  const dialogue = `${speaker}「確かめよう。」`;
  assert.deepEqual(extractDialogueOnly(dialogue, '', { asEntries: true }), [{ speaker, text: '確かめよう。' }]);
  assert.doesNotThrow(() => extractDialogueOnly(`BalloonLayout: ${JSON.stringify([entry])}\n${dialogue}`, '', { forImagePrompt: true }));
  for (const [layout, reason] of [[[entry, { ...entry, x: 0.3 }], 'count'], [[{ ...entry, speaker: '別人' }], 'speaker']]) {
    assert.throws(() => extractDialogueOnly(`BalloonLayout: ${JSON.stringify(layout)}\n${dialogue}`, '', { forImagePrompt: true }), error => error.code === 'BALLOON_LAYOUT_INVALID' && error.reason === reason);
  }
});

test('layout accepts registered title bracket variants but rejects a different title or owner', () => {
  const cast = '## 案内役（遠い海から来た旅人）\n## 同行者（記録係）';
  const speaker = '案内役【遠い海から来た旅人】';
  const item = { speaker, x: 0.7, anchor: '頭の輪郭', route: '上から口元へ' };
  const source = `BalloonLayout: ${JSON.stringify([item])}\n${speaker}「確かめよう。」`;
  assert.deepEqual(extractDialogueOnly(source, cast, { asEntries: true, forImagePrompt: true }), [{ speaker: '案内役', text: '確かめよう。' }]);
  const prompt = extractDialogueOnly(source, cast, { forImagePrompt: true });
  assert.ok(prompt.includes('B1 x=0.7, [案内役]'));
  for (const wrong of ['案内役【別の旅人】', '同行者【記録係】', '未登録の案内役']) {
    assert.throws(() => extractDialogueOnly(source.replace(JSON.stringify([item]), JSON.stringify([{ ...item, speaker: wrong }])), cast, { forImagePrompt: true }), error => error.code === 'BALLOON_LAYOUT_INVALID' && error.reason === 'speaker', wrong);
  }
});

test('quoted document headings remain surface text instead of borrowing a nearby speaker', () => {
  const cast = '- Character [甲]: adult\n- Character [乙]: adult';
  for (const description of ['という記事見出し', 'という記事の見出し', 'っていう新聞のタイトル', 'という見出し', 'という表題', 'という記事']) {
    const source = `状況: 甲は端末へ身を乗り出す。画面には「開催日を変更します」${description}が読める。乙は資料を見返す。\n甲「確認しよう。」\n乙「日程を直そう。」`;
    assert.deepEqual(extractDialogueOnly(source, cast, { asEntries: true }), [
      { speaker: '甲', text: '確認しよう。' }, { speaker: '乙', text: '日程を直そう。' }
    ], description);
    assert.ok(extractActionOnly(source, cast).includes(`「開催日を変更します」${description}が読める。`), description);
  }
});

test('actual spoken headings and plain speech remain dialogue', () => {
  const cast = '- Character [甲]: adult';
  for (const source of [
    '状況: 甲は記事の見出しを「開催日を変更します」と読み上げる。',
    '状況: 甲は「開催日を変更します」という。',
    '状況: 甲は「開催日を変更します」と言う。',
    '甲「開催日を変更しますという記事見出しが読める。」'
  ]) {
    const entries = extractDialogueOnly(source, cast, { asEntries: true });
    assert.equal(entries.length, 1, source);
    assert.equal(entries[0].speaker, '甲');
    assert.ok(entries[0].text.startsWith('開催日を変更します'));
  }
});

test('action preserves a quoted label list and a device state without adding bubbles', () => {
  const cast = '- Character [甲]: adult\n- Character [乙]: adult';
  const labels = ['年内に整備計画', '地域ごとの重点分野', '翌年度の投資枠'];
  const panel = '状況: ' + labels.map(s => `「${s}」`).join('、')
    + 'と記された展示パネルの前。乙は端末の「確認中」を振り返る。\n甲「確認してみよう。」';
  const action = extractActionOnly(panel, cast);
  for (const label of [...labels, '確認中']) assert.ok(action.includes(label), label);
  assert.ok(!action.includes('端末のを'));
  const dialogue = extractDialogueOnly(panel, cast, { forImagePrompt: true });
  assert.ok(dialogue.includes('確認してみよう。'));
  for (const label of labels) assert.ok(!dialogue.includes(label));
});

test('quoted scene values cannot lend speech or mood classification to their neighbors', () => {
  const cast = '- Character [甲]: adult';
  const panel = '状況: 壁のカードには「研究予算の集中？」「設備の競争？」「整備を先に？」。甲は「点検中」の端末に向き直る。\n甲「待ってみよう。」';
  const action = extractActionOnly(panel, cast);
  for (const label of ['研究予算の集中？', '設備の競争？', '整備を先に？', '点検中']) assert.ok(action.includes(label), label);
  assert.ok(!action.includes('待ってみよう。'));
});

test('rear speakers keep their own tail endpoint without exposing an invisible mouth', () => {
  const cast = '- Character [甲]: adult\n- Character [乙]: adult';
  const action = '状況: 甲が資料へ身を寄せ、乙は向かいで答える。\n甲「これかな？」\n乙「表紙を見て。」';
  const rear = extractDialogueOnly('[Camera: 甲の肩越し、後頭部を手前に置く]\n' + action, cast, { forImagePrompt: true });
  assert.match(rear, /B1=>\[甲\] visible rear-head contour/);
  assert.match(rear, /B2=>\[乙\] mouth\/head/);
  assert.doesNotMatch(rear, /B1=>\[甲\] mouth\/head/);
  const profile = extractDialogueOnly('[Camera: 二人の横顔]\n' + action, cast, { forImagePrompt: true });
  assert.match(profile, /B1=>\[甲\] mouth\/head/);
  assert.doesNotMatch(profile, /visible rear-head contour/);

  const plan = [{speaker:'甲',x:0.75,anchor:'右手前の甲の口元',route:'右上の余白から甲の口へ、入口は避ける'}, {speaker:'乙',x:0.25,anchor:'左奥の乙の口元',route:'左上から乙の口元へ'}];
  const withLayout = `[Camera: 甲の肩越し、後頭部を手前に置く]\nBalloonLayout: ${JSON.stringify(plan)}\n${action}`;
  const rendered = extractDialogueOnly(withLayout, cast, { forImagePrompt: true });
  assert.match(rendered, /B1 x=0\.75, \[甲\] 右手前の甲の頭の見える輪郭, tail=右上の余白から甲の頭の見える輪郭へ、入口は避ける/);
  assert.match(rendered, /B2 x=0\.25, \[乙\] 左奥の乙の口元, tail=左上から乙の口元へ/);
  assert.doesNotMatch(rendered, /甲の口/);
  const facing = extractDialogueOnly(withLayout.replace('甲の肩越し、後頭部を手前に置く', '二人の横顔'), cast, { forImagePrompt: true });
  assert.match(facing, /右手前の甲の口元/);
});

test('balloon layout binds planned space to dialogue ownership without becoming printed text', () => {
  const cast = '- Character [甲]: adult\n- Character [乙]: adult';
  const plan = [{speaker:'甲',x:0.78,anchor:'右手前、顔の上',route:'右上の余白から口へ'}, {speaker:'乙',x:0.23,anchor:'左奥、肩越しの顔',route:'左の余白から口へ'}];
  const source = `状況: 甲が手前で身を乗り出し、乙は奥で振り返る。\nBalloonLayout: ${JSON.stringify(plan)}\n甲「準備した。」\n乙「確認した。」`;
  const output = extractDialogueOnly(source, cast, {forImagePrompt:true});
  assert.match(output, /BALLOON LAYOUT.*B1.*0\.78.*右手前.*B2.*0\.23.*左奥/);
  assert.match(output, /B1=>\[甲\].*B2=>\[乙\]/);
  assert.doesNotMatch(extractDialogueOnly(source, cast, {forImagePrompt:true,forScriptLock:true}), /anchor|route|右上の余白/);
  assert.doesNotMatch(extractActionOnly(source, cast), /BalloonLayout|speaker|右上の余白/);
  for (const invalid of [plan.slice(0,1), [...plan].reverse(), [{...plan[0],x:0.1},plan[1]], [{...plan[0],x:1.1},plan[1]], [{...plan[0],route:''},plan[1]]]) {
    assert.throws(() => extractDialogueOnly(source.replace(JSON.stringify(plan), JSON.stringify(invalid)), cast, {forImagePrompt:true}), /BalloonLayout/);
  }
  assert.throws(() => extractDialogueOnly('BalloonLayout: broken\n甲「準備した。」',cast,{forImagePrompt:true}), /BalloonLayout/);
  assert.doesNotThrow(() => extractDialogueOnly('甲「準備した。」',cast,{forImagePrompt:true}));
  assert.doesNotThrow(() => extractDialogueOnly('BalloonLayout: []\nセリフなし',cast,{forImagePrompt:true}));
});

before(async () => {
  server = await createServer({
    appType: 'custom',
    logLevel: 'silent',
    server: { middlewareMode: true }
  });
  const panelUtils = await server.ssrLoadModule('/src/lib/panel-utils.js');
  buildEmotionBlock = panelUtils.buildEmotionBlock;
  extractEmotionStyle = panelUtils.extractEmotionStyle;
  extractActionOnly = panelUtils.extractActionOnly;
  extractDialogueOnly = panelUtils.extractDialogueOnly;
  extractPlacementRule = panelUtils.extractPlacementRule;
  extractCastLimitRule = panelUtils.extractCastLimitRule;
  cleanCastList = panelUtils.cleanCastList;
  buildIdentityMatrix = panelUtils.buildIdentityMatrix;
  extractActingIdentityNotes = panelUtils.extractActingIdentityNotes;
  getCameraForPanel = panelUtils.getCameraForPanel;
});

test('cast inventory includes every actual bubble speaker on one line', () => {
  const cast = '- Character [甲]: adult\n- Character [乙]: adult';
  const rule = extractCastLimitRule('甲「準備した。」 乙「確認した。」', cast, {compact: true});
  assert.match(rule, /CAST COUNT:.*\[甲\].*\[乙\]/);
  assert.doesNotMatch(rule, /ABSENT:.*\[乙\]/);
  assert.doesNotMatch(rule, /SOLO:/);
});

test('explicit background crowd is compatible with a single named speaker', () => {
  const rule = extractCastLimitRule('状況: 甲の背後を群衆が歩く。\n甲「混んでるね。」', '- Character [甲]: adult', {compact: true});
  assert.match(rule, /mobs|background people/i);
  assert.doesNotMatch(rule, /SOLO:|no other people|MONOLOGUE:/i);
});

test('camera tags quoted in dialogue do not override the panel camera', () => {
  const camera = getCameraForPanel('甲「[Camera: low-angle]って何？」', ['fallback shot'], {index: 0});
  assert.equal(camera, 'fallback shot');
});

test('background remaining cast and shortened names cannot be forbidden by generated counts', () => {
  const cast = '## エムバ・ババトゥンデ\n## 氷堂レイジ\n## ガルナ\n## ユウ\n## ミライ';
  const first = extractCastLimitRule('状況: ミライとエムバが話す。奥では他の三人が清掃袋を準備している。\nミライ「ここで食べたい。」\nエムバ・ババトゥンデ「きれいにしよう。」', cast, { compact: true });
  assert.match(first, /exactly 5 bodies/);
  assert.doesNotMatch(first, /ABSENT:/);
  const second = extractCastLimitRule('状況: ガルナが包みを拾い、後方のレイジがカップを拾う。\nガルナ「止めて！」', cast, { compact: true });
  assert.match(second, /CAST COUNT:.*\[氷堂レイジ\]/);
  assert.match(second, /exactly 2 bodies/);
  assert.doesNotMatch(second, /SOLO:/);
});

test('plain cast paragraphs preserve identity details and sunglasses', () => {
  const cast = '## エムバ・ババトゥンデ\nelderly adult, long gray hair in ponytail, white beard, black sunglasses.';
  assert.match(cleanCastList(cast, ''), /white beard, black sunglasses/);
  const matrix = buildIdentityMatrix(cast);
  assert.match(matrix, /gray hair/);
  assert.match(matrix, /MUST HAVE glasses/);
});

test('monochrome identity matrix preserves silhouette length, hair ties, and eyewear shape without source hue', () => {
  const cast = `## リン
- 髪: ライトブラウン、腰に届くロングツインテール、ピンクのリボン [WEIGHTS]: (long twintails:1.5), (light brown hair:1.4), (pink ribbons:1.1)
- 眼鏡: 大きめの丸眼鏡（オーバル型） [WEIGHTS]: (glasses:1.2), (round glasses:1.1)`;
  const matrix = buildIdentityMatrix(cast, { monochrome: true });

  assert.match(matrix, /waist-length twintails/i);
  assert.match(matrix, /ribbon hair ties/i);
  assert.match(matrix, /MUST HAVE glasses \(large round\/oval; do NOT remove\)/i);
  assert.doesNotMatch(matrix, /pink|brown/i);
});

after(async () => {
  await server?.close();
});

test('source metadata never becomes dialogue, placement or action', () => {
  const cast = '## 太郎\n- black hair';
  for (const source of ['出典「An article headline」', '参考リンク: [An article headline](https://example.com/news)', 'Source: "An article headline"']) {
    const panel = `状況: 太郎が紙を持つ。\n太郎「出典を確認したよ」\n${source}`;
    assert.doesNotMatch(extractDialogueOnly(panel, cast), /An article|example\.com/);
    assert.doesNotMatch(extractActionOnly(panel, cast), /An article|example\.com/);
    assert.doesNotMatch(extractPlacementRule(panel, cast), /\[出典\]|\[Source\]|An article/);
    assert.match(extractDialogueOnly(panel, cast), /出典を確認したよ/);
  }
});

test('Action metadata retains silent actors in panel cast limits', () => {
  const cast = '## 1. 太郎\n- black hair\n## 2. 花子\n- brown hair';
  const rule = extractCastLimitRule('[2コマ目: 承]\nAction: 太郎が鞄を開き、花子が中をのぞく。\n太郎「ここだよ！」', cast, { compact: true });
  assert.doesNotMatch(rule, /SOLO/);
  assert.match(rule, /花子/);
  assert.doesNotMatch(rule, /ABSENT[^\n]*花子/);
});

test('a fully silent panel keeps named Action actors instead of marking the whole cast absent', () => {
  const cast = '## ミク\n- blonde hair\n## リン\n- brown twintails, glasses\n## サエコ\n- black hair';
  const rule = extractCastLimitRule('状況: ミクはリンの隣へ座り直し、リンは古い半券をミクの掌へ重ねる。\nセリフなし', cast, { compact: true });

  assert.match(rule, /CAST COUNT:.*\[ミク\].*\[リン\]/);
  assert.match(rule, /CAST INSTANCE LOCK:.*one physical body silhouette.*scripted depth/is);
  assert.match(rule, /NO OTHER ACTORS: exactly 2 bodies/);
  assert.doesNotMatch(rule, /ABSENT unless explicitly required/);
  assert.doesNotMatch(rule, /ABSENT:[^\n]*ミク|ABSENT:[^\n]*リン/);
});

test('reaction mentions reuse one physical body while scripted miniature replicas stay in their own layer', () => {
  const cast = '## Person1\n- blonde hair\n## Person2\n- brown hair\n## Person3\n- black hair\n## Person4\n- orange hair\n## Person5\n- glasses';
  const reactionPanel = `Camera: Person4を前景に置き、奥でPerson1、Person2、Person3、Person5が身を反らす。
状況: Person4がキーボードを打つ。（リアクション: Person1→肩を上げる、Person2→前のめり、Person3→腕を伸ばす、Person5→両手を握る）
Person4「動いた！」`;
  const reactionRule = extractCastLimitRule(reactionPanel, cast, { compact: true });

  assert.match(reactionRule, /CAST INSTANCE LOCK:.*Camera\/Action\/dialogue\/reaction.*same physical body/is);
  assert.match(reactionRule, /NO OTHER ACTORS: exactly 5 bodies/);
  assert.doesNotMatch(reactionRule, /DIEGETIC REPLICA LAYER/);

  const replicaPanel = `状況: 五人が展示ケースをのぞく。箱の中には今の場面を再現した極小の展示室があり、ミニチュアの五人は全員、紙を見上げる。現実のPerson1、Person2、Person3、Person4、Person5は箱の外で立ち止まる。
セリフなし`;
  const replicaRule = extractCastLimitRule(replicaPanel, cast, { compact: true });

  assert.match(replicaRule, /DIEGETIC REPLICA LAYER:.*\[Person1\].*\[Person2\].*\[Person3\].*\[Person4\].*\[Person5\]/is);
  assert.match(replicaRule, /one tiny replica each.*inside the explicitly scripted container\/surface/is);
  assert.match(replicaRule, /PHYSICAL TOTAL 5 full-size bodies; no other full-size actors/i);
  assert.doesNotMatch(replicaRule, /NO OTHER ACTORS: exactly 5 bodies/);

  const ordinaryModelPanel = '状況: 五人が鉄道模型を囲み、Person1が模型の列車を指し、Person2、Person3、Person4、Person5が実物の展示台を見る。';
  const ordinaryModelRule = extractCastLimitRule(ordinaryModelPanel, cast, { compact: true });
  assert.doesNotMatch(ordinaryModelRule, /DIEGETIC REPLICA LAYER/);
  assert.match(ordinaryModelRule, /NO OTHER ACTORS: exactly 5 bodies/);
});

test('acting identity headings remain behavior rules and never become cast members', () => {
  const cast = `## ミク\n- blonde hair\n## リン\n- brown hair\n## 演技癖\n- ミク: 大きく身体を開く。\n- リン: 前傾し、細かく指を動かす。`;
  const matrix = buildIdentityMatrix(cast);
  const rule = extractCastLimitRule('状況: ミクとリンが半券を見る。\nセリフなし', cast, { compact: true });
  const acting = extractActingIdentityNotes(cast);

  assert.doesNotMatch(matrix, /\[演技癖\]/);
  assert.doesNotMatch(rule, /\[演技癖\]/);
  assert.match(acting, /ACTING IDENTITY NOTES/);
  assert.match(acting, /ミク: 大きく身体を開く/);
  assert.match(acting, /リン: 前傾し、細かく指を動かす/);
});

test('a scripted non-cast role counts as a visible person instead of contradicting the panel action', () => {
  const cast = '## ミク\n- blonde hair\n## リン\n- brown twintails, glasses';
  const panel = `状況: 商店主は福引台の向こうからミクへ巻物を渡す。ミクは受け取り、リンは肩越しに見守る。
商店主「こちら、伝説の巻物でございます。」`;
  const rule = extractCastLimitRule(panel, cast, { compact: true });

  assert.match(rule, /CAST COUNT:.*\[商店主\].*\[ミク\].*\[リン\]/);
  assert.match(rule, /exactly 3 bodies/);
  assert.doesNotMatch(rule, /exactly 2 bodies/);
  assert.match(rule, /GUEST CONTINUITY:.*\[商店主\].*preserve identity, age, clothing, props and action\/spatial continuity/i);
});

test('an unqualified counted group matching the cast retains silent cast members', () => {
  for (const [count, label] of [[3, '3'], [5, '５'], [5, '五']]) {
    const names = Array.from({ length: count }, (_, i) => `Person${i + 1}`);
    const cast = names.map(name => `## ${name}\n- dark hair`).join('\n');
    for (const action of [
      `[Camera: 引き。${label}人がテーブルを囲む。]\n状況: Person1が札を指す。`,
      `状況: ${label}人は店員を見上げる。`,
    ]) {
      const rule = extractCastLimitRule(`${action}\n店員「こちらです」`, cast, { compact: true });
      for (const name of names) assert.match(rule, new RegExp(`\\[${name}\\]`));
      assert.doesNotMatch(rule, /ABSENT:|SOLO:|MONOLOGUE:/);
    }
  }
});

test('counted strangers, partial groups and spoken counts do not summon the entire cast', () => {
  const cast = '## Person1\n- dark hair\n## Person2\n- light hair\n## Person3\n- glasses';
  for (const action of ['状況: 客3人が窓際に座る。', '状況: 2人が窓際に座る。', '状況: Person1が本を置く。']) {
    const rule = extractCastLimitRule(`${action}\nPerson1「3人が来たよ」`, cast, { compact: true });
    assert.match(rule, /ABSENT:[^\n]*Person2[^\n]*Person3/);
  }
});

const CAST_LIST = `
## ミク
- blonde hair
## リン
- brown hair
## サエコ
- black hair
## アカリ
- orange hair
## ヒカリ
- blonde hair
`;

test('promotes distinctly spoken action quotes while preserving explicit dialogue order', () => {
  const panelText = `
[4コマ目: 結]
[EMOTION: ULTRA_IMPACT]
状況: 奥から謎のAI推進派おじさんが背後霊のようにスライディング乱入、「全部AIで自動生成できるのにー！」と両手をブン投げて絶叫。瞬間、全員の顔が真っ赤に膨張し、頭頂部から怒りのオーラが噴火。
全員「お前のせいだー！！」
`;

  const dialogue = extractDialogueOnly(panelText, CAST_LIST);

  assert.match(dialogue, /Speech Bubble 1 \[謎のAI推進派おじさん\]: "全部AIで自動生成できるのにー！"/);
  assert.match(dialogue, /Speech Bubble 2 \[全員\]: "お前のせいだー！！"/);
});

test('keeps embedded spoken quotes out of visual action text', () => {
  const panelText = `
[4コマ目: 結]
状況: 奥から謎のAI推進派おじさんが背後霊のようにスライディング乱入、「全部AIで自動生成できるのにー！」と両手をブン投げて絶叫。
全員「お前のせいだー！！」
`;

  const action = extractActionOnly(panelText, CAST_LIST);

  assert.doesNotMatch(action, /全部AIで自動生成できるのにー！/);
  assert.doesNotMatch(action, /listed dialogue content/);
  assert.doesNotMatch(action, /do not render this quoted text/);
});

test('does not turn explicit handwriting quotes into speech bubbles', () => {
  const panelText = `
[3コマ目: 転]
状況: サエコは「風紀」とだけ太字で書きながら、怒りで顔面が紅潮している。
アカリ「私、カロリーゼロのポテチ描いた！」
`;

  const dialogue = extractDialogueOnly(panelText, CAST_LIST);

  assert.doesNotMatch(dialogue, /風紀/);
  assert.match(dialogue, /Speech Bubble 1 \[アカリ\]: "私、カロリーゼロのポテチ描いた！"/);
});

test('keeps enumerated display text on its surface and maps only explicit dialogue to speakers', () => {
  const cast = `
## 読子
- round glasses
## 管理者
- black hair
`;
  const panelText = `
[2コマ目: 承]
状況: 読子は案内板の「商品A」「商品B」と「配送に関するお知らせ」の文字を読み、眉を寄せたまま管理者へ顔を向ける。管理者は案内板を見つめる。
読子「配送の状況を確認しています。」
管理者「必要な物が、ここまで届かないのか。」
`;

  const dialogue = extractDialogueOnly(panelText, cast, { forImagePrompt: true });
  const action = extractActionOnly(panelText, cast);

  assert.doesNotMatch(dialogue, /商品A|商品B|配送に関するお知らせ/);
  assert.match(dialogue, /B1="配送の状況を確認しています。"/);
  assert.match(dialogue, /B2="必要な物が、ここまで届かないのか。"/);
  assert.match(dialogue, /B1=>\[読子\] mouth\/head/);
  assert.match(dialogue, /B2=>\[管理者\] mouth\/head/);
  assert.match(action, /案内板の「商品A」「商品B」と「配送に関するお知らせ」の文字を読み/);
});

test('keeps printed surface quotes out of bubbles despite nearby speech-like nouns and verbs', () => {
  const cast = '## 甲\n## 乙';
  for (const description of [
    '甲は左手で「区分A」と印字された配置表を掲げ、右手で崩れかけた返却本の束を押さえる。',
    '甲は「受付中」と記された札を持ち、呼出番号を確認する。',
    '甲は「調整中」と表示された画面の横で発表資料を揃える。',
    '甲は「運休」と記された札を見て、乙に問いかける。',
    '甲は「足元注意！」という文字を掲示し、乙へ話しかける。',
    '甲は掲示板の「休業」「再開未定」の文字を黙って読み、乙へ顔を向ける。'
  ]) {
    const panel = `状況: ${description}\n甲「詳しく確認します。」`;
    assert.equal(extractDialogueOnly(panel, cast), '(Speech Bubble 1 [甲]: "詳しく確認します。")', description);
    for (const quote of description.match(/「[^」]+」/g)) {
      assert.ok(extractActionOnly(panel, cast).includes(quote), `${description}: ${quote} must stay on its surface`);
    }
  }
});

test('attributes embedded speech to each clause subject rather than an earlier speaker or the listener', () => {
  const cast = '## 甲\n## 乙';
  assert.equal(
    extractDialogueOnly('状況: 甲は「最初だ！」と叫び、乙は「次だ！」と答える。', cast),
    '(Speech Bubble 1 [甲]: "最初だ！"), (Speech Bubble 2 [乙]: "次だ！")'
  );
  assert.equal(
    extractDialogueOnly('状況: 甲が乙へ「急いで！」と叫ぶ。', cast),
    '(Speech Bubble 1 [甲]: "急いで！")'
  );
});

test('an article quotation noticed by a character is not that character speaking', () => {
  const cast = '## サエコ\n## リン';
  const panel = `状況: リンは訃報の記事を開く。サエコは記事の中の「早過ぎだよ甲野」という事務所の言葉で目を止める。
サエコ「47歳で急逝されたと、書かれてる。」`;
  const dialogue = extractDialogueOnly(panel, cast, { forImagePrompt: true });
  assert.match(dialogue, /B1="47歳で急逝されたと、書かれてる。"/);
  assert.doesNotMatch(dialogue, /早過ぎだよ甲野|B2=/);
  assert.match(extractActionOnly(panel, cast), /「早過ぎだよ甲野」という事務所の言葉/);

  const attributed = extractDialogueOnly('状況: サエコは「信じられない」という関係者の言葉を読み、黙る。\nサエコ「記事を閉じよう。」', cast, { forImagePrompt: true });
  assert.match(attributed, /B1="記事を閉じよう。"/);
  assert.doesNotMatch(attributed, /信じられない|B2=/);

  const spoken = extractDialogueOnly('状況: サエコは「確認します」と言い、記事を閉じる。', cast, { forImagePrompt: true });
  assert.match(spoken, /B1="確認します"/);
  const readAloud = extractDialogueOnly('状況: サエコは記事の中の「ご冥福を祈ります」と読み上げる。', cast, { forImagePrompt: true });
  assert.match(readAloud, /B1="ご冥福を祈ります"/);
});

test('preserves separate same-line speakers, including identical explicit replies', () => {
  const cast = '## 甲\n## 乙';
  for (const separator of [' ', '']) {
    assert.equal(extractDialogueOnly(`甲「はい！」${separator}乙「はい！」`, cast),
      '(Speech Bubble 1 [甲]: "はい！"), (Speech Bubble 2 [乙]: "はい！")');
  }
});

test('preserves repeated explicit bubbles by the same speaker in script order', () => {
  assert.equal(extractDialogueOnly('甲「本当に？」\n甲「本当に？」', '## 甲'),
    '(Speech Bubble 1 [甲]: "本当に？"), (Speech Bubble 2 [甲]: "本当に？")');
});

test('keeps tail indexes aligned when an unattributed bubble precedes a named speaker', () => {
  const dialogue = extractDialogueOnly('「先に行って！」\n乙「わかった！」', '## 乙', { forImagePrompt: true });
  assert.match(dialogue, /B1="先に行って！"/);
  assert.match(dialogue, /B2="わかった！"/);
  assert.match(dialogue, /B2=>\[乙\] mouth\/head/);
  assert.doesNotMatch(dialogue, /B1=>\[乙\]/);
});

test('preserves parentheses and nested quotes inside verbatim dialogue', () => {
  const text = '料金は千円（税込）です。「割引」は明日から！';
  assert.equal(extractDialogueOnly(`甲（驚いて）「${text}」`, '## 甲'),
    `(Speech Bubble 1 [甲]: "${text}")`);
});

test('maps a trailing speaker annotation without rendering it as dialogue', () => {
  assert.match(extractDialogueOnly('「こちらですよ！」（乙）', '## 乙', { forImagePrompt: true }),
    /B1=>\[乙\] mouth\/head/);
});

test('does not leak no-dialogue placeholders into visual action or erase another speaker', () => {
  for (const marker of ['セリフなし', 'セリフ: なし', '無言', 'Dialogue: none', 'No dialogue']) {
    const panel = `状況: 乙は甲へ手を振る。\n甲「こちらですよ！」\n${marker}`;
    assert.equal(extractActionOnly(panel, '## 甲\n## 乙'), '乙は甲へ手を振る。');
    assert.equal(extractDialogueOnly(panel, '## 甲\n## 乙'), '(Speech Bubble 1 [甲]: "こちらですよ！")');
  }
});

test('does not promote quoted ambient sounds into speech bubbles', () => {
  const panelText = `
[2コマ目: 承]
状況: サエコが資料を指で押さえる。アカリはカップを戻し、遠くでスプーンの「カチャ」という音。
サエコ「停止権限を持つみたい。」
リン「罰金もあるんだ…。」
`;

  const dialogue = extractDialogueOnly(panelText, CAST_LIST);

  assert.doesNotMatch(dialogue, /カチャ/);
  assert.match(dialogue, /Speech Bubble 1 \[サエコ\]: "停止権限を持つみたい。"/);
  assert.match(dialogue, /Speech Bubble 2 \[リン\]: "罰金もあるんだ…。"/);
});

test('routes combined acoustic and visual direction labels to action instead of bubbles', () => {
  const cases = [
    '効果音・演出',
    '演出／効果音',
    'SFX / 演出'
  ];

  for (const label of cases) {
    const panelText = `
[1コマ目: 起]
${label}: 「ジジ…」と虫の音、アスファルトから陽炎が立つ。
ミク「確認するよ。」
`;

    const dialogue = extractDialogueOnly(panelText, CAST_LIST);
    const action = extractActionOnly(panelText, CAST_LIST);

    assert.doesNotMatch(dialogue, /ジジ|虫の音|陽炎|効果音|SFX/);
    assert.match(dialogue, /Speech Bubble 1 \[ミク\]: "確認するよ。"/);
    assert.doesNotMatch(action, /(?:効果音|演出|SFX)\s*[・･／/]?\s*(?:効果音|演出)?\s*[:：]/);
    assert.match(action, /「ジジ…」と虫の音、アスファルトから陽炎が立つ。/);
  }
});

test('keeps staging-and-gag directions and their explicit SFX out of speech bubbles', () => {
  const panelText = `
[2コマ目: 承]
演出・ギャグ: ヒカリの手に汗が滲み、プラカードに「ギュッ」という擬音。空気がピリッと張り詰め、プラカード同士が「カサッ」と擦れる音。
ヒカリ「プログラマーは、AI便利って言うけど…！」
リン「こっちは生きるか死ぬかなんだから！」
`;

  const dialogue = extractDialogueOnly(panelText, CAST_LIST);
  const action = extractActionOnly(panelText, CAST_LIST);

  assert.doesNotMatch(dialogue, /演出・ギャグ|ヒカリの手に汗|ギュッ|カサッ/);
  assert.match(dialogue, /Speech Bubble 1 \[ヒカリ\]: "プログラマーは、AI便利って言うけど…！"/);
  assert.match(dialogue, /Speech Bubble 2 \[リン\]: "こっちは生きるか死ぬかなんだから！"/);
  assert.doesNotMatch(action, /演出・ギャグ\s*[:：]/);
  assert.match(action, /ヒカリの手に汗が滲み/);
  assert.match(action, /「ギュッ」という擬音/);
  assert.match(action, /「カサッ」と擦れる音/);
});

test('keeps gag-direction prose out of speech bubbles when the structural label is reversed', () => {
  const cases = [
    {
      panelText: `
[2コマ目: 承]
ギャグ演出: 「羞恥」の文字がカナの頭上で赤く点滅、カナは両手をバタバタ。
カナ「この“共感性羞恥”…ガチで心えぐられるやつだよ…！」
`,
      expectedDialogue: 'この“共感性羞恥”…ガチで心えぐられるやつだよ…！',
      directionText: '「羞恥」の文字がカナの頭上で赤く点滅、カナは両手をバタバタ。'
    },
    {
      panelText: `
[3コマ目: 転]
ギャグ演出: ユリエの目がキラリと光り、背景に「観察中…」の小さな効果音。
ユリエ「私たちの黒歴史、まさかこんな形で…さらされてたのかもね。」
`,
      expectedDialogue: '私たちの黒歴史、まさかこんな形で…さらされてたのかもね。',
      directionText: 'ユリエの目がキラリと光り、背景に「観察中…」の小さな効果音。'
    },
    {
      panelText: `
[4コマ目: 結]
ギャグ演出: ショウコの背後に「バグ多発！」の効果音マーク、リンの頭上に「バグ」の吹き出し、カナの頭上に「現実ショック」のフキダシ。
ショウコ「現実の方が、バグだらけだよ。」
`,
      expectedDialogue: '現実の方が、バグだらけだよ。',
      directionText: 'ショウコの背後に「バグ多発！」の効果音マーク、リンの頭上に「バグ」の吹き出し、カナの頭上に「現実ショック」のフキダシ。'
    }
  ];

  const castList = `
## リン
- brown hair
## カナ
- orange hair
## ユリエ
- blonde hair
## ショウコ
- black hair
`;

  for (const { panelText, expectedDialogue, directionText } of cases) {
    const dialogue = extractDialogueOnly(panelText, castList);
    const action = extractActionOnly(panelText, castList);

    assert.doesNotMatch(dialogue, /ギャグ演出|文字がカナの頭上|ユリエの目がキラリ|ショウコの背後/);
    assert.match(dialogue, new RegExp(expectedDialogue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.doesNotMatch(action, /ギャグ演出\s*[:：]/);
    assert.match(action, new RegExp(directionText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
});

test('normalizes bullets, spacing, separators, and wrappers around staging-gag labels', () => {
  const directionText = '「羞恥」の文字がカナの頭上で赤く点滅、カナは両手をバタバタ。';
  const variants = [
    `- ギャグ演出: ${directionText}`,
    `* ギャグ 演出： ${directionText}`,
    `・演出 ギャグ: ${directionText}`,
    `【ギャグ演出: ${directionText}】`,
    `[演出 / ギャグ： ${directionText}]`
  ];
  const castList = `
## カナ
- orange bob hair
`;

  for (const stagingLine of variants) {
    const panelText = `
[2コマ目: 承]
${stagingLine}
カナ「この“共感性羞恥”…ガチで心えぐられるやつだよ…！」
`;
    const dialogue = extractDialogueOnly(panelText, castList);
    const action = extractActionOnly(panelText, castList);

    assert.doesNotMatch(dialogue, /ギャグ|演出|文字がカナの頭上/);
    assert.match(dialogue, /この“共感性羞恥”…ガチで心えぐられるやつだよ…！/);
    assert.doesNotMatch(action, /(?:ギャグ\s*(?:[・･／/]\s*)?演出|演出\s*(?:[・･／/]\s*)?ギャグ)\s*[:：]/);
    assert.doesNotMatch(action, /^[\s\S]*[【\[]|[】\]]\s*$/);
    assert.match(action, /「羞恥」の文字がカナの頭上で赤く点滅、カナは両手をバタバタ。/);
  }
});

test('removes quoted ambient-sound lettering while preserving grammatical visual action', () => {
  const panelText = `
[4コマ目: 結]
状況: ミクがテーブルの下を凝視し、椅子の軋む「ギシ…」という音。
ミク「スイッチはどこだろう？」
`;

  const action = extractActionOnly(panelText, CAST_LIST);

  assert.doesNotMatch(action, /ギシ/);
  assert.match(action, /椅子の軋む音/);
  assert.doesNotMatch(action, /椅子の軋む(?:いう|という)音/);
});

test('does not promote action quote fragments already covered by explicit dialogue', () => {
  const panelText = `
[3コマ目: 転]
状況: リンが肩越しに原稿をめくりながら「90秒なら…」と目をギラギラさせてアカリに囁きかけ、アカリは口をへの字にして歯を食いしばりながら「35分は…」と顔面蒼白で言い放つ。
リン「90秒なら我慢して見られるよ！」
アカリ「35分は…とても最後まで見られない…」
ミク「ひどいよー…。」
`;

  const dialogue = extractDialogueOnly(panelText, CAST_LIST);

  assert.doesNotMatch(dialogue, /Speech Bubble \d \[リン\]: "90秒なら…"/);
  assert.doesNotMatch(dialogue, /Speech Bubble \d \[アカリ\]: "35分は…"/);
  assert.match(dialogue, /Speech Bubble 1 \[リン\]: "90秒なら我慢して見られるよ！"/);
  assert.match(dialogue, /Speech Bubble 2 \[アカリ\]: "35分は…とても最後まで見られない…"/);
  assert.match(dialogue, /Speech Bubble 3 \[ミク\]: "ひどいよー…。"/);
});

test('does not promote unowned action narration quotes into speech bubbles', () => {
  const panelText = `
[4コマ目: 結]
状況: スタジオ全景、全員が机の上にペンや資料を「バンバンバンバン！！」と猛烈な勢いで叩きつけ、「今しかない！」の大絶叫がスタジオに轟く。
アカリ「我々の仕事が奪われないうちにこの才能を潰そう！」
リン「御意！」
サエコ「AI作品は無条件で却下よね！」
`;

  const dialogue = extractDialogueOnly(panelText, CAST_LIST);

  assert.doesNotMatch(dialogue, /Speech Bubble \d: "今しかない！"/);
  assert.doesNotMatch(dialogue, /バンバンバンバン/);
  assert.match(dialogue, /Speech Bubble 1 \[アカリ\]: "我々の仕事が奪われないうちにこの才能を潰そう！"/);
  assert.match(dialogue, /Speech Bubble 2 \[リン\]: "御意！"/);
  assert.match(dialogue, /Speech Bubble 3 \[サエコ\]: "AI作品は無条件で却下よね！"/);
});

test('promotes only attributable spoken quotes inside situation notes and excludes reaction-only quotes', () => {
  const panelText = `
[2コマ目: 承]
[EMOTION: PANIC+GROTESQUE]
状況: アカリは頬を膨らませ口に手を突っ込む勢いで「綿あめ…！」と呻き、ヒカリはメガネが斜めにずれたまま「うぅ…」と呟く。サエコは看板に向かって「職務質問！」と叫び出しそうな気配。
リン「昭和の幽霊が出そうだね。」
アカリ「屋台の綿あめどこ？」
（リアクション: サエコ→「撤収！」と叫びつつ隊列を調整。ヒカリ→指でメガネを直す）
`;

  const dialogue = extractDialogueOnly(panelText, CAST_LIST);

  assert.match(dialogue, /Speech Bubble 1 \[アカリ\]: "綿あめ…！"/);
  assert.match(dialogue, /Speech Bubble 2 \[ヒカリ\]: "うぅ…"/);
  assert.match(dialogue, /Speech Bubble 3 \[サエコ\]: "職務質問！"/);
  assert.match(dialogue, /Speech Bubble 4 \[リン\]: "昭和の幽霊が出そうだね。"/);
  assert.match(dialogue, /Speech Bubble 5 \[アカリ\]: "屋台の綿あめどこ？"/);
  assert.doesNotMatch(dialogue, /Speech Bubble \d+ \[サエコ\]: "撤収！"/);
});

test('does not promote wrapped enhanced direction group reactions into speech bubbles', () => {
  const speaker = '\u30df\u30af';
  const shout = '\u30ae\u30e3\u30fc\u30c3\uff01';
  const finalLine = '\u307e\u3042\u3001\u3069\u3063\u3061\u306b\u8ee2\u3093\u3067\u3082\u8acb\u6c42\u66f8\u306f\u9003\u3052\u3066\u3053\u306a\u3044\u3088\u306d\u2661';
  const panelText = `
[4\u30b3\u30de\u76ee: \u7d50]
[EMOTION: DARK_ANIME\u2192COMEDY_DREAD]
\u7a93\u306e\u5916\u306b\u5de8\u5927\u5316\u3057\u305f\u300c\u7a0e\u300d\u306e\u6587\u5b57\u3002
\u5168\u54e1\u306f\u4e00\u77ac\u300c\u547c\u5438\u304c\u6b62\u307e\u3063\u305f\u300d\u3088\u3046\u306a\u786c\u76f4\u72b6\u614b\u304b\u3089\u4e00\u6589\u306b\u300c${shout}\u300d\u3068\u30ea\u30a2\u30af\u30b7\u30e7\u30f3\u7206\u767a\u3002
${speaker}\u300c${finalLine}\u300d`;

  const dialogue = extractDialogueOnly(panelText, CAST_LIST);

  assert.equal(dialogue.includes(shout), false);
  assert.equal(dialogue.includes('\u547c\u5438\u304c\u6b62\u307e\u3063\u305f'), false);
  assert.equal(dialogue.includes(`Speech Bubble 1 [${speaker}]: "${finalLine}"`), true);
});

test('keeps markdown expression sections and quoted mouth-shape descriptions out of dialogue', () => {
  const panelText = `
[4コマ目: 結]
**表情:**
- アカリ：目をうるうるさせ、口をヘの字に曲げて脱力。
- ミク：目が半分閉じて、口からため息の「ふー」が出ている。
- リン：点目で無表情、口は一直線。
- ヒカリ：やや頬を膨らませて無言。
**身体/間合い:**
- アカリは椅子で膝を抱え、体を小さくして前景。
**演出:**
- 「フー…」とため息、「カタ…」とペンが転がる音。
**背景:**
- 書棚のファイルに沈黙。
**セリフ:**
アカリ「もう、真面目に生きるしかない…。」`;

  const dialogue = extractDialogueOnly(panelText, CAST_LIST);
  const action = extractActionOnly(panelText, CAST_LIST);

  assert.equal(dialogue, '(Speech Bubble 1 [アカリ]: "もう、真面目に生きるしかない…。")');
  assert.doesNotMatch(dialogue, /表情|身体|演出|背景|目が半分閉じて|点目で無表情|頬を膨らませ|フー|カタ|\*\*/);
  assert.match(action, /ミク：目が半分閉じて、口からため息/);
  assert.match(action, /リン：点目で無表情、口は一直線。/);
  assert.match(action, /ヒカリ：やや頬を膨らませて無言。/);
  assert.match(action, /ため息.*ペンが転がる音。/);
});

test('routes combined visual-direction labels to action without creating a speaker or bubble', () => {
  const panelText = `
[3コマ目: 転]
[EMOTION: DARK_ANIME]
状況: アカリが棚前で両手を広げ、リンとミクが反応する。
身体・表情・演出: アカリは顔を紅潮させて両手を広げ、リンはカゴを持ちながら腰が引けている。ミクは額に汗、指を突き出している。「ゴゴゴゴ…」と棚からマヨ瓶のプレッシャー効果音。
ミク「これヤバい！」
アカリ「このコク…もう一生離れられないっ！」
リン「世界がマヨで埋まる日、リアルにありそう…！」`;

  const dialogue = extractDialogueOnly(panelText, CAST_LIST, { forImagePrompt: true });
  const action = extractActionOnly(panelText, CAST_LIST);
  const placement = extractPlacementRule(panelText, CAST_LIST, { compact: true });

  assert.match(dialogue, /B1="これヤバい！"/);
  assert.match(dialogue, /B2="このコク…もう一生離れられないっ！"/);
  assert.match(dialogue, /B3="世界がマヨで埋まる日、リアルにありそう…！"/);
  assert.doesNotMatch(dialogue, /身体・表情・演出|顔を紅潮|ゴゴゴゴ/);
  assert.match(action, /アカリは顔を紅潮させて両手を広げ/);
  assert.doesNotMatch(action, /身体・表情・演出\s*[:：]/);
  assert.doesNotMatch(placement, /身体・表情・演出/);
});

test('removes control tokens from visual action while keeping the situation body', () => {
  const panelText = `
[1コマ目: 起]
[EMOTION: OVERDRIVE_SUSPENSE]
[Camera: Dramatic Dutch Angle Wide + Low-Angle]
状況: 部屋全体にサーチライトのような強烈な光が差し、リンはネット記事のスマホを頭上に掲げる。サエコ→腕組み＋顔に青筋、ミク→雑誌をバシバシめくる
リン「AIでウイルス作った19歳が逮捕だって。」
`;

  const action = extractActionOnly(panelText, CAST_LIST);

  assert.doesNotMatch(action, /\[EMOTION:/);
  assert.doesNotMatch(action, /OVERDRIVE_SUSPENSE/);
  assert.doesNotMatch(action, /\[Camera:/);
  assert.doesNotMatch(action, /Dramatic Dutch Angle/);
  assert.doesNotMatch(action, /状況[:：]/);
  assert.match(action, /部屋全体にサーチライト/);
  assert.match(action, /リンはネット記事のスマホを頭上に掲げる/);
  assert.match(action, /サエコ→腕組み/);
});

test('keeps explicitly visible poster text but removes spoken quote placeholders from action', () => {
  const panelText = `
[1コマ目: 起]
[EMOTION: NORMAL]
[Camera: Aesthetic Thirds]
状況: 会場の一角、展示パネルの前で5人が集まる。背後に「デザイン募集」ポスターとスポットライト。空調の音が微かに響く。リンは小声で「ルールどこ？」と呟く。
ミク「ねえ、AIで描いたのも応募OKだよね？」
`;

  const action = extractActionOnly(panelText, CAST_LIST);

  assert.match(action, /「デザイン募集」ポスター/);
  assert.doesNotMatch(action, /ルールどこ/);
  assert.doesNotMatch(action, /listed dialogue content/);
  assert.doesNotMatch(action, /non-text ambient sound effect/);
  assert.doesNotMatch(action, /do not render/);
  assert.match(action, /リンは小声で呟く/);
});

test('removes dangling speech verbs after stripping quoted spoken text from action', () => {
  const panelText = `
[4コマ目: 結]
[EMOTION: DARK_ANIME]
状況: ミクが展示パネルの前で難しい顔。「尊重って新しいトレンド？」と呟き、ヒカリが冷ややかな目でスマホを見つめる。
ミク「尊重って新しいトレンド？」
ヒカリ「それ、流行ってほしくないな。」
`;

  const action = extractActionOnly(panelText, CAST_LIST);

  assert.match(action, /ミクが展示パネルの前で難しい顔。/);
  assert.match(action, /ヒカリが冷ややかな目でスマホを見つめる/);
  assert.doesNotMatch(action, /尊重って新しいトレンド/);
  assert.doesNotMatch(action, /。と呟き/);
  assert.doesNotMatch(action, /listed dialogue content/);
});

test('promotes a generic-role spoken quote from situation text and leaves grammatical visual action', () => {
  const panelText = `
[4コマ目: 結]
[EMOTION: IMPACT]
状況: 司会者が突然マイクを掲げ「次の発表へ進みます！」と叫び、ステージの照明が落ちる。全員が大きくずっこける。
全員「まだ終わってない！」`;

  const dialogue = extractDialogueOnly(panelText, CAST_LIST);
  const action = extractActionOnly(panelText, CAST_LIST);

  assert.match(dialogue, /Speech Bubble 1 \[司会者\]: "次の発表へ進みます！"/);
  assert.match(dialogue, /Speech Bubble 2 \[全員\]: "まだ終わってない！"/);
  assert.match(action, /司会者が突然マイクを掲げ(?:て)?叫び、ステージの照明が落ちる/);
  assert.doesNotMatch(action, /次の発表へ進みます/);
  assert.doesNotMatch(action, /掲げと叫び/);
});

test('does not promote an unregistered descriptive character category to a speech-bubble speaker', () => {
  const panelText = `
[1コマ目: 起]
状況: リビングでアカリがSNS投稿を見せ、ヒカリが画面をのぞき込む。
フィクションのキャラ「つまらないことで悩むキャラを見ると、悟りを開けば終わると思う」
アカリ「なんでみんなキャラに完璧ばっか求めるの！？」
ヒカリ「ほんとだね、キャラも息つく暇ないよ。」`;

  const dialogue = extractDialogueOnly(panelText, CAST_LIST, { forImagePrompt: true });

  assert.doesNotMatch(dialogue, /つまらないことで悩むキャラ/);
  assert.doesNotMatch(dialogue, /フィクションのキャラ/);
  assert.match(dialogue, /B1="なんでみんなキャラに完璧ばっか求めるの！？"/);
  assert.match(dialogue, /B2="ほんとだね、キャラも息つく暇ないよ。"/);
});

test('separates visible bubble lettering from speaker-name tail metadata for image prompts', () => {
  const panelText = `
[2コマ目: 承]
リン「小さすぎるよ！」
アカリ「これだけなの！？」`;

  const dialogue = extractDialogueOnly(panelText, CAST_LIST, { forImagePrompt: true });

  assert.match(dialogue, /TEXT \(PRINT VALUES ONLY\):/);
  assert.match(dialogue, /B1="小さすぎるよ！"/);
  assert.match(dialogue, /B2="これだけなの！？"/);
  assert.match(dialogue, /TAIL TIP LOCK/);
  assert.match(dialogue, /B1=>\[リン\] mouth\/head/);
  assert.match(dialogue, /B2=>\[アカリ\] mouth\/head/);
  assert.doesNotMatch(dialogue, /Speech Bubble \d+ \[[^\]]+\]:/);
});

test('removing a nonvisual quoted sound leaves a grammatical action', () => {
  const panel = '[4コマ目: 結]\n状況: 枠が「ギシッ」と鳴る。\nミク「支えて！」';
  const action = extractActionOnly(panel, CAST_LIST);
  assert.match(action, /枠が鳴る。/);
  assert.doesNotMatch(action, /枠がと鳴る|ギシッ/);
  assert.match(extractDialogueOnly(panel, CAST_LIST, {forImagePrompt: true}), /支えて！/);
});

test('locks a single bubble tail endpoint to its mapped speaker mouth or head', () => {
  const panelText = `
[3コマ目: 転]
状況: 黒髪の相談員が手前からカードを差し出し、奥の相談者が受け取る。
相談員「ひとりで抱え込まないでください。」`;

  const dialogue = extractDialogueOnly(panelText, `
- Character [相談員]: adult, long black hair, no glasses
- Character [相談者]: adult, short orange hair, no glasses
`, { forImagePrompt: true });

  assert.match(dialogue, /TAIL TIP LOCK/i);
  assert.match(dialogue, /B1=>\[相談員\] mouth\/head/i);
  assert.match(dialogue, /proximity.*never.*reassign/i);
  assert.doesNotMatch(dialogue, /TAILS \(METADATA/);
});

test('places a sole balloon near its speaker without moving a scripted off-center cast', () => {
  const cast = '- Character [甲]: adult, black hair\n- Character [乙]: adult, blonde hair';
  for (const camera of ['甲を左手前、乙を右奥に置く。', '乙を左手前、甲を右奥に置く。']) {
    const panel = `[Camera: ${camera}]\n状況: 乙も見守る。\n甲「確認した。」`;
    for (const compact of [true, false]) {
      const placement = extractPlacementRule(panel, cast, { compact });
      assert.match(placement, /balloon body.*near.*\[甲\]/i);
      assert.match(placement, /tail.*\[甲\].*mouth\/head/i);
      assert.match(placement, /preserve Camera\/Action.*positions/i);
      assert.doesNotMatch(placement, /RIGHT \[甲\]|LEFT \[乙\]/);
    }
  }
});

test('two balloons from one speaker retain reading order without moving the cast', () => {
  const panel = '[Camera: 甲を左手前、乙を右奥に置く。]\n甲「待って。」\n甲「もう一度。」';
  const placement = extractPlacementRule(panel, '- Character [甲]: black hair\n- Character [乙]: blonde hair', { compact: true });
  assert.match(placement, /Preserve Camera\/Action body positions.*B1 rightmost.*B2\/B3\+ strictly leftward/i);
});

test('locks each bubble tail endpoint to its mapped speaker instead of the nearest body', () => {
  const panelText = `
[4コマ目: 結]
状況: 右側のミクが先に問い、左側のリンが最後に答える。
ミク「これで決まるわけじゃないんだね？」
リン「ああ、まずは署名の審査だ。」`;

  const dialogue = extractDialogueOnly(panelText, `
- Character [ミク]: adult, blonde hair, no glasses
- Character [リン]: adult, brown twintails, round glasses
`, { forImagePrompt: true });

  assert.match(dialogue, /TAIL TIP LOCK/i);
  assert.match(dialogue, /B1=>\[ミク\].*mouth\/head/i);
  assert.match(dialogue, /B2=>\[リン\].*mouth\/head/i);
  assert.match(dialogue, /proximity.*never.*reassign/i);
});

test('keeps bubble reading slots independent from scripted character positions', () => {
  const panelText = `
[2コマ目: 承]
[Camera: 右後方からの俯瞰／Over The Shoulder。右手前にレイ、左奥にミライを置く]
状況: レイは右手前で資料を持ち、ミライは左奥から問いかける。
ミライ「一度は否決されたんだよね？」
レイ「ああ、六月にな。」`;

  const placement = extractPlacementRule(panelText, `
- Character [ミライ]: adult, green hair, no glasses
- Character [レイ]: adult, silver hair, mask
`, { compact: true });

  assert.match(placement, /bodies fixed|body positions|Camera\/Action positions/i);
  assert.match(placement, /bubbles? independent/i);
  assert.match(placement, /B1.*rightmost|rightmost.*B1/i);
  assert.match(placement, /B2.*left|left.*B2/i);
  assert.match(placement, /never reverse/i);
  assert.doesNotMatch(placement, /no dialogue-order slots/i);
});

test('keeps depth-only staging free of dialogue-order horizontal speaker zones', () => {
  const panelText = `
[3コマ目: 転]
[Camera: 背後寄り3/4のワームズアイ。警備ロープを前景に、踊る一団を奥に配置する。]
状況: 甲はロープを引き、乙は後ずさりし、丙は冊子を抱える。
甲「最初の台詞」
乙「二番目の台詞」
丙「三番目の台詞」`;

  const placement = extractPlacementRule(panelText, `
- Character [甲]: adult, black hair
- Character [乙]: adult, blonde hair
- Character [丙]: adult, brown hair
`, { compact: true });

  assert.doesNotMatch(placement, /RIGHT \[甲\]|CENTER \[乙\]|LEFT \[丙\]/);
  assert.match(placement, /preserve Camera\/Action body positions, depth/i);
  assert.match(placement, /never derive body positions from dialogue order/i);
  assert.match(placement, /B1 rightmost; B2\/B3\+ strictly leftward/);
});

test('keeps explicit named left-right staging instead of replacing it with dialogue-order body zones', () => {
  const panelText = `
[2コマ目: 承]
[Camera: 右手前に乙、左奥に甲を置く。]
甲「最初の台詞」
乙「二番目の台詞」`;

  const placement = extractPlacementRule(panelText, `
- Character [甲]: adult, black hair
- Character [乙]: adult, blonde hair
`, { compact: true });

  assert.match(placement, /Preserve Camera\/Action body positions/);
  assert.match(placement, /bubbles independent/i);
  assert.doesNotMatch(placement, /RIGHT \[甲\].*LEFT \[乙\]/);
});

test('binds balloon positions to dialogue entries even for repeated speakers and opposite body positions', () => {
  const cast = '- Character [甲]: adult\n- Character [乙]: adult';
  for (const camera of ['左前斜めからの俯瞰', '甲の右後方からの肩越し']) {
    const panel = `[Camera: ${camera}]\n状況: 甲は左、乙は右。\n甲「準備はいい？」\n乙「いいよ。」\n甲「始めよう。」`;
    const result = extractDialogueOnly(panel, cast, { forImagePrompt: true });
    assert.match(result, /B1="準備はいい？" \[RIGHTMOST\]; B2="いいよ。" \[LEFT OF B1\]; B3="始めよう。" \[LEFTMOST\]/);
    assert.doesNotMatch(result, /BUBBLE SLOTS|x=\d+%/);
    assert.match(result, /B1=>\[甲\].*B2=>\[乙\].*B3=>\[甲\]/);
    assert.match(result, /TAIL TIP LOCK/);
  }
  const pair = extractDialogueOnly('甲「準備はいい？」\n乙「いいよ。」', cast, { forImagePrompt: true });
  assert.match(pair, /B1="準備はいい？" \[RIGHTMOST\]; B2="いいよ。" \[LEFTMOST\]/);
  for (const panel of ['甲「いいよ。」', '状況: 二人が黙って待つ。']) {
    assert.doesNotMatch(extractDialogueOnly(panel, cast, { forImagePrompt: true }), /BUBBLE SLOTS/);
  }
});

test('splits inline multi-speaker dialogue from stage directions without printing prose', () => {
  const panelText = `
[4コマ目: 結]
状況: 全員がラウンジで騒ぎ、サエコが止めに入る。
アカリ「みんなでこのホーム、ジャックしようー！」
（サエコ「この暴走、即！退去命令よ！」、ミク→「最高すぎ！」と笑う、リン→「踊るしかないね！」、ヒカリ→「無理無理無理…！」と叫ぶ）`;

  const dialogue = extractDialogueOnly(panelText, CAST_LIST, { forImagePrompt: true });

  assert.match(dialogue, /B1="みんなでこのホーム、ジャックしようー！"/);
  assert.match(dialogue, /B2="この暴走、即！退去命令よ！"/);
  assert.match(dialogue, /B3="最高すぎ！"/);
  assert.match(dialogue, /B4="踊るしかないね！"/);
  assert.match(dialogue, /B5="無理無理無理…！"/);
  assert.match(dialogue, /B2=>\[サエコ\] mouth\/head/);
  assert.match(dialogue, /B3=>\[ミク\] mouth\/head/);
  assert.match(dialogue, /B4=>\[リン\] mouth\/head/);
  assert.match(dialogue, /B5=>\[ヒカリ\] mouth\/head/);
  assert.doesNotMatch(dialogue, /と笑う|と叫ぶ|→|、ミク|、リン|、ヒカリ/);
});

test('maps fear-like emotion tags to safe dramatic styling while preserving comedic intent', () => {
  const panicGagBlock = buildEmotionBlock(`
[EMOTION: PANIC_GAG]
アカリ「もうパソコン、触りたくない…。」
`);
  const purePanicBlock = buildEmotionBlock(`
[EMOTION: PANIC]
アカリ「もうパソコン、触りたくない…。」
`);
  const hyperGagBlock = buildEmotionBlock(`
[EMOTION: HYPER_GAG]
アカリ「もうパソコン、触りたくない…。」
`);

  assert.equal(extractEmotionStyle('[EMOTION: PANIC_GAG]'), 'GEKIGA');
  assert.match(panicGagBlock, /PANEL STYLE LOCK: GEKIGA/);
  assert.doesNotMatch(panicGagBlock, /PANEL STYLE LOCK: HORROR|dark horror manga style/i);
  assert.match(panicGagBlock, /GAG INTENT OVERLAY/);
  assert.match(panicGagBlock, /do NOT flatten the dramatic styling into a plain chibi gag/);

  assert.equal(extractEmotionStyle('[EMOTION: PANIC]'), 'GEKIGA');
  assert.match(purePanicBlock, /PANEL STYLE LOCK: GEKIGA/);
  assert.doesNotMatch(purePanicBlock, /PANEL STYLE LOCK: HORROR|dark horror manga style/i);
  assert.doesNotMatch(purePanicBlock, /GAG INTENT OVERLAY/);

  assert.equal(extractEmotionStyle('[EMOTION: HYPER_GAG]'), 'IMPACT');
  assert.match(hyperGagBlock, /PANEL STYLE LOCK: IMPACT/);
  assert.doesNotMatch(hyperGagBlock, /GAG INTENT OVERLAY/);
});


test('document nominal quotations stay in Action while actual speech remains dialogue', () => {
  const cast = '## 甲\n- adult\n## 乙\n- adult';
  for (const noun of ['記述', '文章', '文面', '記載', '一節', '一文']) {
    const source = `状況: 甲は資料の「計画の再検討が必要」という${noun}を確かめる。\n乙「確認します。」`;
    assert.deepEqual(extractDialogueOnly(source, cast, {asEntries:true}), [{speaker:'乙',text:'確認します。'}], noun);
    assert.ok(extractActionOnly(source, cast).includes('「計画の再検討が必要」'), noun);
  }
  for (const ending of ['と読み上げる', 'という', 'と言う']) {
    assert.deepEqual(extractDialogueOnly(`状況: 甲は資料を見て「計画の再検討が必要」${ending}。`, cast, {asEntries:true}), [{speaker:'甲',text:'計画の再検討が必要'}]);
  }
});

test('invalid BalloonLayout exposes the precise reason without weakening validation', () => {
  const good = [{speaker:'甲',x:0.75,anchor:'甲の口元',route:'上の余白'}, {speaker:'乙',x:0.25,anchor:'乙の口元',route:'左余白'}];
  const cases = [
    ['{','json'], ['{}','schema'], [JSON.stringify(good.slice(0,1)),'count'],
    [JSON.stringify(good.map((v,i)=>i ? v : {...v,speaker:'乙'})),'speaker'],
    [JSON.stringify(good.map((v,i)=>i ? v : {...v,x:1})),'x_range'],
    [JSON.stringify(good.map((v,i)=>i ? v : {...v,x:0.1})),'x_order'],
    ...['anchor','route'].map(key=>[JSON.stringify(good.map((v,i)=>i ? v : {...v,[key]:''})),key])
  ];
  for (const [layout, reason] of cases) {
    assert.throws(()=>extractDialogueOnly(`BalloonLayout: ${layout}\n甲「一。」\n乙「二。」`, '## 甲\n## 乙', {forImagePrompt:true}), error=>error.code === 'BALLOON_LAYOUT_INVALID' && error.reason === reason, reason);
  }
});

 test('story guests remain physical actors after their speaking panel, including unique shortened subjects', () => {
 const cast='## 甲\n## 乙';
 for(const [guest,short] of [['受付職員','職員'],['主任研究員','研究員']]) {
 const storyText=guest+'「確認します。」\n甲「はい。」';
 for(const subject of [guest,short]) {
 const rule=extractCastLimitRule('状況: 甲と乙が机の前に立つ。甲の置いた紙を'+subject+'が受け取る。\n甲「ありがとう。」',cast,{compact:true,storyText});
 assert.match(rule,new RegExp('CAST COUNT:.*\\['+guest+'\\]'));
 assert.match(rule,/3 bodies/);
 }
 const absent=extractCastLimitRule('状況: 甲と乙が机の前に立つ。'+guest+'は画角外にいる。\n甲「'+guest+'が戻ったら聞こう。」',cast,{compact:true,storyText});
 assert.doesNotMatch(absent,new RegExp('CAST COUNT:.*\\['+guest+'\\]'));
 }
 const ambiguous=extractCastLimitRule('状況: 甲が職員を見る。\n甲「誰だろう。」',cast,{compact:true,storyText:'受付職員「はい。」\n会場職員「こちらです。」'});
 assert.doesNotMatch(ambiguous,/CAST COUNT:.*\[(?:受付職員|会場職員)\]/);
 });


test('layout-only extraction reuses canonical speakers and rear contours without returning printed speech', () => {
  const cast = '## 甲（案内役）\n## 乙';
  const layout = [{ speaker: '甲（案内役）', x: 0.8, anchor: '右手前の甲の口元', route: '右上から甲の口へ' },
    { speaker: '乙', x: 0.2, anchor: '左奥の乙の口元', route: '左上から乙の口元へ' }];
  const panel = '[Camera: 甲の肩越し、後頭部を手前に置く]\nBalloonLayout: ' + JSON.stringify(layout) + '\n状況: 甲と乙が向かい合う。\n甲「見つけた。」\n乙「続けよう。」';
  const usual = extractDialogueOnly(panel, cast, { forImagePrompt: true });
  const only = extractDialogueOnly(panel, cast, { forImagePrompt: true, layoutOnly: true });
  assert.equal(only, usual.slice(usual.indexOf(' BALLOON LAYOUT')));
  assert.match(only, /B1 x=0\.8, \[甲\].*頭の見える輪郭/);
  assert.match(only, /B2 x=0\.2, \[乙\].*口元/);
  assert.doesNotMatch(only, /見つけた|続けよう|TEXT \(PRINT|甲の口/);
  assert.deepEqual(extractDialogueOnly(panel, cast, { forImagePrompt: true, asEntries: true }), [
    { speaker: '甲', text: '見つけた。' }, { speaker: '乙', text: '続けよう。' },
  ]);
  assert.equal(extractDialogueOnly(panel, cast, { forImagePrompt: true, forScriptLock: true }), 'TEXT (PRINT VALUES ONLY): B1="見つけた。"; B2="続けよう。".');
  assert.equal(extractDialogueOnly('BalloonLayout: []\nセリフなし', cast, { forImagePrompt: true, layoutOnly: true }), '');
  assert.equal(extractDialogueOnly('甲「配置なし。」', cast, { forImagePrompt: true, layoutOnly: true }), '');
  assert.equal(extractDialogueOnly('セリフなし', cast, { forImagePrompt: true, layoutOnly: true }), '');
  for (const mutate of [items => { items[0].speaker = '乙'; }, items => { items[0].x = 0.1; }, items => { items[1].route = ''; }]) {
    const invalid = structuredClone(layout); mutate(invalid);
    assert.throws(() => extractDialogueOnly(panel.replace(JSON.stringify(layout), JSON.stringify(invalid)), cast, { forImagePrompt: true, layoutOnly: true }), { code: 'BALLOON_LAYOUT_INVALID' });
  }
  assert.throws(() => extractDialogueOnly('BalloonLayout: ' + JSON.stringify(layout) + '\nセリフなし', cast, { forImagePrompt: true, layoutOnly: true }), { code: 'BALLOON_LAYOUT_INVALID' });
});

test('rear balloon routing preserves explicit hidden-mouth clauses while redirecting positive endpoints', () => {
  const cast='## 甲\n## 乙';
  const render=(route)=>extractDialogueOnly(`[Camera: 甲の肩越し、背後上方から俯瞰、後頭部と背中だけ]
BalloonLayout: ${JSON.stringify([{speaker:'甲',x:0.7,anchor:'手前の甲の口元',route}])}
状況: 甲は奥の乙へ話す。
甲「準備できた。」`,cast,{forImagePrompt:true,layoutOnly:true});
  const jp=render('左上から甲の口元へ。背面の口元は見せない');
  assert.match(jp,/tail=左上から甲の頭の見える輪郭へ。背面の口元は見せない/);
  assert.doesNotMatch(jp,/輪郭は見せない/);
  const hidden=render('後頭部へ。口元と両目は描かない');
  assert.match(hidden,/口元と両目は描かない/);
  const en=render('from top to mouth; do not show the mouth');
  assert.match(en,/from top to 頭の見える輪郭; do not show the mouth/);
});

test('rendering preserves approved sentence endings and mid-sentence balloons without changing other lettering', () => {
  const cast = '## 葵';
  for (const spoken of ['見つけた。', '本当に？', '見て！', 'ここに！？', 'よかった……。', 'この先は']) {
    const panel = '[3コマ目]\n状況: 葵が入口を見る。\n画面内文字:「受付」\nSFX:「カタ」\n葵:「'+spoken+'」';
    const render = extractDialogueOnly(panel, cast, {forImagePrompt: true});
    assert.ok(render.includes('B1='+JSON.stringify(spoken)), spoken);
    assert.doesNotMatch(render, /本当に？。|見て！。|この先は。|受付。|カタ。|B2=/);
  }
});
