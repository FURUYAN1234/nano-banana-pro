import { strict as assert } from 'node:assert';
import test from 'node:test';
import { decode,encode } from 'fast-png';
import { hasMangaBackgroundDepth, renderMangaBackground3D, renderMangaBackground3DProgressively, yieldMangaPreviewToPage } from '../src/lib/manga-background-3d.js';

function createCanvas() {
  const canvas={width:0,height:0};
  let rgba;
  canvas.getContext=()=>({
    fillRect:()=>{rgba=new Uint8ClampedArray(canvas.width*canvas.height*4).fill(255);},
    createImageData:(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)}),
    putImageData:(frame,x,y)=>rgba.set(frame.data,(y*canvas.width+x)*4),
  });
  canvas.toDataURL=()=>`data:image/png;base64,${Buffer.from(encode({width:canvas.width,height:canvas.height,data:rgba})).toString('base64')}`;
  return canvas;
}

const workshop={id:'workshop',anchors:[
  {name:'cabinet',center:[0,1.25,1],size:[1.3,2.5,.6]},
  {name:'crates',center:[0,1.25,-2],size:[1.0,2.5,1.0]},
  {name:'table',center:[1.7,.6,-1],size:[2.1,1.2,1.5]},
  {name:'door wall',kind:'wall',center:[0,1.6,4],size:[6,3.2,.12]},
]};
const view={room:'workshop',from:[0,1.25,3],at:[0,1.25,0],hfov:67,rollDeg:0};
const outside={...view,from:[0,1.25,9]};
const outsideCutaway={...outside,cutaway:['door wall']};
const overhead={...view,from:[0,7,0],at:[0,0,0],rollDeg:90};
const storage={id:'storage',anchors:[{name:'storage-box',center:[0,.4,0],size:[1,.8,1]}]};
const shot=(num,view)=>({num,view});
const render=(rooms,shots)=>renderMangaBackground3D({rooms,shots},{createCanvas});
const imageData=result=>decode(Buffer.from(result.dataUrl.split(',')[1],'base64'),{checkCrc:true});

test('one sheet maps only the strongest recurring room in panel order',()=>{
  assert.equal(render([workshop,storage],[shot(1,view),shot(2,{...view,room:'storage'})]),null);
  const sheet=render([workshop,storage],[
    shot(5,overhead),shot(2,view),shot(3,{...view,room:'storage'}),
    shot(4,{...overhead,room:'storage'}),shot(6,{...view,room:'missing'}),
  ]);
  assert.equal(sheet.room,'workshop');
  assert.deepEqual(sheet.panels,[2,5]);
  assert.deepEqual(sheet.frames.map(frame=>[frame.num,frame.x,frame.y]),[[2,0,0],[5,0,264]]);
  const png=imageData(sheet);
  assert.deepEqual([png.width,png.height,png.channels],[384,520,4]);
  const row=png.data.subarray(260*png.width*4,261*png.width*4);
  assert.ok(row.every(tone=>tone===255),'white gutter without printing frame labels');
  for (const frame of sheet.frames) {
    const tones=new Set(Array.from(png.data.subarray(frame.y*png.width*4,(frame.y+frame.height)*png.width*4))
      .filter((_,index)=>index%4===0));
    assert.ok(tones.size>5 && Math.max(...tones)-Math.min(...tones)>35,
      'distinct lit surfaces, floor and shadow tones');
  }
});

test('depth occludes distant boxes, cutaway removes a real wall, and overhead roll changes the silhouette',()=>{
  const sheet=render([workshop],[shot(1,outside),shot(2,outsideCutaway),shot(3,overhead),shot(4,{...overhead,rollDeg:0})]);
  const png=imageData(sheet);
  const luma=(frame,x,y)=>png.data[((sheet.frames[frame].y+y)*png.width+x)*4];
  assert.ok(luma(0,192,128)-luma(1,192,128)>35,'the wall occludes the nearer cabinet until explicitly cut away');
  const closer=render([{...workshop,anchors:workshop.anchors.filter(anchor=>anchor.name!=='crates')}],
    [shot(1,outside),shot(2,outsideCutaway),shot(3,overhead),shot(4,{...overhead,rollDeg:0})]);
  const foreground=imageData(closer);
  for (let x=180;x<204;x++) {
    const index=((sheet.frames[1].y+120)*png.width+x)*4;
    assert.equal(png.data[index],foreground.data[index],'the far box never overpaints the cabinet');
  }
  const frameBytes=frame=>png.data.subarray(sheet.frames[frame].y*png.width*4,(sheet.frames[frame].y+256)*png.width*4);
  assert.notDeepEqual(frameBytes(2),frameBytes(3),'vertical viewpoint and image roll are applied');
});

