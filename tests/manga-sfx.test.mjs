import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server=await createServer({appType:'custom',logLevel:'silent',server:{middlewareMode:true}});
try {
  const {getScenarioPrompt}=await server.ssrLoadModule('/src/lib/prompts.js');
  const {extractDialogueOnly,extractActionOnly}=await server.ssrLoadModule('/src/lib/panel-utils.js');
  const {buildMangaPrompt}=await server.ssrLoadModule('/src/lib/prompt-assembler.js');
  const native=await server.ssrLoadModule('/src/lib/experimental-manga.js');
  const {hasScriptedSfx,buildMangaSfxLettering}=await server.ssrLoadModule('/src/lib/manga-sfx.js');
  const castList='## ユウ\n- adult woman, short black hair';
  const panel=i=>`[${i}コマ目]\n[EMOTION: NORMAL]\n[Camera: 高い位置から斜めに俯瞰]\n状況: ユウが床を踏んで立ち止まる。\n演出: 足元の余白に描き文字「ダッ」を配置する。\nユウ「止まれ！」`;
  test('all ending families plan motivated SFX while honoring silence and factual events',()=>{
    for(const punchlineType of ['SeriousAction','GagAction','QuietAftermath','Explosion','SeriousDocumentary']) {
      const prompt=getScenarioPrompt({castList,punchlineType,inputMode:'manual',manualTopic:'床を蹴って駆け出し、最後は擬音なしで静かに止まる。',newsContext:'',searchTopicKeywords:'',customLocation:'',customOutfit:'',ragReactions:'',comedyTone:'HighTension',styleJson:null});
      assert.match(prompt,/擬音・描き文字の設計/);
      assert.match(prompt,/動き・衝撃・物音/);
      assert.match(prompt,/擬音なし.*最優先/);
      assert.match(prompt,/事実にない音や出来事を追加しない/);
    }
  });
  test('scenario output gives lettering its own optional staging line',()=>{
    for (const scenarioMode of ['four-panel', 'experimental-manga']) {
      const prompt = getScenarioPrompt({castList, scenarioMode, punchlineType:'SeriousAction', newsContext:'', searchTopicKeywords:'', customLocation:'', customOutfit:'', ragReactions:'', comedyTone:'HighTension', styleJson:null, inputMode:'manual', manualTopic:'机を叩いてから無音の間。'});
      assert.match(prompt, /状況: [^\n]+\n演出: [^\n]*描き文字[^\n]*\nキャラ名/);
    }
  });
  test('imported action without authored SFX still receives motivated lettering across render paths',()=>{
    const beat = i => `[${i}コマ目]\n[EMOTION: NORMAL]\n[Camera: 高い位置から斜めに俯瞰]\n状況: ${i===1?'ユウが机を叩く。':'無音の間。ユウは手を止める。'}\nセリフなし`;
    const input = {castList, scenario:Array.from({length:4}, (_,i)=>beat(i+1)).join('\n')};
    const nativeInput = {...input, scenario:input.scenario+'\n'+beat(5)+'\n'+beat(6)};
    const source = native.readExperimentalSource(nativeInput);
    const plan = {count:6, layout:'two_columns', reason:'机を叩く音と余韻', panels:source.panels.map(p=>({sourcePanel:p.id, kind:'anchor', camera:p.camera, action:p.text, dialogueIds:[], breakout:null}))};
    for (const providerFamily of ['chatgpt','gemini']) for (const colorMode of ['color','monochrome']) {
      const options = {...input, providerFamily, colorMode};
      for (const prompt of [buildMangaPrompt(options), native.buildExperimentalImagePrompt(plan, source, {...options, imageReferenceCount:0}), native.buildExperimentalImagePrompt(plan, source, options)]) {
        assert.ok(prompt.includes('音源が明らかな見せ場'), 'missing lettering direction for an imported script');
        assert.ok(prompt.includes('無音・文字なし'), 'missing silence override');
        assert.doesNotMatch(prompt, /Do NOT draw random labels, SFX|no labels\/narration\/SFX if unscripted/);
      }
    }
  });
  test('explicit SFX survive extraction without becoming dialogue or a speaker',()=>{
    const dialogue=extractDialogueOnly(panel(1),castList,{forImagePrompt:true,compactMetadata:true,separateMetadata:true});
    assert.match(dialogue,/止まれ！/);
    assert.doesNotMatch(dialogue,/ダッ|演出/);
    assert.match(extractActionOnly(panel(1),castList),/描き文字「ダッ」/);
  });
  test('automatic marks stay in their audible beat and respect silence at page or panel scope',()=>{
    const scene = '[1コマ目]\n状況: 戸を叩く。\nセリフなし\n[2コマ目]\n演出: 無音で戸を叩く。\n[3コマ目]\nユウ「足音が聞こえた？」';
    assert.match(buildMangaSfxLettering('Logline: 最後は静寂。\n'+scene), /SFX LETTERING: P1で/);
    assert.equal(buildMangaSfxLettering('演出: 全コマ擬音なし。\n'+scene), '');
    assert.equal(buildMangaSfxLettering('[1コマ目]\n[Camera: 足音に反応した顔の寄り]\n状況: ユウが振り返る。\nユウ「誰かが戸を叩いた。」'), '');
    const scripted='[1コマ目]\n演出: 掛け金の横に小さな描き文字「カチッ」。\nセリフなし';
    assert.match(extractActionOnly(scripted,castList), /描き文字「カチッ」/);
    assert.deepEqual(extractDialogueOnly(scripted,castList,{asEntries:true}), []);
  });
  test('generated staging shorthand authorizes drawn sound marks without treating speech as SFX',()=>{
    for(const line of ['演出: 札の進行方向に「ヒュッ」、二人のシューズが切り返す床に「キュッ」。','演出: 走る二人の足元に「ダッ」「ダッ」。','演出: 息の抜けに小さく「ゼエ」。']) assert.equal(hasScriptedSfx(line),true);
    for(const line of ['アカリ「ダッ！」','演出: 札に「休憩」を表示。','状況: 静かに止まる。']) assert.equal(hasScriptedSfx(line),false);
  });
  test('normal and native image paths retain explicit SFX and forbid speech/tail conversion',()=>{
    for(const colorMode of ['color','monochrome']) for(const providerFamily of ['chatgpt','gemini']) {
      const scenario='## タイトル: 足音\n'+Array.from({length:4},(_,i)=>panel(i+1)).join('\n');
      const normal=buildMangaPrompt({scenario,castList,colorMode,providerFamily,punchlineType:'SeriousAction'});
      assert.match(normal,/SFX LETTERING:/);
      assert.match(normal,/描き文字「ダッ」/);
      assert.doesNotMatch(normal,/Draw ONLY the specified title, speech-bubble dialogue, and watermarks/);
      assert.doesNotMatch(normal,/unless this action explicitly says handwriting/);
      const input={scenario:'## タイトル: 足音\n'+Array.from({length:6},(_,i)=>panel(i+1)).join('\n'),castList,colorMode};
      const source=native.readExperimentalSource(input);
      const plan={count:6,layout:'two_columns',reason:'足音を順に追う',panels:source.panels.map(p=>({sourcePanel:p.id,kind:'anchor',camera:p.camera,action:'ユウが止まる。',dialogueIds:p.dialogueIds,breakout:null}))};
      const prompt=native.buildExperimentalImagePrompt(plan,source,{...input,providerFamily,promptMaxChars:1});
      assert.match(prompt,/SFX LETTERING:/);
      assert.match(prompt,/描き文字「ダッ」/);
      assert.match(prompt,/never speech balloons or tails/);
      assert.match(prompt,/preserve Camera/);
    }
  });
} finally {await server.close();}
