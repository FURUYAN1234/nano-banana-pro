import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

let server, ControlBar, EmergencyStopButton, AutoSaveGuide, AutoSaveSettingsButton, AutoSaveStartDialog, Step4Panel;
before(async () => {
  server = await createServer({ appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
  ({ default: ControlBar, EmergencyStopButton } = await server.ssrLoadModule('/src/components/ControlBar.jsx'));
  ({ default: AutoSaveGuide, AutoSaveSettingsButton, AutoSaveStartDialog } = await server.ssrLoadModule('/src/components/AutoSaveGuide.jsx'));
  ({ default: Step4Panel } = await server.ssrLoadModule('/src/components/Step4Panel.jsx'));
});
after(async () => server?.close());
const descendants = node => !node || typeof node !== 'object' ? [] : [node, ...[node.props?.children].flat(Infinity).flatMap(descendants)];

test('generated image output never duplicates the top-level save settings guide', t => {
  t.mock.method(React, 'useState', () => [null, () => {}]);
  t.mock.method(React, 'useReducer', () => [0, () => {}]);
  t.mock.method(React, 'useEffect', () => {});
  const nodes=descendants(Step4Panel({selectedEngine:'openai',enableOpenAIApi:true,
    generatedImage:'data:image/png;base64,fixture',finalPrompt:'four-panel fixture',genLog:[],webCopyPartLengths:[],generationHistory:[]}));
  assert.equal(nodes.filter(n=>n.type===AutoSaveGuide||n.type===AutoSaveSettingsButton).length,0,
    'The settings guide belongs only to the existing top-level dialog, never below generated images');
  assert.ok(nodes.some(n=>n.type==='button'&&JSON.stringify(n.props.children).includes('PNGを保存')));
  const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
  assert.ok(app.indexOf('<AutoSaveSettingsButton ')<app.indexOf('<main '),'settings remain before STEP1');
  assert.match(app,/<AutoSaveSettingsButton autoSaveVerified=\{autoSaveVerified\}/);
});

test('mode starts require the guide confirmation; cancellation never starts; stop is immediate', t => {
  let pending = null;
  t.mock.method(React, 'useState', () => [pending, value => { pending = value; }]);
  const calls = [];
  const props = { apiKey: 'fixture-not-a-key', isEndlessModeRef: { current: false }, setIsEndlessMode: value => calls.push(['endless', value]), handleFullAutoToggle: () => calls.push(['auto']), onStopApiProcessing: () => calls.push(['stop']), isApiProcessing: true };
  const tree = overrides => ControlBar({ ...props, ...overrides });
  const button = (nodes, needle) => descendants(nodes).find(n => n.type === 'button' && JSON.stringify(n.props.children).includes(needle));
  for (const [needle, mode] of [['全自動モード（フルオート） OFF', 'fullAuto'], ['連続ループ生成 OFF', 'endless']]) {
    calls.length = 0; pending = null;
    button(tree(), needle).props.onClick();
    assert.equal(pending?.mode, mode); assert.equal(calls.length, 0);
    descendants(tree()).find(n => n.props?.mode === mode).props.onCancel();
    assert.equal(pending, null); assert.equal(calls.length, 0);
    button(tree(), needle).props.onClick();
    descendants(tree()).find(n => n.props?.mode === mode).props.onConfirm();
    assert.deepEqual(calls, mode === 'fullAuto' ? [['auto']] : [['endless', true]]);
  }
  calls.length = 0; pending = null;
  button(tree({ isFullAutoMode: true }), '全自動モード（フルオート） ON').props.onClick();
  button(tree({ isEndlessMode: true }), '連続ループ生成 ON').props.onClick();
  EmergencyStopButton(props).props.onClick();
  assert.equal(pending, null);
  assert.deepEqual(calls, [['auto'], ['endless', false], ['stop']]);
});

test('a full-auto reservation stays tied to the manual operation selected before save confirmation', t => {
  let pending = null;
  t.mock.method(React, 'useState', () => [pending, value => { pending = value; }]);
  const requests = [];
  const original = { step: 2 };
  let current = original;
  const props = { apiKey: 'fixture-not-a-key', getManualWorkflowRun: () => current,
    handleFullAutoToggle: run => requests.push(run) };
  const elements = overrides => descendants(ControlBar({ ...props, ...overrides }));
  elements().find(n => n.type === 'button' && JSON.stringify(n.props.children).includes('フルオート） OFF')).props.onClick();
  current = { step: 3 };
  elements().find(n => n.props?.mode === 'fullAuto').props.onConfirm();
  assert.deepEqual(requests, [original]);
  const queued = elements({ fullAutoQueuedStep: 2 }).find(n => n.type === 'button'
    && JSON.stringify(n.props.children).includes('フルオート予約中（STEP2）'));
  assert.equal(queued.props['aria-pressed'], true);
  queued.props.onClick();
  assert.deepEqual(requests, [original, undefined]);
  assert.equal(pending, null);
});

test('mode buttons display their current state rather than the action they would perform', t => {
  t.mock.method(React, 'useState', () => [null, () => {}]);
  const props = { apiKey: 'fixture-not-a-key', isEndlessModeRef: { current: false } };
  const buttons = overrides => descendants(ControlBar({ ...props, ...overrides })).filter(n => n.type === 'button');
  const text = node => JSON.stringify(node.props.children);
  for (const [overrides, expected, pressed] of [
    [{}, ['連続ループ生成 OFF', '全自動モード（フルオート） OFF'], false],
    [{ isEndlessMode: true, isFullAutoMode: true }, ['連続ループ生成 ON', '全自動モード（フルオート） ON'], true],
  ]) {
    const matches = buttons(overrides).filter(node => expected.some(label => text(node).includes(label)));
    assert.equal(matches.length, 2);
    for (const node of matches) assert.equal(node.props['aria-pressed'], pressed);
  }
});

test('shared guide describes ordinary PNG downloads and the manual recovery action', () => {
  const html = renderToStaticMarkup(React.createElement(AutoSaveGuide));
  for(const text of ['制作情報付きのPNG','ブラウザーのダウンロード先','PNGを保存','API不使用'])assert.ok(html.includes(text),text);
  assert.doesNotMatch(html,/親フォルダー|ZIP/);
  assert.doesNotMatch(html,/2枚|6秒|JSONは通常ダウンロード先/);
});

test('shared save guide explains both Chrome settings and uses the currently opened site origin', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'location');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'location', previous);
    else delete globalThis.location;
  });
  for (const [url, origin] of [
    ['https://furuyan1234.github.io/nano-banana-pro/?private=test#step4', 'https://furuyan1234.github.io'],
    ['http://127.0.0.1:58710/nano-banana-pro/?private=test', 'http://127.0.0.1:58710'],
  ]) {
    Object.defineProperty(globalThis, 'location', { configurable: true, value: new URL(url) });
    const html = renderToStaticMarkup(React.createElement(AutoSaveGuide));
    assert.match(html, /<code>chrome:\/\/settings\/downloads<\/code>/);
    assert.match(html, /<code>chrome:\/\/settings\/content\/automaticDownloads<\/code>/);
    assert.match(html, /ダウンロード前に各ファイルの保存場所を確認する/);
    assert.match(html, /Microsoft Edge/);
    assert.match(html, /Codex内蔵ブラウザー/);
    assert.match(html, /自動ダウンロードを許可するサイト/);
    assert.match(html, /公開版とローカル版を使い分ける場合は、使うアドレスを1件ずつ追加/);
    assert.match(html, /<code>http:\/\/localhost:5173<\/code>/);
    assert.match(html, /<code>http:\/\/127\.0\.0\.1:5173<\/code>/);
    assert.ok(html.includes(`<code>${origin}</code>`));
    assert.doesNotMatch(html, /private=test|#step4|href="chrome:/);
    assert.ok(html.indexOf('chrome://settings/content/automaticDownloads') < html.indexOf('PNGの自動保存をテスト'));
  }
});

