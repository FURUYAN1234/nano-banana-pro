import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { decode,encode } from 'fast-png';
import { parseGlbReference, prepareGlbReference } from '../src/lib/glb-reference.js';

function fixture(edit=()=>{}) {
  const data={
    asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],
    nodes:[{mesh:0,translation:[1,0,0]}],materials:[{pbrMetallicRoughness:{baseColorFactor:[.8,.03,.02,1]}}],
    meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],
    buffers:[{byteLength:44}],
    bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6}],
    accessors:[
      {componentType:5126,count:3,type:'VEC3',bufferView:0},
      {componentType:5123,count:3,type:'SCALAR',bufferView:1},
    ],
  };
  const bin=Buffer.alloc(44);
  [-1,0,0,1,0,0,0,2,0].forEach((value,i)=>bin.writeFloatLE(value,4*i));
  [0,1,2].forEach((value,i)=>bin.writeUInt16LE(value,36+2*i));
  edit(data,bin);
  const source=JSON.stringify(data);
  const json=Buffer.from(source+' '.repeat((4-Buffer.byteLength(source)%4)%4));
  const header=Buffer.alloc(20), binHeader=Buffer.alloc(8);
  header.write('glTF',0);
  header.writeUInt32LE(2,4);
  header.writeUInt32LE(28+json.length+bin.length,8);
  header.writeUInt32LE(json.length,12);
  header.write('JSON',16);
  binHeader.writeUInt32LE(bin.length,0);
  binHeader.write('BIN',4);
  return Uint8Array.from(Buffer.concat([header,json,binHeader,bin])).buffer;
}

test('GLB intake renders an anonymous 3:2 PNG preserving authored geometry and material color', async t=>{
  const bytes=fixture();
  const model=parseGlbReference(bytes);
  assert.deepEqual(model.triangles[0].points.map(point=>point.toArray()),[[0,0,0],[2,0,0],[1,2,0]]);
  const originalDocument=Object.getOwnPropertyDescriptor(globalThis,'document');
  t.after(()=>{
    if(originalDocument) Object.defineProperty(globalThis,'document',originalDocument);
    else delete globalThis.document;
  });
  globalThis.document={createElement:()=>{
    const canvas={};
    let frame;
    canvas.getContext=()=>({
      createImageData:(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)}),
      putImageData:input=>{frame=input;},
    });
    canvas.toDataURL=()=>`data:image/png;base64,${Buffer.from(encode(frame)).toString('base64')}`;
    return canvas;
  }};
  const dataUrl=await prepareGlbReference({name:'original-filename.glb',size:bytes.byteLength,arrayBuffer:async()=>bytes});
  const image=decode(Buffer.from(dataUrl.split(',')[1],'base64'),{checkCrc:true});
  assert.deepEqual([image.width,image.height,image.channels],[384,256,4]);
  assert.deepEqual(image.text,{});
  assert.ok(image.data.some((red,i)=>i%4===0 && red>image.data[i+1]*1.6 && red>image.data[i+2]*1.6));
  assert.ok(image.data.every((red,i)=>i%4!==0 || i>=image.width*4 || red===image.data[i+1]),'fit leaves a clear top margin');
});

test('GLB intake rejects unsafe or unsupported data before rasterization', async()=>{
  assert.throws(()=>parseGlbReference(fixture(data=>{data.buffers[0].uri='https://invalid.example/mesh.bin';})),/URI/);
  assert.throws(()=>parseGlbReference(fixture(data=>{data.extras={script:'unsupported'};})),/スクリプト/);
  assert.throws(()=>parseGlbReference(fixture(data=>{data.images=[{bufferView:0,mimeType:'image/png'}];})),/テクスチャ/);
  assert.throws(()=>parseGlbReference(fixture(data=>{data.nodes[0].children=[0];})),/シーングラフ/);
  assert.throws(()=>parseGlbReference(fixture(data=>{data.accessors[0].count=90_001;})),/不正/);
  assert.throws(()=>parseGlbReference(fixture((_data,bin)=>bin.writeUInt16LE(3,40))),/不正/);
  assert.throws(()=>parseGlbReference(fixture().slice(0,-1)),/不正/);
  await assert.rejects(prepareGlbReference({size:20*1024*1024+1,arrayBuffer:()=>assert.fail('oversized file was read')}),/20 MiB/);
});

test('the existing STEP1 selection input sends GLB, image and JSON through the shared intake without a dialog',()=>{
  const panel=readFileSync(new URL('../src/components/Step1Panel.jsx',import.meta.url),'utf8');
  assert.match(panel,/materialInputRef\}[^\n]*accept="image\/\*,\.json,\.glb"[^\n]*onChange=\{handleFileChange\}/);
  const source=panel.slice(panel.indexOf('const handleFileChange = '),panel.indexOf('  return (\r\n    <section') >= 0
    ? panel.indexOf('  return (\r\n    <section') : panel.indexOf('  return (\n    <section'));
  const called=[];
  const onChange=vm.runInNewContext(source+'\nhandleFileChange;',{
    apiKey:true,processFiles:files=>called.push(...files),
  });
  const files=[{name:'scene.glb'},{name:'cast.png'},{name:'style.json'}];
  const target={files,value:'fixture'};
  onChange({target});
  assert.deepEqual(called,files);
  assert.equal(target.value,'');
});

test('an operating-system drop snapshots the complete mixed FileList before async GLB processing', async () => {
  const panel=readFileSync(new URL('../src/components/Step1Panel.jsx',import.meta.url),'utf8');
  const source=panel.match(/onDrop=\{(\(e\) => \{[\s\S]*?\n\s*\})\}\r?\n\s*aria-label/)[1];
  let pending, firstRead;
  const files=[{name:'room.glb'},{name:'desk.glb'},{name:'cast.png'},{name:'style.json'}];
  const transientList={...files,length:files.length};
  const onDrop=vm.runInNewContext(source,{
    apiKey:true,isAnalyzing:false,setIsDragging:()=>{},
    processFiles:received=>{firstRead=received[0];pending=Promise.resolve().then(()=>Array.from(received));},
  });
  onDrop({dataTransfer:{files:transientList},preventDefault:()=>{}});
  transientList.length=0;
  assert.equal(firstRead,files[0]);
  assert.deepEqual(await pending,files);
});
