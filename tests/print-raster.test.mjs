import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {decode} from 'fast-png';
import {createRaster,encodeRaster,rasterSegments,writeBand} from '../src/lib/print-raster.js';
import {availablePrintFormats,planPrintExport,printDefaults} from '../src/lib/print-plan.js';
import {changePaper,resetPlacement} from '../src/lib/manuscript-selection.js';
for(const color of ['mono','gray','rgb'])test('browser PNG and TIFF agree at odd widths, including physical dpi · '+color,async()=>{
  const raster=createRaster(11,2,color);
  const white=new Uint8Array(11*4).fill(255);
  const strip=white.slice();
  strip.fill(0,0,4);strip.fill(0,40,44);
  writeBand(raster,strip,0);writeBand(raster,white,1);
  if(color==='mono')assert.deepEqual([...raster.data],[127,192,255,224]);
  const png=await encodeRaster(raster,600,'png');
  const tif=await encodeRaster(raster,600,'tif');
  const view=new DataView(tif.buffer);
  assert.equal(view.getUint16(2,true),42);
  const tags=new Map();
  for(let i=0;i<view.getUint16(8,true);i++)tags.set(view.getUint16(10+i*12,true),view.getUint32(18+i*12,true));
  assert.equal(tags.get(256),11);assert.equal(tags.get(257),2);assert.equal(tags.get(277),raster.channels);
  for(const key of [282,283])assert.equal(view.getUint32(tags.get(key),true),600);
  assert.equal(tags.get(296),2);
  assert.deepEqual([...inflateSync(tif.subarray(tags.get(273)))],[...raster.data]);
  assert.equal(new DataView(png.buffer).getUint32(41),23622);
  const p=decode(png,{checkCrc:true});
  assert.equal(p.width,11);assert.equal(p.height,2);assert.equal(p.depth,raster.depth);
  assert.deepEqual([...p.data],[...raster.data]);
});
test('all-format selection respects the award and the output environment',()=>{
  const all=availablePrintFormats('a4',true);
  assert.deepEqual(all,['png','tif','svg','psd','clip']);
  assert.deepEqual(availablePrintFormats('a4',false),['png','tif']);
  assert.deepEqual(availablePrintFormats('shincomi',true),['psd','tif']);
  assert.deepEqual(availablePrintFormats('shincomi',false),[]);
  const item={id:'1',width:123,height:456};
  assert.deepEqual(planPrintExport([item],{formats:all}).formats,all);
  assert.throws(()=>planPrintExport([item],{formats:all,profile:'shincomi'}),{code:'PRINT_AWARD'});
  assert.throws(()=>planPrintExport([item],{formats:['png','png']}),{code:'PRINT_FORMAT'});
});
test('switching publisher drops stale approvals, preserves source and shifts all four frame edges',()=>{
  const frame={x:20,y:30,w:280,h:420};
  const page={id:'1',img:'fixed',dialogue:[{text:'次へ'}],panelConfirmed:true,width:320,height:480,panelFrame:frame};
  const first=changePaper(printDefaults,'kodansha-a');
  const second=changePaper(first,'shogakukan-a');
  const before=planPrintExport([page],first).pages[0].geometry;
  const changed=resetPlacement(page);
  assert.throws(()=>planPrintExport([changed],second),{code:'PRINT_PANEL'});
  assert.equal(changed.img,page.img);assert.equal(changed.dialogue,page.dialogue);
  const after=planPrintExport([{...changed,panelConfirmed:true}],second).pages[0].geometry;
  assert.equal(after.bounds.inner.top-before.bounds.inner.top,59);
  assert.deepEqual(rasterSegments(480,30,420,1169,6378)[1],[30,420,1169,6378]);
  assert.equal(changePaper(changePaper(first,'shincomi'),'original').variant,'with');
});
test('optional crop marks respect row padding in monochrome and stay inside the selected pixels',async()=>{
  const {createRaster,stampMarks}=await import('../src/lib/print-raster.js');
  for(const color of ['mono','gray','rgb']){
    const im=createRaster(13,4,color);
    im.data.fill(255);
    stampMarks(im,[[7,1,10,3]]);
    for(let y=0;y<4;y++)for(let x=0;x<13;x++){
      const ink=x>=7&&x<10&&y>=1&&y<3;
      if(im.depth===1)assert.equal(Boolean(im.data[y*2+(x>>3)]&(128>>(x&7))),!ink);
      else for(let c=0;c<im.channels;c++)assert.equal(im.data[(y*13+x)*im.channels+c],ink?0:255);
    }
  }
});
