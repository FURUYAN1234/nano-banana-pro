import React from 'react';
import {
  FileText,
  CheckCircle2,
  Globe,
  Loader2,
  Sparkles,
  Zap,
  ArrowRight,
  Copy,
  ChevronDown,
  CalendarDays
} from 'lucide-react';
import ThinkingLog from './ThinkingLog';
import RelatedAppLink from './RelatedAppLink';
import SpeechDictationButton from './SpeechDictationButton';
import { MANUAL_TOPIC_FIELD_ID, SCENARIO_FIELD_ID } from '../lib/manual-topic-input.js';
import { appendDictatedText } from '../lib/audio-transcription';
import Panorama360Viewer from './Panorama360Viewer';
import { getJapaneseWeekdayLabel, getSeasonContext } from '../lib/seasonal-outfit';
import { getEffectiveEngine } from '../lib/engine-state';
import { getEndingModeHint } from '../lib/ending-mode-hints';
import {
  DOCUMENTARY_ENDING_OPTIONS,
  GAG_ENDING_OPTIONS,
  SERIOUS_ENDING_OPTIONS,
  getEndingModePolicy
} from '../lib/ending-mode-policy';
import {
  GEMINI_SCENARIO_MODEL_INFO,
  GEMINI_SCENARIO_PRICE_SNAPSHOT_DATE,
} from '../lib/gemini-model-routes';

/**
 * STEP 02: シナリオ構築設定パネル
 */