test('true overhead separates the pot from the table and omits a flat cropped panel',()=>{
  const room={id:'greenhouse',anchors:[
    {name:'作業台',center:[1.6,.45,0],size:[1.2,.9,7.4]},
    {name:'鉢',center:[1.6,1.05,1],size:[.26,.3,.26]},
  ]};
  const top={room:room.id,from:[1.6,2.2,1],at:[1.6,.9,1],hfov:47,rollDeg:0};
  const flat={...top,from:[1.6,2.2,-2],at:[1.6,.9,-2],hfov:22};
  const sheet=render([room],[shot(1,top),shot(2,flat),shot(3,{...top,rollDeg:18})]);
  assert.deepEqual(sheet.panels,[1,3]);
  assert.deepEqual(sheet.frames.map(({num,y})=>[num,y]),[[1,0],[3,264]]);
  assert.equal(render([room],[shot(1,flat),shot(2,{...flat,rollDeg:-12})]),null);
  const png=imageData(sheet);
  const luma=(x,y)=>png.data[(y*png.width+x)*4];
  assert.ok(Math.abs(luma(192,128)-luma(100,128))>=8,'the pot has a readable tone against the table');
  const tones=new Set(Array.from({length:100},(_,offset)=>luma(100+offset,128)));
  assert.ok(tones.size>=3,'there is a subtle contact boundary in addition to the two top faces');
});

test('an orthographic camera keeps separate objects of equal size equal in projected width',()=>{
  const room={id:'parallel',anchors:[
    {name:'near crate',center:[-1.5,1,2],size:[1,1,1]},
    {name:'far crate',center:[1.5,1,-4],size:[1,1,1]},
  ]};
  const shotView={room:room.id,from:[0,1,7],at:[0,1,0],hfov:55,rollDeg:0};
  const sheet=render([room],[shot(1,{...shotView,projection:'orthographic'}),shot(2,shotView)]);
  const png=imageData(sheet);
  const widths=frame=>{
    const y=sheet.frames[frame].y+128;
    const colors=Array.from({length:png.width},(_,x)=>png.data[(y*png.width+x)*4]);
    return [colors.slice(0,192),colors.slice(192)].map(values=>values.filter(value=>value<190).length);
  };
  const orthographic=widths(0), perspective=widths(1);
  assert.ok(orthographic[0]>=40&&Math.abs(orthographic[0]-orthographic[1])<=1,JSON.stringify(orthographic));
  assert.ok(perspective[0]-perspective[1]>=30,JSON.stringify(perspective));
});


test('the visible preview waits across a paint and releases when hidden or cancelled',async()=>{
  const page=new EventTarget();
  page.visibilityState='visible';
  const callbacks=new Map();
  let nextFrame=0,backgroundYields=0;
  const options={page,
    requestFrame:callback=>{callbacks.set(++nextFrame,callback);return nextFrame;},
    cancelFrame:id=>callbacks.delete(id),
    backgroundYield:async()=>{backgroundYields++;},
  };
  const frame=()=>{
    const [id,callback]=callbacks.entries().next().value;
    callbacks.delete(id);
    callback();
  };
  let done=false;
  const visible=yieldMangaPreviewToPage(undefined,options).then(()=>{done=true;});
  assert.equal(callbacks.size,1);
  frame();
  await Promise.resolve();
  assert.equal(done,false,'the initial animation frame still precedes the paint');
  frame();
  await visible;
  assert.equal(done,true);

  const hiddenDuringPaint=yieldMangaPreviewToPage(undefined,options);
  frame();
  page.visibilityState='hidden';
  page.dispatchEvent(new Event('visibilitychange'));
  await hiddenDuringPaint;
  assert.equal(callbacks.size,0);
  await yieldMangaPreviewToPage(undefined,options);
  assert.equal(backgroundYields,1);

  const controller=new AbortController();
  page.visibilityState='visible';
  const cancelled=yieldMangaPreviewToPage(controller.signal,options);
  controller.abort();
  await cancelled;
  assert.equal(callbacks.size,0);
});

