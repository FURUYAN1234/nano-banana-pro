import test from 'node:test';
import assert from 'node:assert/strict';
import {getGeometry,printDefaults,printProfiles,planPrintExport,reconcileDialogue} from '../src/lib/print-plan.js';
import {adjustPanelFrame,suggestPanelFrame} from '../src/lib/panel-frame.js';

const a={id:'a',width:1200,height:1600};
test('mask only a neutral canvas seam separated from the actual panel by clean paper',()=>{
  const width=240,height=320,data=new Uint8Array(width*height*4).fill(255);
  function paint(x,y,v){data.set([v,v,v],4*(y*width+x));}
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    if((x===12||x===223)&&y>=30&&y<=303||(y===30||y===303)&&x>=12&&x<=223)paint(x,y,0);
    if(y===height-2)paint(x,y,239);
    if(x===width-2)paint(x,y,245);
    if(y===0||y===height-1||x===0||x===width-1)paint(x,y,174);
  }
  const detect=()=>suggestPanelFrame({width,height,data});
  const found=detect();
  assert.deepEqual(found.panelFrame,{x:12,y:30,w:212,h:274});
  assert.deepEqual(found.contentBox,{x:2,y:2,w:236,h:316});
  const page={width,height,...found,fit:'match'};
  const settings={...printDefaults,profile:'shogakukan-a'};
  assert.deepEqual(getGeometry(settings,page).contentBox,found.contentBox);
  assert.equal(getGeometry(settings,{...page,keepBorder:true}).contentBox,undefined);
  assert.equal(getGeometry(settings,{...page,fit:'cover'}).contentBox,undefined);
  assert.equal(getGeometry({...settings,profile:'original'},page).contentBox,undefined);
  data.set([164,188,201],4*width*70);
  paint(180,1,64);
  paint(width-1,195,0);
  assert.deepEqual(detect().contentBox,{x:0,y:0,w:240,h:318});
  for(let x=80;x<120;x++)paint(x,height-1,255);
  assert.equal(detect().contentBox,undefined);
});
test('an antialiased rule and its pale scan echo stop at the frame, but overhanging ink is retained',()=>{
  const width=1100,height=1500,data=new Uint8Array(width*height*4).fill(255);
  function fill(x,y,w,h,r=0,g=r,b=r){
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)data.set([r,g,b],4*(j*width+i));
  }
  function box(x,y,w,h){
    fill(x,y,w,3);fill(x,y+h-3,w,3);fill(x,y,3,h);fill(x+w-3,y,3,h);
  }
  box(4,4,1092,1492);box(25,126,1050,1348);
  fill(24,450,1,260,191);
  fill(25,1474,1049,1,135,146,159);
  fill(25,1476,1049,1,198);
  const detect=()=>suggestPanelFrame({width,height,data}).contentBox;
  const a=detect();
  assert.equal(a.x,25);
  assert.equal(a.y+a.h,1474);
  fill(300,1476,6,1,20);
  const b=detect();
  assert.ok(b.y+b.h>1476);
  fill(300,1476,6,1,198);
  fill(430,1474,4,1,125,54,67);
  const c=detect();
  assert.ok(c.y+c.h>1474);
});
test('a separated heading near the wrapper fits the safe area without lifting connected artwork',()=>{
  const width=560,height=790,data=new Uint8Array(width*height*4).fill(255);
  const mark=(x,y)=>data.fill(0,4*(y*width+x),4*(y*width+x)+3);
  function box(x,y,w,h){
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)
      if(i===x||i===x+w-1||j===y||j===y+h-1)mark(i,j);
  }
  box(4,4,551,782);
  box(10,72,540,709);
  box(150,7,261,46);
  const detect=()=>suggestPanelFrame({width,height,data});
  const found=detect();
  assert.deepEqual(found.heading,{x:148,y:5,w:265,h:50});
  const g=getGeometry({...printDefaults,profile:'shogakukan-a'},{width,height,...found,fit:'match'});
  assert.ok(g.titleFit.target.top>=g.guides.find(v=>v.kind==='safe').top);
  for(let x=10;x<550;x++)if(x<148||x>=413)
    data.fill(245,4*(7*width+x),4*(7*width+x)+3);
  const echo=detect();
  assert.equal(echo.heading.paperTop,8);
  const place=extra=>getGeometry({...printDefaults,profile:'shogakukan-a'},{width,height,...echo,fit:'match',...extra});
  assert.ok(place({}).titleFit.eraseBand.height>0);
  assert.equal(place({keepBorder:true}).titleFit.eraseBand,undefined);
  assert.equal(place({fitHeading:false}).titleFit,undefined);
  data[4*(7*width+60)]=203;
  assert.equal(detect().heading.paperTop,undefined);
  mark(150,5);mark(150,6);
  assert.equal(detect().heading,undefined);
});
test('a stand-alone title above the first panel fits without an enclosing page border',()=>{
  const width=560,height=792,data=new Uint8Array(width*height*4).fill(255);
  function ink(x,y,w,h){
    for(let row=y;row<y+h;row++)for(let col=x;col<x+w;col++)
      data.fill(0,(row*width+col)*4,(row*width+col)*4+3);
  }
  ink(7,57,546,2);ink(7,784,546,2);ink(7,57,2,729);ink(551,57,2,729);
  for(let x=153;x<400;x+=43)ink(x,5,37,42);
  ink(485,50,20,15); // a separate balloon overlapping the first row
  const detect=()=>suggestPanelFrame({width,height,data});
  const found=detect();
  assert.deepEqual(found.panelFrame,{x:7,y:57,w:546,h:729});
  assert.equal(found.contentBox,undefined);
  assert.deepEqual(found.heading,{x:151,y:3,w:256,h:46});
  const place=extra=>getGeometry({...printDefaults,profile:'shogakukan-a'},{width,height,...found,fit:'match',...extra});
  const g=place({});
  assert.ok(g.titleFit.original.top<g.guides.find(v=>v.kind==='safe').top);
  assert.ok(g.titleFit.target.top>=g.guides.find(v=>v.kind==='safe').top);
  assert.equal(g.titleFit.eraseBand,undefined);
  assert.equal(place({fitHeading:false}).titleFit,undefined);
  const standalone=data.slice();
  // Move the pale antialiasing fringe with the title, without widening the
  // erase region into a separate coloured mark.
  for(const y of [2,3])data.fill(244,(y*width+180)*4,(y*width+180)*4+3);
  assert.deepEqual(detect().heading,{x:151,y:1,w:256,h:48});
  data[(2*width+300)*4]=210;
  assert.equal(detect().heading.y,3);
  data.set(standalone);
  ink(265,46,2,12);assert.equal(detect().heading,undefined);
  data.set(standalone);
  ink(155,0,2,6);assert.equal(detect().heading,undefined);
});
test('the eight frame handles adjust just the chosen edges and keep the result inside the image',()=>{
  const box={x:10,y:20,w:80,h:110};
  for(const edge of ['nw','n','ne','e','se','s','sw','w']){
    const out=adjustPanelFrame(box,edge,-6,4,100,150);
    assert.equal(out.x,edge.includes('w')?4:10);
    assert.equal(out.y,edge.includes('n')?24:20);
    assert.equal(out.x+out.w,edge.includes('e')?84:90);
    assert.equal(out.y+out.h,edge.includes('s')?134:130);
  }
  assert.deepEqual(adjustPanelFrame(box,'nw',500,-80,100,150),{x:88,y:0,w:2,h:130});
  assert.deepEqual(adjustPanelFrame(box,'se',200,-170,100,150),{x:10,y:20,w:90,h:2});
});
test('A4 sheet, A4 trim and two magazine layouts are distinct, without changing source pixels',()=>{
  const page={...a,panelConfirmed:true,stretchApproved:true,cropApproved:true};
  const layouts=['a4','a4-finish','kodansha-a','shogakukan-a'].map(profile=>
    planPrintExport([page],{profile,formats:['tif','png']}).pages[0].geometry);
  assert.deepEqual(layouts.map(g=>[g.width,g.height,g.dpi,g.frame.trimWidth,g.frame.innerWidth,g.frame.bleed]),[
    [4961,7016,600,182,150,3],[6071,8598,600,210,170,3],[6071,8598,600,223.97,180,10],[6071,8598,600,230,180,5],
  ]);
  assert.equal(layouts[3].bounds.inner.top-layouts[2].bounds.inner.top,59);
  assert.equal(printDefaults.profile,'original');
  assert.equal(page.width,1200);
});
const s={...printDefaults,profile:'commercial',book:true};
test('dark art touching a narrow rule is distinct from a solid block or full bleed',()=>{
  const width=560,height=790,data=new Uint8Array(width*height*4).fill(255);
  const ink=(x,y,w,h)=>{for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)data.fill(0,4*(j*width+i),4*(j*width+i)+3);};
  const frame=()=>suggestPanelFrame({data,width,height});
  ink(9,52,544,730);
  assert.equal(frame(),null);
  data.fill(255);
  ink(9,52,2,730);ink(551,52,2,730);
  ink(9,52,544,2);ink(9,780,544,2);
  ink(11,54,36,386);ink(160,4,222,32);
  assert.deepEqual(frame()?.panelFrame,{x:9,y:52,w:544,h:730});
  ink(0,0,width,height);
  assert.equal(frame(),null);
});
test('a narrow uneven panel rule can meet the frame without clipping overhangs or detached ink',()=>{
  const width=1100,height=1500,data=new Uint8Array(width*height*4).fill(255);
  const fill=(x,y,w,h,color=[0,0,0])=>{
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)data.set(color,4*(j*width+i));
  };
  function box(x,y,w,h){
    fill(x,y,w,4);fill(x,y+h-4,w,4);fill(x,y,4,h);fill(x+w-4,y,4,h);
  }
  box(6,6,1088,1488);
  box(25,126,1050,1348);
  fill(23,450,2,300);fill(1075,900,2,260);fill(180,1474,150,1);
  const detect=()=>suggestPanelFrame({width,height,data});
  const a=detect();
  assert.deepEqual(a.panelFrame,{x:25,y:126,w:1050,h:1348});
  assert.equal(a.contentBox.x,25);
  assert.equal(a.contentBox.x+a.contentBox.w,1075);
  assert.equal(a.contentBox.y+a.contentBox.h,1474);
  assert.ok(a.contentBox.y<100);
  // Protect a coloured dot, a detached dark stroke and an intentional overhang.
  fill(24,440,1,1,[211,21,7]);fill(1076,400,1,5);fill(600,1474,9,6);
  const b=detect().contentBox;
  assert.ok(b.x<=24&&b.x+b.w>1076&&b.y+b.h>=1480);
});
test('a title and a decorative border do not move the four actual panel edges',()=>{
  const width=560,height=790,data=new Uint8Array(width*height*4).fill(255);
  function box(x,y,w,h){
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)
      if(i===x||i===x+w-1||j===y||j===y+h-1)data.fill(0,4*(j*width+i),4*(j*width+i)+3);
  }
  box(4,4,551,782);
  box(101,12,201,49);
  assert.deepEqual(suggestPanelFrame({width,height,data}).panelFrame,{x:4,y:4,w:551,h:782});
  box(10,72,540,709);
  const proposal=suggestPanelFrame({width,height,data});
  assert.deepEqual(proposal.panelFrame,{x:10,y:72,w:540,h:709});
  assert.deepEqual(proposal.contentBox,{x:7,y:7,w:545,h:776});
  // A pale echo of the wrapper on otherwise blank paper may still print.
  // Never trim through lettering or an overhanging stroke.
  for(let x=7;x<552;x++)data.fill(244,4*(7*width+x),4*(7*width+x)+3);
  const cleaned=suggestPanelFrame({width,height,data});
  assert.ok(cleaned.contentBox.y>7&&cleaned.contentBox.y<=12);
  assert.equal(cleaned.panelFrame.y,72);
  data[4*(7*width+440)]=0;
  assert.equal(suggestPanelFrame({width,height,data}).contentBox.y,7);
  data.fill(255,4*(7*width+7),4*(7*width+552));
  const artwork={width,height,...proposal};
  const paper={...printDefaults,profile:'kodansha-a'};
  assert.deepEqual(getGeometry(paper,artwork).contentBox,proposal.contentBox);
  for(const page of [{...artwork,fit:'cover'},{...artwork,keepBorder:true},
    {...artwork,panelFrame:{x:4,y:4,w:551,h:782}}])
    assert.equal(getGeometry(paper,page).contentBox,undefined);
  assert.equal(getGeometry(printDefaults,artwork).contentBox,undefined);
  assert.throws(()=>getGeometry(paper,{...artwork,contentBox:{x:-1,y:0,w:45,h:45}}),{code:'PRINT_PANEL'});
  // One side interrupted by artwork, with the other three still intact.
  const cover=(x,y,h)=>{for(let row=y;row<y+h;row++)data.fill(255,4*(row*width+x),4*(row*width+x)+3);};
  cover(10,80,260);
  assert.deepEqual(suggestPanelFrame({width,height,data}).panelFrame,proposal.panelFrame);
  cover(549,80,260);
  assert.deepEqual(suggestPanelFrame({width,height,data}).panelFrame,{x:4,y:4,w:551,h:782});
  for(const profile of printProfiles.filter(p=>p.fit==='match'&&p.id!=='custom')){
    const g=getGeometry({...printDefaults,profile:profile.id},{width,height,...proposal,
      heading:{x:101,y:12,w:201,h:49}});
    if(profile.innerOnly)assert.equal(g.titleFit,undefined);
    const {scaleX,scaleY,rect,anchor}=g.alignment;
    assert.equal(Math.round(scaleX*rect.w),anchor.width);
    assert.equal(Math.round(scaleY*rect.h),anchor.height);
  }
});
test('interrupted outer rules take precedence over an isolated bleed or protruding artwork',()=>{
  const width=360,height=480,data=new Uint8Array(width*height*4).fill(255);
  const ink=(x,y,w,h)=>{for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)data.fill(0,4*(j*width+i),4*(j*width+i)+3);};
  assert.equal(suggestPanelFrame({data,width,height}),null);
  for(const x of [18,340])for(const y of [25,255])ink(x,y,2,200);
  for(const y of [25,453])ink(18,y,324,2);
  ink(4,120,100,20);ink(0,330,70,2);
  const proposal=suggestPanelFrame({data,width,height});
  assert.deepEqual(proposal,{panelFrame:{x:18,y:25,w:324,h:430},strokePx:2});
  const page={id:'f',width,height,...proposal,fit:'match'};
  assert.throws(()=>planPrintExport([page],{...s,book:false}),{code:'PRINT_PANEL'});
  page.panelConfirmed=true;
  assert.throws(()=>planPrintExport([page],{...s,book:false}),{code:'PRINT_STRETCH'});
  page.stretchApproved=true;
  const [frame,bleed]=planPrintExport([page,{...a,fit:'cover',cropApproved:true}],s).pages;
  assert.equal(frame.geometry.alignment.extraWidth,0);
  assert.equal(frame.geometry.alignment.extraHeight,0);
  assert.equal(bleed.geometry.alignment,null);
  assert.equal(bleed.geometry.cropped,true);
  const g=getGeometry(s,{...page,fit:'inner'});
  assert.equal(g.alignment.stretch,0);
  assert.ok(g.alignment.extraHeight>0);
  assert.throws(()=>getGeometry(s,{...page,panelFrame:{x:9,y:0,w:360,h:480}}),{code:'PRINT_PANEL'});
});
test('B4 physical pages preserve logical numbering and a continuous gutter',()=>{
  const out=planPrintExport([a,{...a,id:'b',spread:true},{...a,id:'c'}],s);
  assert.equal(out.logicalCount,4);
  assert.deepEqual(out.pages.map(p=>[p.side,p.first,p.last,p.geometry.width,p.geometry.height]),
    [['left',1,1,6071,8598],['right',2,3,12142,8598],['right',4,4,6071,8598]]);
  for(const n of [7,32,33]) {
    const pages=Array.from({length:n},(_,i)=>({...a,id:String(i)}));
    assert.equal(planPrintExport(pages,{...s,binding:'left',start:'right'}).logicalCount,n);
  }
});
test('no silent crop, double tone, unmatched pairing, or unverified press profile',()=>{
  for(const [change,code] of [[{profile:'unknown-press'},'PRINT_PROFILE'],[{fit:'cover'},'PRINT_CROP'],
    [{color:'halftone'},'PRINT_TONE'],[{variant:'without'},'PRINT_DIALOGUE_UNCONFIRMED']])
    assert.throws(()=>planPrintExport([a],{...s,book:false,...change}),{code});
  assert.throws(()=>planPrintExport([{...a,spread:true}]),{code:'PRINT_SPREAD'});
  assert.equal(getGeometry(printDefaults,a).width,1200);
});
test('six EX presets align every outside edge and mirror the safe margin, including the offset inner frame',()=>{
  for (const [profile,trimWidth,trimHeight,bleed,offset] of [
    ['shueisha',221.81,328.78,7,0],['kodansha-a',223.97,323.93,10,0],
    ['kodansha-b',224.12,317.22,10,0],['kadokawa',224.12,317.22,10,0],
    ['shogakukan-a',230,330,5,2.5],['shogakukan-b',230,315,5,0]]) {
    const page={...a,panelConfirmed:true,stretchApproved:true,panelFrame:{x:50,y:50,w:1100,h:1500}};
    const {pages}=planPrintExport([page,{...page,id:'b'},{...page,id:'c'},{...page,id:'d',spread:true}],{...s,profile});
    const [left,right,,spread]=pages.map(p=>p.geometry);
    assert.deepEqual([left.frame.trimWidth,left.frame.trimHeight,left.frame.bleed],[trimWidth,trimHeight,bleed]);
    assert.ok(left.guides.find(g=>g.kind==='safe').left<right.guides.find(g=>g.kind==='safe').left);
    const gap=g=>{
      const safe=g.guides.find(x=>x.kind==='safe'),inner=g.guides.find(x=>x.kind==='inner');
      return [inner.left-safe.left,safe.left+safe.width-inner.left-inner.width];
    };
    assert.deepEqual(left.bounds.inner,right.bounds.inner);
    assert.ok(Math.abs(left.width-2*left.bounds.inner.left-left.bounds.inner.width)<=1);
    assert.ok(gap(left).every((value,i)=>Math.abs(value-gap(right)[1-i])<=1));
    if(profile==='kodansha-a')assert.deepEqual(gap(left),[125,39]);
    for(const g of [left,right,spread]){
      const px=mm=>Math.round(mm*600/25.4);
      const {anchor,extraWidth,extraHeight}=g.alignment;
      assert.deepEqual([anchor.left,anchor.top,anchor.left+anchor.width,anchor.top+anchor.height],
        [px(38.5),px(47+offset),px(218.5+(g.spread?257:0)),px(317+offset)]);
      assert.deepEqual([extraWidth,extraHeight],[0,0]);
      for(const guide of g.guides.filter(r=>r.kind==='inner'))assert.equal(guide.top,anchor.top);
    }
  }
});
test('Shincomi uses only specified live area, B4, both dialogue versions and monochrome flat files',()=>{
  const opts={profile:'shincomi'};
  const page={id:'trial',width:320,height:480,panelConfirmed:true,checked:true};
  const result=planPrintExport([page],opts);
  assert.deepEqual(result.variants,['with','without']);
  assert.deepEqual(result.formats,['tif']);
  assert.equal(result.color,'mono');
  assert.deepEqual(result.pages[0].geometry.guides.map(g=>g.kind),['inner']);
  for(const patch of [{variant:'with'},{formats:['clip']},{color:'rgb'}])
    assert.throws(()=>planPrintExport([page],{...opts,...patch}),{code:'PRINT_AWARD'});
});
test('explicit deletion wins even with duplicate lines or a conflicting prompt',()=>{
  const script=[{text:'同じ',speaker:'甲'},{text:'同じ',speaker:'乙'}];
  const mapped=reconcileDialogue(script,[{text:'別'},{text:'別'}],{1:''});
  assert.equal(mapped[0].text,'');assert.equal(mapped[0].conflict,false);
  assert.equal(mapped[1].speaker,'乙');assert.equal(mapped[1].conflict,true);
});
test('changed or removed lettering never keeps original glyphs in deliverable',()=>{
  const row={x:.1,y:.1,w:.2,h:.3,text:'新',original:'旧',size:24,confirmed:true};
  const p=planPrintExport([{...a,dialogue:[row],checked:true}],{font:'游明朝',mode:'editable',variant:'both',keepGlyphs:true});
  assert.equal(p.pages[0].texts.with[0].captureGlyphs,false);
  assert.equal(p.pages[0].texts.without[0].text,'');
  assert.equal(p.pages[0].texts.without[0].font,'');
  assert.throws(()=>planPrintExport([{...a,dialogue:[row],checked:true}],{mode:'editable'}),{code:'PRINT_FONT'});
});
test('trim and bleed marks always stay outside the bleed, on both halves of a spread',async()=>{
  const {printProfiles,getGeometry,printDefaults,planPrintExport}=await import('../src/lib/print-plan.js');
  for(const profile of printProfiles)for(const spread of [false,true]){
    const settings={...printDefaults,profile:profile.id,formats:['psd','clip','tif']};
    const page={id:'p',width:800,height:1200,spread,panelConfirmed:true,stretchApproved:true,cropApproved:true};
    const g=getGeometry(settings,page);
    const frames=g.guides.filter(x=>x.kind==='bleed');
    assert.equal(g.marks.length,frames.length*24,profile.id);
    for(const [left,top,right,bottom] of g.marks){
      assert.ok(left>=0&&right<=g.width&&top>=0&&bottom<=g.height);
      for(const b of frames)assert.ok(right<=b.left||bottom<=b.top||left>=b.left+b.width||top>=b.top+b.height);
    }
    if(!spread&&profile.id!=='shincomi'){
      assert.equal(planPrintExport([page],settings).tiffMarks,false);
      if(profile.id==='original')assert.throws(()=>planPrintExport([page],{...settings,tiffMarks:true}),{code:'PRINT_MARKS'});
      else assert.equal(planPrintExport([page],{...settings,tiffMarks:true}).tiffMarks,true);
    }
  }
});

test('a pale opening panel and an unruled ending stay outside the internal gutters',()=>{
  const width=400,height=600,data=new Uint8Array(width*height*4).fill(255);
  const fill=(x,y,w,h,l)=>{for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)data.fill(l,4*(j*width+i),4*(j*width+i)+3);};
  fill(115,5,170,25,0); // Detached title.
  fill(8,43,384,540,190);
  for(const x of [8,390])fill(x,43,2,482,0);
  fill(8,43,170,2,0);
  for(const y of [155,470])fill(8,y,384,2,0);
  fill(315,34,28,15,45); // A balloon overlaps the top of the page.
  const result=suggestPanelFrame({width,height,data});
  assert.deepEqual(result.panelFrame,{x:8,y:43,w:384,h:540});
  assert.ok(result.heading);
  assert.equal(result.contentBox,undefined);
  fill(8,583,384,17,190); // No white margin. Never mistake a gutter for the bottom.
  assert.equal(suggestPanelFrame({width,height,data}),null);
});
