import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const hook = await readFile(new URL('../src/hooks/useMangaWorkflow.js', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');

function callback(name) {
  const signature = 'const ' + name + ' = ';
  const start = hook.indexOf(signature);
  assert.ok(start >= 0, name);
  return hook.slice(start + signature.length, hook.indexOf('\n  };', start) + 4);
}

function setup() {
  const calls = [];
  const state = {
    isFullAutoMode: false,
    isFullAutoModeRef: { current: false },
    isEndlessModeRef: { current: false },
    manualWorkflowRunRef: { current: null },
    scenarioRunEpochRef: { current: 5 },
    isSearching: false, isEnhancing: false, isAssembling: false, isGeneratingImage: false,
    isInspectingPanels: false, isFixingPolicy: false, is360CameraWorking: false, policyAutoRetrying: false,
    fullAutoAbortRef: { current: false },
    setFullAutoQueuedStep: step => calls.push(['queue', step]),
    recordDiagnostic: () => {},
    showStatus: message => calls.push(['notice', message]),
    setIsAborting: () => {},
    setIsFullAutoMode: active => calls.push(['fullAuto', active]),
    setTriggerFullAuto: () => calls.push(['trigger']),
  };
  vm.createContext(state);
  for (const name of ['startFullAutoMode', 'runManualStep', 'handleFullAutoToggle']) {
    vm.runInContext('this.' + name + ' = ' + callback(name), state);
  }
  return { state, calls };
}

for (const step of [2, 3, 4]) {
  test('manual STEP' + step + ' accepts full auto while the original operation settles', async () => {
    const { state, calls } = setup();
    let finish;
    const active = state.runManualStep(step, () => new Promise(resolve => { finish = resolve; }));
    state[{2: 'isSearching', 3: 'isAssembling', 4: 'isGeneratingImage'}[step]] = true;
    await state.handleFullAutoToggle();
    assert.deepEqual(calls.filter(([kind]) => kind === 'queue'), [['queue', step]]);
    assert.equal(calls.some(([kind]) => kind === 'trigger'), false);
    const original = step === 4 ? true : 'the original accepted result';
    finish(original);
    assert.equal(await active, original);
    assert.deepEqual(calls.filter(([kind]) => kind === 'queue'), [['queue', step], ['queue', 0]]);
    assert.equal(calls.filter(([kind]) => kind === 'trigger').length, step === 4 ? 0 : 1);
    assert.equal(state.manualWorkflowRunRef.current, null);
  });
}

test('failed, cancelled, superseded and unconfirmed requests cannot start another operation', async () => {
  for (const action of ['failed', 'cancelled', 'superseded', 'late confirmation']) {
    const { state, calls } = setup();
    let finish;
    const active = state.runManualStep(2, () => new Promise(resolve => { finish = resolve; }));
    const requestedRun = state.manualWorkflowRunRef.current;
    if (action !== 'late confirmation') await state.handleFullAutoToggle();
    if (action === 'cancelled') await state.handleFullAutoToggle();
    if (action === 'superseded') state.scenarioRunEpochRef.current++;
    finish(action === 'failed' ? null : 'script');
    await active;
    if (action === 'late confirmation') await state.handleFullAutoToggle(requestedRun);
    assert.equal(calls.some(([kind]) => kind === 'trigger'), false, action);
    assert.equal(state.manualWorkflowRunRef.current, null, action);
  }
});

test('manual STEP4 starts a fresh round only after successful completion and an explicit loop setting', async () => {
  const { state, calls } = setup();
  state.isEndlessModeRef.current = true;
  let finish;
  const active = state.runManualStep(4, () => new Promise(resolve => { finish = resolve; }));
  await state.handleFullAutoToggle();
  finish(true);
  await active;
  assert.equal(state.scenarioRunEpochRef.nextFullAutoRound, true);
  assert.deepEqual(calls.filter(([kind]) => kind === 'trigger'), [['trigger']]);
});

test('normal UI entry points track the operations and leave MCP callbacks available', () => {
  assert.match(app, /generateScenarioFromNews=\{\(\) => runManualStep\(2, generateScenarioFromNews\)\}/);
  assert.match(app, /enhanceScenario=\{\(\) => runManualStep\(2, enhanceScenario\)\}/);
  assert.match(app, /assemblePrompt=\{\(\) => runManualStep\(3,/);
  assert.match(app, /regenerateImage=\{\(\) => runManualStep\(4, regenerateImage\)\}/);
  assert.match(app, /await generateScenarioFromNews\(\)/);
});
