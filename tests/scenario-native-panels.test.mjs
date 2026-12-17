import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
let server, validation, provider, prompts, enhancement, staging, documentary, payoff, composition, layoutRepair, setFixtureResponse;
const mode = { scenarioMode: 'experimental-manga' };
const stackedPage = count => ({
  layout:'free',
  frames:[{x:.38,y:0,w:.62,h:1},...Array.from({length:count-1},(_,i)=>({x:0,y:i/(count-1),w:.38,h:1/(count-1)}))],
  reason:'右の全景を先に見てから左の小コマで札の順を読む。',
  heroPanels:[],breakouts:[],bleed:[],
  restraintReason:'札の扱いを一つずつ静かに説明するため、人物の枠越えは加えない。',
});
const panels = (count) => (count>=5&&count<=8?'PageComposition: '+JSON.stringify(stackedPage(count))+'\n':'')+Array.from({ length: count }, (_, i) => `[${i + 1}コマ目: 展開]
[EMOTION: NORMAL]
[Camera: 左上から俯瞰の中景]
状況: Aが札を動かす。
A「${i + 1}枚目です。」`).join('\n');
const args = { categories: [], castList: 'A', randomCategory: '札', inputMode: 'manual', manualTopic: '会館で札を揃える。', newsContext: '', targetDate: '2026-10-13', customLocation: '', customOutfit: '私服', punchlineType: 'Surreal', onProgress: () => {} };
before(async () => {
 server = await createServer({ appType: 'custom', logLevel: 'silent', plugins: [{ name: 'native-scenario-fixture', enforce: 'pre', resolveId(id, importer) { if (id === 'virtual:native-scenario-fixture' || (id === './ai-provider' && importer?.endsWith('/scenario-provider.js'))) return '\0native-scenario-fixture'; }, load(id) { if (id === '\0native-scenario-fixture') return 'let respond; export const setFixtureResponse = fn => { respond = fn; }; export const callAI = (...args) => respond(...args);'; } }], server: { middlewareMode: true } });
 validation = await server.ssrLoadModule('/src/lib/scenario-validation.js');
 provider = await server.ssrLoadModule('/src/lib/scenario-provider.js');
 prompts = await server.ssrLoadModule('/src/lib/prompts.js');
 enhancement = await server.ssrLoadModule('/src/lib/scenario-enhancement.js');
 staging = await server.ssrLoadModule('/src/lib/manual-staging.js');
 documentary = await server.ssrLoadModule('/src/lib/documentary-source-fidelity.js');
 payoff = await server.ssrLoadModule('/src/lib/scenario-payoff-quality.js');
 composition = await server.ssrLoadModule('/src/lib/manga-page-composition.js');
 layoutRepair = await server.ssrLoadModule('/src/lib/step2-layout-repair.js');
 ({ setFixtureResponse } = await server.ssrLoadModule('virtual:native-scenario-fixture'));
});
after(async () => server?.close());

test('STEP2 carries omitted page metadata from the accepted script and exposes explicit changes to validation', () => {
 const original = panels(5).replace('"bleed":[]', '"bleed":[{"panel":1,"edges":["right"]}]');
 const omission = original.replace(/,"bleed":\[\{[^}]+\}\]/u, '').replace('Aが札を動かす。','Aが札を掲げる。');
 const repaired = layoutRepair.inheritOmittedPageCompositionFields(original, omission);
 const originalLayout = composition.readPageComposition(original, 5);
 assert.ok(composition.samePageComposition(originalLayout, composition.readPageComposition(repaired, 5)));
 assert.equal(repaired.slice(repaired.indexOf('\n')), omission.slice(omission.indexOf('\n')));
 const changed = original.replace(/"bleed":\[\{[^}]+\}\]/u, '"bleed":[]');
 const changedLayout = composition.readPageComposition(layoutRepair.inheritOmittedPageCompositionFields(original, changed), 5);
 assert.equal(composition.samePageComposition(originalLayout, changedLayout), false);
 const invalid = omission.replace('"heroPanels":[]', '"heroPanels":null');
 assert.throws(() => composition.readPageComposition(layoutRepair.inheritOmittedPageCompositionFields(original, invalid), 5),
  { code: 'PAGE_COMPOSITION_CONTRACT' });
});

test('adaptive story design reaches generation, audit and repair with genre and panel boundaries intact', () => {
 for (const scenarioMode of ['four-panel', 'experimental-manga']) {
  for (const punchlineType of ['GagAuto', 'QuietAftermath', 'Surreal', 'Documentary']) {
   const topic = 'AとBが手紙を読む。最後は無言。成長や和解は追加しない。';
   const count = scenarioMode === 'four-panel' ? 4 : 6;
   const outputs = [
    prompts.getScenarioPrompt({ ...args, scenarioMode, punchlineType, manualTopic: topic }),
    payoff.buildScenarioPayoffReviewPrompt({ scenario: panels(count), scenarioMode, punchlineType, userTopic: topic }),
    payoff.buildScenarioPayoffRepairPrompt({ scenario: panels(count), scenarioMode, punchlineType, userTopic: topic, review: reviewFor(count) }),
   ];
   for (const output of outputs) {
    assert.ok(output.includes(topic), 'user intent survives all three stages');
    assert.match(output, /尺と題材に合わせた物語設計/);
    assert.match(output, /固定の位置や割合へ当てはめない/);
    if (punchlineType === 'Documentary') assert.match(output, /内面・決断・成長を事実として創作しない/);
    if (punchlineType === 'Surreal') assert.match(output, /通常の因果、合理的な動機、葛藤の解決、心理的成長を要求しない/);
    if (punchlineType === 'QuietAftermath') assert.match(output, /未解決の問い、静かな余韻も帰結/);
   }
   assert.match(outputs[1], /payoff_clarity\.material_failure=true/);
   assert.match(outputs[1], /構成項目の欠如、動機の明文化不足、静かな展開だけで不合格にしない/);
  }
 }
});
test('a quoted heading inside a direction or balloon is not a frame, but a repeated structural heading still fails', () => {
 const text=panels(4).replace('状況: Aが札を動かす。','状況: Aは「[1コマ目: 展開]」の札を動かす。\n[USER STAGING LOCK - ABSOLUTE]: [2コマ目: 資料] の目線を参考にする。');
 assert.deepEqual(validation.getScenarioPanelBlocks(text).map(panel=>panel.num),[1,2,3,4]);
 assert.equal(validation.assertScenarioPanelStructure(text),true);
 assert.throws(()=>validation.assertScenarioPanelStructure(text.replace('[3コマ目: 展開]', '[2コマ目: 展開]')), {code:'PANEL_STRUCTURE_CONTRACT'});
});

