import { restoreHandInkBeforeLocal, restoreFocusBefore756 } from './helpers/prompt-policy-normalization.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import test from 'node:test';
import {createServer} from 'vite';
import {restoreReviewedShotExecution} from './helpers/prompt-policy-normalization.mjs';
import {readFileSync} from 'node:fs';
const wardrobeChanges=JSON.parse(readFileSync(new URL('./fixtures/selection-shared-contract-normalization.json',import.meta.url))).entries.filter(({name})=>name.startsWith('WARDROBE_708_'));
const beforeWardrobeChange=value=>wardrobeChanges.reduce((text,change)=>text.replaceAll(change.current,change.previous),restoreReviewedShotExecution(restoreFocusBefore756(restoreHandInkBeforeLocal(value))));

test('normal four-panel prompts and shared quality text match released v7.0.2',async()=>{
  // Exact src/lib blobs from v7.0.2 (f99e6d5d), including in a shallow checkout.
  const hashes={
    'prompt-assembler':'6574e3f9cc1528d7d09c07c0fc1ab0d3938722947dcc541dd449ac48c8ea541d',
    'shared-image-quality':'654cea6b012d5cdc1e48ecc91fe8fb4351ceed52251baffb614531452a5c0d2b',
  };
  const released=new Map(Object.entries(hashes).map(([name,expected])=>{
    const bytes=gunzipSync(readFileSync(new URL(`./fixtures/release-v7.0.2/${name}.js.gz`,import.meta.url)));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),expected,name);
    return [name,bytes.toString('utf8')];
  }));
  const server=await createServer({appType:'custom',logLevel:'silent',server:{middlewareMode:true},plugins:[{
    name:'read-only-release-baseline',enforce:'pre',load(id){
      if(!id.endsWith('?released'))return;
      const name=id.match(/([^/]+)\.js\?released$/)?.[1];
      if(name!=='prompt-assembler')return released.get(name);
      // The released assembler's dependencies otherwise resolve to current
      // panel-utils. Feed its unchanged legacy compactor legacy count wording,
      // preserving every roster/count and all other dependency output.
      return released.get(name).replace(/\bextractCastLimitRule,/, 'extractCastLimitRule as extractCurrentCastLimitRule,')
        + '\nimport {restoreCastCountWordingBefore804} from "/tests/helpers/prompt-policy-normalization.mjs";\n'
        + 'const extractCastLimitRule=(...args)=>restoreCastCountWordingBefore804(extractCurrentCastLimitRule(...args));\n';
    }
  }]});
  try {
    const old=await server.ssrLoadModule('/src/lib/prompt-assembler.js?released');
    const current=await server.ssrLoadModule('/src/lib/prompt-assembler.js');
    const oldQuality=await server.ssrLoadModule('/src/lib/shared-image-quality.js?released');
    const quality=await server.ssrLoadModule('/src/lib/shared-image-quality.js');
    assert.equal(restoreFocusBefore756(restoreHandInkBeforeLocal(quality.SHARED_IMAGE_QUALITY_CONTRACT)),oldQuality.SHARED_IMAGE_QUALITY_CONTRACT);
    for(const providerFamily of ['chatgpt','gemini']) for(const colorMode of ['color','monochrome'])
      for(const showWatermarks of [false,true]) for(const scenarioModelLabel of [undefined,'scenario model']) {
        const input={providerFamily,colorMode,showWatermarks,scenarioModelLabel,systemVersion:'v7.0.2',castList:'Character [A]: adult',
          scenario:'Topic: 工作\n'+[1,2,3,4].map(n=>`[${n}コマ目]\n[Camera: ${n%2?'俯瞰':'アオリ'}]\n[EMOTION: NORMAL]\n状況: 人物Aが道具を順番に置く\nA「${n}番目」`).join('\n')};
        // Only the reviewed exact camera clauses may move into scoped sharing.
        // Restore them on both sides; every other released prompt byte stays exact.
        assert.equal(beforeWardrobeChange(current.buildMangaPrompt(input)),
          beforeWardrobeChange(old.buildMangaPrompt(input)),JSON.stringify({providerFamily,colorMode,showWatermarks,scenarioModelLabel}));
      }
  } finally {await server.close();}
});
