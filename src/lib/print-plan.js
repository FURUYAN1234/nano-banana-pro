// Pure print geometry shared by the browser, preview and the local exporter.
// Millimetres are converted at absolute boundaries, never by adding rounded margins.
const standard = {width:257, height:364, dpi:600, trimWidth:220, trimHeight:310, innerWidth:180, innerHeight:270, bleed:5};
// CELSYS ComicStudio material catalogue, 600 dpi doujin paper, 3 mm bleed.
// These are general book templates, separate from magazine-specific measurements.
const bookPaper={version:1,dpi:600,bleed:3,fit:'match',
  reference:'https://www.clip-studio.com/clip_site/rental/rental_download/csrental/dl?f=lib%2Fcomicstudio%2Fcsrental%2Fmanual%2Fdata%2FJ_CS40_sozai_04_c05_s07_s13.pdf#page=11'};
// Measurements of a new four-page EX book, using each magazine preset.
// Values are mm from the trim edge. Outer and spine margins swap on facing pages.
function publisher(id,name,article,trimWidth,trimHeight,bleed,outer,spine,top,bottom,innerOffsetY=0) {
  return {...standard,id,name,trimWidth,trimHeight,bleed,innerOffsetY,safe:{outer,spine,top,bottom},
    fit:'match',version:1,measured:'EX 4.1.4',reference:'https://tips.clip-studio.com/ja-jp/articles/'+article};
}
export const printProfiles = [
  {id:'original', name:'オリジナル（原寸）'},
  {id:'a4',name:'A4用紙（B5仕上がり・裁ち落とし3mm）',...bookPaper,
    width:210,height:297,trimWidth:182,trimHeight:257,innerWidth:150,innerHeight:220},
  {id:'a4-finish',name:'B4用紙（A4仕上がり・裁ち落とし3mm）',...bookPaper,
    width:257,height:364,trimWidth:210,trimHeight:297,innerWidth:170,innerHeight:260},
  {id:'commercial', name:'商業誌用・裁ち落とし5mm', ...standard, version:1, measured:'EX 4.1.4'},
  {id:'custom', name:'カスタム'},
  publisher('shueisha','集英社マンガ誌汎用',1375,221.81,328.78,7,17.23,20.9,17.49,17.49),
  publisher('kodansha-a','講談社マンガ誌A（新書判）',1804,223.97,323.93,10,16.66,20.36,16.68,17.12),
  publisher('kodansha-b','講談社マンガ誌B（B6判）',1804,224.12,317.22,10,12.07,17.25,11.2,11.2),
  publisher('kadokawa','KADOKAWAマンガ誌（B6判）',4913,224.12,317.22,10,12.07,17.25,11.2,11.2),
  publisher('shogakukan-a','小学館マンガ誌A（少年サンデー・ちゃおなど）',4914,230,330,5,14,25,15.5,15.5,2.5),
  publisher('shogakukan-b','小学館マンガ誌B（その他B6判）',4914,230,315,5,10.5,25,8,8),
  // The award specifies a B4 manuscript and live area, with no printer marks.
  {id:'shincomi',name:'小学館 新人コミック大賞（応募用）',width:257,height:364,dpi:600,
    innerWidth:180,innerHeight:270,fit:'match',version:1,innerOnly:true,
    reference:'https://shincomi.shogakukan.co.jp/'},
];
export const printFormats=['png','tif','svg','psd','clip'];
export function availablePrintFormats(profile,local){
  if(profile==='shincomi')return local?['psd','tif']:[];
  return local?printFormats:['png','tif'];
}
export const printDefaults = {
  profile:'original', version:1, binding:'right', start:'left', color:'rgb', fit:'contain',
  formats:['clip'], mode:'original', variant:'with', book:false, font:'', custom:standard,
};
export function checkPrint(ok, code) {
  if (!ok) throw Object.assign(new Error(code),{code, status:400});
}
export function toPixels(mm,dpi) { return Math.round(Math.round(mm*1000)*dpi/25400); }
// Each stroke is a black rectangle with exclusive right/bottom coordinates.
// Work from the same rounded edges as the preview, including on odd-width spreads.
export function cropMarks(guides,width,height,dpi) {
  const trim=guides.filter(g=>g.kind==='trim'),bleed=guides.filter(g=>g.kind==='bleed');
  const out=[],millimetres=n=>Math.max(1,toPixels(n,dpi));
  const pen=millimetres(.1),gap=millimetres(.5),length=millimetres(5);
  for(const [i,t] of trim.entries()){
    const b=bleed[i],x0=Math.round(i*width/trim.length),x1=Math.round((i+1)*width/trim.length);
    const cx=Math.round(t.left+t.width/2),cy=Math.round(t.top+t.height/2);
    const line=(x,y,u,v)=>{
      const l=Math.max(x0,Math.min(x,u)),r=Math.min(x1,Math.max(x,u));
      const a=Math.max(0,Math.min(y,v)),z=Math.min(height,Math.max(y,v));
      if(r>l&&z>a)out.push([l,a,r,z]);
    };
    for(const sign of [-1,1]){
      const bx=b.left+(sign>0?b.width:0),by=b.top+(sign>0?b.height:0);
      const x=bx+sign*gap,y=by+sign*gap;
      if((sign<0?x-x0:x1-x)<pen||(sign<0?y:height-y)<pen)return [];
      const ex=x+sign*Math.min(length,sign<0?x-x0:x1-x);
      const ey=y+sign*Math.min(length,sign<0?y:height-y);
      const dx=Math.floor((ex+x-pen)/2),dy=Math.floor((ey+y-pen)/2);
      for(const k of new Set([t.top,t.top+t.height,b.top,b.top+b.height,cy]))
        line(x,k-Math.floor(pen/2),ex,k+Math.ceil(pen/2));
      for(const k of new Set([t.left,t.left+t.width,b.left,b.left+b.width,cx]))
        line(k-Math.floor(pen/2),y,k+Math.ceil(pen/2),ey);
      line(dx,Math.floor(cy-length/2),dx+pen,cy+Math.ceil(length/2));
      line(Math.floor(cx-length/2),dy,cx+Math.ceil(length/2),dy+pen);
    }
  }
  return out;
}
const within = (n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const integer = (n,a,b)=>Number.isInteger(n)&&within(n,a,b);
export function getGeometry(settings, page, side=settings.start) {
  const profile=printProfiles.find(p=>p.id===settings.profile);
  checkPrint(profile&&!profile.pending&&settings.version===1,'PRINT_PROFILE');
  const original=profile.id==='original', custom=profile.id==='custom';
  const spec=custom ? settings.custom : profile;
  const {width:w,height:h,spread=false}=page;
  checkPrint(integer(w,1,16384)&&integer(h,1,16384)&&w*h<=32e6,'PRINT_INPUT_SIZE');
  const dpi=original?72:spec?.dpi;
  checkPrint(integer(dpi,72,1200),'PRINT_DPI');
  let frame=null;
  if (!original) {
    const {width,height,innerWidth,innerHeight}=spec;
    const {trimWidth,trimHeight,bleed}=profile.innerOnly?{trimWidth:width,trimHeight:height,bleed:0}:spec;
    checkPrint([width,height,trimWidth,trimHeight,innerWidth,innerHeight].every(n=>within(n,1,1500))&&
      within(bleed,0,100)&&innerWidth<=trimWidth&&innerHeight<=trimHeight&&
      trimWidth+2*bleed<=width&&trimHeight+2*bleed<=height,'PRINT_FRAME');
    frame={trimWidth,trimHeight,innerWidth,innerHeight,bleed,
      ...(profile.safe&&{safe:profile.safe,innerOffsetY:profile.innerOffsetY})};
  }
  const width=original?w:toPixels(spec.width*(spread?2:1),dpi);
  const height=original?h:toPixels(spec.height,dpi);
  checkPrint(width>0&&height>0&&width<=16384&&height<=16384&&width*height<=105e6,'PRINT_OUTPUT_SIZE');
  const fit=original?'exact':page.fit??profile.fit??settings.fit;
  checkPrint(['exact','contain','cover','inner','match'].includes(fit)&&
    (fit!=='exact'||(width===w&&height===h)),'PRINT_FIT');
  const byFrame=fit==='inner'||fit==='match';
  // For a spread, align the two outside edges and keep the gutter continuous.
  const target=(mmW,mmH,offsetY=0)=>{
    const left=toPixels((spec.width-mmW)/2,dpi),top=toPixels((spec.height-mmH)/2+offsetY,dpi);
    const right=toPixels((spec.width+mmW)/2+(spread?spec.width:0),dpi);
    const bottom=toPixels((spec.height+mmH)/2+offsetY,dpi);
    return {left,top,width:right-left,height:bottom-top};
  };
  const bounds=original?null:{
    inner:target(frame.innerWidth,frame.innerHeight,frame.innerOffsetY),trim:target(frame.trimWidth,frame.trimHeight),
    bleed:target(frame.trimWidth+2*frame.bleed,frame.trimHeight+2*frame.bleed),
  };
  const guides=[];
  if(!original)for(let i=0;i<(spread?2:1);i++){
    const trimLeft=spec.width*i+(spec.width-frame.trimWidth)/2;
    const trimTop=(spec.height-frame.trimHeight)/2;
    const guide=(kind,x,y,w,h)=>{
      const left=toPixels(x,dpi),top=toPixels(y,dpi);
      guides.push({kind,left,top,width:toPixels(x+w,dpi)-left,height:toPixels(y+h,dpi)-top});
    };
    if(!profile.innerOnly) {
      guide('bleed',trimLeft-frame.bleed,trimTop-frame.bleed,frame.trimWidth+2*frame.bleed,frame.trimHeight+2*frame.bleed);
      guide('trim',trimLeft,trimTop,frame.trimWidth,frame.trimHeight);
    }
    guide('inner',spec.width*i+(spec.width-frame.innerWidth)/2,(spec.height-frame.innerHeight)/2+(frame.innerOffsetY??0),frame.innerWidth,frame.innerHeight);
    if(frame.safe){
      const {outer,spine,top,bottom}=frame.safe;
      const leftPage=spread?i===0:side==='left';
      guide('safe',trimLeft+(leftPage?outer:spine),trimTop+top,frame.trimWidth-outer-spine,frame.trimHeight-top-bottom);
    }
  }
  if(profile.innerOnly) {
    delete bounds.trim;
    delete bounds.bleed;
    frame=null;
  }
  const anchor=byFrame?bounds.inner:{left:0,top:0,width,height};
  const rect=byFrame&&page.panelFrame||{x:0,y:0,w,h};
  checkPrint(integer(rect.x,0,w-1)&&integer(rect.y,0,h-1)&&integer(rect.w,1,w-rect.x)&&
    integer(rect.h,1,h-rect.y),'PRINT_PANEL');
  const sx=anchor.width/rect.w,sy=anchor.height/rect.h;
  const ratio=(fit==='cover'?Math.max:Math.min)(sx,sy);
  const X=fit==='match'?sx:ratio,Y=fit==='match'?sy:ratio;
  const scaledWidth=Math.max(1,Math.round(w*X)),scaledHeight=Math.max(1,Math.round(h*Y));
  const left=byFrame?anchor.left+Math.round((anchor.width-rect.w*X)/2-rect.x*X):Math.floor((width-scaledWidth)/2);
  const top=byFrame?anchor.top+Math.round((anchor.height-rect.h*Y)/2-rect.y*Y):Math.floor((height-scaledHeight)/2);
  const placement={left,top,width:scaledWidth,height:scaledHeight};
  // Never apply a previously detected ornament mask to bleed/original
  // exports or to a hand adjustment extending beyond the detected interior.
  let contentBox;
  if(byFrame&&page.panelFrame&&page.contentBox&&!page.keepBorder){
    const {x,y,w:cw,h:ch}=page.contentBox;
    checkPrint(integer(x,0,w-1)&&integer(y,0,h-1)&&integer(cw,1,w-x)&&integer(ch,1,h-y),'PRINT_PANEL');
    if(x<=rect.x&&y<=rect.y&&x+cw>=rect.x+rect.w&&y+ch>=rect.y+rect.h)
      contentBox={x,y,w:cw,h:ch};
  }
  const heading=page.heading;
  let titleFit;
  if(byFrame&&heading&&!spread&&!profile.innerOnly&&page.fitHeading!==false){
    const {x,y,w:tw,h:th}=heading;
    if(integer(x,0,w-1)&&integer(y,0,h-1)&&integer(tw,1,w-x)&&integer(th,1,rect.y-y)){
      const safe=guides.find(g=>g.kind==='safe')||bounds.trim;
      const space=anchor.top-safe.top-toPixels(1,dpi);
      const org={left:left+Math.round(x*X),top:top+Math.round(y*Y),
        width:Math.round(tw*X),height:Math.round(th*Y)};
      if(space>toPixels(4,dpi)&&org.top<safe.top&&org.left>=0&&org.left+org.width<=width){
        const scale=Math.min(space/th,anchor.width/tw);
        const dw=Math.round(tw*scale),dh=Math.round(th*scale);
        titleFit={source:{x,y,w:tw,h:th},original:org,target:{left:anchor.left+Math.round((anchor.width-dw)/2),
          top:safe.top+Math.round((anchor.top-safe.top-dh)/2),width:dw,height:dh}};
        if(contentBox&&integer(heading.paperTop,contentBox.y+1,
          Math.min(rect.y,contentBox.y+3*Math.max(2,Math.ceil(w*.002))))){
          const end=top+Math.round(heading.paperTop*Y);
          if(end>0)titleFit.eraseBand={left:0,top:0,width,height:end};
        }
      }
    }
  }
  const right=left+scaledWidth,bottom=top+scaledHeight;
  const alignment=byFrame?{rect,anchor,scaleX:X,scaleY:Y,
    stretch:100*(X/Y-1),distorted:fit==='match'&&Math.abs(sx-sy)*Math.min(rect.w,rect.h)>1,
    extraWidth:Math.round(anchor.width-rect.w*X),extraHeight:Math.round(anchor.height-rect.h*Y),
    strokeMm:within(page.strokePx,0.01,1000)?[X,Y].map(scale=>scale*page.strokePx*25.4/dpi):null}:null;
  return {width,height,dpi,fit,frame,spread,...(!original&&{paperWidth:spec.width,paperHeight:spec.height,bounds}),
    placement,alignment,guides,...(contentBox&&{contentBox}),...(titleFit&&{titleFit}),marks:cropMarks(guides,width,height,dpi),
    effectiveDpi:Math.round(dpi/Math.max(X,Y)),cropped:left<0||top<0||right>width||bottom>height,
    margins:left>0||top>0||right<width||bottom<height};
}

export function reconcileDialogue(script=[], prompt=[], edits={}) {
  // Repeated identical lines remain separate occurrences. Do not shift approval
  // to a different speaker when one source has an insertion or deletion.
  const sameCount=script.length===prompt.length;
  return Array.from({length:Math.max(script.length,prompt.length)},(_,i)=>{
    const a=script[i], b=prompt[i], id=String(i+1);
    const edited=Object.hasOwn(edits,id);
    const conflict=Boolean(script.length&&prompt.length&&(!sameCount||a?.text!==b?.text));
    return {id,speaker:a?.speaker||'',script:a?.text,prompt:b?.text,
      text:edited?edits[id]:a?.text??b?.text??'',source:edited?'user':a?'script':'prompt',conflict:conflict&&!edited};
  });
}

// The legacy SVG/PSD path has no review dialog. Keep the visible glyphs and
// offer a disputed print value as hidden text only after an exact OCR match.
// When rows shift, a script speaker can no longer be assigned by position.
export function layeredDialogueCandidates(script, prompt) {
  if (!prompt.length) return script;
  return reconcileDialogue(script, prompt).flatMap((row,i)=>{
    if (!row.prompt?.trim()) return [];
    if (row.conflict) return [{text:row.prompt, exactOnly:true}];
    return [script[i]??{text:row.prompt}];
  });
}

function textSpec(row,font,geometry,remove) {
  checkPrint(row&&row.confirmed===true&&!row.conflict,'PRINT_DIALOGUE_UNCONFIRMED');
  const {x,y,w,h}=row;
  checkPrint([x,y,w,h].every(n=>within(n,0,1))&&w>0&&h>0&&x+w<=1.000001&&y+h<=1.000001,'PRINT_BOX');
  const area=geometry.placement;
  const left=area.left+Math.round(area.width*x), top=area.top+Math.round(area.height*y);
  const width=area.left+Math.round(area.width*(x+w))-left,height=area.top+Math.round(area.height*(y+h))-top;
  checkPrint(left>=0&&top>=0&&width>0&&height>0&&left+width<=geometry.width&&top+height<=geometry.height&&width*height<=16e6,'PRINT_BOX');
  const text=remove?'':row.text;
  const family=row.font||font;
  checkPrint(typeof text==='string'&&text.length<=2000&&!/[\0-\x08\x0b-\x1f]/.test(text),'PRINT_TEXT');
  checkPrint(!text||(typeof family==='string'&&family.trim()&&family.length<=128&&within(row.size,1,2048)),'PRINT_FONT');
  return {text,font:text?family:'',vertical:row.vertical!==false,erase:row.erase!==false,
    captureGlyphs:!remove&&Boolean(text)&&row.original===text&&row.erase!==false,
    visible:true,size:text?Math.max(1,Math.round(row.size*area.height/row.sourceHeight)):1,left,top,width,height};
}

export function planPrintExport(inputs, options={}) {
  const award=options.profile==='shincomi';
  const s={...printDefaults,...(award&&{formats:['tif'],color:'mono',variant:'both'}),...options};
  checkPrint(Array.isArray(inputs)&&inputs.length>0&&inputs.length<=9999,'PRINT_PAGES');
  checkPrint(['left','right'].includes(s.binding)&&['left','right'].includes(s.start),'PRINT_BINDING');
  checkPrint(['original','editable'].includes(s.mode)&&['with','without','both'].includes(s.variant)
    &&['mono','halftone','gray','rgb'].includes(s.color),'PRINT_MODE');
  checkPrint(Array.isArray(s.formats)&&s.formats.length>0&&s.formats.length<=printFormats.length&&
    new Set(s.formats).size===s.formats.length&&s.formats.every(f=>printFormats.includes(f)),'PRINT_FORMAT');
  checkPrint(!s.book||(s.formats.includes('clip')&&inputs.length>1),'PRINT_BOOK');
  checkPrint([s.tiffMarks,s.flatPsd].every(v=>v===undefined||typeof v==='boolean'),'PRINT_FORMAT');
  if(award)checkPrint(!s.book&&s.variant==='both'&&['mono','halftone'].includes(s.color)&&
    s.formats.every(f=>f==='psd'||f==='tif'),'PRINT_AWARD');
  const variants=s.variant==='both'?['with','without']:[s.variant];
  const seen=new Set();
  let number=1, estimate=0;
  const pages=inputs.map((page,index)=>{
    checkPrint(typeof page.id==='string'&&page.id.length>0&&page.id.length<=128&&!seen.has(page.id),'PRINT_PAGE_ID');
    seen.add(page.id);
    const side=number%2?s.start:s.start==='left'?'right':'left';
    checkPrint(page.spread===undefined||typeof page.spread==='boolean','PRINT_SPREAD');
    checkPrint(!page.spread||side===s.binding,'PRINT_SPREAD');
    const geometry=getGeometry(s,page,side);
    checkPrint(!s.tiffMarks||!s.formats.includes('tif')||geometry.marks.length>0,'PRINT_MARKS');
    const first=number;
    number+=page.spread?2:1;
    checkPrint(!geometry.alignment||page.panelConfirmed===true,'PRINT_PANEL');
    checkPrint(!geometry.alignment?.distorted||page.stretchApproved===true,'PRINT_STRETCH');
    checkPrint(!geometry.cropped||page.cropApproved===true,'PRINT_CROP');
    checkPrint(s.color!=='halftone'||page.continuousTone===true,'PRINT_TONE');
    const rows=page.dialogue??[];
    checkPrint(Array.isArray(rows)&&rows.length<=256,'PRINT_TEXT');
    const texts={};
    for(const variant of variants) {
      const remove=variant==='without';
      if(!remove&&s.mode==='original'){texts[variant]=[];continue;}
      checkPrint(page.checked===true&&(!remove||rows.every(r=>r.erase!==false||r.newText===true)),'PRINT_DIALOGUE_UNCONFIRMED');
      texts[variant]=rows.map(row=>textSpec({...row,sourceHeight:page.height},s.font,geometry,remove));
      checkPrint(texts[variant].every(t=>t.size<=2048)&&texts[variant].reduce((total,t)=>total+t.width*t.height,0)<=105e6,'PRINT_BOX');
    }
    const {width,height}=geometry;
    estimate+=width*height*4*variants.length*(s.formats.length+
      (s.profile!=='shincomi'&&!s.flatPsd&&s.formats.includes('psd')?1+Number(geometry.marks.length>0):0));
    return {id:page.id,index,first,last:number-1,side,geometry,texts,...(page.panelFolders?{panelFolders:page.panelFolders}:{})};
  });
  if (s.book) {
    const a=pages[0].geometry;
    checkPrint(pages.every(({geometry:g})=>g.dpi===a.dpi&&g.height===a.height&&
      (g.spread===a.spread?g.width===a.width:Math.abs(g.width*(a.spread?2:1)-a.width*(g.spread?2:1))<=1)),'PRINT_BOOK_SIZE');
  }
  return {pages,profile:s.profile,logicalCount:number-1,estimate,variants,formats:s.formats,color:s.color,
    tiffMarks:Boolean(s.tiffMarks)&&s.formats.includes('tif'),flatPsd:s.profile==='shincomi'||Boolean(s.flatPsd),
    keepGlyphs:Boolean(s.keepGlyphs)&&s.mode==='editable',
    book:Boolean(s.book),binding:s.binding,start:s.start,editable:s.mode==='editable'};
}
