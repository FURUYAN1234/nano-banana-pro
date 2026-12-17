import {mcpDiagnosticError} from './diagnostics.js';
import {hydrateMcpAssetTransfer,ASSET_REFS_FEATURE} from './asset-transfer.js';
import { assertNoSecrets, MangaControlError } from './contract.js';

const HEARTBEAT_RETRY_DELAY_MS = 250;
const ACTIVE_HEARTBEAT_TIMEOUT_MS = 30_000;
class RetryableHeartbeatError extends Error {}

// This client only talks to the opt-in, same-origin loopback sidecar.
export function createMangaBridgeClient({ origin, fetcher = fetch, execute, cancel, onStatus = () => {}, ackTimeoutMs = 5000 }) {
  const parsed = new URL(origin);
  if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1') throw new MangaControlError('LOOPBACK_REQUIRED', 'MCP requires its local loopback application.');
  let token, stopped = false, active = null, activeTask = null, disconnectTask = null, pollFailure;
  const uploaded=new Map();
  let transferController,features=[];
  const hydrate=value=>{if(value?.assetTransfer&&!features.includes(ASSET_REFS_FEATURE))throw new MangaControlError('CONTRACT_MISMATCH','Image reference transport was not negotiated.');return hydrateMcpAssetTransfer(value,{origin:parsed.origin,token,fetcher,signal:transferController?.signal});};
  async function encode(value) {
    if(typeof value==='string'&&value.startsWith('data:image/')) {
      if(!uploaded.has(value))uploaded.set(value,request('assets',{dataUrl:value}).catch(error=>{uploaded.delete(value);throw error;}));
      return uploaded.get(value);
    }
    if(value&&typeof value==='object'&&typeof value.base64Img==='string'&&value.base64Img) {
      const {base64Img,...metadata}=value;
      return {__mangaCandidate:true,image:await encode(`data:${value.mimeType||'image/png'};base64,${base64Img}`),metadata:await encode(metadata)};
    }
    if(Array.isArray(value))return Promise.all(value.map(encode));
    if(value&&typeof value==='object')return Object.fromEntries(await Promise.all(Object.entries(value).map(async([key,child])=>[key,await encode(child)])));
    return value;
  }
  async function request(route, body, auth = token) {
    if (body) {
      assertNoSecrets(body);
      // Asset transfer precedes the service acknowledgement. A large saved
      // image should not consume the time allowed for the response to complete.
      if (!['connect', 'assets'].includes(route)) body = await encode(body);
    }
    if (route === 'assets') return requestBody(route, body, auth, transferController?.signal);
    if (!['heartbeat', 'complete', 'disconnect'].includes(route)) return requestBody(route, body, auth);
    try {
      return await requestWithDeadline(route, body, auth);
    } catch (error) {
      // Heartbeat reports liveness and pending cancellation. Even GET next can dispatch work.
      if (route !== 'heartbeat' || !(error instanceof RetryableHeartbeatError) || stopped) throw error;
      await sleep(HEARTBEAT_RETRY_DELAY_MS);
      if (stopped) throw error;
      return requestWithDeadline(route, body, auth);
    }
  }
  async function requestWithDeadline(route, body, auth) {
    // Large asset and checkpoint requests can delay a heartbeat on the same origin.
    const timeoutMs = route === 'heartbeat' && active
      ? Math.max(ackTimeoutMs, ACTIVE_HEARTBEAT_TIMEOUT_MS) : ackTimeoutMs;
    const controller = new AbortController();
    let timeout, receivedHttpError = false;
    const pending = requestBody(route, body, auth, controller.signal, response => { receivedHttpError = !response.ok; });
    const deadline = new Promise((_, reject) => {
      timeout = setTimeout(() => {
        controller.abort();
        const message = route === 'heartbeat'
          ? 'Local bridge heartbeat timed out.'
          : 'Local service acknowledgement timed out; completion remains unconfirmed.';
        reject(route === 'heartbeat' && !receivedHttpError
          ? new RetryableHeartbeatError(message)
          : new MangaControlError('ACK_TIMEOUT', message));
      }, timeoutMs);
    });
    try { return await Promise.race([pending, deadline]); }
    finally { clearTimeout(timeout); }
  }
  async function requestBody(route, body, auth = token, signal, onResponse) {
    if(signal?.aborted)throw new MangaControlError('ACK_TIMEOUT','Local service acknowledgement timed out.');
    let response;
    try {
      response = await fetcher(`${origin}/mcp-bridge/${route}`, {
        ...(signal ? { signal } : {}), method: body ? 'POST' : 'GET', credentials: 'omit', cache: 'no-store',
        headers: { Authorization: `Bearer ${auth}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch (error) {
      if (route === 'heartbeat' && error instanceof TypeError && !signal?.aborted) {
        throw new RetryableHeartbeatError(error.message, { cause: error });
      }
      throw error;
    }
    onResponse?.(response);
    const value = await response.json();
    if (!response.ok) throw new MangaControlError(value.error?.code ?? 'BRIDGE_FAILED', value.error?.message ?? 'Local bridge request failed.');
    if(['checkpoint-page','checkpoint-assets','complete'].includes(route))uploaded.clear();
    return value;
  }
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function poll() {
    while (!stopped) {
      try {
        const beat = await request('heartbeat', {});
        if(stopped)break;
        if (!Array.isArray(beat?.cancelJobIds) || beat.cancelJobIds.some(id => typeof id !== 'string')) {
          throw new MangaControlError('CONTRACT_MISMATCH', 'Local bridge returned an invalid heartbeat response.');
        }
        if (active && beat.cancelJobIds.includes(active.id)) {active.cancelRequested=true;transferController?.abort();cancel();}
        if (!active) {
          const { job } = await request('next');
          if(stopped)break;
          if (job) {
            active = job; onStatus({ connected: true, operation: job.operation, busy: true });
            activeTask = (async () => {
              let completion;
              try {
                transferController=new AbortController();
                await request('start',{jobId:job.id,attemptId:job.attemptId});
                const hydratedJob=await hydrate(job);
                if(job.cancelRequested)throw new MangaControlError('CANCELLED','Disconnected before the action started.');
                if(pollFailure)throw pollFailure;
                const outcome = await execute(hydratedJob, {
                checkpointAssets: assets=>request('checkpoint-assets',{jobId:job.id,attemptId:job.attemptId,assets}),
                savePage: page=>request('checkpoint-page',{jobId:job.id,attemptId:job.attemptId,...page}),
                loadPage: async pageId=>hydrate(await request('page-state',{jobId:job.id,attemptId:job.attemptId,pageId})),
                throwIfCancelled:()=>{
                  if(job.cancelRequested)throw new MangaControlError('CANCELLED','The book operation was stopped.');
                  if(pollFailure)throw pollFailure;
                },
                reportProgress:details=>onStatus({connected:true,busy:true,...details}),
              }); completion = { success: outcome.success !== false, result: outcome.result, ...(outcome.error?{error:mcpDiagnosticError(outcome.error)}:{}), ...(outcome.snapshot ? { snapshot: outcome.snapshot } : {}) }; }
              catch (error) { completion = { success: false, error: mcpDiagnosticError(error) }; }
              try { await request('complete', { jobId: job.id, attemptId: job.attemptId, ...completion }); }
              catch (error) { onStatus({ connected: false, error: error.message }); stopped = true; }
              finally { transferController=null; active = null; if (!stopped) onStatus({ connected: true, busy: false }); }
            })();
          }
        }
      } catch (error) {
        if (!stopped) {
          pollFailure = new MangaControlError(error.code ?? 'BRIDGE_CONNECTION_LOST', error.message);
          stopped = true;
          onStatus({ connected: false, error: error.message });
        }
      }
      if (!stopped) await sleep(1000);
    }
  }
  return {
    async connect(pairingToken, operations) {
      const session = await request('connect', { contractVersion: 1, clientId: crypto.randomUUID(), operations,features:[ASSET_REFS_FEATURE,'repair-decision-review-v1'] }, pairingToken);
      features=session.features??[];token = session.token; onStatus({ connected: true, busy: false }); void poll();
    },
    disconnect() {
      if(disconnectTask)return disconnectTask;
      disconnectTask=(async()=>{
        stopped = true;
        if(active)active.cancelRequested=true;
        transferController?.abort();
        // Local abort is unconditional; service ACK is not the stop boundary.
        cancel();
        if(activeTask)await activeTask;
        let warning;
        try { if(token)await request('disconnect',{}); }
        catch(error){if(!['PAIRING_REQUIRED','STALE_CLIENT','BROWSER_NOT_CONNECTED'].includes(error.code))warning=`ローカル処理は停止しました。サーバーの切断確認は未取得: ${error.message}`;}
        token=null;uploaded.clear();onStatus({connected:false,...(warning?{error:warning}:{})});
        return {connected:false,...(warning?{warning}:{})};
      })();
      return disconnectTask;
    },
  };
}
