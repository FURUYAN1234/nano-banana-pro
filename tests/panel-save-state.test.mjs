import test from 'node:test';
import assert from 'node:assert/strict';
import {panelSaveState} from '../src/lib/panel-save-state.js';

const regions = [[50,0],[0,0],[50,50],[0,50]].map(([x,y])=>({x,y,width:40,height:40}));
const scan = {width:100,height:100,regions,count:4,shared:[]};
const state = (overrides={})=>panelSaveState('panels',{...scan,...overrides},false,false);

test('only uncertain order requests explicit confirmation, never an empty page',()=>{
  assert.equal(state().kind,'ready');
  assert.match(state().title,/自動/);
  assert.ok(state().plan);
  assert.equal(state({check:true}).kind,'confirm');
  assert.equal(state({check:true}).plan,false);
  assert.match(state({manual:true}).title,/設定済み/);
  assert.equal(state({regions:[]}).kind,'missing');
  assert.equal(state({regions:[]}).plan,false);
  assert.equal(state({count:1,regions:[regions[0]]}).kind,'ready');
  assert.equal(panelSaveState('panels',scan,true,false).plan,false);
  assert.equal(panelSaveState('materials',null,false,false).plan,null);
  assert.equal(panelSaveState('panels',scan,false,true).plan.hideDialogue,true);
});

test('swapping panel 3 and 4 blocks saving until both rectangles are assigned',()=>{
  const half=[regions[0],regions[1],regions[3],regions[3]];
  for(const check of [false,true]){
    const blocked=state({regions:half,check});
    assert.equal(blocked.plan,false);
    assert.equal(blocked.kind,'invalid');
    assert.match(blocked.description,/もう一方/);
    assert.doesNotMatch(blocked.description,/保存ボタン/);
    const fixed=state({regions:[...half.slice(0,3),regions[2]],check});
    assert.equal(fixed.kind,check?'confirm':'ready');
    assert.equal(Boolean(fixed.plan),!check);
  }
});
