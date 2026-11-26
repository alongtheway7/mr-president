import { applyDelta, assemble, heldHashes } from '../live-protocol.mjs';

const OPEN_TIMEOUT = 4_000;
const REPLY_TIMEOUT = 8_000;
// The server closes connections after ten minutes; renew a little earlier so no request is lost.
const RENEW_AFTER = 9 * 60_000;
// After a quiet spell the server may have been put to sleep, so say what is held without being asked.
// Longer than the polling interval, and shorter than the time the server stays awake for an active player.
const QUIET = 22_000;

const unzip = data => new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).text();

// A connection that fetches only what changed. sync() resolves to null whenever ordinary requests should be used.
export function createLiveChannel({ url, onChange, Socket = globalThis.WebSocket, now = Date.now }) {
  let socket = null;
  let opening = null;
  let openedAt = 0;
  let store = new Map();
  let revision = null;
  let repliedAt = 0;
  let waiting = null;
  let sequence = 0;
  let retryAt = 0;
  let delay = 0;
  let inbox = Promise.resolve();
  let queue = Promise.resolve();

  function discard() {
    const old = socket;
    if (!old) return;
    socket = null;
    revision = null;
    waiting?.resolve(null);
    waiting = null;
    try { old.close(1000); } catch { /* Already closed. */ }
  }

  function fail(target) {
    if (socket !== target) return;
    delay = Math.min(60_000, delay ? delay * 2 : 2_000);
    retryAt = now() + delay;
    discard();
  }

  function connect() {
    if (socket && now() - openedAt > RENEW_AFTER) discard();
    if (socket) return opening;
    if (now() < retryAt) return Promise.resolve(false);
    const target = new Socket(url);
    target.binaryType = 'arraybuffer';
    socket = target;
    openedAt = now();
    opening = new Promise(resolve => {
      const timer = setTimeout(() => { fail(target); resolve(false); }, OPEN_TIMEOUT);
      target.onopen = () => { clearTimeout(timer); resolve(true); };
      target.onclose = event => {
        clearTimeout(timer);
        if (event.code === 4001 && socket === target) discard();
        else fail(target);
        resolve(false);
      };
    });
    target.onmessage = ({ data }) => {
      inbox = inbox.then(() => receive(target, data)).catch(() => {
        // The held copy can no longer be trusted. Start again from nothing.
        if (socket === target) store = new Map();
        fail(target);
      });
    };
    return opening;
  }

  function send(request, report = false) {
    const have = report || !revision || now() - repliedAt > QUIET;
    socket.send(JSON.stringify({ ...request.options, t: 'sync', n: request.n, rev: revision, ...(have ? { have: heldHashes(store) } : {}) }));
  }

  async function receive(target, data) {
    if (socket !== target || data === 'pong') return;
    const text = typeof data === 'string' ? data : await unzip(data);
    if (socket !== target) return;
    const message = JSON.parse(text);
    if (message.t === 'changed') return onChange?.();
    const request = waiting;
    if (!request || message.n !== request.n) return;
    if (message.t === 'need') return send(request, true);
    if (message.t !== 'state') return request.resolve(null);
    applyDelta(store, message);
    const state = { ...assemble(store), serverNow: message.serverNow };
    revision = message.rev;
    repliedAt = now();
    delay = 0;
    request.resolve(state);
  }

  async function run(options) {
    if (!await connect() || !socket) return null;
    const target = socket;
    return new Promise(resolve => {
      const timer = setTimeout(() => fail(target), REPLY_TIMEOUT);
      const request = { n: ++sequence, options, resolve: value => {
        clearTimeout(timer);
        if (waiting === request) waiting = null;
        resolve(value);
      } };
      waiting = request;
      try { send(request); } catch { fail(target); }
    });
  }

  return {
    // Requests take turns, so replies are applied in the order they were made.
    sync(options) {
      const result = queue.then(() => run(options)).catch(() => null);
      queue = result;
      return result;
    },
    get open() { return socket?.readyState === 1; },
    // Forget everything, for example after signing in or out.
    reset() {
      discard();
      store = new Map();
      retryAt = 0;
      delay = 0;
    },
  };
}
