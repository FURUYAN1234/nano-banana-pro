import test from 'node:test';
import assert from 'node:assert/strict';
import {applyMangaActionBalance,buildMangaActionBalanceReviewInstruction,readMangaActionBalanceSfxPanels} from '../src/lib/manga-action-balance.js';

const quiet='静かな会話。人物が紙を置く。';
const chase='人物が一歩踏み込み、手前を走って追う。次のカットの画面上端の空きを残す。';
const leap='人物が身を投げ出して受け取る。';
const reserve='人物が短く駆け寄る。天井側は他の物を置かず、空きを残す。';
const quoted='「駆け出す」「足音」と書いた札を置く。';
const metadata='[MANGA BACKGROUND: AUTO] Allow scenery only where needed.';
const actionLabels=/^ACTION BALANCE（非印字）:[^\r\n]+\r?\n/m;

function scenario(actions,header='') {
 return [header,...actions.map((action,index)=>`[${index+1}コマ目]\n[Camera: 走る人物を想像させる広角]\n状況: ${action}\n人物「もっと走る！」`)].filter(Boolean).join('\n');
}

function compiled(actions,{native=false,header=metadata}={}) {
 const frames=actions.map((action,index)=>{
  const n=index+1;
  return native
   ? `[PAGE FRAME P${n} | RIGHT]\nrect={"x":0,"y":0,"w":.5,"h":.5}; source beat=${n}; kind=anchor;\nCamera: 左上から; Style: NORMAL; Action: ${action}\nDialogue: B1="台詞${n}"\n[END PAGE FRAME P${n}]`
   : `## Panel ${n}\nCamera: Cameraに「足音」を含む\nAction (Visual ONLY, non-dialogue; do NOT render quoted words as visible text unless this action explicitly says signage): ${action}\nDialogue (ONLY inside bubbles): 「台詞${n}」`;
 });
 return header+'\n'+frames.join('\n\n');
}

for(const native of [false,true])test(`${native?'native frames':'ordinary panels'} allow composition balance only on staged action beats`,()=>{
 const actions=[quiet,quoted,chase,leap,reserve];
 const prompt=compiled(actions,{native});
 const result=applyMangaActionBalance(prompt,scenario(actions));
 assert.match(result,/^ACTION BALANCE（非印字）: 描き文字可=P3; 絵のみ=P4。/m);
 assert.match(result,/片側が大きく空き集中線だけで重心が偏る時に限り/);
 assert.match(result,/補いは一種類と小さな添えまで/);
 assert.equal(result.replace(actionLabels,''),prompt);
 assert.equal(applyMangaActionBalance(result,scenario(actions)),result);
 assert.deepEqual(readMangaActionBalanceSfxPanels(result),[3]);
 const review=buildMangaActionBalanceReviewInstruction(result);
 assert.match(review,/P3 may include one short Japanese sound_effect/);
 assert.match(review,/Its absence is allowed/);
 assert.doesNotMatch(review,/P4 may/);
 assert.equal(buildMangaActionBalanceReviewInstruction(prompt),'');
});

test('conditional drawing respects simplified mode, explicit lettering policies, and physical source limits',()=>{
 const actions=[quiet,'人物が壁へぶつかる。',leap,chase];
 const original=scenario(actions);
 const printPolicy='- TEXT POLICY: Draw ONLY the specified title, speech-bubble dialogue, and watermarks. Do NOT draw random labels, SFX, captions, or extra text.';
 const prompt=compiled(actions,{header:`[MANGA BACKGROUND: SIMPLIFIED] Lower only optional background detail.\n${printPolicy}`});
 const result=applyMangaActionBalance(prompt,original);
 assert.match(result,/描き文字可=P2,P4; 絵のみ=P3/);
 assert.match(result,/panel-scoped ACTION BALANCE allowance/);
 assert.doesNotMatch(result,/Do NOT draw random labels, SFX/);
 const noPrint=applyMangaActionBalance(prompt,scenario(actions,'演出: ページ全体の印字は指定の台詞のみ。'));
 assert.match(noPrint,/描き文字可=なし; 絵のみ=P2,P3,P4/);
 assert.ok(noPrint.includes(printPolicy));
 assert.equal(applyMangaActionBalance(prompt,scenario(actions,'演出: 全コマ無音。')),prompt);
 const detailed=compiled(actions,{header:'[MANGA BACKGROUND: DETAILED] Preserve scenery.'});
 assert.equal(applyMangaActionBalance(detailed,original),detailed);
});

