import { extractBubbleContracts } from './image-quality-qa.js';
import { isMonochromePrompt } from './manga-render-mode.js';
import { readRenderOptions, readFooterLettering, readMangaBackgroundMode } from './render-options.js';
import { getScenarioPanelBlocks } from './scenario-validation.js';
import { collectCastNameEntries, extractActionOnly, extractDialogueOnly, extractEmotionStyle } from './panel-utils.js';
import { extractScenarioTitle } from './scenario-title.js';
import { pageCompositionRects, readPageComposition } from './manga-page-composition.js';
import { REDRAW_SCRIPT_START, REDRAW_SCRIPT_END } from './final-prompt-review-contract.js';

const unique = values => [...new Set(values.filter(Boolean))];
const names = line => [...(line || '').matchAll(/\[([^\]]+)\]/g)].map(m=>m[1]);
const literal = value => value ? JSON.parse(value) : '';
const castNames = list => collectCastNameEntries(list || '').map(c=>c.displayName);

function attachments(text, warnings) {
  return [...text.matchAll(/^Image (\d+): (.+)$/gm)].map(([,index,line])=>{
    // Only the generated previz instruction, not a user-supplied background sheet.
    const previz=line.match(/^3D background positions\/depth only; top to bottom (P[1-9]\d*(?:, P[1-9]\d*)+)\. Do not copy the guide, boxes, grids, cast, style or text\. Use the same camera, horizon and vanishing points for characters and setting; match perspective and ground contact\. Script camera, composition, action, blur and frame crossings prevail\.$/);
    if(previz)return {order:Number(index),automaticPreviz:previz[1].split(', ').map(label=>Number(label.slice(1)))};
    const entries = [...line.matchAll(/(\w+) REFERENCE\. Visual data: (\{(?:[^"{}]|"(?:\\.|[^"\\])*")*\})/g)];
    const items = entries.map(([,kind,data])=>({role:kind.toLowerCase(),...JSON.parse(data)}));
    if (!items.length) {
      const role = /PREVIOUS COMPLETED PAGE/.test(line)?'continuity':/BACKGROUND REFERENCE/.test(line)?'background':
        /CHARACTER REFERENCE/.test(line)?'character':/PROP REFERENCE/.test(line)?'prop':/style|medium|描法/i.test(line)?'style':'other';
      if (role==='other') warnings.push('添付'+index+'の用途を確認してください。');
      const medium = line.match(/描法見本 (WATERCOLOR|POP_ART|GEKIGA)/)?.[1];
      items.push({role, name: ({WATERCOLOR:'水彩', POP_ART:'ポップアート', GEKIGA:'劇画'})[medium]});
    }
    return {order:Number(index),items,automaticMedium:/^STYLE ONLY 描法見本(?: |。人物参照\/STEP1素材\/修復・編集元ではなくM番号なし。見本位置: )/.test(line)};
  });
}

// Older exports put layout instructions before the quoted pair. Keep this compatibility local to Muse.
function legacyFooter(text) {
  const pair=text.match(/^FOOTER ONLY, below the last panel:(?:[^"\r\n]*。)?[ \t]*(Bottom-left [^\r\n]*)$/m)?.[1];
  return pair ? readFooterLettering('FOOTER ONLY: '+pair) || {} : null;
}

function pageInfo(text, scenario, warnings) {
  const options=readRenderOptions(text);
  const title = literal(text.match(/(?:Top title EXACTLY |Top page: .*?text title: )("(?:\\.|[^"\\])*")/i)?.[1])
    || text.match(/^- Title: (.+)$/m)?.[1] || (scenario && extractScenarioTitle(scenario));
  const footer = options.showWatermarks ? readFooterLettering(text) || legacyFooter(text) || {
    left:literal(text.match(/(?:Bottom-left watermark EXACTLY |on the left: )("(?:\\.|[^"\\])*")/)?.[1]),
    right:literal(text.match(/(?:Bottom-right watermark EXACTLY |on the right: )("(?:\\.|[^"\\])*")/)?.[1]),
  } : {};
  const center=text.match(/Print the independent page number (\S+) discreetly/)?.[1];
  if(center)footer.center=center;
  if(options.showWatermarks && !footer.left && !footer.right && /watermarks=on/.test(text))warnings.push('フッターの原文を確認できません。');
  const context=scenario?.split(/^\[\d+コマ目/m)[0] || '';
  return {
    title:options.showTitle && !/^NO PAGE TITLE:/m.test(text)?title:'',
    footer, references:attachments(text,warnings),
    page:{sizeLabel:/A4横|A4 landscape/i.test(text)?'A4横':'A4縦',
      colorMode:isMonochromePrompt(text)?'monochrome':'color',
      nonGrid:/layout=free|非格子|格子状のコマ割りは禁止/.test(text),
      layoutSummary:text.match(/^PAGE DIRECTION:[ \t]*(.+)$/m)?.[1],
      titleStyle:/白地中央に大きい極太長体ゴシック/.test(text)?'白地中央に大きな極太長体ゴシック。囲み枠・帯・罫線なし':'',
      verticalMincho:/台詞は縦書き漫画明朝/.test(text),
      separateCuts:/^PANEL CUTS:/m.test(text),
      surfaceOrientation:/FUNCTIONAL SURFACE ORIENTATION/.test(text),
      readingOrder:/LTR READING ORDER|左→右、上→下/.test(text)?'ltr':'rtl',
      backgroundDensity:readMangaBackgroundMode(text),
      setting:text.match(/^(?:- Setting|Location):\s*(.+)$/m)?.[1] || context.match(/^Location:\s*(.+)$/m)?.[1],
      outfit:text.match(/^Outfit: (.+)$/m)?.[1] || text.match(/role-specific outfit assignments: (.+?)(?:; unscoped|$)/m)?.[1] || context.match(/^Outfit: (.+)$/m)?.[1],
      mosaic:options.mosaicCopyrightedCharacters},
  };
}

function lettering(body) {
  return [...body.matchAll(/^Print this (?:narration caption|ending mark) once outside speech balloons: ("(?:\\.|[^"\\])*")/gm)].map(m=>literal(m[1]));
}
function scriptPanel(raw, castList, options) {
  const clean=raw.replace(/^[ \t]*(?:地の文|終了表記)[ \t]*[:：][ \t]*「(.+)」.*$/gm,'');
  const action=extractActionOnly(clean,castList).trim();
  return {
    camera:raw.match(/\[Camera:\s*([^\]]+)\]/i)?.[1],styleId:extractEmotionStyle(raw)||'NORMAL',
    action:action==='Characters interacting dynamically based on dialogue.'?'':action,
    dialogue:extractDialogueOnly(raw,castList,{forImagePrompt:true,asEntries:true,showBubblePeriods:options.showBubblePeriods}),
    captions:[...raw.matchAll(/^[ \t]*(?:地の文|終了表記)[ \t]*[:：][ \t]*「(.+)」/gm)].map(m=>m[1]),
  };
}
function layoutFields(plan, i, rects) {
  const c=plan.composition;
  return {rect:rects[i],bleedEdges:c?.bleed?.find(b=>b.panel===i+1)?.edges,
    breakout:c?.breakouts?.find(b=>b.panel===i+1) || plan.panels?.[i]?.breakout,
    foreground:c?.foregrounds?.find(b=>b.panel===i+1)};
}

// Only use an assembly snapshot while its exact final text is still on screen.
function fromAssembly(text, {scenario,castList='',prepared}, info) {
  const {plan,source}=prepared || {};
  const options=readRenderOptions(text);
  const blocks=getScenarioPanelBlocks(scenario);
  const rects=plan?pageCompositionRects(plan):[];
  const panels=plan?plan.panels.map((p,i)=>{
    const orig=source.panels[p.sourcePanel-1];
    const authored=scriptPanel(orig.text,source.castList,options);
    const dialogue=p.dialogueIds.map(id=>source.dialogue.find(d=>d.id===id));
    return {...authored,...layoutFields(plan,i,rects),styleId:orig.style || 'REFERENCE',
      camera:p.camera||orig.camera,action:p.action||authored.action,
      staging:authored.action && !p.action?.includes(authored.action)?authored.action:'',
      dialogue};
  }):blocks.map(block=>scriptPanel(block.text,castList,options));
  return {...info,panels,cast:castNames(source?.castList || castList),page:{...info.page,
    panelCount:plan?.count||blocks.length,layoutSummary:plan?.pageIntent||info.page.layoutSummary,nonGrid:plan?.layout==='free'||info.page.nonGrid,
    strips:!plan || plan.layout==='strips',colorMode:source?.colorMode||info.page.colorMode}};
}

// A compiler SOLO line is redundant only when both cast contracts independently agree.
function confirmedSolo(contract) {
  const lines=contract.split('\n').filter(line=>/^(?:CAST LIMIT|CAST COUNT|ANTI-CLONE REMINDER|SOLO):/i.test(line));
  if(lines.length!==3)return;
  const solo=contract.match(/^SOLO: only \[([^\]\r\n]+)\]; no other people or second copy\.$/m)?.[1];
  if(!solo || !lines.includes('CAST LIMIT: required cast ['+solo+']; focus follows Camera/Action.'))return;
  const counted=contract.match(/^CAST COUNT: \[([^\]\r\n]+)\](?:=[A-Z_0-9]+)? each EXACTLY ONCE(?:; no named-character duplicates)?\.$/m)?.[1];
  if(solo===counted)return solo;
}

function parseFrames(text, errors, warnings) {
  const frames=[...text.matchAll(/^\[PAGE FRAME P(\d+)\b[^\n]*\]\n([\s\S]*?)^\[END PAGE FRAME P\1\]/gm)];
  const regular=[...text.matchAll(/^## Panel (\d+)[ \t]*\n([\s\S]*?)(?=^## Panel \d+[ \t]*\n|$(?![\s\S]))/gm)];
  if(!frames.length && text.includes(REDRAW_SCRIPT_START)){
    const script=text.split(REDRAW_SCRIPT_START)[1].split(REDRAW_SCRIPT_END)[0];
    const blocks=getScenarioPanelBlocks(script);
    const composition=readPageComposition(script,blocks.length);
    const plan=composition && {count:blocks.length,layout:composition.layout,composition};
    const rects=plan?pageCompositionRects(plan):[];
    return blocks.map(b=>({...scriptPanel(b.text,'',readRenderOptions(text)),...layoutFields(plan||{},b.num-1,rects)}));
  }
  if((text.match(/^\[PAGE FRAME P\d+/gm)||[]).length!==frames.length)errors.push('コマの終端を確認できません。');
  const hasSourceDialogue=frames.length && /^SOURCE PRIORITY: .*source-dialogue IDはDialogue原文を参照。$/m.test(text);
  let dialogueOffset=0;
  return (frames.length?frames:regular).map(([,n,body],i)=>{
    if(Number(n)!==i+1)errors.push('コマの順番または連番が不正です。');
    const fields=body.match(/Camera: (.*?); Style: (.*?); Action: (.*)/);
    const camera=(fields?.[1]||body.match(/^Camera:[ \t]*(.+)$/m)?.[1])
      ?.replace(/;?\s*\(NEVER draw text of camera names:[\d.]+\)\.?\s*$/i,'').trim();
    const styleId=fields?.[2]||body.match(/^(?:MONOCHROME )?PANEL STYLE LOCK:\s*([^;\n]+)/m)?.[1] || (/NORMAL PANEL RENDERING|SERIOUS PANEL ACTING ONLY|MONOCHROME PANEL/i.test(body)?'NORMAL':'');
    let action=fields?.[3]||body.match(/^Action(?: \([^\n]*?\))?:[ \t]*([^\n]*)/mi)?.[1]?.replace(/^\(Outfit assignment: [^)]*\)\s*/,'');
    const shared=[...text.matchAll(/^Applies only to ([^:]+): (.+)$/gm)].filter(m=>m[1].split(', ').includes('P'+n)).map(m=>m[2]);
    const contract=[body,...shared].join('\n');
    const dialogue=extractBubbleContracts('## Panel '+n+'\n'+contract)[0]?.bubbles || [];
    // Monochrome source beats carry an additional speaker/ID pair instead of the spoken text.
    // Only consume an exact local binding. Broken IDs or mismatched speakers must still fail.
    if(hasSourceDialogue && action && new RegExp('; source beat='+n+'; kind=anchor;').test(body)){
      dialogue.forEach(({speaker,text},j)=>{
        if(!speaker||!text)return;
        const marker=speaker+'「<source-dialogue:'+(dialogueOffset+j)+'>」';
        const start=action.indexOf(marker);
        const end=start+marker.length;
        if(start<0 || (start && !/\s/.test(action[start-1])) || (end<action.length && !/\s/.test(action[end])))return;
        action=(action.slice(0,start)+action.slice(end)).trim();
      });
    }
    dialogueOffset+=dialogue.length;
    const speech=body.match(/^Dialogue[^\n]*$/m)?.[0] || '';
    const count=[...speech.matchAll(/\bB\d+\s*=\s*"/g)].length;
    if((count && dialogue.length!==count)||(!dialogue.length&&!/SILENT|no (?:dialogue|speech)|なし/i.test(speech)))errors.push(n+'コマ目の台詞を確認できません。');
    if(!camera || action===undefined || !styleId)errors.push(n+'コマ目のカメラ・動作・画風を読み取れません。');
    const rect=body.match(/^rect=(\{.*\});/m)?.[1];
    const bleed=text.match(new RegExp('^FULL BLEED P'+n+': on ([a-z, ]+) ONLY','m'))?.[1];
    const crossing=body.match(/Intentional border breakout: (.+?) of a character in P\d+ crosses into adjacent P(\d+)|(?:REQUIRED BREAKOUT: )?([^\n]+?)はP\d+の身体\/描法のままP(\d+)へ/);
    const figure=[...text.matchAll(/^PAGE DOMINANT FIGURE F\d+: (.+?), source=P(\d+), overlapping (P\d+(?:, P\d+)*)/gm)].find(m=>m[2]===n);
    const soloActor=confirmedSolo(contract);
    const unknown=body.split(/^Dialogue[: (]/m)[0].split('\n').filter(l=>!(soloActor && l.startsWith('SOLO:'))&&/^[A-Z][A-Z_ ]+:/i.test(l)&&! /^(?:NORMAL PANEL|SERIOUS PANEL|MONOCHROME PANEL|PROPORTION OVERRIDE|FG:|BG:|VFX:|CRITICAL CAST|FOREGROUND|BACKGROUND|Camera|Style|Action|Dialogue|FRAME |PANEL |CAST |TAIL |SHOT |COMPOSITION|ANTI-|ABSENT|NO OTHER|MONOLOGUE|BALLOON|INCOMING|CROSSING|REQUIRED|OFFSCREEN|ACTOR|EYE|FUNCTIONAL|OBJECT|HAND|LENS)/i.test(l));
    if(unknown.length)warnings.push(n+'コマ目の未解析指定を確認してください。'+unique(unknown.map(l=>l.split(':')[0])).join('、'));
    return {...(soloActor?{soloActor}:{}),camera,styleId,action:action?.replace(/。\.$/,'。'),dialogue,captions:lettering(body),rect:rect?JSON.parse(rect):undefined,
      bleedEdges:bleed?.split(/,\s*/),breakout:crossing?{part:crossing[1]||crossing[3],into:Number(crossing[2]||crossing[4])}:null,
      foreground:figure?{character:figure[1],over:figure[3].match(/\d+/g).map(Number)}:null,
      outfit:body.match(/^FRAME OUTFIT: (.+)$/m)?.[1],actors:names(contract.match(/^CAST LIMIT: (.*)$/m)?.[1]),
      counted:names(contract.match(/^(?:CAST COUNT|ANTI-CLONE REMINDER): (.*)$/m)?.[1])};
  });
}

export function readMangaInput(input, report) {
  if (input.panels) return structuredClone(input);
  const text=String(input.prompt||'').replace(/\r\n?/g,'\n');
  const assembly=input.assembly?.prompt===input.prompt?input.assembly:null;
  const info=pageInfo(text,assembly?.scenario,report.warnings);
  report.removed=['CAST COUNT','BALLOON LAYOUT','SHARED IMAGE QUALITY CONTRACT','rect=','[API IMAGE REFERENCE ROLES]','FRAME MEDIUM','SOURCE MEDIUM','TAIL TIP LOCK'].filter(key=>text.includes(key));
  const panels=parseFrames(text,assembly?[]:report.errors,assembly?[]:report.warnings);
  if(assembly){
    const result=fromAssembly(text,assembly,info);
    // The exported text can contain final typography, revised direction or speaker bindings.
    result.panels.forEach((p,i)=>{
      const q=panels[i];
      if(!q)return;
      if(q.dialogue.length===p.dialogue.length) p.dialogue=q.dialogue.map((d,j)=>({...p.dialogue[j],...d,speaker:d.speaker||p.dialogue[j].speaker}));
      else report.errors.push((i+1)+'コマ目の台詞数が台本と一致しません。');
      for(const key of ['camera','styleId','outfit','actors','counted','soloActor'])if(q[key]?.length)p[key]=q[key];
      if(q.action && !assembly.prepared)p.action=q.action;
    });
    return result;
  }
  const count=text.match(/EXACTLY (\d+) (?:framed |distinct |story |manga |comic |separate )?(?:panels|frames)|RTL READING ORDER: P1〜P(\d+)/i);
  return {...info,panels,cast:castNames(input.castList),page:{...info.page,
    strips:/縦1列|vertical strip|stacked vertically/i.test(text),
    panelCount:Number(count?.[1]||count?.[2]||panels.length)}};
}
