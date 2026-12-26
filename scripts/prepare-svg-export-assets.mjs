import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const project=fileURLToPath(new URL('../',import.meta.url));
const runtime=join(project,'public','svg-export','runtime');
const npmFiles={
 '@resvg/resvg-wasm/index.mjs':'svg-render.mjs',
 '@resvg/resvg-wasm/index_bg.wasm':'svg-render.wasm',
 'onnxruntime-web/dist/ort.wasm.bundle.min.mjs':'ort.mjs',
 'onnxruntime-web/dist/ort-wasm-simd-threaded.mjs':'ort-wasm-simd-threaded.mjs',
 'onnxruntime-web/dist/ort-wasm-simd-threaded.wasm':'ort-wasm-simd-threaded.wasm',
 'vtracer-wasm/vtracer.js':'color-trace.mjs',
 'vtracer-wasm/vtracer.wasm':'color-trace.wasm',
 'tesseract-wasm/dist/lib.js':'tesseract.mjs',
 'tesseract-wasm/dist/tesseract-core.wasm':'tesseract-core.wasm',
 'tesseract-wasm/dist/tesseract-core-fallback.wasm':'tesseract-core-fallback.wasm'
};
const models=[
 {file:'lama-512.onnx',sha256:'cab19978adc306622fe37ef60d4a52103b99c98141d499c2a2366a7ed1255dbe',url:'https://huggingface.co/g-ronimo/lama/resolve/386a67cedf9b8bb4fe76798c10c8d77abc0a5cc8/lama_512_int8.onnx'},
 {file:'jpn_vert.traineddata',sha256:'bf1e2640954691797e2dc14f38533e601b59ee37958698ae0f0b81dc6f09c71b',url:'https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/87416418657359cb625c412a48b6e1d6d41c29bd/jpn_vert.traineddata'},
 {file:'jpn.traineddata',sha256:'1f5de9236d2e85f5fdf4b3c500f2d4926f8d9449f28f5394472d9e8d83b91b4d',url:'https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/87416418657359cb625c412a48b6e1d6d41c29bd/jpn.traineddata'},
 {file:'animeface.xml',sha256:'9376d30ac38db6bda2a68b88b3b76bbd7e6aa33af47f7f5c76bc88ca75f1ce30',url:'https://raw.githubusercontent.com/nagadomi/lbpcascade_animeface/4433ab1ae1166ea75acfe99eb0f18709dac329a0/lbpcascade_animeface.xml'}
];

async function digest(file){
 const hash=createHash('sha256');
 try{for await(const chunk of createReadStream(file))hash.update(chunk);}
 catch(error){if(error.code==='ENOENT')return null;throw error;}
 return hash.digest('hex');
}

async function stageModel({file,sha256,url}){
 const target=join(runtime,file);
 if(await digest(target)===sha256)return;
 const temporary=join(dirname(target),'.'+file+'.'+randomUUID()+'.part');
 try{
   const response=await fetch(url,{signal:AbortSignal.timeout(240000)});
   if(!response.ok || !response.body)throw Error('HTTP '+response.status+' while preparing '+file);
   await pipeline(Readable.fromWeb(response.body),createWriteStream(temporary,{flags:'wx'}));
   if(await digest(temporary)!==sha256)throw Error('Unexpected SHA-256 for '+file);
   await rename(temporary,target);
 }finally{await rm(temporary,{force:true});}
}

await mkdir(runtime,{recursive:true});
await Promise.all(Object.entries(npmFiles).map(([source,dest])=>copyFile(join(project,'node_modules',source),join(runtime,dest))));
await Promise.all(models.map(stageModel));

// The upstream OpenCV file is pinned above. Workers lack DOMParser, so convert
// this fixed stump-cascade format to numeric arrays once, during the build.
const xml = await readFile(join(runtime,'animeface.xml'),'utf8');
const numbers = text => text.trim().split(/\s+/).map(Number);
const features = [...xml.matchAll(/<rect>([\s\S]*?)<\/rect>/g)].map(match => numbers(match[1]));
const stages = [...xml.matchAll(/<stageThreshold>([^<]+)<\/stageThreshold>\s*<weakClassifiers>([\s\S]*?)<\/weakClassifiers>/g)].map(match => {
  const classifiers = [...match[2].matchAll(/<internalNodes>([\s\S]*?)<\/internalNodes>\s*<leafValues>([\s\S]*?)<\/leafValues>/g)].map(stump => {
    const [left,right,feature,...categories] = numbers(stump[1]);
    if (left !== 0 || right !== -1 || !features[feature] || categories.length !== 8) throw Error('Unsupported face model stump');
    return [feature,...numbers(stump[2]),...categories];
  });
  return {threshold: Number(match[1]), classifiers};
});
if (stages.length !== 20 || !features.length || stages.some(s => !s.classifiers.length)) throw Error('Incomplete face model');
await writeFile(join(runtime,'animeface.json'),JSON.stringify({features,stages}));