test('explicit effects and reserved space stay authored, including final-prompt edits',()=>{
 const actions=[quiet,'走らずに立ち止まる。',chase,reserve];
 const base=compiled(actions,{header:'[MANGA BACKGROUND: AUTO] Optional scenery.\n演出の希望（非印字）: 演出を追加しない。'});
 assert.equal(applyMangaActionBalance(base,scenario(actions)),base);
 const prompt=compiled(actions);
 const authored=scenario(actions).replace('次のカットの画面上端の空きを残す。','演出: 足元に描き文字「トン」を一回だけ。');
 assert.equal(applyMangaActionBalance(prompt,authored),prompt);
 const authoredShort=scenario(actions).replace('次のカットの画面上端の空きを残す。','\n演出: 足元に「トン」を一回だけ。');
 assert.equal(applyMangaActionBalance(prompt,authoredShort),prompt);
 const edited=compiled([quiet,quiet,quiet,reserve]);
 assert.equal(applyMangaActionBalance(edited,scenario(actions)),edited);
 const malformed=prompt.replace('## Panel 3','## Panel 2');
 assert.equal(applyMangaActionBalance(malformed,scenario(actions)),malformed);
 const single=`Camera: 走る人。\nAction: ${chase}`;
 assert.equal(applyMangaActionBalance(single,scenario(actions)),single);
});

test('forceful contact stays eligible when the image action paraphrases it, while a quiet stop stays quiet',()=>{
 const beats=[quiet,'一歩を踏み出して足を止める。相手の答えを待つ。','足元の木板を軋ませるほど力強く踏み出す。次のコマの空きを受けにする。',quiet];
 const frames=[quiet,beats[1],'足場を踏みしめて手前に迫る。隣のコマに靴がかかる。',quiet];
 const prompt=compiled(frames,{native:true});
 const result=applyMangaActionBalance(prompt,scenario(beats));
 assert.deepEqual(readMangaActionBalanceSfxPanels(result),[3]);
 assert.match(result,/強い動作は太く大きく、動線に傾けた筆圧ある描き文字/);
 assert.match(result,/既存の前景と効果・受け枠の空き/);
 assert.equal(result.replace(actionLabels,''),prompt);
});

test('independent no-lettering, silence and fixed foreground lines are scoped to the authored action panel',()=>{
 const actions=[quiet,chase,chase,quiet];
 const prompt=compiled(actions);
 const original=scenario(actions);
 const insert=(text,line)=>text.replace('[3コマ目]',`[3コマ目]\n${line}`);
 const visualOnly=applyMangaActionBalance(prompt,insert(original,'- 擬音なし。'));
 assert.match(visualOnly,/描き文字可=P2; 絵のみ=P3/);
 const silent=applyMangaActionBalance(prompt,insert(original,'【無音】'));
 assert.match(silent,/描き文字可=P2; 絵のみ=なし/);
 const fixedForeground=applyMangaActionBalance(prompt,insert(original,'前景は柵だけに限定する。'));
 assert.match(fixedForeground,/描き文字可=P2; 絵のみ=なし/);
 const fixedEffect=applyMangaActionBalance(prompt,insert(original,'効果音: デッキの「ギッ」を一度。'));
 assert.match(fixedEffect,/描き文字可=P2; 絵のみ=なし/);
 const edited=applyMangaActionBalance(prompt.replace('## Panel 3','## Panel 3\n無音'),original);
 assert.match(edited,/描き文字可=P2; 絵のみ=なし/);
});

test('a physical step that strains the floor qualifies in both the source and the compiled frame',()=>{
 const sourceStep='手前へと踏み出された右脚の作業靴は、床の金属格子を軋ませるほどの重みがある。靴の輪郭が斜めの左辺を越える。';
 const frameStep='【合致焦点：低位置から踏み出す右脚】床の金属スリットを軋ませて力強く踏み出された右脚の安全靴が手前に迫る。P4右側背景の余白手前へ重なる。';
 const receiver='足場を踏みしめる。画面右の余白はそのまま残す。';
 const original=scenario([quiet,quiet,sourceStep,receiver,quiet]);
 const prompt=compiled([quiet,quiet,frameStep,receiver,quiet],{native:true});
 const result=applyMangaActionBalance(prompt,original);
 assert.match(result,/^ACTION BALANCE（非印字）: 描き文字可=P3; 絵のみ=なし。/m);
 assert.deepEqual(readMangaActionBalanceSfxPanels(result),[3]);
 assert.equal(result.replace(actionLabels,''),prompt);
 const letteringOff=original.replace('[3コマ目]','[3コマ目]\n擬音なし。');
 assert.match(applyMangaActionBalance(prompt,letteringOff),/描き文字可=なし; 絵のみ=P3。/);
 const authored=original.replace('[3コマ目]','[3コマ目]\n演出: 足元に描き文字「ギッ」を一度。');
 assert.equal(applyMangaActionBalance(prompt,authored),prompt);
 const silence=original.replace('[3コマ目]','[3コマ目]\n無音。');
 assert.equal(applyMangaActionBalance(prompt,silence),prompt);
});