test('native validation accepts 5 and 8, preserves explicit silence, and normal mode accepts only 4', () => {
 for (const n of [5, 8]) {
  const text = panels(n).replace('A「2枚目です。」', 'セリフなし');
  assert.equal(validation.validateMangaScenario(text, 'A', mode).ok, true);
  assert.equal(validation.getScenarioPanelBlocks(text).length, n);
  assert.equal(validation.validateMangaScenario(text, 'A').ok, false);
 }
 assert.equal(validation.validateMangaScenario(panels(4), 'A').ok, true);
 for (const n of [4, 9]) assert.equal(validation.validateMangaScenario(panels(n), 'A', mode).ok, false);
 for (const text of ['', panels(5).replace('[3コマ目:', '[2コマ目:'), panels(5).replace('[3コマ目:', '[6コマ目:'), panels(5).replace('[3コマ目: 展開]', '')]) assert.equal(validation.validateMangaScenario(text, 'A', mode).ok, false);
});
test('late native panels receive camera, style and dialogue validation', () => {
 const eight = panels(8);
 assert.equal(validation.assertGeneratedScenarioCameraContract(eight, '', mode), true);
 const badCamera = eight.replace('[8コマ目: 展開]\n[EMOTION: NORMAL]\n[Camera: 左上から俯瞰の中景]', '[8コマ目: 展開]\n[EMOTION: NORMAL]\n[Camera: アイレベル]');
 assert.throws(() => validation.assertGeneratedScenarioCameraContract(badCamera, '', mode), { code: 'CAMERA_CONTRACT' });
 assert.equal(validation.assertGeneratedScenarioCameraContract(badCamera, '8コマ目はアイレベルで撮る。', mode), true);
 const scoped = '七コマ目は水彩。高い位置から俯瞰。八コマ目は通常画風。アイレベルのカメラで引いて撮る。';
 assert.equal(validation.assertGeneratedScenarioCameraContract(badCamera, scoped, mode), true);
 for (const otherScope of ['七コマ目は通常画風。アイレベルのカメラで撮る。', '八コマ目は通常画風。\nアイレベルのカメラで撮る。',
   '八コマ目は通常画風。アイレベルのカメラは使わない。', '八コマ目は通常画風。七コマ目は細線。アイレベルのカメラで撮る。']) {
  assert.throws(()=>validation.assertGeneratedScenarioCameraContract(badCamera,otherScope,mode),{code:'CAMERA_CONTRACT'});
 }

 assert.throws(() => validation.assertGeneratedScenarioStyleContract(eight.replace('[8コマ目: 展開]\n[EMOTION: NORMAL]', '[8コマ目: 展開]\n[EMOTION: PASTEL]'), mode), { code: 'STYLE_CONTRACT' });
 assert.throws(() => provider.assertMangaScenarioDialogueContract(eight.replace('A「8枚目です。」', ''), 'A', mode));
});
test('native prompt selects complete 4–8 panels without rewriting user material or four-panel ending instructions', () => {
 const topic = '古い4コマ漫画を8コマ目の机に置く。';
 for (const punchlineType of ['Surreal', 'SeriousAuto', 'EmotionalClosure', 'Resolve', 'Documentary', 'SeriousDocumentary', 'RunningGag', 'CanceledEnding', 'Dream']) {
  const prompt = prompts.getScenarioPrompt({ ...args, ...mode, manualTopic: topic, punchlineType });
  assert.match(prompt, /4[〜～–-]8コマ/);
  assert.match(prompt, /最終コマ/);
  assert.match(prompt, /最初から4〜8コマの完成した1ページ/);
  assert.match(prompt, /無言数のノルマや全面禁止は設けない/);
  assert.ok(prompt.includes(topic));
  const withoutTopic = prompt.replaceAll(topic, 'USER_SOURCE');
  assert.doesNotMatch(withoutTopic, /全4コマ|四コマモードは常に|1〜3コマ目/, punchlineType);
 }
 assert.match(prompts.getScenarioPrompt(args), /\[4コマ目: 結\]/);
});
test('four-panel mode ignores only total-count requests across generation, review and repair without rewriting source facts', () => {
 const topic = '全6コマで作って。1コマ目はNORMAL、2コマ目はPOP_ART、3コマ目はWATERCOLOR、4コマ目はGEKIGA。2コマ目は床からのアオリ。Aが「この古い漫画は5コマだった」と話し、8枚の札を動かす。';
 const original = panels(4);
 const review = reviewFor(4);
 const outputs = [
  prompts.getScenarioPrompt({ ...args, manualTopic: topic }),
  payoff.buildScenarioPayoffReviewPrompt({ scenario: original, userTopic: topic }),
  payoff.buildScenarioPayoffRepairPrompt({ scenario: original, userTopic: topic, review })
 ];
 for (const prompt of outputs) {
  assert.ok(prompt.includes(topic), 'raw story, quotations, numbers and panel styles remain verbatim');
  assert.match(prompt, /自由入力[^\n]*総コマ数[^\n]*無視/);
  assert.match(prompt, /1〜4コマ[^\n]*画風[^\n]*カメラ[^\n]*演技[^\n]*台詞[^\n]*保持/);
  assert.match(prompt, /コマ数指定[^\n]*不一致[^\n]*しない/);
 }
});
test('native count selection keeps explicit 4–8 count requests and chooses a count only when unspecified', () => {
 for (const topic of ['全5コマで札を揃える。', '8コマで札を揃える。', '札を揃える。']) {
  const prompt = prompts.getScenarioPrompt({ ...args, ...mode, manualTopic: topic });
  assert.ok(prompt.includes(topic));
  assert.match(prompt, /4〜8[^\n]*総コマ数[^\n]*指定[^\n]*従/);
  assert.match(prompt, /未指定[^\n]*内容[^\n]*選/);
  assert.doesNotMatch(prompt, /自由入力[^\n]*総コマ数[^\n]*無視/);
 }
});
test('ordinary native topics receive automatic bold page direction without needing layout keywords',()=>{
 for(const inputMode of ['manual','news']) {
  const prompt=prompts.getScenarioPrompt({...args,...mode,inputMode,manualTopic:'放課後に衣装を片づける。'});
  assert.match(prompt,/通常入力でもページを支配する/);
  assert.match(prompt,/頭・肩|腕全体/);
  assert.match(prompt,/小コマ.*台詞.*空間/);
  assert.match(prompt,/restraintReason/);
  assert.match(prompt,/穏やかな笑顔や読書、食事の表情も大きな見せ場/);
 }
 assert.doesNotMatch(prompts.getScenarioPrompt(args),/通常入力でもページを支配する/);
});
test('native followup editing sees all panels and rejects late deletion', () => {
 const original = panels(8), candidate = original.replace('A「8枚目です。」', 'A「揃いました。」');
 assert.equal(enhancement.validateScenarioEnhancement({ originalScenario: original, candidateScenario: candidate, selectedCategories: ['dialogue'], ...mode }).ok, true);
 const result = enhancement.validateScenarioEnhancement({ originalScenario: original, candidateScenario: candidate.replace('[8コマ目: 展開]', '[7コマ目: 展開]'), selectedCategories: ['dialogue'], ...mode });
 assert.ok(result.issueCodes.includes('panel_structure_changed'));
 const prompt = enhancement.buildScenarioEnhancementPrompt({ scenario: original, selectedCategories: ['gag'], ...mode });
 assert.match(prompt, /8コマ/);
 assert.doesNotMatch(prompt.replace(original, ''), /4コマ目|全4コマ|4コマ構造/);
});
test('manual staging isolates panel 8 and documentary reminders cover the real penultimate panel', () => {
 const staged = staging.applyManualStagingLocks(panels(8), '8コマ目はAが札を見る。');
 const actual = validation.getScenarioPanelBlocks(staged);
 assert.ok(actual.slice(0, 7).every(panel => !panel.text.includes('USER STAGING LOCK')));
 assert.match(actual[7].text, /USER STAGING LOCK/);
 const facts = Array.from({ length: 7 }, (_, i) => `${i + 1}日発表。`).join('');
 const annotated = documentary.attachDocumentarySourceFacts(panels(8), facts, mode);
 assert.match(validation.getScenarioPanelBlocks(annotated)[6].text, /SOURCE FACT/);
 assert.doesNotMatch(validation.getScenarioPanelBlocks(annotated)[7].text, /SOURCE FACT/);
});
test('provider retries wrong native counts then fails closed before payoff review', async () => {
 let calls = 0;
 setFixtureResponse(async () => { calls++; return { text: `Topic: 札
Location: 会館
Outfit: 私服
Scenario:
${panels(4)}`, model: 'fixture' }; });
 await assert.rejects(() => provider.generateScenario({ ...args, ...mode }), error => error.code === 'PANEL_STRUCTURE_CONTRACT');
 assert.equal(calls, 3);
});
test('provider parser preserves native text and JSON response forms', () => {
 for (const count of [5, 8]) {
  for (const text of [`Topic: 札
Scenario:
${panels(count)}`, JSON.stringify({ topic: '札', scenario: panels(count) })]) {
   const parsed = provider.parseScenarioResponse({ text }, { ...args, ...mode });
   assert.equal(validation.validateMangaScenario(parsed.scenario, 'A', mode).ok, true);
  }
 }
});
test('provider keeps page composition even when returned before the Scenario heading', () => {
 const composition='PageComposition: '+JSON.stringify({layout:'hero_bottom',reason:'最後の人物の決意を大きく見せる',heroPanels:[5],breakouts:[],bleed:[{panel:5,edges:['bottom']}]});
 const body=panels(5).replace(/^PageComposition:.*\n/,'');
 for(const text of [`Topic: 決意\n${composition}\nScenario:\n${body}`,`Topic: 決意\nScenario:\n${composition}\n${body}`]) {
  const parsed=provider.parseScenarioResponse({text},{...args,...mode});
  assert.equal(parsed.scenario,composition+'\n'+body);
  assert.equal(validation.validateMangaScenario(parsed.scenario,'A',mode).ok,true);
 }
});

