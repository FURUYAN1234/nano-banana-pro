// Use the same geometry and layout compiler as the installed drawing app.
// The application path must be a trusted local installation, never a URL in a brief.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [root, source, promptFile] = process.argv.slice(2);
function check(value, message) { if (!value) throw new Error(message); }
const read = file => readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
check(root && source, 'node prepare_paper.mjs APP_ROOT paper.json [prompt.txt]');
const target = JSON.parse(read(source));
const { profile, contest, pixels } = target;
if (contest !== undefined) {
  check(contest && [contest.name, contest.edition, contest.checkedOn, contest.source].every(x => typeof x === 'string' && x.trim()) &&
    /^https?:\/\//i.test(contest.source) && /^\d{4}-\d\d-\d\d$/.test(contest.checkedOn), '賞名・募集回と部門・公式URL・確認日を記録してください');
  check(contest.aiArtwork === 'allowed', '本文の生成AI作画が明示的に認められているか確認してください');
  check(typeof contest.deadline === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(contest.deadline) &&
    Date.parse(contest.deadline) > Date.now(), '締切済み、または日時・時間帯の再確認が必要です');
}
const moduleAt = name => import(pathToFileURL(resolve(root, 'src/lib', name)).href);
const { printDefaults, printProfiles, getGeometry } = await moduleAt('print-plan.js');
const { setDrawingPaperLine, drawingPaperPrompt } = await moduleAt('drawing-paper.js');
const selected = printProfiles.find(x => x.id === profile && !x.pending);
check(selected, 'この版に存在しない用紙です。用紙一覧を確認してください');
const options = { profile };
const keys = ['width','height','trimWidth','trimHeight','innerWidth','innerHeight','bleed','dpi'];
if (profile === 'custom') {
  check(target.custom && keys.every(k=>Number.isFinite(target.custom[k])) &&
    Object.keys(target.custom).every(k=>keys.includes(k)), 'カスタム用紙の8項目を確認してください');
  options.custom = target.custom;
} else check(!target.custom, '寸法を変えるときはカスタムを選んでください');
const spec = options.custom || selected;
const geometry = profile === 'original' ? null :
  getGeometry({...printDefaults,...options}, {width:2240,height:3168,fit:'contain'});
if (pixels !== undefined) {
  check(Array.isArray(pixels) && pixels.length === 2 && pixels.every(x=>Number.isInteger(x)&&x>0), '正確な提出幅・高さをpxで指定してください');
  if (geometry) check(geometry.width === pixels[0] && geometry.height === pixels[1], '用紙の出力画素数が提出指定と一致しません');
}
const result = {
  step1: selected.name, options,
  dimensions: Object.fromEntries(keys.filter(k=>spec[k]!==undefined).map(k=>[k,spec[k]])),
  outputPixels: geometry ? [geometry.width,geometry.height] : 'verify-original',
  layout: drawingPaperPrompt(options),
};
if (promptFile) {
  const raw = read(promptFile);
  check(raw.trim(), '本文ページの最終指示が空です');
  const finalPrompt = setDrawingPaperLine(raw, options);
  check((finalPrompt.match(/^PRINT LAYOUT:/gm)||[]).length === (profile==='original'?0:1), '既存の用紙指定が競合しています');
  result.finalPrompt = finalPrompt;
}
console.log(JSON.stringify(result,null,2));
