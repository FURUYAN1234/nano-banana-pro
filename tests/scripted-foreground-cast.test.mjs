import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from 'vite';

const server=await createServer({appType:'custom',logLevel:'silent',server:{middlewareMode:true}});
try {
  const m=await server.ssrLoadModule('/src/lib/experimental-manga.js');
  const {runPageImageQuality}=await server.ssrLoadModule('/src/lib/image-quality-failsafe.js');
  const composition={layout:'free',frames:[{x:.5,y:0,w:.5,h:1},{x:0,y:0,w:.5,h:.33},{x:0,y:.33,w:.5,h:.33},{x:0,y:.66,w:.5,h:.34}],reason:'右の演者を大きく描き、左の三つの反応につなぐ。',heroPanels:[1],foregrounds:[{panel:1,character:'客演者',over:[2,3,4],placement:'全身の右肩と上腕を左の小コマへ連続させ、文字を隠さない。'}],breakouts:[],bleed:[{panel:1,edges:['right','bottom']}]};
  const makeInput=(action,extra='')=>({enabled:true,scenarioMode:'experimental-manga',castList:'## ユウ\n短い黒髪。\n## ミオ\n丸眼鏡。',colorMode:'color',scenario:`Title: 舞台の記録\nPageComposition: ${JSON.stringify(composition)}\n`+Array.from({length:4},(_,i)=>`[${i+1}コマ目]\n[Camera: ${i?'高所から俯瞰':'床近くから見上げる全身'}]\n[EMOTION: NORMAL]\n状況: ${i?'ミオが椅子に座る。':action}\n${i?'ミオ「見えるね。」':'ユウ「こちらだよ。」'+extra}`).join('\n')});
  const prepare=async input=>{
    const source=m.readExperimentalSource(input);
    return m.prepareExperimentalManga(input,async()=>JSON.stringify({count:4,layout:'free',reason:'元の配置と出来事を保持する。',panels:source.panels.map(p=>({sourcePanel:p.id,kind:'anchor',action:p.text,dialogueIds:p.dialogueIds,breakout:null,visualEffects:[]}))}));
  };
  test('a silent scripted guest without a reference sheet survives the ordinary STEP3 contract',async()=>{
    const result=await prepare(makeInput('客演者は片膝をゆるめ、片手を腰に置いた大きなポーズ。ユウが横で見上げる。'));
    assert.deepEqual(result.plan.expectedCast[0].names,['ユウ','客演者']);
    assert.match(result.prompt,/GUEST CONTINUITY: \[客演者\]/);
    assert.match(result.prompt,/PAGE DOMINANT FIGURE F1: 客演者/);
    assert(result.plan.expectedCast.slice(1).every(p=>!p.names.includes('客演者')),'incoming figure must not add local guest bodies');
  });
  test('a silent hero panel resolves the acting given name to its registered foreground owner', async () => {
    const input = makeInput('ひなたは右足で踏み切り、大きく手を伸ばす。');
    input.castList += '\n## 橋本ひなた\n黒い短髪。';
    input.scenario = input.scenario.replace('"character":"客演者"', '"character":"橋本ひなた"')
      .replace('ユウ「こちらだよ。」', 'セリフなし');
    const result = await prepare(input);
    assert.deepEqual(result.plan.expectedCast[0].names, ['橋本ひなた']);
    assert.deepEqual(result.plan.panels[0].dialogueIds, []);
    assert.equal(result.plan.composition.foregrounds[0].character, '橋本ひなた');
    const absent = input.scenario.replace('ひなたは右足で踏み切り、大きく手を伸ばす。', 'ミオが椅子を動かす。');
    await assert.rejects(prepare({ ...input, scenario: absent }), /可視人物/);
  });
  test('silent facial and posture reactions identify a unique short name as a physical cast member', async () => {
    const input = makeInput('客演者が椅子から手を伸ばす。蓮は細い目を新聞へ落とし、口を結ぶ。');
    input.castList += '\n## 三浦蓮\n細い目。\n## 大沢光\n丸い眉。';
    input.scenario = input.scenario.replace(
      '状況: ミオが椅子に座る。\nミオ「見えるね。」',
      '状況: 蓮は右側で背を引き、眉を上げる。光が壁に差し、ミオは目を細める。\nミオ「見えるね。」',
    );
    const { plan, prompt } = await prepare(input);
    assert.ok(plan.expectedCast[0].names.includes('三浦蓮'));
    assert.ok(plan.expectedCast[1].names.includes('三浦蓮'));
    assert.ok(!plan.expectedCast[1].names.includes('大沢光'));
    assert.match(prompt, /CAST COUNT:[^\n]*\[三浦蓮\]/);

    const ambiguous = await prepare({ ...input, castList: input.castList + '\n## 青木蓮\n長い髪。' });
    assert.ok(!ambiguous.plan.expectedCast[0].names.some(name => name.endsWith('蓮')));
    const quoted = await prepare({
      ...input,
      scenario: input.scenario.replace('蓮は細い目を新聞へ落とし、口を結ぶ。', '紙には「蓮は細い目を新聞へ落とす」と書いてある。'),
    });
    assert.ok(!quoted.plan.expectedCast[0].names.includes('三浦蓮'));
  });
  test('keeps silent short names supported by handling, framing and a continuous reaction', async () => {
    const input = makeInput('客演者が身を乗り出す。律は左手でカメラを支え、撮影台の空きを探す。');
    input.castList += '\n## 相沢律\n短いくせ毛。\n## 星野真琴\n銀縁眼鏡。\n## 稲葉光\n白いシャツ。';
    input.scenario = input.scenario
      .replace('[Camera: 高所から俯瞰]', '[Camera: 高所から俯瞰。奥の律の視線と真琴の肩を斜めに入れる。]')
      .replace('状況: ミオが椅子に座る。', '状況: 真琴は画面左端の肩越しから味札を確かめ、まだ手を出さない。')
      .replace('状況: ミオが椅子に座る。', '状況: 律は少し離れてカメラのレンズを札へ向け、口を結んだまま構図を測る。光が壁に差し、ミオは目を細める。');
    const result = await prepare(input);
    assert.deepEqual(result.plan.expectedCast.slice(0, 3).map(panel => panel.names.sort()), [
      ['ユウ', '客演者', '相沢律'].sort(),
      ['ミオ', '星野真琴'].sort(),
      ['ミオ', '相沢律'].sort(),
    ]);
    assert.match(result.prompt.split('[PAGE FRAME P2 |')[1].split('[END PAGE FRAME P2]')[0],
      /CAST COUNT:[^\n]*\[星野真琴\]/);

    const notPresent = input.scenario
      .replace('奥の律の視線と真琴の肩を斜めに入れる。', '写真の中の真琴の肩だけを入れる。')
      .replace('律は少し離れてカメラのレンズを札へ向け、口を結んだまま構図を測る。',
        '律は画面外で待機する。');
    const alternate = await prepare({ ...input, scenario: notPresent });
    assert.ok(!alternate.plan.expectedCast[1].names.includes('星野真琴'));
    assert.ok(!alternate.plan.expectedCast[2].names.includes('相沢律'));
  });
  test('a silent guest uses the unique annotated speaker from a later scene',async()=>{
    const input=makeInput('職員は綱を引き、腕を伸ばす。');
    input.scenario=input.scenario.replaceAll('客演者','受付の職員（42歳）')
      .replace('ユウ「こちらだよ。」','セリフなし')
      .replace('ミオ「見えるね。」','受付の職員（42歳）「どうぞ。」');
    const result=await prepare(input);
    assert.deepEqual(result.plan.expectedCast[0].names,['受付の職員（42歳）']);
    assert.equal(result.plan.panels[0].dialogueIds.length,0);
    assert.equal(result.source.scenario,input.scenario);
    assert.match(result.prompt,/PAGE DOMINANT FIGURE F1: 受付の職員（42歳）/);
    const aged=await prepare({...input,scenario:input.scenario.replace('職員は綱を','腕章を巻いた４２歳職員が綱を')});
    assert.deepEqual(aged.plan.expectedCast[0].names,['受付の職員（42歳）']);
    for(const action of ['職員は画面外で待機する。','職員は描かない。','看板に「職員は綱を引く」と書かれている。','ミオが座る。','31歳職員が綱を引く。']) {
      await assert.rejects(prepare({...input,scenario:input.scenario.replace('職員は綱を引き、腕を伸ばす。',action)}),/可視人物/);
    }
    const mismatch=input.scenario.replace('受付の職員（42歳）「どうぞ。」','受付の職員（31歳）「どうぞ。」');
    await assert.rejects(prepare({...input,scenario:mismatch}),/可視人物/);
    for(const other of ['受付の職員（31歳）','別棟の職員']) {
      const scenario=input.scenario.replace('ミオ「見えるね。」',other+'「待って。」');
      await assert.rejects(prepare({...input,scenario}),/可視人物/);
    }
  });
  test('a registered foreground annotation resolves to its one visible canonical actor',async()=>{
    for(const foreground of ['案内係（仮名）','案内係(仮名)']) {
      const input=makeInput('案内係が大きく手を振る。ユウが横で見上げる。','\n案内係（仮名）「どうぞ。」');
      input.castList+='\n## 1. 案内係（仮名）\n黒い短髪。';
      input.scenario=input.scenario.replaceAll('客演者',foreground);
      const result=await prepare(input);
      assert.deepEqual(result.plan.expectedCast[0].names,['ユウ','案内係']);
      assert.equal(result.plan.composition.foregrounds[0].character,foreground,'authored foreground is not rewritten');
      assert(result.plan.expectedCast.slice(1).every(p=>!p.names.includes('案内係')),'the connected foreground is not an extra local actor');
      assert(result.source.scenario===input.scenario,'dialogue and source text remain verbatim');
    }
  });
  test('a full annotated name in visible action does not create a second copy of its canonical actor',async()=>{
    const input=makeInput('案内係（仮名）は大きく手を振る。ユウが横で見上げる。','\n案内係（仮名）「どうぞ。」');
    input.castList+='\n## 案内係（仮名）\n黒い短髪。';
    input.scenario=input.scenario.replaceAll('客演者','案内係（仮名）');
    const result=await prepare(input);
    assert.deepEqual(result.plan.expectedCast[0].names,['ユウ','案内係']);
    assert.equal(result.plan.expectedDialogue.filter(d=>d.speaker==='案内係').length,1);
  });
  test('registered aliases cannot authorize an absent, quoted, or ambiguous foreground owner',async()=>{
    for(const action of ['ユウが天井を見上げる。','案内係は画面外で待機する。ユウが見上げる。','案内係は描かない。ユウが見上げる。','ユウが「案内係は手を振る」という文字だけを見る。']) {
      const input=makeInput(action);
      input.castList+='\n## 案内係（仮名）\n黒い短髪。';
      input.scenario=input.scenario.replaceAll('客演者','案内係（仮名）');
      await assert.rejects(prepare(input),/可視人物/,action);
    }
    const ambiguous=makeInput('案内係が大きく手を振る。ユウが横で見上げる。','\n案内係（受付）「どうぞ。」');
    ambiguous.castList+='\n## 案内係（受付）\n黒い短髪。\n## 案内係（警備）\n白い短髪。';
    ambiguous.scenario=ambiguous.scenario.replaceAll('客演者','案内係（受付）');
    await assert.rejects(prepare(ambiguous),/可視人物/,'a shared short alias cannot prove which registered person owns the foreground');
  });
  test('foreground review distinguishes a later scene from a detached part of the same body', async()=>{
    const input=makeInput('客演者は片膝をゆるめ、片手を腰に置いた大きなポーズ。ユウが横で見上げる。');
    const result=await prepare(input);
    const review=m.buildExperimentalReviewPrompt(result.plan,m.readExperimentalSource(input));
    assert.match(review,/scripted reappearance in a later panel is its own scene/);
    assert.match(review,/different neighboring edge\/body part is minor_variation/);
    assert.match(review,/SAME scene\/body/);
    assert.match(review,/unconfirmed intended connection is uncertain/);
  });
  test('a depicted silent figure is preserved separately from physical visitors and tiny replicas',async()=>{
    const result=await prepare(makeInput('モニターの画面内の客演者の風刺再現像は片膝をゆるめ、片手を腰に置いた大きなポーズ。ユウが横で見上げる。'));
    assert.deepEqual(result.plan.expectedCast[0].names,['ユウ']);
    assert.deepEqual(result.plan.expectedCast[0].depictedNames,['客演者']);
    assert.match(result.prompt,/SCRIPTED DEPICTED FIGURES: \[客演者\]/);
    assert.doesNotMatch(result.prompt,/DIEGETIC REPLICA LAYER: \[客演者\].*tiny/);
    assert.match(result.prompt,/PAGE DOMINANT FIGURE F1: 客演者/);
  });
  test('missing, quoted, text-only, offscreen or explicitly undrawn names cannot authorize a foreground',async()=>{
    for(const action of [
      'ユウがモニターを見上げる。',
      'ユウが「客演者は片手を腰に置いたポーズ」と書かれた文字だけを見る。',
      '客演者の名前がモニターに表示される。ユウが見上げる。',
      '客演者は画面外で待機する。ユウが見上げる。',
      '客演者は描かない。ユウが見上げる。',
      '客演者の再現像は表示しない。ユウが見上げる。',
      '客演者はポーズを取るが、その姿は描かない。ユウが見上げる。',
    ])await assert.rejects(prepare(makeInput(action)),/可視人物/,action);
    await assert.rejects(prepare(makeInput('ユウが見上げる。','\nユウ「客演者はポーズを取るよ。」')),/可視人物/);
  });
  test('a referenced depiction remains a drawing, including an exclusive silent pose',async()=>{
    const input=makeInput('モニター内の客演者の再現像だけは片手を腰に置いたポーズを保つ。ユウが横で見上げる。');
    input.castList+='\n## 客演者\n長い灰色の髪。';
    const result=await prepare(input);
    assert.deepEqual(result.plan.expectedCast[0].names,['ユウ']);
    assert.deepEqual(result.plan.expectedCast[0].depictedNames,['客演者']);
    const frame=result.prompt.split('[PAGE FRAME P1 |')[1].split('[END PAGE FRAME P1]')[0];
    assert.doesNotMatch(frame,/ABSENT:.*\[客演者\]|DIEGETIC REPLICA LAYER:.*\[客演者\]/);
  });
  test('the contract remains name-independent and keeps a later local guest appearance',async()=>{
    const input=makeInput('客演者が大きく手を振る。ユウが横で見上げる。');
    input.scenario=input.scenario.replaceAll('客演者','Alex Rivera').replace('状況: ミオが椅子に座る。','状況: Alex Riveraが椅子に座る。ミオは横で見守る。');
    const result=await prepare(input);
    assert(result.plan.expectedCast[0].names.includes('Alex Rivera'));
    assert(result.plan.expectedCast[1].names.includes('Alex Rivera'));
  });
  test('speech from a screen does not turn a depicted guest into a physical visitor',async()=>{
    const input=makeInput('画面内の客演者の再現像は片手を腰に置いたポーズ。ユウが見上げる。','\n客演者「どうぞ。」');
    const result=await prepare(input);
    assert.deepEqual(result.plan.expectedCast[0].names,['ユウ']);
    assert.deepEqual(result.plan.expectedCast[0].depictedNames,['客演者']);
    assert(result.plan.expectedDialogue.some(line=>line.speaker==='客演者'&&line.text==='どうぞ。'));
  });
  test('six depicted appearances leave room for one complete multi-defect repair beside five detailed reference sheets',async()=>{
    const input=JSON.parse(readFileSync(new URL('./fixtures/scripted-depiction-page.json',import.meta.url),'utf8'));
    const source=m.readExperimentalSource(input);
    const prepared=await m.prepareExperimentalManga(input,async()=>JSON.stringify({count:6,layout:'free',reason:'元構成を保持。',panels:source.panels.map(p=>({sourcePanel:p.id,kind:'anchor',camera:p.camera,action:p.text.match(/^状況:\s*(.+)$/m)[1],dialogueIds:p.dialogueIds,breakout:null,visualEffects:[]}))}));
    assert(prepared.plan.expectedCast.every(p=>p.depictedNames?.includes('展示役')));
    // Captured structural/lettering evidence, with all named people anonymized.
    const issues=input.reviewIssues;
    let edits=0;
    const result=await runPageImageQuality({kind:'experimental-manga',count:6},{mode:'experimental-manga',allowRepair:true,originalCandidate:{base64Img:'fixture'},originalPrompt:prepared.prompt,repairPromptMaxChars:30390,
      reviewCandidate:async()=>({pass:false,issues}),generateRepairCandidate:async prompt=>{
        edits++;assert(prompt.length<=30390);assert(prompt.endsWith(prepared.prompt));
        for(const issue of issues)assert(prompt.includes(`panel ${issue.panel}`));
        for(const line of prepared.plan.expectedDialogue)assert(prompt.includes(line.text));
        return {base64Img:'edited-fixture'};
      }});
    if(result.repairError)throw result.repairError;
    assert.equal(edits,1);assert.equal(result.stopReason,'single_repair_completed');
  });
} finally {await server.close();}