const reviewFor = (count) => ({
 pass: true,
 cast_identity: Array.from({ length: count }, (_, index) => ({ panel: index + 1, status: 'consistent', reference_evidence: 'Aは黒い短髪で眼鏡なし。Bは長髪で眼鏡あり。', scenario_evidence: 'Aの外見・話者の記述は基準と一致し、Bの特徴は付いていない。', change_basis: '', correction: '' })),
 payoff_clarity: { material_failure: false, evidence: '札の順序を直し、入口への案内がつながる。', correction: '' },
 setup_seed: '順番の違う札を揃える。', panel3_prediction: '残る札の向きが分かる。',
 panel4_outcome: '最後の札が揃い、入口への案内が通る。', shift_kind: 'payoff', visual_payoff: true,
 slogan_only: false, unseeded_fact: false, reason_codes: [],
 visual_feasibility: Array.from({ length: count }, (_, index) => ({ panel: index + 1, feasible: true, evidence: '札を持つ片手と読む人物が同じ画面で明瞭に見える。', correction: '' })),
 ensemble_continuity: Array.from({ length: count }, (_, index) => ({ panel: index + 1, material_break: false, evidence: 'Aが前の札に続けて次の札を配置する。', correction: '' })),
 panel_development: Array.from({ length: count }, (_, index) => ({ panel: index + 1, material_padding: false, evidence: '札の順序と案内される方向が次の配置で変わる。', correction: '' })),
 camera_rhythm: { shots: Array.from({ length: count }, (_, index) => ({ panel: index + 1, signature: `view ${index + 1}`, purpose: '配置順に応じて手元と案内先を見せる。' })), repeated_panels: [], material_repeat: false, intentional_repeat: false, evidence: '順次変わる札の状態を読める。', correction: '' }
});

test('new native generation cannot silently lose page composition and uses the bounded retry',async()=>{
 let generations=0;
 const recentPageCompositions=[{count:5,family:'right-full-height',heroPanel:1,heroBeat:'opening',smallPanels:'left-stack'}];
 setFixtureResponse(async prompt=>{
  if(prompt.includes('構成監査'))return {text:JSON.stringify(reviewFor(5)),model:'fixture'};
  assert.match(prompt,/RECENT PAGE STRUCTURES/,'both initial provider call and structural retry retain recent layout context');
  assert.match(prompt,/"right-full-height":1/);
  generations++;
  return {text:'Topic: 札\nScenario:\n'+(generations===1?panels(5).replace(/^PageComposition:.*\n/,''):panels(5)),model:'fixture'};
 });
 const recovered=await provider.generateScenario({...args,...mode,scenarioModelId:'gpt-6-luna',recentPageCompositions});
 assert.equal(generations,2);
 assert.match(recovered.scenario,/^PageComposition:/);
 generations=0;
 setFixtureResponse(async()=>{generations++;return {text:'Topic: 札\nScenario:\n'+panels(5).replace(/^PageComposition:.*\n/,''),model:'fixture'};});
 await assert.rejects(provider.generateScenario({...args,...mode,scenarioModelId:'gpt-6-luna'}),error=>error.code==='PAGE_COMPOSITION_CONTRACT');
 assert.equal(generations,3);
});

test('short book composition retry retains prior-page structure without forcing a crossing',async()=>{
 const recentPageCompositions=[{count:2,family:'upper-wide',heroPanel:1,heroBeat:'opening',smallPanels:'right-stack'}];
 const quiet={layout:'free',frames:[{x:0,y:0,w:1,h:.65},{x:0,y:.65,w:1,h:.35}],reason:'札を読む静かな表情と受け手の間を大きく見せる',heroPanels:[1],foregrounds:[],breakouts:[],bleed:[]};
 let generations=0;
 setFixtureResponse(async prompt=>{
  if(prompt.includes('構成監査'))return {text:JSON.stringify(reviewFor(2)),model:'fixture'};
  assert.match(prompt,/RECENT PAGE STRUCTURES[^\n]*"count":2/);
  assert.match(prompt,/この本で既に作成した前ページ/);
  generations++;
  const composition=generations===1?{...quiet,frames:[]}:quiet;
  return {text:'Topic: 札\nScenario:\nPageComposition: '+JSON.stringify(composition)+'\n'+panels(2),model:'fixture'};
 });
 const result=await provider.generateScenario({...args,scenarioMode:'book-page-2-continue',scenarioModelId:'gpt-6-luna',recentPageCompositions});
 assert.equal(generations,2);
 assert.match(result.scenario,/"breakouts":\[\]/);
 assert.ok(result.scenario.includes('A「2枚目です。」'));
});
test('ordinary generated scenarios retry an unexplained missing breakout before narrative review',async()=>{
 const understated={layout:'hero_bottom',reason:'人物が隠れた幕を最後の大コマにする',heroPanels:[5],breakouts:[],bleed:[]};
 const {restraintReason: _restraint, ...layout}=stackedPage(5);
 const bold={...layout,reason:'人物の登場動作を大きく見せて反応へつなぐ',heroPanels:[1],breakouts:[{panel:1,part:'Aの肩につながる腕全体',into:2}]};
 const body=panels(5).replace(/^PageComposition:.*\n/,'');
 let attempts=0;
 setFixtureResponse(async prompt=>{
  if(prompt.includes('構成監査'))return {text:JSON.stringify(reviewFor(5)),model:'fixture'};
  attempts++;
  if(attempts===2)assert.match(prompt,/restraintReason/);
  return {text:'Topic: 登場\nScenario:\nPageComposition: '+JSON.stringify(attempts===1?understated:bold)+'\n'+body,model:'fixture'};
 });
 const result=await provider.generateScenario({...args,...mode,scenarioModelId:'gpt-6-luna'});
 assert.equal(attempts,2);
 assert.ok(result.scenario.includes(JSON.stringify(bold)));
});