test('progressive preview rendering yields before each frame and preserves the exact output',async()=>{
  const plan={rooms:[workshop],shots:[shot(1,view),shot(2,overhead)]};
  const events=[];
  const progressive=await renderMangaBackground3DProgressively(plan,{
    createCanvas,
    yieldToBrowser:async()=>{events.push('yield');},
    onProgress:({completed,total})=>events.push(completed+'/'+total),
  });
  assert.deepEqual(progressive,renderMangaBackground3D(plan,{createCanvas}));
  assert.deepEqual(events,['yield','1/2','yield','2/2','yield']);
  const controller=new AbortController(), drawn=[];
  const cancelled=await renderMangaBackground3DProgressively(plan,{
    createCanvas,signal:controller.signal,yieldToBrowser:async()=>{},
    onProgress:({completed})=>{drawn.push(completed);controller.abort();},
  });
  assert.deepEqual(drawn,[1]);
  assert.equal(cancelled,null);
});

test('near-uniform raster, tiny contrasting marks, and smooth planes do not count as depth',()=>{
  const width=384,height=256;
  const raster=shade=>Uint8Array.from({length:4*width*height},(_,channel)=>{
    const pixel=Math.floor(channel/4);
    return channel%4===3 ? 255 : shade(pixel%width,Math.floor(pixel/width));
  });
  const almostFlat=raster((x,y)=>x<235&&y===0?174:173);
  const tinyMark=raster((x,y)=>x>=20&&x<35&&y>=20&&y<35?75:173);
  const smooth=raster(x=>130+Math.floor(x/6));
  const box=raster((x,y)=>x>=84&&x<200&&y>=90&&y<218?204:195);
  for (const frame of [almostFlat,tinyMark,smooth]) assert.equal(hasMangaBackgroundDepth(frame,width,height),false);
  assert.equal(hasMangaBackgroundDepth(box,width,height),true);
});

test('a camera inside an approximate equipment box keeps its view and drops only that box and shadow',()=>{
  const room={id:'equipment room',anchors:[
    {name:'floor',kind:'floor',center:[0,-.1,0],size:[16,.2,16]},
    {name:'rear bench',center:[0,.75,-3],size:[2,1.5,1]},
    {name:'rear room wall',kind:'wall',center:[0,1.5,-5],size:[8,3,.2]},
  ]};
  const rack={name:'equipment rack',center:[0,1.2,0],size:[2.4,2.4,2.4]};
  const inside={room:room.id,from:[0,1,0],at:[.45,.85,-3],hfov:66,rollDeg:-15};
  const outside={...inside,from:[.7,1.8,4],at:[0,.9,0],hfov:76};
  const shots=[shot(1,inside),shot(2,outside)];
  const untouched=structuredClone(shots);
  const clear=render([room],shots);
  const withRack=render([{...room,anchors:[...room.anchors,rack]}],shots);
  assert.deepEqual(shots,untouched,'coordinates, target, lens, and roll remain unchanged');
  assert.ok(withRack,'the embedded equipment cannot suppress the stage reference');
  assert.deepEqual(withRack.panels,[1,2]);
  const pixels=(sheet,index)=>{
    const {data,width}=imageData(sheet);
    const frame=sheet.frames[index];
    return data.subarray(frame.y*width*4,(frame.y+frame.height)*width*4);
  };
  assert.deepEqual(pixels(withRack,0),pixels(clear,0),'neither rack faces nor its floor shadow occlude the embedded eye');
  const withoutWall=render([{...room,anchors:room.anchors.slice(0,2)}],shots);
  assert.notDeepEqual(pixels(withRack,0),pixels(withoutWall,0),'actual room walls still render around the eye');
  assert.notDeepEqual(pixels(withRack,1),pixels(clear,1),'the rack is still rendered from the outside camera');
});

test('frames and elongated column proxies leave the view open while an explicit wall still blocks it',()=>{
  const landmarks=[
    {name:'floor',kind:'floor',center:[0,-.1,0],size:[12,.2,12]},
    {name:'rear cabinet',center:[0,1.25,-2],size:[2,2.5,.7]},
  ];
  const camera={room:'gallery',from:[0,1.2,4],at:[0,1.2,-2],hfov:60,rollDeg:0};
  const rays=[shot(1,camera),shot(2,{...camera,from:[.65,1.2,4]})];
  const frame={name:'window frame',center:[0,1.4,1],size:[2.8,2.8,.12]};
  const column={name:'右側の支柱',center:[.8,1.4,1],size:[5.5,2.8,.15]};
  const renderWith=(...foreground)=>imageData(render([{id:camera.room,anchors:[...landmarks,...foreground]}],rays));
  const clear=renderWith();
  const open=renderWith(frame,column);
  const wall=renderWith({...frame,kind:'wall',name:'partition wall'});
  const luma=(png,x,y)=>png.data[(y*png.width+x)*4];
  assert.equal(luma(open,192,128),luma(clear,192,128),'the cabinet is visible through the opening');
  assert.notEqual(luma(wall,192,128),luma(clear,192,128),'an opaque partition still occludes the cabinet');
  assert.notDeepEqual(open.data,clear.data,'the structural edges and supports remain in the shot');
});

