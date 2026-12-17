import React, { useState } from 'react';

const VERDICTS = { repair: '修正', keep: '維持', unverified: '要確認' };

function DecisionDetails({ title, result }) {
  if (!result) return null;
  return (
    <details className="w-full rounded-lg border border-slate-600 bg-slate-900/70 p-3 text-sm text-slate-200" open>
      <summary className="cursor-pointer font-semibold">{title} · {VERDICTS[result.status] || '要確認'}</summary>
      <dl className="mt-2 grid gap-1 break-words text-xs">
        <div><dt className="inline">要求モデル </dt><dd className="inline">{result.requestedModel || '未記録'}</dd></div>
        <div><dt className="inline">応答モデル </dt><dd className="inline">{result.responseModel || '未確認'}</dd></div>
        <div><dt className="inline">修正送信 </dt><dd className="inline">{result.repairSent ? '送信済み' : '送信なし'}</dd></div>
      </dl>
      <ul className="mt-2 grid gap-2 text-sm">
        {result.decisions?.map((item, index) => (
          <li className="break-words border-t border-slate-700 pt-2" key={item.id ?? index}>
            <p className="font-semibold">{item.panel > 0 ? `${item.panel}コマ目` : 'ページ全体'} · {item.subject} · {VERDICTS[item.decision] || '要確認'}</p>
            {item.evidence && <p>画像の根拠　{item.evidence}</p>}
            {item.reason && <p>判定理由　{item.reason}</p>}
          </li>
        ))}
      </ul>
      {result.status === 'unverified' && <p className="mt-2">実行結果と接続状態を確認し、必要なら同じ画像を再検査してください。</p>}
    </details>
  );
}

export default function RepairDecisionPanel({ review, onReviewConcern, busy }) {
  const [panel, setPanel] = useState('0');
  const [subject, setSubject] = useState('');
  const [reason, setReason] = useState('');
  return (
    <div className="grid w-full min-w-0 gap-2">
      <DecisionDetails title="STEP4 · 生成後の修正要否の判断" result={review?.repairDecision} />
      <DecisionDetails title="修正版の再査読" result={review?.repairVerification} />
      {onReviewConcern && (
        <details className="w-full rounded-lg border border-slate-600 bg-slate-900/70 p-3 text-sm text-slate-200">
          <summary className="cursor-pointer font-semibold">気になる箇所を指定して再査読（作画なし）</summary>
          <form className="mt-2 grid gap-2" onSubmit={event => {
            event.preventDefault();
            if (!busy && subject.trim() && reason.trim()) onReviewConcern({ panel: Number(panel), subject: subject.trim(), reason: reason.trim() });
          }}>
            <label htmlFor="repair-concern-panel">コマ番号（ページ全体は0）</label>
            <input id="repair-concern-panel" className="min-w-0 rounded border border-slate-500 bg-slate-950 px-2 py-1" type="number" min="0" max="8" required value={panel} onChange={event => setPanel(event.target.value)} disabled={busy} />
            <label htmlFor="repair-concern-subject">確認対象</label>
            <input id="repair-concern-subject" className="min-w-0 rounded border border-slate-500 bg-slate-950 px-2 py-1" required maxLength={120} value={subject} onChange={event => setSubject(event.target.value)} disabled={busy} />
            <label htmlFor="repair-concern-reason">気になった理由</label>
            <textarea id="repair-concern-reason" className="min-w-0 rounded border border-slate-500 bg-slate-950 px-2 py-1" required maxLength={300} rows={2} value={reason} onChange={event => setReason(event.target.value)} disabled={busy} />
            <button type="submit" className="min-h-10 justify-self-start rounded-lg border border-amber-400/50 bg-amber-950/40 px-4 font-semibold text-amber-100 disabled:opacity-50" disabled={busy || !subject.trim() || !reason.trim()}>
              指摘を再査読する（追加のAPI料金あり）
            </button>
          </form>
        </details>
      )}
    </div>
  );
}