test('native generation and subsequent edit cross the real provider orchestration with the chosen count and model', async () => {
 for (const count of [5, 8]) {
  const calls = [];
  setFixtureResponse(async (prompt, images, system, progress, options) => {
   calls.push({ prompt, options });
   return { text: prompt.includes('構成監査')
    ? JSON.stringify(reviewFor(count))
    : `Topic: 札\nLocation: 会館\nOutfit: 私服\nScenario:\n${panels(count)}`, model: 'fixture' };
  });
  const result = await provider.generateScenario({ ...args, ...mode, scenarioModelId: 'gpt-6-luna' });
  assert.equal(result.scenario, panels(count));
  assert.equal(result.validationWarning, null);
  assert.equal(calls.length, 2, 'one generation and one successful review');
  assert.match(calls[0].prompt, /4[〜～–-]8コマ/);
  assert.doesNotMatch(calls[0].prompt, /四コマモードは常に|全4コマ/);
  for (const call of calls) assert.equal(call.options.scenarioModelId, 'gpt-6-luna');
  const editCalls = [];
  setFixtureResponse(async (prompt, _images, _system, _progress, options) => {
   editCalls.push({prompt, options});
   return {text: prompt.startsWith('漫画の編集結果を元の台本と比較')
    ? JSON.stringify({categories:[{category:'dialogue',verdict:'improved',panel:count,
      before:`${count}枚目です。`,after:'揃いました。',gain:'最後の札が揃った時点を短く明確に伝える。'}],regressions:[]})
    : result.scenario.replace(`A「${count}枚目です。」`, 'A「揃いました。」'),model:'fixture'};
  });
  const edited = await provider.enhanceScenarioText({ scenario: result.scenario, selectedCategories: ['dialogue'], ...mode, scenarioModelId: 'gpt-6-luna', castList: 'A' });
  assert.equal(edited.validation.ok, true);
  assert.equal(validation.getScenarioPanelBlocks(edited.text).length, count);
  assert.equal(editCalls.length, 2, 'authoring and independent before/after review both use the real provider orchestration');
  for (const call of editCalls) {
   assert.equal(call.options.scenarioModelId, 'gpt-6-luna');
   assert.equal(call.options.modelRoute, 'scenario');
   assert.equal(call.options.timeoutMs, 600_000);
   assert.ok(call.options.signal instanceof AbortSignal);
  }
 }
});

test('four-panel provider retains four individual media and source quantities despite an ignored six-panel request', async () => {
 const styles = ['NORMAL', 'POP_ART', 'WATERCOLOR', 'GEKIGA'];
 const topic = '全6コマで。1:NORMAL、2:POP_ART、3:WATERCOLOR、4:GEKIGA。Aは8枚の札と「5コマの漫画」を持つ。';
 let i = 0;
 const original = panels(4).replaceAll('[EMOTION: NORMAL]', () => `[EMOTION: ${styles[i++]}]`)
  .replace('A「1枚目です。」', 'A「この漫画は5コマ。札は8枚です。」');
 const calls = [];
 setFixtureResponse(async (prompt) => {
  calls.push(prompt);
  return { text: prompt.includes('構成監査') ? JSON.stringify(reviewFor(4))
   : 'Topic: 札\nLocation: 会館\nOutfit: 私服\nScenario:\n' + original, model: 'fixture' };
 });
 const result = await provider.generateScenario({ ...args, manualTopic: topic });
 assert.equal(result.scenario, original);
 assert.equal(result.validationWarning, null);
 assert.equal(calls.length, 2);
 for (const prompt of calls) {
  assert.ok(prompt.includes(topic));
  assert.match(prompt, /自由入力[^\n]*総コマ数[^\n]*無視/);
 }
 assert.deepEqual(validation.getScenarioPanelBlocks(result.scenario).map(panel => panel.text.match(/\[EMOTION: (\w+)\]/)[1]), styles);
});

test('four-panel provider still rejects extra generated panels instead of silently truncating story content', async () => {
 let calls = 0;
 setFixtureResponse(async () => {
  calls++;
  return { text: 'Topic: 札\nLocation: 会館\nOutfit: 私服\nScenario:\n' + panels(6), model: 'fixture' };
 });
 await assert.rejects(() => provider.generateScenario({ ...args, manualTopic: '全6コマで札を揃える。' }), error => error.code === 'PANEL_STRUCTURE_CONTRACT');
 assert.equal(calls, 3, 'existing bounded retry, no accepted extra panels and no payoff call');
});

test('360 camera contract covers every native panel and rejects missing, duplicate or nonnumeric entries', () => {
 const camera = { panels: Array.from({ length: 8 }, (_, index) => ({ panel: index + 1, yaw: index * 45, pitch: 0, fov: 90 })) };
 assert.equal(provider.assertScenarioCameraWork(camera, 8), true);
 for (const bad of [camera.panels.slice(0, 4), [...camera.panels.slice(0, 7), { ...camera.panels[7], panel: 7 }], [...camera.panels.slice(0, 7), { ...camera.panels[7], yaw: 'unknown' }]]) {
  assert.throws(() => provider.assertScenarioCameraWork({ panels: bad }, 8));
 }
});


test('normal provider supplies the same recognized identity context to generation, review, repair and final review', async () => {
 const count = 6;
 const castList = '## A\n髪: 黒い短髪\n顔: 眼鏡なし\n服装: 赤い参考コート\n## B\n髪: 長髪\n顔: 眼鏡あり';
 const original = panels(count).replace('Aが札を動かす。', 'Aが眼鏡越しに札を動かす。');
 const corrected = original.replace('眼鏡越しに', '眼鏡をかけずに');
 const mismatch = reviewFor(count);
 mismatch.cast_identity[0] = { ...mismatch.cast_identity[0], status: 'mismatch',
  scenario_evidence: '1コマ目のAは眼鏡越しと書かれ、基準で眼鏡をかけるのはB。', correction: 'Aの状況を眼鏡なしへ直し、人物名と台詞は保つ。' };
 const calls = [];
 setFixtureResponse(async (prompt, images, system, progress, options) => {
  calls.push({ prompt, system, options });
  const number = calls.length;
  if (number === 1) return { text: 'Topic: 札\nLocation: 会館\nOutfit: 私服\nScenario:\n' + original, model: 'fixture' };
  if (number === 2) return { text: JSON.stringify(mismatch), model: 'fixture' };
  if (number === 3) return { text: corrected, model: 'fixture' };
  return { text: JSON.stringify(reviewFor(count)), model: 'fixture' };
 });
 const result = await provider.generateScenario({ ...args, ...mode, castList, scenarioModelId: 'gpt-6-luna' });
 assert.equal(result.scenario, corrected); assert.equal(result.validationWarning, null);
 assert.equal(calls.length, 4, 'existing generation, audit, one repair and final audit only');
 for (const call of calls) {
  assert.equal(call.system, calls[0].system);
  assert.match(call.system, /黒い短髪/); assert.match(call.system, /眼鏡なし/); assert.match(call.system, /長髪/);
  assert.doesNotMatch(call.system, /赤い参考コート/);
  assert.equal(call.options.scenarioModelId, 'gpt-6-luna');
 }
 assert.match(calls[1].prompt, /cast_identity/); assert.match(calls[3].prompt, /cast_identity/);
 assert.ok(calls[3].prompt.includes(corrected));
});

test('auto prompt uses story content without changing the manual prompt contract',()=>{
 const auto=prompts.getScenarioPrompt({...args,...mode,autoSelectPanelCount:true});
 assert.match(auto,/内容に基づくコマ数の自動選択/);
 assert.doesNotMatch(auto,/4コマで因果と結末|場合だけ5〜8コマ|必要最小数を選ぶ/);
 assert.match(auto,/同時に見せる動作|一枚の絵で同時に見せ/);
 assert.match(auto,/4・5・6・7・8/);
 assert.match(auto,/文字数・カテゴリ名・偶然・交互選択で決めない/);
 assert.match(auto,/PanelCountReason:/);
 assert.doesNotMatch(auto,/実験的コマ割りは4〜8コマ|四コマモードは常に全4コマ|N（5〜8）/);
 const manual=prompts.getScenarioPrompt({...args,...mode});
 assert.doesNotMatch(manual,/PanelCountReason:/);
 assert.match(manual,/実験的コマ割りは4〜8コマ/);
});
const fixedDraft = (count) => {
 const scenario = panels(count);
 return {
  thought:'必要な動作を順に割り振る。', snsExplanation:'会館に並ぶ札を、たどる順に整える話です。',
  topic:'札', logline:'Aが札を入口に並べる。', location:'会館', visualEvidence:'札', outfit:'私服', punchline:'',
  pageComposition:scenario.match(/^PageComposition: (.+)$/m)?.[1] || '',
  panels:Object.fromEntries(validation.getScenarioPanelBlocks(scenario).map(({num,header,text})=>[
   `panel_${num}`, {heading:'展開', script:text.slice(header.length).trim()},
  ])),
 };
};

