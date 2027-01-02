import React from 'react';
import { Download } from 'lucide-react';
import { prepareLayeredSvg, requestLayeredDownload } from '../lib/layered-svg-save.js';
import { prepareLayeredPsd } from '../lib/layered-psd-save.js';
import { createGeneratedImageNames, prepareGeneratedImageProductionMetadata } from '../lib/generated-image-save.js';
import { attachProductionMetadataToSvg, removeMetadataFromLayeredSvg } from '../lib/layered-production-metadata.js';
import { getScenarioPanelBlocks } from '../lib/scenario-validation.js';
import { extractDialogueOnly } from '../lib/panel-utils.js';
import { readBubbleTextValues } from '../lib/bubble-text.js';
import { selectGenerationMetadataContext } from '../lib/generation-history.js';
import { editBalloonBackground } from '../lib/svg-background-edit.js';
import { beginApiWork, getApiWorkSignal } from '../lib/api-work-cancellation.js';
import { getDiagnosticContext, endDiagnosticRun } from '../lib/diagnostics.js';
import { resolveOpenAIImageOption } from '../lib/openai-image-settings.js';
import { getLocalLayeredOutput } from '../lib/local-layered-output.js';
import {addPreciseInk} from '../lib/precise-ink.js';
import {layeredDialogueCandidates} from '../lib/print-plan.js';