test('required save settings stand out while the free test is white', () => {
  const settings = renderToStaticMarkup(React.createElement(AutoSaveSettingsButton));
  const guide = renderToStaticMarkup(React.createElement(AutoSaveGuide));
  assert.match(settings, /class="save-guide-button save-guide-required"/);
  assert.ok(settings.includes('自動保存の設定・動作確認'));
  assert.ok(!settings.includes('自動保存の設定・無料テスト'));
  assert.match(guide, /class="save-guide-button"[^>]*>PNGの自動保存をテスト/);
  assert.ok(guide.includes('保存先を選べます'));
});

test('save setup reminder is noninteractive text above the free test with spacing and reduced motion', () => {
  const html = renderToStaticMarkup(React.createElement(AutoSaveGuide));
  const reminder = html.match(/<p class="save-setup-reminder">([^<]+)<\/p>/);
  assert.equal(reminder?.[1], '無料テストでPNGの保存先を確認してください。');
  assert.ok(html.indexOf(reminder[0]) < html.indexOf('>PNGの自動保存をテスト'));
  assert.doesNotMatch(reminder[0], /button|tabindex|onclick|role=/i);
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
  assert.match(css, /\.auto-save-guide \.save-setup-reminder\s*\{[^}]*margin:\s*12px 0 8px;[^}]*color:\s*#fbbf24;[^}]*animation:\s*save-reminder-pulse 1\.6s/);
  assert.match(css, /@keyframes save-reminder-pulse/);
  assert.match(css, /@keyframes save-reminder-pulse\s*\{\s*0%, 100%\s*\{[^}]*opacity:\s*1;[^}]*\}\s*50%\s*\{[^}]*opacity:\s*0\.08;/);
  assert.match(css, /\.auto-save-guide \.save-setup-reminder\s*\{[^}]*font-size:\s*18px;[^}]*line-height:\s*1\.6;[^}]*font-weight:\s*800;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\}[^}]*\.auto-save-guide \.save-setup-reminder\s*\{\s*animation: none;/);
});

