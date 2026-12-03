import React from 'react';
import { SYSTEM_VERSION } from '../lib/constants';
import { prepareGeneratedImageSave, requestGeneratedPng } from '../lib/generated-image-save.js';

function DownloadSettingsAddress({ address, label, buttonText = 'コピー', onCopy }) {
  return <div className="save-settings-address">
    <code>{address}</code>
    <button type="button" aria-label={label} onClick={() => onCopy(address)}>{buttonText}</button>
  </div>;
}

function ChromeDownloadSettings() {
  const [notice, setNotice] = React.useState('');
  const location = globalThis.location;
  const origin = ['http:', 'https:'].includes(location?.protocol) ? location.origin : '';

  async function copyAddress(address) {
    try {
      await navigator.clipboard.writeText(address);
      setNotice(`コピーしました。 ${address}`);
    } catch {
      setNotice(`コピーできませんでした。表示されたアドレスを選択してコピーしてください。 ${address}`);
    }
  }

  return <section className="save-chrome-settings">
    <h4>Web版の自動ダウンロード設定（Chrome）</h4>
    <p>設定のアドレスをコピーし、Chromeのアドレス欄（Ctrl＋L）へ貼り付けて開きます。</p>
    <ol>
      <li>
        <strong>保存先の確認をオフにする</strong>
        <DownloadSettingsAddress address="chrome://settings/downloads" label="ダウンロード設定のアドレスをコピー" onCopy={copyAddress} />
        <p>「ダウンロード前に各ファイルの保存場所を確認する」をオフにします。保存先フォルダーもここで確認できます。この設定は使用中のChromeプロファイル全体に適用されます。</p>
      </li>
      <li>
        <strong>このアプリの自動ダウンロードを許可する</strong>
        <DownloadSettingsAddress address="chrome://settings/content/automaticDownloads" label="自動ダウンロードの許可設定のアドレスをコピー" onCopy={copyAddress} />
        <p>「自動ダウンロードを許可するサイト」に、開いているアプリのサイトを追加します。ローカルで使うときはポート番号まで含めます。</p>
        {origin && <DownloadSettingsAddress address={origin} label="使用中のサイトをコピー" buttonText="使用中のサイトをコピー" onCopy={copyAddress} />}
      </li>
    </ol>
    {notice && <p className="save-copy-notice" role="status">{notice}</p>}
  </section>;
}

export default function AutoSaveGuide({ onTestComplete } = {}) {
  const [testing, setTesting] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [receipt, setReceipt] = React.useState('');
  const runRef = React.useRef(0);
  React.useEffect(() => () => { runRef.current += 1; }, []);

  async function testSave() {
    const run = ++runRef.current;
    const isCurrent = () => run === runRef.current;
    setTesting(true);
    setReceipt('');
    setMessage('テストPNGを準備しています…');
    onTestComplete?.(false);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 560;
      canvas.height = 120;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('テストPNGを作成できませんでした。');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#000';
      ctx.font = '20px sans-serif';
      ctx.fillText('Super FURU AI 4-koma System', 16, 46);
      ctx.fillText('PNG 保存テスト', 16, 82);
      const saved = await prepareGeneratedImageSave({
        id: Date.now(), img: canvas.toDataURL('image/png'), modelId: 'save_test_no_api',
        metadataContext: { provider: 'unknown', scenario: 'Topic: 保存テスト', finalPrompt: 'PNG保存テスト', settings: { test_only: true } },
      }, SYSTEM_VERSION);
      let localName;
      await requestGeneratedPng(saved, { isCurrent, onSaved: result => { localName = result.filename; } });
      if (isCurrent()) {
        setMessage(localName
          ? `Windowsのダウンロードフォルダーで「${localName}」を確認しました。`
          : `「${saved.filename}」のダウンロードを要求しました。ブラウザーのダウンロード一覧か保存先で、このファイルを確認してください。`);
        setReceipt(localName || saved.filename);
      }
    } catch (error) {
      if (isCurrent()) setMessage(error.message || 'PNGのダウンロードを開始できませんでした。');
    } finally {
      if (isCurrent()) setTesting(false);
    }
  }

  return <div className="auto-save-guide">
    <p>生成が終わると、制作情報付きのPNGを1枚保存します。Windows版をランチャーから開いた場合はダウンロードフォルダーへ保存し、内容を確認します。Web版ではブラウザーのダウンロード先に保存します。</p>
    <ChromeDownloadSettings />
    <p>ダウンロードが見つからないときは、生成画像の下の「PNGを保存（制作情報埋込済）」で保存先を選べます。</p>
    <p className="save-setup-reminder">無料テストでPNGの保存先を確認してください。</p>
    <button type="button" className="save-guide-button" disabled={testing} onClick={testSave}>{testing ? '準備中…' : 'PNGの自動保存をテスト（無料・API不使用）'}</button>
    {message && <p className="save-test-result" role="status" aria-live="polite">{message}</p>}
    {receipt && <button type="button" className="save-guide-button" onClick={() => {
      setMessage(`確認済み：${receipt}`);
      setReceipt('');
      onTestComplete?.(true);
    }}>保存先にテストPNGがあることを確認した</button>}
  </div>;
}

export function AutoSaveStartDialog({ mode, onConfirm, onCancel }) {
  const dialogRef = React.useRef(null);
  const [testCompleted, setTestCompleted] = React.useState(false);
  React.useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const close = () => {
    if (mode === 'settings' && testCompleted) onConfirm();
    else onCancel();
  };
  return <dialog ref={dialogRef} className="save-start-dialog" aria-labelledby="save-start-title" onCancel={onCancel}>
    <h3 id="save-start-title">{mode === 'settings'
      ? <>自動保存の設定・動作確認<span className="save-start-required-note">（初回確認必須）</span></>
      : `${mode === 'endless' ? '連続ループ生成' : '全自動モード'}を始める前に`}</h3>
    <AutoSaveGuide onTestComplete={setTestCompleted} />
    <p>{mode === 'settings'
      ? 'テストPNGが届いたら「保存先にテストPNGがあることを確認した」を押して、画面を閉じます。'
      : 'テストPNGが届いたら「保存先にテストPNGがあることを確認した」を押すと、モードをONにできます。'}</p>
    <p>確認済みの間は設定ボタンを隠し、全自動・連続ループの開始確認を省略します。リロードすると再確認が必要です。</p>
    {mode !== 'settings' && <>
      <p>API料金が発生します。連続モードでは停止するまで生成を繰り返します。</p>
      <button type="button" className="save-guide-button" disabled={!testCompleted} onClick={() => { if (testCompleted) onConfirm(); }}>設定済み・{mode === 'endless' ? '連続モードをONにする' : '全自動モードをONにする'}</button>
    </>}
    <button type="button" className="save-guide-button" onClick={close}>{mode === 'settings' ? '閉じる' : 'キャンセル'}</button>
  </dialog>;
}

export function AutoSaveSettingsButton({ autoSaveVerified = false, onVerified } = {}) {
  const [open, setOpen] = React.useState(false);
  if (autoSaveVerified) return null;
  return <>
    <button type="button" className="save-guide-button save-guide-required" onClick={() => setOpen(true)}>自動保存の設定・動作確認（初回確認必須）</button>
    {open && <AutoSaveStartDialog mode="settings" onCancel={() => setOpen(false)} onConfirm={() => {
      onVerified?.();
      setOpen(false);
    }} />}
  </>;
}
