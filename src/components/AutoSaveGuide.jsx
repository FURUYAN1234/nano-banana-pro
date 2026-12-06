import React from 'react';
import { SYSTEM_VERSION } from '../lib/constants';
import { prepareGeneratedImageSave, requestGeneratedPng } from '../lib/generated-image-save.js';
import { getLocalLayeredOutput } from '../lib/local-layered-output.js';

const downloadSettings = {
  chrome: {
    name: 'Chrome',
    downloads: 'chrome://settings/downloads',
    permissions: 'chrome://settings/content/automaticDownloads',
    promptLabel: 'ダウンロード前に各ファイルの保存場所を確認する',
    allowLabel: '複数のファイルの自動ダウンロードを許可するサイト',
  },
  edge: {
    name: 'Microsoft Edge',
    downloads: 'edge://settings/downloads',
    permissions: 'edge://settings/content/automaticDownloads',
    promptLabel: 'ダウンロードする前に各ファイルの保存先を確認する',
    allowLabel: '複数のファイルの自動ダウンロードを許可しました',
  },
};

function DownloadSettingsAddress({ address, label, buttonText = 'コピー', onCopy }) {
  return <div className="save-settings-address">
    <code>{address}</code>
    <button type="button" aria-label={label} onClick={() => onCopy(address)}>{buttonText}</button>
  </div>;
}

function CodexDownloadSettings() {
  return <>
    <p>Codexのツールバーで内蔵ブラウザーを開きます。WindowsではCtrl＋Shift＋Bでも開けます。サイトへのアクセス確認が出たら、開くアプリのアドレスを確かめて許可します。</p>
    <ol>
      <li><strong>内蔵ブラウザーで通常画面を操作する場合</strong>
        <p>この画面の「現在の保存方法」を読み、無料PNGテストで確認します。Codexに保存の確認が表示された場合は、表示されたファイル名と保存先を確認します。</p>
      </li>
      <li><strong>MCPで制作する場合</strong>
        <p>Windowsのランチャーでアプリを起動し、CodexのMCP接続を設定します。アプリでAPI接続と「AI操作を許可」を済ませ、Codexで保存先を確認します。MCPツールの <code>manga_save_status</code> で作品フォルダーのPNGとJSONを照合できます。</p>
      </li>
    </ol>
    <p><a href="https://help.openai.com/ja-jp/articles/20001277-using-the-built-in-browser-in-the-chatgpt-desktop-app" target="_blank" rel="noreferrer">OpenAI公式の内蔵ブラウザーガイド</a></p>
  </>;
}

function BrowserDownloadSettings({ direct = false }) {
  const [browser, setBrowser] = React.useState(() => /Edg\//.test(globalThis.navigator?.userAgent ?? '') ? 'edge' : 'chrome');
  const [notice, setNotice] = React.useState('');
  const settings = downloadSettings[browser];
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

  const guide = <>
    <p>使っているブラウザーを選びます。</p>
    <div className="save-browser-choice" role="group" aria-label="使っているブラウザー">
      {[['chrome','Chrome'],['edge','Microsoft Edge'],['codex','Codex内蔵ブラウザー']].map(([id, name]) =>
        <button type="button" key={id} aria-pressed={browser === id} onClick={() => {
          setBrowser(id);
          setNotice('');
        }}>{name}</button>)}
    </div>
    {settings ? <>
    <p>設定のアドレスをコピーします。アプリは開いたまま、新しいタブ（Ctrl＋T）のアドレス欄に貼り付け、Enterを押します。</p>
    <ol>
      <li>
        <strong>保存先の確認をオフにする</strong>
        <DownloadSettingsAddress address={settings.downloads} label="ダウンロード設定のアドレスをコピー" onCopy={copyAddress} />
        <p>「{settings.promptLabel}」をオフにし、保存先フォルダーを確認します。この設定は使用中のブラウザープロファイル全体に適用されます。</p>
      </li>
      <li>
        <strong>このアプリの自動ダウンロードを許可する</strong>
        <DownloadSettingsAddress address={settings.permissions} label="自動ダウンロードの許可設定のアドレスをコピー" onCopy={copyAddress} />
        <p>「{settings.allowLabel}」で「追加」を押し、次のアドレスを登録します。公開版とローカル版を使い分ける場合は、使うアドレスを1件ずつ追加します。</p>
        {origin && <DownloadSettingsAddress address={origin} label="使用中のサイトをコピー" buttonText="使用中のサイトをコピー" onCopy={copyAddress} />}
        <details className="save-site-examples">
          <summary>許可サイトの例を表示</summary>
          <ul>
            <li>GitHubの公開版 <code>https://furuyan1234.github.io</code></li>
            <li>ローカル版 <code>http://localhost:5173</code></li>
            <li>ローカル版 <code>http://127.0.0.1:5173</code></li>
          </ul>
          <p>localhostと127.0.0.1は別々のサイトです。5173は例です。ローカルでは、開いているアドレスのポート番号まで合わせます。</p>
        </details>
      </li>
    </ol>
    {notice && <p className="save-copy-notice" role="status">{notice}</p>}
    <p>設定が済んだらアプリのタブへ戻り、下の無料テストで保存先を確認します。</p>
    </> : <CodexDownloadSettings />}
  </>;
  return direct ? (
    <details className="save-browser-settings">
      <summary>Chrome・Edge・Codex内蔵ブラウザーで使う場合</summary>
      {guide}
    </details>
  ) : (
    <section className="save-browser-settings">
      <h4>Web版の自動ダウンロード設定</h4>
      {guide}
    </section>
  );
}

export default function AutoSaveGuide({ onTestComplete } = {}) {
  const [testing, setTesting] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [receipt, setReceipt] = React.useState('');
  const localOutput = getLocalLayeredOutput();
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
      await requestGeneratedPng(saved, { isCurrent, localOutput, onSaved: result => { localName = result.filename; } });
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
    <p className="save-current-method">
      <strong>現在の保存方法</strong><br />
      {localOutput ? 'Windowsのダウンロードフォルダーへ直接保存します。' : 'ブラウザーのダウンロード先に保存します。'}
    </p>
    <p>生成が終わると、PNGを1枚保存します。制作情報付きのPNGは初期設定です。</p>
    {!localOutput && <BrowserDownloadSettings />}
    <p className="save-setup-reminder">無料テストでPNGの保存先を確認してください。</p>
    <button type="button" className="save-guide-button" disabled={testing} onClick={testSave}>{testing ? '準備中…' : 'PNGの自動保存をテスト（無料・API不使用）'}</button>
    {message && <p className="save-test-result" role="status" aria-live="polite">{message}</p>}
    {receipt && <button type="button" className="save-guide-button" onClick={() => {
      setMessage(`確認済み：${receipt}`);
      setReceipt('');
      onTestComplete?.(true);
    }}>保存先にテストPNGがあることを確認した</button>}
    <p>完成PNGをもう一度保存する場合は、生成画像の下の「PNGを保存」で保存先を選べます。</p>
    {localOutput && <BrowserDownloadSettings direct />}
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