test('single-image copy is inside the Web disclosure after video guidance with spacing', t => {
  t.mock.method(React, 'useState', () => [null, () => {}]);
  t.mock.method(React, 'useReducer', () => [0, () => {}]);
  t.mock.method(React, 'useEffect', () => {});
  for (const isPolicyCopied of [false, true]) {
    const nodes = descendants(Step4Panel({ selectedEngine: 'openai', enableOpenAIApi: true, isPolicyCopied, finalPrompt: 'UI fixture', genLog: [], webCopyPartLengths: [] }));
    const copy = nodes.find(n => n.type === 'button' && n.props.title?.includes('1枚絵'));
    assert.ok(copy);
    assert.equal(copy.props.style.backgroundColor, '#fff');
    assert.equal(copy.props.style.color, '#000');
    assert.equal(copy.props.style.borderColor, '#aaa');
    assert.equal(typeof copy.props.onClick, 'function');
    assert.ok(!copy.props.className.includes('bg-white'));
  }
  const panel = Step4Panel({ selectedEngine: 'openai', enableOpenAIApi: true, finalPrompt: 'UI fixture', genLog: [], webCopyPartLengths: [] });
  const web = descendants(panel).filter(n => n.type === 'details' && n.props.className === 'web-prompt-disclosure');
  assert.equal(web.length, 1);
  const disclosure = renderToStaticMarkup(web[0]);
  assert.ok(disclosure.includes('aria-controls="video-guide-content"'));
  assert.ok(disclosure.includes('／1枚絵エモーショナルプロンプト'));
  assert.ok(disclosure.indexOf('ChatGPT用 1枚絵') > disclosure.indexOf('aria-controls="video-guide-content"'));
  assert.match(disclosure, /style="padding-top:8px(?:;[^"]*)?"/);
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(ControlBar)), /ChatGPT用 1枚絵/);
});

