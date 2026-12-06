import React, { useState, useEffect } from 'react';
import { Zap } from 'lucide-react';
import RelatedAppLink from './RelatedAppLink';
import MangaSkillDownloadLink from './MangaSkillDownloadLink.jsx';

// --- API Key Modal (Dual Engine Support) ---
// [v3.59] 起動時モーダル（provider="google"）は Dual Engine 対応:
//   - sk- で始まるキー → ChatGPT Engine（全ルーチンがOpenAI API経由）
//   - それ以外 → Gemini Engine（従来通り）
const ApiKeyModal = ({ isOpen, onSave, onClose, provider = "google" }) => {
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);

  // [v3.59] モーダルが開くたびに入力をリセット（前のAPIキーが残らないようにする）
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setKey("");
      setError("");
      setIsVerifying(false);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = async () => {
    if (!key.trim()) {
      setError("APIキーを入力してください");
      return;
    }
    setError("");
    setIsVerifying(true);
    try {
      const result = await onSave(key);
      if (result && result.ok === false) {
        setError(result.message || "APIキーの検証に失敗しました");
      }
    } catch (error) {
      setError(error?.message || "APIキーの検証に失敗しました");
    } finally {
      setIsVerifying(false);
    }
  };

  const isGoogle = provider === "google";
  const isOpenAIProvider = provider === "openai";

  // [v3.59] 起動時モーダルは統合表示
  const isDualMode = isGoogle; // 起動時のみ Dual Engine UI

  // 入力中のキーがOpenAI形式かどうかをリアルタイム判定
  const isOpenAIKey = key.trim().startsWith("sk-");

  const title = isOpenAIProvider ? "OpenAI API Key が必要です"
    : isDualMode ? "AI Engine を選択" : "API Key が必要です";
  const placeholder = isDualMode ? "Gemini AI Key または OpenAI Key (sk-...) を入力..."
    : isOpenAIProvider ? "sk-proj-..." : "Google AI API Key を入力...";

  // リンクURLはDual Mode時は入力内容に応じて動的に切り替え
  const geminiLinkUrl = "https://aistudio.google.com/app/apikey";
  const openaiLinkUrl = "https://platform.openai.com/api-keys";
  const openaiManualUrl = `${import.meta.env.BASE_URL}downloads/openai-api-beginner-guide-2026-09-30.pdf`;
  const geminiManualUrl = `${import.meta.env.BASE_URL}downloads/gemini-api-beginner-guide-2026-10-01.pdf`;
  const linkUrl = isOpenAIProvider ? openaiLinkUrl : geminiLinkUrl;
  const linkText = isOpenAIProvider ? "🔑 OpenAI キーを取得" : "🔑 キーを取得";

  // Dual Mode時のテーマカラーは入力内容で動的に変わる
  const activeColor = isDualMode && isOpenAIKey ? 'emerald' : (isOpenAIProvider ? 'emerald' : 'blue');
  const iconBgClass = activeColor === 'emerald' ? "bg-emerald-600" : "bg-blue-600";
  const borderClass = activeColor === 'emerald' ? "border-emerald-500/30" : "border-blue-500/30";
  const shadowClass = activeColor === 'emerald' ? "shadow-emerald-500/10" : "shadow-blue-500/10";
  const btnClass = activeColor === 'emerald' ? "bg-emerald-600 hover:bg-emerald-500" : "bg-blue-600 hover:bg-blue-500";
  const focusBorderClass = activeColor === 'emerald' ? "focus:border-emerald-500" : "focus:border-blue-500";
  const focusShadowClass = activeColor === 'emerald' ? "focus:shadow-[0_0_12px_rgba(16,185,129,0.2)]" : "focus:shadow-[0_0_12px_rgba(59,130,246,0.2)]";

  return (
    <div className="api-key-overlay" role="dialog" aria-modal="true" aria-label={title}>
      <div className="api-key-modal-positioner">
        <div className={`api-key-modal bg-[#0f1115]/95 backdrop-blur-2xl border ${borderClass} rounded-xl shadow-2xl ${shadowClass} p-4 flex flex-col gap-4 relative pr-10 transition-all duration-300`}>
          {onClose && (
            <button 
              onClick={onClose}
              className="absolute top-2 right-2 text-slate-500 hover:text-white p-1 rounded-full hover:bg-white/10 transition-colors"
              title="キャンセル"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
            </button>
          )}

          {/* 上段: アイコン + ラベル + 入力 */}
          <div className="api-key-entry flex flex-col md:flex-row items-center gap-4">
            {/* 左: アイコンとラベル */}
            <div className="api-key-heading flex items-center gap-3 shrink-0">
              <div className={`p-2 ${iconBgClass} rounded-lg animate-pulse transition-colors duration-300`}>
                <Zap size={18} className="text-white" />
              </div>
              <div>
                <p className="text-sm font-bold text-white">{title}</p>
                <p className="text-[10px] text-slate-500">APIキーはページ内メモリに保持し、認証・API実行時に選択した提供元へ送信します。</p>
              </div>
            </div>

            {/* 中央: 入力フィールド */}
            <div className="flex-1 w-full md:w-auto">
              <div className="flex gap-2">
                <form onSubmit={(e) => { e.preventDefault(); handleSave(); }} className="flex gap-2 flex-1" autoComplete="off">
                <input
                  id="dual-engine-api-key-input"
                  aria-label="APIキー"
                  name={isOpenAIKey ? "openai-api-key" : "gemini-api-key"}
                  autoComplete="off"
                  data-lpignore="true"
                  data-form-type="other"
                  type="password"
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  placeholder={placeholder}
                  className={`flex-1 bg-black/50 text-white placeholder:text-slate-600 px-4 py-2.5 rounded-lg border border-white/10 ${focusBorderClass} outline-none font-mono text-sm tracking-wider transition-all ${focusShadowClass}`}
                  autoFocus
                  disabled={isVerifying}
                />
                <button
                  type="submit"
                  disabled={isVerifying}
                  className={`${btnClass} text-white font-bold px-6 py-2.5 rounded-lg transition-all text-sm whitespace-nowrap active:scale-95`}
                >
                  {isVerifying ? "検証中..." : "接続"}
                </button>
                </form>
              </div>
              {error && <p className="text-red-400 text-[10px] mt-1 pl-1 whitespace-pre-wrap break-words">{error}</p>}
            </div>
          </div>

          {/* 下段: Dual Engine 説明 + キー取得リンク */}
          {isDualMode ? (
            <div className="flex flex-col md:flex-row items-center justify-between gap-3 border-t border-white/5 pt-3">
              {/* エンジン自動判定インジケーター */}
              <div className="flex items-center gap-3">
                <div className={`flex items-center gap-1.5 px-3 py-1 rounded-full border text-[10px] font-bold transition-all duration-300 ${
                  isOpenAIKey 
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400' 
                    : key.trim() 
                      ? 'bg-blue-500/15 border-blue-500/40 text-blue-400'
                      : 'bg-white/5 border-white/10 text-slate-500'
                }`}>
                  <span className={`w-1.5 h-1.5 rounded-full transition-all duration-300 ${
                    isOpenAIKey ? 'bg-emerald-400' : key.trim() ? 'bg-blue-400' : 'bg-slate-600'
                  }`} />
                  {isOpenAIKey ? '🟢 OpenAI形式（未検証）' : key.trim() ? '🔵 Gemini形式（未検証）' : '入力待ち...'}
                </div>
                {isOpenAIKey && (
                  <span className="text-[9px] text-amber-400/70">⚠ 従量課金（OpenAI API）</span>
                )}
              </div>
              {/* キー取得リンク（両方表示） */}
              <div className="api-key-links">
                <a href={geminiLinkUrl} target="_blank" rel="noreferrer" className="api-key-link api-key-link--gemini">
                  🔵 Gemini キー取得（無料）
                </a>
                <span className="text-slate-600 text-[10px]">|</span>
                <a href={openaiLinkUrl} target="_blank" rel="noreferrer" className="api-key-link api-key-link--openai">
                  🟢 OpenAI キー取得（従量課金）
                </a>
              </div>
            </div>
          ) : (
            /* 非Dualモード（OpenAI単体モーダル）: 従来通り */
            <div className="api-key-links">
              <a
                href={linkUrl}
                target="_blank"
                rel="noreferrer"
                className={`api-key-link api-key-link--${isOpenAIProvider ? 'openai' : 'gemini'}`}
              >
                {linkText}
              </a>
            </div>
          )}
          <div className="api-operation-manual">
            <nav className="api-pdf-guides api-pdf-guides--three" aria-label="使い方・導入ガイド">
              <a href={`${import.meta.env.BASE_URL}downloads/super-furu-ai-4koma-full-manual-2026-10-01.pdf`} target="_blank" rel="noopener noreferrer" className="manual-link-button">使い方マニュアル（PDF）</a>
              <a href={openaiManualUrl} target="_blank" rel="noopener noreferrer" className="manual-link-button">OpenAI APIマニュアル（PDF）</a>
              <a href={geminiManualUrl} target="_blank" rel="noopener noreferrer" className="manual-link-button">Gemini APIマニュアル（PDF）</a>
              <div className="min-w-0 flex justify-center min-[561px]:col-start-2">
                <MangaSkillDownloadLink />
              </div>
            </nav>
            <p>画像の読み込みから編集・漫画生成まで、接続前でも確認できます。別タブで開きます。</p>
          </div>
          <nav className="related-apps-key-help" aria-label="人物・シナリオを準備するアプリ">
            <RelatedAppLink app="character" />
            <RelatedAppLink app="story" />
          </nav>
        </div>
      </div>
    </div>
  );
};

export default ApiKeyModal;
