import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { createServer } from 'vite';

let server, compact, stripTransportRedundancy, manuscript, applyMonochromeMangaPrintFinish, referenceFinish, inkEconomy, normalInk, staging, reading, wardrobe;
before(async () => {
  server = await createServer({configFile:false, envFile:false, appType:'custom', logLevel:'silent', server:{middlewareMode:true,watch:null}});
  ({prepareOpenAIMangaImagePrompt: compact} = await server.ssrLoadModule('/src/lib/openai-manga-prompt-transport.js'));
  ({stripTransportRedundancy}=await server.ssrLoadModule('/src/lib/openai-manga-page-compaction.js'));
  ({MONOCHROME_RENDERING_LOCK_COMPACT: manuscript, MONOCHROME_INK_ECONOMY: inkEconomy, applyMonochromeMangaPrintFinish,
    NORMAL_COLOR_G_PEN: normalInk} = await server.ssrLoadModule('/src/lib/manga-render-mode.js'));
  ({OPENAI_MONOCHROME_REFERENCE_FINISH: referenceFinish} = await server.ssrLoadModule('/src/lib/openai-image-references.js'));
  ({ACTION_STAGING_DIRECTION: staging, READING_FLOW_DIRECTION: reading} = await server.ssrLoadModule('/src/lib/experimental-manga.js'));
  ({WARDROBE_COMPONENT_LOCK: wardrobe} = await server.ssrLoadModule('/src/lib/shared-image-quality.js'));
});
after(async () => {await server?.close();});

const stage = '[3D STAGING PROJECTION]\nP3 "温室" 仰角18° 水平画角84° ロール0° "窓柱"右4.6m\n[END 3D STAGING PROJECTION]';
const frame = `[PAGE FRAME P3 | FULL WIDTH]\nCamera: 左後方からの135mm望遠のフカン、18度のダッチアングル。次は右前方・20mmのアオリ。\nAction: 左脚で枠越え、動く輪郭に限定したモーションブラー。\nDialogue: B1 [ナギ]「いまだ！」\n[END PAGE FRAME P3]`;

for (const monochrome of [false,true]) for (const withStage of [false,true]) {
  test(`long ${monochrome?'monochrome':'color'} transport with ${withStage?'3D':'saved defaults'} keeps authored data`, () => {
    const userEdit = `${staging} 追加指定は正面のヒンジに光を入れる。`;
    const largeCast = `[TEXT-ONLY CAST]\n${'帽子と服の指定。'.repeat(1500)}\n${staging}\n[END TEXT-ONLY CAST]`;
    const flow = reading.replace('{cameraRule}', 'No eye-level shots: 座位/ちび人物にも明確な高低差を設け、顔・体・背景の上面/下面を投影。');
    const original = [withStage?stage:'', monochrome?'[INK FINISH airy] 光の余白を保持。':'',
      '[MANGA BACKGROUND: AUTO] 台本に合わせる。', frame, largeCast, staging, wardrobe, flow, userEdit,
      monochrome?`${manuscript}\n\n${referenceFinish}\n\n${inkEconomy}`:normalInk].filter(Boolean).join('\n');
    const prepared = applyMonochromeMangaPrintFinish(compact(original));
    assert.ok(original.length < 32000 && Buffer.byteLength(original) > 30000);
    assert.ok(Buffer.byteLength(prepared) < Buffer.byteLength(original));
    // Exclude verbatim user text and cast data when checking the compiler's own direction.
    const compiled = prepared.replace(largeCast, '').replace(userEdit, '');
    assert.match(compiled,/強い遠近指定ではレンズに従い近景を大胆に大きく/);
    assert.ok(compiled.includes('頭幅程度') && compiled.includes('表情と身振り'), 'perspective limit lost in second-pass compaction');
    for (const protectedText of [frame, largeCast, userEdit, '[MANGA BACKGROUND: AUTO] 台本に合わせる。',
      ...(monochrome?['[ MONOCHROME THREE-TONE MANUSCRIPT LOCK ]','[INK FINISH airy] 光の余白を保持。']:[normalInk]), ...(withStage?[stage]:[])]) {
      assert.ok(prepared.includes(protectedText));
    }
    if(monochrome){
      for(const detail of ['明部は紙白','髪の裏側と服の重なり・接触影を黒','背景の墨・網点は主役より一段軽く','一濃度の単層網','点径・間隔・角度を揃え','点をつないだ縞・模様・重ね網は禁止','肌・素材の固有濃度'])assert.ok(prepared.includes(detail),detail);
    }else assert.doesNotMatch(prepared,/墨と網点の最終仕上げ/);
    assert.equal(applyMonochromeMangaPrintFinish(prepared),prepared);
  });
}

