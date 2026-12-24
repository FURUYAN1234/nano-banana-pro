import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from 'vite';
import {extractCastLimitRule} from '../src/lib/panel-utils.js';
const names=rule=>[...(rule.match(/CAST COUNT:[^\n]*/)?.[0]||'').matchAll(/\[([^\]]+)\]/g)].map(m=>m[1]).sort();
const cast='## ユウ\n## ナオ\n## ケイ';

test('filming or looking toward the incoming action does not require a second actor',()=>{
  const text='状況: ナオがユウのキャッチを撮り続ける。目はユウへ向き、胴もユウの飛び込む方向へ傾く。コマ右側の空きにユウの胴と肩がコマ3から連続して重なり、ナオの顔は隠さない。';
  const count=value=>names(extractCastLimitRule(value,cast,{compact:true,overlayCast:['ユウ']}));
  assert.deepEqual(count(text),['ナオ']);
  assert.deepEqual(count('状況: ナオは目をユウへ向け、口を開く。'),['ナオ']);
  assert.deepEqual(count(text+'別時点のユウは隣に立つ。'),['ナオ','ユウ']);
  assert.deepEqual(count('状況: ナオがユウの顔を撮る。ユウは椅子に座る。'),['ナオ','ユウ']);
});

test('an incoming contour after the border phrase belongs to its source, including a short name',()=>{
  const people='## 野上修平（修平）\n## ナオ';
  const options={compact:true,overlayCast:['野上修平']};
  const count=(text,opts=options)=>names(extractCastLimitRule('状況: ナオが驚く。'+text+'\nセリフなし',people,opts));
  const text='画面左側の背景と枠線には、前の大コマから続く修平の肩と胴が重なり、ナオの顔は見通せる。';
  assert.deepEqual(count(text),['ナオ']);
  assert.deepEqual(count('小コマの左端に、野上修平の肩が重なる。'),['ナオ']);
  assert.deepEqual(count(text+'別の時点の修平がこちらを向く。'),['ナオ','野上修平']);
  assert.deepEqual(count('前のコマから続く修平の肩の痛みをナオが診る。'),['ナオ','野上修平']);
  assert.deepEqual(count(text,{compact:true}),['ナオ','野上修平']);
});

test('a silent inset shows the object and one continuous incoming silhouette',()=>{
  const panel='[Camera: 机の真上から札に寄る。人物の映り込みなし。]\n'
    +'状況: ナオの札は机上に置かれたまま。札は誰も触らない。ユウの肩と黒髪だけが差し込みの左端に重なる。\nセリフなし';
  const options={compact:true,overlayCast:['ユウ'],scriptedNames:['ユウ']};
  const rule=extractCastLimitRule(panel,cast,options);
  assert.deepEqual(names(rule),[]);
  assert.match(rule,/LOCAL CAST SCOPE:[^\n]*\[ユウ\]/);
  assert.doesNotMatch(rule,/ABSENT[^\n]*\[ユウ\]/);
  assert.deepEqual(names(extractCastLimitRule(panel+'\n状況: 別時点のユウは机の向こうに立つ。',cast,options)),['ユウ']);
  assert.deepEqual(names(extractCastLimitRule(panel+'\n状況: ナオは札を取り上げる。',cast,options)),['ナオ']);
  assert.deepEqual(names(extractCastLimitRule(panel,cast,{compact:true})),['ユウ']);
});

