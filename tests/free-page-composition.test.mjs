import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';

const server=await createServer({appType:'custom',logLevel:'silent',server:{middlewareMode:true}});
try {
  const c=await server.ssrLoadModule('/src/lib/manga-page-composition.js');
  const {repairGeneratedScenarioLayout}=await server.ssrLoadModule('/src/lib/step2-layout-repair.js');
  const {requestSafeScenario}=await server.ssrLoadModule('/src/lib/location-policy.js');
  const m=await server.ssrLoadModule('/src/lib/experimental-manga.js');
  const {buildImageQualityRepairPrompt}=await server.ssrLoadModule('/src/lib/image-quality-failsafe.js');
  const {resolveFinalPromptReviewContract}=await server.ssrLoadModule('/src/lib/final-prompt-review-contract.js');
  const v=await server.ssrLoadModule('/src/lib/scenario-validation.js');
  const {resolvePageWorkflow}=await server.ssrLoadModule('/src/lib/page-workflow.js');
  const frames=[{x:.36,y:0,w:.64,h:1},{x:0,y:0,w:.36,h:.3},{x:0,y:.3,w:.36,h:.32},{x:0,y:.62,w:.36,h:.38}];
  const composition={layout:'free',frames,reason:'大きな人物の登場を右全面に見せ、左の三つの小コマで発見とオチを読む。',heroPanels:[1],breakouts:[],foregrounds:[{panel:1,character:'ユウ',over:[2,3,4],placement:'右全面の全身を主役にし、肩と髪と左肘の輪郭を左の小コマの縁へ重ねる。小コマの人物と台詞は左側の余白に置く。'}],bleed:[{panel:1,edges:['right','bottom']}]};
  const scenarioFor=c=>`Title: 朝の発見\nPageComposition: ${JSON.stringify(c)}\n`+Array.from({length:c.frames.length},(_,i)=>`[${i+1}コマ目]\n[Camera: ${i===0?'床から見上げる全身':'斜め上から俯瞰'}]\n[EMOTION: NORMAL]\n状況: ${i===0?'ユウが窓を開ける。':'ミオが窓辺を調べる。'}\n${i===0?'ユウ':'ミオ'}「確認${i+1}」`).join('\n');
  const input={enabled:true,scenarioMode:'experimental-manga',castList:'## ユウ\n## ミオ',colorMode:'monochrome',scenario:scenarioFor(composition)};

  const {prepareOpenAIMangaImagePrompt}=await server.ssrLoadModule('/src/lib/openai-manga-prompt-transport.js');
  test('five-scene foregrounds keep the same direction in Web paste parts and compact prompts',async()=>{
    const cases=[
      [[{x:0.56,y:0.02,w:0.42,h:0.2},{x:0.02,y:0.03,w:0.5,h:0.22},{x:0.08,y:0.28,w:0.88,h:0.46,corners:[[0.0909090909,0],[1,0],[0.9090909091,1],[0,1]]},{x:0.53,y:0.78,w:0.45,h:0.2},{x:0.02,y:0.78,w:0.47,h:0.2}],3,4,'bottom','top','胴と肩'],
      [[{x:0.68,y:0.02,w:0.3,h:0.22},{x:0.02,y:0.02,w:0.62,h:0.3},{x:0.68,y:0.27,w:0.3,h:0.25},{x:0,y:0.35,w:0.64,h:0.65},{x:0.68,y:0.55,w:0.32,h:0.43}],4,5,'right','left','腰と曲げた膝'],
      [[{x:0.58,y:0,w:0.42,h:0.22},{x:0,y:0,w:0.56,h:0.22},{x:0.38,y:0.24,w:0.62,h:0.5},{x:0,y:0.25,w:0.36,h:0.38},{x:0,y:0.76,w:1,h:0.24}],3,5,'bottom','top','腰'],
    ];
    for(const [frames,panel,into,exit,entry,part] of cases){
      const placement=`ユウの${part}がP${panel}からP${into}の空いた背景へ大きく張り出す。ミオの顔と台詞は反対側。`;
      const layout={layout:'free',frames,heroPanels:[panel],breakouts:[],bleed:[],reason:'走り出す瞬間を大きく、周囲の小コマで時計とオチを見せる。',foregrounds:[{panel,character:'ユウ',over:[into],placement}]};
      const beats=[
        ['ミオ','正面右上から時計越しに俯瞰、望遠','駅前で腕時計を見て驚く。','あと一分！'],
        ['ユウ','背後左下から見上げる広角','駅の入口を振り返る。','任せて！'],
        ['ミオ','左横から望遠の横顔','駅のベンチから身を乗り出す。','待って！'],
        ['ミオ','背後右上から俯瞰、広角','ベンチの上の切符をつまむ。','切符！'],
      ];
      beats.splice(panel-1,0,['ユウ','正面左下の地面すれすれから超広角でアオリ、ダッチアングル','改札へ勢いよく走り出す。蹴り上げた足先だけに局所モーションブラー。','急げ！']);
      const scenario='Title: あと一分\nPageComposition: '+JSON.stringify(layout)+'\n'+beats.map(([name,camera,action,line],i)=>
        `[${i+1}コマ目]\n[Camera: ${camera}]\n[EMOTION: NORMAL]\n状況: ${name}が${action}\n${name}「${line}」`).join('\n');
      const settings={...input,scenario,colorMode:'color',castList:'## ユウ\n赤い短髪、黄色いパーカーと黒いパンツの成人女性。\n## ミオ\n黒髪ボブ、青いコートに丸眼鏡の成人女性。',hasCharacterReferences:false,imageReferenceCount:0};
      const source=m.readExperimentalSource(settings);
      const {plan}=await m.prepareExperimentalManga(settings,async()=>JSON.stringify({count:5,layout:'two_columns',reason:layout.reason,
        panels:source.panels.map(p=>({sourcePanel:p.id,kind:'anchor',action:p.text,dialogueIds:p.dialogueIds,breakout:null,visualEffects:[]}))}));
      const route=`P${panel}.${exit} → P${into}.${entry}`;
      for(const providerFamily of ['gemini','chatgpt']){
        const prompt=m.buildExperimentalImagePrompt(plan,source,{...settings,providerFamily});
        const parts=m.buildExperimentalWebCopy(prompt);
        assert.equal(parts.join('').trimEnd(),prompt.trimEnd());
        const sent=providerFamily==='chatgpt'?prepareOpenAIMangaImagePrompt(prompt):prompt;
        for(const body of [parts.join(''),sent,m.buildExperimentalImagePrompt(plan,source,{...settings,providerFamily,promptMaxChars:18000})]){
          assert.equal(body.split(placement).length,2);
          assert.match(body,/超広角でアオリ、ダッチアングル/);
          assert.match(body,/枠越えは人物全体の位置と枠の重なりで作り/);
          assert.match(body,/頭幅程度/);
          assert.match(body,/強い遠近指定ではレンズに従い近景を大胆に大きく/);
          assert.doesNotMatch(body,/頭幅程度まで|頭幅程度を上限|調整。。/);
          assert.doesNotMatch(body,/頭が数個|極端な短縮|手前の部位を大きく|strong near\/far size contrast/);
          assert.ok(body.split('[PAGE FRAME P1 |')[0].includes(route+(frames[into-1].w===1?'（紙面の下段全幅）':'（紙面の下段右）')));
          for(const n of [panel,into]) assert.ok(body.split(`[PAGE FRAME P${n} |`)[1].split(`[END PAGE FRAME P${n}]`)[0].includes(route));
        }
      }
    }
  });

  test('STEP2 corrects a reversed band without changing panel text or the breakout', () => {
    const draft = {
      layout:'free',
      frames:[
        {x:.63,y:.03,w:.34,h:.24}, {x:.04,y:.04,w:.54,h:.27},
        {x:.04,y:.34,w:.62,h:.60}, {x:.66,y:.34,w:.31,h:.30}, {x:.69,y:.66,w:.28,h:.29},
      ],
      reason:'左の大コマと右の反応。', heroPanels:[3],
      breakouts:[{panel:3,part:'人物の右腕',into:4}], bleed:[],
    };
    const source = scenarioFor(draft);
    const manualPrompt = direction => `\n トピック: ${direction}\n\n- ユーザー入力は外部事実として断定しない。\n\n${c.GENERATED_LAYOUT_CANDIDATE_INSTRUCTION}`;
    const prompt = manualPrompt('音楽の練習');
    assert.throws(() => c.readPageComposition(source, 5), /読順/);
    const repaired = repairGeneratedScenarioLayout(source, prompt);
    const result = c.readPageComposition(repaired, 5);
    const stripComposition = scenario => scenario.replace(/^PageComposition: .*\n/m, '');
    assert.equal(stripComposition(repaired), stripComposition(source));
    assert.deepEqual(result.frames.slice(0, 2), draft.frames.slice(0, 2));
    assert.deepEqual(result.frames.map(({ y, w, h }) => ({ y, w, h })),
      draft.frames.map(({ y, w, h }) => ({ y, w, h })));
    assert.deepEqual(result.heroPanels, [3]);
    assert.deepEqual(result.breakouts, draft.breakouts);
    assert.equal(repairGeneratedScenarioLayout(repaired, prompt), repaired);
    assert.equal(repairGeneratedScenarioLayout(source, ''), source);
    assert.equal(repairGeneratedScenarioLayout(source, manualPrompt('左側に縦長の大ゴマ')), source);

    const anchored = scenarioFor({ ...draft, breakouts:[{ ...draft.breakouts[0], at:.3 }] });
    assert.equal(repairGeneratedScenarioLayout(anchored, prompt), anchored);
    const overlapping = scenarioFor({ ...draft, frames:draft.frames.map((frame, i) =>
      i === 3 ? { ...frame, x:.5 } : frame) });
    assert.equal(repairGeneratedScenarioLayout(overlapping, prompt), overlapping);
  });

  test('STEP2 pulls a flush rectangular inset inside its host without replacing the manuscript or effects', async () => {
    const draft = {
      layout:'free',
      frames:[
        {x:.56,y:.02,w:.42,h:.22}, {x:.02,y:.02,w:.50,h:.22},
        {x:.02,y:.28,w:.46,h:.23}, {x:.02,y:.55,w:.96,h:.45},
        {x:.64,y:.60,w:.34,h:.36,insetOf:4},
      ],
      reason:'下段の大コマで決断し、差し込み小コマで手元の結果を見せる。',
      heroPanels:[4],
      foregrounds:[{panel:4,character:'ユウ',over:[5],placement:'手を差し込み小コマの左上へ重ね、道具と台詞を覆わない。'}],
      breakouts:[], bleed:[{panel:4,edges:['bottom']}],
    };
    const source = scenarioFor(draft);
    const manualPrompt = direction => `\n トピック: ${direction}\n\n- ユーザー入力は外部事実として断定しない。\n\n${c.GENERATED_LAYOUT_CANDIDATE_INSTRUCTION}`;
    const prompt = manualPrompt('工房での発見');
    assert.throws(() => c.readPageComposition(source, 5), /差し込み小コマ/);
    const repaired = repairGeneratedScenarioLayout(source, prompt);
    const result = c.readPageComposition(repaired, 5);
    const stripComposition = scenario => scenario.replace(/^PageComposition: .*\n/m, '');
    assert.equal(stripComposition(repaired), stripComposition(source));
    assert.deepEqual(result.frames, [...draft.frames.slice(0, 4), {...draft.frames[4], x:.639}]);
    assert.deepEqual(result.foregrounds, draft.foregrounds);
    assert.deepEqual(result.bleed, draft.bleed);
    let requests = 0;
    const accepted = await requestSafeScenario({
      initialPrompt: prompt,
      requestScenario: async () => { requests++; return source; },
      parseScenario: scenario => ({scenario}),
      validateScenario: parsed => c.readPageComposition(parsed.scenario, 5),
      fatalValidationCodes: ['PAGE_COMPOSITION_CONTRACT'],
    });
    assert.equal(requests, 1);
    assert.equal(accepted.parsed.scenario, repaired);

    const intendedBleed = [{panel:4,edges:['right','bottom']}];
    const mixed = scenarioFor({...draft, bleed:intendedBleed});
    const mixedPlan = c.readPageComposition(repairGeneratedScenarioLayout(mixed, prompt), 5);
    assert.deepEqual(mixedPlan.frames, [...draft.frames.slice(0, 3), {...draft.frames[3], w:.98}, draft.frames[4]]);
    assert.deepEqual(mixedPlan.bleed, intendedBleed);
    assert.deepEqual(mixedPlan.foregrounds, draft.foregrounds);

    const smallMargin = scenarioFor({...draft, bleed:intendedBleed,
      frames:[...draft.frames.slice(0, 4), {...draft.frames[4], x:.6}]});
    assert.throws(() => c.readPageComposition(smallMargin, 5), /タチキリはページ外周/);
    assert.doesNotThrow(() => c.readPageComposition(repairGeneratedScenarioLayout(smallMargin, prompt), 5));

    const largeMargin = scenarioFor({...draft, bleed:intendedBleed,
      frames:[...draft.frames.slice(0, 3), {...draft.frames[3], w:.90}, {...draft.frames[4], x:.52}]});
    assert.equal(repairGeneratedScenarioLayout(largeMargin, prompt), largeMargin);
    assert.equal(repairGeneratedScenarioLayout(repaired, prompt), repaired);
    assert.equal(repairGeneratedScenarioLayout(source, manualPrompt('PageComposition: 指定の配置')), source);

    const overhang = scenarioFor({...draft, frames:[...draft.frames.slice(0, 4), {...draft.frames[4], x:.66}]});
    assert.equal(repairGeneratedScenarioLayout(overhang, prompt), overhang);
    assert.throws(() => c.readPageComposition(overhang, 5), /差し込み小コマ/);

    const corner = scenarioFor({...draft, frames:[...draft.frames.slice(0, 4), {...draft.frames[4], y:.64}]});
    assert.deepEqual(c.readPageComposition(repairGeneratedScenarioLayout(corner, prompt), 5).frames[4],
      {...draft.frames[4], x:.639, y:.639});

    const fullWidth = scenarioFor({...draft, frames:[...draft.frames.slice(0, 4), {...draft.frames[4], x:.02, w:.96}]});
    assert.equal(repairGeneratedScenarioLayout(fullWidth, prompt), fullWidth);

    const sibling = {x:.302,y:.6,w:.339,h:.36,insetOf:4};
    const collision = scenarioFor({...draft, frames:[...draft.frames, sibling], foregrounds:[]});
    assert.equal(repairGeneratedScenarioLayout(collision, prompt), collision);
  });

  test('ordinary four-beat page retains a dominant figure spanning three small panels through STEP3',async()=>{
    const source=m.readExperimentalSource(input);
    const result=await m.prepareExperimentalManga(input,async()=>JSON.stringify({count:4,layout:'two_columns',reason:'ignored alternate',panels:source.panels.map(p=>({sourcePanel:p.id,kind:'anchor',action:p.text,dialogueIds:p.dialogueIds,breakout:null,visualEffects:[]}))}));
    assert.deepEqual(c.pageCompositionRects(result.plan),frames);
    assert.deepEqual(result.plan.composition.foregrounds,composition.foregrounds);
    assert.deepEqual(result.plan.expectedDialogue,source.dialogue);
    assert.deepEqual(result.plan.expectedCast.map(p=>p.names),[['ユウ'],['ミオ'],['ミオ'],['ミオ']]);
    assert.match(result.prompt,/PAGE DOMINANT FIGURE F1/);
    assert.match(result.prompt,/P2, P3, P4/);
    assert.match(result.prompt,/FULL BLEED P1/);
    assert.match(result.prompt,/EXACTLY 4 story scenes|場面数は厳密に 4 （ページ大前景を含む）/);
    assert.doesNotMatch(result.prompt,/EXACTLY 4 framed panels|綺麗に越えられなければ全輪郭を枠内に保持/);
    assert.match(result.prompt,/PAGE DOMINANT FIGURE.*省略しない|大前景\/REQUIRED BREAKOUTを省かず/);
    assert.equal(result.prompt.split(composition.foregrounds[0].placement).length-1,1,'authored placement is retained once, not duplicated as JSON');
    assert.ok(result.prompt.includes(composition.reason));
    for(const frame of frames) assert.ok(result.prompt.includes('rect='+JSON.stringify(frame)));
    const heroFrame=result.prompt.split('[PAGE FRAME P1 |')[1].split('[END PAGE FRAME P1]')[0];
    assert.match(heroFrame,/元の矩形へ縮小せず/);
    assert.doesNotMatch(heroFrame,/両靴とその先の床\/頭上余白を枠内に/);
    assert.throws(()=>resolvePageWorkflow({experimentalEnabled:false,prompt:result.prompt,input}),/STEP3/,'a dominant page must not fall through to the four-strip workflow');
    assert.match(m.buildExperimentalReviewPrompt(result.plan,result.source),/foreground:P1/);
    assert.equal(v.resolveAutoScenarioMode({scenario:input.scenario,panelCountReason:'四つの出来事で導入からオチまで伝わる。'}).scenarioMode,'experimental-manga');
    assert.equal(v.resolveAutoScenarioMode({scenario:input.scenario.replace(/^PageComposition:.*\n/m,''),panelCountReason:'四つの出来事で伝わる。'}).scenarioMode,'four-panel','legacy four strips remain supported');
  });

  test('Gemini native pages carry a validated six-scene draft into the image workflow', async () => {
    const sixScene = Array.from({length: 6}, (_, i) =>
      `[${i + 1}コマ目]\n[Camera: 斜め上から俯瞰]\n[EMOTION: NORMAL]\n状況: ユウが窓辺を確認する。\nユウ「確認${i + 1}」`).join('\n');
    const gemini = {...input, scenario: sixScene, providerFamily: 'gemini'};
    const source = m.readExperimentalSource(gemini);
    const prepared = await m.prepareExperimentalManga(gemini, async () => JSON.stringify({
      count: 6, layout: 'two_columns', reason: '六場面を並べる',
      panels: source.panels.map(panel => ({
        sourcePanel: panel.id, kind: 'anchor', action: panel.text,
        dialogueIds: panel.dialogueIds, breakout: null, visualEffects: [],
      })),
    }));
    assert.deepEqual(resolvePageWorkflow({
      experimentalEnabled: true, prepared, prompt: prepared.prompt, input: gemini,
    }), {kind: 'experimental-manga', count: 6});
    for (const prompt of [
      prepared.prompt.replace('[END PAGE FRAME P6]', ''),
      prepared.prompt.replace('[PAGE FRAME P6 |', '[PAGE FRAME P1 |'),
      prepared.prompt.replace(/^\[(?:END )?PAGE FRAME P\d+[^\]]*\]\r?\n?/gm, ''),
    ]) assert.throws(() => resolvePageWorkflow({
      experimentalEnabled: true, prepared, prompt, input: gemini,
    }), /場面の欠落・重複/);
    assert.throws(() => resolvePageWorkflow({
      experimentalEnabled: true, prepared, prompt: prepared.prompt, input: {...gemini, scenario: sixScene + '!'},
    }), /STEP3/);
  });

  test('text-only monochrome leads with this page’s story and frames before generic rendering rules',async()=>{
    const scenario=input.scenario.replace('Title: 朝の発見','Title: 朝の発見\nLogline: 風が散らした手紙を窓辺で拾う。');
    const settings={...input,scenario,providerFamily:'chatgpt',imageReferenceCount:0};
    const source=m.readExperimentalSource(settings);
    const prepared=await m.prepareExperimentalManga(settings,async()=>JSON.stringify({count:4,layout:'two_columns',reason:'source frames',panels:source.panels.map(p=>({sourcePanel:p.id,kind:'anchor',action:p.text,dialogueIds:p.dialogueIds,breakout:null,visualEffects:[]}))}));
    const prompt=prepared.prompt;
    assert.ok(prompt.indexOf('風が散らした手紙')>0 && prompt.indexOf('風が散らした手紙')<160);
    assert.ok(prompt.indexOf('[END PAGE FRAME P4]')<prompt.indexOf('WARDROBE COMPONENT LOCK:'));
    assert.equal(prompt.split('風が散らした手紙').length,2);
  });

  test('default native page rejects an equal grid but accepts an explicit grid and an irregular page',()=>{
    const grid={
      ...composition, layout:'free',
      frames:[{x:.51,y:.02,w:.47,h:.46},{x:.02,y:.02,w:.47,h:.46},{x:.51,y:.52,w:.47,h:.46},{x:.02,y:.52,w:.47,h:.46}],
      heroPanels:[1], foregrounds:[], bleed:[], restraintReason:'原入力で指定された静かな会話の間を守り、人物の動作を誇張しない。',
    };
    assert.throws(()=>c.assertGeneratedPageComposition(scenarioFor(grid),4,{sourceDirection:''}),/格子/);
    assert.doesNotThrow(()=>c.assertGeneratedPageComposition(scenarioFor(grid),4,{sourceDirection:'4コマを均等な格子に配置する。'}));
    assert.doesNotThrow(()=>c.assertGeneratedPageComposition(input.scenario,4,{sourceDirection:''}));
    const horizontalBands={...grid,frames:[
      {x:.54,y:.02,w:.44,h:.18},{x:.02,y:.02,w:.50,h:.18},
      {x:.02,y:.22,w:.96,h:.25},
      {x:.35,y:.49,w:.63,h:.49},{x:.02,y:.49,w:.31,h:.49},
    ]};
    assert.throws(()=>c.assertGeneratedPageComposition(scenarioFor(horizontalBands),5,{sourceDirection:''}),/格子状/);
    const slanted={...horizontalBands,frames:horizontalBands.frames.map((frame,i)=>i===2
      ? {...frame,corners:[[0,0],[1,0],[1,.72],[0,1]]}
      : frame)};
    assert.doesNotThrow(()=>c.assertGeneratedPageComposition(scenarioFor(slanted),5,{sourceDirection:''}));
  });

  test('both providers and color modes export mandatory non-grid framing and the authored camera',async()=>{
    const camera='右斜め前の床付近からアオリ、広角、ダッチアングル';
    const scenario=input.scenario.replace('床から見上げる全身',camera)
      .replace('ユウが窓を開ける。','ユウが窓を開ける。左袖の輪郭だけにモーションブラー。');
    for(const providerFamily of ['chatgpt','gemini']) for(const colorMode of ['color','monochrome']) {
      const settings={...input,scenario,providerFamily,colorMode};
      const source=m.readExperimentalSource(settings);
      const prepared=await m.prepareExperimentalManga(settings,async()=>JSON.stringify({
        count:4,layout:'two_columns',reason:'source frames',
        panels:source.panels.map(p=>({sourcePanel:p.id,kind:'anchor',action:p.text,dialogueIds:p.dialogueIds,breakout:null,visualEffects:[]})),
      }));
      const web=m.buildExperimentalWebCopy(prepared.prompt).join('');
      assert.match(web.slice(0,1400),/格子状のコマ割りは禁止.*斜めの境界.*段をまたぐ大コマ.*差し込み/);
      assert.match(web.slice(0,1400),/左右・前後.*アオリ・フカン.*広角・望遠.*ダッチアングル.*モーションブラー.*枠越え/s);
      assert.ok(web.includes(camera));
      assert.ok(web.includes('左袖の輪郭だけにモーションブラー'));
      assert.match(web,/PAGE DOMINANT FIGURE F1/);
      assert.equal((web.match(/^\[PAGE FRAME P\d+/gm)||[]).length,4);
    }
  });

  test('multiple bleed edges share the compiler contract without losing edge ownership',()=>{
    const withBleed={...composition,bleed:[...composition.bleed,{panel:4,edges:['left','bottom']}]};
    const instructions=c.pageCompositionRendering({composition:withBleed});
    assert.match(instructions,/FULL BLEED P1:.*right.*bottom/);
    assert.match(instructions,/FULL BLEED P4:.*left.*bottom/);
    assert.equal(instructions.split('Footer credits may overlay artwork').length-1,1);
    assert.ok(instructions.includes(composition.reason));
  });

  test('open and curved borders retain scene ownership and two foregrounds through color and ink prompts',()=>{
    const expressive=structuredClone(composition);
    expressive.frames[0].borders={left:'curved'};
    expressive.frames[2].borders={bottom:'open'};
    expressive.heroPanels.push(3);
    expressive.foregrounds.push({panel:3,character:'ミオ',over:[4],placement:'左中段から最後のコマへ、ユウの前景の奥にミオの肩を連続させる。'});
    const direction='主要な輪郭は荒い筆インク、ハッチングは目と接点の周囲に絞り、動く部分の後ろを紙白で抜く。';
    const scenario=scenarioFor(expressive);
    const normalized=c.readPageComposition(scenario,4);
    assert.deepEqual(normalized,expressive);
    const compiled={layout:'free',count:4,composition:normalized};
    assert.doesNotMatch(c.scenarioPageCompositionInstruction('experimental-manga'),/foregroundsは主焦点の一人だけ/);
    assert.doesNotMatch(c.pageCompositionRendering(compiled),/one dominant character\/action/);
    assert.match(c.pageCompositionRendering(compiled),/CURVED BORDER P1: left/);
    assert.match(c.pageCompositionRendering(compiled),/OPEN BORDER P3: bottom/);
    const review={observedFrames:[{edgeEvidence:'隣の場面と区切る左辺が見える。'}, {}, {edgeEvidence:'下の場面と輪郭の境界を読める。'}],
      compositionChecks:[{id:'border:P1:left',status:'pass',appearance:'curved',observed:'左側の実線が肩に沿って弧を描く。'},
        {id:'border:P3:bottom',status:'pass',appearance:'ruled',observed:'下のコマと分ける黒い直線が見える。'}]};
    const borderStatus=()=>c.inspectCompositionChecks(review,compiled).checks.filter(check=>check.id.startsWith('border:')).map(check=>check.status);
    assert.deepEqual(borderStatus(),['pass','uncertain']);
    Object.assign(review.compositionChecks[1],{appearance:'open',observed:'下辺の線がなく、袖の輪郭と紙白で二場面を読み分けられる。'});
    assert.deepEqual(borderStatus(),['pass','pass']);
    delete review.compositionChecks[1].appearance;
    review.compositionChecks[1].observed='appearance=open。下辺の実線がなく白い溝で二つの場面が分かれる。';
    assert.deepEqual(borderStatus(),['pass','pass']);
    for (const colorMode of ['color','monochrome']) {
      const source=m.readExperimentalSource({...input,scenario,colorMode,userDirection:direction});
      const plan=c.applyPageComposition({...compiled,panels:source.panels.map(p=>({sourcePanel:p.id,kind:'anchor',action:p.text,camera:p.camera,dialogueIds:p.dialogueIds,breakout:null,visualEffects:[]}))},source);
      for (const imageReferenceCount of [0,1]) {
        const prompt=m.buildExperimentalImagePrompt(plan,source,{colorMode,providerFamily:'chatgpt',imageReferenceCount});
        assert.ok(prompt.includes(direction));
        assert.match(prompt,/PAGE DOMINANT FIGURE F2.*ミオ/);
        assert.match(prompt,/CURVED BORDER P1: left/);
        assert.match(prompt,/OPEN BORDER P3: bottom/);
        assert.match(prompt,/ACTION STAGING/);
      }
    }
    const invalid=structuredClone(expressive);
    invalid.frames[0].borders.right='curved';
    assert.throws(()=>c.readPageComposition(scenarioFor(invalid),4),/タチキリ/);
    invalid.frames[0].borders={top:'unknown'};
    assert.throws(()=>c.readPageComposition(scenarioFor(invalid),4),/borders/);
    invalid.frames[0].borders={};
    invalid.foregrounds.push(invalid.foregrounds[0]);
    assert.throws(()=>c.readPageComposition(scenarioFor(invalid),4),/重複/);
  });

  test('a lens rush projects one foreground into the named receiving scene in both color modes',()=>{
    const dynamic=input.scenario.replace('床から見上げる全身','床すれすれから超広角で見上げ、手前の拳から奥の顔までを強く短縮する。')
      .replace('ユウが窓を開ける。','ユウが前方へ踏み込む。拳を突き出し、窓が大きく開く。');
    const compile=(scenario,colorMode,references)=>{
      const source=m.readExperimentalSource({...input,scenario,colorMode});
      const plan=c.applyPageComposition({count:4,layout:'free',panels:source.panels.map(p=>({sourcePanel:p.id,kind:'anchor',action:p.text,camera:p.camera,dialogueIds:p.dialogueIds,breakout:null,visualEffects:[]}))},source);
      return m.buildExperimentalImagePrompt(plan,source,{colorMode,providerFamily:'chatgpt',imageReferenceCount:references});
    };
    for(const mode of ['color','monochrome'])for(const refs of [0,1]){
      const prompt=compile(dynamic,mode,refs);
      const peak=prompt.match(/^ACTION CLIMAX P1:.*$/m)?.[0] || '';
      assert.match(peak,/重心/);
      assert.match(peak,/流線の束/);
      assert.match(peak,/描き文字/);
      assert.match(prompt,/P1 → P2/);
      assert.match(peak,/動く輪郭には紙白を残す/);
      const namedCrossing={...composition,foregrounds:[],breakouts:[{panel:1,part:'ユウの右腕',into:2}]};
      const crossingStory=dynamic.replace(/^PageComposition: .*$/m,'PageComposition: '+JSON.stringify(namedCrossing));
      assert.match(compile(crossingStory,mode,refs),/^ACTION CLIMAX P1:.*指定部位の輪郭は鮮明に保ち/m);
      const scoped=compile(crossingStory.replace('拳を突き出し、窓が大きく開く。',
        '拳を突き出し、窓が大きく開く。モーションブラーは右袖口の縁だけに限定され、顔と指先は鮮明に保つ。'),mode,refs);
      const scopedPeak=scoped.match(/^ACTION CLIMAX P1:.*$/m)?.[0]||'';
      assert.match(scopedPeak,/P1 → P2/);
      assert.match(scopedPeak,/指定した箇所は、輪郭線と色を動く方向へ短くにじませる。範囲の外は鮮明/);
      assert.match(scopedPeak,/流線と輪郭自体の局所ブラーを描き分ける/);
      assert.doesNotMatch(scopedPeak,/指定部位の輪郭は鮮明に保ち|動く輪郭には紙白を残す/);
      assert.match(scoped,/右袖口の縁だけに限定され、顔と指先は鮮明/);
      assert.doesNotMatch(compile(input.scenario,mode,refs),/ACTION CLIMAX/);
      const gentle=dynamic.replace('ユウが前方へ踏み込む。拳を突き出し、窓が大きく開く。','ユウはまだ大きく踏み込まない。つま先をそっと床に触れさせる。');
      assert.doesNotMatch(compile(gentle,mode,refs),/ACTION CLIMAX/);
      assert.match(compile(gentle.replace('そっと床に触れさせる','床に触れさせた後、前へ跳ぶ'),mode,refs),/ACTION CLIMAX P1:/);
      assert.match(compile(gentle.replace('そっと床に触れさせる','離れた足場へ跳ぶはずだ'),mode,refs),/ACTION CLIMAX P1:/);
      const silent=compile(dynamic.replace('拳を突き出し','擬音・速度線は使わない。拳を突き出し'),mode,refs);
      const silentPeak=silent.match(/^ACTION CLIMAX P1:.*$/m)?.[0] || '';
      assert.match(silentPeak,/重心/);
      assert.doesNotMatch(silentPeak,/流線の束|描き文字/);
      const quietEnd=dynamic.replace('ミオが窓辺を調べる。','ミオが窓辺を調べる。無音。速度線なし。');
      assert.match(compile(quietEnd,mode,refs),/^ACTION CLIMAX P1:.*流線の束.*描き文字/m);
    }
  });

  test('independently observed facing curves explain a shared bounding strip but not an ambiguous overlap',()=>{
    const upper={panel:1,bounds:[0,.284,1,.532],edgeEvidence:'中央の走行場面。下辺は中央が上がる弧状の黒枠。'};
    const lower={panel:2,bounds:[0,.782,1,.218],edgeEvidence:'手渡し場面。上辺は中央が高い弧状の黒枠で、下辺は直線の黒枠。'};
    const order=(a,b)=>m.orderObservedFrames([a,b],2,{structured:true}).map(f=>f.panel);
    assert.deepEqual(order(upper,lower),[1,2]);
    assert.throws(()=>order(upper,{...lower,edgeEvidence:'上辺は直線の黒枠。下辺に弧状の線がある。'}));
    assert.throws(()=>order(upper,{...lower,bounds:[0,.64,1,.36]}));
    assert.throws(()=>order(upper,{...lower,edgeEvidence:'上辺の曲線は確認できない。'}));
  });

  test('a separately observed open edge can share a narrow measured strip with closed slanted panels',()=>{
    const right={panel:1,bounds:[.438,.095,.535,.27],corners:[[.11,0],[1,0],[1,.89],[0,1]],edgeEvidence:'右上の枠。下辺もわずかに傾く黒い枠線が見える。'};
    const left={panel:2,bounds:[.028,.095,.452,.291],corners:[[0,0],[1,.082],[.879,1],[0,.996]],edgeEvidence:'四辺の黒線と白い溝で場面が区切られている。'};
    const open={panel:3,bounds:[.018,.336,.962,.647],edgeEvidence:'上辺に罫線はなく、白地と絵の切替で上段から分かれる。'};
    const inset={panel:4,bounds:[.548,.744,.426,.227],insetOf:3,edgeEvidence:'大コマの右下に四辺のある独立した小枠。'};
    const order=(first,second,third)=>m.orderObservedFrames([first,second,third,inset],4,{structured:true}).map(f=>f.panel);
    assert.deepEqual(order(right,left,open),[1,2,3,4]);
    const plan={composition:{heroPanels:[],foregrounds:[],breakouts:[],bleed:[],frames:[{},{},{borders:{top:'open'}},{}]}};
    const check={id:'border:P3:top',status:'pass',observed:'P3上辺は罫線で閉じず、白い余白と絵の切替で上段のコマから分かれている。'};
    const checkBorder=(frame,observation)=>c.inspectCompositionChecks({observedFrames:[right,left,frame,inset],compositionChecks:[observation]},plan).checks[0].status;
    assert.equal(checkBorder(open,check),'pass');
    assert.equal(checkBorder(open,{...check,appearance:'uncertain'}),'uncertain');
    assert.equal(checkBorder(open,{...check,observed:'P3上辺は枠線で閉じており、白い余白で上段から分かれる。'}),'uncertain');
    assert.equal(checkBorder({...open,edgeEvidence:'上辺には黒い枠線が見える。'},check),'uncertain');
    assert.throws(()=>order(right,left,{...open,edgeEvidence:'上辺に罫線はなく、どちらの場面かは不明。'}));
    assert.throws(()=>order(right,left,{...open,edgeEvidence:'上辺に黒枠、左辺に罫線はなく、白地と絵の切替で分かれる。'}));
    assert.throws(()=>order({...right,edgeEvidence:'背景に斜線がある。'},left,open));
    assert.throws(()=>order(right,left,{...open,bounds:[.018,.25,.962,.733]}));
    assert.throws(()=>c.orderPageFrames([right,left,open].map(({bounds:[x,y,w,h],corners,edgeEvidence})=>({x,y,w,h,corners,edgeEvidence})),{observed:false}));
  });

  test('free geometry rejects overlapping frames and ambiguous reading order without restricting to a catalog',()=>{
    assert.deepEqual(c.assertGeneratedPageComposition(input.scenario,4),composition);
    const overlap=structuredClone(composition);overlap.frames[1].w=.6;
    assert.throws(()=>c.readPageComposition(scenarioFor(overlap),4),/重な/);
    const reversed=structuredClone(composition);[reversed.frames[0],reversed.frames[1]]=[reversed.frames[1],reversed.frames[0]];
    assert.throws(()=>c.readPageComposition(scenarioFor(reversed),4),/読順/);
    const impossible=structuredClone(composition);impossible.foregrounds[0].over=[1,7];
    assert.throws(()=>c.readPageComposition(scenarioFor(impossible),4),/前景/);
  });

  const flexibleComposition = {
    ...composition,
    reason: '斜めの境界で開く窓の動きをつなぎ、大コマの中の小コマで鍵に気付く。',
    frames: [
      {x:.42,y:0,w:.58,h:.38,corners:[[.21,0],[1,0],[1,1],[0,1]]},
      {x:0,y:0,w:.5418,h:.38,corners:[[0,0],[1,0],[.42/.5418,1],[0,1]]},
      {x:0,y:.38,w:1,h:.62},
      {x:.68,y:.68,w:.26,h:.23,insetOf:3},
    ],
    heroPanels:[3],
    foregrounds:[],
    breakouts:[{panel:1,part:'ユウの右腕と手',into:2}],
    bleed:[],
  };

  test('Gemini places the authored shots and required crossing before supporting production rules',async()=>{
    const low='床すれすれの右前方から見上げる広角、時計回り18度のダッチアングル';
    const high='人物の左後方から、頭より高い位置で俯瞰、望遠100mm';
    const scenario=scenarioFor(flexibleComposition)
      .replace('床から見上げる全身',low)
      .replace('斜め上から俯瞰',high)
      .replace('ユウが窓を開ける。','ユウが窓を開ける。右腕が左へ動く。袖口だけにモーションブラーを使う。');
    const authored={...input,scenario};
    const source=m.readExperimentalSource(authored);
    const result=await m.prepareExperimentalManga(authored,async()=>JSON.stringify({count:4,layout:'two_columns',
      reason:'preserve source',panels:source.panels.map(p=>({sourcePanel:p.id,kind:'anchor',
        action:p.text.match(/^状況: (.*)$/m)[1],dialogueIds:p.dialogueIds,breakout:null,visualEffects:[]}))}));
    for(const colorMode of ['color','monochrome']) {
      const options={colorMode,providerFamily:'gemini',hasCharacterReferences:false,geminiVisualDirection:true};
      const prompt=m.buildExperimentalImagePrompt(result.plan,result.source,options);
      const sketch=prompt.indexOf('下描き（非印字）');
      const frames=prompt.indexOf('[PAGE FRAME P1 ');
      assert.ok(sketch>=0&&sketch<frames&&frames<prompt.indexOf('[TEXT-ONLY CAST]'));
      assert.match(prompt.slice(sketch,frames),/指定枠越え P1\.left → P2\.right: ユウの右腕と手.*白溝を輪郭の背後で隠し/);
      assert.equal(prompt.split('[PAGE FRAME P1 ').length,2);
      const frameOne=prompt.slice(frames,prompt.indexOf('[END PAGE FRAME P1]'));
      assert.ok(frameOne.includes(low));
      assert.match(frameOne,/顎\/道具下面.*近遠の尺度差.*ロール/);
      const frameTwo=prompt.slice(prompt.indexOf('[PAGE FRAME P2 '),prompt.indexOf('[END PAGE FRAME P2]'));
      assert.ok(frameTwo.includes(high));
      assert.match(frameTwo,/頭\/肩の上面.*後方.*遠い撮影位置\+長焦点で奥行圧縮/);
      assert.match(prompt,/方向ブラー（P1のみ）/);
      const openAI={...options,providerFamily:'chatgpt'};
      assert.equal(m.buildExperimentalImagePrompt(result.plan,result.source,openAI),
        m.buildExperimentalImagePrompt(result.plan,result.source,{...openAI,geminiVisualDirection:false}));
    }
  });

  test('a dominant body determines the receiving inset border in both prompt tiers',async()=>{
    const planned={...flexibleComposition,breakouts:[],foregrounds:[
      {panel:3,character:'ミオ',over:[4],placement:'ミオの大きな半身から腰を差し込みの左端へ重ね、右の窓辺を空ける。'},
    ]};
    const authored={...input,scenario:scenarioFor(planned)};
    const source=m.readExperimentalSource(authored);
    const result=await m.prepareExperimentalManga(authored,async(_prompt,_signal,options)=>{
      assert.equal(options.responseFormat,'json_object');
      return JSON.stringify({count:4,layout:'two_columns',reason:'preserve source',
        panels:source.panels.map(p=>({sourcePanel:p.id,kind:'anchor',
          action:p.text,dialogueIds:p.dialogueIds,breakout:null,visualEffects:[]}))});
    });
    for(const providerFamily of ['chatgpt','gemini']){
      const prompt=m.buildExperimentalImagePrompt(result.plan,result.source,{providerFamily,colorMode:'color'});
      assert.match(prompt,/PAGE FIGURE OVER INSET P4: P3.*指定部位の輪郭.*差し込みの内側.*枠線/);
      assert.match(prompt,/INSET P4 within P3/);
    }
  });

  test('grounded evidence of a completely absent designated breakout reaches repair',()=>{
    const frames=[{x:0,y:0,w:1,h:.5},{x:0,y:.5,w:1,h:.5}];
    const plan={count:2,composition:{layout:'free',frames,heroPanels:[],foregrounds:[],bleed:[],
      breakouts:[{panel:1,into:2,part:'ユウの右腕',timing:'separate_moment'}]}};
    const observation={id:'breakout:P1',status:'fail',materialImpact:'minor_variation',impactReason:'各コマの動作はそれぞれ読める。',
      observed:'P1下端からP2上端へのユウの右腕の枠越えが描かれず、右腕はP1枠線内に収まって境界線が完全に閉じている。'};
    const review={observedCount:2,corrections:[],observedFrames:frames.map((f,i)=>({
      panel:i+1,bounds:[f.x,f.y,f.w,f.h],edgeEvidence:'黒い枠線の角と白い溝が見える。',
    })),compositionChecks:[observation],evidence:[
      {panel:1,breakout:'右袖と手は元のコマに収まる。',anatomy:'肩から肘と右手へ一続きに見える。'},
      {panel:2,breakout:'上側の斜め境界は途切れない。',anatomy:'このコマに前景の腕は見えない。'},
    ]};
    assert.equal(c.inspectCompositionChecks(review,plan).checks[0].materialImpact,'material');
    const repairs=m.experimentalRepairIssues(review,plan);
    assert.equal(repairs.length,1);
    assert.match(repairs[0].correction,/右腕を同じ身体のままP2へ接続/);
    const reportedMomentum={...review,compositionChecks:[{...observation,status:'pass',
      observed:'迫り出す右腕の勢いがコマ割りを超越するほどの迫力で次コマへ視線を誘導する。'}]};
    assert.equal(c.inspectCompositionChecks(reportedMomentum,plan).checks[0].status,'uncertain');
    const shifted={...review,compositionChecks:[{...observation,
      observed:'指定の上辺には枠越えが見られないが、右腕は別の共有辺を一つの輪郭のまま越えている。'}]};
    assert.equal(c.inspectCompositionChecks(shifted,plan).checks[0].materialImpact,'minor_variation');
    assert.deepEqual(m.experimentalRepairIssues(shifted,plan),[]);
  });

  test('confirmed named crossing loss survives unusable whole-page polygon coordinates',()=>{
    const plan={count:2,composition:{breakouts:[{panel:1,into:2,part:'ユウの右腕'}]}};
    const raw={complete:true,observedCount:2,pageContent:{kind:'comic'},observedFrames:[
      {panel:1,edgeEvidence:'中段の大ゴマの下端は斜めに伸びる。'},
      {panel:2,edgeEvidence:'右下の小ゴマの上辺は斜めに走る。'},
    ], evidence:[
      {panel:1,anatomy:'右腕は肩と肘から手のひらまで一続き。',breakout:'右腕はコマ内に留まり、P2への越境表現は行われていないが、紙が枠線をまたいでいる。'},
      {panel:2,story:'ユウが宿題を拾い上げる別時点が描かれる。'},
    ],compositionChecks:[{id:'breakout:P1',status:'fail',materialImpact:'minor_variation',
      observed:'ユウの右腕によるP1からP2への枠越えは行われておらず、腕はP1枠内に収まっている（プリント用紙のみ下枠を一部越境）。'}]};
    const review={inspectionKind:'whole-page-geometry',status:'unverified',complete:false,observedFrames:[],unboundObservations:raw};
    const issues=m.experimentalRepairIssues(review,plan);
    assert.equal(issues.length,1);
    assert.match(issues[0].correction,/右腕を.*P2内まで一続き/);
    assert.equal(review.status,'unverified');
    const direct=structuredClone(review);
    direct.unboundObservations.compositionChecks[0].observed='P2への越境が必要だが、右腕は枠線内に完全に収まっており枠線を越えていない。';
    direct.unboundObservations.evidence[0].breakout='ユウの右腕はコマ下辺の枠線を越えず、コマ内部に収まっている。';
    assert.equal(m.experimentalRepairIssues(direct,plan).length,1);
    direct.unboundObservations.compositionChecks[0].observed='指定の腕はP1枠線と白溝によって完全に遮断され、枠内に留まってP2へ届かない。';
    direct.unboundObservations.evidence[0].breakout='元コマの枠線内で右手が収まっており、下部境界線を越えていない。';
    assert.equal(m.experimentalRepairIssues(direct,plan).length,1);
    direct.unboundObservations.compositionChecks[0].observed='ユウの右腕は下枠線の手前で止まっており、P2へ突き抜ける枠越え（ブレイクアウト）は描かれておらず枠線が完全に閉じている。';
    direct.unboundObservations.evidence[0].breakout='右腕はP1枠線内に留まり、白溝を越えてP2へ越境していない。';
    assert.equal(m.experimentalRepairIssues(direct,plan).length,1);
    direct.unboundObservations.compositionChecks[0].observed='ユウの右腕はP1の枠線内に留まっており、下辺を越えてP2へ侵入するコマ越え（ブレイクアウト）は描かれていない。枠線は途切れず引かれている。';
    direct.unboundObservations.evidence[0].breakout='ユウの右腕はP2へ越境せず、コマ枠線の内側に完全に収まっている。';
    assert.equal(m.experimentalRepairIssues(direct,plan).length,1);
    direct.unboundObservations.compositionChecks[0].observed='P2へ越える指示だったが、P1の枠線は途切れず完全に閉じており、右腕もP1の枠内に収まっている。';
    assert.deepEqual(m.experimentalRepairIssues(direct,plan),[]);
    const shifted=structuredClone(review);
    shifted.unboundObservations.evidence[0].breakout='腕が一続きで、別の共有辺を越えている。';
    assert.deepEqual(m.experimentalRepairIssues(shifted,plan),[]);
    const ambiguous=structuredClone(review);
    ambiguous.unboundObservations.observedFrames[1].panel=1;
    assert.deepEqual(m.experimentalRepairIssues(ambiguous,plan),[]);
  });

  test('independent split frames warrant one layout repair without accepting approximate polygons', () => {
    const plan={count:2,composition:{breakouts:[]}};
    const raw={complete:true,observedCount:3,pageContent:{kind:'comic'},
      observedFrames:[{panel:1,bounds:[.01,.04,.98,.48],edgeEvidence:'上段の四辺と白溝が見える。'},
        {panel:2,bounds:[.51,.49,.46,.19],edgeEvidence:'右下上段。上下左右の黒い線で独立。'},
        {panel:3,bounds:[.52,.7,.46,.28],edgeEvidence:'右下下段。四辺の黒い罫で独立。'}],
      evidence:[{panel:1},{panel:2},{panel:3}],
      corrections:[{type:'panel_layout',panel:2,materialImpact:'material',observed:'右下が2つの独立した枠線で分割されている。'}]};
    const review={inspectionKind:'whole-page-geometry',status:'unverified',observedFrames:[],unboundObservations:raw};
    const repairs=m.experimentalRepairIssues(review,plan);
    assert.deepEqual(repairs.map(issue=>issue.subject),['physical panel count']);
    assert.match(repairs[0].correction,/P2は一つの枠に戻し/);
    const ambiguous=structuredClone(review);
    ambiguous.unboundObservations.observedFrames[2].bounds[1]=.58;
    assert.deepEqual(m.experimentalRepairIssues(ambiguous,plan),[]);
    const rounded=structuredClone(review);
    rounded.unboundObservations.corrections[0].observed='右下領域が上下2つの独立した劇画コマに分割され、ページ全体で3コマになっている。';
    rounded.unboundObservations.observedFrames[1].edgeEvidence='右下の上下2分割された上側の枠。';
    rounded.unboundObservations.observedFrames[2].edgeEvidence='右下の上下2分割された下側の枠。';
    rounded.unboundObservations.observedFrames[2].bounds[1]=.674;
    assert.equal(m.experimentalRepairIssues(rounded,plan).length,1);
    rounded.unboundObservations.observedFrames[2].edgeEvidence='下の方は斜めに重なるかもしれない。';
    assert.deepEqual(m.experimentalRepairIssues(rounded,plan),[]);
  });

  test('required local blur rejects speed lines alone and repairs only the named contour', () => {
    const plan={count:2,panels:[{action:'モーションブラーは右袖口の縁だけに限定する。'},{action:'モーションブラーは入れない。'}],
      composition:{layout:'free',frames:[{x:0,y:0,w:1,h:.48},{x:0,y:.52,w:1,h:.48}],breakouts:[],heroPanels:[],bleed:[]}};
    const [check]=c.requiredMotionBlurChecks(plan);
    assert.equal(check.id,'motion-blur:P1');
    assert.equal(c.requiredMotionBlurChecks({panels:[plan.panels[1]]}).length,0);
    const mixedScope={panels:[{action:'背景にモーションブラーを入れない。袖口にモーションブラーを加える。'}]};
    assert.equal(c.requiredMotionBlurChecks(mixedScope)[0].authored,'袖口にモーションブラーを加える。');
    const review={observedCount:2,corrections:[],observedFrames:plan.composition.frames.map(({x,y,w,h},i)=>({panel:i+1,bounds:[x,y,w,h],edgeEvidence:'黒い枠線が四方に連続して見える。'})),
      compositionChecks:[{id:check.id,status:'pass',observed:'右袖口に変化はなく、背後の速度線だけがある。'}]};
    assert.equal(c.inspectCompositionChecks(review,plan).status,'uncertain');
    review.compositionChecks[0]={id:check.id,status:'fail',observed:'右袖口は単線で鮮明。背景の速度線のみ。',materialImpact:'material',impactReason:'動く袖口の方向を示す残像が見えない。'};
    const issues=m.experimentalRepairIssues(review,plan);
    assert.deepEqual(issues.map(issue=>issue.subject),[check.id]);
    assert.match(issues[0].correction,/対象の縁だけ/);
    const repair=buildImageQualityRepairPrompt({originalPrompt:'元のコマと台詞',issues,mode:'experimental-manga',panelCount:2,sourceMode:'source-image'});
    assert.match(repair,/LOCAL MOTION BLUR.*Keep its pose, location/);
    assert.doesNotMatch(repair,/WHOLE CONNECTED FIGURE FIRST/);
    review.compositionChecks[0]={id:check.id,status:'fail',observed:'右袖口の輪郭には局所的なモーションブラーのにじみはなく、通常のスピード線と鮮明なインク線で描かれている。',materialImpact:'minor_variation'};
    assert.deepEqual(m.experimentalRepairIssues(review,plan).map(issue=>issue.subject),[check.id]);
    review.compositionChecks[0].observed='右袖口には効果線（スピード線）が描かれているが、袖口の輪郭自体をにじませる局所的なモーションブラーは見られない。';
    assert.deepEqual(m.experimentalRepairIssues(review,plan).map(issue=>issue.subject),[check.id]);
    review.compositionChecks[0].observed='右袖口から墨の流れが弱く伸びる。指先は鮮明。';
    assert.deepEqual(m.experimentalRepairIssues(review,plan),[]);
    review.compositionChecks[0]={id:check.id,status:'pass',observed:'右袖口の墨が斜め後方へ短くにじみ、指先と顔の線はくっきり見える。'};
    assert.equal(c.inspectCompositionChecks(review,plan).status,'pass');
  });

  test('an authored source-beat blur survives condensed staging and respects a final edit', () => {
    const prepared={plan:{count:1,panels:[{}]},source:{panels:[{}]}};
    const prompt=`Source beat 1 (facts only, not a panel layout):
状況: モーションブラーは右袖口の縁だけに限定される。王冠と文字は鮮明に保つ。
[PAGE FRAME P1 | FULL WIDTH]
Camera: 床すれすれ; Style: NORMAL; Action: 顔が分かる姿勢で走る。
Dialogue: SILENT
[END PAGE FRAME P1]`;
    const original=resolveFinalPromptReviewContract(prepared,prompt).plan;
    assert.deepEqual(c.requiredMotionBlurChecks(original).map(check=>check.id),['motion-blur:P1']);
    const edited=resolveFinalPromptReviewContract(prepared,prompt.replace('姿勢で走る。','姿勢で走る。モーションブラーは入れない。')).plan;
    assert.deepEqual(c.requiredMotionBlurChecks(edited),[]);
  });

  test('only a confirmed extra frame can trigger page layout repair',()=>{
    const plan={count:2,panels:[{},{}]};
    const reported=[0,.36,.72].map((y,index)=>({panel:index+1,bounds:[0,y,1,.27],edgeEvidence:"上下の罫線で独立した場面の枠を確認"}));
    const valid=m.validateExperimentalReview({inspectionKind:'whole-page-geometry',complete:true,observedFrames:reported},plan);
    assert.equal(m.experimentalRepairIssues(valid,plan)[0]?.subject,'physical panel count');
    const ambiguous=m.validateExperimentalReview({inspectionKind:'whole-page-geometry',complete:true,observedFrames:[reported[0],reported[0],reported[2]]},plan);
    assert.deepEqual(m.experimentalRepairIssues(ambiguous,plan),[]);
  });

  test('a fully missed named body crossing reaches repair while a natural inset overlap does not',()=>{
    const frames=[
      {x:.52,y:0,w:.48,h:.4},
      {x:0,y:0,w:.48,h:.4},
      {x:0,y:.43,w:1,h:.57},
      {x:.6,y:.55,w:.34,h:.34,insetOf:3},
    ];
    const composition={layout:'free',frames,heroPanels:[3],breakouts:[],bleed:[],
      foregrounds:[{panel:3,character:'ミオ',over:[4],placement:'踏み出した太ももと膝を差し込みの枠に重ねる。'}]};
    const plan={count:4,composition};
    const review={observedCount:4,corrections:[],observedFrames:frames.map((f,i)=>({
      panel:i+1,bounds:[f.x,f.y,f.w,f.h],insetOf:f.insetOf||null,edgeEvidence:'黒い枠線の角と白い溝が見える。',
    })),compositionChecks:[{
      id:'foreground:P3',status:'fail',observed:'踏み出した人物の脚と差し込みの枠との間に隙間が見える。',
      materialImpact:'minor_variation',impactReason:'枠越えはないが両方の場面は読める。',
    }],evidence:[
      {panel:3,breakout:'人物は差し込み枠の手前で止まり、両者の間に隙間がある。',anatomy:'腰から膝まで一人の身体としてつながる。'},
      {panel:4,breakout:'差し込み枠線は途切れず続いている。',anatomy:'差し込みには身体の一部も描かれていない。'},
    ]};
    const issues=m.experimentalRepairIssues(review,plan);
    assert.equal(issues.length,1);
    assert.equal(issues[0].receivingInset,4);
    const retained=structuredClone(review);
    retained.evidence[0].breakout='人物の肩と胴はP3内に留まり、P4左辺の白縁は連続して見える。';
    retained.evidence[1].breakout='P3の人物がこの枠へ連続して入る様子はなく、枠左辺も手前の身体に隠れず全体が見える。';
    assert.equal(m.experimentalRepairIssues(retained,plan)[0]?.receivingInset,4);
    retained.evidence[1].breakout='左辺は肩で隠れ、枠線が両側に続いている。';
    assert.deepEqual(m.experimentalRepairIssues(retained,plan),[]);
    retained.evidence[0].breakout='身体はP4内に留まり、前のコマから続いている。';
    retained.evidence[1].breakout='小枠の左辺が隠れず全体が見える。';
    assert.deepEqual(m.experimentalRepairIssues(retained,plan),[]);
    assert.match(issues[0].correction,/姿勢と関節から先端までの輪郭を保ち、P4の受け側の一辺をその既存の指定部位の背後に寄せ/);
    const bothChecks=structuredClone(review);
    bothChecks.evidence[0].breakout='前脚は差し込み左枠まで届かず、その境界を越えていない。';
    bothChecks.evidence[1].breakout='左辺の枠線は上端から下端まで途切れず、前脚は内側へ続かない。';
    bothChecks.compositionChecks[0].materialImpact='material';
    bothChecks.compositionChecks.push({id:'inset:P4',status:'fail',observed:'差し込み自体は読めるが、左辺が前脚で遮られていない。',
      materialImpact:'material',impactReason:'前景の身体が差し込みに重ならず、見せ場の立体感が弱い。'});
    bothChecks.pageComposition='fail';
    bothChecks.corrections.push({type:'page_composition',panel:4,subject:'前脚',materialImpact:'material',
      observed:'前脚が差し込みまで届いていない。',expected:'連続した前脚が差し込みをまたぐ。',
      correction:'前脚を差し込みへ伸ばす。',impactReason:'本来の枠越えが描かれていない。'});
    assert.deepEqual(m.experimentalRepairIssues(bothChecks,plan).map(({subject,receivingInset})=>[subject,receivingInset]),[['foreground:P3',4]]);
    const shifted=structuredClone(review);
    shifted.evidence[0].breakout='太ももが指定より少し上の位置で受け側の枠へ自然に続く。';
    shifted.evidence[1].breakout='差し込みの枠線は太ももの両端で止まり、身体の後ろで隠れる。';
    assert.deepEqual(m.experimentalRepairIssues(shifted,plan),[]);
    const uncertain=structuredClone(review);
    uncertain.evidence[1].breakout='枠と身体の重なりを確認できない。';
    assert.deepEqual(m.experimentalRepairIssues(uncertain,plan),[]);
  });

  test('diagonal neighbors can share an edge and an inset is a separate beat through normal STEP3',async()=>{
    const authored={...input,scenario:scenarioFor(flexibleComposition).replace('ユウが窓を開ける。','ユウが窓を開ける。動いた袖口に斜めへ形の尾を添える。')};
    const source=m.readExperimentalSource(authored);
    const result=await m.prepareExperimentalManga(authored,async()=>JSON.stringify({count:4,layout:'two_columns',
      reason:'preserve approved composition',panels:source.panels.map(p=>({sourcePanel:p.id,kind:'anchor',
        action:p.text,dialogueIds:p.dialogueIds,breakout:null,visualEffects:[]}))}));
    assert.deepEqual(result.plan.composition.frames,flexibleComposition.frames);
    assert.deepEqual(result.plan.expectedDialogue,source.dialogue);
    assert.match(result.prompt,/SLANTED FRAME P1/);
    assert.match(result.prompt,/INSET P4 within P3/);
    assert.match(result.prompt,/P1\.left.*\[0\.5418,0\].*\[0\.42,0\.38\]/);
    const review=m.buildExperimentalReviewPrompt(result.plan,result.source);
    assert.match(review,/slant:P1/);
    assert.match(review,/inset:P4/);
    const textOnly=m.buildExperimentalImagePrompt(result.plan,result.source,
      {colorMode:'color',providerFamily:'chatgpt',imageReferenceCount:0});
    assert.match(textOnly,/P1\.left.*\[0\.5418,0\].*\[0\.42,0\.38\]/);
    assert.match(textOnly,/INSET P4 within P3/);
    for (const colorMode of ['color', 'monochrome']) {
      const prompt=m.buildExperimentalImagePrompt(result.plan,result.source,{colorMode,providerFamily:'chatgpt',imageReferenceCount:0});
      assert.match(prompt,/局所の動き（P1のみ）/);
      assert.match(prompt,/輪郭を投影した軌道/);
      assert.match(prompt,/撮影側・高さ・距離・レンズ・傾き・トリミングを保持/);
      assert.match(prompt,/静止コマでは省く/);
    }
  });

  test('an authored horizontal telephoto shot survives free-layout STEP3 only in the specified panel', async()=>{
    const scenario=scenarioFor(flexibleComposition).replace('[4コマ目]\n[Camera: 斜め上から俯瞰]', '[4コマ目]\n[Camera: 右後方から目線の高さで望遠撮影]');
    assert.throws(()=>m.readExperimentalSource({...input,scenario}),/アイレベルを使用できません/);
    assert.throws(()=>m.readExperimentalSource({...input,scenario,userDirection:'P3は目線高さの望遠。'}),/アイレベルを使用できません/);
    const authored={...input,scenario,userDirection:'P4は右後方から目線高さの望遠。'};
    const source=m.readExperimentalSource(authored);
    const result=await m.prepareExperimentalManga(authored,async()=>JSON.stringify({count:4,layout:'two_columns',
      reason:'preserve approved composition',panels:source.panels.map(p=>({sourcePanel:p.id,kind:'anchor',
        action:p.text,dialogueIds:p.dialogueIds,breakout:null,visualEffects:[]}))}));
    assert.match(result.prompt,/Camera: 右後方から目線の高さで望遠撮影/);
    assert.match(result.prompt,/INSET P4 within P3/);
  });

  test('whole-page QA binds measured diagonal panels and inset to their separate story beats',()=>{
    const plan={count:4,layout:'free',composition:flexibleComposition};
    const observedFrames=flexibleComposition.frames.map(({x,y,w,h,corners,insetOf},i)=>({
      panel:i+1,bounds:[x,y,w,h],corners:corners??null,insetOf:insetOf??null,
      edgeEvidence:'コマ枠の上下と隣の紙の溝が見える。',
    }));
    const assess=frames=>m.validateExperimentalReview({inspectionKind:'whole-page-geometry',complete:true,observedFrames:frames},plan);
    assert.deepEqual(assess([observedFrames[3],...observedFrames.slice(0,3)]).observedFrames,observedFrames);
    assert.equal(assess(observedFrames.map(f=>({...f,corners:null}))).observedCount,null);
    assert.equal(assess(observedFrames.map(f=>({...f,insetOf:null}))).observedCount,null);
    assert.equal(assess(observedFrames.map(f=>f.panel===4?{...f,insetOf:1}:f)).observedCount,null);
  });

  test('whole-page QA accepts minor rounding in observed diagonal frame extents',()=>{
    const plan={count:4,layout:'free',composition:flexibleComposition};
    const observedFrames=flexibleComposition.frames.map(({x,y,w,h,corners,insetOf},i)=>({
      panel:i+1,bounds:[x,y,w,h],corners:corners??null,insetOf:insetOf??null,
      edgeEvidence:'コマ枠の上下と隣の紙の溝が見える。',
    }));
    const adjust=(frames,limit)=>frames.map(frame=>frame.panel===2?{
      ...frame,corners:frame.corners.map(([x,y])=>[x===1?limit:x,y]),
    }:frame);
    const assess=frames=>m.validateExperimentalReview({inspectionKind:'whole-page-geometry',complete:true,observedFrames:frames},plan);
    const rounded=adjust(observedFrames,.993);
    assert.deepEqual(assess(rounded).observedFrames,rounded);
    assert.equal(assess(adjust(observedFrames,.95)).observedCount,null);
    const reportedSlant=[{id:'slant:P2',status:'pass',observed:'右辺がコマ枠の左下方向へ明瞭に傾いている。'}];
    const slantStatus=frames=>c.inspectCompositionChecks({observedFrames:frames,compositionChecks:reportedSlant},plan)
      .checks.find(check=>check.id==='slant:P2').status;
    assert.equal(slantStatus(rounded),'pass');
    assert.equal(slantStatus(adjust(observedFrames,.95)),'uncertain');
    const roundedPlan=structuredClone(flexibleComposition);
    roundedPlan.frames[1].corners[1][0]=.993;
    assert.throws(()=>c.readPageComposition(scenarioFor(roundedPlan),4),/凸四角形/);
  });

  test('Gemini binds a complete inset inventory without a flag, allowing only a slight overhang',async()=>{
    const evidenceLine='独立した黒い枠線と隣の場面を区切る白い溝が見える。';
    const bounds=[
      [.475,.129,.441,.251],[.084,.129,.38,.251],[.084,.392,.832,.364],
      [.726,.411,.210,.161],[.084,.761,.832,.206],
    ];
    const observedFrames=bounds.map((bounds,i)=>({panel:i+1,bounds,edgeEvidence:evidenceLine,insetOf:i===3?3:null}));
    const plan={
      count:5,layout:'free',panels:bounds.map((_,i)=>({sourcePanel:i+1,dialogueIds:[]})),
      expectedCast:[{panel:1,names:['蓮']}],
      composition:{frames:bounds.map(([x,y,w,h],i)=>({x,y,w:i===3?.16:w,h,...(i===3?{insetOf:3}:{})})),
        heroPanels:[3],breakouts:[],foregrounds:[],bleed:[]},
    };
    assert.throws(()=>m.orderObservedFrames(observedFrames,5,{structured:true}), /コマ境界/);
    const inspect=async (assessment,allowGeminiGeometry=true,observedReviewFrames) => m.reviewExperimentalImage({
      image:{mimeType:'image/png',base64Img:'test-only',observedReviewFrames},plan,prompt:'fixture',geminiReview:allowGeminiGeometry,
    },async(_prompt,_images,_signal,options)=>{
      if (allowGeminiGeometry) {
        const gaze = options.responseJsonSchema.properties.evidence.items.properties.physical_bodies.items.properties.gaze.properties;
        assert.deepEqual(gaze.target.required, ['description', 'position']);
        assert.deepEqual(gaze.target.properties.description.type, ['string', 'null']);
      } else assert.equal(options.responseJsonSchema, undefined);
      return {text:JSON.stringify(assessment)};
    },{
      inspect:async()=>({width:1000,height:1000}),crop:async()=>({dataUrl:'data:image/png;base64,mock'}),
    });
    const report={observedCount:5,observedFrames,evidence:bounds.map((_,i)=>({panel:i+1,text_regions:[]})),
      pageContent:{kind:'comic',category:'sequential_art',evidence:'観察できた5つの独立した漫画のコマ枠。'}};
    const usable=await inspect(report);
    assert.equal(usable.review.inspectionKind,'whole-page-assessment');
    assert.deepEqual(usable.review.observedFrames.map(frame=>frame.panel),[1,2,3,4,5]);
    assert.deepEqual(usable.review.observedFrames[3].bounds,bounds[3],'the reported inset is not moved');
    const recheck=await inspect(report,true,usable.review.observedFrames);
    assert.equal(recheck.requests,1);
    assert.equal(recheck.attachedImages,8,'intact page, five real panel crops, two footer crops');
    assert.equal(recheck.review.inspectionKind,'whole-page-assessment');
    const differentFrames=usable.review.observedFrames.map(frame=>frame.panel===4
      ?{...frame,bounds:[.48,.411,.21,.161]}:frame);
    const unbound=await inspect(report,true,differentFrames);
    assert.equal(unbound.review.inspectionKind,'whole-page-geometry');
    assert.match(unbound.review.issues.join(' '),/拡大範囲.*一致せず/);
    const {observedFrames:frames,observedCount,...assessment}=report;
    const nested={...assessment,root_geometry:{observedFrames:frames,observedCount,complete:true}};
    assert.equal((await inspect(nested)).review.observedCount,5);
    assert.equal((await inspect({...nested,observedCount:4})).review.status,'unverified');
    const reportedGaze={direction:'in_scene',eye_visibility:'visible',visibility_basis:'visible_eyes',
      eye_position:[.761,.189],eye_evidence:'眼鏡の奥の瞳が扉の留め金に向けられている。',
      target:'扉の留め金 [0.63, 0.22]'};
    const extraAbsent={name:'蓮',status:'ok',evidence:'画面外',instances:[],observed_count:0};
    const observed={...nested,evidence:nested.evidence.map(entry=>entry.panel===1
      ? {...entry,physical_bodies:[{id:'body_1',gaze:reportedGaze}],cast_instances:[extraAbsent]}
      : entry.panel===4?{...entry,physical_bodies:[],head_inventory:[],cast_instances:[extraAbsent]}:entry)};
    const observedReview=(await inspect(observed)).review;
    assert.deepEqual(observedReview.evidence[0].physical_bodies[0].gaze.target,{description:'扉の留め金',position:[.63,.22]});
    assert.deepEqual(observedReview.evidence[0].cast_instances,[extraAbsent],'an absent required person still needs review');
    assert.deepEqual(observedReview.evidence[3].cast_instances,[],'a named person claimed offscreen is not a body in an object-only frame');
    for(const assessment of [{...report,complete:false},{...report,evidence:report.evidence.slice(1)},
      {...report,observedFrames:observedFrames.map(frame=>frame.panel===4?{...frame,bounds:[.765,.411,.210,.161]}:frame)}]) {
      assert.equal((await inspect(assessment)).review.status,'unverified');
    }
    assert.equal((await inspect(report,false)).review.status,'unverified');
  });

  test('OpenAI rechecks the same structured page with observed panel crops in one assessment',async()=>{
    const plan={count:4,layout:'free',composition:flexibleComposition,
      panels:flexibleComposition.frames.map((_,index)=>({sourcePanel:index+1,dialogueIds:[]}))};
    const observedFrames=flexibleComposition.frames.map(({x,y,w,h,corners,insetOf},i)=>({
      panel:i+1,bounds:[x,y,w,h],corners:corners??null,insetOf:insetOf??null,
      edgeEvidence:'コマ枠の上下と隣の紙の溝が見える。',
    }));
    const assessment={observedCount:4,complete:true,observedFrames,
      evidence:observedFrames.map(({panel})=>({panel,text_regions:[]}))};
    let requests=0;
    const crops=[];
    const result=await m.reviewExperimentalImage({
      image:{mimeType:'image/png',base64Img:'test-only',observedReviewFrames:observedFrames,
        observedReviewIssues:[{type:'bubble_text',panel:2},{type:'art_style',panel:3}],
        observedReview:{evidence:[
          {panel:2,text_regions:[{region_kind:'speech_balloon',lettering_bounds:[.1,.2,.2,.3]},
            {region_kind:'speech_balloon',lettering_bounds:[.95,.2,.2,.2]}]},
          {panel:3,physical_bodies:[{head_bounds:[.45,.42,.2,.2]}]},
          {panel:4,text_regions:[{region_kind:'speech_balloon',lettering_bounds:[.2,.3,.2,.3]}]},
        ]},
      },plan,prompt:'fixture',useStructuredOutput:true,
    },async(prompt,images,_signal,options)=>{
      requests++;
      assert.match(prompt,/frames observed earlier on this exact image/);
      assert.match(prompt,/count the separate printed glyphs on the frame enlargement/);
      assert.match(prompt,/the body drawn in the receiving scene do not have to join/);
      assert.equal(images.length,9);
      assert.match(prompt,/Image 6 = physical P2, speech balloon close-up/);
      assert.match(prompt,/Image 7 = physical P3, face close-up/);
      assert.equal(options.responseFormat.json_schema.schema.properties.evidence.items.properties.text_regions.items.properties.lettering_bounds.maxItems,4);
      assert.equal(images[0],'data:image/png;base64,test-only');
      assert.equal(options.responseFormat.json_schema.name,'manga_review_structured_page');
      return {text:JSON.stringify(assessment)};
    },{inspect:async()=>({width:1200,height:1600}),crop:async(_original,region,encoding)=>{
      crops.push({region,encoding});
      return {dataUrl:'data:image/png;base64,mock'};
    }});
    assert.equal(requests,1);
    assert.equal(result.attachedImages,9);
    assert.deepEqual(crops.slice(0,6).map(({encoding})=>encoding),Array(6).fill({mimeType:'image/jpeg',quality:.95}));
    assert.deepEqual(crops.slice(6).map(({encoding})=>encoding),[undefined,undefined]);
  });

  test('invalid corners, accidental overlap and invalid inset parents are rejected',()=>{
    const read=change=>{
      const candidate=structuredClone(flexibleComposition);
      change(candidate.frames);
      return c.readPageComposition(scenarioFor(candidate),4);
    };
    assert.throws(()=>read(frames=>delete frames[3].insetOf),/重な/);
    assert.throws(()=>read(frames=>{frames[3].y=.1;}),/小コマ/);
    assert.throws(()=>read(frames=>{frames[3].insetOf=4;}),/小コマ/);
    assert.throws(()=>read(frames=>{frames[0].corners=[[0,0],[1,1],[1,0],[0,1]];}),/角|四角/);
  });

  test('a distinct later appearance of the page figure remains a local story actor',async()=>{
    const later={...input,scenario:input.scenario.replace('状況: ミオが窓辺を調べる。\nミオ「確認3」','状況: ユウが窓の鍵を指さす。\nユウ「確認3」')};
    const source=m.readExperimentalSource(later);
    const plan=c.applyPageComposition({count:4,layout:'free',reason:composition.reason,panels:source.panels.map(p=>({sourcePanel:p.id,kind:'anchor',camera:p.camera,action:p.text,dialogueIds:p.dialogueIds,breakout:null,visualEffects:[]}))},source);
    assert.deepEqual(m.validateExperimentalPlan(plan,source).expectedCast[2].names,['ユウ']);
  });

  test('cross-panel body ownership requires observed continuity and a grounded source identity',()=>{
    const plan={count:4,layout:'free',composition};
    const review={compositionChecks:[{id:'foreground:P1',status:'pass',observed:'右の胴から左の肩へ一つの輪郭が続き、枠線が背後で消える。'}],evidence:[
      {panel:1,physical_bodies:[{id:'a',features:['短い黒髪','縞模様の上着']}],cast_instances:[{name:'ユウ',status:'ok',instances:[{body_id:'a',matched_features:['短い黒髪','縞模様の上着']}]}]},
      {panel:2,physical_bodies:[{id:'part',features:['縞模様の上着','袖に白い縫い目']}],cast_instances:[],body_dispositions:[{body_id:'part',kind:'foreground',source_panel:1,source_body_id:'a',observed_features:['縞模様の上着','袖に白い縫い目'],evidence:'右の大きな身体の上着からこの袖へ輪郭が連続している。'}]},
    ]};
    assert.equal(c.observedForegroundBodies(review,plan,2).get('part')?.panel,1);
    const ungrounded=structuredClone(review);ungrounded.evidence[0].cast_instances[0].instances[0].matched_features=['作り話'];
    assert.equal(c.observedForegroundBodies(ungrounded,plan,2).size,0);
    const disconnected=structuredClone(review);disconnected.compositionChecks[0].status='fail';
    assert.equal(c.observedForegroundBodies(disconnected,plan,2).size,0);
    const shifted=structuredClone(review);
    Object.assign(shifted.compositionChecks[0],{status:'fail',materialImpact:'minor_variation',impactReason:'接続した肩と腕の越境位置がずれただけで人物と台詞は読める。'});
    const otherRecipient={...plan,composition:{...composition,foregrounds:composition.foregrounds.map(f=>({...f,over:[3,4]}))}};
    assert.equal(c.observedForegroundBodies(shifted,otherRecipient,2).get('part')?.panel,1,'observed continuous silhouette ownership survives a harmless receiving-frame shift');
    shifted.evidence[1].body_dispositions[0].evidence=null;
    assert.equal(c.observedForegroundBodies(shifted,otherRecipient,2).size,0,'a layout waiver cannot invent a connection');
    assert.equal(c.observedForegroundBodies(review,{...plan,composition:{...composition,foregrounds:[]}},2).size,0);
    const doubleClaim=structuredClone(review);doubleClaim.evidence[1].cast_instances=[{name:'ユウ',instances:[{body_id:'part'}]}];
    assert.equal(c.observedForegroundBodies(doubleClaim,plan,2).size,0,'one body cannot be both an incoming layer and an independent local actor');
  });
} finally {await server.close();}