test('full-auto uses all and only the selected slots from the first response, for every supported count', async () => {
 for (const fixedPanelCount of [4,5,6,7,8]) {
  const calls = [];
  const draft = fixedDraft(fixedPanelCount);
  setFixtureResponse(async (prompt,_images,_context,_progress,options) => {
   calls.push({prompt,options});
   if (prompt.includes('構成監査')) return {text:JSON.stringify(reviewFor(fixedPanelCount)),model:'fixture'};
   return {text:JSON.stringify(draft), model:'fixture'};
  });
  const result = await provider.generateScenario({ ...args, ...mode, inputMode:'news', manualTopic:'', autoSelectPanelCount:true, fixedPanelCount });
  assert.equal(calls.length,2,'one structured draft call followed by the usual review');
  assert.equal(calls[0].options.useWebSearch,true);
  const { strict, schema } = calls[0].options.responseFormat.json_schema;
  assert.equal(strict,true);
  assert.deepEqual(schema.properties.panels.required,Object.keys(draft.panels));
  assert.equal(schema.properties.panels.additionalProperties,false);
  assert.equal(result.panelCountDecision.panelCount,fixedPanelCount);
  assert.deepEqual(validation.getScenarioPanelBlocks(result.scenario).map(panel=>panel.num),
   Array.from({length:fixedPanelCount},(_,index)=>index+1));
  assert.equal(result.location,draft.location);
  assert.match(result.thought,/必要な動作を順に割り振る/);
  assert.match(result.explanation.text,/札を、たどる順に整える/);
 }
});

test('every fixed count sets the story plan and exact output slots in the initial prompt', () => {
 for (const fixedPanelCount of [4,5,6,7,8]) {
  const prompt = prompts.getScenarioPrompt({ ...args, scenarioMode:'four-panel', inputMode:'news', autoSelectPanelCount:true, fixedPanelCount });
  assert.match(prompt,new RegExp(`指定された全${fixedPanelCount}コマで1ページを設計`));
  assert.ok(prompt.includes(`読者に見せる${fixedPanelCount}つの瞬間`),'plan the scenes around the fixed count');
  assert.ok(prompt.includes(`panel_1からpanel_${fixedPanelCount}までの全${fixedPanelCount}枠`),'declare every required slot');
  assert.ok(!/4〜8コマ|コマ数を先に決めず|起承転結|PanelCountReason:/.test(prompt),'omit the automatic count and four-beat instructions');
 }
});

test('a nonconforming reply with fewer or extra slots never becomes a draft or starts a count retry', async () => {
 const baseline = fixedDraft(6);
 for (const count of [1,10,1000]) {
  let calls=0;
  const wrong = {...baseline, panels:Object.fromEntries(Array.from({length:count},(_,index)=>[
   `panel_${index+1}`, baseline.panels.panel_1,
  ]))};
  setFixtureResponse(async ()=>{calls++;return {text:JSON.stringify(wrong),model:'fixture'};});
  await assert.rejects(provider.generateScenario({...args,...mode,autoSelectPanelCount:true,fixedPanelCount:6}),
   {code:'STRUCTURED_SCENARIO_INVALID'});
  assert.equal(calls,1);
 }
 const nested = fixedDraft(6);
 nested.panels.panel_1.script += '\n[7コマ目: 別の枠]\n内容';
 setFixtureResponse(async ()=>({text:JSON.stringify(nested),model:'fixture'}));
 await assert.rejects(provider.generateScenario({...args,...mode,autoSelectPanelCount:true,fixedPanelCount:6}),
  {code:'STRUCTURED_SCENARIO_INVALID'});
 const across = fixedDraft(6);
 across.panels.panel_1.script += '\n<thought>';
 across.panels.panel_2.script += '\n</thought>';
 setFixtureResponse(async ()=>({text:JSON.stringify(across),model:'fixture'}));
 await assert.rejects(provider.generateScenario({...args,...mode,autoSelectPanelCount:true,fixedPanelCount:6}),
  {code:'STRUCTURED_SCENARIO_INVALID'});
});

test('a wrong-count payoff repair does not discard the accepted fixed-count draft', async () => {
 let reviews = 0;
 let repairs = 0;
 const valid = fixedDraft(6);
 const invalid = panels(7);
 setFixtureResponse(async prompt => {
  if (prompt.includes('【修正への反映】')) {
   repairs++;
   return {text:invalid, model:'fixture'};
  }
  if (prompt.includes('構成監査')) {
   const review = reviewFor(++reviews === 1 ? 6 : 7);
   if (reviews === 1) review.payoff_clarity = {
    material_failure:true, evidence:'最後の札が並ぶ理由が分かりにくい。', correction:'札を動かす意図を絵で明確にする。'
   };
   return {text:JSON.stringify(review), model:'fixture'};
  }
  return {text:JSON.stringify(valid), model:'fixture'};
 });
 const result = await provider.generateScenario({ ...args, ...mode, autoSelectPanelCount:true, fixedPanelCount:6 });
 assert.ok(repairs > 0);
 assert.equal(reviews,1,'the wrong-count repair never reaches review');
 assert.equal(validation.getScenarioPanelBlocks(result.scenario).length,6);
 assert.equal(result.panelCountDecision.panelCount,6);
});
test('provider selects either mode within the existing generation and review calls',async()=>{
 for (const count of [4,5,6,7,8]) {
  const calls=[], reason='必要な行動と判断がこの順序で過不足なく伝わる';
  setFixtureResponse(async(prompt,_images,_system,_progress,options)=>{
   calls.push({prompt,options});
   return {text:prompt.includes('構成監査')?JSON.stringify(reviewFor(count)):
    'Topic: 札\nLocation: 会館\nOutfit: 私服\nPanelCountReason: '+reason+'\nScenario:\n'+panels(count),model:'fixture'};
  });
  const result=await provider.generateScenario({...args,...mode,autoSelectPanelCount:true,scenarioModelId:'gpt-6-luna'});
  assert.deepEqual(result.panelCountDecision,{scenarioMode:count===4?'four-panel':'experimental-manga',panelCount:count,reason});
  assert.equal(validation.getScenarioPanelBlocks(result.scenario).length,count);
  assert.equal(calls.length,2,'no additional classifier API');
  assert.equal(calls[0].options.scenarioModelId,'gpt-6-luna');
  assert.match(calls[1].prompt,count===4?/四コマモードは常に全4コマ/:/実験的コマ割りは4〜8コマ/);
 }
});
test('news full-auto reaches review with every selected Japanese style intact', async () => {
 const labels = ['通常', 'POP', '水彩', '劇画', '線画', 'ちびギャグ'];
 let index = 0;
 const draft = panels(6).replaceAll('[EMOTION: NORMAL]', () => `[画風: ${labels[index++]}]`);
 let generations = 0, reviews = 0;
 setFixtureResponse(async prompt => {
  if (prompt.includes('構成監査')) {
   reviews++;
   assert.ok(prompt.includes(draft));
   return { text: JSON.stringify(reviewFor(6)), model: 'fixture' };
  }
  generations++;
  assert.match(prompt, /ちびギャグは.*候補/);
  assert.match(prompt, /POPは勢いの立ち上がり.*劇画は重みや緊張/);
  return autoResponse(draft);
 });
 const result = await provider.generateScenario({
  ...args, ...mode, inputMode: 'news', manualTopic: '', punchlineType: 'GagAuto', autoSelectPanelCount: true
 });
 assert.equal(result.scenario, draft);
 assert.equal(generations, 1);
 assert.equal(reviews, 1);
});
test('parser keeps selection rationale separate from manga dialogue for both response formats',()=>{
 for (const text of ['Topic: 札\nPanelCountReason: 一つの行動と結果\nScenario:\n'+panels(4),
 JSON.stringify({topic:'札',panelCountReason:'一つの行動と結果',scenario:panels(4)})]) {
  const parsed=provider.parseScenarioResponse({text},args);
  assert.equal(parsed.panelCountReason,'一つの行動と結果');
  assert.equal(parsed.scenario,panels(4));
 }
});
test('auto response without a content reason is rejected before downstream review',async()=>{
 let calls=0;
 setFixtureResponse(async()=>{calls++;return {text:'Topic: 札\nLocation: 会館\nOutfit: 私服\nScenario:\n'+panels(4),model:'fixture'};});
 await assert.rejects(()=>provider.generateScenario({...args,autoSelectPanelCount:true}),{code:'AUTO_PANEL_CHOICE'});
 assert.ok(calls<=3);
});

