import React from 'react';
import { Loader2, ImageIcon, Trash2, Check } from 'lucide-react';
import { isRejectedGeneration } from '../lib/generation-history.js';

export default function GenerationHistory({
  generationHistory,
  setGenerationHistory,
  generatedImage,
  setGeneratedImage,
  isSearching,
  isAssembling,
  isGeneratingImage,
  isEnhancing,
  isFullAutoMode,
  fullAutoStep
}) {
  if (generationHistory.length === 0) return null;

  const isGenerating = isSearching || isAssembling || isGeneratingImage || isEnhancing || (isFullAutoMode && fullAutoStep > 0 && fullAutoStep < 4);
  const preparationLabel = isAssembling ? 'プロンプト作成中…'
    : isSearching ? 'シナリオ作成中…'
      : isEnhancing ? 'シナリオ強化中…' : '自動処理中…';

  return (
    <section className="relative bg-[#0a0c10] border border-white/10 rounded-2xl p-4 shadow-xl mt-6 mx-2 lg:mx-0">
      {/* 生成中は履歴をロック */}
      {isGenerating && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 10, backgroundColor: 'rgba(10,12,16,0.6)', backdropFilter: 'blur(2px)', pointerEvents: 'auto', borderRadius: '1rem' }} className="flex items-center justify-center">
          {!isGeneratingImage && <span className="text-xs font-bold text-slate-400 bg-black/80 px-3 py-1 rounded-full border border-white/10 shadow-lg flex items-center gap-2">
            <Loader2 size={12} className="animate-spin" /> {preparationLabel}
          </span>}
        </div>
      )}
      <div className="flex items-center justify-between mb-4 border-b border-white/5 pb-2 relative z-0">
        <h4 className="text-slate-300 text-xs font-bold flex items-center gap-2">
          <ImageIcon size={14} className="text-blue-400" />
          生成履歴 ({generationHistory.length})
        </h4>
        <button
          onClick={() => {
            if(window.confirm('生成履歴をすべて削除しますか？')) {
              setGenerationHistory([]);
              setGeneratedImage("");
            }
          }}
          className="flex items-center gap-1 px-2 py-1 text-[10px] text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded transition-colors"
        >
          <Trash2 size={12} /> 全削除
        </button>
      </div>
      <details className="step-help"><summary>履歴の画像を保存する方法</summary>
        <p>履歴の画像を選ぶとSTEP4に表示されます。その1枚を別の原稿に変換するには、STEP4の「原稿用紙」を選びます。通常の「PNGを保存」を押すと、チェックボックスの設定に従ってその画像を保存できます。</p>
      </details>
      <p style={{ fontSize: '11px', lineHeight: 1.6, marginBottom: '12px' }} className="text-slate-400">
        履歴は直近10件までです。11件目を追加すると最も古い画像が履歴から外れます。残したい画像は先にダウンロードしてください。
      </p>
      <div className="flex gap-3 overflow-x-auto custom-scrollbar pb-2 pt-1 px-1">
        {generationHistory.map((historyItem, index) => (
          <div
            key={historyItem.id}
            style={{ width: '64px', height: '96px', flexShrink: 0 }}
            className={`relative rounded-md overflow-hidden transition-all border-2 group ${
              generatedImage === historyItem.img 
                ? 'border-blue-500 shadow-[0_0_10px_rgba(59,130,246,0.6)] scale-105 z-10' 
                : 'border-white/10 hover:border-white/30 opacity-70 hover:opacity-100'
            }`}
          >
            <button type="button" className="w-full h-full focus-visible:outline-offset-[-3px] disabled:cursor-default"
              aria-pressed={generatedImage===historyItem.img}
              disabled={isRejectedGeneration(historyItem) || isGenerating}
              aria-label={isRejectedGeneration(historyItem) ? '不採用の画像' : `履歴の画像${generationHistory.length-index}を表示`}
              onClick={() => setGeneratedImage(historyItem.img)}>
              <img src={historyItem.img} className="w-full h-full object-contain" alt="" />
              {isRejectedGeneration(historyItem) && <span className="absolute inset-x-0 bottom-0 bg-black/85 text-xs text-white">不採用</span>}
            </button>
            {generatedImage === historyItem.img && (
              <div className="absolute top-1 right-1 bg-blue-500 text-white rounded-full p-0.5 shadow-lg">
                <Check size={10} strokeWidth={3} />
              </div>
            )}
            {/* 個別削除ボタン (Hover) */}
            <button type="button" aria-label={`履歴の画像${generationHistory.length-index}を削除`} disabled={isGenerating}
              onClick={(e) => {
                e.stopPropagation();
                setGenerationHistory(prev => prev.filter(h => h.id !== historyItem.id));
                if (generatedImage === historyItem.img) setGeneratedImage("");
              }}
              className="absolute top-1 left-1 bg-black/60 text-red-400 rounded-full p-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-red-500 hover:text-white transition-all shadow-lg"
            >
              <Trash2 size={10} />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
