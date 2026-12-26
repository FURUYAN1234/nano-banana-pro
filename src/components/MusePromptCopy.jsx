import React, { useState } from 'react';
import { CheckCircle2, Copy } from 'lucide-react';
import { convertMangaPrompt } from '../lib/muse-prompt.js';

export default function MusePromptCopy({ prompt, getInput, copyPrompt, copied }) {
  const [notice, setNotice] = useState(null);
  const current = notice?.source === prompt ? notice : null;

  function copy() {
    const result = convertMangaPrompt(getInput());
    const warnings = result.warnings.filter(text => !text.includes('繰り返しとして保持'));
    setNotice({
      source: prompt,
      error: result.report.errors[0],
      warning: warnings[0],
      attachments: result.references.map(item => item.replace(/(＝|、)(?:画風のみ（人物・構図は写さない）|人物設定)／/g, '$1')),
    });
    copyPrompt(false, 'muse', result);
  }

  return <div className="muse-copy">
    <button type="button" disabled={!prompt} onClick={copy} aria-live="polite"
      className={`w-full web-prompt-copy-muse ${copied ? 'is-copied' : ''} py-2 rounded-xl flex items-center justify-center gap-2 transition-all`}>
      {copied ? <CheckCircle2 size={16}/> : <Copy size={16}/>}
      {copied ? 'Muse用コピー完了！' : 'Web貼り付け用Muse用プロンプトをコピー'}
    </button>
    <div className="muse-guide"><strong>Meta AI Web</strong>　「画像を作成」に貼り付け、STEP1の元画像を番号順に添付してください。画風の見本は不要です。</div>
    {current?.error ? <p role="alert">{current.error}</p> : <>
      {current?.attachments.length > 0 && <p>画像の添付順{current.attachments.map((item, i) =>
        <span key={i} style={{display:'inline-block', maxWidth:'100%', overflowWrap:'anywhere'}}>　{item}</span>)}</p>}
      {current?.warning && <p role="status">{current.warning}</p>}
    </>}
  </div>;
}