const autoForegroundDraft = (count, over) => {
 const composition = {
  layout: 'free', reason: '札を掲げる人物とそれを見上げる人を順に見せる',
  frames: Array.from({ length: count }, (_, i) => ({ x: 0, y: i / count, w: 1, h: 1 / count })),
  heroPanels: [2], breakouts: [], bleed: [],
  foregrounds: [{ panel: 2, character: 'A', placement: '札を持つ人物を大きく置き、上段の余白に腕を重ねる。', over }]
 };
 return 'PageComposition: ' + JSON.stringify(composition) + '\n' + panels(count).replace(/^PageComposition:.*\n/, '');
};
const autoResponse = draft => ({ text: 'Topic: 札\nLocation: 会館\nOutfit: 私服\nPanelCountReason: 札を掲げた後の反応を順に読むため。\nScenario:\n' + draft, model: 'fixture' });

test('auto selection repairs an invalid foreground in both four-panel and longer authored layouts', async () => {
 for (const count of [4, 6]) {
  let generations = 0, reviews = 0;
  setFixtureResponse(async prompt => {
   if (prompt.includes('構成監査')) { reviews++; return { text: JSON.stringify(reviewFor(count)), model: 'fixture' }; }
   generations++;
   if (generations === 2) {
    assert.match(prompt, /foregrounds\[0\]\.over/);
    assert.ok(prompt.includes(`A「${count}枚目です。」`), 'repair receives the rejected story along with the failed field');
   }
   return autoResponse(autoForegroundDraft(count, generations === 1 ? [2] : [1]));
  });
  const result = await provider.generateScenario({ ...args, ...mode, autoSelectPanelCount: true });
  assert.equal(generations, 2);
  assert.equal(reviews, 1);
  assert.equal(result.panelCountDecision.scenarioMode, 'experimental-manga');
  assert.equal(result.scenario, autoForegroundDraft(count, [1]));
 }
});

test('auto selection retains the rejected foreground and exact reason when all three candidates fail', async () => {
 let generations = 0, reviews = 0;
 const draft = autoForegroundDraft(6, [2]);
 setFixtureResponse(async prompt => {
  if (prompt.includes('構成監査')) reviews++;
  generations++;
  return autoResponse(draft);
 });
 await assert.rejects(provider.generateScenario({ ...args, ...mode, autoSelectPanelCount: true }), error => {
  assert.equal(error.code, 'PAGE_COMPOSITION_CONTRACT');
  assert.equal(error.diagnosticContext?.scenario, draft);
  assert.match(error.diagnosticContext.validationError, /foregrounds\[0\]\.over/);
  return true;
 });
 assert.equal(generations, 3);
 assert.equal(reviews, 0);
});

test('auto selection normalizes a single numeric foreground recipient before validating the layout', async () => {
 let generations = 0;
 setFixtureResponse(async prompt => {
  if (prompt.includes('構成監査')) return { text: JSON.stringify(reviewFor(4)), model: 'fixture' };
  generations++;
  return autoResponse(autoForegroundDraft(4, 1));
 });
 const result = await provider.generateScenario({ ...args, ...mode, autoSelectPanelCount: true });
 assert.equal(generations, 1);
 assert.equal(result.scenario, autoForegroundDraft(4, [1]));
});

test('documentary retry still carries the original facts and validates the replacement script', async () => {
 const source = '市の施設は10月から閉館時刻を午後8時から午後6時へ変更した。';
 const original = panels(4);
 const corrected = original.replace('状況: Aが札を動かす。', '状況: ' + source);
 let generations = 0;
 setFixtureResponse(async prompt => {
  if (prompt.includes('構成監査')) return { text: JSON.stringify(reviewFor(4)), model: 'fixture' };
  generations++;
  if (generations === 2) {
   assert.ok(prompt.includes('ORIGINAL SOURCE TO PRESERVE:\n' + source));
   assert.match(prompt, /FAILED CHECK[^\n]*10月/);
  }
  return autoResponse(generations === 1 ? original : corrected);
 });
 const result = await provider.generateScenario({
  ...args, autoSelectPanelCount: true, manualTopic: source, punchlineType: 'Documentary'
 });
 assert.equal(generations, 2);
 assert.equal(result.validationWarning, null);
 assert.ok(result.scenario.includes('状況: ' + source));
 assert.equal(result.panelCountDecision.panelCount, 4);
});

test('blank selection reason cannot consume the following Scenario field',()=>{
 for(const blank of ['', '   ', '\t']) {
  const parsed=provider.parseScenarioResponse({text:'Topic: 札\nPanelCountReason:'+blank+'\nScenario:\n'+panels(4)},args);
  assert.equal(parsed.panelCountReason,'');
  assert.throws(()=>validation.resolveAutoScenarioMode(parsed),{code:'AUTO_PANEL_CHOICE'});
 }
});


test('invalid page geometry keeps its own error code and repair guidance through STEP2',async()=>{
 const bad={layout:'free',frames:Array.from({length:5},()=>({x:0,y:0,w:1,h:.2})),reason:'場面の流れと人物を大きく見せる',heroPanels:[3],foregrounds:[{panel:3,character:'A',over:[2],placement:'大きな人物の腕を上段の空いた領域に連続して描く。'}],breakouts:[],bleed:[]};
 const candidate='PageComposition: '+JSON.stringify(bad)+'\n'+panels(5).replace(/^PageComposition:.*\n/,'');
 let calls=0; const notices=[];
 setFixtureResponse(async prompt=>{
  calls++;
  if(calls>1)assert.match(prompt,/【ページ全体から設計する4〜8コマ】[\s\S]*FAILED CHECK/);
  return {text:'Topic: 札\nScenario:\n'+candidate,model:'fixture'};
 });
 await assert.rejects(provider.generateScenario({...args,...mode,onProgress:message=>notices.push(message)}),error=>{
  assert.equal(error.code,'PAGE_COMPOSITION_CONTRACT');
  assert.equal(error.diagnosticContext.scenario,candidate);
  assert.match(error.diagnosticContext.validationError,/物語のコマ同士を重ねず/);
  assert.doesNotMatch(error.diagnosticContext.validationError,/CAMERA_CONTRACT|STYLE_CONTRACT/);
  return true;
 });
 assert.equal(calls,3);
 assert(notices.some(message=>message.includes('ページ演出')));
});

