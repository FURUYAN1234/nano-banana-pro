import test from 'node:test';
import assert from 'node:assert/strict';
import {drawingPaperBudget,drawingPaperPrompt,setDrawingPaperLine} from '../src/lib/drawing-paper.js';
import {printDefaults,printProfiles,getGeometry,planPrintExport} from '../src/lib/print-plan.js';
import {defaultPageFit,resetPlacement} from '../src/lib/manuscript-selection.js';
import {MANGA_MANUSCRIPT_STANDARD} from '../src/lib/manga-manuscript-format.js';

test('changing a paper replaces just its layout instruction, preserving user text and reference roles',()=>{
  const authored='手書きの変更\n[API IMAGE REFERENCE ROLES]\nDo not print this reference manifest in the image.\n';
  const first=setDrawingPaperLine(authored,{profile:'a4'});
  const second=setDrawingPaperLine(first,{profile:'shueisha'});
  assert.equal(first,authored+drawingPaperPrompt({profile:'a4'})+'\n');
  assert.equal(second,authored+drawingPaperPrompt({profile:'shueisha'})+'\n');
  assert.equal(setDrawingPaperLine(second,printDefaults),authored);
  assert.equal(setDrawingPaperLine('',{profile:'a4'}),'');
});

test('compiled margins and panel coordinates target each live frame without changing authored dialogue',()=>{
  for(const [header,top] of [
    ['A4縦、外周全体を保持。左右白余白各0.6%、残り98.8%をコマに使用し切り落とさない。上6.5%は題字、中91.3%はコマと溝、下2.2%はフッター。',6.5],
    ['A4縦。基本の左右余白は各0.6%。下記FULL BLEED指定辺だけ絵を画布端まで延長。題字と題字用の空白帯は不要。',0.6],
    ['上6.5%題字、中91.3%漫画/溝、下2.2%フッター。 左右余白各0.6%、白溝。',6.5],
    ['題字帯なし、旧題字領域も漫画に配分。下2.2%フッター。 左右余白各0.6%、白溝。',0.6],
    ['PAGE:A4 210:297; no title/header band; panels+gutters97.8% minus the small outer top safety inset; footer2.2%, inset0.6%, no clipping.',0.6],
  ]){
    const prompt=header+'\n[PAGE FRAME P1] 台詞「残り98.8%だ！」\n';
    let last=prompt;
    for(const spec of printProfiles.filter(p=>p.fit==='match')){
      const settings={profile:spec.id};
      const next=setDrawingPaperLine(last,settings);
      assert.equal(setDrawingPaperLine(next,settings),next);
      assert.equal(setDrawingPaperLine(next,printDefaults),prompt);
      assert.ok(next.length-prompt.length<=drawingPaperBudget(settings));
      assert.doesNotMatch(next,/残り98\.8%をコマ|左右余白各0\.6%|inset0\.6%/);
      assert.ok(next.includes('台詞「残り98.8%だ！」'));
      assert.ok(next.includes('W:H='+spec.innerWidth+':'+spec.innerHeight));
      const [,l,r,t,b]=next.match(/x ([\d.]+)–([\d.]+)%, y ([\d.]+)–([\d.]+)% of A4/).map(Number);
      assert.equal(t,top);
      assert.equal(b,97.8);
      assert.equal(l+r,100);
      const ratio=(r-l)*1120/((b-t)*1584);
      assert.ok(Math.abs(ratio*spec.innerHeight/spec.innerWidth-1)<.0002,spec.id);
      last=next;
    }
  }
});

test('all interactive defaults preserve aspect ratio, including a deliberately wide frame',()=>{
  for(const p of printProfiles){
    const fit=defaultPageFit(p.id);
    const settings={...printDefaults,profile:p.id};
    const page={width:2240,height:3168,fit,panelFrame:{x:30,y:400,w:2180,h:2300}};
    const g=getGeometry(settings,page);
    const {width,height}=g.placement;
    assert.ok(Math.abs(width-height*page.width/page.height)<1,p.id);
    if(p.fit==='match'){
      assert.equal(g.fit,'inner');
      assert.equal(g.alignment.scaleX,g.alignment.scaleY);
      assert.ok(g.alignment.extraHeight>0);
    }
  }
});

test('a different horizontal scale requires explicit confirmation, invalidated on paper change',()=>{
  const page={id:'p',width:2240,height:3168,fit:'match',panelConfirmed:true};
  const settings={...printDefaults,profile:'a4'};
  assert.throws(()=>planPrintExport([page],settings),{code:'PRINT_STRETCH'});
  const agreed={...page,stretchApproved:true};
  assert.doesNotThrow(()=>planPrintExport([agreed],settings));
  assert.equal(resetPlacement(agreed).stretchApproved,false);
});

