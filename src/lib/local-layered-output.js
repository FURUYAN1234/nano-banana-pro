const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const localOrigin = /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/;
const appPath = '/nano-banana-pro/';
const sessionPath = '/local-export/session';
const filePath = '/local-export/file/';

const unconfirmed = (message = 'ダウンロードフォルダーへの保存を確認できませんでした。同じ保存ボタンで結果を確認できます。') =>
  Object.assign(new Error(message), {code: 'LOCAL_EXPORT_UNCONFIRMED'});
const sessionExpired = () => unconfirmed('ローカル保存の接続が切れました。ダウンロードフォルダーでファイルの有無を確認してください。ファイルがない場合はアプリを起動し直してから保存してください。');
const writeFailures = new Map([
  ['EXPORT_WRITE_FAILED', [500, 'ダウンロードフォルダーの空き容量と書き込み権限を確認してください。']],
  ['EXPORT_READBACK_FAILED', [500, '書き込んだデータの検査に失敗しました。ダウンロードフォルダーの状態を確認してください。']],
  ['EXPORT_DESTINATION_UNAVAILABLE', [503, 'ダウンロードフォルダーの場所と書き込み権限を確認してください。']],
  ['EXPORT_NAME_IN_USE', [409, '同名のファイルが多いため保存先を確保できませんでした。ダウンロードフォルダーの同名ファイルを確認してください。']],
  ['EXPORT_FORMAT_INVALID', [400, '保存用データの形式を確認できませんでした。']],
  ['EXPORT_TOO_LARGE', [413, '保存用データがローカル保存の容量上限を超えています。']],
]);
const formatType = {svg: 'image/svg+xml', psd: 'image/vnd.adobe.photoshop', png: 'image/png', clip: 'application/octet-stream'};

function isMatchingFilename(filename, requestedName, format) {
  if (filename === requestedName) return true;
  const stem = requestedName.slice(0, -format.length - 1);
  const extension = '.' + format;
  if (typeof filename !== 'string' || !filename.startsWith(stem + ' (') || !filename.endsWith(')' + extension)) return false;
  const sequence = filename.slice(stem.length + 2, -extension.length - 1);
  return /^[1-9]\d{0,3}$/.test(sequence) && Number(sequence) >= 2 && Number(sequence) <= 1000;
}

async function readResult(response, attempt) {
  const result = await response.json();
  const code = result?.error?.code;
  if (response.status === 404 && code === 'EXPORT_NOT_FOUND') return {kind: 'missing'};
  if (response.status === 409 && code === 'EXPORT_CANCELLED') return {kind: 'cancelled'};
  if (response.status === 409 && code === 'EXPORT_PENDING') return {kind: 'pending'};
  if (response.status === 401 && code === 'EXPORT_SESSION_REQUIRED') return {kind: 'session-expired'};
  const failure = writeFailures.get(code);
  if (failure?.[0] === response.status) return {kind: 'failed', message: failure[1]};
  const {id, format, item} = attempt;
  if (!response.ok || result?.id !== id || result.format !== format || result.requestedName !== item.filename ||
    !isMatchingFilename(result.filename, item.filename, format) || result.bytes !== item.file.size ||
    typeof result.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(result.sha256)) throw unconfirmed();
  return {kind: 'committed', receipt: result};
}