test('a malformed breakout retries its own schema and accepts the corrected bold composition',async()=>{
 const good={layout:'tall_right_middle',reason:'札を持ち上げる動作を大きく見せ、周囲の反応をつなぐ',heroPanels:[3],breakouts:[{panel:3,part:'Aの頭髪',into:1}],bleed:[{panel:3,edges:['right','bottom']}]};
 const bad={...good,breakouts:[{panel:3,part:'Aの頭髪',into:[1,2]}]};
 let generations=0; const notices=[];
 setFixtureResponse(async prompt=>{
  if(prompt.includes('構成監査'))return {text:JSON.stringify(reviewFor(5)),model:'fixture'};
  generations++;
  if(generations===2){assert.match(prompt,/breakouts\[0\]\.into/);assert.match(prompt,/【ページ全体から設計する4〜8コマ】/);}
  return {text:'Topic: 札\nScenario:\nPageComposition: '+JSON.stringify(generations===1?bad:good)+'\n'+panels(5).replace(/^PageComposition:.*\n/,''),model:'fixture'};
 });
 const result=await provider.generateScenario({...args,...mode,onProgress:m=>notices.push(m)});
 assert.equal(generations,2);assert.match(result.scenario,/"part":"Aの頭髪","into":1/);
 assert(notices.some(m=>m.includes('ページ演出')));
});

test('STEP2 repairs a reversed rectangular band before requesting a new scenario', async () => {
 const { readPageComposition, orderPageFrames } = await server.ssrLoadModule('/src/lib/manga-page-composition.js');
 const composition = {
  layout:'free', reason:'左の大コマのあとに右の小コマへ。',
  frames:[
   {x:.63,y:.03,w:.34,h:.24}, {x:.04,y:.04,w:.54,h:.27},
   {x:.04,y:.34,w:.62,h:.60}, {x:.66,y:.34,w:.31,h:.30}, {x:.69,y:.66,w:.28,h:.29},
  ],
  heroPanels:[3], breakouts:[{panel:3,part:'Aの右腕',into:4}], bleed:[],
 };
 const panelText = panels(5).replace(/^PageComposition:.*\n/, '');
 let generations = 0;
 setFixtureResponse(async prompt => {
  if (prompt.includes('構成監査')) return {text:JSON.stringify(reviewFor(5)),model:'fixture'};
  generations += 1;
  return {text:'Topic: 札\nScenario:\nPageComposition: '+JSON.stringify(composition)+'\n'+panelText,model:'fixture'};
 });
 const result = await provider.generateScenario({...args,...mode});
 const adopted = readPageComposition(result.scenario, 5);
 assert.equal(generations, 1);
 assert.deepEqual(orderPageFrames(adopted.frames), [0,1,2,3,4]);
 assert.deepEqual(adopted.breakouts, composition.breakouts);
 assert.ok(result.scenario.endsWith(panelText));
});

test('STEP2 accepts an unambiguous model-generated breakout without regenerating the script',async()=>{
 const composition={layout:'tall_right_middle',reason:'主役が札を持ち上げる動きと小コマの反応をつなぐ',heroPanels:[3],breakouts:[{panel:3,part:'Aの頭髪',into:[1]}],bleed:[]};
 const draft='PageComposition: '+JSON.stringify(composition)+'\n'+panels(5).replace(/^PageComposition:.*\n/,'');
 let generations=0;
 setFixtureResponse(async prompt=>{
  if(prompt.includes('構成監査'))return {text:JSON.stringify(reviewFor(5)),model:'fixture'};
  generations++;
  return {text:'Topic: 札\nScenario:\n'+draft,model:'fixture'};
 });
 const result=await provider.generateScenario({...args,...mode});
 assert.equal(generations,1);
 assert.ok(result.scenario.includes('"part":"Aの頭髪","into":1'));
});

test('STEP2 tightens a generated slanted frame without moving its vertices or attempting another draft',async()=>{
 const {assertGeneratedPageComposition,normalizeGeneratedPageComposition}=await server.ssrLoadModule('/src/lib/manga-page-composition.js');
 const topLeft={x:.04,y:.03,w:.66,h:.22,corners:[[.09,0],[1,0],[.94,1],[.05,.85]]};
 const lowerRight={x:.71,y:.3,w:.25,h:.66};
 const frames=[{x:.73,y:.02,w:.23,h:.24},topLeft,lowerRight,
  {x:.04,y:.31,w:.62,h:.29},{x:.36,y:.62,w:.3,h:.29},{x:.04,y:.65,w:.3,h:.29}];
 const foregrounds=[{panel:3,character:'A',over:[5],placement:'札を掲げる半身が左辺を越え、奥のコマの空白に続く。'}];
 const page={layout:'free',frames,reason:'大きな見せ場と手前の動作をつなぐ。',heroPanels:[3],foregrounds,breakouts:[],bleed:[]};
 const body=panels(6).replace(/^PageComposition:.*\n/,'');
 const draft='PageComposition: '+JSON.stringify(page)+'\n'+body;
 assert.throws(()=>assertGeneratedPageComposition(draft,6,mode),{code:'PAGE_COMPOSITION_CONTRACT',message:/corners/});
 let requests=0;
 setFixtureResponse(async prompt=>{
  if(prompt.includes('構成監査')) return {text:JSON.stringify(reviewFor(6)),model:'fixture'};
  requests++;
  return {text:'Topic: 札\nScenario:\n'+draft,model:'fixture'};
 });
 const result=await provider.generateScenario({...args,...mode});
 assert.equal(requests,1);
 const adopted=assertGeneratedPageComposition(result.scenario,6,mode);
 const fixed=adopted.frames[1];
 const pagePoints=({x,y,w,h,corners})=>corners.map(([u,v])=>[x+u*w,y+v*h]);
 pagePoints(fixed).forEach((point,index)=>point.forEach((value,axis)=>
  assert.ok(Math.abs(value-pagePoints(topLeft)[index][axis])<1e-12)));
 assert.deepEqual(adopted.frames.filter((_,index)=>index!==1),frames.filter((_,index)=>index!==1));
 assert.deepEqual(adopted.heroPanels,[3]);
 assert.deepEqual(adopted.foregrounds,foregrounds);
 assert.equal(result.scenario.replace(/^PageComposition:.*\n/,''),body);
 assert.equal(normalizeGeneratedPageComposition(result.scenario),result.scenario);
 for(const corners of [
  [[.09,0],[1,1],[.94,0],[.05,.85]], // Invalid winding and crossing sides.
  [[.09,.11],[.76,.11],[.72,.96],[.05,.82]], // Neither axis ties the polygon to the local box.
  [[.93,0],[1,0],[.98,1],[.92,.88]], // Tight shape would be narrower than the reading limit.
 ]) {
  const invalid={...page,frames:frames.map((frame,index)=>index===1?{...frame,corners}:frame)};
  const text='PageComposition: '+JSON.stringify(invalid)+'\n'+body;
  assert.equal(normalizeGeneratedPageComposition(text),text);
  assert.throws(()=>assertGeneratedPageComposition(text,6,mode),{code:'PAGE_COMPOSITION_CONTRACT'});
 }
});

test('STEP2 keeps the original cancellation signal across a malformed draft and a new operation',async()=>{
 const {beginApiWork,cancelApiWork}=await server.ssrLoadModule('/src/lib/api-work-cancellation.js');
 beginApiWork('step2');
 let requests=0;
 setFixtureResponse(async (_prompt,_images,_system,_progress,options)=>{
  requests++;
  assert.equal(options.timeoutMs,600_000);
  assert.equal(options.modelRoute,'scenario');
  assert.equal(options.signal.aborted,false);
  cancelApiWork();
  beginApiWork('step1');
  assert.equal(options.signal.aborted,true);
  return {text:'Topic: 札\nScenario:\n'+panels(5).replace('[5コマ目: 展開]','[2コマ目: 展開]'),model:'fixture'};
 });
 await assert.rejects(provider.generateScenario({...args,...mode}),{code:'CANCELLED'});
 assert.equal(requests,1);
});

