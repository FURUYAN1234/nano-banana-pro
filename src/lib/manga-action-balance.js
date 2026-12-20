import { hasScriptedSfx } from './manga-sfx.js';
import { readMangaBackgroundMode } from './render-options.js';
import { getScenarioPanelBlocks } from './scenario-validation.js';

const balanceLabel = 'ACTION BALANCE（非印字）:';
const heavyFootfall = /踏みしめ|(?:床|地面|足場|格子|板|階段)を(?:きし|軋)ま[せす]/iu;
const actionMotion = /踏み込[むみん]|踏み切[るりっ]|駆け(?:出|込|寄|抜|上|下|る|っ)|走(?:り|る|っ)|跳(?:び|ね|ぶ)|飛び(?:込|降|上|かか)|身を投げ出|突進|飛散|飛び散|衝突|ぶつか[るりっ]|叩き(?:つけ|付け|込)|蹴[るりっ]|振り(?:下ろ|抜|回)|\b(?:runs?|running|sprints?|leaps?|jumps?|lunges?|slams?|crashes?|kicks?)\b/iu;
const soundContact = /踏み込[むみん]|踏み切[るりっ]|足音|着地|床を蹴|蹴[るりっ]|衝突|ぶつか[るりっ]|叩き(?:つけ|付け|込)|音を(?:立て|鳴ら|響か)|\b(?:footsteps?|lands?|slams?|crashes?|kicks?|thuds?)\b/iu;
const stepOut = /踏み出[すしさ]/u;
const physicalStep = /(?:足|脚|靴|つま先|かかと|踵)(?:を|で|から)[^、。！？；;\r\n]{0,12}踏み出[すしさ]|踏み出(?:す|した|された|させた)\s*(?:[左右両片]?(?:足|脚)|靴|ブーツ)|(?:全身で|身体ごと|体ごと)\s*踏み出[すしさ]/u;
const forcefulStep = /(?:力強く|勢いよく|強く|激しく|荒々しく|重く)\s*(?:[左右両]?(?:足|脚)を\s*|一歩を?\s*)?踏み出[すしさ]|(?:力強い|勢いのある|激しい|重い)踏み出し/u;
const gentleStep = /(?:静かに|そっと|ゆっくり|慎重に|おずおずと)\s*(?:(?:[左右両片]?(?:足|脚)|一歩)を?\s*)?踏み出[すしさ]/u;
const floorSound = /(?:床|地面|路面|足場|格子|板|石畳|階段)(?:の[^、。！？；;を\r\n]{1,20})?(?:を(?:きし|軋)ま[せす]|が(?:きし|軋)[むみん])/u;
const audibleStep = /足音|音を(?:立て|たて|鳴ら|響か)/u;
const mutedStep = /足音(?:は|も|を)?(?:なし|無し|なく|立て(?:ない|ず)|聞こえ(?:ない|ず))|音を(?:立て|たて)(?:ない|ず)|音を殺し|(?:きし|軋)ま[せさ](?:ない|ず)/u;
const silentBeat = /無音|静寂|静かな間|余韻を残す|\b(?:soundless|in silence|quiet pause)\b/iu;
const noNewEffects = /(?:演出|効果|描写|小物)(?:は|を)?\s*(?:追加しない|足さない|増やさない)|(?:静止|静けさ)(?:を|は)(?:崩さない|優先|保つ)|\b(?:no additional effects|no embellishments|keep the pause)\b/iu;
const noNewLettering = /(?:擬音|効果音|描き文字|文字)(?:[・、/／やと](?:擬音|効果音|描き文字|文字))*(?:は|を|も)?\s*(?:なし|無し|禁止|不要|入れない|描かない|加えない|足さない)|(?:印字|文字は|書く文字は)[^。\r\n]{0,32}(?:台詞|題字|指定|原文|既存|クレジット)[^。\r\n]{0,16}(?:のみ|だけ|限る)|\b(?:no|without) (?:sfx|sound effects|lettering|additional text)\b/iu;
const establishedEffect = /(?:前景|背景|画面|構図|効果)[^。\r\n]{0,20}(?:を|は)(?:[「『][^」』]*[」』])?[^。\r\n]{0,22}(?:のみで構成|だけで仕上げ|だけに限定)|(?:擬音|効果音|描き文字|SFX)\s*[:：]/iu;
const quietSpace = /(?:余白|空白|空き|白地|余韻)(?:を|は)\s*(?:意図的に|あえて|そのまま|大きく)?(?:残す|保つ|維持|埋めない)|(?:大きな余白|空白)を(?:意図的に|あえて)確保|\b(?:keep (?:the |this )?(?:negative space|area empty)|intentional negative space)\b/iu;
const anotherPanel = /(?:次|隣|別|受け側)の?(?:コマ|カット|場面)|(?:受けコマ|受け枠|受入枠)|\b(?:the next panel|receiving frame)\b/iu;
const userDirection = /^演出の希望（非印字）:[ \t]*([^\r\n]*)/gm;
const stageLine = /^[ \t]*(?:状況(?:演出)?|演出|動作|Action)\s*[:：][^\r\n]*/gmi;
const standaloneDirection = /^[ \t]*(?:[-*][ \t]*)?(?:[\[【][ \t]*)?(?:無音|静寂|(?:擬音|効果音|描き文字|印字|文字|前景)(?=[:：はをも\s]|なし|無し|禁止|不要))[^\r\n]*/gmu;

function proseClauses(prose) {
  return prose.replace(/「[^」]*」|『[^』]*』|“[^”]*”|"[^"\r\n]*"/gu,'').split(/[。！？!?\r\n]+/u);
}

const inactiveMotion = /ふりを(?:する|した)|動くまね|(?:走る|跳ぶ|蹴る|踏み込む|踏み出す)(?:こと|動作)?を?(?:しない|やめる|禁止)|踏み出す(?:ふり|まね|真似|直前|寸前)|踏み出[させ](?:な(?:い|かった)|ず|ぬ)|(?:踏み込ま|踏みしめ|飛び込ま|飛び出さ|跳ば|走ら|駆け出さ|蹴ら|ぶつから|軋ませ)(?:ない|ず)|\b(?:does not|did not|no) (?:run|jump|lunge|kick)\b/iu;

function readMotionEvidence(prose) {
  const evidence = {visual:false,sound:false,step:false,stepSound:false,emphaticStep:false,embodiedStep:false};
  for (const clause of proseClauses(prose)) {
    if(inactiveMotion.test(clause)) continue;
    const floorContact = floorSound.test(clause);
    const embodied = physicalStep.test(clause);
    const step = stepOut.test(clause)&&(floorContact||embodied||clause.includes('足音'));
    const silentStep = step&&mutedStep.test(clause);
    const audible = step&&!silentStep&&(floorContact||audibleStep.test(clause));
    const forceful = step&&forcefulStep.test(clause);
    const heavy = heavyFootfall.test(clause);
    evidence.visual ||= actionMotion.test(clause)||heavy||audible||forceful;
    evidence.sound ||= !silentStep&&(soundContact.test(clause)||heavy||audible);
    evidence.step ||= step;
    evidence.stepSound ||= step&&!silentStep&&(audible||heavy);
    if(step&&!gentleStep.test(clause)) {
      evidence.emphaticStep ||= forceful||(!silentStep&&floorContact);
      evidence.embodiedStep ||= embodied;
    }
  }
  return evidence;
}

function reservesSpace(prose) {
  return proseClauses(prose).some(clause=>!anotherPanel.test(clause)&&quietSpace.test(clause));
}

function readFrameAction(frame) {
  return frame.match(/^(?:Inside this frame — )?Camera:[^\r\n]*?; Style: [^\r\n]*?; Action: ([^\r\n]*)/m)?.[1]
    ??frame.match(/^Action(?: \([^\r\n]*\))?:[ \t]*([^\r\n]*)/m)?.[1]??'';
}

function getActionBalanceScope(prompt,scenario) {
  const blocks=getScenarioPanelBlocks(scenario);
  const heading=/^(?:\[PAGE FRAME P(\d+) \|[^\r\n]*\]|## Panel (\d+)[ \t]*)\r?\n/gm;
  const frames=[...prompt.matchAll(heading)];
  if(blocks.length<2||frames.length<2||frames.some((frame,index)=>Number(frame[1]??frame[2])!==index+1)) return null;
  const header=scenario.slice(0,scenario.indexOf(blocks[0].header));
  const global=[header,...Array.from(prompt.matchAll(userDirection),match=>match[1])].join('\n');
  if(silentBeat.test(global)||noNewEffects.test(global)||reservesSpace(global)) return null;
  const noPageLettering=noNewLettering.test(global);
  const audible=[], visual=[];
  for (const [index,match] of frames.entries()) {
    const frame=prompt.slice(match.index+match[0].length,frames[index+1]?.index);
    const action=readFrameAction(frame);
    const sourceNumber=Number(frame.match(/^rect=[^\r\n]*; source beat=(\d+);/m)?.[1]??index+1);
    const source=blocks.find(block=>block.num===sourceNumber)?.text;
    if(!source) continue;
    const staging=[...source.matchAll(stageLine)].map(result=>result[0]).join('\n');
    const staged=readMotionEvidence(staging);
    const drawn=readMotionEvidence(action);
    const supportedByBoth=staged.visual&&drawn.visual;
    // The image prompt may shorten a staged impact to the same bodily motion.
    // The source beat can still support visual balance. Sound needs its own evidence.
    if(!supportedByBoth&&!(staged.emphaticStep&&drawn.embodiedStep)) continue;
    const independent=[...`${source}\n${frame}`.matchAll(standaloneDirection)].map(result=>result[0]).join('\n');
    const intent=`${staging}\n${action}\n${independent}`;
    if(silentBeat.test(intent)||noNewEffects.test(intent)||reservesSpace(intent)||hasScriptedSfx(intent)||establishedEffect.test(intent)) continue;
    const sharedSound=staged.step&&drawn.step
      ?staged.stepSound&&drawn.stepSound
      :staged.sound&&drawn.sound;
    const letterAllowed=supportedByBoth&&sharedSound&&!noPageLettering&&!noNewLettering.test(intent);
    (letterAllowed?audible:visual).push(`P${index+1}`);
  }
  return audible.length||visual.length?{audible,visual,firstFrame:frames[0].index}:null;
}

export function readMangaActionBalanceSfxPanels(prompt) {
  const matched=String(prompt??'').match(/^ACTION BALANCE（非印字）: 描き文字可=(P\d+(?:,P\d+)*);/m);
  return matched?matched[1].split(',').map(label=>Number(label.slice(1))):[];
}

export function buildMangaActionBalanceReviewInstruction(prompt) {
  const panels=readMangaActionBalanceSfxPanels(prompt);
  return panels.length? `\nAUTHORIZED ACTION LETTERING: ${panels.map(panel=>`P${panel}`).join(', ')} may include one short Japanese sound_effect by the visible action source, outside speech balloons, when needed for composition. Its absence is allowed. Do not count appropriate standalone lettering there as extra_text, speech or a caption. Still check exact dialogue, authored text and readable artwork. This permission does not cover other panels, invented sounds, extra speech or obscured content.`:'';
}

export function applyMangaActionBalance(prompt,scenario) {
  if(typeof scenario!=='string'||prompt.includes(balanceLabel)||readMangaBackgroundMode(prompt)==='detailed') return prompt;
  const scope=getActionBalanceScope(prompt,scenario);
  if(!scope) return prompt;
  const {audible,visual,firstFrame}=scope;
  const label=`${balanceLabel} 描き文字可=${audible.join(',')||'なし'}; 絵のみ=${visual.join(',')||'なし'}。`;
  const lettering=audible.length?'描き文字可のコマで、明確な音源があり、動きが読める時だけ短い和文擬音を音源脇に一つ。強い動作は太く大きく、動線に傾けた筆圧ある描き文字で。台詞や吹き出しは増やさない。':'描き文字は追加しない。';
  const direction=`${label} 必要な背景を残して間引いた後、片側が大きく空き集中線だけで重心が偏る時に限り調整。${lettering} 音や文字が合わなければ、既出の物から自然に飛ぶ少量の破片・粒、または同じ視点・奥行きの既出前景で補う。補いは一種類と小さな添えまで。物や出来事は足さない。意図した余白・既存の前景と効果・受け枠の空き・視線・台詞・接触を守る。明示の背景・擬音・印字制約、Cameraと画風を優先。`;
  const prefix=prompt.slice(0,firstFrame);
  const suffix=prompt.slice(firstFrame);
  const scopedPrompt=text=>audible.length?text.replace(
    /^([ \t]*(?:- TEXT POLICY: )?)Draw ONLY the specified title, speech-bubble dialogue, and watermarks\. Do NOT draw random labels, SFX, captions, or extra text\.$/m,
    '$1Draw the specified title, dialogue and watermarks. A short visual sound effect may appear only within this panel-scoped ACTION BALANCE allowance or as already scripted. No random labels, extra captions or speech.',
  ):text;
  return `${scopedPrompt(prefix)}${direction}\n${scopedPrompt(suffix)}`;
}
