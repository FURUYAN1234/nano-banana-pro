import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { transformSync } from 'esbuild';

const component = readFileSync(new URL('../src/components/ImageEditForm.jsx', import.meta.url), 'utf8');
const compiled = transformSync(component, { loader: 'jsx', format: 'cjs', jsx: 'transform' }).code;
const png = { type: 'image/png', size: 123, name: '衣装.png' };
const webp = 'data:image/webp;base64,QUJD';

function mount() {
  let cursor, tree, closed = 0;
  const slots = [], calls = [], conversions = [];
  const react = {
    createElement(type, attrs, ...children) { return { type, props: { ...attrs, children } }; },
    useState(initial) {
      const slot = cursor++;
      if (!(slot in slots)) slots[slot] = initial;
      return [slots[slot], value => { slots[slot] = typeof value === 'function' ? value(slots[slot]) : value; }];
    },
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
  };
  const canvas = {
    getContext() { return { drawImage(...args) { conversions.push(args.slice(1)); } }; },
    toDataURL() { return webp; },
  };
  const context = {
    module: { exports: {} },
    require(path) {
      if (path === 'react') return react;
      if (path === 'lucide-react') return {};
      assert.equal(path, '../lib/image-edit.js');
      return { getImageEditInstructionMaxChars: (_mode, attached) => attached ? 8 : 12 };
    },
    document: { createElement: () => canvas },
    async createImageBitmap(file) {
      if (file.corrupt) throw new Error('invalid image');
      if (file.delay) await file.delay;
      return { width: 3200, height: 1600, close() { closed++; } };
    },
  };
  vm.runInNewContext(compiled, context);
  const props = { image: 'page1', draft: '襟の形を変更', providerLabel: 'OpenAI', onSubmit: (...args) => calls.push(args) };
  function render(updates) {
    Object.assign(props, updates);
    cursor = 0;
    tree = context.module.exports.default(props);
  }
  function walk(node) {
    if (!node || typeof node !== 'object') return [];
    return Array.isArray(node) ? node.flatMap(walk) : [node, ...walk(node.props.children)];
  }
  const find = (tag, type) => walk(tree).find(node => node.type === tag && (!type || node.props.type === type))?.props;
  render();
  return {
    render, calls, conversions, find, closed: () => closed,
    choose: file => find('input', 'file').onChange({ currentTarget: { files: [file], value: file.name } }),
    submit: () => find('form').onSubmit({ preventDefault() {} }),
    remove: () => find('button', 'button').onClick(),
  };
}

test('reference upload previews the smaller file, reserves prompt space, and is optional', async () => {
  const h = mount();
  assert.equal(h.find('input', 'file').accept, 'image/png,image/jpeg,image/webp');
  await h.choose(png);
  h.render();
  assert.equal(h.closed(), 1);
  assert.deepEqual(h.conversions, [[0, 0, 1536, 768]]);
  assert.equal(h.find('img').src, webp);
  assert.equal(h.find('textarea').maxLength, 8);
  await h.submit();
  assert.deepEqual(h.calls, [['襟の形を変更', webp]]);
  h.render({ draft: '123456789' });
  assert.equal(h.find('button', 'submit').disabled, true);
  await h.submit();
  assert.equal(h.calls.length, 1);
  h.remove();
  h.render();
  assert.equal(h.find('img'), undefined);
  assert.equal(h.find('textarea').maxLength, 12);
  await h.submit();
  assert.deepEqual(h.calls[1], ['123456789', undefined]);
});

test('a failed replacement blocks paid submission until resolved or cleared', async () => {
  const h = mount();
  for (const invalid of [{ ...png, type: 'image/svg+xml' }, { ...png, size: 50_000_000 }, { ...png, corrupt: true }]) {
    await h.choose(png);
    h.render();
    await h.choose(invalid);
    h.render();
    assert.equal(h.find('img'), undefined);
    assert.equal(h.find('button', 'submit').disabled, true);
    await h.submit();
  }
  assert.equal(h.calls.length, 0);
  h.remove();
  h.render();
  assert.equal(h.find('button', 'submit').disabled, false);
});

test('delayed reads cannot reattach after removal or leak to another page', async () => {
  const h = mount();
  const { promise, resolve } = Promise.withResolvers();
  const pending = h.choose({ ...png, delay: promise });
  h.render();
  assert.equal(h.find('button', 'submit').disabled, true);
  await h.submit();
  h.remove();
  h.render();
  resolve();
  await pending;
  h.render();
  assert.equal(h.find('img'), undefined);
  assert.equal(h.calls.length, 0);
  await h.choose(png);
  h.render({ image: 'page2' });
  assert.equal(h.find('img'), undefined);
  await h.submit();
  assert.deepEqual(h.calls, [['襟の形を変更', undefined]]);
  h.render({ busy: true });
  assert.equal(h.find('input', 'file').disabled, true);
});

test('dropping multiple images blocks a pending read, and pasting one resolves the error without consuming pasted text', async () => {
  const h = mount();
  let prevented = 0;
  const preventDefault = () => { prevented++; };
  const { promise, resolve } = Promise.withResolvers();
  const pending = h.choose({ ...png, delay: promise });
  h.render();
  await h.find('form').onDrop({ dataTransfer: { files: [png, png] }, preventDefault });
  resolve();
  await pending;
  h.render();
  assert.equal(h.find('img'), undefined);
  assert.equal(h.find('button', 'submit').disabled, true);
  const paste = files => h.find('form').onPaste({ clipboardData: { files }, preventDefault });
  await paste([]);
  await paste([{ ...png, type: 'image/jpeg' }]);
  h.render();
  assert.equal(h.find('img').src, webp);
  assert.equal(prevented, 2);
  await h.submit();
  assert.deepEqual(h.calls, [['襟の形を変更', webp]]);
});

test('reference preview, controls and instructions have independent spacing in the built form', async () => {
  const ui = mount();
  assert.match(component, /className="image-edit-reference"/);
  assert.match(component, /className="image-edit-reference-actions"/);
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
  assert.match(css, /\.image-edit-reference\s*\{[^}]*column-gap:\s*20px;/);
  assert.match(css, /\.image-edit-reference-actions\s*\{[^}]*gap:\s*12px;/);
  assert.match(css, /\.image-edit-reference small\s*\{[^}]*flex:\s*0 0 100%;/);
  assert.ok(ui);
});
