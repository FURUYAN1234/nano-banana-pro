import React from 'react';
import {
  OPENAI_SCENARIO_MODEL_OPTIONS,
  OPENAI_SCENARIO_PRICE_SNAPSHOT_DATE,
  OPENAI_VISION_MODEL_IDS,
} from '../lib/openai-model-routes.js';

const MODEL_CHOICES = [
  { step: 'STEP1', purpose: '素材の画像解析', value: 'analysisModelId', setter: 'setAnalysisModelId', vision: true },
  { step: 'STEP2', purpose: 'シナリオ生成・強化', value: 'scenarioModelId', setter: 'setScenarioModelId' },
  { step: 'STEP3', purpose: '描画指示の構築・確認', value: 'promptModelId', setter: 'setPromptModelId' },
  { step: 'STEP4', purpose: '生成後の修正要否の判断', value: 'repairDecisionModelId', setter: 'setRepairDecisionModelId', vision: true },
];

export default function ModelSelectionPanel({
  analysisModelId, setAnalysisModelId,
  scenarioModelId, setScenarioModelId,
  promptModelId, setPromptModelId,
  repairDecisionModelId, setRepairDecisionModelId,
  disabled = false,
}) {
  const values = { analysisModelId, scenarioModelId, promptModelId, repairDecisionModelId };
  const setters = { setAnalysisModelId, setScenarioModelId, setPromptModelId, setRepairDecisionModelId };
  return (
    <section className="model-selection-panel" aria-label="制作前のOpenAIモデル選択">
      <h2>🧠 使用モデルを選ぶ</h2>
      <div className="model-selection-grid">
        {MODEL_CHOICES.map(({ step, purpose, value, setter, vision }) => {
          const controlId = `model-${step.toLowerCase()}`;
          const options = OPENAI_SCENARIO_MODEL_OPTIONS.filter(({ id }) => !vision || OPENAI_VISION_MODEL_IDS.includes(id));
          const selected = options.find(option => option.id === values[value]);
          return (
            <div className="model-selection-card" key={step}>
              <label htmlFor={controlId}>{step} · {purpose}</label>
              <select
                id={controlId}
                className="scenario-model-select-input"
                value={values[value]}
                onChange={event => setters[setter](event.target.value)}
                disabled={disabled}
                aria-describedby={selected ? `${controlId}-price` : undefined}
              >
                {options.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
              </select>
              {selected && (
                <p id={`${controlId}-price`} className="model-selection-note">
                  入力 ${selected.inputPriceUsdPerM} / キャッシュ読取 ${selected.cachedInputPriceUsdPerM} / 出力 ${selected.outputPriceUsdPerM}
                </p>
              )}
            </div>
          );
        })}
      </div>
      <p className="model-selection-note">画像生成後の一次検査にはSTEP1の選択モデルを使います。STEP4は修正候補や、身体の重なり・実在物・再登場・利用者の指摘などの確認対象について原稿と台本を見比べます。確認対象がある場合は一次検査に指摘がなくても判断し、追加のAPI料金がかかります。描き直す場合は選択中の画像モデルを使います。</p>
      <p className="model-selection-note">表示は{OPENAI_SCENARIO_PRICE_SNAPSHOT_DATE}時点のStandard短文単価（USD/100万トークン）。GPT-6.3 Astraは入力が272,000トークンを超えると、要求全体の入力・キャッシュが2倍、出力が1.5倍になります。</p>
    </section>
  );
}
