export async function prepareLayeredPsd(file, {onProgress, signal, format = 'psd', plan}) {
  signal.throwIfAborted();
  const worker = new Worker(new URL('../workers/manga-psd-worker.js', import.meta.url), {type: 'module', name: 'manga-layered-psd'});
  let abort;
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(new DOMException(format.toUpperCase() + '保存を中断しました。', 'AbortError'));
      signal.addEventListener('abort', abort, {once: true});
      worker.onerror = event => reject(Error(event.message || format.toUpperCase() + 'の変換処理を開始できませんでした。'));
      worker.onmessage = ({data}) => {
        if (data.error) reject(Error(data.error));
        else if (data.result) resolve(data.result);
        else if (data.phase) onProgress?.(data.phase);
      };
      const wasmUrl = new URL(import.meta.env.BASE_URL + 'svg-export/runtime/svg-render.wasm', document.baseURI).href;
      worker.postMessage({file, wasmUrl, format, plan});
    });
  } finally {
    signal.removeEventListener('abort', abort);
    worker.terminate();
  }
}
