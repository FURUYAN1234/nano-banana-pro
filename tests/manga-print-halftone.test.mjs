import test from 'node:test';
import assert from 'node:assert/strict';
import { decode } from 'fast-png';
import { encodePrintHalftonePng, fitPrintHalftone, PRINT_HALFTONE_HEIGHT, PRINT_HALFTONE_WIDTH, renderPrintHalftone } from '../src/lib/manga-print-halftone.js';
import { isPrintHalftonePng, preparePrintHalftone } from '../src/lib/save-print-halftone.js';

test('print PNG uses a centered A4 fit, 600 dpi and a one-bit, clustered 45-degree screen', () => {
  const width=99,height=140;
  const gray=new Uint8Array(width*height).fill(255);
  for (let y=0;y<height;y++) {
    gray.fill(161,y*width+18,y*width+78);
    gray[y*width+43]=30; // One source pixel wide, surrounded by a midtone.
    gray.fill(0,y*width+80,y*width+90);
  }
  const original=gray.slice();
  const result=decode(encodePrintHalftonePng(gray,width,height),{checkCrc:true});
  assert.deepEqual(gray,original);
  assert.deepEqual([result.width,result.height,result.channels,result.depth],[4961,7016,1,1]);
  assert.deepEqual(result.resolution,{x:23622,y:23622,unit:1});
  const stride=Math.ceil(result.width/8);
  const white=(x,y)=>Boolean(result.data[y*stride+(x>>3)] & (128>>(x&7)));
  assert.equal(white(400,600),true);
  assert.equal(white(4250,600),false);
  assert.equal(white(2179,600),false);
  let dots=0;
  for (let y=420;y<448;y++) for (let x=1400;x<1428;x++) {
    assert.equal(white(x,y),white(x+7,y+7),'positive screen lattice diagonal');
    assert.equal(white(x,y),white(x-7,y+7),'negative screen lattice diagonal');
    if (!white(x,y)) dots++;
  }
  assert.ok(dots/784>.31 && dots/784<.43,'light gray remains a light gray area when viewed at print size');
});

test('wide and portrait sources fit without cropping and malformed pixel input is rejected', () => {
  assert.deepEqual(fitPrintHalftone(100,50),{width:4961,height:2481});
  assert.deepEqual(fitPrintHalftone(768,1086),{width:4961,height:7015});
  assert.throws(()=>fitPrintHalftone(0,200),/寸法/);
  assert.throws(()=>renderPrintHalftone(new Uint8Array(8),3,3),/画像データ/);
});

test('a low-resolution antialiased stroke stays continuous through tone without breaking the screen lattice', () => {
  const width=755,height=1068;
  const original=new Uint8Array(width*height).fill(255);
  for (let y=180;y<500;y++) {
    const row=y*width;
    original.fill(198,row+100,row+350);
    original[row+145]=156; // Gray, one source pixel wide on midtone cloth.
    for (let x=210;x<293;x++) original[row+x]=(x%2===0?146:174); // Regular old-tone pattern.
  }
  const packed=renderPrintHalftone(original,width,height);
  const fit=fitPrintHalftone(width,height);
  const originX=Math.floor((PRINT_HALFTONE_WIDTH-fit.width)/2);
  const originY=Math.floor((PRINT_HALFTONE_HEIGHT-fit.height)/2);
  const printX=x=>originX+Math.floor((x+.5)*fit.width/width);
  const printY=y=>originY+Math.floor((y+.5)*fit.height/height);
  const stride=Math.ceil(PRINT_HALFTONE_WIDTH/8);
  const white=(x,y)=>Boolean(packed[y*stride+(x>>3)] & (128>>(x&7)));
  const x0=printX(145), y0=printY(300);
  for (let dy=-21;dy<=21;dy++) {
    assert.equal(white(x0,y0+dy),false,'antialiased seam must be continuous, independent of screen phase');
    assert.equal(white(printX(90),y0+dy),true,'open paper must stay unmarked.');
  }
  let screenedBlack=0;
  const regularX=printX(250);
  for (let y=y0;y<y0+28;y++) for (let x=regularX;x<regularX+28;x++) {
    assert.equal(white(x,y),white(x+7,y+7),'source stripes should resolve to the screen lattice');
    assert.equal(white(x,y),white(x-7,y+7),'both 45° directions should remain periodic');
    if (!white(x,y)) screenedBlack++;
  }
  assert.ok(screenedBlack>240 && screenedBlack<350,'the patterned material remains a midtone');
});

