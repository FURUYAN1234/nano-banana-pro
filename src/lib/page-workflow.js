import { inferImageQualityMode } from './image-quality-failsafe.js';
import { buildExperimentalImagePrompt, readExperimentalSource } from './experimental-manga.js';

// The page contract travels with the prepared prompt, never inferred from panel count.
export function resolvePageWorkflow({ experimentalEnabled, prepared, prompt, input }) {
  if (!experimentalEnabled) {
    const compactNative = /^日本の白黒漫画を一ページ描く。場面数は厳密に [4-8] (?:コマ|（ページ大前景を含む）)。/m.test(prompt)
      && /^\[PAGE FRAME P(\d+)\b[^\n]*\]\r?\n[\s\S]*?^\[END PAGE FRAME P\1\]/m.test(prompt);
    if (compactNative || /^Create ONE complete Japanese manga page with EXACTLY \d+ (?:framed panels\.|(?:distinct )?story scenes[.:])/m.test(prompt)) {
      throw new Error('実験用の指示文を通常4コマの処理には送れません。STEP3を作り直してください。');
    }
    const kind = inferImageQualityMode(prompt);
    return {kind, count:kind === 'four-panel' ? 4 : 1};
  }
  if (!prepared || prepared.source.scenario !== input.scenario || prepared.source.castList !== input.castList
    || (prepared.source.userDirection || '') !== (input.userDirection || '')
    || prepared.source.colorMode !== input.colorMode
    || prepared.prompt !== buildExperimentalImagePrompt(prepared.plan, readExperimentalSource(input), input)) {
    throw new Error('実験の元台本・設定・描画指示が変更されています。STEP3を作り直してください。');
  }
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('最終プロンプトが空です。');
  if (input.providerFamily === 'gemini') {
    const starts = [...prompt.matchAll(/^\[PAGE FRAME P(\d+)\b/gm)];
    const ends = [...prompt.matchAll(/^\[END PAGE FRAME P(\d+)\]/gm)];
    if (starts.length !== prepared.plan.count || ends.length !== prepared.plan.count
      || starts.some((match, index) => Number(match[1]) !== index + 1 || ends[index][1] !== match[1]
        || ends[index].index <= match.index || (starts[index + 1] && ends[index].index >= starts[index + 1].index))
    ) throw new Error('Gemini用の最終プロンプトに場面の欠落・重複があります。STEP3の指示文を確認してください。');
  }
  return {kind:'experimental-manga',count:prepared.plan.count};
}

export function applyPageCandidateSelection(outcome, selection, retainedReview) {
  const retained = selection.candidate !== outcome.candidate;
  const finalReview = retained ? selection.selectedReview || retainedReview : outcome.finalReview;
  return {...outcome, candidate:selection.candidate, finalReview,
    validationWarning:finalReview?.pass !== true || !outcome.canContinue,
    stopReason:!outcome.canContinue ? outcome.stopReason : finalReview?.pass === true ? null : 'no_improvement',
    history:[...outcome.history,{comparison:selection.comparison}]};
}
