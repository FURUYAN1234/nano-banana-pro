import React, { useEffect, useRef } from 'react';
import {
  Wand2,
  Loader2,
  ArrowRight
} from 'lucide-react';
import ThinkingLog from './ThinkingLog';
import { DEFAULT_SHOW_WATERMARKS, MAX_WATERMARK_LENGTH } from '../lib/render-options.js';
import { DEFAULT_SHOW_BUBBLE_PERIODS } from '../lib/bubble-text.js';

/**
 * STEP 03: プロンプト生成パネル
 */
export default function Step3Panel({
  bookPanelCount,
  bookPageKind,
  showWatermarks = DEFAULT_SHOW_WATERMARKS,
  watermarkTexts,
  showTitle = true,
  setShowTitle,
  setShowWatermarks,
  setWatermarkText,
  showBubblePeriods = DEFAULT_SHOW_BUBBLE_PERIODS,
  setShowBubblePeriods,
  step3Ref,
  currentStep,
  isSearching,
  isAnalyzing,
  isEnhancing,
  is360CameraWorking,
  assemblePrompt,
  assembleThought,
  isAssembling,
  promptActionRef,
  colorMode = 'color',
  setColorMode,
  isColorModeLocked = false,
  scenarioModeValid = true,
  experimentEnabled = false
}) {
  const progressLogRef = useRef(null);
  const controlsDisabled = !scenarioModeValid || currentStep < 3 || isSearching || isAnalyzing || isEnhancing
    || is360CameraWorking || isAssembling || isColorModeLocked;

  useEffect(() => {
    if (isAssembling) {
      progressLogRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [isAssembling]);

  return (
    <section
      ref={step3Ref}
      style={{ padding: '16px', gap: '16px', borderRadius: '0', background: '#0f1115', position: 'relative' }}
      className={`flex flex-col shadow-xl transition-all duration-300
        ${currentStep === 3 ? 'border-2 border-orange-500/50 shadow-[0_0_50px_rgba(249,115,22,0.15)] opacity-100' : 'border border-white/5 opacity-60'}
        ${currentStep > 3 ? 'border border-orange-500/30 opacity-100' : ''}
      `}
    >
      {/* STEP3ロックオーバーレイ: STEP2未完了 or 解析中 or 検索中 or シナリオ強化中 or カメラワーク処理中 */}
      {(currentStep < 3 || isSearching || isAnalyzing || isEnhancing || is360CameraWorking) && (
        <div style={{ position: 'absolute', inset: -2, zIndex: 200, backgroundColor: 'rgba(10,12,16,0.92)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', pointerEvents: 'auto' }}>
          {/* カメラワーク処理中のメッセージ */}
          {is360CameraWorking && currentStep >= 3 && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
              <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-cyan-400"></div>
              <p className="text-cyan-300 text-sm font-bold animate-pulse">🎬 360° カメラワーク設計＋背景クロップ中...</p>
              <p className="text-slate-500 text-xs">完了すると自動的にアンロックされます</p>
            </div>
          )}
        </div>
      )}
      <div className={`flex items-center gap-3 text-sm font-black uppercase tracking-widest px-2 ${currentStep === 3 ? 'text-orange-400' : 'text-slate-500'}`}>
        <Wand2 size={24} /> STEP 03: プロンプト生成（画像指示文の構築）
      </div>
      <details className="step-help"><summary>描画指示の編集方法</summary>
      <p className="field-edit-help">ここで作る描画指示も編集できます。構築後、STEP4の「最終プロンプト」の白い欄で内容を調整してから画像を生成してください。</p>
      </details>

      <fieldset disabled={controlsDisabled} className="manga-color-mode" aria-describedby="manga-color-mode-help">
        <legend>出力モード</legend>
        <div className="manga-color-mode-options">
          {[['color', 'カラー'], ['monochrome', '白黒']].map(([value, label]) => (
            <label key={value} className={`manga-color-mode-option ${colorMode === value ? 'is-selected' : ''}`}>
              <input type="radio" name="manga-color-mode" value={value} checked={colorMode === value}
                onChange={() => setColorMode(value)} />
              <span>{label}</span>
            </label>
          ))}
        </div>
        <p id="manga-color-mode-help">
          {colorMode === 'monochrome' ? '白地と墨線を基本に、肌の地色・素材・影へ必要なトーンを配置します。コマごとの絵柄とカメラ・演技を保ちます。' : '色彩とライティングを活かしたカラー漫画。'}
          <br />選択後にSTEP3を押して反映します。全設定リセットまで選択を保持します。
          {experimentEnabled && <><br />色だけを切り替える場合は、決定済みのコマ割りを保ちます。</>}
        </p>
      </fieldset>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer"
            style={{ fontSize: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <input type="checkbox" aria-label="タイトルを表示" aria-describedby="manga-title-help"
              checked={showTitle} disabled={controlsDisabled}
              onChange={(event) => setShowTitle(event.target.checked)} />
            <span>タイトルを表示</span>
          </label>
          <p id="manga-title-help" style={{ margin: '0 0 0 19px', padding: 0, fontSize: '11px', lineHeight: 1.4, color: '#94a3b8' }}>OFFで題字の領域をコマに使います。外枠と余白は残します。</p>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer"
            style={{ fontSize: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <input type="checkbox" aria-describedby="manga-watermarks-help" checked={showWatermarks} disabled={controlsDisabled}
              onChange={(event) => setShowWatermarks(event.target.checked)} />
            <span>ウオーターマークを表記する</span>
          </label>
          <p id="manga-watermarks-help" style={{ margin: '0 0 0 19px', padding: 0, fontSize: '11px', lineHeight: 1.4, color: '#94a3b8' }}>ページ下部の左・右に各1行（最大{MAX_WATERMARK_LENGTH}文字）。空欄の側は表示しません。</p>
          {showWatermarks && watermarkTexts && (
            <div className="grid gap-2" style={{ marginLeft: '19px', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 15rem), 1fr))' }}>
              {[['left', '左下'], ['right', '右下']].map(([side, label]) => (
                <label key={side} className="flex min-w-0 items-center gap-2 text-xs text-slate-300">
                  <span className="shrink-0">{label}</span>
                  <input type="text" value={watermarkTexts[side]} maxLength={MAX_WATERMARK_LENGTH}
                    aria-label={label + 'の文章'} aria-describedby="manga-watermarks-help" disabled={controlsDisabled}
                    onChange={event => setWatermarkText(side, event.target.value)}
                    className="min-w-0 flex-1 rounded border border-slate-600 bg-slate-950 px-2 py-1 text-sm text-slate-100 focus:border-orange-400 disabled:opacity-60" />
                </label>
              ))}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer"
            style={{ fontSize: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <input type="checkbox" aria-describedby="manga-bubble-periods-help"
              checked={showBubblePeriods} disabled={controlsDisabled}
              onChange={(event) => setShowBubblePeriods(event.target.checked)} />
            <span>吹き出しに句点をつける</span>
          </label>
          <p id="manga-bubble-periods-help" style={{ margin: '0 0 0 19px', padding: 0, fontSize: '11px', lineHeight: 1.4, color: '#94a3b8' }}>
          初期設定はONです。OFFで吹き出しの「。」を省き、「！」「？」などは残します。STEP3で描画指示に反映します。
          </p>
        </div>
      </div>

      {!scenarioModeValid && <p role="status" style={{color:'#fde68a'}}>このページには{bookPanelCount ? `${bookPanelCount}コマ` : experimentEnabled ? '4～8コマ' : '4コマ'}のシナリオが必要です。STEP2で作成してください。作成済みの画像は保持しています。</p>}
      <button
        ref={promptActionRef}
        onClick={() => assemblePrompt()}
        disabled={controlsDisabled}
        aria-current={currentStep === 3 ? 'step' : undefined}
        className={`primary-step-action primary-step-action-neutral-edge w-full relative py-6 rounded-xl font-black text-xl flex items-center justify-center gap-4 border-b-[6px] active:border-b-0 active:translate-y-[6px] transition-all disabled:opacity-50 disabled:grayscale disabled:border-none disabled:cursor-not-allowed group/gen shadow-xl
          ${currentStep === 3 ? 'ring-4 ring-orange-500 ring-offset-4 ring-offset-[#0a0c10]' : ''}
          ${currentStep === 3 && !isAssembling ? 'next-step-gentle-pulse' : ''}
        `}
      >
        {isAssembling ? (
          <>
            <Loader2 size={24} className="animate-spin" />
            <span className="animate-pulse">指示文（プロンプト）を構築中...</span>
          </>
        ) : (
          <>
            <Wand2 size={24} className={`text-blue-600 ${currentStep === 3 ? 'animate-bounce' : ''} `} />
            <span>{bookPageKind==='illustration'?'表紙1枚絵':bookPanelCount?`${bookPanelCount}コマ`:experimentEnabled?'4～8コマ':'4コマ'}用の指示文（プロンプト）を構築する (STEP 3)</span>
            <ArrowRight size={24} className="opacity-60" />
          </>
        )}
      </button>

      {(isAssembling || assembleThought) && (
        <div ref={progressLogRef} aria-live="polite">
          <ThinkingLog thought={assembleThought} placeholder="> プロンプト構築を開始しています..." />
        </div>
      )}
    </section>
  );
}
