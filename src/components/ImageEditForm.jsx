import React, { useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { getImageEditInstructionMaxChars } from '../lib/image-edit.js';

const referenceTypes = ['image/png', 'image/jpeg', 'image/webp'];

// Send exactly the preview pixels, without the user's filename, EXIF or production metadata.
async function prepareReference(file) {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1536 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL('image/webp', 0.94);
    if (!data.startsWith('data:image/')) throw new Error('Image encoding failed');
    return data;
  } finally {
    bitmap.close();
  }
}

export function ImageEditSection({ image, busy = false, panelEditor, children }) {
  const [target, setTarget] = useState(panelEditor ? 'panel' : 'whole');
  const [disclosure, setDisclosure] = useState({ expanded: false, hasOpened: false });
  if (!image) return null;
  const selectedTarget = panelEditor && target === 'panel' ? 'panel' : 'whole';
  const { expanded, hasOpened } = disclosure;
  return (
    <div style={{ width: '100%' }} className="web-prompt-disclosure image-edit-section">
      <button type="button" aria-expanded={expanded} aria-controls="image-edit-section-content"
        disabled={busy}
        onClick={() => { if (!busy) setDisclosure({ expanded: !expanded, hasOpened: true }); }}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', width: '100%', boxSizing: 'border-box', margin: 0, padding: '12px', border: 0, borderRadius: '12px', background: '#fde4bd', color: '#000', textAlign: 'left', cursor: busy ? 'wait' : 'pointer', opacity: busy ? 0.5 : 1, fontSize: '13px', fontWeight: 700, lineHeight: 1.6 }}
        className="web-prompt-disclosure-toggle">
        <span style={{ fontSize: '13px', lineHeight: 1.6, fontWeight: 700 }}>ページ全体／コマを選んで修正</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }} className="flex items-center gap-2">
          <span style={{ fontSize: '10px', lineHeight: 1.5, fontWeight: 700 }}>クリックで{expanded ? '閉じる' : '開く'}</span>
          <ChevronDown size={18} style={{ transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.3s' }} />
        </span>
      </button>
      <div id="image-edit-section-content" hidden={!expanded} style={{ padding: '10px', fontSize: '13px', lineHeight: 1.5, background: 'rgba(0,0,0,0.2)' }} className="p-4 space-y-3 bg-black/20">
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', margin: '0 0 8px', fontSize: '13px', lineHeight: 1.5 }} className="block text-sm">修正対象
          <select aria-label="修正対象" value={selectedTarget} disabled={busy}
            onChange={event => { if (!busy) setTarget(event.target.value); }}
            style={{ width: 'auto', margin: 0, padding: '5px 8px', fontSize: '13px', lineHeight: 1.5 }}
            className="ml-2 rounded border border-white/20 bg-slate-900 p-2">
            {panelEditor && <option value="panel">コマごと</option>}
            <option value="whole">絵全体</option>
          </select>
        </label>
        {selectedTarget === 'panel' && <p className="text-slate-300" style={{ margin: '0 0 8px', fontSize: '12px' }}>
          参考画像を添える場合は「絵全体」を選んでください。
        </p>}
        {selectedTarget === 'panel' && React.cloneElement(panelEditor, { enabled: hasOpened, visible: expanded })}
        <div data-edit-target="whole" hidden={selectedTarget !== 'whole'}>{children}</div>
      </div>
    </div>
  );
}