test('a low view across furniture sees the rear landmark through table legs and shelving',()=>{
  const room={id:'studio',anchors:[
    {name:'floor',kind:'floor',center:[0,-.1,0],size:[12,.2,12]},
    {name:'cabinet',center:[0,1.1,-2],size:[2,2.2,.6]},
  ]};
  const low={room:room.id,from:[0,.95,4],at:[0,.95,-2],hfov:48,rollDeg:0};
  const plan={rooms:[room],shots:[shot(1,low),shot(2,{...low,from:[.6,.95,4]})]};
  const draw=()=>imageData(renderMangaBackground3D(plan,{createCanvas}));
  const visible=draw();
  const luma=(png,x,y)=>png.data[(y*png.width+x)*4];
  for (const furniture of [
    {name:'作業台',center:[0,.7,1.6],size:[4,1.4,.8]},
    {name:'bookshelves',center:[0,1.1,1.6],size:[4,2.2,.65]},
  ]) {
    room.anchors.push(furniture);
    const original=structuredClone(plan);
    const preview=draw();
    assert.deepEqual(plan,original,'the room layout and camera remain intact');
    let visiblePixels = 0;
    for (let y=112; y<144; y++) for (let x=136; x<248; x++) {
      if (luma(preview,x,y)===luma(visible,x,y)) visiblePixels++;
    }
    assert.ok(visiblePixels > .6*32*112,`${furniture.name} leaves the cabinet visible through its supports (${visiblePixels} pixels)`);
    assert.notDeepEqual(preview.data,visible.data,`${furniture.name} remains visible around that line of sight`);
    room.anchors.pop();
  }
});

test('a clipped wall with one diagonal edge supplies no 3D reference for that panel',()=>{
  const room={id:'gallery',anchors:[
    {name:'cabinet',center:[-1.2,1,-3],size:[1.1,2,1]},
    {name:'partition',kind:'wall',center:[-3,1,-.1],size:[6,11,.2]},
  ]};
  const wide={room:room.id,from:[.3,1.45,-1],at:[-1.2,1,-3],hfov:68};
  const diagonal={room:room.id,from:[0,1,4],at:[0,1,0],hfov:55,rollDeg:-26,projection:'orthographic'};
  const shots=[shot(1,wide),shot(2,diagonal),shot(3,{...wide,from:[-.6,2.4,-1],rollDeg:17})];
  const sheet=render([room],shots);
  assert.ok(sheet,'other panels still share a useful room view');
  assert.deepEqual(sheet.panels,[1,3],'the lone straight boundary does not stand in for the room');
});

test('a foreground proxy concealing the room is retried at the same camera, while a close-up keeps its subject',()=>{
  const room={id:'studio',anchors:[
    {name:'floor',kind:'floor',center:[0,-.1,0],size:[12,.2,12]},
    {name:'cabinet',center:[-.5,1,-3],size:[2.1,2,.7]},
    {name:'poster',center:[.9,1.6,-4],size:[.6,.6,.15]},
  ]};
  const proxy={name:'crate',center:[-.54,1.1,3.15],size:[1.5,1.15,.35]};
  const view={room:room.id,from:[0,1.28,4],at:[-.5,1,-3],hfov:69,rollDeg:26};
  const high={...view,from:[1.7,3.6,1.2],hfov:61,rollDeg:-14};
  const close={...view,at:[-.54,1.1,3.15],hfov:93,rollDeg:-22};
  const shots=[shot(1,view),shot(2,high),shot(3,close)];
  const untouched=structuredClone(shots);
  const clear=render([room],shots);
  const withProxy=render([{...room,anchors:[...room.anchors,proxy]}],shots);
  assert.deepEqual(shots,untouched);
  assert.deepEqual(withProxy?.panels,[1,2,3]);
  const pixels=(sheet,index)=>{
    const {data,width}=imageData(sheet);
    const {y,height}=sheet.frames[index];
    return data.subarray(y*width*4,(y+height)*width*4);
  };
  assert.deepEqual(pixels(withProxy,0),pixels(clear,0),'retry exposes the intended view with the original lens and roll');
  assert.deepEqual(pixels(withProxy,1),pixels(clear,1),'the other shot was already clear');
  assert.ok(withProxy.panels.includes(3),'a deliberate close-up of the foreground object still supplies a reference');
  if (clear.panels.includes(3)) {
    assert.notDeepEqual(pixels(withProxy,2),pixels(clear,2),'the object of the close-up must remain visible');
  }
});