test('verified save state bypasses both startup dialogs while retaining stop and API guards', t => {
  let pending = null;
  t.mock.method(React, 'useState', () => [pending, value => { pending = value; }]);
  const calls = [];
  const props = { apiKey: 'fixture-not-a-key', autoSaveVerified: true, setIsEndlessMode: value => calls.push(['endless', value]), handleFullAutoToggle: () => calls.push(['auto']) };
  const button = (tree, needle) => descendants(tree).find(n => n.type === 'button' && JSON.stringify(n.props.children).includes(needle));
  button(ControlBar(props), '全自動モード（フルオート） OFF').props.onClick();
  button(ControlBar(props), '連続ループ生成 OFF').props.onClick();
  assert.equal(pending, null);
  assert.deepEqual(calls, [['auto'], ['endless', true]]);
  calls.length = 0;
  button(ControlBar({ ...props, apiKey: '' }), '全自動モード（フルオート） OFF').props.onClick();
  button(ControlBar({ ...props, isAborting: true }), '連続ループ生成 OFF').props.onClick();
  assert.deepEqual(calls, []);
});

test('settings stay visible until explicit confirmation, then hide for the shared page state', t => {
  let open = true;
  t.mock.method(React, 'useState', () => [open, value => { open = value; }]);
  const confirmations = [];
  const props = { onVerified: () => confirmations.push(true) };
  const tree = AutoSaveSettingsButton(props);
  const dialog = descendants(tree).find(n => n.props?.mode === 'settings');
  dialog.props.onCancel();
  assert.equal(open, false); assert.deepEqual(confirmations, []);
  open = true;
  descendants(AutoSaveSettingsButton(props)).find(n => n.props?.mode === 'settings').props.onConfirm();
  assert.deepEqual(confirmations, [true]);
  assert.equal(AutoSaveSettingsButton({ ...props, autoSaveVerified: true }), null);
  const html = renderToStaticMarkup(React.createElement(AutoSaveSettingsButton));
  assert.ok(html.includes('（初回確認必須）'));
});

test('completed test then close confirms without an extra checkbox; incomplete tests and mode cancellation never confirm', t => {
  t.mock.method(React, 'useEffect', () => {});
  t.mock.method(React, 'useRef', () => ({ current: null }));
  let completed = false;
  t.mock.method(React, 'useState', () => [completed, next => { completed = next; }]);
  const calls = [];
  const props = { mode: 'fullAuto', onConfirm: () => calls.push('confirm'), onCancel: () => calls.push('cancel') };
  const startButton = tree => descendants(tree).find(n => n.type === 'button' && JSON.stringify(n.props.children).includes('設定済み'));
  assert.equal(startButton(AutoSaveStartDialog(props)).props.disabled, true);
  startButton(AutoSaveStartDialog(props)).props.onClick();
  assert.deepEqual(calls, []);
  assert.ok(!descendants(AutoSaveStartDialog(props)).some(n => n.type === 'input' && n.props.type === 'checkbox'));
  const guide = tree => descendants(tree).find(n => n.type === AutoSaveGuide);
  guide(AutoSaveStartDialog(props)).props.onTestComplete(true);
  assert.equal(startButton(AutoSaveStartDialog(props)).props.disabled, false);
  startButton(AutoSaveStartDialog(props)).props.onClick();
  completed = false;
  AutoSaveStartDialog({ ...props, mode: 'settings' }).props.onCancel();
  assert.deepEqual(calls, ['confirm', 'cancel']);
  guide(AutoSaveStartDialog({ ...props, mode: 'settings' })).props.onTestComplete(true);
  AutoSaveStartDialog({ ...props, mode: 'settings' }).props.onCancel();
  AutoSaveStartDialog({ ...props, mode: 'endless' }).props.onCancel();
  assert.deepEqual(calls, ['confirm', 'cancel', 'cancel', 'cancel']);
  descendants(AutoSaveStartDialog({ ...props, mode: 'settings' })).find(n=>n.type==='button' && n.props.children==='閉じる').props.onClick();
  assert.equal(calls.at(-1),'confirm');
  guide(AutoSaveStartDialog(props)).props.onTestComplete(false);
  assert.equal(startButton(AutoSaveStartDialog(props)).props.disabled, true);
});

