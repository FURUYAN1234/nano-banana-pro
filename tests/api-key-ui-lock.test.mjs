import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const readSource = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('connection badge stays informational without an added switching action', async () => {
  const header = await readSource('../src/components/SystemHeader.jsx');
  const app = await readSource('../src/App.jsx');
  assert.doesNotMatch(header, /onChangeApiKey|API接続を変更/);
  assert.doesNotMatch(app, /onChangeApiKey/);
});

test('both API dialogs group the operation and provider PDFs under a deployment base path', async () => {
  const { createServer } = await import('vite');
  const { default: React } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const server = await createServer({ configFile: false, base: '/nano-banana-pro/', appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
  try {
    const { default: ApiKeyModal } = await server.ssrLoadModule('/src/components/ApiKeyModal.jsx');
    for (const provider of ['google', 'openai']) {
      const html = renderToStaticMarkup(React.createElement(ApiKeyModal, {isOpen: true, provider}));
      assert.match(html, /href="https:\/\/platform.openai.com\/api-keys"/);
      assert.match(html, /ページ内メモリに保持し、認証・API実行時に選択した提供元へ送信します/);
      assert.doesNotMatch(html, /外部送信なし/);
      const group = html.match(/<nav[^>]*aria-label="使い方・導入ガイド"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
      assert.ok(group, 'PDF guides stay together in their own navigation group');
      const guides = ['super-furu-ai-4koma-full-manual-2026-10-01.pdf', 'openai-api-beginner-guide-2026-09-30.pdf', 'gemini-api-beginner-guide-2026-10-01.pdf'];
      for (const file of guides) {
        assert.ok(group.includes(`href="/nano-banana-pro/downloads/${file}" target="_blank" rel="noopener noreferrer" class="manual-link-button"`));
      }
      assert.equal((group.match(/SuperFURU-Manga-Skill\.zip/g)||[]).length,1);
      assert.match(group,/漫画シナリオ制作スキルを取得/);
      assert.match(group,/1ページ〜長編のシナリオをAIと相談するためのスキルです。通常の手動制作には必須ではありません。/);
      assert.doesNotMatch(group,/単ページ制作には不要/);
      const skillPdf = 'manga-standalone-skill-guide-ja.pdf';
      assert.ok(group.includes(`href="/nano-banana-pro/downloads/${skillPdf}" download="${skillPdf}"`));
      assert.equal((group.match(/<a /g) || []).length, guides.length + 2);
      assert.ok(group.indexOf(guides[0]) < group.indexOf(guides[1]));
      assert.ok(group.indexOf(guides[1]) < group.indexOf(guides[2]));
      assert.ok(group.indexOf(guides[2]) < group.indexOf('SuperFURU-Manga-Skill.zip'));
    }
    const { FiveAppSkillDownloadLink } = await server.ssrLoadModule('/src/components/MangaSkillDownloadLink.jsx');
    const five = renderToStaticMarkup(React.createElement(FiveAppSkillDownloadLink));
    for (const name of ['物語バズメーカー', 'AI Story Maker', 'AI Character Sheet Maker', 'Super FURU AI 4-koma System', 'AI Comic Translation Tool']) {
      assert.ok(five.includes(name));
    }
    const zip = five.indexOf('https://drive.google.com/file/d/1cX8apE5aQYUSWFZt4WlA2XmlQBr7xMsd/view');
    const pdfLink = five.indexOf('href="/nano-banana-pro/downloads/manga-five-app-skill-guide-ja.pdf" download="manga-five-app-skill-guide-ja.pdf"');
    assert.ok(zip >= 0 && pdfLink > zip, 'five-app PDF is below the ZIP and downloads under the deployment base path');
    const pdf = await readFile(new URL('../public/downloads/openai-api-beginner-guide-2026-09-30.pdf', import.meta.url));
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  } finally {
    await server.close();
  }
});

test('API key modal does not label an unverified key as a running engine', async () => {
  const source = await readSource('../src/components/ApiKeyModal.jsx');

  assert.match(source, /whitespace-pre-wrap break-words/);
  assert.match(source, /verify|讀懆ｨｼ|検証/i);
});

test('main UI receives an empty API key while an API modal is open', async () => {
  const source = await readSource('../src/App.jsx');

  assert.match(source, /const apiKeyForUnlockedUi = isMainLocked \? "" : apiKey;/);
  assert.match(source, /<ControlBar[\s\S]*?apiKey=\{apiKeyForUnlockedUi\}/);
  assert.match(source, /<SystemHeader[\s\S]*?apiKey=\{apiKeyForUnlockedUi\}/);
  assert.match(source, /<Step1Panel[\s\S]*?apiKey=\{apiKeyForUnlockedUi\}/);
});

test('verified in-memory API session restores connected state without replaying preflight', async () => {
  const source = await readSource('../src/hooks/useMangaWorkflow.js');

  assert.match(source, /getApiSessionSnapshot\(\)/);
  assert.doesNotMatch(source, /verifyApiKeyConnection\(savedKey\)/);
  assert.match(source, /credentialPresent/);
});

test('Vite refresh relies on the unified memory session instead of a window bootstrap flag', async () => {
  const source = await readSource('../src/hooks/useMangaWorkflow.js');

  assert.doesNotMatch(source, /API_BOOTSTRAP_WINDOW_FLAG/);
  assert.doesNotMatch(source, /openai-engine-active/);
  assert.doesNotMatch(source, /localStorage\.setItem\([^\n]*api.?key/i);
});

test('transient preflight failure keeps the current session and entered key available for retry', async () => {
  const source = await readSource('../src/hooks/useMangaWorkflow.js');

  assert.match(source, /verification\.failureKind === 'transient'/);
  const transientBranch = source.slice(source.indexOf("verification.failureKind === 'transient'"));
  assert.doesNotMatch(transientBranch.slice(0, transientBranch.indexOf('return verification;')), /clearApiSession/);
});

test('a missing in-memory OpenAI key reopens the modal without clearing manga work', async () => {
  const source = await readSource('../src/hooks/useMangaWorkflow.js');

  assert.match(source, /errMsg\.includes\([\s\S]*?setShowModal\(true\)/);
});
