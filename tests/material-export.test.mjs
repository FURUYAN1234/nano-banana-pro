import {editFrame,sourceRect} from '../src/lib/balloon-edit-frame.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyArtwork,checkAssembly} from '../public/svg-export/artwork-separation.mjs';
import {editableInk} from '../public/svg-export/artwork-vectors.mjs';

test('two separately editable SVG lines survive shallow to perpendicular crosses',()=>{
  for(const angle of [10,15,20,25,30,45,60,90]){
    const n=201,a=angle*Math.PI/180,rgba=new Uint8ClampedArray(n*n*4).fill(255);
    for(let y=-100;y<=100;y++)for(let x=-100;x<=100;x++){
      if((Math.abs(y)<=1&&Math.abs(x)<=80)||(Math.abs(y*Math.cos(a)-x*Math.sin(a))<1.5&&x*x+y*y<=6400)){
        const i=4*((y+100)*n+x+100);
        rgba.fill(0,i,i+3);
      }
    }
    const result=editableInk(rgba,n,n);
    assert.equal(result.strokeCount,2,String(angle));
    assert.equal(result.outlines,'');
    assert.match(result.strokes,/width-2/);
  }
});

test('non-overlapping material layers reconstruct RGB and alpha without using the background',()=>{
  const w=128,h=96,rgba=new Uint8ClampedArray(w*h*4).fill(255);
  for(let y=0;y<h;y++)for(let x=1;x<w;x++){
    const px=x<72?[230,150,70,255]:x<95?[170,100,45,255]:[100,60,25,255];
    rgba.set(y===48?[0,0,0,255]:px,(y*w+x)*4);
  }
  rgba.set([44,22,10,143],40);
  rgba.set([0,0,0,0],0);
  const result=classifyArtwork(rgba,w,h);
  const out=new Uint8ClampedArray(rgba.length);
  assert.ok(result.layers.some(p=>p.name==='基本色'));
  assert.ok(result.layers.some(p=>p.name==='1影'));
  for(const part of result.layers){
    if(part.hidden)continue;
    const pixels=result.pixels(part);
    for(let y=0;y<part.height;y++)for(let x=0;x<part.width;x++){
      const i=(y*part.width+x)*4,j=((y+part.top)*w+x+part.left)*4;
      if(!pixels[i+3])continue;
      assert.equal(out[j+3],0);
      out.set(pixels.subarray(i,i+4),j);
    }
  }
  assert.deepEqual(checkAssembly(rgba,out),{changed:0,alphaMismatch:0,maxError:0});
  out[40]+=9;out[43]--;
  assert.deepEqual(checkAssembly(rgba,out),{changed:1,alphaMismatch:1,maxError:9});
  assert.throws(()=>classifyArtwork(rgba,w,h-1),/寸法/);
});

test('balloon donor padding round-trips page coordinates and rejects wrong canvases',()=>{
  for(const [w,h] of [[762,1078],[1078,762],[769,1023],[1024,1024],[2240,3168]]){
    const f=editFrame(w,h);
    assert.ok(f.x>=0&&f.y>=0&&f.width>=w&&f.height>=h);
    assert.deepEqual(sourceRect(f,w,h,2*f.width,2*f.height),[f.x*2,f.y*2,2*w,2*h]);
    assert.throws(()=>sourceRect(f,w,h,1200,500),/縦横比/);
  }
  assert.equal(editFrame(762,1078).aspectRatio,'3:4');
  assert.throws(()=>editFrame(25000,100),/大きすぎ/);
});
