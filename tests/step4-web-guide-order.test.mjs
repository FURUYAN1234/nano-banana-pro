import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

// Nested help disclosures have their own closing tags.
function webSection(html) {
  const start = html.indexOf('<details class="web-prompt-disclosure">');
  assert.notEqual(start, -1);
  let depth = 0;
  for (const match of html.slice(start).matchAll(/<\/?details\b[^>]*>/g)) {
    depth += match[0].startsWith('</') ? -1 : 1;
    if (!depth) return html.slice(start, start + match.index + match[0].length);
  }
  assert.fail('Web disclosure is not closed');
}
test('ChatGPT Web disclosure starts closed and contains every manual action, leaving API generation outside', async () => {
  const server = await createServer({ appType: 'custom', logLevel: 'silent', server: { middlewareMode: true } });
  try {
    const { default: Step4Panel } = await server.ssrLoadModule('/src/components/Step4Panel.jsx');
    const props = {
      currentStep: 4, finalPrompt: 'OUTPUT: Single image.', genLog: [],
      policyErrorMsg: '', castList: '', scenario: '', webCopyPartLengths: [9463, 9471, 3833],
    };
    for (const mode of [{ selectedEngine: 'openai' }, { selectedEngine: 'gemini', enableChatGPTMode: true }]) {
      const html = renderToStaticMarkup(React.createElement(Step4Panel, { ...props, ...mode }));
      const disclosure = webSection(html);
      assert.ok(disclosure, 'native details has no open attribute, so it starts closed');
      assert.match(disclosure, /<summary[^>]*>ChatGPTのWebでプロンプトを貼り付け（API節約可能）／4コマ漫画を動画化(?:／1枚絵エモーショナルプロンプト／1枚絵手書き風強化プロンプト)?<\/summary>/);
      for (const text of ['ChatGPT Webへの貼り付け手順', '全文プロンプトを.txtで保存する', 'Web版生成用 制作情報JSONを保存', '制作情報JSONには、現在の素材番号・認識内容', '画像比率修正・アップスケール（web貼り付け時）', '安全基準（ポリシー）に引っかかって画像が出ない場合（web貼り付け時）']) {
        assert.ok(disclosure.includes(text), text);
      }
      assert.doesNotMatch(disclosure, /APIで新しい画像を生成する/);
      assert.ok(disclosure.includes('プロンプトが添付ファイルになった場合でも、環境によりテキストフィールドへ戻せる場合は全文貼付が可能です'));
      assert.doesNotMatch(disclosure, /TXTを使う場合はテキストフィールドへ戻す必要はありません/);
      const metadataHelp = disclosure.indexOf('ChatGPTへ貼り付ける必要はありません。');
      const imageHelp = disclosure.indexOf('画像比率修正・アップスケール（web貼り付け時）');
      const policyHelp = disclosure.indexOf('安全基準（ポリシー）に引っかかって画像が出ない場合（web貼り付け時）');
      assert.ok(metadataHelp >= 0 && imageHelp > metadataHelp && policyHelp > imageHelp);
      const videoHelp = disclosure.indexOf('4コマ漫画を動画化（MiniMax H3/ComfyUI）');
      assert.ok(videoHelp > policyHelp, 'video help is nested after safety help');
      assert.equal((html.match(/aria-controls="video-guide-content"/g) || []).length, 1);
      assert.doesNotMatch(disclosure, /aria-controls="api-settings-content"/);
      assert.equal((html.match(/aria-controls="image-help-content"/g) || []).length, 1);
      assert.match(html.slice(html.indexOf(disclosure) + disclosure.length), /APIで新しい画像を生成する/);
      if (mode.selectedEngine === 'openai') {
        for (const [part, count] of [['1/3', '9,463'], ['2/3', '9,471'], ['3/3', '3,833']]) {
          assert.ok(disclosure.includes(`${part} をコピー（${count}文字）`));
        }
        assert.ok(disclosure.includes('全文を一括コピー'));
        assert.ok(disclosure.includes('22,767文字'));
      }
    }
    const geminiHtml = renderToStaticMarkup(React.createElement(Step4Panel, { ...props, selectedEngine: 'gemini' }));
    const geminiDisclosure = webSection(geminiHtml);
    assert.ok(geminiDisclosure, 'Gemini manual controls also start collapsed');
    assert.ok(geminiHtml.includes('テキスト/思考出力 $7.50'));
    assert.doesNotMatch(geminiHtml, /文字・思考出力は \$3\.00/);
    assert.match(geminiDisclosure, /Gemini Webで手動生成／4コマ漫画を動画化/);
    assert.match(geminiDisclosure, /aria-controls="image-help-content"/);
    assert.match(geminiDisclosure, /安全基準/);
    assert.match(geminiDisclosure, /video-guide-content/);
    assert.doesNotMatch(geminiDisclosure, /api-settings-content|APIで新しい画像/);
    const geminiCopy = [...geminiDisclosure.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)]
      .find(([, , label]) => label.includes('プロンプトをコピーする（Web / Work用）'));
    assert.match(geminiCopy[1], /style="margin:12px 0 16px"/);
    assert.match(geminiHtml, /プロンプトをコピーする（Web \/ Work用）/);
  } finally {
    await server.close();
  }
});