test('no extra prompt or budget cost for existing original-size drawings',()=>{
  for(const settings of [undefined,null,{},printDefaults,{profile:'original'}]){
    assert.equal(drawingPaperPrompt(settings),'');
  }
});

test('each print preset keeps the original art canvas and uses actual export dimensions',()=>{
  for(const p of printProfiles.filter(p=>!p.pending&&p.id!=='original')){
    const settings=Object.freeze({...printDefaults,profile:p.id});
    const prompt=drawingPaperPrompt(settings);
    const spec=p.id==='custom'?settings.custom:p;
    assert.match(prompt,/^PRINT LAYOUT: Keep A4 portrait art\./);
    assert.doesNotMatch(prompt,/[\r\n]|undefined|NaN/);
    assert.ok(prompt.length<=400,p.id);
    assert.ok(prompt.includes(`Output sheet ${spec.width}x${spec.height} mm`));
    assert.ok(prompt.includes(`faces, dialogue and key details fully inside the ${spec.innerWidth}x${spec.innerHeight} mm`));
    assert.match(prompt,/No guides, crop marks, dimensions, extra text or extra margins/);
    if(p.innerOnly)assert.doesNotMatch(prompt,/Trim|bleed/);
    else {
      assert.ok(prompt.includes(`Trim ${spec.trimWidth}x${spec.trimHeight} mm`));
      assert.ok(prompt.includes(`Only on requested full-bleed edges extend art past trim through the ${spec.bleed} mm bleed`));
    }
    const {alignment,guides,bounds}=getGeometry(settings,MANGA_MANUSCRIPT_STANDARD);
    assert.equal(prompt.includes('panel block'),Boolean(alignment));
    assert.match(prompt,/Never stretch art/);
    assert.equal(prompt.includes('Favor this frame ratio'),Boolean(alignment));
    assert.equal(prompt.includes('below center'),Boolean(p.innerOffsetY));
    if(p.innerOffsetY)assert.ok(prompt.includes(p.innerOffsetY+' mm below center'));
    // Publisher safe lines can differ between left/right pages. Keeping all
    // key features in the inner box must satisfy both orientations.
    for(const side of ['left','right']){
      const safe=(side===settings.start?guides:getGeometry(settings,MANGA_MANUSCRIPT_STANDARD,side).guides)
        .find(g=>g.kind==='safe');
      if(!safe)continue;
      const inner=bounds.inner;
      assert.ok(inner.left>=safe.left&&inner.top>=safe.top,p.id);
      assert.ok(inner.left+inner.width<=safe.left+safe.width&&inner.top+inner.height<=safe.top+safe.height,p.id);
    }
  }
});

test('custom paper live area uses the placed image rather than the paper margins',()=>{
  const custom={width:210,height:330,dpi:300,innerWidth:105,innerHeight:148.5,trimWidth:180,trimHeight:250,bleed:0};
  const prompt=drawingPaperPrompt({profile:'custom',custom});
  assert.match(prompt,/105x148\.5 mm live area/);
  assert.match(prompt,/Trim 180x250 mm/);
  assert.match(prompt,/zero bleed/);
  const values=prompt.match(/image x ([\d.]+)–([\d.]+)%, y ([\d.]+)–([\d.]+)%/).slice(1).map(Number);
  // A4 source height is about 297 mm here, versus the sheet's 330 mm.
  for(const [i,percent] of values.entries())assert.ok(Math.abs(percent-(i%2?75:25))<.05);
});

test('invalid paper is rejected with the print error code and a Japanese recovery hint',()=>{
  for(const [changes,code] of [
    [{bleed:100},'PRINT_FRAME'],[{innerWidth:0},'PRINT_FRAME'],
    [{height:NaN},'PRINT_FRAME'],[{dpi:0},'PRINT_DPI'],[{dpi:1200},'PRINT_OUTPUT_SIZE'],
  ]){
    assert.throws(()=>drawingPaperPrompt({profile:'custom',custom:{...printDefaults.custom,...changes}}),
      {code,message:/原稿用紙.*ください/});
  }
  assert.throws(()=>drawingPaperPrompt({profile:'custom'}),{code:'PRINT_DPI'});
  assert.throws(()=>drawingPaperPrompt({profile:'typo'}),{code:'PRINT_PROFILE'});
});