const layers = '絵のラスター＋絵のベクター＋フキダシのベクター';
const idle = { kind: 'idle', elapsed: 0 };
function savedDialogue(item,castList) {
  const metadata=selectGenerationMetadataContext(item);
  if(!metadata)return [];
  const scenario=metadata.scenario||'';
  const panels=getScenarioPanelBlocks(scenario);
  const fromScript=panels.flatMap(panel=>extractDialogueOnly(panel.text,castList||'',{asEntries:true}));
  return layeredDialogueCandidates(fromScript, readBubbleTextValues(metadata.finalPrompt||''));
}
function releaseDownloads(downloads) {
  // A browser may still be reading the Blob after accepting the download.
  for (const {url} of Object.values(downloads)) setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export default function LayeredSvgSaveButton({
  plan, source, historyItem, castList, provider, quality, busy, appVersion, embedProduction = true,
  beginImageSave = () => new AbortController(), finishImageSave = () => {},
}) {
  const active = React.useRef(null);
  const cache = React.useRef(null);
  const resetTimer = React.useRef(null);
  const expected = React.useMemo(() => savedDialogue(historyItem, castList), [historyItem, castList]);
  const signature = JSON.stringify(expected);
  const identity = React.useMemo(() => ({source, provider, quality,signature}), [source, provider, quality,signature]);
  const outputIdentity = React.useMemo(() => ({historyItem, signature, appVersion, embedProduction, plan}),
    [historyItem, signature, appVersion, embedProduction, plan]);
  const helpId = React.useId();
  const [report, setReport] = React.useState(null);
  const [ready, setReady] = React.useState(null);
  const status = report?.identity === identity && report.outputIdentity === outputIdentity ? report : idle;
  const downloads = ready?.identity === identity && ready.outputIdentity === outputIdentity ? ready.downloads : {};
  const psd = downloads.psd;
  const separation = Object.values(downloads).find(item => item.separation)?.separation;
  const running = status.kind === 'working';
  const localOutput = getLocalLayeredOutput();
  const outputKey = (embedProduction ? 'tagged:' : 'plain:') + (historyItem?.id ?? source)+signature+JSON.stringify(plan??null);

  React.useEffect(() => () => {
    const session = active.current;
    active.current = null;
    session?.abort();
    clearTimeout(resetTimer.current);
    if (cache.current) releaseDownloads(cache.current.downloads);
    cache.current = null;
  }, [identity]);

  const save = async event => {
    const format = event.currentTarget.dataset.format;
    if (!source || active.current || busy || (format === 'clip' && !localOutput)) return;
    const needsInk = Boolean(localOutput) && (format === 'svg' || format === 'psd');
    const session = beginImageSave(format);
    if (!session) return;
    active.current = session;
    clearTimeout(resetTimer.current);
    cache.current ??= {downloads: {}};
    const page = cache.current;
    const start = event.timeStamp;
    const elapsed = () => Math.max(0, Math.floor((performance.now() - start) / 1000));
    const show = value => {
      if (active.current === session) setReport({identity, outputIdentity, format, elapsed: elapsed(), ...value});
    };
    const onProgress = phase => {
      if (!session.signal.aborted) show({kind: 'working', phase});
    };
    const retained = localOutput?.retained(format, outputKey);
    onProgress(retained ? '保存先を確認中' : '画像変換中');
    const timer = setInterval(() => setReport(previous =>
      previous?.identity === identity && previous.kind === 'working' && previous.elapsed !== elapsed()
        ? {...previous, elapsed: elapsed()} : previous), 250);
    let run, signal;
    try {
      const saved = selectGenerationMetadataContext(historyItem);
      beginApiWork('layered_' + format + '_export', {
        scenarioLength: saved?.scenario?.length ?? 0, promptLength: saved?.finalPrompt?.length ?? 0,
        failureContext: {scenario: saved?.scenario ?? '', finalPrompt: saved?.finalPrompt ?? ''},
      });
      run = getDiagnosticContext();
      signal = getApiWorkSignal(session.signal);
      if (format === 'clip') {
        onProgress('CLIPの実行環境を確認中');
        await localOutput.ensureClipReady(signal);
      }
      // A CLIP-first save uses the native converter directly. A later SVG/PSD
      // in the same session must include the hidden outline even after a metadata change.
      if (!retained && (!page.file || page.outputIdentity !== outputIdentity ||
          (needsInk && !page.fileHasInk))) {
        const metadata = embedProduction && await prepareGeneratedImageProductionMetadata({...historyItem, img: source}, appVersion, signal);
        const workerName = import.meta.env.PROD ? 'manga-svg-worker.js' : 'manga-svg-worker.mjs';
        const workerUrl = new URL(import.meta.env.BASE_URL + 'svg-export/' + workerName, document.baseURI);
        if (!page.rawFile) {
          const prepared = await prepareLayeredSvg({
          source, expected, workerUrl, signal, onProgress,
          editBackground: async input => {
            if (!page.edit) {
              const edit = await editBalloonBackground(input, {provider, quality, signal});
              signal.throwIfAborted();
              page.edit = edit;
            }
            return page.edit;
          },
          });
          page.rawFile = prepared.file;
          page.separation = prepared.separation;
        }
        signal.throwIfAborted();
        let raw=page.rawFile;
        if (needsInk) {
          if(!page.precise) {
            onProgress('高精細ペン線を抽出中');
            const payload=await prepareLayeredPsd(raw,{signal,onProgress,format:'clip'});
            const ink=await localOutput.print('ink',payload.file??payload,signal);
            page.precise=await addPreciseInk(raw,ink);
          }
          raw=page.precise;
        }
        const taggedFile = metadata ? await attachProductionMetadataToSvg(raw, metadata)
          : await removeMetadataFromLayeredSvg(raw);
        signal.throwIfAborted();
        releaseDownloads(page.downloads);
        page.downloads = {};
        page.file = taggedFile;
        page.fileHasInk = needsInk;
        page.outputIdentity = outputIdentity;
        page.psd = null;
        page.clip = null;
      }
      if (!retained && format === 'psd' && !page.psd) {
        onProgress('PSD変換中');
        page.psd = await prepareLayeredPsd(page.file, {signal, onProgress, plan});
      }
      if (!retained && format === 'clip' && !page.downloads.clip) {
        onProgress('フキダシのレイヤーを用意中');
        const layers = await prepareLayeredPsd(page.file, {signal, onProgress, format, plan});
        onProgress('CLIPにペン線とフキダシを格納中');
        page.clip = await localOutput.convertClip(layers, signal);
      }
      signal.throwIfAborted();
      if (retained && page.downloads[format]?.file !== retained.file) {
        if (page.downloads[format]) releaseDownloads({[format]: page.downloads[format]});
        page.downloads[format] = {...retained, url: URL.createObjectURL(retained.file)};
      } else if (!page.downloads[format]) {
        const file = plan && format==='svg' ? (await prepareLayeredPsd(page.file,{signal,onProgress,format,plan})).file
          : {psd: page.psd?.file, clip: page.clip, svg: page.file}[format];
        const filename = createGeneratedImageNames({...historyItem, img: source}).filename.replace(/\.png$/i, '.' + format);
        page.downloads[format] = {
          file, url: URL.createObjectURL(file), filename, embedProduction, separation: page.separation,
          ...(format === 'psd' && {balloonCount: page.psd.balloonCount, editableTextCount: page.psd.editableTextCount}),
        };
      }
      const item = page.downloads[format];
      if (active.current === session) setReady({identity, outputIdentity, downloads: {...page.downloads}});
      const receipt = localOutput && await localOutput.save(format, outputKey, item, signal, onProgress);
      if (receipt) {
        item.savedFilename = receipt.filename;
      } else {
        signal.throwIfAborted();
        requestLayeredDownload(item);
      }
      endDiagnosticRun(run, receipt ? 'completed' : 'download_requested');
      show({kind: 'complete', localSaved: Boolean(receipt)});
      resetTimer.current = setTimeout(() => setReport({identity, kind: 'idle'}), 3000);
    } catch (error) {
      if (error.code === 'LOCAL_EXPORT_UNCONFIRMED') {
        if (run) endDiagnosticRun(run, 'failed', error);
        show({kind: 'unconfirmed', message: error.message});
      } else if (signal?.aborted || session.signal.aborted || error.name === 'AbortError') {
        if (run) endDiagnosticRun(run, 'cancelled');
        show({kind: 'cancelled'});
      } else {
        const rejected = error.code === 'SVG_EDIT_REJECTED';
        if (rejected) {
          page.edit = null;
          error.diagnosticContext = {stage: 'layered_background_validation', validationError: error.message};
        }
        if (run) endDiagnosticRun(run, 'failed', error);
        show({kind: 'error', regenerate: rejected, message: error.message || '変換に失敗しました。'});
      }
    } finally {
      clearInterval(timer);
      if (active.current === session) active.current = null;
      finishImageSave(session);
    }
  };

  return <>
    {['svg', 'psd', 'clip'].map(format => {
    const current = status.format === format ? status : idle;
    const type = format.toUpperCase();
    const working = current.kind === 'working';
    const complete = current.kind === 'complete';
    return <button type="button" key={format} onClick={save} disabled={plan===false || !source || running || busy || (format === 'clip' && !localOutput)}
      aria-busy={working} aria-describedby={helpId} className="manga-layered-svg-save" data-format={format} data-state={current.kind}>
      <Download size={15} aria-hidden="true" />
      <span>{format==='clip'&&!localOutput ? 'CLIPを保存（Windows版専用）' : <>{type}を保存（{format === 'clip' ? '絵のラスター＋編集用ベクター線＋フキダシ分離' : layers}／API料金あり）
        {embedProduction ? '（制作情報埋込済）' : '（制作情報埋込無し）'}</>}</span>
      {working && <strong className="manga-svg-elapsed">{current.phase}・合計{current.elapsed}秒経過</strong>}
      {complete && <strong className="manga-svg-elapsed">{current.localSaved ? 'ダウンロードフォルダーに保存完了' : '変換完了・ダウンロードを要求しました'}（合計{current.elapsed}秒）</strong>}
    </button>;
  })}<div id={helpId} className="mt-1 text-xs text-slate-300">
    {!localOutput && <div className="clip-platform-note">
      <strong>この画面ではCLIPを直接保存できません。</strong>
      <p>CLIPの変換にはWindows版の起動が必要です。Windows版のフォルダーで「start_app.bat」を開いてください。</p>
      <p>今の原稿を使うには、上の「PSDを保存」でダウンロードし、クリスタで開いて「ファイル」→「別名で保存」から「CLIP STUDIO FORMAT（.clip）」を選びます。Windows版の直接保存とはレイヤーの種類が異なります。</p>
    </div>}
    {status.kind === 'error' && <p role="alert">{status.format.toUpperCase()}の保存を完了できませんでした。{status.message}
      {status.regenerate && ' 次に保存を押すと、背景を再生成します（API料金あり）。'}</p>}
    {status.kind === 'unconfirmed' && <p role="alert">{status.format.toUpperCase()}の{status.message}</p>}
    {status.kind === 'cancelled' && <p role="status">{status.format.toUpperCase()}の保存を中止しました。</p>}
    {Object.entries(downloads).map(([format, item]) => {
      if (running) return null;
      if (localOutput?.pending(format, outputKey)) {
        return status.kind === 'unconfirmed' && status.format === format ? null
          : <p key={format} role="status">{format.toUpperCase()}の保存結果は未確認です。同じ保存ボタンで結果を確認できます。</p>;
      }
      return <p key={format}>
        <a href={item.url} download={item.filename} className="manga-save-download"
          onClick={event => { if (active.current || localOutput?.pending(format, outputKey)) event.preventDefault(); }}>
          {format.toUpperCase()}を再ダウンロード（追加料金なし）</a>
        {' '}{item.savedFilename || item.filename}
      </p>;
    })}
    {separation && <details className="manga-psd-open-help">
      <summary>分解した層と再合成の検査結果（{separation.layers.length}層）</summary>
      <p>{separation.layers.join('、')}</p>
      <p>フキダシを外した絵の{separation.pixels.toLocaleString('ja-JP')}画素のうち、再合成後のRGB差が8階調を超えたのは{separation.changed}画素です。色が一致しても線や影の分類は推定です。</p>
      {plan?<p>各コマのフォルダを開くと、抽出できた線や色などを個別に表示できます。全体を切り替えるにはフォルダの目の印を使います。</p>:<p>原寸の絵を隠し、SVG・PSDでは「絵の分解（原寸）」を、CLIPでは「分解｜」の各層を表示します。「影の境界線」は任意のガイドです。</p>}
    </details>}
    {Object.values(downloads).some(item => !item.savedFilename) && <p>ブラウザー経由の保存先はダウンロード設定で確認できます。</p>}
    {psd && <p>PSDの編集用台詞は{psd.balloonCount}個中{psd.editableTextCount}個です。
      {psd.balloonCount > psd.editableTextCount && '未照合の' + (psd.balloonCount - psd.editableTextCount) + '個は印刷字形で保存しました。'}</p>}
    <details className="manga-export-help">
      <summary>SVG・PSD・CLIPの保存と開き方</summary>
      <p>線の太さの推定とSVG・PSD・CLIPへの変換は端末内で行います（API不要）。
      フキダシの裏を新しく描き足すときだけ、{provider === 'openai' ? resolveOpenAIImageOption(quality).label : 'Gemini'}の画像編集APIを使います（有料）。
      背景に生じた透明な欠けや新しい顔を端末内で補完し、結果を検査します。同じ原稿・設定では、SVG・PSD・CLIPが復元画像を共用します。</p>
      <section className="manga-psd-open-help" aria-label="CLIP STUDIO PAINTでCLIPを開くとき">
        <p><strong>CLIP STUDIO PAINTでCLIPを開くとき</strong></p>
        <ul>
          {plan?.hideDialogue?<li>分離した台詞は非表示です。元の字形か編集用文字のどちらかを表示してください。絵に残った文字はそのままです。</li>:
            <li>フキダシの形と台詞は別レイヤーです。台本などと照合できた台詞は「元の字形（ベクター）」を表示し、「編集用文字」を隠して保存します。</li>}
          <li>打ち替えるときは、同じ番号の元の字形を隠して編集用文字を表示し、テキストツールで直します。照合できなかった文字は原画の字形を使います。</li>
          {plan?<li>ページ全体のペン線を編集するときは、各コマと共通フォルダの絵を隠し、「編集用の下絵」と「編集用のペン線」を表示します。</li>:
            <li>線を編集するには「絵（フキダシなし・原寸）」を隠し、「編集用の下絵」と「編集用のペン線」を表示します。</li>}
        </ul>
        {!localOutput && <p>CLIP保存はWindows版を start_app.bat から起動すると利用できます。</p>}
      </section>
      <section className="manga-psd-open-help" aria-label="PhotoshopでPSDを開くとき">
        <p><strong>Photoshopで「これらのレイヤーを更新しますか？」と聞かれたら</strong></p>
        <ul>
          <li><strong>「いいえ」</strong>　完成した漫画を読む・そのままの見た目で印刷する場合。</li>
          <li><strong>「更新」</strong>　台詞を書き替える・文字をベクターで出力する場合。更新後に縦書きの改行と句読点の位置を確認してください。</li>
        </ul>
      </section>
    </details>
  </div></>;
}