async function waitForSession(session, signal) {
  signal.throwIfAborted();
  let abort;
  const stopped = new Promise((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, {once: true});
  });
  try {
    const token = await Promise.race([session, stopped]);
    signal.throwIfAborted();
    return token;
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

export function createLocalLayeredOutput(browser) {
  const {location, history} = browser;
  if (!location || location.pathname !== appPath || !localOrigin.test(location.origin) || browser.top !== browser.self) return null;
  const fragment = new URLSearchParams(location.hash.slice(1));
  const tickets = fragment.getAll('exportTicket');
  if (!tickets.length) return null;
  fragment.delete('exportTicket');
  const remaining = fragment.toString();
  history.replaceState(history.state, '', location.pathname + location.search + (remaining ? '#' + remaining : ''));
  if (tickets.length !== 1 || !tokenPattern.test(tickets[0])) return null;

  const request = (path, token, options) => browser.fetch(path, {
    credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
    ...options, headers: {Authorization: 'Bearer ' + token, ...options.headers},
  });
  const session = request(sessionPath, tickets[0], {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}', signal: AbortSignal.timeout(5000),
  }).then(async response => {
    if (!response.ok) return null;
    const {token} = await response.json();
    return typeof token === 'string' && tokenPattern.test(token) ? token : null;
  }).catch(() => null);
  const attemptsByFormat = {svg: new Map(), psd: new Map(), png: new Map(), clip: new Map()};

  const callClip = async (method, signal, payload) => {
    const token = await waitForSession(session, signal);
    if (!token) throw sessionExpired();
    const response = await request('/local-export/clip', token, {method, signal,
      ...(payload && {body: payload, headers: {'Content-Type': payload.type}})});
    if (!response.ok) {
      const code = (await response.json().catch(() => null))?.error?.code;
      const reason = {
        CLIP_SETUP_REQUIRED: 'CLIP保存の準備ができていません。インターネット接続を確認し、Windows版の start_app.bat から起動してください。',
        CLIP_RUNTIME_TIMEOUT: 'CLIP保存の準備の確認に時間がかかっています。しばらくしてから保存をお試しください。',
        CLIP_INK_TOO_COMPLEX: '線が複雑なため、ネイティブのベクター線を作成できませんでした。',
        CLIP_BUSY: '別のCLIP変換が進行中です。完了してから保存してください。',
        EXPORT_TOO_LARGE: 'CLIPの変換データが保存上限を超えています。',
      }[code];
      throw new Error(reason || 'CLIPの変換用データを作成できませんでした。');
    }
    return response;
  };
  return {
    async print(action, body, signal) {
      const token = await waitForSession(session, signal);
      if (!token) throw sessionExpired();
      if (!['fonts','source','ink','plan','start','status','cancel','resume'].includes(action)) throw unconfirmed();
      const response = await request('/local-export/print/' + action, token, {
        signal, method: action === 'fonts' ? 'GET' : 'POST',
        ...(action !== 'fonts' && {body: ['source','ink'].includes(action) ? body : JSON.stringify(body),
          headers: {'Content-Type': action === 'ink' ? 'application/vnd.furu.clip-layers' : action === 'source' ? 'image/png' : 'application/json'}}),
      });
      const value = await response.json();
      if (response.status === 401) throw sessionExpired();
      if (!response.ok) throw Object.assign(new Error('印刷用の変換を完了できませんでした。'), {code:value?.error?.code});
      return value;
    },
    async ensureClipReady(signal) {
      const response = await callClip('GET', signal);
      if (!(await response.json()).ready) throw new Error('Windows版のCLIP保存を利用できません。');
    },
    async convertClip(payload, signal) {
      const response = await callClip('POST', signal, payload);
      if (response.headers.get('Content-Type') !== formatType.clip) throw new Error('CLIPの出力形式を確認できませんでした。');
      return await response.blob();
    },
    pending(format, outputKey) {
      const attempt = attemptsByFormat[format].get(outputKey);
      return attempt?.id ? attempt.item : undefined;
    },
    retained(format, outputKey) { return attemptsByFormat[format].get(outputKey)?.item; },
    async save(format, outputKey, item, signal, onProgress) {
      const attempts = attemptsByFormat[format];
      onProgress?.(attempts.get(outputKey)?.id ? '保存結果を確認中' : '保存先を確認中');
      const token = await waitForSession(session, signal);
      if (!token) return null;
      const retained = attempts.get(outputKey);
      const createAttempt = () => {
        const attempt = {id: browser.crypto.randomUUID(), format, item: retained?.item ?? item};
        attempts.set(outputKey, attempt);
        return attempt;
      };
      let attempt = retained?.id ? retained : null;
      let cancellation;
      const send = async (method, requestSignal, headers, body) => readResult(
        await request(filePath + attempt.id, token, {method, signal: requestSignal, headers, body}), attempt);
      const cancel = () => {
        if (!attempt) return null;
        cancellation ??= send('DELETE', AbortSignal.timeout(5000)).catch(() => null);
        return cancellation;
      };
      const finish = result => {
        if (result?.kind === 'session-expired') throw sessionExpired();
        if (result?.kind !== 'committed') return null;
        attempts.delete(outputKey);
        return result.receipt;
      };
      const confirmStatus = result => {
        if (result?.kind === 'failed') {
          // Only the authenticated lookup can establish that this ID did not commit.
          attempts.set(outputKey, {item: attempt.item});
          throw Object.assign(new Error(result.message + '同じ保存ボタンで再試行できます。追加のAPI料金はかかりません。'),
            {code: 'LOCAL_EXPORT_FAILED'});
        }
        return finish(result);
      };
      signal.addEventListener('abort', cancel, {once: true});
      try {
        if (attempt) {
          const result = await send('GET', signal);
          const receipt = confirmStatus(result);
          if (receipt) return receipt;
          signal.throwIfAborted();
          if (result.kind === 'pending') throw unconfirmed();
          if (result.kind === 'cancelled') attempt = null;
        }
        onProgress?.('ダウンロードフォルダーに保存中');
        signal.throwIfAborted();
        attempt ??= createAttempt();
        const file = attempt.item.file;
        const result = await send('POST', signal, {
          'Content-Type': formatType[format],
          'x-export-format': format,
          ...(attempt.item.embedProduction === false && {'x-export-production': 'none'}),
          'x-export-name': encodeURIComponent(attempt.item.filename),
        }, file);
        const receipt = result.kind === 'failed' ? confirmStatus(await send('GET', signal)) : finish(result);
        if (receipt) return receipt;
        throw unconfirmed();
      } catch (error) {
        if (!signal.aborted && ['LOCAL_EXPORT_FAILED', 'LOCAL_EXPORT_UNCONFIRMED'].includes(error.code)) throw error;
        if (attempt && !signal.aborted) {
          const result = await send('GET', signal).catch(() => null);
          const receipt = confirmStatus(result);
          if (receipt) return receipt;
        }
        if (signal.aborted) {
          if (!attempt) throw signal.reason;
          const cancelled = await cancel();
          const receipt = finish(cancelled);
          if (receipt) return receipt;
          if (cancelled?.kind === 'cancelled') {
            attempts.delete(outputKey);
            throw signal.reason;
          }
        }
        throw unconfirmed();
      } finally {
        signal.removeEventListener('abort', cancel);
      }
    },
  };
}

let localOutput = null;
export function initializeLocalLayeredOutput() {
  localOutput ??= createLocalLayeredOutput(window);
}
export function getLocalLayeredOutput() {
  return localOutput;
}
