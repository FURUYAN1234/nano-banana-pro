import { extractBubbleContracts, extractPanelCastContracts } from './image-quality-qa.js';
import { isMonochromePrompt } from './manga-render-mode.js';
import { getScenarioPanelBlocks } from './scenario-validation.js';
import { collectCastNameEntries, extractActionOnly, extractCastLimitRule, extractDialogueOnly, extractEmotionStyle } from './panel-utils.js';
import { pageCastScope } from './manga-page-composition.js';
import { isMonologueCaptionRoute } from './manga-monologue-lettering.js';
import { readRenderOptions } from './render-options.js';
import { readDirectionalBlurIntent } from './shared-image-quality.js';

export const REDRAW_SCRIPT_START = '各コマは次の台本の一瞬を絵にする。台詞・指定された作中の文字だけを印字し、話者・演出指示は印字しない。';
export const REDRAW_SCRIPT_END = '[END SOURCE SCRIPT]';

function readRedrawFrames(prompt, prepared) {
  const start=prompt.indexOf(REDRAW_SCRIPT_START);
  if (start<0 || !/^A4縦の日本漫画の完成原稿を1ページ描く。/m.test(prompt.slice(0,start))) return [];
  const startOfScript=start+REDRAW_SCRIPT_START.length;
  const tail=prompt.slice(startOfScript);
  // The first released short form used the following production section as its delimiter.
  const end=tail.search(/^(?:\[END SOURCE SCRIPT\]|Top title EXACTLY |ACTION CLIMAX P\d+:|演出の希望（非印字）:|枠・前景・読順の設計（非印字）:|\[PAGE FRAME P1 \|)/m);
  if (end<0) return [];
  const blocks=getScenarioPanelBlocks(tail.slice(0,end));
  const {showBubblePeriods}=readRenderOptions(prompt);
  return blocks.map(panel=>{
    const camera=panel.text.match(/\[Camera:\s*([^\]]+)\]/i)?.[1]?.trim();
    if (!camera) throw new Error(`${panel.num}コマ目の撮影指定を読み取れません。`);
    const cast=prepared.source.castList;
    const dialogue=extractDialogueOnly(panel.text,cast,{forImagePrompt:true,compactMetadata:true,separateMetadata:true,showBubblePeriods});
    const hasSpeech=extractDialogueOnly(panel.text,cast,{forImagePrompt:true,asEntries:true}).length>0;
    if (!hasSpeech && !/^(?:(?:セリフ|台詞|せりふ)[は：:\s]*(?:なし|無し)|無言|SILENT)\s*[。.!！]?\s*$/im.test(panel.text)) {
      throw new Error(`${panel.num}コマ目の台詞または無言指定を読み取れません。`);
    }
    const style=extractEmotionStyle(panel.text)||'NORMAL';
    const scope=pageCastScope(prepared.plan.composition,panel.num,panel.text,collectCastNameEntries(cast));
    const body=[`Camera: ${camera}; Style: ${style}; Action: ${extractActionOnly(panel.text,cast).replace(/\s*\n\s*/g,' ')}`,
      extractCastLimitRule(panel.text,cast,{compact:true,effectiveStyle:style,...scope}),
      `Dialogue: ${hasSpeech?dialogue:'SILENT'}`].join('\n');
    return {number:panel.num,body,index:startOfScript,rawScript:panel.text};
  });
}

function readCaptionIds(body) {
  const ids = [];
  for (const [, layout] of body.matchAll(/\bBALLOON LAYOUT(?: \([^\n]*?\))?:\s*(B\d+\s+x=[^\n]*)/g)) {
    for (const [, id, entry] of layout.matchAll(/\b(B\d+)\s+x=([\s\S]*?)(?=;\s*B\d+\s+x=|$)/g)) {
      const route = entry.match(/,\s*tail=(.*)$/)?.[1];
      if (isMonologueCaptionRoute(route)) ids.push(id);
    }
  }
  return new Set(ids);
}

