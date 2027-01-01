async function verifyPreview(result, signal, workerUrl) {
  signal?.throwIfAborted();
  const verifierName = workerUrl.pathname.endsWith('.js') ? './verify-render.js' : './verify-render.mjs';
  const verifier = new Worker(new URL(verifierName, workerUrl), {type: 'module', name: 'manga-svg-readback'});
  let stop;
  try {
    await new Promise((resolve, reject) => {
      stop = () => reject(new DOMException('検査を中断しました。', 'AbortError'));
      signal?.addEventListener('abort', stop, {once: true});
      verifier.onerror = event => reject(new Error(event.message || 'SVGの検査を開始できませんでした。'));
      verifier.onmessage = ({data}) => data.verified ? resolve() : reject(new Error(data.error));
      verifier.postMessage(result);
    });
  } finally {
    signal?.removeEventListener('abort', stop);
    verifier.terminate();
  }
}
export async function prepareLayeredSvg({source,expected=[],onProgress,signal,workerUrl,editBackground}){
  signal?.throwIfAborted();
  let input=source;
  if(!(source instanceof Blob)){
    const response=await fetch(source,{signal,credentials:'same-origin'});
    if(!response.ok)throw Error('表示中の原稿を取得できませんでした。');
    input=await response.blob();
  }
  const worker=new Worker(workerUrl,{type:'module',name:'manga-layered-svg'});
  try{
    const result=await new Promise((resolve,reject)=>{
      const stop=()=>reject(new DOMException('変換を中断しました。','AbortError'));
      const finish=(fn,value)=>{signal?.removeEventListener('abort',stop);fn(value);};
      signal?.addEventListener('abort',stop,{once:true});
      worker.onerror=e=>finish(reject,Error(e.message||'SVG変換の処理を起動できませんでした。'));
      worker.onmessage=async ({data})=>{
        if(data.error)finish(reject,Object.assign(new Error(data.error),{code:data.code}));
        else if(data.result)finish(resolve,data.result);
        else if(data.requestEdit && data.port){
          try{
            signal?.throwIfAborted();
            const edit=await editBackground(data.requestEdit);
            signal?.throwIfAborted();
            data.port.postMessage({edit});
          }catch(error){
            if(!signal?.aborted)data.port.postMessage({error:error.message||String(error)});
          }
          finally{data.port.close();}
        }
        else if(data.phase)onProgress?.(data.phase);
      };
      if(signal?.aborted)stop();
      else worker.postMessage({input,expected});
    });
    worker.terminate();
    onProgress?.('変換後検査中');
    await verifyPreview(result,signal,workerUrl);
    return result;
  }finally{worker.terminate();}
}
export function requestLayeredDownload({url, filename}) {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  try { link.click(); } finally { link.remove(); }
}