export default function Step2Panel({
  bookPanelCount,
  bookPageKind,
  experimentEnabled = false,
  fullAutoPanelCount = null,
  onFullAutoPanelCountChange,
  isFullAutoPanelCountLocked = false,
  mosaicCopyrightedCharacters = true,
  setMosaicCopyrightedCharacters,
  isRenderOptionsLocked = false,
  step2Ref,
  currentStep,
  isAnalyzing,
  selectedEngine,
  enableOpenAIApi,
  inputMode,
  setInputMode,
  targetDate,
  setTargetDate,
  categories,
  toggleCategory,
  manualTopic,
  setManualTopic,
  flushManualTopicChanges,
  bg360Image,
  bg360Enabled,
  setBg360Enabled,
  bg360Analysis,
  is360Analyzing,
  customLocation,
  setCustomLocation,
  customOutfit,
  setCustomOutfit,
  punchlineType,
  effectivePunchlineType = punchlineType,
  setPunchlineType,
  isSearching,
  scenarioActionRef,
  scenarioProgressRef,
  scenarioEnhanceToggleRef,
  scenarioEnhanceActionRef,
  scenarioEnhanceProgressRef,
  enhancementControlsDisabled = false,
  generateScenarioFromNews,
  scenarioThought,
  scenario,
  setScenario,
  isScenarioCopied,
  setIsScenarioCopied,
  originalScenario,
  isEnhancePanelOpen,
  setIsEnhancePanelOpen,
  enhanceExpressions,
  setEnhanceExpressions,
  enhanceBodyLang,
  setEnhanceBodyLang,
  enhanceEffects,
  setEnhanceEffects,
  enhanceBackgrounds,
  setEnhanceBackgrounds,
  enhanceCameraWork,
  setEnhanceCameraWork,
  enhanceDialogue,
  setEnhanceDialogue,
  enhanceGag,
  setEnhanceGag,
  isEnhancing,
  enhanceScenario,
  revertScenario,
  enhanceLog,
  showStatus,
  styleJson
}) {
  const enhancementEndingPolicy = getEndingModePolicy(effectivePunchlineType);
  const isSeriousEnhancementMode = enhancementEndingPolicy.endingTone === 'serious';
  const isDocumentaryEnhancementMode = enhancementEndingPolicy.documentary;
  const enhancementDirectionLabel = isDocumentaryEnhancementMode
    ? (isSeriousEnhancementMode ? 'シリアス・ドキュメンタリー' : 'ギャグ・ドキュメンタリー')
    : (isSeriousEnhancementMode ? 'シリアス演出' : 'ギャグ演出');
  const enhancementDirectionDescription = isDocumentaryEnhancementMode
    ? (isSeriousEnhancementMode ? '事実保持・深刻な余韻' : '事実保持・最終コマの反応')
    : (isSeriousEnhancementMode ? '緊張・間・結末' : '仕込み・増幅・回収');
  const allEnhancementCategoriesSelected = enhanceExpressions &&
    enhanceBodyLang &&
    enhanceEffects &&
    enhanceBackgrounds &&
    enhanceCameraWork &&
    enhanceDialogue &&
    enhanceGag;
  const seasonContext = getSeasonContext({ targetDate, inputMode });
  const targetWeekdayLabel = getJapaneseWeekdayLabel(targetDate);
  const targetDateInputRef = React.useRef(null);
  const targetDateLabel = targetWeekdayLabel
    ? `${targetDate.replaceAll('-', '/')}（${targetWeekdayLabel.slice(0, 1)}）`
    : '日付を選択';
  const isOpenAIEngine = getEffectiveEngine(selectedEngine, enableOpenAIApi) === 'openai';

  return (
    <section
      ref={step2Ref}
      className={`step2-panel relative p-8 rounded-xl bg-[#0f1115] border flex flex-col space-y-6 shadow-xl transition-all duration-300
        ${currentStep === 2 ? 'border-2 border-purple-500 shadow-[0_0_50px_rgba(168,85,247,0.2)] opacity-100' : 'border-white/5 opacity-60'}
        ${currentStep > 2 ? 'border-purple-500/30 bg-purple-900/5 opacity-100' : ''}
      `}
    >
      <div className="step2-panel-heading flex items-center justify-between">
        <div className={`flex items-center gap-3 text-xs font-black uppercase tracking-widest ${currentStep === 2 ? 'text-purple-400' : 'text-slate-500'} `}>
          <FileText size={18} aria-hidden="true" />
          <span className="step2-heading-text">
            <span>STEP 02: シナリオ構築設定</span>
            <span>（{bookPageKind==='illustration'?'表紙1枚絵':bookPanelCount?`${bookPanelCount}コマ`:experimentEnabled ? '4～8コマ' : '4コマ'}のストーリー設定）</span>
          </span>
        </div>
      </div>

      {isOpenAIEngine && !bookPanelCount && !bookPageKind && onFullAutoPanelCountChange && (
        <div className="step2-auto-panel-count">
          <div className="step2-auto-panel-count-row">
            <label htmlFor="step2-auto-panel-count">全自動のコマ数</label>
            <div className="step2-auto-panel-count-select">
              <select id="step2-auto-panel-count"
                value={fullAutoPanelCount ?? ''} onChange={event => onFullAutoPanelCountChange(event.target.value ? Number(event.target.value) : null)}
                disabled={isFullAutoPanelCountLocked}>
                <option value="">自動</option>
                {[4, 5, 6, 7, 8].map(count => <option key={count} value={count}>{count}コマ</option>)}
              </select>
              <ChevronDown size={18} aria-hidden="true" />
            </div>
          </div>
        </div>
      )}

      <RelatedAppLink app="story" />

      <div className="relative">
      {/* Lock generation controls while keeping the external scenario link available. */}
      {(currentStep < 2 || isAnalyzing) && (
        <div style={{ position: 'absolute', inset: -2, zIndex: 200, backgroundColor: 'rgba(10,12,16,0.92)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', pointerEvents: 'auto', borderRadius: '0.875rem' }} />
      )}
      <div className="flex flex-col gap-6 mt-4">
        {/* Mode Toggle */}
        <div className="grid grid-cols-2 gap-4 p-1 bg-slate-900/50 rounded-2xl border border-white/5">
          <button
            onClick={() => setInputMode('news')}
            className={`py-4 rounded-xl text-sm font-black tracking-widest transition-all 
              ${inputMode === 'news'
                ? 'bg-white text-black border-b-[4px] border-slate-300 translate-y-0 shadow-lg'
                : 'bg-[#1e293b] text-slate-500 border-b-[4px] border-[#0f172a] hover:bg-[#334155] hover:text-slate-300'
              } `}
          >
            <span className="mr-2">🌐</span> ニュース検索
          </button>
          <button
            onClick={() => setInputMode('manual')}
            className={`py-4 rounded-xl text-sm font-black tracking-widest transition-all 
              ${inputMode === 'manual'
                ? 'bg-white text-black border-b-[4px] border-slate-300 translate-y-0 shadow-lg'
                : 'bg-[#1e293b] text-slate-500 border-b-[4px] border-[#0f172a] hover:bg-[#334155] hover:text-slate-300'
              } `}
          >
            <span className="mr-2" aria-hidden="true">✏️ 🎙️</span> 自由入力　文章／音声
          </button>
        </div>

        {/* INPUT AREA */}
        {inputMode === 'news' ? (
          <div className="space-y-4">
            {/* Calendar */}
            <div className="flex flex-wrap items-center gap-4 bg-slate-900/80 p-4 rounded-xl border border-white/5">
              <span className="text-xs font-bold text-slate-400">📅 対象日付 (Target Date):</span>
              <div className="target-date-and-season">
                <div className="target-date-control">
                  <input
                    ref={targetDateInputRef}
                    type="date"
                    aria-label="対象日付"
                    tabIndex={-1}
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                    style={{ colorScheme: 'dark' }}
                    className="target-date-native"
                  />
                  <button
                    type="button"
                    className="target-date-display"
                    aria-label={`対象日付を選択: ${targetDateLabel}`}
                    onClick={() => targetDateInputRef.current.showPicker()}
                  >
                    <span>{targetDateLabel}</span>
                    <CalendarDays size={18} aria-hidden="true" />
                  </button>
                </div>
                {seasonContext && (
                  <span className="text-[10px] font-mono text-cyan-300 whitespace-nowrap">
                    季節目安: {seasonContext.label}（対象日付から自動）
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="col-span-2 lg:col-span-4 mb-2 text-xs font-bold text-slate-400 text-center">
                ▼ 検索するカテゴリを選択してください
              </div>
              {categories.map((cat) => (
                <label
                  key={cat.id}
                  className={`
                    relative flex items-center justify-center p-4 rounded-xl cursor-pointer border-2 border-b-4 transition-all duration-100 group overflow-hidden select-none active:border-b-2 active:translate-y-0.5
                    ${cat.checked
                      ? 'bg-white text-black border-slate-300'
                      : 'bg-[#1e293b] text-slate-400 border-[#0f172a] hover:bg-[#334155]'
                    }
                  `}
                >
                  <input
                    type="checkbox"
                    className="hidden"
                    checked={cat.checked}
                    onChange={() => toggleCategory(cat.id)}
                  />
                  {cat.checked && (
                    <div className="absolute top-2 right-2 bg-white text-blue-600 rounded-full p-0.5 shadow-sm">
                      <CheckCircle2 size={12} strokeWidth={4} />
                    </div>
                  )}
                  <div className="text-center">
                    <div className={`text-2xl mb-2 ${cat.checked ? 'scale-110' : 'opacity-70 grayscale'} `}>
                      {cat.icon}
                    </div>
                    <div className="text-[11px] font-bold tracking-wider">
                      {cat.label}
                    </div>
                  </div>
                </label>
              ))}
            </div>

            <div className="text-xs text-slate-500 text-center font-mono">
              現在の検索クエリ: {categories.filter(c => c.checked).map(c => c.keywords).join(' ') || "なし"} (対象日付: {targetDate})
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="text-xs font-bold text-purple-300 text-center">
              ▼ 自由入力：描きたいテーマや、ニュースのURLを自由に入力してください (<span className="text-blue-400">URLからの自動読み込みに対応</span>)
            </div>
            <p className="material-direction-help">素材名や現在の画像番号で、使う・使わない、誰が持つ・何をするかを指定できます。画風も「通常・POP・水彩・劇画・スケッチ・ちびギャグ」をコマごとに指定できます（例：2コマ目はPOP、4コマ目は劇画）。<br />通常のChatGPT制作は4～8コマで、未指定なら内容に合わせて決めます。複数ページ制作では承認したページごとの1～8コマ指定を引き継ぎます。Geminiは4コマです。大コマ・縦長・タチキリ・自然な枠越えも、指定されたページと物語に合わせて使えます。<br />AIが希望をできる範囲で反映し、指定のない部分は内容に合わせて調整します。</p>
            <div className="speech-dictation-field">
              <textarea
                key={MANUAL_TOPIC_FIELD_ID}
                id={MANUAL_TOPIC_FIELD_ID}
                aria-label="自由入力のテーマ・指示"
                value={manualTopic}
                onPaste={e => { e.currentTarget.dataset.topicPaste = '1'; }}
                onChange={e => {
                  const element = e.currentTarget;
                  const inputType = e.nativeEvent?.inputType;
                  const reason = inputType === 'insertFromPaste' || (!inputType && element.dataset.topicPaste === '1') ? 'paste' : 'typing';
                  delete element.dataset.topicPaste;
                  setManualTopic(element.value, {reason, source:'textarea', fieldId:element.id, targetId:e.target.id, inputType, trusted:e.nativeEvent?.isTrusted ?? e.isTrusted});
                }}
                onBlur={e => { delete e.currentTarget.dataset.topicPaste; flushManualTopicChanges?.(); }}
                placeholder="例：&#13;&#10;・最近のAI技術の進化について&#13;&#10;・近所の猫が可愛かった話&#13;&#10;・https://example.com/news/12345&#13;&#10;&#13;&#10;※WebサイトのURLを入力すると、AIがそのページの内容を読み込んで漫画化します。&#13;&#10;ニュース記事を直接コピー＆ペーストするか、作りたいお話のイメージを文章で入力してください。"
                style={{ color: '#ffffff', backgroundColor: '#0f1115' }}
                rows={10}
                className="w-full bg-[#0f1115] border-2 border-purple-900/50 rounded-xl p-6 pb-16 text-base text-white focus:border-purple-500 focus:shadow-md outline-none placeholder-slate-500 font-medium leading-relaxed resize-none"
              />
              <SpeechDictationButton
                provider={isOpenAIEngine ? 'openai' : 'gemini'}
                disabled={isSearching || isAnalyzing}
                onText={text => setManualTopic(current => appendDictatedText(current, text), {reason:'voice',source:'dictation'})}
              />
            </div>
            <p className="text-xs text-slate-400 text-right">音声入力ボタンを押すと録音を開始し、止めると{isOpenAIEngine ? 'OpenAI' : 'Gemini'} APIで文字起こしします（有料）。結果は上の欄で編集できます。</p>
            <details className="mt-3 rounded-lg border border-purple-900/50 bg-black/20 px-3 py-2 text-sm text-slate-200">
              <summary className="cursor-pointer font-semibold text-purple-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-400">
                構図・カメラの記入例
              </summary>
              <div className="space-y-2 pt-2 leading-relaxed">
                <p>自由入力にコマ番号を付け、カメラの位置と向き、画面に入れる範囲、見せたい物や反応を書きます。</p>
                <dl className="space-y-2 text-xs leading-relaxed text-slate-300">
                  <div>
                    <dt className="font-semibold text-slate-100">場所を伝える</dt>
                    <dd>1コマ目。人物の右後方、高い位置から見下ろす引き。全身と、その先の橋の入口を一緒に入れる。</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-100">反応を見せる</dt>
                    <dd>2コマ目。左後方、肩より低い位置から軽く見上げる。望遠で肩から上に寄り、呼び声の方へ振り返る横顔を見せる。</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-100">動きの勢いを出す</dt>
                    <dd>3コマ目。左前方、膝の高さから見上げる広角。画面を少し右に傾け、滑る靴先だけに短いモーションブラーを入れる。</dd>
                  </div>
                  {isOpenAIEngine && (
                    <div>
                      <dt className="font-semibold text-slate-100">隣のコマに手が届く</dt>
                      <dd>3コマ目。右前方の低い位置から広角で、伸ばす右手を手前へ。肩を3コマ目に残し、袖から続く一つの右手を4コマ目の手すりより手前に置く。指先は5本とも見せる。</dd>
                    </div>
                  )}
                </dl>
              </div>
            </details>
          </div>
        )}

        <div className="scenario-settings-grid flex flex-col md:flex-row gap-4">
          <div className={`flex-1 p-3 rounded-xl border ${(bg360Image && bg360Enabled) ? 'bg-[#050a14] border-cyan-500/30' : 'bg-[#050505] border-gray-700/50'}`}>
            <label className="text-xs font-bold mb-2 block flex items-center gap-1" style={{ color: (bg360Image && bg360Enabled) ? '#67e8f9' : '#ffffff' }}>
              <Globe size={14} />
              {bg360Image
                ? (bg360Enabled ? '🌐 360°背景 (ON)' : '指定場所（背景の指定）')
                : '指定場所（背景の指定）'
              }
              <span className="text-[10px] font-normal ml-auto flex items-center gap-2">
                {is360Analyzing && (
                  <span className="text-yellow-400 animate-pulse flex items-center gap-1"><Loader2 size={10} className="animate-spin" /> 解析中...</span>
                )}
                {bg360Image && (
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      setBg360Enabled(!bg360Enabled);
                      showStatus(bg360Enabled ? '360°背景をOFFにしました（手入力が優先されます）' : '360°背景をONにしました');
                    }}
                    className={`px-3 py-1 rounded-md border text-[11px] font-bold transition-all ${
                      bg360Enabled
                        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 hover:bg-red-500/20 hover:text-red-300 hover:border-red-500/40'
                        : 'bg-green-500/10 text-green-400 border-green-500/30 hover:bg-green-500/20'
                    }`}
                    title={bg360Enabled ? 'クリックで360°背景をOFF → 自由入力に切り替え' : 'クリックで360°背景をON → パノラマビューアーに切り替え'}
                  >
                    {bg360Enabled ? '🌐 ON → OFFにする' : '🌐 OFF → ONにする'}
                  </button>
                )}
                {!bg360Image && (
                  <span className="text-gray-500">※空欄ならAIが内容から具体的な舞台を設計</span>
                )}
              </span>
            </label>

            {bg360Image && bg360Enabled ? (
              <div className="space-y-2">
                <Panorama360Viewer imageSrc={bg360Image} height={160} />
                {bg360Analysis && (
                  <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                    <span className="px-2 py-0.5 rounded bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">📍 {bg360Analysis.location}</span>
                    <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700">☀️ {bg360Analysis.lighting}</span>
                    <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700">{bg360Analysis.spatialType === 'indoor' ? '🏠 室内' : bg360Analysis.spatialType === 'outdoor' ? '🌳 屋外' : '🔀 複合'}</span>
                    {bg360Analysis.mood && <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700">🎭 {bg360Analysis.mood}</span>}
                  </div>
                )}
                <p className="text-[9px] text-slate-600 text-center">ドラッグで回転 / ホイールでズーム</p>
              </div>
            ) : (
              <div className="space-y-2">
                <input
                  type="text"
                  value={customLocation}
                  onChange={(e) => setCustomLocation(e.target.value)}
                  style={{ color: '#ffffff', backgroundColor: '#111111' }}
                  className="w-full p-2 rounded border border-gray-700 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none text-sm font-mono placeholder-gray-600"
                  placeholder="例: 港の就航式会場、雨上がりの駅前広場...（空欄ならAIが内容から設計）"
                />
                <p className="text-[10px] text-slate-500 leading-relaxed">
                  場所だけ指定できます。背景はLocationと明示された時刻・天候の整合だけを保ち、人物の手・腕・小道具と吹き出しの正確さを優先します。
                </p>
              </div>
            )}
          </div>

          <div className="flex-1 bg-[#050505] p-3 rounded-xl border border-purple-500/20">
            <label className="text-xs font-bold text-purple-400 mb-1 block flex items-center gap-1">
              <Sparkles size={14} /> 指定服装（コスチューム指定） <span className="text-[10px] text-gray-500 font-normal ml-auto">※空欄ならAIおまかせ</span>
            </label>
            <input
              type="text"
              value={customOutfit}
              onChange={(e) => setCustomOutfit(e.target.value)}
              style={{ color: '#ffffff', backgroundColor: '#111111' }}
              className="w-full bg-[#111] text-white p-2 rounded border border-gray-700 focus:border-purple-500 focus:ring-1 focus:ring-purple-500 outline-none text-sm placeholder-gray-600 font-mono"
              placeholder="例: キャラシート通り / 全員水着 / ミリタリー装備... (空欄ならAIにおまかせ)"
            />
          </div>
          <div className="punchline-select-card flex-1 bg-[#050505] p-3 rounded-xl border border-yellow-500/20">
            <label className="text-xs font-bold text-yellow-400 mb-1 block flex items-center gap-1">
              <span>🎬</span> ストーリーの結末（オチの方向性）
              <span className="punchline-select-hint">▼ 選択メニュー</span>
            </label>
            <div className="punchline-select-control">
              <select
                value={punchlineType}
                onChange={(e) => setPunchlineType(e.target.value)}
                aria-label="ストーリーの結末を選択"
                aria-describedby="ending-mode-hint"
                className="punchline-select-input w-full appearance-none font-mono"
              >
                <optgroup label="おまかせ">
                  <option value="Auto">🤖 自動 (題材に合わせてギャグ／シリアス)</option>
                </optgroup>
                <optgroup label="シリアス">
                  {SERIOUS_ENDING_OPTIONS.map(({ value, icon, menuLabel }) => (
                    <option key={value} value={value}>{icon} {menuLabel}</option>
                  ))}
                  {DOCUMENTARY_ENDING_OPTIONS.filter(({ value }) => value === 'SeriousDocumentary').map(({ value, menuLabel }) => (
                    <option key={value} value={value}>📰 {menuLabel}</option>
                  ))}
                </optgroup>
                <optgroup label="ギャグ">
                  <option value="GagAuto">🤖 ギャグ内でおまかせ（ギャグの結末から自動選択）</option>
                  {GAG_ENDING_OPTIONS.map(({ value, icon, menuLabel }) => (
                    <option key={value} value={value}>{icon} {menuLabel}</option>
                  ))}
                  {DOCUMENTARY_ENDING_OPTIONS.filter(({ value }) => value === 'Documentary').map(({ value, menuLabel }) => (
                    <option key={value} value={value}>📰 {menuLabel}</option>
                  ))}
                </optgroup>
              </select>
              <ChevronDown size={20} strokeWidth={3} className="punchline-select-chevron" aria-hidden="true" />
            </div>
            <p id="ending-mode-hint" aria-live="polite" style={{ fontSize: '10px', lineHeight: 1.5, margin: '6px 0' }} className="text-slate-400">{getEndingModeHint(punchlineType)}</p>
            <label className="mt-2 flex items-center gap-2 text-xs text-slate-300 cursor-pointer"
              style={{ fontSize: '12px', display: 'flex', alignItems: 'center', gap: '6px', marginTop: '8px' }}>
              <input type="checkbox" checked={mosaicCopyrightedCharacters}
                disabled={isRenderOptionsLocked}
                onChange={(event) => setMosaicCopyrightedCharacters(event.target.checked)} />
              <span>版権キャラクターにモザイクをかける</span>
            </label>
          </div>
        </div>

        {!isOpenAIEngine && (
          <div className="gemini-scenario-model-card -mt-3 flex min-w-0 items-center gap-2 overflow-hidden rounded border border-cyan-500/20 bg-[#050505] px-3 py-1 text-[10px] leading-tight text-slate-300">
            <span className="shrink-0 font-bold text-cyan-300">🧠 {GEMINI_SCENARIO_MODEL_INFO.label}</span>
            <span className="truncate">{GEMINI_SCENARIO_MODEL_INFO.description}</span>
            <span className="ml-auto shrink-0 text-cyan-100">Google公式参考単価（{GEMINI_SCENARIO_PRICE_SNAPSHOT_DATE}時点）：入力 ${GEMINI_SCENARIO_MODEL_INFO.inputPriceUsdPerM.toFixed(2)} / 出力 ${GEMINI_SCENARIO_MODEL_INFO.outputPriceUsdPerM.toFixed(2)} USD / 100万トークン</span>
          </div>
        )}

        {/* EXECUTE BUTTON */}
        <button
          ref={scenarioActionRef}
          onClick={generateScenarioFromNews}
          disabled={isSearching || currentStep < 2 || isAnalyzing}
          aria-current={currentStep === 2 ? 'step' : undefined}
          className={`primary-step-action primary-step-action-neutral-edge w-full relative py-6 rounded-xl font-black text-xl flex items-center justify-center gap-4 border-b-[6px] active:border-b-0 active:translate-y-[6px] transition-all disabled:opacity-50 disabled:grayscale disabled:border-none disabled:cursor-not-allowed group/gen shadow-xl ${currentStep === 2 && !isSearching ? 'next-step-gentle-pulse' : ''}`}
        >
          {isSearching ? (
            <>
              <Loader2 size={24} className="animate-spin" />
              <span className="animate-pulse">SCENARIO GENERATING...</span>
            </>
          ) : (
            <>
              <Zap size={24} className="fill-yellow-400 text-black" />
              <span>シナリオ作成を実行 (STEP 2)</span>
              <ArrowRight size={24} className="opacity-60" />
            </>
          )}
        </button>
      </div>

      {/* RESULT & LOG AREA */}
      <div className="space-y-4 mt-6">
        {/* Log */}
        <div ref={scenarioProgressRef} className="mt-4">
          <ThinkingLog thought={scenarioThought} placeholder="> STEP2を実行すると、進捗と終了時間をここに表示します。" />
        </div>

        {!isSearching && (
          <>
            <div className="flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <span className="px-2 bg-[#0f1115] text-xs font-bold text-slate-400 w-fit rounded">
              ▼ 生成されたシナリオ (自由に編集・書き換えができます)
            </span>
            <span className="editable-field-badge">✎ 編集できます</span>
            {styleJson && scenario && scenario.length > 20 && (
              <span className="px-2 py-0.5 rounded bg-purple-900/50 text-purple-300 text-[10px] font-bold border border-purple-500/30 flex items-center gap-1 shadow-sm">
                <Sparkles size={10} /> 作風適用済: {styleJson.style_name}
              </span>
            )}
          </div>
          <p id="scenario-edit-help" className="field-edit-help">台詞・表情・動作・コマ割りなどを、この白い欄で編集できます。台本の書式を保って修正し、STEP3で指示文を構築し直してください。</p>
          <textarea
            key={SCENARIO_FIELD_ID}
            id={SCENARIO_FIELD_ID}
            aria-label="生成されたシナリオ"
            aria-describedby="scenario-edit-help"
            value={scenario}
            onChange={(e) => setScenario(e.target.value)}
            style={{ color: '#ffffff', backgroundColor: '#000000', opacity: 1 }}
            className="w-full min-h-[200px] p-6 rounded-2xl text-base border-2 border-slate-700/50 focus:border-blue-500 focus:shadow-md outline-none leading-relaxed resize-y font-medium placeholder-slate-700 font-mono"
            placeholder="ここに生成されたシナリオが表示されます。💡 他のアプリ（Story Maker等）で作成したシナリオをここに直接貼り付けて進めることもできます。（貼り付ける際は Topic: / Location: / Outfit: / Punchline: / Scenario: などの形式に合わせてください）"
          />
          <div className="mt-2 relative z-50">
            <button
              onClick={() => {
                navigator.clipboard.writeText(scenario);
                setIsScenarioCopied(true);
                setTimeout(() => setIsScenarioCopied(false), 2000);
              }}
              disabled={!scenario}
              className={`w-full ${isScenarioCopied ? 'bg-green-600' : 'bg-slate-800 hover:bg-slate-700'} text-white font-bold py-4 rounded-xl flex items-center justify-center gap-2 transition-all border border-white/10 disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              {isScenarioCopied ? <CheckCircle2 size={20} /> : <Copy size={20} />}
              {isScenarioCopied ? "コピー完了" : "📋 シナリオをコピー"}
            </button>
          </div>
        </div>

        {/* シナリオ強化パネル */}
        {scenario && scenario.length > 20 && (<div style={{ marginTop: '8px' }} className={`mt-2 border rounded-lg overflow-hidden transition-all duration-300 ${
          scenario && scenario.length > 20 
            ? 'border-orange-500/30' 
            : 'border-slate-700/30 blur-[2px] opacity-40 grayscale pointer-events-none'
        }`}>
          <button
            ref={scenarioEnhanceToggleRef}
            aria-expanded={isEnhancePanelOpen}
            disabled={enhancementControlsDisabled}
            className="w-full flex items-center justify-between px-4 py-3 bg-orange-900/25 hover:bg-orange-900/50 transition-all duration-150 cursor-pointer border-l-4 border-orange-500 hover:border-orange-400 group/enhance-hdr"
            onClick={() => scenario && scenario.length > 20 && setIsEnhancePanelOpen(!isEnhancePanelOpen)}
          >
            <div className="flex items-center gap-2">
              <span className="text-base">🔥</span>
              <span className="text-base font-black tracking-wide text-orange-200 group-hover/enhance-hdr:text-orange-100 transition-colors">シナリオ強化</span>
              <span className="text-xs font-bold text-orange-400/70 hidden sm:inline">Scenario Enhance</span>
              {originalScenario && <span className="text-[9px] bg-slate-600/30 text-slate-300 px-1.5 py-0.5 rounded-full border border-slate-500/30 font-bold">元台本保存済み</span>}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-orange-400 group-hover/enhance-hdr:text-orange-300 transition-colors">
                {!(scenario && scenario.length > 20) ? 'シナリオ生成後に使用可能' : isEnhancePanelOpen ? '▲ クリックで閉じる' : '▼ クリックで開く'}
              </span>
              <ChevronDown size={18} className={`text-orange-400 group-hover/enhance-hdr:text-orange-300 transition-all duration-300 ${isEnhancePanelOpen ? 'rotate-180' : ''}`} />
            </div>
          </button>

          {isEnhancePanelOpen && scenario && scenario.length > 20 && (
            <div className="p-4 bg-orange-950/10 space-y-3">
              <p className="text-[11px] text-orange-200/70 leading-relaxed">
                選択した項目を部分編集し、元の台本と比較します。人物・画風・話の退行や改善不足を確認し、改善できなければ元の台本を保持します。候補作成と比較に文章APIを使い、追加料金がかかります。比較結果は下のログで確認できます。<br/>
                <span className="text-orange-300 font-bold">💡 「セリフ書換」は実際の発話を変更し、「{isSeriousEnhancementMode ? 'シリアス演出' : 'ギャグ演出'}」はセリフを保ったまま{isSeriousEnhancementMode ? '緊張・間・結末' : '間とリアクション'}を整えます。</span>
              </p>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <label className={`relative flex items-center justify-center p-3 rounded-xl cursor-pointer border-2 border-b-4 transition-all duration-100 group overflow-hidden select-none active:border-b-2 active:translate-y-0.5 ${
                  enhanceExpressions ? 'bg-white text-black border-slate-300' : 'bg-[#1e293b] text-slate-400 border-[#0f172a] hover:bg-[#334155]'
                }`}>
                  <input type="checkbox" className="hidden" checked={enhanceExpressions} onChange={() => setEnhanceExpressions(!enhanceExpressions)} />
                  {enhanceExpressions && (
                    <div className="absolute top-2 right-2 bg-white text-blue-600 rounded-full p-0.5 shadow-sm">
                      <CheckCircle2 size={12} strokeWidth={4} />
                    </div>
                  )}
                  <div className="text-center">
                    <div className={`text-2xl mb-1 ${enhanceExpressions ? 'scale-110' : 'opacity-70 grayscale'}`}>😱</div>
                    <div className="text-[11px] font-bold tracking-wider">表情追加</div>
                    <div className="text-[9px] opacity-70 mt-1">大げさなリアクション</div>
                  </div>
                </label>

                <label className={`relative flex items-center justify-center p-3 rounded-xl cursor-pointer border-2 border-b-4 transition-all duration-100 group overflow-hidden select-none active:border-b-2 active:translate-y-0.5 ${
                  enhanceBodyLang ? 'bg-white text-black border-slate-300' : 'bg-[#1e293b] text-slate-400 border-[#0f172a] hover:bg-[#334155]'
                }`}>
                  <input type="checkbox" className="hidden" checked={enhanceBodyLang} onChange={() => setEnhanceBodyLang(!enhanceBodyLang)} />
                  {enhanceBodyLang && (
                    <div className="absolute top-2 right-2 bg-white text-blue-600 rounded-full p-0.5 shadow-sm">
                      <CheckCircle2 size={12} strokeWidth={4} />
                    </div>
                  )}
                  <div className="text-center">
                    <div className={`text-2xl mb-1 ${enhanceBodyLang ? 'scale-110' : 'opacity-70 grayscale'}`}>🤸</div>
                    <div className="text-[11px] font-bold tracking-wider">身体強化</div>
                    <div className="text-[9px] opacity-70 mt-1">全身で感情を表現</div>
                  </div>
                </label>

                <label className={`relative flex items-center justify-center p-3 rounded-xl cursor-pointer border-2 border-b-4 transition-all duration-100 group overflow-hidden select-none active:border-b-2 active:translate-y-0.5 ${
                  enhanceEffects ? 'bg-white text-black border-slate-300' : 'bg-[#1e293b] text-slate-400 border-[#0f172a] hover:bg-[#334155]'
                }`}>
                  <input type="checkbox" className="hidden" checked={enhanceEffects} onChange={() => setEnhanceEffects(!enhanceEffects)} />
                  {enhanceEffects && (
                    <div className="absolute top-2 right-2 bg-white text-blue-600 rounded-full p-0.5 shadow-sm">
                      <CheckCircle2 size={12} strokeWidth={4} />
                    </div>
                  )}
                  <div className="text-center">
                    <div className={`text-2xl mb-1 ${enhanceEffects ? 'scale-110' : 'opacity-70 grayscale'}`}>✨</div>
                    <div className="text-[11px] font-bold tracking-wider">演出強化</div>
                    <div className="text-[9px] opacity-70 mt-1">照明効果やVFX</div>
                  </div>
                </label>

                <label className={`relative flex items-center justify-center p-3 rounded-xl cursor-pointer border-2 border-b-4 transition-all duration-100 group overflow-hidden select-none active:border-b-2 active:translate-y-0.5 ${
                  enhanceBackgrounds ? 'bg-white text-black border-slate-300' : 'bg-[#1e293b] text-slate-400 border-[#0f172a] hover:bg-[#334155]'
                }`}>
                  <input type="checkbox" className="hidden" checked={enhanceBackgrounds} onChange={() => setEnhanceBackgrounds(!enhanceBackgrounds)} />
                  {enhanceBackgrounds && (
                    <div className="absolute top-2 right-2 bg-white text-blue-600 rounded-full p-0.5 shadow-sm">
                      <CheckCircle2 size={12} strokeWidth={4} />
                    </div>
                  )}
                  <div className="text-center">
                    <div className={`text-2xl mb-1 ${enhanceBackgrounds ? 'scale-110' : 'opacity-70 grayscale'}`}>🏙️</div>
                    <div className="text-[11px] font-bold tracking-wider">背景強化</div>
                    <div className="text-[9px] opacity-70 mt-1">描写を詳細化</div>
                  </div>
                </label>

                <label className={`relative flex items-center justify-center p-3 rounded-xl cursor-pointer border-2 border-b-4 transition-all duration-100 group overflow-hidden select-none active:border-b-2 active:translate-y-0.5 ${
                  enhanceCameraWork ? 'bg-white text-black border-slate-300' : 'bg-[#1e293b] text-slate-400 border-[#0f172a] hover:bg-[#334155]'
                }`}>
                  <input type="checkbox" className="hidden" checked={enhanceCameraWork} onChange={() => setEnhanceCameraWork(!enhanceCameraWork)} />
                  {enhanceCameraWork && (
                    <div className="absolute top-2 right-2 bg-white text-blue-600 rounded-full p-0.5 shadow-sm">
                      <CheckCircle2 size={12} strokeWidth={4} />
                    </div>
                  )}
                  <div className="text-center">
                    <div className={`text-2xl mb-1 ${enhanceCameraWork ? 'scale-110' : 'opacity-70 grayscale'}`}>📷</div>
                    <div className="text-[11px] font-bold tracking-wider">カメラワーク</div>
                    <div className="text-[9px] opacity-70 mt-1">アオリ・俯瞰等</div>
                  </div>
                </label>

                <label className={`relative flex items-center justify-center p-3 rounded-xl cursor-pointer border-2 border-b-4 transition-all duration-100 group overflow-hidden select-none active:border-b-2 active:translate-y-0.5 ${
                  enhanceDialogue ? 'bg-white text-black border-slate-300' : 'bg-[#1e293b] text-slate-400 border-[#0f172a] hover:bg-[#334155]'
                }`}>
                  <input type="checkbox" className="hidden" checked={enhanceDialogue} onChange={() => setEnhanceDialogue(!enhanceDialogue)} />
                  {enhanceDialogue && (
                    <div className="absolute top-2 right-2 bg-white text-blue-600 rounded-full p-0.5 shadow-sm">
                      <CheckCircle2 size={12} strokeWidth={4} />
                    </div>
                  )}
                  <div className="text-center">
                    <div className={`text-2xl mb-1 ${enhanceDialogue ? 'scale-110' : 'opacity-70 grayscale'}`}>💬</div>
                    <div className="text-[11px] font-bold tracking-wider">セリフ書換</div>
                    <div className="text-[9px] opacity-70 mt-1">人物らしい言葉と間</div>
                  </div>
                </label>

                <label className={`relative flex items-center justify-center p-3 rounded-xl cursor-pointer border-2 border-b-4 transition-all duration-100 group overflow-hidden select-none active:border-b-2 active:translate-y-0.5 ${
                  enhanceGag ? 'bg-white text-black border-slate-300' : 'bg-[#1e293b] text-slate-400 border-[#0f172a] hover:bg-[#334155]'
                }`}>
                  <input type="checkbox" className="hidden" checked={enhanceGag} onChange={() => setEnhanceGag(!enhanceGag)} />
                  {enhanceGag && (
                    <div className="absolute top-2 right-2 bg-white text-blue-600 rounded-full p-0.5 shadow-sm">
                      <CheckCircle2 size={12} strokeWidth={4} />
                    </div>
                  )}
                  <div className="text-center">
                    <div className={`text-2xl mb-1 ${enhanceGag ? 'scale-110' : 'opacity-70 grayscale'}`}>🎭</div>
                    <div className="text-[11px] font-bold tracking-wider">{enhancementDirectionLabel}</div>
                    <div className="text-[9px] opacity-70 mt-1">{enhancementDirectionDescription}</div>
                  </div>
                </label>

                <button
                  type="button"
                  aria-pressed={allEnhancementCategoriesSelected}
                  onClick={() => {
                        const selectAllEnhancementCategories = !allEnhancementCategoriesSelected;
                        setEnhanceExpressions(selectAllEnhancementCategories);
                        setEnhanceBodyLang(selectAllEnhancementCategories);
                        setEnhanceEffects(selectAllEnhancementCategories);
                        setEnhanceBackgrounds(selectAllEnhancementCategories);
                        setEnhanceCameraWork(selectAllEnhancementCategories);
                        setEnhanceDialogue(selectAllEnhancementCategories);
                        setEnhanceGag(selectAllEnhancementCategories);
                  }}
                  className={`relative flex items-center justify-center p-3 rounded-xl cursor-pointer border-2 border-b-4 transition-all duration-100 overflow-hidden select-none active:border-b-2 active:translate-y-0.5 ${
                        allEnhancementCategoriesSelected
                          ? 'bg-lime-300 text-slate-950 border-lime-100 hover:bg-lime-200 shadow-[0_0_18px_rgba(190,242,100,0.75)]'
                          : 'bg-slate-800 text-slate-100 border-slate-500 hover:bg-slate-700'
                  }`}
                >
                  <div className="text-center">
                        <div className="text-2xl mb-1">{allEnhancementCategoriesSelected ? '✓' : '✦'}</div>
                        <div className="text-[11px] font-bold tracking-wider">
                          {allEnhancementCategoriesSelected ? '全選択中（全カテゴリを解除）' : '全カテゴリを選択'}
                        </div>
                        <div className="text-[9px] opacity-70 mt-1">
                          {allEnhancementCategoriesSelected ? 'もう一度押すと全解除' : '7項目をまとめて選択'}
                        </div>
                  </div>
                </button>
              </div>

              <div className="text-xs text-orange-200/80 text-center font-mono py-1.5 bg-black/20 border border-white/5 rounded-md">
                強化対象: {[enhanceExpressions && "表情", enhanceBodyLang && "身体", enhanceEffects && "演出", enhanceBackgrounds && "背景", enhanceCameraWork && "カメラ", enhanceDialogue && "セリフ", enhanceGag && enhancementDirectionLabel].filter(Boolean).join(" / ") || "未選択"}
              </div>

              <div className="flex gap-2">
                <button
                  ref={scenarioEnhanceActionRef}
                  className="flex-1 bg-orange-600 hover:bg-orange-500 disabled:bg-slate-700 disabled:opacity-50 text-white font-bold py-2 rounded-lg flex items-center justify-center gap-2 transition-all text-sm"
                  onClick={enhanceScenario}
                  disabled={enhancementControlsDisabled || isEnhancing || !(enhanceExpressions || enhanceBodyLang || enhanceEffects || enhanceBackgrounds || enhanceCameraWork || enhanceDialogue || enhanceGag)}
                >
                  {isEnhancing ? (
                    <><Loader2 size={16} className="animate-spin" /> 強化中...</>
                  ) : (
                    <><Zap size={16} className="fill-yellow-300 text-black" /> シナリオ強化実行</>
                  )}
                </button>

                <button
                  className={`py-2 px-4 rounded-lg flex items-center justify-center gap-1 transition-all text-sm font-bold ${
                    originalScenario 
                      ? 'bg-red-800/60 hover:bg-red-700/60 text-red-200 border border-red-500/30' 
                      : 'bg-slate-800 text-slate-600 border border-slate-700/30 cursor-not-allowed'
                  }`}
                  onClick={revertScenario}
                  disabled={isEnhancing || !originalScenario}
                >
                  ↩️ 強化前に戻す
                </button>
              </div>

              {(isEnhancing || enhanceLog) && <div ref={scenarioEnhanceProgressRef}>
                <ThinkingLog thought={enhanceLog} placeholder="> シナリオ強化を開始しています..." />
              </div>}
            </div>
          )}
            </div>)}
          </>
        )}
      </div>
      </div>
    </section>
  );
}