export default function ImageEditForm({ image, busy = false, providerLabel, onSubmit, draft, onDraftChange, colorMode = 'color' }) {
  const [localInstruction, setLocalInstruction] = useState('');
  const [attachment, setAttachment] = useState(null);
  const instruction = draft ?? localInstruction;
  const setInstruction = onDraftChange ?? setLocalInstruction;
  const sending = useRef(false);
  if (!image) return null;
  const reference = attachment?.source === image ? attachment : null;
  const referenceImage = reference?.data;
  const maxChars = getImageEditInstructionMaxChars(colorMode, Boolean(referenceImage));
  const disabled = busy || Boolean(reference && !referenceImage) || !instruction.trim() || instruction.length > maxChars;
  async function attach(files) {
    if (busy || sending.current || !files?.length) return;
    const file = files[0];
    if (files.length !== 1 || !referenceTypes.includes(file.type) || !file.size || file.size >= 50_000_000) {
      setAttachment({ source: image, error: '50 MB未満のPNG・JPEG・WebPを1枚選んでください。' });
      return;
    }
    const request = { source: image };
    setAttachment(request);
    try {
      const data = await prepareReference(file);
      // A later selection or removal takes precedence over a slow decode.
      setAttachment(current => current === request ? { source: image, data } : current);
    } catch {
      setAttachment(current => current === request
        ? { source: image, error: '参考画像を読み込めません。選び直すか、解除してください。' } : current);
    }
  }
  return (
    <form className="w-full text-left"
      onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }}
      onDrop={event => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        return attach(event.dataTransfer.files);
      }}
      onPaste={event => {
        if (!event.clipboardData.files.length) return;
        event.preventDefault();
        return attach(event.clipboardData.files);
      }}
      onSubmit={async event => {
        event.preventDefault();
        if (disabled || sending.current) return;
        sending.current = true;
        try { await onSubmit(instruction, referenceImage); }
        finally { sending.current = false; }
      }}>
      <div className="image-edit-reference">
        {referenceImage && <img src={referenceImage} alt="修正時に送る参考画像"
          style={{ width: '72px', height: '72px', objectFit: 'contain', background: '#fff', borderRadius: '4px' }} />}
        <div className="image-edit-reference-actions">
          <label>
            <input type="file" accept={referenceTypes.join(',')} disabled={busy} className="sr-only peer"
              aria-describedby="image-edit-reference-help"
              onChange={event => {
                const files = Array.from(event.currentTarget.files);
                event.currentTarget.value = '';
                return attach(files);
              }} />
            <span className="image-edit-action inline-block peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-violet-300 peer-disabled:opacity-60"
              style={{ padding: '7px 12px', fontSize: '13px', fontWeight: 700 }}>
              {reference ? '参考画像を選び直す' : '参考画像を追加（任意）'}
            </span>
          </label>
          {reference && <button type="button" className="image-edit-action" style={{ padding: '7px 12px', fontSize: '13px' }}
            onClick={() => setAttachment(null)} disabled={busy}>{reference.data || reference.error ? '参考画像を解除' : '読み込みを中止'}</button>}
        </div>
        <small id="image-edit-reference-help" className="text-slate-300" style={{ fontSize: '12px' }}>
          服の柄や小物などの見本を1枚添え、下の欄で変更する場所を指定します。<br />
          PNG・JPEG・WebPに対応。ドロップや貼り付けもできます。
        </small>
      </div>
      {reference?.error && <p role="alert" className="text-amber-200">{reference.error}</p>}
      {reference && !reference.error && !referenceImage && <p role="status">参考画像を読み込んでいます…</p>}
      <label htmlFor="image-edit-instruction" style={{ display: 'block', fontSize: '13px', lineHeight: 1.5, margin: '4px 0' }} className="block text-sm font-bold text-blue-200 mb-2">ページ全体への指示</label>
      <textarea id="image-edit-instruction" rows={6} value={instruction}
        style={{ width: '100%', minHeight: '9rem', boxSizing: 'border-box', fontSize: '14px', lineHeight: 1.6, resize: 'vertical' }}
        maxLength={maxChars}
        onChange={event => setInstruction(event.target.value)} disabled={busy}
        placeholder={referenceImage ? '例　主人公の襟だけを参考画像と同じ形に。顔と台詞はそのまま。' : 'ページ全体で変更したい内容を入力してください。'}
        aria-describedby="image-edit-help"
        className="w-full rounded-lg border border-white/15 bg-black/30 p-3 text-sm text-white disabled:opacity-50" />
      <p id="image-edit-help" style={{ margin: '4px 0', fontSize: '12px', lineHeight: 1.45 }} className="mt-2 text-slate-300">
        修正時に表示中の原稿{referenceImage ? '・参考画像' : ''}と指示を{providerLabel}へ送ります。他のコマも変わる場合があります。
      </p>
      <p style={{ margin: '4px 0', fontSize: '11px', lineHeight: 1.5 }} className="mt-1 text-right text-slate-300" aria-live="polite">
        {instruction.length > maxChars ? `あと${(instruction.length - maxChars).toLocaleString()}文字減らしてください。` : `残り${(maxChars - instruction.length).toLocaleString()}文字（固定指示文の分は確保済み）`}
      </p>
      <button type="submit" disabled={disabled}
        style={{ width: '100%', boxSizing: 'border-box', margin: '6px 0 0', padding: '8px 12px', fontSize: '13px', lineHeight: 1.5 }}
        className="image-edit-submit image-edit-action mt-3 w-full rounded-lg px-4 py-3 text-sm font-bold">
        {busy ? '画像処理中…' : 'ページ全体を修正（追加課金あり）'}
      </button>
    </form>
  );
}