test('a forceful step without audible contact permits visual balance only',()=>{
 const action='勢いよく右足を踏み出し、身を屈める。';
 const original=scenario([quiet,action,quiet,quiet]);
 const prompt=compiled([quiet,action,quiet,quiet],{native:true});
 assert.match(applyMangaActionBalance(prompt,original),/描き文字可=なし; 絵のみ=P2。/);
 const silentShoe='音を立てず、力強く左足を踏み出す。';
 const noImpact=compiled([quiet,silentShoe,quiet,quiet],{native:true});
 assert.match(applyMangaActionBalance(noImpact,scenario([quiet,silentShoe,quiet,quiet])),/描き文字可=なし; 絵のみ=P2。/);
});

test('an ordinary step, a figure of speech, and a declined step gain no action allowance',()=>{
 const actions=[
  '右足を一歩踏み出して立ち止まる。',
  '新しい暮らしへ向けて力強く一歩を踏み出す。',
  '床に映る靴の影を見て、変革へ向けて力強く踏み出す。',
  '床の格子を軋ませてまで右足を踏み出さず、立ったまま考える。',
  '右足で力強く踏み出すふりだけをする。',
 ];
 const prompt=compiled(actions,{native:true});
 assert.equal(applyMangaActionBalance(prompt,scenario(actions)),prompt);
});


test('the matching beat can keep visual balance when the drawn step paraphrases its forceful contact',()=>{
 const staged='手前へと踏み出された右脚の作業靴は、床の金属格子を軋ませるほどの重みがある。';
 const drawn='力強い対角線のパースを伴って全身で踏み出す。踏み出された右脚の靴底が手前に迫る。輪郭はP4右側背景の手前に重なる。';
 const receiver='足場を踏みしめる。画面右の余白はそのまま残す。';
 const original=scenario([quiet,quiet,staged,receiver,quiet]);
 const prompt=compiled([quiet,quiet,drawn,receiver,quiet],{native:true});
 const adjusted=applyMangaActionBalance(prompt,original);
 assert.match(adjusted,/^ACTION BALANCE（非印字）: 描き文字可=なし; 絵のみ=P3。/m);
 assert.equal(adjusted.replace(actionLabels,''),prompt);
 assert.deepEqual(readMangaActionBalanceSfxPanels(adjusted),[]);
 const incidentalSound=prompt.replace(drawn,drawn+'手元の装置が音を立てる。');
 assert.match(applyMangaActionBalance(incidentalSound,original),/描き文字可=なし; 絵のみ=P3。/);
 const directStep=prompt.replace(drawn,'右足を力強く踏み出す。手元の装置が音を立てる。');
 assert.match(applyMangaActionBalance(directStep,original),/描き文字可=なし; 絵のみ=P3。/);
 const otherBeat=prompt.replace('source beat=3;','source beat=2;');
 assert.equal(applyMangaActionBalance(otherBeat,original),otherBeat);
});

test('force from the source beat cannot replace missing, figurative, or explicitly quiet action in the frame',()=>{
 const staged='勢いよく右足を踏み出し、硬い床を踏みしめる。';
 const original=scenario([quiet,staged,staged,staged,staged,staged,staged]);
 const frames=[quiet,
  '測定器を構えて、相手を見つめる。',
  '靴の影を眺め、未来へ向けて力強く踏み出す。',
  'そっと右足を踏み出す。',
  '右足を踏み出さずに待つ。',
  '全身で踏み出す。踏み出された右脚が見える。静かな間。',
  '右足を踏み出す直前に止まる。',
 ];
 const compiledPrompt=compiled(frames,{native:true});
 assert.equal(applyMangaActionBalance(compiledPrompt,original),compiledPrompt);
 const ordinary='右足を踏み出す。';
 const withOrdinary=compiled([quiet,ordinary],{native:true});
 assert.equal(applyMangaActionBalance(withOrdinary,scenario([quiet,ordinary])),withOrdinary);
});