test('Gemini manual AI recheck stays absent; video remains reachable without an API image', async () => {
  const server = await createServer({ appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
  try {
    const { default: Step4Panel } = await server.ssrLoadModule('/src/components/Step4Panel.jsx');
    for (const generatedImage of ['', 'data:image/png;base64,YQ==']) {
      for (const [experimentalEnabled,allowImageQualityRepair] of [[false,false],[false,true],[true,false],[true,true]]) {
        const html = renderToStaticMarkup(React.createElement(Step4Panel, {
          selectedEngine: 'gemini', currentStep: 5, finalPrompt: 'OUTPUT: Single image.',
          genLog: [], policyErrorMsg: '', castList: '', scenario: '', webCopyPartLengths: [],
          generatedImage, allowImageQualityRepair, experimentalEnabled,
        }));
        const review = html.indexOf('AIで画像を再検査');
        assert.equal(review, -1, 'manual AI review is not a user image action');
        assert.doesNotMatch(html, /検査のみ行います（画像再生成なし・解析API課金あり）/);
        const video = html.indexOf('aria-controls="video-guide-content"');
        const webStart = html.indexOf('<details class="web-prompt-disclosure">');
        assert.ok(video > webStart && video < webStart + webSection(html).length,
          'video is inside Web disclosure, accessible without an API image');
        assert.equal((html.match(/aria-controls="video-guide-content"/g) || []).length, 1);
      }
    }
  } finally { await server.close(); }
});

test('API settings stay outside Web help and immediately precede STEP4 with a small gap for every engine', async () => {
  const server = await createServer({ appType: 'custom', logLevel: 'silent', server: { middlewareMode: true } });
  try {
    const { default: Step4Panel } = await server.ssrLoadModule('/src/components/Step4Panel.jsx');
    for (const mode of [{ selectedEngine: 'openai' }, { selectedEngine: 'gemini', enableChatGPTMode: true }, { selectedEngine: 'gemini' }]) {
      const html = renderToStaticMarkup(React.createElement(Step4Panel, {
        currentStep: 4, finalPrompt: 'OUTPUT: Single image.', genLog: [],
        policyErrorMsg: '', castList: '', scenario: '', webCopyPartLengths: [], ...mode,
      }));
      const settings = html.indexOf('aria-controls="api-settings-content"');
      const step4 = html.indexOf('APIで新しい画像を生成する（STEP4）');
      assert.ok(settings >= 0 && settings < step4);
      assert.equal((html.match(/aria-controls="api-settings-content"/g) || []).length, 1);
      assert.match(html.slice(0, settings), /style="margin:0 0 6px"[^>]*><button[^>]*$/);
      assert.doesNotMatch(html.slice(settings, step4), /aria-controls="(?:image-help|video-guide)-content"/);
    }
  } finally {
    await server.close();
  }
});

test('native and ordinary OpenAI pages keep manual AI inspection out of user controls', async () => {
  const server = await createServer({ appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
  try {
    const { default: Step4Panel } = await server.ssrLoadModule('/src/components/Step4Panel.jsx');
    for (const generatedImage of ['', 'data:image/png;base64,YQ==']) {
      for (const experimentalEnabled of [false, true]) {
        const html = renderToStaticMarkup(React.createElement(Step4Panel, {
          selectedEngine: 'openai', currentStep: 5, finalPrompt: 'OUTPUT: Single image.',
          genLog: [], policyErrorMsg: '', castList: '', scenario: '', webCopyPartLengths: [],
          generatedImage, experimentalEnabled, allowImageQualityRepair: true,
        }));
        const review = html.indexOf('AIで画像を再検査');
        assert.equal(review, -1);
        assert.doesNotMatch(html, /検査のみ行います（画像再生成なし・解析API課金あり）/);
      }
    }
  } finally { await server.close(); }
});

test('STEP4 places Web safety help between upscale and video guides with scoped labels', async () => {
  const server = await createServer({ appType: 'custom', logLevel: 'silent', server: { middlewareMode: true } });
  try {
    const { default: Step4Panel } = await server.ssrLoadModule('/src/components/Step4Panel.jsx');
    const html = renderToStaticMarkup(React.createElement(Step4Panel, {
      currentStep: 4, finalPrompt: 'OUTPUT: Single image.', genLog: [],
      policyErrorMsg: '', castList: '', scenario: '', webCopyPartLengths: [],
    }));
    const upscale = html.indexOf('画像比率修正・アップスケール（web貼り付け時）');
    const safety = html.indexOf('安全基準（ポリシー）に引っかかって画像が出ない場合（web貼り付け時）');
    const video = html.indexOf('4コマ漫画を動画化（MiniMax H3/ComfyUI）');
    assert.ok(upscale >= 0 && safety > upscale && video > safety);
    assert.doesNotMatch(html, />FURUの4コマ漫画を動画化（MiniMax H3 \/ ComfyUI）<\/span>/);
  } finally {
    await server.close();
  }
});