test('an incoming foreground body is not another local actor, while actual local appearances stay',()=>{
  const foreign='パネル1から越えるユウの同じ身体は、ナオの顔と吹き出しを隠さない位置に通す。';
  const options={compact:true,overlayCast:['ユウ']};
  for(const text of [foreign,'コマ1からはみ出したユウの大きな全身は、小コマの顔を隠さない。','ユウの右脚が元コマの枠を越えて小コマへ通る。']){
    const rule=extractCastLimitRule('状況: '+text+'ナオは扉を開く。\nナオ「開いた」',cast,options);
    assert.deepEqual(names(rule),['ナオ'],text);
    assert.doesNotMatch(rule,/ABSENT:[^\n]*\[ユウ\]/);
  }
  for(const local of ['ユウはナオの横で扉を開く。','一方ユウはナオの横に立つ。','一方ユウは扉を越えてナオの横に立つ。','\nユウ「帰ろう」']){
    assert.deepEqual(names(extractCastLimitRule('状況: '+foreign+local+'\nナオ「開いた」',cast,options)),['ナオ','ユウ'],local);
  }
  assert.deepEqual(names(extractCastLimitRule('状況: '+foreign.replace('。','、一方ユウは扉を越えてナオの横に立つ。')+'\nナオ「開いた」',cast,options)),['ナオ','ユウ'],'an actual local action must survive in the same clause');
  assert.deepEqual(names(extractCastLimitRule('状況: '+foreign+'\nナオ「開いた」',cast,{compact:true})),['ナオ','ユウ'],'without authored ownership, the resolver must not invent an overlay');
});

test('actual stronger page normal validation removes only the receiving-scene overlay count and retains final reappearance',async()=>{
  const fixture=JSON.parse(readFileSync(new URL('./fixtures/foreground-local-cast-preimage.json',import.meta.url),'utf8'));
  const server=await createServer({appType:'custom',logLevel:'silent',server:{middlewareMode:true}});
  try{
    const m=await server.ssrLoadModule('/src/lib/experimental-manga.js');
    const source=structuredClone(fixture.source),before=JSON.stringify(source);
    const plan=m.validateExperimentalPlan(structuredClone(fixture.plan),source);
    assert.deepEqual(plan.expectedCast[0],fixture.plan.expectedCast[0]);
    assert.deepEqual(plan.expectedCast[1].names,fixture.plan.expectedCast[1].names.filter(n=>n!=='アカリ'));
    assert.deepEqual(plan.expectedCast[2],fixture.plan.expectedCast[2]);
    assert.ok(plan.expectedCast[2].names.includes('アカリ'));
    assert.deepEqual(plan.expectedDialogue,fixture.plan.expectedDialogue);
    assert.deepEqual(plan.panels.map(p=>p.camera),fixture.plan.panels.map(p=>p.camera));
    assert.equal(JSON.stringify(source),before);
    for(const colorMode of ['monochrome','color']){
      const prompt=m.buildExperimentalImagePrompt(plan,source,{colorMode,providerFamily:'chatgpt'});
      const p2=prompt.split('[PAGE FRAME P2 |')[1].split('[END PAGE FRAME P2]')[0];
      assert.match(p2,/LOCAL CAST SCOPE:[^\n]*\[アカリ\]/);
      assert.doesNotMatch(p2,/CAST COUNT:[^\n]*\[アカリ\]/);
      assert.doesNotMatch(p2,/ABSENT:[^\n]*\[アカリ\]/);
      assert.match(prompt,/PAGE DOMINANT FIGURE F1: アカリ/);
    }
  }finally{await server.close();}
});
test('foreign ownership covers incoming fragments, explicit aliases and silent scripted guests without suppressing their local speech',()=>{
  assert.deepEqual(names(extractCastLimitRule('状況: ユウの右脚が元コマの枠を越えてこのコマへ通る。ナオが扉を開く。\nナオ「開いた」',cast,{compact:true,incomingCast:['ユウ']})),['ナオ']);
  const aliased='## 天城ユウ（ユウ）\n## ナオ';
  assert.deepEqual(names(extractCastLimitRule('状況: パネル1から越えるユウの同じ身体は、ナオの顔を隠さない。\nナオ「開いた」',aliased,{compact:true,overlayCast:['天城ユウ']})),['ナオ']);
  const options={compact:true,scriptedNames:['客演者'],overlayCast:['客演者'],storyText:'客演者「先に行く」'};
  const action='状況: パネル1から越える客演者の大きな上半身は、ナオの顔を隠さない。';
  assert.deepEqual(names(extractCastLimitRule(action+'\nナオ「開いた」','## ナオ',options)),['ナオ']);
  assert.deepEqual(names(extractCastLimitRule(action+'\n客演者「帰ろう」\nナオ「開いた」','## ナオ',options)),['ナオ','客演者']);
});
test('longer registered names are not masked or counted as a shorter foreign owner',()=>{
  assert.deepEqual(names(extractCastLimitRule('状況: ユウは椅子で手を振る。ナオが立つ。','## 元ユウ\n## ナオ',{compact:true})),['ナオ','元ユウ'],'derived alias is preserved when the short name is not separately registered');
  for(const longer of ['元ユウ','城のユウ']){
    const castList=`## ユウ\n## ${longer}\n## ナオ`,options={compact:true,overlayCast:['ユウ'],scriptedNames:['ユウ']};
    for(const action of [`${longer}の右脚が枠を越えてこのコマへ通る。`,`${longer}は椅子で手を振る。`]){
      assert.deepEqual(names(extractCastLimitRule('状況: '+action+'ナオは扉を開く。\nナオ「開いた」',castList,options)),['ナオ',longer].sort(),action);
    }
    const foreign='パネル1から越えるユウの同じ身体は、ナオの顔を隠さない。';
    assert.deepEqual(names(extractCastLimitRule('状況: '+foreign+longer+'は椅子で手を振る。\nナオ「開いた」',castList,options)),['ナオ',longer].sort());
    assert.deepEqual(names(extractCastLimitRule('状況: '+foreign+longer+'は椅子で手を振る。\nユウ「帰ろう」\nナオ「開いた」',castList,options)),['ナオ','ユウ',longer].sort(),'actual local speech still establishes the short-name actor');
  }
});

