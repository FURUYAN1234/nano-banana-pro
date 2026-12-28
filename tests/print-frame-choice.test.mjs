import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {buildSync} from 'esbuild';
import {getGeometry,planPrintExport,printDefaults} from '../src/lib/print-plan.js';

// Run the shipped editor, history hook and print planner together. Supply an
// already measured frame so the tests don't depend on a browser image decoder.
const code=buildSync({
  stdin:{resolveDir:fileURLToPath(new URL('../src/',import.meta.url)),contents:
    "export {CurrentPaper,ManuscriptManager,PaperStrip} from './components/PrintExport.jsx';"+
    "export {useManuscripts} from './hooks/useManuscripts.js';"},
  bundle:true,write:false,format:'cjs',loader:{'.css':'empty'},external:['react','lucide-react'],
  define:{'import.meta.hot':'undefined','import.meta.url':JSON.stringify(import.meta.url)},
}).outputFiles[0].text;
const measured={width:1000,height:1400,panelFrame:{x:50,y:50,w:900,h:1300}};
const paper=profile=>({...printDefaults,profile,formats:['png']});
const content=node=>Array.isArray(node)?node.map(content).join(''):
  node?.props?content(node.props.children):typeof node==='string'||typeof node==='number'?String(node):'';
function nodes(tree) {
  if(Array.isArray(tree))return tree.flatMap(nodes);
  return tree?.props?[tree,...nodes(tree.props.children)]:[];
}

function mount(frame=measured){
  // Only React's state slots and DOM are simulated. No placement or approval
  // decisions are duplicated here. Remount the dialog when it is reopened.
  let cursor,slots;
  const hook=[],dialog=[];
  const react={
    createElement(type,attrs,...children){
      const props={...attrs,children:children.length===1?children[0]:children};
      return typeof type==='function'?type(props):{type,props};
    },
    useState(initial){
      const store=slots,i=cursor++;
      if(!(i in store))store[i]=typeof initial==='function'?initial():initial;
      return [store[i],v=>{store[i]=typeof v==='function'?v(store[i]):v;}];
    },
    useRef(initial){return slots[cursor++]??={current:initial};},
    useId:()=>'preview',useCallback:fn=>fn,useEffect(){},useLayoutEffect(){},
  };
  const module={exports:{}};
  vm.runInNewContext(code,{module,TextEncoder,TextDecoder,URL,require(name){
    if(name==='react')return react;
    assert.equal(name,'lucide-react');
    return {X:'x',Download:'download'};
  }});
  const {CurrentPaper,ManuscriptManager,PaperStrip,useManuscripts}=module.exports;
  const history=['a4','kodansha-a','original'].map((profile,id)=>({id,img:'image-'+id,workflowSource:{drawingPaper:paper(profile)}}));
  const workflow={drawingPaper:paper('shueisha')};
  let item=history[0],manager,tree;
  function render(index){
    if(index!==undefined)item=history[index];
    slots=hook;cursor=0;
    manager=useManuscripts(item.img,[],history,workflow);
    slots=dialog;cursor=0;
    if(!manager.editing)dialog.length=0;
    tree=manager.editing?ManuscriptManager({manager:{...manager,editing:{...manager.editing,
      page:{...frame,...manager.editing.page}}}}):CurrentPaper({manager,item,source:item.img});
  }
  function find(type,where,root=tree){
    const found=nodes(root).find(n=>n.type===type&&where(n));
    assert.ok(found,'Missing '+type+' in '+content(root).slice(0,300));
    return found.props;
  }
  const button=label=>find('button',n=>content(n).includes(label));
  const input=(label,tag='input')=>{
    const group=find('label',n=>content(n).includes(label));
    return find(tag,()=>true,group.children);
  };
  render();
  return {
    render,button,input,text:()=>content(tree),manager:()=>manager,
    step1:profile=>content(PaperStrip({manager:profile?{...manager.defaults,settings:paper(profile)}:manager.defaults})),
    choices:()=>nodes(tree).filter(n=>n.type==='button'&&n.props['aria-haspopup']==='dialog'),
    click(label){const b=button(label);assert.ok(!b.disabled,label);b.onClick();render();},
    change(label,value){input(label,'select').onChange({target:{value}});render();},
    check(label,checked=true){input(label).onChange({target:{checked}});render();},
  };
}

const inner='余白で調整',match='縦横比を変えて調整',apply='設定を保存して閉じる';
const details='用紙・配置・書き出し設定を変更',stretch='横方向の比率を';