test('the common converter preserves print PNGs and shares only in-flight and latest successful conversions', async t => {
  const printPng=encodePrintHalftonePng(Uint8Array.of(255),1,1);
  const dataUrl=bytes=>`data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
  const print=dataUrl(printPng);
  const original='data:image/png;base64,YWJj';
  const other='data:image/webp;base64,ZGVm';
  const newImage='data:image/jpeg;base64,Z2hp';
  const instances=[];
  const originalWorker=Object.getOwnPropertyDescriptor(globalThis,'Worker');
  t.after(()=>{
    if (originalWorker) Object.defineProperty(globalThis,'Worker',originalWorker);
    else delete globalThis.Worker;
  });
  globalThis.Worker=class {
    constructor(url,options) {
      assert.match(url.pathname,/manga-print-halftone\.worker\.js$/);
      assert.equal(options.type,'module');
      instances.push(this);
    }
    postMessage(source){ this.source=source; }
    terminate(){ this.terminated=true; }
  };

  await assert.rejects(preparePrintHalftone('https://example.test/raw.png'),/画像データ/);
  await assert.rejects(preparePrintHalftone('data:image/png;base64,'),/画像データ/);
  assert.equal(isPrintHalftonePng(undefined),false);
  assert.equal(isPrintHalftonePng('https://example.test/raw.png'),false);
  assert.equal(isPrintHalftonePng(print),true);
  assert.equal(isPrintHalftonePng(print.slice(0,-16)),false);
  const missingDpi=Buffer.concat([printPng.subarray(0,33),printPng.subarray(54)]);
  assert.equal(decode(missingDpi).depth,1);
  assert.equal(isPrintHalftonePng(dataUrl(missingDpi)),false);
  assert.equal(await preparePrintHalftone(print),print);
  assert.equal(instances.length,0,'print PNG input needs no worker, even with an empty cache');

  const first=preparePrintHalftone(original);
  const same=preparePrintHalftone(original);
  assert.equal(instances.length,1);
  assert.equal(instances[0].source,original);
  instances[0].onmessage({data:{bytes:printPng}});
  assert.deepEqual(await Promise.all([first,same]),[print,print]);
  assert.equal(instances[0].terminated,true);
  assert.equal(await preparePrintHalftone(original),print);
  assert.equal(instances.length,1);

  const fail=preparePrintHalftone(other);
  instances[1].onmessage({data:{error:'input could not decode'}});
  await assert.rejects(fail,/could not decode/);
  assert.equal(instances[1].terminated,true);
  assert.equal(await preparePrintHalftone(original),print,'failure must leave the latest success available');
  const retry=preparePrintHalftone(other);
  assert.equal(instances[2].source,other,'a failed conversion must be retryable');
  instances[2].onmessage({data:{bytes:printPng}});
  assert.equal(await retry,print);

  const reprocess=preparePrintHalftone(original);
  assert.equal(instances[3].source,original,'only the latest successful input is retained');
  instances[3].onmessage({data:{bytes:printPng}});
  assert.equal(await reprocess,print);

  const corruptedFormat=preparePrintHalftone(newImage);
  instances[4].onmessage({data:{bytes:Uint8Array.of(0)}});
  await assert.rejects(corruptedFormat,/形式/);
  assert.equal(instances[4].terminated,true);
});
