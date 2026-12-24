import assert from 'node:assert/strict';
import test from 'node:test';
import {createServer} from 'vite';
import {firstPassContactAttachment} from '../src/lib/contact-layout-reference.js';

const server=await createServer({appType:'custom',logLevel:'silent',server:{middlewareMode:true}});
try {
  const m=await server.ssrLoadModule('/src/lib/experimental-manga.js');
  const v=await server.ssrLoadModule('/src/lib/scenario-validation.js');
  const c=await server.ssrLoadModule('/src/lib/manga-page-composition.js');
  const {buildScenarioDraftPrompt}=await server.ssrLoadModule('/src/lib/scenario-provider.js');
  const {buildMangaPrompt}=await server.ssrLoadModule('/src/lib/prompt-assembler.js');
  const renderOptions=await server.ssrLoadModule('/src/lib/render-options.js');
  test('a tall foreground scene keeps stacked reaction panels in the adjacent column',()=>{
    for(const left of [true,false]){
      const tall=left ? .02 : .36, small=left ? .66 : .02;
      const frames=[{x:tall,y:.22,w:.62,h:.75},{x:small,y:.23,w:.32,h:.32},{x:small,y:.58,w:.32,h:.38}];
      const composition={layout:'free',frames,bleed:[],breakouts:[],reason:'駆け込む',heroPanels:[1],
        foregrounds:[{panel:1,character:'ユウ',over:[2],placement:'胴と肩を隣のコマに重ねる'}]};
      for(const compact of [true,false]){
        const out=c.pageCompositionRendering({composition},{compact});
        assert.ok(out.includes('P1は'+(left?'左':'右')+'の縦長一枚'));
        assert.ok(out.includes((left?'右':'左')+'に上からP2、P3'));
        assert.ok(out.includes('小道具だけ'));
        assert.doesNotMatch(c.pageCompositionRendering({composition:{...composition,foregrounds:[]}},{compact}),/縦長一枚/);
        assert.doesNotMatch(c.pageCompositionRendering({composition:{...composition,frames:frames.slice(0,2)}},{compact}),/縦長一枚/);
      }
    }
  });
  test('separate lateral steps land inside the receiver without enlarging shoes or changing contact gestures',()=>{
    const rects=[{x:.5,y:0,w:.5,h:1},{x:0,y:0,w:.5,h:1}];
    const part='右脚と黒い作業靴';
    for(const [panel,into,side] of [[1,2,'左'],[2,1,'右']]){
      const b={panel,into,part,timing:'separate_moment',at:.46};
      const directions=c.breakoutFrameDirections({breakouts:[b]},rects,[{},{}]);
      assert.ok(directions[panel-1].outgoing.includes('紙面'+side+'へ踏み出す脚'));
      assert.ok(directions[into-1].incoming[0].includes('P'+panel+'の靴を見せる背景'));
      assert.doesNotMatch(JSON.stringify(c.breakoutFrameDirections({breakouts:[{...b,part:'右手'}]},rects,[{},{}])),/靴を見せる/);
    }
  });

  test('a reflected limb cannot substitute for the physical crossing unless the reflection itself was selected',()=>{
    const rects=[{x:0,y:0,w:1,h:.5},{x:0,y:.5,w:1,h:.5}];
    const route=(text,part='踏み出した左脚と靴')=>c.breakoutFrameDirections({
      breakouts:[{panel:1,into:2,part}],foregrounds:[]
    },rects,[{text},{text:'別の瞬間。'}]);
    const crossing=route('水たまりの手前で靴が地面を踏む。');
    assert.match(crossing[0].outgoing,/実物の輪郭/);
    assert.match(crossing[1].incoming.join(''),/反射像は反射面/);
    assert.match(route('The boot is reflected in the puddle.')[0].outgoing,/実物の輪郭/);
    for(const direction of [route('眼鏡の少年が走る。'),route('水面が光る。','水面に映った靴の反射像')]){
      assert.doesNotMatch(JSON.stringify(direction),/実物の輪郭|反射像は反射面/);
    }
  });

  test('page figures cross both borders of a gutter in the authored direction',()=>{
    const frame=(x,y,w,h)=>({x,y,w,h});
    const route=(a,b,others=[])=>c.breakoutFrameDirections({
      foregrounds:[{panel:1,character:'ユウ',over:[2]}],breakouts:[],
    },[a,b,...others],[{},{}]);
    const slanted={...frame(.08,.28,.88,.46),corners:[[.09,0],[1,0],[.91,1],[0,1]]};
    for(const [a,b,from,to] of [
      [slanted,frame(.53,.78,.45,.2),'bottom','top'],
      [frame(0,.35,.64,.65),frame(.68,.55,.32,.43),'right','left'],
      [frame(.38,.24,.62,.5),frame(0,.76,1,.24),'bottom','top'],
      [frame(.52,0,.48,.5),frame(0,0,.48,.5),'left','right'],
      [frame(0,.52,1,.48),frame(0,0,1,.48),'top','bottom'],
    ]){
      const [out,into]=route(a,b);
      const path=`F1 ユウ P1.${from} → P2.${to}`;
      assert.ok(out.outgoing.includes(path));
      assert.match(out.outgoing,/両枠線と白い溝/);
      assert.ok(into.incoming[0].includes(path));
      assert.match(into.incoming[0],/同じ輪郭の背後で枠線と溝を止める/);
    }
    const a=frame(0,0,.5,.45),b=frame(0,.5,.5,.5);
    for(const pair of [[a,b,[frame(0,.46,.5,.03)]],[a,{...b,insetOf:1}],
      [a,frame(.51,.5,.49,.5)],[a,frame(0,.8,.5,.2)],[a,frame(0,.45,.5,.55)]]){
      const [out,into]=route(...pair);
      assert.equal(out.outgoing,'');
      assert.deepEqual(into.incoming,[]);
    }
  });

  test('stage the body across a slanted gutter, with the same landing on both cuts',()=>{
    const a={x:.32,y:.22,w:.68,h:.48,corners:[[.1,0],[1,0],[.88,1],[0,1]]};
    const b={x:0,y:.43,w:.28,h:.24};
    const f={panel:1,character:'ユウ',over:[2],placement:'大きな半身。肩から胴が左辺を越え、隣の背景に重なる。'};
    const composition={foregrounds:[f],breakouts:[]};
    const [out,into]=c.breakoutFrameDirections(composition,[a,b],[{},{}]);
    for(const line of [out.outgoing,into.incoming[0]]){
      assert.match(line,/ユウ P1.left → P2.right/);
      assert.match(line,/肩から胴/);
      assert.match(line,/右辺/);
    }
    const alternate={...f,placement:'前傾した胴と両肩の輪郭を左辺から大きく越境させる。'};
    const alt={...composition,foregrounds:[alternate]};
    const [sent,received]=c.breakoutFrameDirections(alt,[a,b],[{},{}]);
    assert.match(sent.outgoing,/胴と両肩/);
    assert.match(received.incoming[0],/胴と両肩/);
    const blocked=c.breakoutFrameDirections(composition,[a,b,{x:.28,y:.43,w:.03,h:.24}],[{},{}]);
    assert.equal(blocked[0].outgoing,'');
    const inset=c.breakoutFrameDirections(composition,[a,{...b,insetOf:1}],[{},{}]);
    assert.match(inset[1].incoming[0],/差し込み.*肩から胴/);
    assert.doesNotMatch(inset[1].incoming[0],/P1\.left/);
    for (const action of ['左端をまたいで差し込み内に重ねる','左枠の上に重ねる','左辺を跨いで見せる']) {
      const placement='滑り込む胴と近い肩の輪郭を右上へ大きく伸ばし、隣の'+action+'。奥の人の顔を保つ。';
      const frames=[{x:0,y:0,w:1,h:1},{x:.6,y:.1,w:.35,h:.35,insetOf:1}];
      const [source,target]=c.breakoutFrameDirections({foregrounds:[{...f,placement}],breakouts:[]},frames,[{},{}]);
      assert.match(source.outgoing,/胴と近い肩/);
      assert.match(target.incoming[0],/胴と近い肩/);
      assert.match(source.outgoing,/小枠の一辺を寄せる/);
      assert.match(target.incoming[0],/背後に見える場面だけ/);
      const foreground=c.pageCompositionForeground({count:2,layout:'free',
        composition:{...composition,frames,foregrounds:[{...f,placement}]}},{panels:[{},{}]});
      assert.match(foreground,/人物全体の位置を右上へ寄せ/);
      assert.doesNotMatch(foreground,/輪郭を右上へ大きく伸ばし/);
    }
  });

  test('a broad crossing is staged as body mass, separate from fingertips or a contact gesture',()=>{
    const rects=[{x:0,y:0,w:.5,h:1},{x:.5,y:0,w:.5,h:1}];
    const directions=part=>c.breakoutFrameDirections({breakouts:[{panel:1,into:2,part}]},rects,[{},{}]);
    assert.match(directions('ユウの頭・肩・上胴')[0].outgoing,/髪先.*肩/);
    assert.match(directions('ユウの肩・胴・曲げた脚')[0].outgoing,/P2の左辺から内側へ.*幅の約1\/4/);
    assert.doesNotMatch(directions('ユウの指先')[0].outgoing,/髪先|約1\/4/);
    const vertical=c.breakoutFrameDirections({breakouts:[{panel:1,into:2,part:'上胴'}]},[{x:0,y:0,w:1,h:.5},{x:0,y:.5,w:1,h:.5}],[{},{}]);
    assert.match(vertical[0].outgoing,/P2の上辺から内側へ.*高さの約1\/4/);
  });

  test('a named foreground spans even a flush seam and keeps the crop and direction',()=>{
    const frames=[{x:.02,y:.3,w:.68,h:.68},{x:.7,y:.6,w:.28,h:.38}];
    const placement='手前で型を振る大きな半身。右肩・胴・腰の輪郭が共有する右辺を越える。';
    const composition={foregrounds:[{panel:1,character:'ユウ',over:[2],placement}],breakouts:[]};
    const [out,into]=c.breakoutFrameDirections(composition,frames,[{},{}]);
    for(const text of [out.outgoing,into.incoming[0]]){
      assert.match(text,/ユウ P1.right → P2.left.*右肩・胴・腰/);
      assert.doesNotMatch(text,/白い溝/);
    }
    const plan={count:2,layout:'free',composition:{...composition,frames:[{x:.3,y:0,w:.7,h:1},{x:0,y:0,w:.3,h:1}]}};
    const prompt=camera=>c.pageCompositionForeground(plan,{panels:[{camera},{}]});
    assert.doesNotMatch(prompt('全身ショット、ローアングル'),/大きな半身/);
    assert.match(prompt('腰上の寄り'),/大きな半身/);
  });

  test('editing incomplete composition remains invalid without throwing and restores unchanged for 1–8 panels',()=>{
    for(let count=1;count<=8;count++){
      const composition={layout:'free',reason:'動作と読順を維持する',frames:Array.from({length:count},(_,i)=>({x:0,y:i/count,w:1,h:1/count})),heroPanels:[1],foregrounds:[],breakouts:[],bleed:[]};
      const json=JSON.stringify(composition);
      const panels=Array.from({length:count},(_,i)=>`[${i+1}コマ目]\n[Camera: 斜め上から俯瞰]\n[EMOTION: NORMAL]\n状況: ユウが幕を支える。\nユウ「確認${i+1}」`).join('\n');
      const modes=[`book-page-${count}-continue`,...(count>=4?['experimental-manga']:[]),...(count===4?['four-panel']:[])];
      for(const scenarioMode of modes){
        const original=`Topic: 元の題名\nPageComposition: ${json}\n${panels}`;
        const valid=v.validateMangaScenario(original,'## ユウ',{scenarioMode});
        assert.equal(valid.ok,true,`${scenarioMode} original`);
        for(const draft of [json.slice(0,-1),'',json.replace('"x":0','"x":0.'),'{broken',JSON.stringify({...composition,frames:[]})]){
          const input=original.replace(json,draft),unchanged=input;
          let result;
          assert.doesNotThrow(()=>{result=v.validateMangaScenario(input,'## ユウ',{scenarioMode});},`${scenarioMode}: ${draft.slice(0,30)}`);
          assert.equal(result.ok,false);
          assert.match(result.compositionError,/PageComposition/);
          if(scenarioMode==='experimental-manga'&&count===4)assert.equal(result.structuralValid,false);
          assert.equal(input,unchanged,'draft input must not be rewritten');
          assert.throws(()=>v.assertScenarioPanelStructure(input,{scenarioMode}),error=>error.code==='PAGE_COMPOSITION_CONTRACT');
        }
        const blankLine=original.replace(`PageComposition: ${json}`,`PageComposition: ${json}\n`);
        assert.equal(v.validateMangaScenario(blankLine,'## ユウ',{scenarioMode}).ok,true);
        assert.deepEqual(v.validateMangaScenario(original,'## ユウ',{scenarioMode}),valid,'restoring original text restores validation');
        if(count===4){
          const noMetadata=original.replace(`PageComposition: ${json}\n`,'');
          assert.equal(v.validateMangaScenario(noMetadata,'## ユウ',{scenarioMode}).ok,scenarioMode!=='experimental-manga');
        }
      }
    }
  });
  const composition={layout:'tall_right_middle',reason:'落ちた幕を受け止める瞬間を大きく見せ、左の反応へつなぐ',heroPanels:[3],breakouts:[{panel:3,part:'ユウの頭髪',into:1}],bleed:[{panel:3,edges:['right','bottom']}]};
  const body=Array.from({length:5},(_,i)=>`[${i+1}コマ目]\n[Camera: 斜め上から俯瞰]\n[EMOTION: NORMAL]\n状況: ユウが幕を支える。\nユウ「確認${i+1}」`).join('\n');
  const inputFor=(c=composition)=>({enabled:true,scenarioMode:'experimental-manga',castList:'## ユウ',colorMode:'monochrome',scenario:(c?`PageComposition: ${JSON.stringify(c)}\n`:'')+body});
  const planFor=source=>({count:5,layout:'two_columns',reason:'全体の動作を読む',panels:source.panels.map(p=>({sourcePanel:p.id,kind:'anchor',camera:p.camera,action:'ユウが幕を支える。',dialogueIds:p.dialogueIds,breakout:null,visualEffects:[]}))});

  test('a broad inset crossing uses the edge the script names, not a nearby direction or a protected margin',()=>{
    const frames=[{x:0,y:0,w:1,h:1},{x:.6,y:.1,w:.35,h:.35,insetOf:1}];
    const draw=(placement,camera='')=>c.pageCompositionForeground({count:2,layout:'free',composition:{
      ...composition,frames,breakouts:[],foregrounds:[{panel:1,character:'ユウ',over:[2],placement}]
    }},{panels:[{camera},{}]});
    for(const [edge,label] of [['左端','左辺から内側へ小コマの幅'],['右枠','右辺から内側へ小コマの幅'],['上辺','上辺から内側へ小コマの高さ'],['下辺','下辺から内側へ小コマの高さ']]){
      const result=draw('胴と近い肩の輪郭を右上へ寄せ、差し込みの'+edge+'をまたいで背景に重ねる。右側の顔は隠さない。');
      assert.ok(result.includes('P2の'+label+'の約1/4'),result);
    }
    assert.doesNotMatch(draw('左手の指先が左端を越える。'),/約1\/4/);
    assert.doesNotMatch(draw('肩と胴を差し込みに重ねる。右辺の顔を避ける。'),/約1\/4/);
    const full=draw('机へ身を乗り出す大きな半身。肩と胴の輪郭が差し込み2の上辺を越え、奥の書類は隠さない。','広角の全身寄り。画面を18度ダッチさせる。');
    assert.match(full,/P2の上辺から内側へ小コマの高さの約1\/4を目安に、肩と胴/);
    assert.match(full,/18度ダッチは枠とは独立/);
  });

  test('an inset stages a continued silhouette once, outside the reaction shot',async()=>{
    const frames=[{x:.55,y:.02,w:.43,h:.19},{x:.04,y:.02,w:.46,h:.19},
      {x:.04,y:.24,w:.94,h:.72},{x:.6,y:.29,w:.36,h:.28,insetOf:3},{x:.64,y:.62,w:.3,h:.3,insetOf:3}];
    const placement='野上ユウの肩と胴が4コマ目の左辺を越えて重なる。';
    const staged={...composition,layout:'free',frames,breakouts:[],bleed:[],foregrounds:[{panel:3,character:'野上ユウ',over:[4],placement}]};
    const layer='前の大コマから続くユウの肩と胴が重なり、';
    const acting='係員は右側で眉を上げて幕を見る。';
    for(const [colorMode,providerFamily,imageReferenceCount] of [['color','chatgpt',1],['color','chatgpt',0],['monochrome','chatgpt',1],['color','gemini',0]]){
      const input={...inputFor(staged),colorMode,providerFamily,imageReferenceCount,castList:'## 野上ユウ（ユウ）\n## 係員'};
      input.scenario=input.scenario.replace('状況: ユウが幕を支える。\nユウ「確認4」','状況: '+acting+'左の枠線には、'+layer+'係員の顔は見通せる。\n係員「危ない！」');
      const source=m.readExperimentalSource(input),reply=planFor(source);
      reply.panels[3].action=acting+'3コマ目から続くユウの肩と胴を左の枠線に重ねるが、係員の顔を隠さない。';
      const {prompt}=await m.prepareExperimentalManga(input,async()=>JSON.stringify(reply));
      const frame=n=>prompt.split('[PAGE FRAME P'+n+' |')[1].split('[END PAGE FRAME P'+n+']')[0];
      assert.ok(frame(4).includes(acting)&&frame(4).includes('危ない！'),frame(4));
      assert.ok(!frame(4).includes(layer)&&!frame(4).includes(reply.panels[3].action));
      assert.ok(prompt.includes(placement)&&frame(4).includes('係員の顔'));
      assert.doesNotMatch(frame(4),/左の枠線には、係員|3コマ目から続くユウの肩/);
      assert.ok(frame(5).includes('ユウが幕を支える。'));
    }
  });

  test('a generated breakout cannot invent a physical target across the border',()=>{
    const link={panel:3,into:1,part:'ユウの右手',timing:'same_action',contact:'取っ手'};
    const draft=b=>inputFor({...composition,breakouts:[b]}).scenario;
    const validate=(b,sourceDirection)=>c.assertGeneratedPageComposition(draft(b),5,{sourceDirection});
    assert.throws(()=>validate(link,'作業台の取っ手を握って話す。'),/contact/);
    assert.throws(()=>validate(link,''),/contact/);
    const request='P3から隣のコマの取っ手を握る。';
    assert.doesNotThrow(()=>validate({...link,contactCue:request},request));
    assert.throws(()=>validate({...link,contactCue:request},'笑って手を振る。'),/contact/);
    assert.throws(()=>validate({...link,contactCue:'取っ手'},'作業台の取っ手を握って話す。'),/contact/);
    assert.throws(()=>validate({...link,contactCue:'5コマの漫画'},'5コマの漫画で取っ手を握る。'),/contact/);
    for (const brief of ['隣のコマに手を重ねる。','隣のコマの手すりは握らないで。']) {
      assert.throws(()=>validate({...link,contactCue:brief},brief),/contact/);
    }
    assert.doesNotThrow(()=>c.readPageComposition(draft(link),5),'previously authored contact is preserved');
    const neutral = draft({panel:3,into:1,part:'ユウの手'});
    const withAction = action => neutral+'\n'+action;
    for (const action of ['状況: 隣のコマの端末を指差す。','[Camera: 下のコマの紙を指し示す。]']) {
      assert.throws(()=>c.assertGeneratedPageComposition(withAction(action),5,{sourceDirection:'手を軽く上げる。'}),/指差し/);
      assert.doesNotThrow(()=>c.assertGeneratedPageComposition(withAction(action),5,{sourceDirection:action}));
    }
    assert.doesNotThrow(()=>c.assertGeneratedPageComposition(withAction('状況: 隣のコマに袖が重なる。手元の書類を指す。'),5,{sourceDirection:''}));
    for(const part of ['ユウの手','ユウの靴先','ユウの頭']){
      assert.doesNotThrow(()=>validate({panel:3,into:1,part},''));
    }
  });

  test('first-pass contact blocking shares the exact seam and target used in both frame directions',()=>{
    const frames=[{x:.52,y:0,w:.48,h:1},{x:0,y:0,w:.52,h:1}];
    const link={panel:1,into:2,part:'ユウの靴先',timing:'same_action',at:.7,contact:'踏板'};
    const layout={count:2,layout:'free',composition:{layout:'free',frames,breakouts:[link]}};
    const result=c.pageContactGuide(layout,[{},{}]);
    assert.equal(result.frames.length,2);
    const [stroke]=result.strokes;
    assert.deepEqual(stroke.seam,[.52,.7]);
    assert.ok(stroke.start[0]>.52 && stroke.tip[0]<.52 && stroke.tip[0]>0);
    // The toe keeps travelling toward the floor on the other side of this low seam.
    assert.ok(stroke.start[1]<stroke.seam[1] && stroke.tip[1]>stroke.seam[1]);
    assert.equal(stroke.kind,'shoe');
    const guideKind=part=>c.pageContactGuide({...layout,composition:{...layout.composition,breakouts:[{...link,part}]}},[{},{}]).strokes[0].kind;
    assert.equal(guideKind('左膝から赤いタップシューズの靴先までの一続き'),'shoe');
    assert.equal(guideKind('踊り手の左足と靴'),'object','a whole crossing shoe must not be reduced to its toe');
    assert.equal(c.pageContactGuide({...layout,composition:{...layout.composition,breakouts:[{...link,part:'ユウの右前腕と指先'}]}},[{},{}]).strokes[0].kind,'hand');
    assert.equal(c.pageContactGuide({...layout,composition:{...layout.composition,breakouts:[{...link,part:'手に持った紙の端'}]}},[{},{}]).strokes[0].kind,'object');
    const targetX=Math.round(100*stroke.tip[0]/frames[1].w);
    const targetY=Math.round(100*stroke.tip[1]);
    const directions=c.breakoutFrameDirections(layout.composition,frames,[{},{}]);
    assert.ok(directions[1].contactActions[0].includes('('+targetX+'%,'+targetY+'%)'));
    for(const replacement of [{...link,timing:'separate_moment'},{...link,contact:undefined}]){
      assert.equal(c.pageContactGuide({...layout,composition:{...layout.composition,breakouts:[replacement]}},[{},{}]),null);
    }
    assert.equal(c.pageContactGuide({count:4,layout:'two_columns'},[]),null);
    const request={prepared:{plan:layout,source:{panels:[{},{}]},approvedImagePrompt:'approved'},prompt:'approved',inputCount:1,showTitle:true};
    const paths=[];
    const ctx={fillRect(){},save(){},restore(){},clip(){},beginPath(){},moveTo(){},lineTo(x,y){paths.push([x,y]);},closePath(){},stroke(){},arc(){},fill(){}};
    const canvas={getContext:()=>ctx,toDataURL:()=> 'data:image/png;base64,iVBORw=='};
    const attachment=firstPassContactAttachment(request,()=>canvas);
    assert.equal(attachment.role,'page_contact_geometry');
    assert.equal(canvas.width,560);
    assert.ok(paths.length>frames.length*3);
    for(const override of [{repair:true},{inputCount:16},{prompt:'edited contact'},{prepared:null}]){
      assert.equal(firstPassContactAttachment({...request,...override},()=>assert.fail('unexpected attachment')),null);
    }
  });

  test('guide for an authored diagonal separate-moment crossing draws one arm without a contact point',()=>{
    const frames=[
      {x:0,y:0,w:1,h:.6,corners:[[0,0],[1,0],[1,1],[0,2/3]]},
      {x:0,y:.4,w:1,h:.6,corners:[[0,0],[1,1/3],[1,1],[0,1]]},
    ];
    const link={panel:1,into:2,part:'伸ばした右腕',timing:'separate_moment',at:.6};
    const plan={count:2,layout:'free',composition:{layout:'free',frames,breakouts:[link]}};
    const panels=[{},{}];
    const guide=c.pageContactGuide(plan,panels);
    const [stroke]=guide.strokes;
    assert.equal(stroke.kind,'hand');
    assert.equal(stroke.source,0);
    assert.equal(stroke.target,1);
    assert.ok(Math.abs(stroke.seam[1]-(.4+.2*stroke.seam[0]))<1e-8);
    assert.ok(stroke.tip[1]>.4+.2*stroke.tip[0]);
    const ctx={fillRect(){},save(){},restore(){},clip(){},beginPath(){},moveTo(){},lineTo(){},closePath(){},stroke(){},arc(){assert.fail('no contact marker');},fill(){}};
    const canvas={getContext:()=>ctx,toDataURL:()=> 'data:image/png;base64,iVBORw=='};
    const request={prepared:{plan,source:{panels},approvedImagePrompt:'approved'},prompt:'approved',inputCount:1,showTitle:true};
    assert.equal(firstPassContactAttachment(request,()=>canvas).role,'page_contact_geometry');
  });

  test('a depicted clock time reaches the draft and first image as separate hands without adding clocks elsewhere',async()=>{
    const topic='棚の時計の針が一斉に六時を指し、一台の秒針だけが遅れる。';
    const draft=manualTopic=>buildScenarioDraftPrompt({scenarioMode:'experimental-manga',inputMode:'manual',manualTopic,customLocation:'',customOutfit:'',punchlineType:'Auto'});
    const handPositions=/6:00[^\n]*短針は6[^\n]*長針は12/;
    assert.match(draft(topic),handPositions);
    assert.match(draft(topic),/基準位置より反時計回り側/);
    assert.doesNotMatch(draft('棚のアナログ時計は九時を示す。秒針は正常に進む。'),/基準位置より反時計回り側/);
    assert.doesNotMatch(draft('この秒針は遅れていない。'),/基準位置より反時計回り側/);
    assert.match(draft('アナログ時計は九時二十分を示す。'),/9:20[^\n]*短針は9と10の間[^\n]*長針は4/);
    assert.match(draft('文字盤の針は１２時半で止まっている。'),/12:30[^\n]*短針は12と1の間[^\n]*長針は6/);
    for(const ordinary of ['六時までに集合する。','時計回りに十八度傾く画角。','デジタル時計の液晶は六時を示す。','ミオは六時の列車に乗ると言って腕時計をしまう。']){
      assert.doesNotMatch(draft(ordinary),/文字盤の読み取り/);
    }
    const input=inputFor({...composition,breakouts:[]});
    input.scenario=input.scenario.replace('ユウが幕を支える。',topic);
    const source=m.readExperimentalSource(input);
    for(const options of [{providerFamily:'chatgpt',colorMode:'color',imageReferenceCount:0},{providerFamily:'chatgpt',colorMode:'color',imageReferenceCount:1},{providerFamily:'gemini',colorMode:'monochrome'}]){
      const result=await m.prepareExperimentalManga({...input,...options},async()=>JSON.stringify(planFor(source)));
      assert.match(result.prompt,handPositions);
      assert.equal(result.prompt.match(/文字盤の読み取り/g).length,1);
      assert.ok(result.prompt.length<=32000);
    }
    const fourPanel=body.split('[5コマ目]')[0].replace('ユウが幕を支える。',topic);
    assert.match(buildMangaPrompt({scenario:fourPanel,castList:input.castList,colorMode:'color',providerFamily:'chatgpt'}),handPositions);
  });

  test('breakout schema failures identify the exact field while valid crossing stays intact',()=>{
    for(const [broken,field] of [
      [{part:'ユウの頭髪',into:1},'panel'],
      [{panel:3,part:'ユウの頭髪'},'into'],
      [{panel:3,part:'ユウの頭髪',into:[1]},'into'],
      [{panel:3,part:'ユウの頭髪',into:3},'into'],
      [{panel:3,into:1},'part']
    ]) assert.throws(()=>c.readPageComposition(inputFor({...composition,breakouts:[broken]}).scenario,5),error=>{
      assert.equal(error.code,'PAGE_COMPOSITION_CONTRACT');
      assert.ok(error.message.includes('breakouts[0].'+field));
      return true;
    });
    assert.deepEqual(c.readPageComposition(inputFor().scenario,5).breakouts,composition.breakouts);
  });

  test('generated page coordinates and a single wrapped target normalize without changing the scene',()=>{
    const frames=[{x:.55,y:0,w:.45,h:.34},{x:0,y:0,w:.55,h:.34,corners:[[.03,.02],[.55,0],[.53,.32],[0,.34]]},
      {x:.3,y:.37,w:.7,h:.63,borders:{left:'open'}},{x:0,y:.37,w:.3,h:.63,borders:{right:'open'}}];
    const generated={layout:'free',frames,reason:'旗を追う腕の流れと接点を読む',heroPanels:[3],foregrounds:[],breakouts:[{panel:3,part:'ユウの腕',into:[4]}],bleed:[]};
    const scenario=`PageComposition: ${JSON.stringify(generated)}\n${body}`;
    assert.throws(()=>c.readPageComposition(scenario,4),/corners/);
    const normalized=c.normalizeGeneratedPageComposition(scenario);
    const parsed=c.readPageComposition(normalized,4);
    assert.equal(parsed.breakouts[0].into,4);
    assert.deepEqual(parsed.frames[2],frames[2]);
    assert.deepEqual(parsed.frames[1].corners,[[.0545454545,.0588235294],[1,0],[.9636363636,.9411764706],[0,1]]);
    assert.ok(normalized.endsWith(body));
    assert.equal(c.normalizeGeneratedPageComposition(normalized),normalized);
    generated.breakouts[0].into=[2,4];
    const ambiguous=c.normalizeGeneratedPageComposition(`PageComposition: ${JSON.stringify(generated)}\n${body}`);
    assert.throws(()=>c.readPageComposition(ambiguous,4),/breakouts\[0\]\.into/);
  });

  test('new scenarios require bold default composition or an explicit story-grounded restraint reason',()=>{
    const missing={layout:'hero_bottom',reason:'最後の幕を大きく見せる',heroPanels:[5],breakouts:[],bleed:[{panel:5,edges:['bottom']}]};
    assert.throws(()=>c.assertGeneratedPageComposition(inputFor(missing).scenario,5),/restraintReason/);
    assert.deepEqual(c.assertGeneratedPageComposition(inputFor().scenario,5),composition);
    const quiet={...missing,restraintReason:'原入力で指定された静かな会話の間を守り、人物の動作を誇張しない。'};
    assert.equal(c.assertGeneratedPageComposition(inputFor(quiet).scenario,5).restraintReason,quiet.restraintReason);
    assert.deepEqual(c.readPageComposition(inputFor(missing).scenario,5),missing,'older imported scenarios remain usable');
  });

  test('STEP2 authored composition survives an omitted or conflicting STEP3 answer',async()=>{
    const input=inputFor(),source=m.readExperimentalSource(input),reply=planFor(source);
    reply.panels[2].camera='床から見上げる';
    const result=await m.prepareExperimentalManga(input,async()=>JSON.stringify(reply));
    assert.equal(result.plan.layout,composition.layout);
    assert.deepEqual(result.plan.panels[2].breakout,{part:'ユウの頭髪',into:1,required:true});
    assert.deepEqual(result.plan.panels[2].bleed,['right','bottom']);
    assert.ok(result.plan.panels[2].visualEffects.includes('hero_scale'));
    assert.equal(result.plan.panels[2].camera,source.panels[2].camera);
    assert.deepEqual(result.plan.expectedDialogue,source.dialogue);
    assert.match(result.prompt,/FULL BLEED P3.*right.*bottom/);
    assert.match(result.prompt,/REQUIRED BREAKOUT/);
    assert.match(result.prompt,/CROSSING EDGE: P3\.top -> P1\.bottom/);
    assert.match(result.prompt,/INCOMING FROM P3:.*bottom.*P3.*身体|INCOMING FROM P3: preserve its connected body, SOURCE Camera and medium/);
    assert.doesNotMatch(result.prompt,/外枠の四辺\/四隅を余白付きで画布内へ収め、切落とし\/画外拡張は禁止/);
    assert.doesNotMatch(result.prompt,/If a clean crossing is impossible, keep the body inside its source panel/);
    assert.match(m.buildExperimentalReviewPrompt(result.plan,result.source),/AUTHORED PAGE COMPOSITION/);
  });
  test('crossing directions come from adjacent frame geometry, never from panel numbering',()=>{
    const rects=c.experimentalLayout(5,'tall_right_middle');
    assert.equal(c.breakoutEdge(rects[2],rects[0]),'top');
    assert.equal(c.breakoutEdge(rects[0],rects[2]),'bottom');
    assert.equal(c.breakoutEdge(rects[2],rects[3]),'left');
    assert.equal(c.breakoutEdge(rects[3],rects[2]),'right');
    assert.match(c.SCENARIO_PAGE_COMPOSITION,/直立.*肩.*下辺/);
    assert.match(c.SCENARIO_PAGE_COMPOSITION,/肩越し.*別ポーズ/);
  });

  test('first image instructions place both ends of each authored crossing in the corresponding local frames',async()=>{
    const frames=[{x:0,y:0,w:1,h:.4},{x:.6,y:.4,w:.4,h:.3},{x:0,y:.4,w:.6,h:.3},{x:.5,y:.7,w:.5,h:.3},{x:0,y:.7,w:.5,h:.3}];
    const staged={layout:'free',frames,heroPanels:[1,2],reason:'踊り手の着地と、別の時点で幕が開く動きをつなぐ。',foregrounds:[],bleed:[],
      breakouts:[{panel:1,part:'踊り手の左足と靴',into:2,at:.25,timing:'same_action',contact:'踏板'},
        {panel:2,part:'衣装係の襟と肩',into:3,timing:'separate_moment'}]};
    for(const [colorMode,providerFamily,imageReferenceCount] of [
      ['color','chatgpt',0],['color','chatgpt',1],['monochrome','chatgpt',0],['color','gemini',0],
    ]){
      const input={...inputFor(staged),colorMode,providerFamily,imageReferenceCount,castList:'## 踊り手\n## 衣装係'};
      const actions=['踊り手が左足で踏み込む。','踊り手の左靴が踏板に触れ、衣装係は襟を押さえる。','幕が開いた別時点の衣装係が前へ出る。','二人が音を聞く。','衣装係がうなずく。'];
      input.scenario=input.scenario.replaceAll('ユウ「','衣装係「').replace(/状況: ユウが幕を支える。/g,()=>`状況: ${actions.shift()}`);
      const source=m.readExperimentalSource(input),response=planFor(source);
      response.panels.forEach((panel,i)=>{panel.action=source.panels[i].text.match(/^状況: (.*)$/m)[1];});
      const prepared=await m.prepareExperimentalManga(input,async()=>JSON.stringify(response));
      const prompt=prepared.prompt;
      const frame=n=>prompt.split(new RegExp('\\[PAGE FRAME P'+n+' \\|'))[1].split('[END PAGE FRAME P'+n+']')[0];
      assert.match(frame(1),/P1\.bottom.*\(70%,100%\).*踊り手の左足と靴/u);
      assert.match(frame(2),/INCOMING FROM P1:.*P2\.top.*\(25%,0%\).*踏板/u);
      assert.match(frame(2),/P2\.left.*衣装係の襟と肩/u);
      assert.match(frame(3),/INCOMING FROM P2:.*P3\.right.*別時点/u);
      assert.doesNotMatch(frame(4),/INCOMING FROM|踏板/u);
      assert.ok(prompt.length<=32000);
    }
  });

  test('older authored links infer one owner only for an explicit continuation from that source',()=>{
    const link={panel:2,into:3,part:'アキの靴'};
    const line='2コマ目からつながるアキの靴が敷居を踏む。';
    assert.equal(c.breakoutTiming(link,line),'same_action');
    assert.equal(c.breakoutTiming(link,'1コマ目からつながるアキの靴が見える。'),undefined);
    assert.equal(c.breakoutTiming(link,line+'その後、アキは座る。'),undefined);
    assert.equal(c.breakoutTiming({...link,timing:'separate_moment'},line),'separate_moment');
  });

  test('a simultaneous contact uses one landing point and the authored action in the image sent to draw',async()=>{
    const frames=[{x:.55,y:0,w:.45,h:.4},{x:0,y:0,w:.55,h:.4},{x:0,y:.4,w:1,h:.2},{x:.5,y:.6,w:.5,h:.4},{x:0,y:.6,w:.5,h:.4}];
    const link={panel:1,into:2,part:'ユウの右手',timing:'same_action',at:.55,contact:'真鍮の留め金'};
    const staged={layout:'free',frames,heroPanels:[1],reason:'留め金と、奥で反応する係員を見せる。',foregrounds:[],bleed:[],breakouts:[link]};
    const sourceAction='ユウの指が留め金を押す。奥で係員が箱を支える。';
    const otherPose='ユウの顔を正面に描き、もう一方の手で箱を押さえる。';
    for(const [colorMode,providerFamily,imageReferenceCount] of [['color','chatgpt',1],['color','chatgpt',0],['monochrome','chatgpt',1],['color','gemini',0]]){
      const input={...inputFor(staged),colorMode,providerFamily,imageReferenceCount,castList:'## ユウ\n## 係員'};
      input.scenario=input.scenario.replace('状況: ユウが幕を支える。\nユウ「確認2」','状況: '+sourceAction+'\n係員「閉まった」');
      const source=m.readExperimentalSource(input),reply=planFor(source);
      reply.panels[1].action=otherPose;
      const {prompt,plan}=await m.prepareExperimentalManga(input,async()=>JSON.stringify(reply));
      const frame=n=>prompt.split('[PAGE FRAME P'+n+' |')[1].split('[END PAGE FRAME P'+n+']')[0];
      assert.ok(!frame(2).includes(otherPose),'a second pose invented by the layout model reached the drawing');
      const landing=frame(1).match(/接点「真鍮の留め金」=P2内 (\([\d.]+%,[\d.]+%\))/u);
      assert.ok(landing,'source needs a landing inside P2, beyond the seam');
      const [x,y]=landing[1].match(/[\d.]+/g).map(Number);
      assert.ok(x>75&&x<100&&y>45&&y<65);
      const action=frame(2).match(/; Action: ([^\n]*)/)[1];
      assert.ok(action.includes(landing[0])&&action.includes(link.part)&&action.includes(sourceAction));
      assert.ok(frame(2).includes('閉まった'));
      assert.ok(!frame(3).includes(landing[0]));
      assert.deepEqual(plan.expectedCast[1].names,['係員']);
      assert.doesNotMatch(frame(2),/CONTACT DETAIL:/u);
      assert.ok(plan.panels[1].action.includes(sourceAction)&&!plan.panels[1].action.includes(otherPose),'the review must assess the same authored event as the drawing');
      assert.equal(source.panels[1].camera,plan.panels[1].camera);
      if(colorMode==='color'&&imageReferenceCount===1){
        const later={...input,scenario:input.scenario.replace('same_action','separate_moment')};
        const separate=await m.prepareExperimentalManga(later,async()=>JSON.stringify(reply));
        assert.ok(separate.prompt.includes(otherPose),'the other moment keeps its own staging');
        assert.ok(!separate.prompt.includes(landing[0]));
        assert.match(separate.prompt,/別カットを先に描き、その空いた部分の手前に前景を重ね/u);
        assert.match(separate.prompt,/輪郭の背後だけ枠と溝を隠す/u);
        assert.match(separate.prompt,/受け側の顔・手・道具から間をあけ、接触に見える接線を避ける/u);
        assert.doesNotMatch(separate.prompt,/共有動作 P1→P2/u);
        assert.match(separate.prompt,/INCOMING FROM P1: P2\.[^\n]+前景は一度だけ描く。[^\n]+受け側の別の位置や画面端から同じ部位が現れる描写を加えない/u);
        assert.match(separate.prompt,/INCOMING FROM P1:[^\n]+受け側の髪・顔・手・道具との間に背景が見える隙間を残す/u);
        assert.match(separate.prompt,/INCOMING FROM P1:[^\n]+先端の周りを先に背景だけの空きとし、受け側の人物・動作・道具をその空きの外に置く/u);
        assert.doesNotMatch(prompt,/INCOMING FROM P1:[^\n]+背景が見える隙間を残す/u);
        assert.doesNotMatch(prompt,/INCOMING FROM P1:[^\n]+先端の周りを先に背景だけの空き/u);
        assert.match(c.pageCompositionReview(separate.plan),/INDEPENDENT CUTS:.*gesture completed across the gutter/u);
        assert.match(c.pageCompositionReview(separate.plan),/A connected crossing can coexist with a detached duplicate/);
      }
    }
  });

  test('the sender and receiver share the authored contact instead of finishing it inside the sender too',async()=>{
    const frames=[{x:.5,y:0,w:.5,h:.4},{x:0,y:0,w:.5,h:.4},{x:0,y:.4,w:1,h:.2},{x:.5,y:.6,w:.5,h:.4},{x:0,y:.6,w:.5,h:.4}];
    const link={panel:1,into:2,part:'ユウの右手',timing:'same_action',at:.55,contact:'陶器の取っ手'};
    const staged={layout:'free',frames,heroPanels:[1],reason:'狭い境をまたいで取っ手をつかむ。',foregrounds:[],bleed:[],breakouts:[link]};
    const beat='片膝を曲げ、右手の指で陶器の取っ手を握り、左手で壁を支える。';
    const added='本人の正面でもう一つの取っ手を握り直す。';
    for(const [colorMode,providerFamily,imageReferenceCount] of [['color','chatgpt',1],['color','chatgpt',0],['monochrome','chatgpt',1],['color','gemini',1]]){
      const input={...inputFor(staged),colorMode,providerFamily,imageReferenceCount};
      input.scenario=input.scenario.replace('状況: ユウが幕を支える。','状況: '+beat);
      const source=m.readExperimentalSource(input),reply=planFor(source);
      reply.panels[0].action=added;
      const {prompt}=await m.prepareExperimentalManga(input,async()=>JSON.stringify(reply));
      const frame=prompt.split('[PAGE FRAME P1 |')[1].split('[END PAGE FRAME P1]')[0];
      assert.ok(prompt.includes(beat),'preserve the complete authored pose and contact at page level');
      assert.ok(!frame.includes(beat)&&!frame.includes(added),'the sender must not perform the complete contact a second time');
      assert.ok(frame.includes('P1.left')&&frame.includes('P2')&&frame.includes('確認1'));
      assert.ok(frame.includes(source.panels[0].camera));
      assert.match(prompt,/共有動作 P1→P2/);
      assert.match(prompt,/PANEL CUTS: 各コマを独立したカット/u);
      assert.match(prompt,/共有動作 P1→P2（同時刻の別々のカット/u);
      assert.match(prompt,/境界を越えて見せるのはユウの右手の輪郭だけ/u);
      assert.match(frame,/関節の間の長さと短縮遠近を保つ/u);
      assert.doesNotMatch(prompt,/二枠で一枚の演技/u);
    }
  });

  test('a specified five-finger crossing renders one hand in front of its contact and checks all tips',()=>{
    const frames=[{x:.5,y:0,w:.5,h:.5},{x:0,y:0,w:.5,h:.5}];
    const link={panel:1,into:2,part:'ユウの右手',timing:'same_action',contact:'手すり'};
    const panels=[{text:'手すりの手前で指先を5本とも見せる。'},{text:'奥で係員が振り返る。'}];
    const composition={layout:'free',frames,heroPanels:[],foregrounds:[],bleed:[],breakouts:[link]};
    const plan={count:2,layout:'free',composition,panels:panels.map(({text})=>({action:text}))};
    const [sender,receiver]=c.breakoutFrameDirections(composition,frames,panels);
    assert.match(sender.outgoing,/掌と指先は受入コマ側に一度だけ/u);
    assert.match(sender.outgoing,/袖口から手首を急に細くしない/u);
    assert.match(sender.outgoing,/枠の位置で袖の輪郭を突き出さない/u);
    assert.match(receiver.incoming.join(),/手すり.{0,16}背後/u);
    assert.match(receiver.incoming.join(),/親指と残る4本/u);
    assert.match(c.pageCompositionReview(plan),/thumb and four fingertips/i);
    assert.match(c.pageCompositionReview(plan),/abrupt pinch at the wrist/i);
    assert.equal(c.pageContactGuide(plan,panels).strokes[0].allFingers,true);
    const check={id:'breakout:P1',status:'pass',observed:'袖は送り側の下辺から受け側まで一続きで、枠線は袖の背後で途切れ、五本の指が見える。'};
    const result=check=>c.inspectCompositionChecks({compositionChecks:[check]},plan).checks[0].status;
    assert.equal(result(check),'uncertain','a claim of five tips does not locate them');
    const fingertips=[
      {digit:'thumb',position:[.82,.60],contour:'手すりの手前下端に丸い先端'},
      {digit:'index',position:[.75,.45],contour:'手すり上面右の爪と先端'},
      {digit:'middle',position:[.68,.42],contour:'白い反射の手前に一番長い輪郭'},
      {digit:'ring',position:[.61,.44],contour:'一つ左で先端が下を向く'},
      {digit:'little',position:[.56,.48],contour:'端の細い指の丸い先端'},
    ];
    assert.equal(result({...check,fingertips:fingertips.slice(0,3)}),'uncertain');
    assert.equal(result({...check,fingertips:[...fingertips.slice(0,4),null]}),'uncertain');
    assert.equal(result({...check,fingertips}),'pass');
    assert.equal(result({...check,fingertips:[...fingertips.slice(0,4),{...fingertips[4],position:fingertips[3].position}]}),'uncertain');
    assert.equal(result({...check,status:'fail'}),'fail');

    const ordinary=[{text:'右手で手すりをつかむ。'},panels[1]];
    assert.doesNotMatch(c.breakoutFrameDirections(composition,frames,ordinary)[1].incoming.join(),/親指と残る4本/u);
    const later={...composition,breakouts:[{...link,timing:'separate_moment'}]};
    assert.doesNotMatch(c.breakoutFrameDirections(later,frames,panels)[1].incoming.join(),/親指と残る4本/u);
  });

  test('a contact detail draws the receiving surface through the original lens and leaves its actor in the source',async()=>{
    const frames=[{x:.5,y:0,w:.5,h:.4},{x:0,y:0,w:.5,h:.4},{x:0,y:.4,w:1,h:.2},{x:.5,y:.6,w:.5,h:.4},{x:0,y:.6,w:.5,h:.4}];
    const staged={layout:'free',frames,heroPanels:[1],reason:'右手の触れた紙を受け側で明かす。',foregrounds:[],bleed:[],breakouts:[{panel:1,into:2,part:'ユウの右手',timing:'same_action',contact:'紙の鳥'}]};
    for(const [colorMode,providerFamily,imageReferenceCount] of [['color','chatgpt',1],['color','chatgpt',0],['monochrome','chatgpt',1],['color','gemini',1]]){
      const input={...inputFor(staged),colorMode,providerFamily,imageReferenceCount};
      const camera='ユウの右前上方からの望遠俯瞰。指と紙の鳥に寄る。';
      input.scenario=input.scenario.replace('[2コマ目]\n[Camera: 斜め上から俯瞰]\n[EMOTION: NORMAL]\n状況: ユウが幕を支える。',
        '[2コマ目]\n[Camera: '+camera+']\n[EMOTION: POP_ART]\n状況: ユウの右手が共有辺から続き、紙の鳥が揺れる。');
      const prepare=async input=>m.prepareExperimentalManga(input,async()=>JSON.stringify(planFor(m.readExperimentalSource(input))));
      const result=await prepare(input);
      const frame=(prompt,i)=>prompt.split('[PAGE FRAME P'+i+' |')[1].split('[END PAGE FRAME P'+i+']')[0];
      const receiving=frame(result.prompt,2);
      assert.match(receiving,/CONTACT DETAIL:/);
      assert.ok(receiving.includes(camera)&&receiving.includes('紙の鳥が揺れる')&&receiving.includes('確認2'));
      assert.ok(receiving.includes('POP_ART'));
      assert.doesNotMatch(receiving,/ACTOR MEDIUM:|頭\/肩の上面|頭頂・肩上面|反応する表情はその人自身の頭|ALL ACTORS/);
      assert.doesNotMatch(frame(result.prompt,3),/CONTACT DETAIL:/);
      if(colorMode==='color'&&imageReferenceCount===1&&providerFamily==='chatgpt'){
        const crowd=await prepare({...input,scenario:input.scenario.replace('紙の鳥が揺れる。','紙の鳥が揺れる。奥では観客が足を止める。')});
        assert.doesNotMatch(frame(crowd.prompt,2),/CONTACT DETAIL:/);
      }
    }
  });

  test('a slanted seam and an explicitly contained page keep their own geometry',()=>{
    const frames=[{x:0,y:0,w:1,h:.6,corners:[[0,0],[1,0],[1,1],[0,2/3]]},
      {x:0,y:.4,w:1,h:.6,corners:[[0,0],[1,1/3],[1,1],[0,1]]}];
    const link={panel:1,into:2,part:'衣裳の裾',at:.25};
    const cues=c.breakoutFrameDirections({breakouts:[link]},frames,[{},{}]);
    assert.match(cues[0].outgoing,/P1\.bottom \(25%,75%\)/);
    assert.match(cues[1].incoming[0],/P2\.top \(25%,8%\)/);
    assert.deepEqual(c.breakoutFrameDirections({breakouts:[]},frames,[{},{}]),[{outgoing:'',incoming:[]},{outgoing:'',incoming:[]}]);
  });

  test('one continuous actor is not required as a second local body, and a later appearance and dialogue survive',async()=>{
    const original={...composition,breakouts:[{panel:3,part:'ユウの肩と襟',into:1,timing:'same_action'}]};
    for(const timing of ['same_action','separate_moment']){
      const input=inputFor({...original,breakouts:[{...original.breakouts[0],timing}]});
      input.castList+='\n## ナオ';
      input.scenario=input.scenario.replace('状況: ユウが幕を支える。','状況: ユウが幕を支える。ナオはその布を見る。');
      const source=m.readExperimentalSource(input);
      const prepared=await m.prepareExperimentalManga(input,async()=>JSON.stringify(planFor(source)));
      const names=prepared.plan.expectedCast.find(row=>row.panel===1).names;
      assert.ok(names.includes('ナオ'),'the independent actor remains visible');
      assert.equal(names.includes('ユウ'),timing==='separate_moment');
      assert.ok(prepared.plan.expectedDialogue.some(line=>line.speaker==='ユウ'&&line.text==='確認1'));
    }
  });

  test('a required crossing uses the actual shared edge and keeps the scripted reveal in its own frame', async()=>{
    const input=inputFor();
    input.scenario=input.scenario
      .replace('状況: ユウが幕を支える。','状況: ユウの前腕が上辺から入る。手の中の仕掛けの正体はまだ隠す。')
      .replace('[5コマ目]', '[5コマ目: 仕掛けの正体を明かす]');
    const source=m.readExperimentalSource(input);
    const result=await m.prepareExperimentalManga(input,async()=>JSON.stringify(planFor(source)));
    assert.match(result.prompt,/receiving edge P1\.bottom.*takes priority over conflicting panel prose/);
    assert.match(result.prompt,/READER REVEAL:.*開示前.*接触.*識別.*遮蔽/);
    assert.match(result.prompt,/遮蔽を指定したコマ: P1/);
    assert.match(result.prompt,/手の中の仕掛けの正体はまだ隠す/);
    assert.deepEqual(result.plan.expectedDialogue,source.dialogue);
  });

  test('a wide-angle action climax reserves the shared edge for the authored limb', async()=>{
    const input=inputFor({...composition,layout:'free',frames:c.experimentalLayout(5,composition.layout),breakouts:[{panel:3,part:'ユウの右前腕',into:1}]});
    input.scenario=input.scenario.replace('[3コマ目]\n[Camera: 斜め上から俯瞰]\n[EMOTION: NORMAL]\n状況: ユウが幕を支える。',
      '[3コマ目]\n[Camera: 床近くから広角で見上げる]\n[EMOTION: NORMAL]\n状況: ユウが踏み込み、右前腕を伸ばして幕を支える。');
    const source=m.readExperimentalSource(input);
    const result=await m.prepareExperimentalManga(input,async()=>JSON.stringify(planFor(source)));
    const climax=result.prompt.split('\n').find(line=>line.startsWith('ACTION CLIMAX P3:'));
    assert.match(climax,/最前面はユウの右前腕.*P3\.top.*P1\.bottom/);
    assert.match(climax,/指定の部位の付け根.*受入枠まで/);
    assert.match(climax,/P3 → P1: P3\.top から P1\.bottom へ、台本の動きと指定通過点を合わせ/);
    assert.doesNotMatch(climax,/元のポーズの輪郭を[上下左右]/);
    assert.match(result.prompt,/床近くから広角で見上げる/);
  });

  test('required breakout is one page-level body, with recipient medium scoped to local actors',async()=>{
    const input=inputFor(),source=m.readExperimentalSource(input);
    const result=await m.prepareExperimentalManga(input,async()=>JSON.stringify(planFor(source)));
    assert.match(result.prompt,/PAGE FOREGROUND F1:.*P3.*P1/);
    assert.match(result.prompt,/ONE physical body.*ONE head/);
    assert.doesNotMatch(result.prompt,/Place the action endpoint/);
    assert.match(result.prompt,/Keep the source pose/);
    assert.match(result.prompt,/Show the named part beyond the edge; hide BOTH frame line and gutter/);
    assert.equal(c.pageContactGuide(result.plan,source.panels),null);
    assert.match(result.prompt,/SOURCE MEDIUM: NORMAL/);
    assert.match(result.prompt,/FRAME MEDIUM P1[^\n]*LOCAL ACTORS ONLY/);
    assert.match(result.prompt,/receiving-panel Camera.*do not reproject/);
    const legacy=m.readExperimentalSource(inputFor(null));
    const old=await m.prepareExperimentalManga(inputFor(null),async()=>JSON.stringify(planFor(legacy)));
    assert.doesNotMatch(old.prompt,/PAGE FOREGROUND F1|LOCAL ACTORS ONLY/);
  });

  test('partial observation cannot pass but independently grounded composition failures remain repairable',()=>{
    const source=m.readExperimentalSource(inputFor()),plan=c.applyPageComposition(planFor(source),source);
    const bounds=m.experimentalLayout(plan.count,plan.layout).map(r=>[r.x,r.y,r.w,r.h]);
    const review={status:'warning',observedCount:5,readingOrder:'pass',camera:'uncertain',style:'uncertain',story:'uncertain',anatomy:'uncertain',pageText:'uncertain',breakout:'fail',issues:['頭と肩の越境が接続していない。'],pageEvidence:'題字の文字は判読できる。',
      observedFrames:bounds.map(b=>({bounds:b,edgeEvidence:'白い溝と黒い枠線の連続を確認。'})),
      compositionChecks:[{id:'breakout:P3',status:'fail',observed:'受入コマには独立した頭があり、大コマの胴と首はつながっていない。',materialImpact:'material',impactReason:'頭と胴が分断され、誰の動作か読めない。'}],corrections:[],
      evidence:bounds.map((b,i)=>({panel:i+1,bounds:b,center:[b[0]+b[2]/2,b[1]+b[3]/2],camera:'顔と肩の上面がはっきり見える。',style:'墨線と網点で描かれている。',story:'人物は幕を手で支えている。',anatomy:'腕と肩の接続が見える。',breakout:i===0?'大コマからの連続ではなく、別の頭が枠内に見える。':null}))};
    review.evidence[4].story=null;
    const checked=m.validateExperimentalReview(review,plan);
    assert.equal(checked.status,'unverified');
    assert.ok(checked.validationErrors.length);
    assert.deepEqual(m.experimentalRepairIssues(checked,plan).map(i=>i.type),['page_composition']);
    assert.equal(m.validateExperimentalReview(checked,plan).status,'unverified','retaining evidence never turns the incomplete inspection into a pass');
    const uncertain=structuredClone(checked);uncertain.compositionChecks[0].status='uncertain';
    assert.deepEqual(m.experimentalRepairIssues(uncertain,plan),[]);
    const noPixels=structuredClone(checked);delete noPixels.observedFrames;
    assert.deepEqual(m.experimentalRepairIssues(noPixels,plan),[]);
    const noEndpoint=structuredClone(checked);noEndpoint.evidence.forEach(e=>e.breakout=null);
    assert.deepEqual(m.experimentalRepairIssues(noEndpoint,plan),[]);
    const brokenRoot=structuredClone(checked);brokenRoot.validationErrors.push('observedFrames: ambiguous or overlapping actual frame bounds');
    assert.deepEqual(m.experimentalRepairIssues(brokenRoot,plan),[]);
  });
  test('a grounded missing foreground reaches repair even when the review omits a correction entry',()=>{
    const source=m.readExperimentalSource(inputFor()),plan=c.applyPageComposition(planFor(source),source);
    plan.composition.breakouts=[];
    plan.composition.foregrounds=[{panel:3,character:'ユウ',over:[1],placement:'肩と上腕を隣の余白へ連続して重ねる'}];
    const bounds=m.experimentalLayout(plan.count,plan.layout).map(r=>[r.x,r.y,r.w,r.h]);
    const review={validationErrors:[],observedCount:plan.count,corrections:[],
      observedFrames:bounds.map(b=>({bounds:b,edgeEvidence:'白い溝と黒い枠線の連続を確認。'})),
      compositionChecks:[{id:'foreground:P3',status:'fail',observed:'大コマの人物が小コマと同じ尺度に縮み、中心動作の腕も切れて読めない。',materialImpact:'material',impactReason:'主役の大小差と中心動作が欠落している。'}],
      evidence:bounds.map((b,i)=>({panel:i+1,bounds:b,anatomy:'首、肩、腕は一つの身体として接続している。',breakout:'肩の輪郭は黒いコマ枠の手前で終わっている。'}))};
    const issues=m.experimentalRepairIssues(review,plan);
    assert.equal(issues.length,1);
    assert.equal(issues[0].type,'page_composition');
    assert.match(issues[0].correction,/ユウ.*P1.*連続/);
    assert.doesNotMatch(issues[0].correction,/人物・主動作を隣接する小コマに対して大きく見せる/);
    for(const status of ['pass','uncertain']) {
      const acceptable=structuredClone(review);acceptable.compositionChecks[0].status=status;
      assert.deepEqual(m.experimentalRepairIssues(acceptable,plan),[]);
    }
    const missingEvidence=structuredClone(review);missingEvidence.evidence.forEach(e=>e.breakout=null);
    assert.deepEqual(m.experimentalRepairIssues(missingEvidence,plan),[]);
    const malformed=structuredClone(review);malformed.validationErrors=['observedFrames: ambiguous'];
    assert.deepEqual(m.experimentalRepairIssues(malformed,plan),[]);
    const partial=structuredClone(review);partial.validationErrors=['evidence[5].story'];
    assert.match(m.experimentalRepairIssues(partial,plan)[0].correction,/ユウ.*P1.*連続/);
  });

  test('foreground repairs locate authored source and receiving boundaries without inventing a diagonal edge',()=>{
    const frames=[{x:.52,y:0,w:.48,h:.2},{x:0,y:0,w:.48,h:.2},{x:.52,y:.22,w:.48,h:.22},
      {x:0,y:.22,w:.48,h:.48},{x:.52,y:.46,w:.48,h:.24},{x:0,y:.72,w:1,h:.28}];
    for(const [panel,over,route] of [[4,3,'P4右辺→P3左側内側'],[3,4,'P3左辺→P4右側内側'],
      [3,5,'P3下辺→P5上側内側'],[5,3,'P5上辺→P3下側内側'],[2,5,null]]) {
      const plan={count:6,layout:'free',panels:[],composition:{layout:'free',frames,heroPanels:[],breakouts:[],bleed:[],
        foregrounds:[{panel,over:[over],character:'ユウ',placement:'肩と上腕だけを隣の余白へ重ねる'}]}};
      const bounds=frames.map(r=>[r.x,r.y,r.w,r.h]);
      const review={observedCount:6,corrections:[],observedFrames:bounds.map(b=>({bounds:b,edgeEvidence:'白い溝と黒い枠線の連続を確認。'})),
        compositionChecks:[{id:`foreground:P${panel}`,status:'fail',observed:'人物が枠内へ縮み、肩と主動作の腕が切れて見えない。',materialImpact:'material',impactReason:'必要な主動作が切れて物語の帰結が読めない。'}],
        evidence:bounds.map((b,i)=>({panel:i+1,bounds:b,anatomy:'肩と胴体は一つの身体として連続している。',breakout:'肩は元の枠内に収まり、隣のコマへの連続がない。'}))};
      const [issue]=m.experimentalRepairIssues(review,plan);
      assert.ok(issue.correction.includes(`P${panel}[`));assert.ok(issue.correction.includes(`P${over}[`));
      assert.match(issue.correction,/漫画領域の左上基準/);
      assert.ok(issue.correction.includes('肩と上腕だけを隣の余白へ重ねる'));
      assert.doesNotMatch(issue.reason,/expected:/,'the full expected instruction occurs once, in correction');
      if(route)assert.ok(issue.correction.includes(route),issue.correction);
      else assert.doesNotMatch(issue.correction,/[左右上下]辺→/,'diagonal frames have no inferred shared edge');
      if(panel===4) {
        assert.match(issue.correction,/P4\[x0–48%,y22–70%\]/);
        assert.match(issue.correction,/左側2段目/);
        assert.match(issue.correction,/右側2段目/);
      }
    }
  });

  test('incoming authored bodies belong to their source in both renderer and QA cast counts',async()=>{
    const input=inputFor({layout:'tall_right_top',reason:'登場を大きく見せて札の発見へつなぐ',heroPanels:[1],breakouts:[{panel:1,part:'ユウの頭と肩',into:2}],bleed:[]});
    input.castList='## ユウ\n## ヒカリ';
    input.scenario=input.scenario.replace('[2コマ目]\n[Camera: 斜め上から俯瞰]\n[EMOTION: NORMAL]\n状況: ユウが幕を支える。\nユウ「確認2」',
      '[2コマ目]\n[Camera: 左上から札とヒカリを見下ろす寄り]\n[EMOTION: SKETCH]\n状況: 1コマ目からユウの頭と肩が上の空間へ越境したまま、ヒカリは札を読む。\nヒカリ「幕の札だ！」');
    const source=m.readExperimentalSource(input);
    const result=await m.prepareExperimentalManga(input,async()=>JSON.stringify(planFor(source)));
    assert.deepEqual(result.plan.expectedCast[0].names,['ユウ']);
    assert.deepEqual(result.plan.expectedCast[1].names,['ヒカリ']);
    const target=result.prompt.split('[PAGE FRAME P2 |')[1].split('[END PAGE FRAME P2]')[0];
    assert.match(target,/CAST COUNT: \[ヒカリ\] each EXACTLY ONCE/);
    assert.doesNotMatch(target,/CAST COUNT:[^\n]*ユウ|ABSENT:[^\n]*ユウ|SOLO:|MONOLOGUE:/);
    assert.match(target,/LOCAL CAST SCOPE:.*\[ユウ\]/);
    assert.ok(result.prompt.includes('1コマ目からユウの頭と肩が上の空間へ越境したまま'),'source artwork staging remains intact');
    assert.equal(result.plan.expectedDialogue[1].speaker,'ヒカリ');
    // Without authored ownership, a visible partial actor is still a required body.
    const legacy={...input,scenario:input.scenario.replace(/^PageComposition:.*\n/,'')};
    const legacySource=m.readExperimentalSource(legacy);
    const legacyPlan=m.validateExperimentalPlan(planFor(legacySource),legacySource);
    assert.deepEqual(legacyPlan.expectedCast[1].names.sort(),['ヒカリ','ユウ']);
  });
  test('invalid bleed, detached breakout and malformed metadata fail before spending on STEP3',async()=>{
    for(const bad of [
      {...composition,bleed:[{panel:3,edges:['left']}]},
      {...composition,breakouts:[{panel:5,part:'頭',into:1}]},
      {...composition,heroPanels:[9]},
      {...composition,layout:'invented'},
    ]) {
      const input=inputFor(bad);
      assert.equal(v.validateMangaScenario(input.scenario,input.castList,{scenarioMode:'experimental-manga'}).ok,false);
      let calls=0;
      await assert.rejects(m.prepareExperimentalManga(input,async()=>{calls++;return '{}';}),/PageComposition/);
      assert.equal(calls,0);
    }
    const input=inputFor();input.scenario=input.scenario.replace(/PageComposition: .*/, 'PageComposition: {broken');
    assert.equal(v.validateMangaScenario(input.scenario,input.castList,{scenarioMode:'experimental-manga'}).ok,false);
  });
  test('legacy scenarios retain ordinary margins and optional breakout semantics',async()=>{
    const input=inputFor(null),source=m.readExperimentalSource(input);
    const result=await m.prepareExperimentalManga(input,async()=>JSON.stringify(planFor(source)));
    assert.equal(result.plan.layout,'two_columns');
    assert.doesNotMatch(result.prompt,/FULL BLEED P/);
    assert.match(result.prompt,/外枠の四辺\/四隅を余白付きで画布内|外周四辺を画布内/);
    assert.deepEqual(result.plan.expectedDialogue,source.dialogue);
  });
  test('full-body framing keeps the authored breakout connected across frames instead of containing it',async()=>{
    const input=inputFor({...composition,breakouts:[{panel:3,part:'ユウの頭全体・両肩・右腕',into:1}]});
    input.scenario=input.scenario.replaceAll('斜め上から俯瞰','床すれすれから見上げる全身ショット');
    const source=m.readExperimentalSource(input);
    const result=await m.prepareExperimentalManga(input,async()=>JSON.stringify(planFor(source)));
    const frame=n=>result.prompt.split(`[PAGE FRAME P${n} |`)[1].split(`[END PAGE FRAME P${n}]`)[0];
    assert.doesNotMatch(frame(3),/頭から両靴とその先の床\/頭上余白を枠内|head-to-feet inside panel/);
    assert.match(frame(3),/全身.*ページ内/);
    assert.match(frame(3),/頭全体・両肩・右腕.*P1/);
    assert.match(frame(1),/頭から両靴とその先の床\/頭上余白を枠内/);
    assert.equal(result.plan.panels[2].camera,source.panels[2].camera);
  });
  test('bleed extends behind page lettering with credits on or off while ordinary footer margins stay intact',async()=>{
    for(const showWatermarks of [true,false]) {
      const input={...inputFor(),showWatermarks};
      const source=m.readExperimentalSource(input);
      const result=await m.prepareExperimentalManga(input,async()=>JSON.stringify(planFor(source)));
      assert.doesNotMatch(result.prompt,/FOOTER ONLY, below the last panel|leave (?:the bottom margin|footer) blank/);
      assert.match(result.prompt,/bottom.*artwork|artwork.*bottom/);
      assert.equal(result.plan.expectedDialogue.length,5);
      assert.equal(renderOptions.assertRenderOptions(result.prompt,{mosaicCopyrightedCharacters:false,showWatermarks,showTitle:true}),result.prompt);
      if(showWatermarks) assert.match(result.prompt,/Bottom-left EXACTLY/);
      else assert.match(result.prompt,/watermarks=off/);
    }
    const input={...inputFor(null),showWatermarks:false},source=m.readExperimentalSource(input);
    const result=await m.prepareExperimentalManga(input,async()=>JSON.stringify(planFor(source)));
    assert.match(result.prompt,/leave the bottom margin blank|leave footer blank/);
    const topInput={...inputFor({...composition,breakouts:[],bleed:[{panel:1,edges:['top']}]}),showWatermarks:true};
    const topSource=m.readExperimentalSource(topInput);
    const topResult=await m.prepareExperimentalManga(topInput,async()=>JSON.stringify(planFor(topSource)));
    assert.doesNotMatch(topResult.prompt,/Top title EXACTLY[^\n]*白地中央/);
    assert.match(topResult.prompt,/Top title EXACTLY[^\n]*(?:上端|上タチキリ)/);
    assert.match(topResult.prompt,/FOOTER ONLY: Bottom-left EXACTLY/);
  });
  test('native page-text verification keeps required title but does not require hidden footer credits',async()=>{
    for(const showTitle of [true,false]) {
      const input={...inputFor(),showTitle,showWatermarks:true};input.scenario='## タイトル: 出番\n'+input.scenario;
      const source=m.readExperimentalSource(input);
      const prepared=await m.prepareExperimentalManga(input,async()=>JSON.stringify(planFor(source)));
      const prompt=m.buildExperimentalReviewPrompt(prepared.plan,prepared.source,{...input,finalPrompt:prepared.prompt});
      const frames=m.experimentalLayout(5,prepared.plan.layout).map(r=>({bounds:[.01+.98*r.x,.05+.90*r.y,.98*r.w,.88*r.h]}));
      const result=await m.reviewExperimentalImage({image:{mimeType:'image/png',base64Img:'fixture-only'},plan:prepared.plan,prompt},async()=>({text:JSON.stringify({status:'unverified',pageEvidence:showTitle?'出番。下部の文字は絵に隠れて見えない。':'下部の文字は絵に隠れて見えない。',evidence:[]})}),{detect:async()=>frames,inspect:async()=>({width:2240,height:3168}),crop:async()=>({dataUrl:'fixture-crop'})});
      assert.deepEqual(result.review.expectedPageText,showTitle?['出番']:[]);
      assert.equal(result.review.pageTextOptional,!showTitle);
      assert.notEqual(result.review.status,'pass','a footer waiver does not certify unobserved panels');
    }
  });
  test('composition QA separates visible failure, authorized bleed and missing evidence',()=>{
    const plan={composition};
    const compositionChecks=c.requiredCompositionChecks(plan).map(check=>({...check,status:'pass',observed:check.id.startsWith('breakout:')
      ?'右手の輪郭は隣のコマへ続き、共有する枠線が手の背後で消える。'
      :'対象人物の輪郭とページ端へ続く背景がはっきり見える。'}));
    assert.equal(c.inspectCompositionChecks({compositionChecks},plan).status,'pass');
    assert.equal(c.inspectCompositionChecks({compositionChecks:[]},plan).status,'uncertain');
    assert.equal(c.inspectCompositionChecks({compositionChecks:compositionChecks.slice(1)},plan).status,'uncertain');
    const failed=structuredClone(compositionChecks);
    failed[2].status='fail';failed[2].observed='指定の右辺に白い余白と外枠線が残り、背景が画布端へ届いていない。';
    assert.equal(c.inspectCompositionChecks({compositionChecks:failed},plan).status,'fail');
    failed[2].observed='';
    assert.equal(c.inspectCompositionChecks({compositionChecks:failed},plan).status,'uncertain');
    assert.equal(c.inspectCompositionChecks({},{}).status,'not_requested');
  });
  test('normal QA requires authored effects and repairs only a grounded missing effect',()=>{
    const source=m.readExperimentalSource(inputFor()),plan=c.applyPageComposition(planFor(source),source);
    const review={status:'pass',observedCount:5,readingOrder:'pass',camera:'pass',style:'pass',story:'pass',anatomy:'pass',pageText:'pass',breakout:'pass',issues:[],pageEvidence:'題字と下部のクレジット全文が読める。',
      compositionChecks:c.requiredCompositionChecks(plan).map(check=>({...check,status:'pass',observed:'指定の人物の輪郭と背景が境界を越えて連続して見える。'})),corrections:[],
      evidence:plan.panels.map((p,i)=>({panel:i+1,camera:'人物の頭頂と肩の上面がはっきり見える。',style:'人物と背景に通常漫画の墨線と網点が見える。',story:'手と布が接続して脚本の主動作を表している。',anatomy:'頭から首と肩が一続きで手足も自然につながる。'}))};
    assert.equal(m.validateExperimentalReview(review,plan).status,'pass');
    const missing={...review,compositionChecks:[]};
    assert.equal(m.validateExperimentalReview(missing,plan).status,'unverified');
    const failed=structuredClone(review);failed.compositionChecks[2].status='fail';
    failed.compositionChecks[2].observed='右外周に白余白と黒枠が残り、布と背景が端へ届かない。';
    failed.corrections=[{type:'page_composition',panel:3,subject:'右タチキリ',observed:failed.compositionChecks[2].observed,expected:'背景と布が右端まで連続する。',correction:'右余白と外枠だけを取り除き、同じ背景と布を画布端までつなぐ。',materialImpact:'material',impactReason:'指定された外周タチキリが描かれていない。'}];
    const checked=m.validateExperimentalReview(failed,plan);
    assert.equal(checked.status,'warning');
    assert.equal(m.experimentalRepairIssues(checked,plan).filter(i=>i.type==='page_composition').length,0,'a white margin alone does not prove story damage');
    Object.assign(failed.compositionChecks[2],{observed:'右余白で必要な手と布が切れ、受渡し動作が読めない。',materialImpact:'material',impactReason:'必要な手と布の接点が欠け、中心動作が成立しない。'});
    assert.equal(m.experimentalRepairIssues(m.validateExperimentalReview(failed,plan),plan).filter(i=>i.type==='page_composition').length,1);
    failed.compositionChecks[2].status='uncertain';
    assert.equal(m.experimentalRepairIssues(m.validateExperimentalReview(failed,plan),plan).filter(i=>i.type==='page_composition').length,0);
    const optional={...plan};delete optional.composition;
    assert.equal(m.experimentalRepairIssues({...checked,pageComposition:'fail'},optional).filter(i=>i.type==='page_composition').length,0);
  });
} finally {await server.close();}