test('STEP2 prefers a nonuniform layout only when it preserves the authored camera and both crossing edges', async () => {
 const { readPageComposition, pageCompositionRects, breakoutEdge, experimentalLayout } =
   await server.ssrLoadModule('/src/lib/manga-page-composition.js');
 const box = (x,y,w,h) => ({x,y,w,h});
 const safe = [{...box(.5,0,.5,.2),corners:[[0,0],[1,.06],[1,1],[0,1]]},box(0,0,.5,.2),box(0,.2,1,.38),
   box(.5,.58,.5,.22),box(0,.58,.5,.22),box(0,.8,1,.2)];
 const slanted = [box(.5,0,.5,.3),box(0,0,.5,.3),
   {...box(0,.3,1,.35),corners:[[0,0],[1,0],[1,(.61-.3)/.35],[0,1]]},
   {...box(.07,.37,.34,.205),insetOf:3},
   {...box(.5,.61,.5,.39),corners:[[0,(.63-.61)/.39],[1,0],[1,1],[0,1]]},
   {...box(0,.63,.5,.37),corners:[[0,(.65-.63)/.37],[1,0],[1,1],[0,1]]}];
 const intersectingInset = slanted.map((frame,i)=>i===3?{...frame,y:.52}:frame);
 const movesCrossing = experimentalLayout(6,'tall_right_middle');
 const squeezed = [box(.5,0,.5,.2),box(0,0,.5,.2),box(.65,.2,.35,.57),
   box(0,.2,.65,.57),box(.5,.77,.5,.23),box(0,.77,.5,.23)];
 const twoColumns = experimentalLayout(6,'two_columns');
 const nearGrid = twoColumns.map((frame,i)=>({...frame,y:[0,.34,.67][Math.floor(i/2)],h:[.34,.33,.33][Math.floor(i/2)]}));
 const alternative = frames => ({frames,reason:'山場を広く、準備と反応を小さく置く。'});
 const camera = '床から強く見上げる超広角のダッチアングル。奥の顔と手前の手を一緒に見せる。';
 const authoredBody = panels(6).replace(/^PageComposition:.*\n/,'').replace(
   /(\[3コマ目:[^\n]+\n\[EMOTION:[^\n]+\n)\[Camera:[^\n]+/,
   '$1[Camera: '+camera+']');
 const initial = {
  layout:'two_columns',reason:'一枚ずつの札を配置して読む。',heroPanels:[3],
  foregrounds:[],breakouts:[{panel:3,into:5,part:'Aの袖口から続く手',timing:'separate_moment'}],bleed:[],
 };
 const cases = [
  {name:'safe candidate after a changed edge',candidates:[movesCrossing,safe],expected:safe},
  {name:'valid slanted edge and inset after an intersecting inset',candidates:[intersectingInset,slanted],expected:slanted},
  {name:'inset crossing its parent is rejected',candidates:[intersectingInset],rejectGrid:true},
  {name:'fixed six-panel full-auto response',fixed:true,candidates:[safe],expected:safe},
  {name:'near grid represented as free coordinates',initial:{layout:'free',frames:nearGrid},candidates:[safe],expected:safe},
  {name:'squeezed wide angle',candidates:[squeezed],rejectGrid:true},
  {name:'moved crossing point along the same edge',initial:{breakouts:[{...initial.breakouts[0],at:.9}]},candidates:[safe],rejectGrid:true},
  {name:'invalid candidate followed by a valid one',candidates:[[...safe.slice(0,5),safe[4]],safe],expected:safe},
  {name:'declared equal layout',topic:'均等な2×3で割る。会館で札を揃える。',candidates:[safe],expected:twoColumns},
  {name:'model-only restraint cannot override a default non-grid requirement',initial:{restraintReason:'同一構図と同じ大きさの反復を理由とする。'},candidates:[safe],rejectGrid:true},
  {name:'primary is already an irregular layout',initial:{layout:'free',frames:safe},candidates:[movesCrossing],expected:safe},
  {name:'no safe candidate reports the grid to STEP2 validation',candidates:[],rejectGrid:true},
 ];
 for(const entry of cases) {
  const page={...initial,...entry.initial,layoutCandidates:entry.candidates.map(alternative)};
  const draft='PageComposition: '+JSON.stringify(page)+'\n'+authoredBody;
  const blocks = validation.getScenarioPanelBlocks(authoredBody);
  const structured = {
   ...fixedDraft(6),
   pageComposition: JSON.stringify(page),
   panels: Object.fromEntries(blocks.map(({num,header,text})=>[
    'panel_'+num,{heading:'展開',script:text.slice(header.length).trim()},
   ])),
  };
  let generations=0;
  setFixtureResponse(async prompt=>{
   if(prompt.includes('構成監査'))return {text:JSON.stringify(reviewFor(6)),model:'fixture'};
   generations++;
   assert.match(prompt,/layoutCandidates/);
   assert.doesNotMatch(prompt,/候補は出力せず/);
   return {text:entry.fixed ? JSON.stringify(structured) : 'Topic: 札\nScenario:\n'+draft,model:'fixture'};
  });
  const pending=provider.generateScenario({...args,...mode,manualTopic:entry.topic??args.manualTopic,
   ...(entry.fixed?{autoSelectPanelCount:true,fixedPanelCount:6}:{})});
  if(entry.rejectGrid) {
   await assert.rejects(pending,{code:'PAGE_COMPOSITION_CONTRACT',message:/格子状/},entry.name);
   continue;
  }
  const result=await pending.catch(cause=>{throw new Error(entry.name,{cause});});
  assert.equal(generations,1,entry.name);
  if (entry.fixed) assert.deepEqual(validation.getScenarioPanelBlocks(result.scenario).map(p=>p.text.trim()),
   blocks.map(p=>p.text.trim()),entry.name);
  else assert.equal(result.scenario.replace(/^PageComposition:.*\n/,''),authoredBody,entry.name);
  assert.ok(result.scenario.includes(camera),entry.name);
  const accepted=readPageComposition(result.scenario,6);
  const frames=pageCompositionRects({count:6,layout:accepted.layout,composition:accepted});
  assert.deepEqual(frames.map(({x,y,w,h})=>[x,y,w,h].map(n=>+n.toFixed(4))),
    entry.expected.map(({x,y,w,h})=>[x,y,w,h].map(n=>+n.toFixed(4))),entry.name);
  assert.deepEqual(frames.map(({corners,insetOf})=>[corners,insetOf]),
    entry.expected.map(({corners,insetOf})=>[corners,insetOf]),entry.name);
  assert.equal(breakoutEdge(frames[2],frames[4]),'bottom',entry.name);
  assert.equal(breakoutEdge(frames[4],frames[2]),'top',entry.name);
  assert.doesNotMatch(result.scenario,/layoutCandidates/,entry.name);
 }
});


test('ordinary pages and every book page author completed speech with the same endings before approval', async () => {
  const {DRAFT_SPOKEN_ENDINGS} = await server.ssrLoadModule('/src/lib/bubble-text.js');
  for (const scenarioMode of ['four-panel', 'experimental-manga', 'book-page-1-continue', 'book-page-3-continue', 'book-page-4-final']) {
    const prompt = prompts.getScenarioPrompt({...args, scenarioMode, bookOutlineExpansion: true});
    assert.ok(prompt.includes(DRAFT_SPOKEN_ENDINGS), scenarioMode);
    assert.match(prompt, /各ページの最終コマ/);
    assert.match(prompt, /「いいよ……。」/);
    assert.match(prompt, /「行く？」を「行く。」へ変えない/);
    assert.match(prompt, /閉じ括弧の内側/);
    assert.match(prompt, /タイトル・人名札・擬音、同じ文が次の吹き出しや行に続く途中/);
    assert.doesNotMatch(prompt, /終止記号（単読で文末になれる）|同じ文末表現が3セリフ以上連続してはならない/);
  }
  const original = panels(4);
  assert.ok(enhancement.buildScenarioEnhancementPrompt({scenario: original, selectedCategories: ['dialogue']}).includes(DRAFT_SPOKEN_ENDINGS));
  assert.ok(!enhancement.buildScenarioEnhancementPrompt({scenario: original, selectedCategories: ['background']}).includes(DRAFT_SPOKEN_ENDINGS));
});