test('free test requests one PNG and requires an explicit file receipt',async t=>{
 const timeout=globalThis.setTimeout;t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>{const timer=timeout(fn,ms,...args);if(ms===60000)timer.unref?.();return timer;});
 t.mock.method(React,'useState',()=>[false,()=>{}]);let cleanup;t.mock.method(React,'useEffect',effect=>{cleanup=effect();});t.mock.method(React,'useRef',()=>({current:0}));
 const oldDocument=globalThis.document,oldWindow=globalThis.window;t.after(()=>{if(oldDocument===undefined)delete globalThis.document;else globalThis.document=oldDocument;if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;});
 let fail=false;const downloads=[],outcomes=[],png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nKsAAAAASUVORK5CYII=';
 globalThis.window={showDirectoryPicker(){assert.fail('free test must not open a picker');}};globalThis.document={createElement:tag=>tag==='canvas'?{getContext:()=>fail?null:{fillRect(){},fillText(){}},toDataURL:()=>png}:{click(){downloads.push(this.download);},remove(){}},body:{appendChild(){}}};
 const start=()=>descendants(AutoSaveGuide({onTestComplete:v=>outcomes.push(v)})).find(n=>n.type==='button').props.onClick();
 await start();assert.equal(downloads.length,1);assert.match(downloads[0],/保存テスト.*\.png$/);assert.deepEqual(outcomes,[false]);
 fail=true;await start();assert.deepEqual(outcomes,[false,false]);fail=false;const cancelled=start();cleanup();await cancelled;assert.equal(downloads.length,1);assert.deepEqual(outcomes,[false,false,false]);
});

test('required-save pulse uses distinct colors and has a reduced-motion opt-out', () => {
  // The browser controller cannot emulate reduced motion; keep its CSS contract executable.
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
  assert.match(css, /\.save-guide-required\s*\{[^}]*animation:\s*save-confirm-pulse 2\.4s/);
  assert.match(css, /@keyframes save-confirm-pulse\s*\{\s*0%, 100%\s*\{[^}]*background-color: #fbbf24;[^}]*\}\s*50%\s*\{[^}]*background-color: #fb923c;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.save-guide-required\s*\{\s*animation: none;/);
});

test('launcher output shows the direct save test before optional browser setup', async t => {
  const { initializeLocalLayeredOutput } = await server.ssrLoadModule('/src/lib/local-layered-output.js');
  const initialWindow = globalThis.window;
  t.after(() => {
    if (initialWindow === undefined) delete globalThis.window;
    else globalThis.window = initialWindow;
  });
  const fixture = {
    location: new URL('http://127.0.0.1:58710/nano-banana-pro/#exportTicket=' + 'a'.repeat(43)),
    history: { replaceState() {} },
    fetch: async endpoint => {
      assert.equal(endpoint, '/local-export/session');
      return Response.json({ token: 'b'.repeat(43) });
    },
  };
  fixture.top = fixture.self = fixture;
  globalThis.window = fixture;
  initializeLocalLayeredOutput();

  const html = renderToStaticMarkup(React.createElement(AutoSaveGuide));
  assert.match(html, /現在の保存方法[\s\S]*Windowsのダウンロードフォルダーへ直接保存します/);
  assert.match(html, /<details class="save-browser-settings"><summary>Chrome・Edge・Codex内蔵ブラウザーで使う場合/);
  assert.ok(html.indexOf('PNGの自動保存をテスト') < html.indexOf('Chrome・Edge・Codex内蔵ブラウザーで使う場合'));
});