test('frame radios preserve aspect ratio by default and revoke stretch approval on every switch',()=>{
  const h=mount();
  assert.equal(h.manager().fit,'inner');
  assert.ok(h.text().includes(inner)&&h.text().includes(match));
  h.click(details);
  assert.equal(h.input(inner).checked,true);
  assert.equal(h.input(match).checked,false);
  assert.equal(h.button(apply).disabled,false);
  h.check(match);
  assert.equal(h.input(match).checked,true);
  assert.equal(h.button(apply).disabled,true);
  const {alignment}=getGeometry(paper('a4'),{...measured,fit:'match'});
  assert.ok(h.text().includes(alignment.stretch.toFixed(2)+'％'));
  h.check(stretch);
  assert.equal(h.button(apply).disabled,false);
  h.check(inner);
  assert.ok(!h.text().includes(stretch));
  h.check(match);
  assert.equal(h.input(stretch).checked,false);
  assert.equal(h.button(apply).disabled,true);
  h.check(inner);
  h.click(apply);
  h.click(details);
  const {page,settings}=h.manager().editing;
  assert.equal(page.stretchApproved,false);
  const {geometry}=planPrintExport([page],settings).pages[0];
  assert.equal(geometry.fit,'inner');
  assert.equal(geometry.alignment.scaleX,geometry.alignment.scaleY);
  assert.ok(geometry.alignment.extraWidth||geometry.alignment.extraHeight);
});

test('paper changes restore default placement and discard crop and stretch approvals',()=>{
  const h=mount();
  h.click(details);
  h.change('このページの配置','cover');
  const crop='このページの用紙からはみ出す部分を確認';
  assert.equal(h.button(apply).disabled,true);
  h.check(crop);
  h.change('このページの配置','inner');
  h.change('このページの配置','cover');
  assert.equal(h.input(crop).checked,false);
  h.change('原稿用紙','commercial');
  assert.equal(h.input('このページの配置','select').value,'contain');
  h.change('原稿用紙','a4');
  h.check(match);
  h.check(stretch);
  h.change('原稿用紙','kodansha-a');
  assert.equal(h.input(inner).checked,true);
  h.check(match);
  assert.equal(h.input(stretch).checked,false);
  h.check(inner);
  h.click(apply);
  assert.equal(h.manager().settings.profile,'kodansha-a');
  assert.equal(h.manager().originalPaper.profile,'a4');
  assert.equal(h.manager().defaults.settings.profile,'shueisha');
  h.click(details);
  assert.equal(h.manager().editing.page.cropApproved,false);
  assert.equal(h.manager().editing.page.stretchApproved,false);
});

test('STEP4 quick previews are provisional, per history entry and distinct from the STEP1 paper',()=>{
  const h=mount();
  assert.ok(h.step1().includes('「余白で調整」（初期設定）')&&h.step1().includes(match));
  assert.equal(h.choices().length,2);
  assert.equal(h.button(inner)['aria-current'],'true');
  assert.equal(h.button(match)['aria-current'],undefined);
  h.click(match);
  assert.equal(h.manager().editing.focusFit,true);
  assert.equal(h.input(match).checked,true);
  assert.equal(h.button(apply).disabled,true);
  assert.equal(h.manager().fit,'inner');
  h.check(stretch);
  h.click('キャンセル');
  assert.equal(h.manager().fit,'inner');
  h.click(match);
  assert.equal(h.input(stretch).checked,false);
  h.check(stretch);
  h.click(apply);
  assert.equal(h.button(match)['aria-current'],'true');
  assert.ok(h.text().includes('現在の配置は「'+match+'」'));
  h.render(1);
  assert.equal(h.manager().settings.profile,'kodansha-a');
  assert.equal(h.manager().fit,'inner');
  h.render(0);
  h.click(match);
  const {page,settings}=h.manager().editing;
  assert.equal(page.img,'image-0');
  assert.equal(page.stretchApproved,true);
  const {geometry}=planPrintExport([page],settings).pages[0];
  assert.equal(geometry.fit,'match');
  assert.equal(geometry.alignment.distorted,true);
  h.click('キャンセル');
  h.click(inner);
  const draft=h.manager().editing.page;
  assert.equal(draft.fit,'inner');
  for(const flag of ['panelConfirmed','stretchApproved','cropApproved'])assert.equal(draft[flag],false,flag);
  assert.equal(h.manager().fit,'match');
  h.click('キャンセル');
  assert.equal(h.manager().fit,'match');
  h.click(inner);
  h.click(apply);
  assert.equal(h.manager().fit,'inner');
  h.click(match);
  assert.equal(h.button(apply).disabled,true);
  h.click('キャンセル');
  assert.equal(h.manager().defaults.settings.profile,'shueisha');
});