test('a named reaction panel is a destination, not a second physical actor in the action shot',()=>{
  const count=text=>names(extractCastLimitRule('状況: ユウが跳ぶ。'+text,cast,{compact:true,scriptedNames:['ユウ']}));
  const crossing='胴と肩の輪郭が左辺を越え、ナオの反応コマの空きへ続く。';
  assert.deepEqual(count(crossing),['ユウ']);
  assert.deepEqual(count('前腕がナオのリアクションコマ右側の余白へ飛び出す。'),['ユウ']);
  assert.deepEqual(count('手がナオの反応コマへはみ出す。'),['ユウ']);
  assert.deepEqual(count('ナオは奥で撮影する。'+crossing),['ナオ','ユウ']);
  assert.deepEqual(count(crossing+'\nナオ「待って」'),['ナオ','ユウ']);
  assert.deepEqual(count('ナオの反応コマでナオが顔を上げる。'),['ナオ','ユウ']);
  assert.deepEqual(count('ナオの反応を見てユウが笑う。'),['ナオ','ユウ']);
});

test('a face described inside a photo is not a second physical body in the reaction shot',()=>{
  const rule=scene=>extractCastLimitRule('状況: ナオがスマホで写真を確認する。'+scene,cast,{compact:true,scriptedNames:['ユウ']});
  const photo='写真の中では、大きな飾りの間にユウの顔がすっぽり入り、両腕まで写っている。写真の顔はユウ本人の笑顔だ。';
  assert.deepEqual(names(rule(photo)),['ナオ']);
  assert.match(rule(photo),/SCRIPTED DEPICTED FIGURES: \[ユウ\]/);
  assert.deepEqual(names(rule('写真の中ではユウの顔が写っていない。ユウは隣にいる。')),['ナオ','ユウ']);
  assert.deepEqual(names(rule('写真の中ではユウの顔が見えるが、ユウは隣にもいる。')),['ナオ','ユウ']);
  assert.doesNotMatch(rule('写真の中ではユウの顔が写っていない。'),/SCRIPTED DEPICTED FIGURES: \[ユウ\]/);
  assert.deepEqual(names(rule(photo+'ユウは隣で笑っている。')),['ナオ','ユウ']);
  assert.deepEqual(names(rule('写真の中ではケイの顔が写る。ユウが隣で手を振る。')),['ナオ','ユウ']);
  assert.deepEqual(names(rule('写真の中では、ユウが写真を持ち、ナオの顔を見る。ユウは現場で笑う。')),['ナオ','ユウ']);
});
