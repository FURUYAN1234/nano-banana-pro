import assert from 'node:assert/strict';
import test from 'node:test';
import {createServer} from 'vite';

const server=await createServer({appType:'custom',logLevel:'silent',server:{middlewareMode:true}});
try {
  const m=await server.ssrLoadModule('/src/lib/experimental-manga.js');
  const { extractDialogueOnly, buildActorMediumInstruction } = await server.ssrLoadModule('/src/lib/panel-utils.js');
  const { buildGeminiImageApiPrompt } = await server.ssrLoadModule('/src/lib/gemini-image-references.js');
  const { COMPACT_EMOTION_STYLES, GEKIGA_FACE_CONSTRUCTION } = await server.ssrLoadModule('/src/lib/constants.js');
  const { MONOCHROME_EMOTION_STYLES } = await server.ssrLoadModule('/src/lib/manga-render-mode.js');
  const {resolvePageWorkflow}=await server.ssrLoadModule('/src/lib/page-workflow.js');
  const {summarizeDiagnosticError}=await server.ssrLoadModule('/src/lib/diagnostics.js');
  const inputFor=count=>({enabled:true,scenarioMode:'experimental-manga',castList:'## ユウ',colorMode:'color',scenario:Array.from({length:count},(_,i)=>`[${i+1}コマ目]\n[Camera: 高い位置から俯瞰]\n[EMOTION: NORMAL]\n状況: ユウが道具を順に確かめる。\n${i===2?'セリフなし':`ユウ「確認${i+1}」`}`).join('\n')});
  const planFor=source=>({count:source.panels.length,layout:'two_columns',reason:'動作順を保ち、隣り合う場面を対比する',panels:source.panels.map(p=>({sourcePanel:p.id,kind:'anchor',camera:p.camera,action:'ユウが指定の道具を確かめる。',dialogueIds:p.dialogueIds,breakout:null}))});

  test('a silent scene with readable prop text has no extra actor or balloon in the drawing prompt', () => {
    const input = inputFor(5);
    const action = '棚の「返却用」と読める箱をユウが両手で引き出す。';
    input.scenario = input.scenario.replace('状況: ユウが道具を順に確かめる。\nセリフなし',
      `BalloonLayout: []\n状況: ${action}\nセリフなし`);
    const source = m.readExperimentalSource(input);
    assert.deepEqual(source.panels[2].dialogueIds, []);
    const plan = planFor(source);
    plan.panels[2].action = action;
    const prompt = m.buildExperimentalImagePrompt(plan, source, input);
    const frame = prompt.split('[PAGE FRAME P3 ')[1].split('[END PAGE FRAME P3]')[0];
    assert.match(frame, /「返却用」と読める箱/);
    assert.match(frame, /Dialogue: SILENT/);
    assert.doesNotMatch(frame, /\[棚の\]|B\d+="返却用"/);
  });

  test('authored narration and end lettering are retained outside the speech balloons', () => {
    const input = inputFor(5);
    input.scenario += '\nBalloonLayout: [{"speaker":"ユウ","x":0.7,"anchor":"ユウの頭","route":"上の余白"}]\n地の文:「明け方の駅だった。」\n終了表記:「つづく」';
    const source = m.readExperimentalSource(input);
    const final = source.panels.at(-1);
    assert.deepEqual(final.dialogueIds.map(id => source.dialogue[id].text), ['確認5']);
    for (const compact of [false, true]) {
      const prompt = m.buildExperimentalImagePrompt(planFor(source),source,{...input,...(compact?{promptMaxChars:1}:{})});
      const frame = prompt.split('[PAGE FRAME P5 ').at(-1);
      assert.ok(frame.includes('明け方の駅だった。'));
      assert.ok(frame.includes('つづく'));
      assert.doesNotMatch(frame, /B\d+="(?:明け方の駅だった。|つづく)"|=>\[(?:地の文|終了表記)\]/);
    }
  });

  test('native full and compact transport keep optional balloon y in panel-local coordinates', () => {
    const input = inputFor(5);
    input.scenario = input.scenario.replace('状況:', 'BalloonLayout: [{"speaker":"ユウ","x":0.84,"y":0.17,"anchor":"ユウの頭","route":"上の余白からユウへ"}]\n状況:');
    const source = m.readExperimentalSource(input), plan = planFor(source);
    for (const compact of [false, true]) {
      const prompt = m.buildExperimentalImagePrompt(plan, source, { ...input, ...(compact ? { promptMaxChars: 1 } : {}) });
      assert.match(prompt, /x\/y are panel-local, not page coordinates; y=0 top\/1 bottom/);
      assert.equal(prompt.split('B1 x=0.84, y=0.17, [ユウ]').length - 1, 1);
      assert.equal(prompt.split('"確認1"').length - 1, 1);
      if (compact) assert.match(prompt, /BALLOON LAYOUT: B1 x=0\.84, y=0\.17/);
    }
  });

  test('native page compiler keeps a low camera when its framing starts above the knees',()=>{
    const camera='整備台の左前下方から約15度の緩いアオリ。中広角の直線投影でミナトの膝上から後輪までを大きく捉え、手元と歯車を同じ奥行きに見せる。';
    const input=inputFor(6);
    input.scenario=input.scenario.replace('[4コマ目]\n[Camera: 高い位置から俯瞰]',`[4コマ目]\n[Camera: ${camera}]`);
    const source=m.readExperimentalSource(input);
    const plan=m.validateExperimentalPlan(planFor(source),source);
    for(const providerFamily of ['chatgpt','gemini']) {
      const prompt=m.buildExperimentalImagePrompt(plan,source,{...input,providerFamily});
      const frame=prompt.split('[PAGE FRAME P4 ')[1]?.split('[PAGE FRAME P5 ')[0];
      assert.ok(frame,'native P4 frame is present');
      assert.ok(frame.includes(camera),'authored Camera is unchanged');
      assert.match(frame,/低所:.*見上げ.*同じ仰角/);
      assert.doesNotMatch(frame,/look down|head\/shoulder tops|高所:|同じ俯角/);
    }
  });

  test('rejected STEP3 layout answers retain their stage, reason and sanitized response',async()=>{
    const input=inputFor(6),plan=planFor(m.readExperimentalSource(input));
    plan.panels[4].camera='床近くから見上げる';
    plan.panels[4].dialogueIds=[];
    for(const [response,expectedReason] of [[JSON.stringify(plan),/元のコマの台詞・順番/],['not JSON\nAuthorization=fixture-value',/配置案のJSON/]]) {
      let requests=0;
      await assert.rejects(m.prepareExperimentalManga(input,async()=>{requests++;return response;}),error=>{
        const report=summarizeDiagnosticError(error);
        assert.equal(report.errorCode,'EXPERIMENTAL_PLAN_INVALID');
        assert.equal(report.failureContext.stage,'step3_layout_plan');
        assert.match(report.failureContext.validationError,expectedReason);
        assert.equal(report.failureContext.validationResponse,response.replace('fixture-value','[credential omitted]'));
        return true;
      });
      assert.equal(requests,1);
    }
  });
  test('STEP3 owns the accepted Camera and keeps source staging if a layout reply changes it',async()=>{
    const input=inputFor(6);
    input.scenario=input.scenario.replace('[5コマ目]\n[Camera: 高い位置から俯瞰]', '[5コマ目]\n[Camera: 高所から俯瞰するDominant Lowではなく、床の右奥から斜めに見上げる]');
    const source=m.readExperimentalSource(input);
    for(const variant of ['changed','omitted','identical']) {
      const plan=planFor(source);
      if(variant==='omitted') plan.panels.forEach(panel=>delete panel.camera);
      if(variant==='changed') {
        plan.panels[4].camera='高い位置から俯瞰';
        plan.panels[4].action='高所から箱の上面を見せる。';
        plan.panels[4].visualEffects=['rim_light'];
      }
      let calls=0;
      const result=await m.prepareExperimentalManga(input,async()=>{calls++;return JSON.stringify(plan);});
      assert.equal(calls,1);
      assert.equal(result.source.scenario,input.scenario);
      assert.deepEqual(result.plan.expectedDialogue,source.dialogue);
      assert.deepEqual(result.plan.panels.map(panel=>panel.camera),source.panels.map(panel=>panel.camera));
      assert.equal(result.plan.panels[0].action,plan.panels[0].action);
      assert.equal(result.plan.panels[4].action,variant==='changed'?'ユウが道具を順に確かめる。':plan.panels[4].action);
      assert.deepEqual(result.restoredCameraPanels,variant==='changed'?[5]:[]);
      if(variant==='changed') {
        assert.doesNotMatch(result.prompt,/高所から箱の上面を見せる/);
        assert.deepEqual(result.plan.panels[4].visualEffects,[]);
      }
    }
  });
  test('explicit vertical spanning frames constrain layout without weakening the source shot',async()=>{
    for(const [count,panel,layout] of [[5,1,'tall_right_top'],[6,3,'tall_right_middle'],[8,6,'tall_right_bottom']]) {
      const input=inputFor(count);
      let n=0;
      input.scenario=input.scenario.replaceAll('[Camera: 高い位置から俯瞰]',()=>`[Camera: ${++n===panel?'縦2段を連結した一枚の縦長コマ。上下に分割しない。':''}高い位置から俯瞰]`);
      const source=m.readExperimentalSource(input),plan=planFor(source);
      assert.throws(()=>m.validateExperimentalPlan(plan,source),error=>error.code==='EXPLICIT_LAYOUT_CONTRACT');
      assert.equal(m.validateExperimentalPlan({...plan,layout},source).layout,layout);
      const prompt=m.buildExperimentalPlanPrompt(source);
      assert.match(prompt,/EXPLICIT FRAME CONTRACT/);
      let calls=0;
      const result=await m.prepareExperimentalManga(input,async prompt=>{
        calls++;if(calls===2)assert.match(prompt,/EXPLICIT_LAYOUT_CONTRACT/);
        return JSON.stringify({...plan,layout:calls===1?'two_columns':layout});
      });
      assert.equal(calls,2);assert.equal(result.plan.layout,layout);
      assert.equal(result.plan.panels[panel-1].camera,source.panels[panel-1].camera);
      assert.match(result.prompt,/SPANNING FRAMES/);
      calls=0;
      await assert.rejects(m.prepareExperimentalManga(input,async()=>{calls++;return JSON.stringify(plan);}),error=>error.code==='EXPLICIT_LAYOUT_CONTRACT');
      assert.equal(calls,2,'one bounded plan repair, never an unlimited reroll');
    }
  });
  test('vertical bodies and prohibited or optional tall frames do not force a spanning layout',()=>{
    for(const text of ['縦長の箱を持つ人物を俯瞰','縦長コマは禁止。俯瞰','縦長コマにしない。俯瞰','縦長コマでもよい。俯瞰']) {
      const input=inputFor(6);input.scenario=input.scenario.replace('高い位置から俯瞰',text);
      const source=m.readExperimentalSource(input);
      assert.equal(m.validateExperimentalPlan(planFor(source),source).layout,'two_columns');
    }
  });
  test('native five and eight panels survive STEP3 once, without expansion or silent padding',async()=>{
    for(const count of [5,8]) {
      const input=inputFor(count),source=m.readExperimentalSource(input),plan=planFor(source);let calls=0;
      const prepared=await m.prepareExperimentalManga(input,async prompt=>{
        calls++;assert.match(prompt,/one.to.one/i);assert.doesNotMatch(prompt,/Expand the four beats|addedDialogue.*optional|choose count=5/i);return JSON.stringify(plan);
      });
      assert.equal(calls,1);assert.equal(prepared.plan.count,count);
      assert.equal(prepared.plan.panels.filter(p=>!p.dialogueIds.length).length,1);
      assert.equal(prepared.plan.expansionReview,undefined);
      assert.equal(resolvePageWorkflow({experimentalEnabled:true,prepared,prompt:prepared.prompt,input}).count,count);
      assert.match(prepared.prompt,new RegExp(`EXACTLY ${count} framed panels`));
    }
  });
  test('wrong-mode scenarios fail before an API request',async()=>{
    for(const count of [4,9]) {
      let calls=0;
      await assert.rejects(m.prepareExperimentalManga(inputFor(count),async()=>{calls++;return '{}';}),/5.*8|コマ/);
      assert.equal(calls,0);
    }
  });
  test('native eye-level source cameras fail before planning or an earlier balloon repair request',async()=>{
    for(const camera of ['目線の高さから望遠の中景','床近く、座った人物の目の高さから撮る','eye-level shot']) {
      for(const malformedBalloon of [false,true]) {
        const input=inputFor(5);let panel=0,calls=0;
        input.scenario=input.scenario.replace(/\[Camera: [^\]]+\]/g,original=>++panel===3?`[Camera: ${camera}]`:original);
        if(malformedBalloon) input.scenario=input.scenario.replace('状況:','BalloonLayout: []\n状況:');
        const failure=await m.prepareExperimentalManga(input,async()=>{calls++;throw new Error('unexpected paid request');}).catch(error=>error);
        assert.equal(calls,0,`${camera}; malformed balloon=${malformedBalloon}`);
        assert.match(failure.message,/3コマ目.*アイレベル/);
      }
    }
  });
  test('native camera preflight preserves negations, legitimate elevation and unspecified height',async()=>{
    for(const camera of ['アイレベルではなく、手元を高所から俯瞰','目の高さより高い右後方から30度俯瞰','低い位置から見上げる。魚眼・アイレベルは使わない。','camera positioned above eye level','low angle, not eye-level','正面、望遠のダッチアングル','アイレベル禁止、望遠の接写']) {
      const input=inputFor(5);let panel=0,calls=0;
      input.scenario=input.scenario.replace(/\[Camera: [^\]]+\]/g,original=>++panel===3?`[Camera: ${camera}]`:original)
        .replace('ユウが道具を順に確かめる。','ユウが道具を目の高さへ持ち上げる。');
      const source=m.readExperimentalSource(input),plan=planFor(source);
      const prepared=await m.prepareExperimentalManga(input,async()=>{calls++;return JSON.stringify(plan);});
      assert.equal(calls,1,camera);assert.equal(prepared.source.scenario,input.scenario);
      assert.equal(prepared.plan.panels[2].camera,camera);
      assert.ok(prepared.prompt.includes(camera));
    }
  });
  test('native conversion rejects added panels, reordered scenes, moved dialogue and changed cameras',()=>{
    const source=m.readExperimentalSource(inputFor(5));
    for(const mutate of [p=>{p.panels.push({...p.panels[4]});p.count=6;},p=>{p.panels[2].kind='insert';},p=>{[p.panels[0],p.panels[1]]=[p.panels[1],p.panels[0]];},p=>{p.panels[0].camera='下からアオリ';},p=>{p.panels[2].dialogueIds=p.panels[0].dialogueIds;p.panels[0].dialogueIds=[];},p=>{p.addedDialogue=[{id:'add:1',sourcePanel:1,speaker:'ユウ',text:'追加',purpose:'新規'}];}]) {
      const plan=planFor(source);mutate(plan);assert.throws(()=>m.validateExperimentalPlan(plan,source));
    }
    assert.doesNotThrow(()=>m.validateExperimentalPlan(planFor(source),source));
  });
  test('intentional silent framing remains allowed without adding a new frame',()=>{
    const source=m.readExperimentalSource(inputFor(5)),plan=planFor(source);
    plan.panels[2].visualEffects=['silent_pause'];assert.doesNotThrow(()=>m.validateExperimentalPlan(plan,source));
    plan.panels[0].visualEffects=['silent_pause'];assert.throws(()=>m.validateExperimentalPlan(plan,source),/無言/);
  });

  const balloon = (speaker='ユウ', x=0.7) => ({speaker,x,anchor:'右側の頭の輪郭',route:'上の余白から頭へ'});
  const recoveryInput = (count=6) => {
    const input=inputFor(count);
    input.castList+='\n## ナギ';
    input.scenario=input.scenario.replace('状況:', `BalloonLayout: ${JSON.stringify([balloon()])}\n状況:`)
      .replace(`[${count}コマ目]`, `[${count}コマ目]\nBalloonLayout: ${JSON.stringify([balloon(),balloon('ナギ',0.3)])}`);
    return input;
  };
  const fixedScenario = input => input.scenario.replace(JSON.stringify([balloon(),balloon('ナギ',0.3)]),JSON.stringify([balloon()]));
  const patch = count => JSON.stringify([{panel:count,field:'BalloonLayout',value:[balloon()]}]);
  test('native STEP3 repairs only broken balloon metadata once before planning, including panels4–8', async()=>{
    for(const count of [5,6,7,8]) {
      const input=recoveryInput(count), original=input.scenario, progress=[];
      const fixed=fixedScenario(input), source=m.readExperimentalSource({...input,scenario:fixed});
      let calls=0;
      const prepared=await m.prepareExperimentalManga({...input,onProgress:message=>progress.push(message)},async prompt=>{
        calls++;
        if(calls===1) {assert.match(prompt,/BalloonLayoutだけ/);assert.match(prompt,new RegExp(`確認${count}`));return patch(count);}
        assert.equal(calls,2);return JSON.stringify(planFor(source));
      });
      assert.equal(calls,2);
      assert.equal(input.scenario,original);
      assert.equal(prepared.source.scenario,fixed);
      assert.equal(prepared.source.scenario.replace(/^BalloonLayout:.*$/gm,''),original.replace(/^BalloonLayout:.*$/gm,''));
      assert.equal(prepared.colorLayoutContext.scenario,fixed);
      assert.equal(resolvePageWorkflow({experimentalEnabled:true,prepared,prompt:prepared.prompt,input:{...input,scenario:fixed}}).count,count);
      assert.equal(prepared.source.panels[2].dialogueIds.length,0);
      assert.ok(progress.some(message=>message.includes('自動修復')));
      let repeated=0;
      const recolored=await m.prepareExperimentalManga({...input,scenario:fixed,colorMode:'monochrome'},async()=>{repeated++;assert.fail('no repeated API after recovery');},{colorOnlyPrepared:prepared});
      assert.equal(repeated,0);assert.deepEqual(recolored.plan,prepared.plan);
    }
  });
  test('native repair rejects content edits, healthy-panel edits, invalid layout and API errors without planning or retry',async()=>{
    const input=recoveryInput();
    for(const raw of ['not JSON',JSON.stringify([{panel:6,field:'Camera',value:'正面'}]),
      JSON.stringify([{panel:1,field:'BalloonLayout',value:[balloon()]}]),
      JSON.stringify([{panel:6,field:'BalloonLayout',value:[]}]),
      JSON.stringify([{panel:6,field:'BalloonLayout',value:[balloon()],dialogue:'改変'}])]) {
      let calls=0;
      await assert.rejects(m.prepareExperimentalManga(input,async()=>{calls++;return raw;}),error=>error.code==='BALLOON_LAYOUT_REPAIR_FAILED'&&error.message.includes('6コマ目'));
      assert.equal(calls,1);
    }
    let calls=0;const cause=Object.assign(new Error('provider unavailable'),{status:503});
    await assert.rejects(m.prepareExperimentalManga(input,async()=>{calls++;throw cause;}),error=>error.code==='BALLOON_LAYOUT_REPAIR_FAILED'&&error.cause===cause);
    assert.equal(calls,1);
  });
  test('native cancellation during balloon repair cannot publish a plan or prompt',async()=>{
    const controller=new AbortController();let calls=0;
    await assert.rejects(m.prepareExperimentalManga({...recoveryInput(),signal:controller.signal},async(_prompt,signal)=>{
      calls++;assert.equal(signal,controller.signal);controller.abort();return patch(6);
    }),{name:'AbortError'});
    assert.equal(calls,1);
  });
  test('native orchestration consumes its own repaired source without weakening supplied-plan identity checks',async()=>{
    const input=recoveryInput(6);delete input.scenarioMode;
    const fixed=fixedScenario(input), source=m.readExperimentalSource({...input,scenario:fixed});
    let requests=0,images=0;
    const result=await m.runExperimentalManga(input,{
      plan:async()=>++requests===1?patch(6):JSON.stringify(planFor(source)),
      image:async()=>{images++;return {base64Img:'test-only',mimeType:'image/png'};},
      review:async()=>{throw new Error('test-only unavailable review');},
    });
    assert.equal(requests,2);assert.equal(images,1);assert.equal(result.source.scenario,fixed);
    const prepared=await m.prepareExperimentalManga({...input,scenario:fixed},async()=>JSON.stringify(planFor(source)));
    await assert.rejects(m.runExperimentalManga({...input,prepared},{image:async()=>{images++;}}),/変更/);
    assert.equal(images,1,'a caller-supplied plan cannot silently change the scenario');
  });

  for (const compact of [false, true]) test(`${compact ? 'compact' : 'ordinary'} native prompt binds local balloon labels to the same dialogue without additional speech`, () => {
    const input = inputFor(5);
    let panel = 0;
    input.scenario = input.scenario.replace(/状況:/g, () => {
      const index = panel++;
      return 'BalloonLayout: ' + JSON.stringify(index === 2 ? [] : [{ speaker: 'ユウ', x: 0.7, anchor: 'ユウの口元', route: '上の余白からユウの口元へ' }]) + '\n状況:';
    });
    const source = m.readExperimentalSource(input), plan = planFor(source);
    const prompt = m.buildExperimentalImagePrompt(plan, source, { ...input, ...(compact ? { promptMaxChars: 1 } : {}) });
    const mapping = 'BALLOON LAYOUT: Bn = nth Dialogue entry in that frame; metadata for the SAME balloon, not additional speech.';
    assert.equal(prompt.split(mapping).length - 1, 1);
    assert.ok(prompt.indexOf(mapping) < prompt.indexOf('[PAGE FRAME P1 |'));
    const frames = prompt.split('[PAGE FRAME ').slice(1).map(frame => frame.split('[END PAGE FRAME')[0]);
    for (const [index, frame] of frames.entries()) {
      assert.ok(frame.includes(source.panels[index].camera));
      if (index === 2) { assert.match(frame, /Dialogue: SILENT/); assert.doesNotMatch(frame, /BALLOON LAYOUT/); }
      else {
        assert.equal((frame.match(/B1 x=0\.7/g) || []).length, 1);
        const entry = source.dialogue[source.panels[index].dialogueIds[0]];
        assert.ok(frame.includes(`B1=${JSON.stringify(entry.text)}`));
        assert.equal(prompt.split(JSON.stringify(entry.text)).length - 1, 1);
      }
    }
    assert.equal(prompt.includes(' ALL ACTORS.'), compact, 'both renderer branches are exercised');
  });

  for (const compact of [false, true]) test(`${compact ? 'compact' : 'ordinary'} native Gemini transport preserves speaker, rear and collective routing separately from printed speech`, () => {
    const castList='## ユウ（案内役）\n## ナギ';
    const panels=[
      {layout:[{speaker:'ユウ（案内役）',x:0.76,anchor:'右側のユウの口元',route:'右上の余白からユウへ'},
        {speaker:'ナギ',x:0.28,anchor:'左側のナギの頭',route:'左上の余白からナギへ'}],speech:'ユウ「ナギ、右を支えて。」\nナギ「私はナギ、任せて。」'},
      {camera:'ユウの肩越し、後頭部を手前に置く高所からの俯瞰',
        layout:[{speaker:'ユウ',x:0.63,anchor:'ユウの口元',route:'上の余白からユウの口へ'}],speech:'ユウ「後ろから支える。」'},
      {layout:[{speaker:'全員（ユウ・ナギ）',x:0.61,anchor:'二人の頭の輪郭',route:'上の余白から二人へ枝分かれする'}],speech:'全員（ユウ・ナギ）「一緒に運ぼう。」'},
      {speech:'ナギ「ここで止めよう。」'},
      {layout:[],speech:'セリフなし'},
    ];
    const scenario=panels.map((p,i)=>`[${i+1}コマ目]\n[Camera: ${p.camera||'高い位置から強い俯瞰'}]\n[EMOTION: NORMAL]\n${p.layout?'BalloonLayout: '+JSON.stringify(p.layout)+'\n':''}状況: ユウとナギが木の箱を支える。\n${p.speech}`).join('\n');
    const input={enabled:true,scenarioMode:'experimental-manga',scenario,castList,colorMode:'color'};
    const source=m.readExperimentalSource(input),plan=planFor(source);
    const prompt=m.buildExperimentalImagePrompt(plan,source,{...input,...(compact?{promptMaxChars:1}:{})});
    const sent=buildGeminiImageApiPrompt(prompt,{rolePrompt:''});
    const frames=value=>value.split('[PAGE FRAME ').slice(1).map(frame=>frame.split('[END PAGE FRAME')[0]);
    const before=frames(prompt),after=frames(sent);
    assert.equal(before.length,5);assert.equal(after.length,5);
    assert.equal(prompt.includes(' ALL ACTORS.'),compact,'exercise both native renderer branches');
    for(const [i,frame] of after.entries()) {
      assert.ok(frame.includes(source.panels[i].camera));
      if(i===4) {
        assert.equal(frame,before[i],'transport must leave the silent frame unchanged');
        assert.match(frame,/Dialogue: SILENT/);
        assert.doesNotMatch(frame,/speech balloon|TAIL TIP LOCK|BALLOON LAYOUT/);
        continue;
      }
      const originalMetadata=before[i].split('\n').filter(line=>/^(?:TAIL TIP LOCK|TAILS|BALLOON LAYOUT)/.test(line));
      assert.ok(originalMetadata.length>0);
      assert.deepEqual(frame.split('\n').filter(line=>/^(?:TAIL TIP LOCK|TAILS|BALLOON LAYOUT)/.test(line)),originalMetadata,
        'Gemini transport must retain exact nonprinting ownership, endpoints and authored placement');
      if(panels[i].layout) {
        const canonical=extractDialogueOnly(source.panels[i].text,castList,{forImagePrompt:true,layoutOnly:true})
          .replace(/^ BALLOON LAYOUT \(NEVER PRINT; x=0 left\/1 right; preserve Camera\/Action\): /,'');
        assert.ok(frame.includes(canonical),'canonical speaker, x, anchor, route and collective members remain exact');
      }
      const expected=source.panels[i].dialogueIds.map(id=>source.dialogue[id].text);
      const actual=[...frame.matchAll(/Inside it, print exactly ("(?:\\.|[^"\\])*") vertically in Japanese\./g)].map(match=>JSON.parse(match[1]));
      assert.deepEqual(actual,expected,'render only each verbatim utterance in its own frame');
      for(const text of expected) assert.equal(sent.split(JSON.stringify(text)).length-1,1,'speech occurs once across the complete transport prompt');
      assert.doesNotMatch(frame,/^Dialogue: TEXT/m,'prove the actual transport rewrite ran');
    }
    assert.match(after[0],/B1 x=0\.76, \[ユウ\]/);assert.match(after[0],/B2 x=0\.28, \[ナギ\]/);
    assert.match(after[1],/B1 x=0\.63, \[ユウ\] ユウの頭の見える輪郭, tail=上の余白からユウの頭の見える輪郭へ/);
    assert.doesNotMatch(after[1],/ユウの口元|ユウの口へ/);
    assert.match(after[2],/members=ユウ・ナギ 二人の頭の輪郭, tail=上の余白から二人へ枝分かれする/);
    assert.match(after[3],/TAIL TIP LOCK \(NEVER PRINT[^)]*\): B1=>\[ナギ\] mouth\/head\./);
    assert.doesNotMatch(after[3],/BALLOON LAYOUT/);
  });

  const primaryStyles=['NORMAL','POP_ART','WATERCOLOR','GEKIGA','SKETCH','CHIBI_GAG'];
  const styleCases=['color','monochrome'].flatMap(colorMode=>[false,true].map(forceCompact=>({
    name:`${colorMode} ${forceCompact?'forced-compact':'default-budget'} six-style`,colorMode,forceCompact,compact:true,styles:primaryStyles,
  })));
  // Six mixed media exceed the existing soft budget. Exercise reachable full
  // rendering separately; NORMAL already has full transport coverage above.
  for(const style of ['POP_ART','WATERCOLOR','SKETCH','CHIBI_GAG']) styleCases.push({
    name:`color full ${style}`,colorMode:'color',forceCompact:false,compact:false,styles:[style,'NORMAL','NORMAL','NORMAL','NORMAL'],
  });
  for (const {name,colorMode,forceCompact,compact,styles} of styleCases) test(`${name} native API, Web and Gemini prompts retain each medium, camera, action and speaker`, () => {
    const input={...inputFor(styles.length),colorMode};let panel=0;
    input.scenario=input.scenario.replace(/\[EMOTION: NORMAL\]/g,()=>`[EMOTION: ${styles[panel++]}]`).replace('セリフなし','ユウ「確認3」');
    const source=m.readExperimentalSource(input),plan=planFor(source);
    plan.panels.forEach((p,i)=>{p.action=`ユウが道具${i+1}を左手で支える。`;});
    const api=m.buildExperimentalImagePrompt(plan,source,{...input,...(forceCompact?{promptMaxChars:1}:{})});
    const web=m.buildExperimentalWebCopy(api).join('');
    const gemini=buildGeminiImageApiPrompt(web,{rolePrompt:''});
    const frames=value=>value.split('[PAGE FRAME ').slice(1).map(frame=>frame.split('[END PAGE FRAME')[0]);
    const original=frames(api),recipes=colorMode==='monochrome'?MONOCHROME_EMOTION_STYLES:COMPACT_EMOTION_STYLES;
    if(colorMode==='color') assert.equal(api.includes(' ALL ACTORS.'),compact,'exercise the requested full or compact renderer'); else assert.match(api,/SHARED FRAME MEDIUM RECIPE/);
    assert.equal(web,api+'\n','Web paste retains the entire API prompt');
    for(const [transport,prompt] of [['API',api],['Web',web],['Gemini',gemini]]) {
      if(colorMode==='monochrome') assert.match(prompt,/網点仕上げ: 雑誌原稿。単層網の点径・間隔・角度を揃え、輪郭で切る。/);
      const rendered=frames(prompt);assert.equal(rendered.length,styles.length);
      for(const [i,frame] of rendered.entries()) {
        const style=styles[i],prefix=`FRAME MEDIUM P${i+1} — ${style}: `;
        const medium=frame.split('\n').filter(line=>line.startsWith('FRAME MEDIUM '));
        assert.equal(medium.length,1,`${transport} P${i+1} has one local medium`);
        assert.ok(medium[0].startsWith(prefix));
        assert.equal(medium[0],original[i].split('\n').find(line=>line.startsWith(prefix)),`${transport} retains the exact medium recipe`);
        const selectedRecipe=colorMode==='color'?medium[0]:prompt.match(new RegExp('^SHARED FRAME MEDIUM RECIPE '+style+': (.*)$','m'))?.[1]; assert.ok(selectedRecipe);
        if(style==='NORMAL') assert.match(selectedRecipe,colorMode==='color'?/強いGペンタッチ/:/established source\/reference character drawing style/);
        else if(style==='GEKIGA') {
          assert.ok(selectedRecipe.includes(GEKIGA_FACE_CONSTRUCTION));
          assert.match(selectedRecipe,/Primary facial shading is dense fine pen hatching and crossing strokes/);
          assert.ok(selectedRecipe.includes(colorMode==='monochrome'?'BLACK AND WHITE ink on paper.':'FULL COLOR; opaque local color beneath the pen drawing.'));
          if(colorMode==='color') assert.ok(frame.includes(buildActorMediumInstruction('GEKIGA',colorMode))); else assert.match(frame,/Apply the shared GEKIGA recipe/);
          if(colorMode==='color') assert.match(frame,/CAST COUNT: \[ユウ\]=GEKIGA each EXACTLY ONCE/);
          else assert.doesNotMatch(frame,/\]=GEKIGA/);
        } else assert.ok(selectedRecipe.includes(recipes[style]),`${transport} retains the ${colorMode} ${style} recipe`);
        assert.ok(frame.includes(`Camera: ${plan.panels[i].camera}; Style: ${style}; Action: `)); assert.ok(frame.includes(colorMode==='color'?plan.panels[i].action:source.panels[i].text.match(/^状況:.*$/m)[0]));
        const metadata=value=>value.split('\n').filter(line=>line.startsWith('TAIL TIP LOCK (NEVER PRINT'));
        assert.deepEqual(metadata(frame),metadata(original[i]),`${transport} retains separate nonprinting ownership`);
        assert.match(frame,/TAIL TIP LOCK \(NEVER PRINT[^)]*\): B1=>\[ユウ\] mouth\/head\./);
        const expected=source.panels[i].dialogueIds.map(id=>source.dialogue[id].text);
        const pattern=transport==='Gemini'?/Inside it, print exactly ("(?:\\.|[^"\\])*") vertically in Japanese\./g:/\bB\d+=("(?:\\.|[^"\\])*")/g;
        assert.deepEqual([...frame.matchAll(pattern)].map(match=>JSON.parse(match[1])),expected,`${transport} prints only the exact dialogue in its own frame`);
        for(const text of expected) assert.equal(prompt.split(JSON.stringify(text)).length-1,1,`${transport} prints each utterance once`);
      }
    }
  });

  test('native frames retain each approved balloon placement exactly once without duplicating speech', async () => {
 
    for (const count of [5, 6, 7, 8]) for (const colorMode of ['color', 'monochrome']) {
      const castList = '## ユウ（進行役）\n## ナギ';
      const scenario = Array.from({ length: count }, (_, i) => {
        const layout = i === count - 1 ? [] : [
          { speaker: 'ユウ（進行役）', x: 0.76, anchor: '右手前のユウの口元、位置' + (i + 1), route: '上の余白' + (i + 1) + 'からユウの口へ' },
          { speaker: 'ナギ', x: 0.28, anchor: '左奥のナギの口元、位置' + (i + 1), route: '左の余白' + (i + 1) + 'からナギの口元へ' },
        ];
        return '[' + (i + 1) + 'コマ目]\n[Camera: ' + (i === 1 ? 'ユウの肩越し、後頭部を手前に置く高所からの俯瞰' : '高い位置から強い俯瞰') + ']\n[EMOTION: NORMAL]\nBalloonLayout: ' + JSON.stringify(layout) + '\n状況: ユウとナギが段階' + (i + 1) + 'の配置を確認する。\n' + (i === count - 1 ? 'セリフなし' : 'ユウ「手順' + (i + 1) + 'です。」\nナギ「確認' + (i + 1) + 'できた。」');
      }).join('\n');
      const input = { enabled: true, scenarioMode: 'experimental-manga', scenario, castList, colorMode };
      const source = m.readExperimentalSource(input), plan = planFor(source);
      const prepared = await m.prepareExperimentalManga(input, async () => JSON.stringify(plan));
      const frames = prepared.prompt.split('[PAGE FRAME ').slice(1).map(frame => frame.split('[END PAGE FRAME')[0]);
      assert.equal(frames.length, count);
      assert.equal((prepared.prompt.match(/(?:^|\s)BALLOON LAYOUT(?: \(NEVER PRINT; x=0 left\/1 right; preserve Camera\/Action\))?: B1 /g)||[]).length, count - 1);
      assert.doesNotMatch(prepared.prompt, /BalloonLayout:/, 'raw source JSON must not be printed a second time');
      for (const [i, frame] of frames.entries()) {
        const expected = extractDialogueOnly(source.panels[i].text, castList, { forImagePrompt: true, layoutOnly: true });
        if (i === count - 1) { assert.match(frame, /Dialogue: SILENT/); assert.doesNotMatch(frame, /BALLOON LAYOUT/); }
        else {
          const expectedBody=expected.replace(' BALLOON LAYOUT (NEVER PRINT; x=0 left/1 right; preserve Camera/Action): ','');
          assert.ok(frame.includes(expectedBody),'positions, speaker, anchor and route remain exact in either compiler form');
          for (const id of source.panels[i].dialogueIds) assert.equal(prepared.prompt.split(JSON.stringify(source.dialogue[id].text)).length - 1, 1);
          assert.match(frame, /B1 x=0\.76, \[ユウ\]/); assert.match(frame, /B2 x=0\.28, \[ナギ\]/);
        }
        assert.ok(frame.includes(source.panels[i].camera));
      }
      assert.match(frames[1], /ユウの頭の見える輪郭/); assert.doesNotMatch(frames[1], /ユウの口元|ユウの口へ/);
      let calls = 0;
      await assert.rejects(m.prepareExperimentalManga({ ...input, scenario: scenario.replace('"speaker":"ユウ（進行役）"', '"speaker":"ナギ"') }, async () => { calls++; return JSON.stringify(plan); }), /BalloonLayout/);
      assert.equal(calls, 1, 'wrong owners get one layout-only repair; a plan returned as repair must be rejected');
    }
  });

} finally {await server.close();}