test('original-size pages offer no frame preview until a paper is selected',()=>{
  const h=mount();
  h.render(2);
  assert.equal(h.choices().length,0);
  assert.match(h.text(),/原寸では配置を変えません/);
  h.click(details);
  h.change('原稿用紙','a4');
  assert.equal(h.input(inner).checked,true);
  h.click(apply);
  assert.equal(h.choices().length,2);
  assert.equal(h.manager().originalPaper.profile,'original');
  assert.equal(h.manager().settings.profile,'a4');
  h.render(0);
  assert.equal(h.manager().originalPaper.profile,'a4');
  h.render(2);
  assert.equal(h.manager().settings.profile,'a4');
  assert.equal(h.manager().fit,'inner');
});

test('a late confirmation cannot apply a preview to another history entry',()=>{
  const h=mount();
  h.click(match);
  const pending=h.manager().editing;
  h.render(1);
  assert.equal(h.manager().editing,null);
  h.manager().finishOne({...pending,page:{...pending.page,stretchApproved:true}});
  h.render(1);
  assert.equal(h.manager().settings.profile,'kodansha-a');
  assert.equal(h.manager().fit,'inner');
  h.render(0);
  assert.equal(h.manager().fit,'inner');
  h.click(match);
  assert.equal(h.input(stretch).checked,false);
});

test('matching a frame within pixel rounding needs no approval, a larger change does',()=>{
  const {width,height}=getGeometry(paper('a4'),{...measured,fit:'inner'}).alignment.anchor;
  for(const delta of [0,1,2]){
    const h=mount({width,height:height+delta,panelFrame:{x:0,y:0,w:width,h:height+delta}});
    h.click(match);
    assert.equal(h.text().includes(stretch),delta>1);
    assert.equal(h.button(apply).disabled,delta>1);
    if(delta>1)h.check(stretch);
    h.click(apply);
    assert.equal(h.manager().fit,'match');
  }
});

test('STEP1 reports the real initial fit and distinguishes session choices from saved dimensions',()=>{
  const h=mount();
  for(const profile of ['original','a4','a4-finish','shueisha','commercial','custom']){
    const text=h.step1(profile);
    assert.match(text,/STEP4で変更できます/);
    assert.match(text,/再読み込み.*原寸/);
    assert.match(text,/内枠の比率.*余白が増え.*四辺.*伸び縮み/);
    if(profile==='original'){
      assert.match(text,/原寸では用紙の指定を加えず/);
      assert.match(text,/カスタム.*用紙.*仕上がり.*内枠.*幅と高さ.*裁ち落とし.*解像度.*8項目/);
      assert.doesNotMatch(text,/（初期設定）/);
      continue;
    }
    const whole=profile==='custom'||profile==='commercial';
    assert.equal(text.includes('「用紙に収める」（初期設定）'),whole,profile);
    assert.equal(text.includes('「余白で調整」（初期設定）'),!whole,profile);
    assert.ok(text.includes(inner)&&text.includes(match));
  }
});

test('STEP4 explains the paper change, custom measurements and current fit without changing defaults',()=>{
  const h=mount();
  h.render(2);
  const notice=/内枠の比率.*余白が増え.*四辺.*伸び縮み/;
  assert.match(h.text(),notice);
  assert.match(h.text(),/カスタム.*8項目/);
  h.click(details);
  assert.match(h.text(),notice);
  assert.match(h.text(),/カスタム.*8項目/);
  h.change('原稿用紙','custom');
  assert.match(h.text(),/寸法を変えると.*用紙に収める/);
  assert.equal(h.input('このページの配置','select').value,'contain');
  h.change('このページの配置','inner');
  assert.equal(h.input(inner).checked,true);
  h.input('内枠幅').onChange({target:{value:'148'}});
  h.render();
  assert.equal(h.input('このページの配置','select').value,'contain');
  h.click(apply);
  assert.match(h.text(),/現在の配置は「用紙に収める」/);
  assert.match(h.text(),notice);
  assert.ok(h.choices().every(n=>n.props['aria-current']===undefined));
  h.click(inner);
  h.click(apply);
  assert.match(h.text(),/現在の配置は「余白で調整」/);
  assert.equal(h.manager().defaults.settings.profile,'shueisha');
});
