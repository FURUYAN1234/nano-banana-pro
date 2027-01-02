import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { saveImageToChosenLocation } from '../src/lib/generated-image-save.js';

test('each layered save button names its contents, API cost and metadata setting', async () => {
  const server = await createServer({ appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
  try {
    const { default: Buttons } = await server.ssrLoadModule('/src/components/LayeredSvgSaveButton.jsx');
    const props = {source: 'page.png', provider: 'openai'};
    const web = renderToStaticMarkup(React.createElement(Buttons, props));
    assert.match(web, /<button[^>]*disabled=""[^>]*data-format="clip"[^>]*>.*?CLIPを保存（Windows版専用）/s);
    assert.match(web, /この画面ではCLIPを直接保存できません。.*?start_app\.bat.*?PSDを保存.*?別名で保存/s);
    const {initializeLocalLayeredOutput} = await server.ssrLoadModule('/src/lib/local-layered-output.js');
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'window');
    try {
      globalThis.window = {
        location: {origin: 'http://127.0.0.1:7000', pathname: '/nano-banana-pro/', hash: '#exportTicket=' + 't'.repeat(43), search: ''},
        history: {replaceState() {}},
        fetch: async () => Response.json({token: 'x'.repeat(43)}),
      };
      initializeLocalLayeredOutput();
    } finally {
      if (saved) Object.defineProperty(globalThis, 'window', saved);
      else delete globalThis.window;
    }
    const markup = renderToStaticMarkup(React.createElement(Buttons, props));
    assert.doesNotMatch(markup, /Windows版専用|この画面ではCLIPを直接保存できません/);
    const labels = [...markup.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)]
      .map(match => match[1].replace(/<[^>]+>/g, ''));
    assert.deepEqual(labels, [...['SVG', 'PSD'].map(type =>
      type + 'を保存（絵のラスター＋絵のベクター＋フキダシのベクター／API料金あり）（制作情報埋込済）'),
      'CLIPを保存（絵のラスター＋編集用ベクター線＋フキダシ分離／API料金あり）（制作情報埋込済）']);
    const without = renderToStaticMarkup(React.createElement(Buttons, {
      ...props, embedProduction: false,
    }));
    assert.equal(without.match(/制作情報埋込無し/g)?.length, 3);
    assert.doesNotMatch(without, /制作情報埋込済/);
    const help = web.slice(web.lastIndexOf('</button>'));
    assert.match(help, /<details class="manga-export-help"><summary>SVG・PSD・CLIPの保存と開き方<\/summary>[\s\S]*API不要[\s\S]*CLIP STUDIO PAINT[\s\S]*Photoshop[\s\S]*<\/details>/);
    assert.match(help, /Photoshopで「これらのレイヤーを更新しますか？」と聞かれたら/);
    assert.match(help, /「いいえ」[\s\S]*読む[\s\S]*印刷/);
    assert.match(help, /「更新」[\s\S]*台詞を書き替える[\s\S]*縦書きの改行と句読点/);
  } finally {
    await server.close();
  }
});

test('stopping PNG preparation prevents the late result from requesting a download', async () => {
  const controller = new AbortController();
  let requests = 0;
  let resolvePrepared;
  const prepared = new Promise(resolve => { resolvePrepared = resolve; });
  const saving = saveImageToChosenLocation({
    signal: controller.signal, source: {}, picker: null,
    prepare: () => prepared, download: () => { requests++; },
  });
  controller.abort();
  await assert.rejects(saving, { name: 'AbortError' });
  resolvePrepared({ filename: 'test.png', dataUrl: 'data:image/png;base64,AA==' });
  await prepared;
  assert.equal(requests, 0);
});

test('stopping during a PNG write aborts the stream before committing the file', async () => {
  const controller = new AbortController();
  const events = [];
  const handle = {
    createWritable: async () => ({
      write: async () => { events.push('write'); controller.abort(); },
      abort: async () => { events.push('abort'); },
      close: async () => { events.push('close'); },
    }),
  };
  await assert.rejects(saveImageToChosenLocation({
    signal: controller.signal, source: {}, picker: async () => handle,
    prepare: async () => ({ filename: 'test.png', dataUrl: 'data:image/png;base64,AA==' }),
  }), { name: 'AbortError' });
  assert.deepEqual(events, ['write', 'abort']);
});