test('short and non-page prompts reach OpenAI unchanged', () => {
  const short = `${frame}\n${staging}`;
  const custom = `${staging}\n${'台本の文。'.repeat(2400)}`;
  assert.equal(compact(short),short);
  assert.equal(compact(custom),custom);
});

test('tight compaction keeps exact authored lens, acting, text, and non-duplicate geometry', () => {
  const pose='P3 "水平画角の書庫" 仰角18° 水平画角84° ロール18° "中心は画角外という看板"右4.6m、「道具」中心は画角外';
  const rect='rect={"x":0.1,"y":0.2,"w":0.8,"h":0.4,"corners":[[0,0],[1,0],[1,0.75],[0,1]]}; source beat=3; kind=anchor;';
  const stagedFrame=frame.replace('\nCamera:',`\n${rect}\nCamera:`);
  const slant='SLANTED FRAME P3: 漫画領域の頂点（左上→右上→右下→左下）: [[0.1,0.2],[0.9,0.2],[0.9,0.5],[0.1,0.6]]. 斜辺・溝とコマ内Cameraを保つ。';
  const authoredSlant=slant.replace('[0.9,0.5]','[0.9,0.45]');
  const draft=`[3D STAGE]\n${pose}\n[END 3D STAGE]\n${stagedFrame}\n${slant}\n${authoredSlant}`;
  const result=stripTransportRedundancy(draft);
  assert.ok(result.includes(stagedFrame));
  assert.ok(result.includes('P3 "水平画角の書庫" 仰角18° 水平FOV84° ロール18° "中心は画角外という看板"右4.6m、「道具」中心枠外'));
  assert.ok(result.includes(authoredSlant));
  assert.ok(!result.includes(slant));
});

test('OpenAI monochrome restores the visual direction of an authored slant removed during compaction',()=>{
  const rect='rect={"x":0.1,"y":0.2,"w":0.8,"h":0.4,"corners":[[0,0],[1,0],[1,0.75],[0,1]]}; source beat=3; kind=anchor;';
  const slant='SLANTED FRAME P3: follow the four comic-area vertices (top-left, top-right, bottom-right, bottom-left): [[0.1,0.2],[0.9,0.2],[0.9,0.5],[0.1,0.6]]. Keep the visibly diagonal sides and adjoining gutter; preserve the authored camera inside the frame.';
  const shapedFrame=frame.replace('\nCamera:',`\n${rect}\nCamera:`);
  const largerScript='背景の奥行と余白を保つ。'.repeat(701);
  const compile=(medium,shape,crossing='')=>compact([medium,largerScript,shape,shapedFrame,crossing].join('\n'));
  const outgoing='REQUIRED BREAKOUT: 浮いた左袖の先端 is part of the source actor and crosses into P4.';
  const prepared=compile(manuscript,slant,outgoing);
  assert.match(prepared,/^指定コマ境界（非印字）: P3下辺は右上がり。/);
  assert.match(prepared,/元の身体の輪郭を先に一続きに通し、先端まで受け枠の絵の内側へ出す。枠線と白溝は輪郭の裏で止め/);
  assert.ok(!prepared.includes('SLANTED FRAME P3'));
  assert.ok(prepared.includes(shapedFrame));
  assert.ok(prepared.includes(outgoing));
  assert.ok(prepared.includes(largerScript));
  assert.equal((compact(prepared).match(/^指定コマ境界（非印字）:/gm)??[]).length,1);

  const optional=compile(manuscript,slant,'Optional breakout: 袖が自然に届く場合のみ。');
  assert.match(optional,/^指定コマ境界（非印字）: P3下辺は右上がり。/);
  assert.doesNotMatch(optional,/指定の越境は元の身体の輪郭を先に/);
  assert.doesNotMatch(compile(normalInk,slant,outgoing),/指定コマ境界（非印字）:/);
  assert.doesNotMatch(compact(`${manuscript}\n${frame}\n${outgoing}`),/指定コマ境界（非印字）:/);

  const editedSlant=slant.replace('[0.9,0.5]','[0.9,0.45]');
  const edited=compile(manuscript,editedSlant,outgoing);
  assert.match(edited,/SLANTED FRAME P3:.*\[0.9,0.45\]/);
  assert.doesNotMatch(edited,/指定コマ境界（非印字）:/);
});
