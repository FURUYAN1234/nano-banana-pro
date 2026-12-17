import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { ProjectStore } from '../src/store.mjs';
import { startMangaService } from '../src/service.mjs';

const script = name => fileURLToPath(new URL(`../src/${name}.mjs`, import.meta.url));
const jobId = (batch, index) => `${batch}${String(999999 - index).padStart(6, '0')}-0000-4000-8000-000000000000`;
const largeResult = { snapshot: { scenario: '合成テスト用台本。'.repeat(3000) }, finalReview: { status: 'fixture' } };
const fullError = { code: 'REVIEW_FAILED', message: 'Synthetic review failure', failureContext: { finalPrompt: 'Fixture failure details' } };

async function connect(scriptName, workspace) {
  const transport = new StdioClientTransport({ command: process.execPath, args: [script(scriptName), '--workspace', workspace], stderr: 'inherit' });
  const client = new Client({ name: 'job-history-regression', version: '1.0.0' });
  await client.connect(transport);
  return client;
}

test('official SDK can traverse 80 heavy, 100 exact and 127 saved jobs and retrieve their details after reconnect', async t => {
  const root = process.env.MANGA_MCP_TEST_ROOT ?? tmpdir();
  await fs.mkdir(root, { recursive: true });
  const workspace = await fs.mkdtemp(path.join(root, 'manga-job-history-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const store = await new ProjectStore(workspace).init();
  const jobDirectory = await store.safeDirectory(path.join(store.root, 'jobs'));
  const groups = [];
  for (const [batch, count] of [[10, 80], [20, 100], [30, 127]]) {
    const project = await store.create({ name: `Synthetic history ${count}` }, `project-${count}`);
    const jobs = [];
    for (let index = 0; index < count; index++) {
      // UUID order is reversed, and the first item in a batch shares a creation time.
      const id = jobId(batch, index);
      const createdAt = new Date(Date.UTC(2026, 0, 1, 0, 0, Math.max(1, index))).toISOString();
      const state = index === 26 ? 'failed' : index === 27 ? 'interrupted' : index === 28 ? 'waiting_for_recovery' : 'completed';
      const job = { id, createdAt, updatedAt: createdAt, projectId: project.id, pageId: project.pages[0].id,
        operation: 'review_saved_pages', state, input: {}, result: largeResult,
        ...(state === 'failed' ? { error: fullError } : state === 'interrupted' ? { error: { code: 'COMPLETION_UNKNOWN', message: 'Fixture unknown completion' } } : {}) };
      jobs.push(job);
      await fs.writeFile(path.join(jobDirectory, `${id}.json`), JSON.stringify(job));
    }
    [jobs[0], jobs[1]] = [jobs[1], jobs[0]];
    groups.push({ project, jobs });
  }
  const legacyResult = { items: groups[0].jobs.map(({ input: _input, ...fields }) => ({ ...fields, cancelRequested: false })) };
  const legacyBytes = Buffer.byteLength(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(legacyResult) }], structuredContent: legacyResult }));
  assert.ok(legacyBytes > 10 * 1024 * 1024);

  let client = await connect('server', workspace);
  let service;
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args }).catch(cause => {
      throw new Error(`${name} did not receive an SDK response`, { cause });
    });
    assert.notEqual(result.isError, true, result.content?.[0]?.text);
    assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
    return result.structuredContent;
  };
  try {
    let largestListBytes = 0;
    for (const { project, jobs } of groups) {
      const args = { projectId: project.id, limit: 100 };
      const list = await call('manga_job_list', args);
      largestListBytes = Math.max(largestListBytes, Buffer.byteLength(JSON.stringify(list)));
      assert.deepEqual(list.items.map(item => item.id), jobs.slice(-100).map(job => job.id));
      assert.equal(list.items.length, Math.min(100, jobs.length));
      assert.equal(list.nextCursor, jobs.length > 100 ? jobs.at(-100).id : null);
      assert.ok(list.items.every(item => item.cancelRequested === false && item.hasResult === true && !Object.hasOwn(item, 'result')));
      if (list.nextCursor) {
        const older = await call('manga_job_list', { ...args, cursor: list.nextCursor });
        assert.deepEqual(older.items.map(item => item.id), jobs.slice(0, -100).map(job => job.id));
        assert.equal(older.nextCursor, null);
        assert.deepEqual(older.items.at(-1).error, { code: 'REVIEW_FAILED' });
        assert.equal(list.items[0].state, 'interrupted');
        assert.equal(list.items[1].state, 'waiting_for_recovery');
      }
      const failed = await call('manga_job_get', { jobId: jobs[26].id });
      assert.deepEqual(failed.error, fullError);
      assert.deepEqual(failed.result, largeResult);
      assert.equal(failed.cancelRequested, false);
    }
    assert.ok(largestListBytes < 48_000);
    console.info(`80 legacy wire bytes=${legacyBytes}, maximum 100-job structured bytes=${largestListBytes}`);
    assert.ok((await client.listTools()).tools.some(item => item.name === 'manga_job_list'));
    await client.close();
    client = null;

    // The adapter reconnects independently of the browser and service that own the live attempt.
    service = await startMangaService({ workspace, port: 0 });
    await service.jobs.connect('browser-fixture', ['read_state']);
    client = await connect('http-stdio-adapter', workspace);
    const { project, jobs } = groups[2];
    const oldCursor = (await call('manga_job_list', { projectId: project.id, limit: 100 })).nextCursor;
    const readRequest = { projectId: project.id, expectedRevision: project.revision, idempotencyKey: 'history-active', operation: 'read_state' };
    const active = await call('manga_run', readRequest);
    const dispatch = (await service.jobs.next('browser-fixture')).job;
    assert.equal(dispatch.id, active.id);
    await service.jobs.start('browser-fixture', { jobId: active.id, attemptId: dispatch.attemptId });
    assert.equal((await call('manga_job_list', { projectId: project.id, limit: 100 })).items.at(-1).state, 'running');
    const readLedger = async () => JSON.parse(await fs.readFile(path.join(jobDirectory, `${active.id}.json`), 'utf8'));
    assert.equal((await readLedger()).cancelRequested, false);
    for (let i = 1; i <= 99; i++) {
      await service.jobs.submit({ ...readRequest, idempotencyKey: `history-boundary-${i}` });
    }
    const boundary = await call('manga_job_list', { projectId: project.id, limit: 100 });
    assert.equal(boundary.items[0].id, active.id);
    assert.equal(boundary.nextCursor, active.id);
    await service.jobs.submit({ ...readRequest, idempotencyKey: 'history-boundary-100' });
    const afterBoundary = await call('manga_job_list', { projectId: project.id, limit: 100 });
    const beforeBoundary = await call('manga_job_list', { projectId: project.id, limit: 100, cursor: afterBoundary.nextCursor });
    assert.equal(beforeBoundary.items.at(-1).id, active.id);
    assert.equal(beforeBoundary.items.at(-1).state, 'running');
    await client.close();
    client = await connect('http-stdio-adapter', workspace);
    assert.equal((await call('manga_capabilities')).connection.status, 'connected');
    assert.equal((await call('manga_run', readRequest)).id, active.id);
    assert.equal((await service.jobs.next('browser-fixture')).job, null);
    assert.deepEqual((await call('manga_job_list', { projectId: project.id, limit: 100, cursor: oldCursor })).items.map(item => item.id), jobs.slice(0, -100).map(job => job.id));
    const invalidCursor = await client.callTool({ name: 'manga_job_list', arguments: { projectId: groups[0].project.id, cursor: oldCursor } });
    assert.equal(invalidCursor.structuredContent.error.code, 'INVALID_JOB_CURSOR');
    const cancel = await call('manga_job_cancel', { jobId: active.id });
    assert.equal(cancel.state, 'cancelling');
    assert.ok(cancel.cancelRequested);
    await service.jobs.complete('browser-fixture', { jobId: active.id, attemptId: dispatch.attemptId, success: false, error: { code: 'CANCELLED', message: 'Synthetic cancellation' } });
    const ledger = await readLedger();
    assert.equal(ledger.cancelRequested, (await call('manga_job_get', { jobId: active.id })).cancelRequested);
    const unknown = await client.callTool({ name: 'manga_job_resume', arguments: { jobId: jobs[27].id, resolution: 'retry', expectedRevision: project.revision, idempotencyKey: 'block-unknown' } });
    assert.equal(unknown.structuredContent.error.code, 'COMPLETION_UNKNOWN');
    const cancelled = await call('manga_job_resume', { jobId: jobs[27].id, resolution: 'abandon' });
    assert.equal(cancelled.state, 'cancelled');
    assert.deepEqual(cancelled.result, largeResult);
    assert.equal(service.jobs.jobs.size, groups.reduce((count, group) => count + group.jobs.length, 0) + 101);
  } finally {
    await client?.close();
    await service?.close();
  }
});