function readSeparateNarration(body, rawScript) {
  if (rawScript) return [...rawScript.matchAll(/^[ \t]*地の文[ \t]*[:：][ \t]*「([^\r\n]+)」/gm)].map(([,value])=>value);
  return [...body.matchAll(/^Print this narration caption once outside speech balloons: ("(?:\\.|[^"\\])*")\./gm)]
    .map(([,value])=>JSON.parse(value));
}

// The editable document sent to the API is authoritative. The STEP3 plan
// supplies geometry, never dialogue superseded by a user's final edits.
export function resolveFinalPromptReviewContract(prepared, prompt) {
  const formatted = [...prompt.matchAll(/^\[PAGE FRAME P(\d+)\b[^\n]*\]\r?\n([\s\S]*?)^\[END PAGE FRAME P\1\]/gm)]
    .map(match=>({number:Number(match[1]),body:match[2],index:match.index}));
  const frames = formatted.length ? formatted : readRedrawFrames(prompt,prepared);
  if (frames.length !== prepared.plan.count || frames.some((frame, i) => frame.number !== i + 1)) {
    throw new Error('編集後の最終プロンプトからコマ構造を確認できません。画像を保持し、自動品質検査は未確認にします。');
  }
  const shared = [...prompt.matchAll(/^Applies only to ([^:]+): ([^\n]*)/gm)];
  const sourceBeats = new Map([...prompt.matchAll(/^Source beat (\d+) \(facts only, not a panel layout\):\r?\n([\s\S]*?)(?=^\[PAGE FRAME P\1\b)/gm)]
    .map(([,number, prose]) => [Number(number),prose]));
  const dialogue = [];
  const source = { ...prepared.source, scenario: prompt,
    context: prompt.slice(0, frames[0].index), colorMode: isMonochromePrompt(prompt) ? 'monochrome' : 'color' };
  const panels = frames.map(({number, body, rawScript}, i) => {
    const fields = body.match(/(?:Inside this frame — )?Camera: ([^\n]*?); Style: ([^\n]*?); Action: ([^\n]*)/);
    if (!fields) throw new Error(`${number}コマ目の編集後の構図・画風・動作を読み取れません。画像を保持して検査を未確認にします。`);
    const sharedRules = shared.filter(([, ids]) => ids.split(', ').includes(`P${number}`)).map(([, , rule]) => rule).join('\n');
    const contractText = `## Panel ${number}\n${body}\n${sharedRules}`;
    const bubbles = extractBubbleContracts(contractText)[0]?.bubbles || [];
    const captionIds = readCaptionIds(contractText);
    if (!bubbles.length && !/^Dialogue:\s*SILENT\s*$/m.test(body)) {
      throw new Error(`${number}コマ目の編集後の台詞を読み取れません。編集前の台詞で代用せず、画像を保持して検査を未確認にします。`);
    }
    const dialogueIds = bubbles.map(bubble => {
      const id = dialogue.length;
      dialogue.push({ id, sourcePanel: i + 1, speaker: bubble.speaker, text: bubble.text,
        ...(captionIds.has(bubble.bubble) ? { letteringKind:'caption' } : {}) });
      return id;
    });
    const { separateNarration: _oldNarration, ...preparedPanel } = prepared.plan.panels[i];
    const separateNarration = captionIds.size ? readSeparateNarration(body,rawScript) : [];
    const directionalBlur = [fields[3],fields[1],sourceBeats.get(number)].map(text => readDirectionalBlurIntent(text))
      .find(intent => intent !== undefined) ?? null;
    return { ...preparedPanel, ...(separateNarration.length ? {separateNarration} : {}),camera: fields[1], action: fields[3], dialogueIds,
      reviewText: contractText, reviewStyle: fields[2], directionalBlur };
  });
  source.dialogue = dialogue;
  source.panels = panels.map((p, i) => ({ ...prepared.source.panels[i], text: p.reviewText,
    camera: p.camera, style: p.reviewStyle, dialogueIds: p.dialogueIds }));
  const plan = { ...prepared.plan, panels, expectedDialogue: dialogue,
    expectedCast: extractPanelCastContracts(panels.map(p => p.reviewText).join('\n')) };
  return { plan, source, finalPrompt: prompt };
}
