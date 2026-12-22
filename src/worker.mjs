import { DurableObject } from 'cloudflare:workers';
import { ActionError, advanceWorld, emit, makeWorld, markPresent, mutate, nationOf, PRESENCE, referenceVersion,
  upgradeBalance, upgradeBeliefProfiles, upgradeContinuousCombat, upgradeHistoricalProfiles, upgradeInitialHistoricalParties, upgradeInitialUsParty, upgradeMilitaryPools, viewReference, viewWorld } from './world.mjs';
import { startWaitingAiWars } from './diplomacy.mjs';
import { updateHistoricalDiplomacy } from './historical-diplomacy.mjs';
import { cookieHeader, cookieValue, development, googleUser, pack, unpack } from './session.mjs';
import { mailReady, sendWarEmail } from './mail.mjs';
import { seedNationalIntelligence } from './intelligence.mjs';
import { upgradeFeatures } from './features.mjs';
import { countryDetails, enableLivingWorld } from './features/living.mjs';
import { GAME_DAY, LEVELS, levelRank } from './events.mjs';
import { frameOf } from './replay.mjs';
import { beginTimeline } from './timelines/engine.mjs';
import { TIMELINES } from './timelines/index.mjs';
import { enterWorld, recordOf, returnTo, SIGILS, viewQuote, WATCHER_ACTIONS, witness } from './features/watcher.mjs';
import { domesticTime, gameElapsed, gameTimeAt } from './clock.mjs';
import { makeDelta } from './live-protocol.mjs';
import { fromRows, toRows } from './storage.mjs';
import { upgradeWarPresence } from './war-presence.mjs';

const SESSION = 'mr_session';
const NONCE = 'mr_nonce';
const SESSION_SECONDS = 14 * 86_400;
const STATE_INTERVAL = 10_000;
// How often the single-row copy that earlier releases can read is refreshed between player decisions.
const SNAPSHOT_INTERVAL = 10 * 60_000;
const SNAPSHOT_LIMIT = 1_900_000;
// Small events are kept for a month; stories and headlines for good.
const MURMURS_KEPT = 30 * 86_400_000;
const FRAME_DAYS = 10;
const FRAMES_FULL = 220; // steps kept in full, about six game years
const FRAMES_SENT = 240;
const CHRONICLE_PRUNE_EVERY = 60 * 60_000;
// Live connections are re-opened regularly so that sign-in changes take effect.
const SOCKET_LIFETIME = 10 * 60_000;
const SOCKET_LIMIT = 400;
const MESSAGE_LIMIT = 262_144;
const COMPRESS_OVER = 4_096;
const AWAKE_AFTER_SYNC = 25_000;
// Private worlds: how often they move, how long they run alone, and how much has already happened when they begin.
const TICK_WATCHED = 60_000;
const TICK_ALONE = 5 * 60_000;
const WATCHED = 3 * 60_000;
const SEEN_EVERY = 30_000;
const AWAY_LONG = 3 * 86_400_000;
const AWAY_SHORT = 10 * 60_000;
const HEAD_START = 10 * 3_600_000;
// A player may keep this many worlds. Only the one they are in runs; the others wait exactly as they were left.
const WORLDS_MOST = 3;
const WORLD_TABLES = ['world', 'world_parts', 'ended_wars', 'intel_archives', 'diplomatic_cables', 'chronicle', 'frames'];
const PRIVATE_SPEEDS = [48, 96, 192];
const cleanName = value => {
  const name = String(value).trim().replace(/\s+/gu, ' ');
  if (!name || name.length > 24 || !/^[\p{L}\p{M}\p{N} .'’-]+$/u.test(name)) throw new ActionError('Choose a name of up to 24 letters.');
  return name;
};
const localhostSecret = 'this-signing-key-is-only-for-local-development';

function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers: {
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers,
  } });
}

async function bodyOf(request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) throw new ActionError('Expected JSON request.', 415);
  if (!request.body) throw new ActionError('Missing request body.');
  const stream = request.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (;;) {
    const { value, done } = await stream.read();
    if (done) break;
    size += value.byteLength;
    if (size > 16_384) {
      await stream.cancel();
      throw new ActionError('Request is too large.', 413);
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    const result = JSON.parse(text + decoder.decode());
    if (!result || Array.isArray(result) || typeof result !== 'object') throw new Error();
    return result;
  } catch { throw new ActionError('Invalid JSON request.'); }
}

// Everyone who signs in has a world of their own. Visitors watch the one that was always here.
const SHARED = 'shared-world-v1';
const sharedRoom = env => env.WORLD.get(env.WORLD.idFromName(SHARED));
const roomFor = (env, user) => user ? env.WORLD.get(env.WORLD.idFromName(`watcher-v1:${user.id}`)) : sharedRoom(env);
// What an administrator may still do to the visitors' world.
const STEWARD = new Set(['init', 'reset', 'announce', 'setSpeed']);

function callRoom(env, user, action, present, dev, viewOptions = {}, target = roomFor(env, user)) {
  return target.fetch('https://room.internal/state', {
    method: 'POST', headers: { 'X-Room-Role': user && !action?.steward ? 'private' : 'shared' }, body: JSON.stringify({ user, action, present, dev, viewOptions }),
  });
}

function admin(user, env) {
  if (!user) return null;
  return { ...user, admin: user.email === env.ADMIN_EMAIL?.toLowerCase() };
}

async function setLogin(response, secret, user, dev) {
  const headers = new Headers(response.headers);
  headers.append('Set-Cookie', cookieHeader(SESSION, await pack(secret, 'account', user, SESSION_SECONDS * 1000), SESSION_SECONDS, dev));
  headers.append('Set-Cookie', cookieHeader(NONCE, '', 0, dev));
  return new Response(response.body, { status: response.status, headers });
}

async function api(request, env, url) {
  const path = url.pathname;
  const dev = development(env, url);
  const secret = dev ? localhostSecret : env.SESSION_SECRET?.length >= 32 ? env.SESSION_SECRET : null;
  const clientId = secret ? env.GOOGLE_CLIENT_ID || null : null;
  const post = request.method === 'POST';
  if (!post && request.method !== 'GET') throw new ActionError('Method not allowed.', 405);
  if (post && request.headers.get('Origin') !== url.origin) throw new ActionError('Open the app to make this request.', 403);
  const saved = await unpack(secret, 'account', cookieValue(request, SESSION));
  const user = admin(saved, env);
  if (!post && path === '/api/health') return json({ ok: true, googleReady: Boolean(clientId), mailReady: mailReady(env) });
  if (!post && path === '/api/reference') {
    const version = url.searchParams.get('v') || '';
    return roomFor(env, user).fetch(`https://room.internal/reference?v=${encodeURIComponent(version)}`);
  }
  if (!post && ['/api/chronicle', '/api/country', '/api/quote', '/api/replay'].includes(path)) return roomFor(env, user).fetch(`https://room.internal${path.slice(4)}${url.search}`);
  if (!post && path === '/api/state') {
    const compact = url.searchParams.get('compact') === '1';
    const includeOutreach = url.searchParams.get('outreach') !== '0';
    return callRoom(env, user, null, url.searchParams.get('present') === '1', dev, { compact, includeOutreach });
  }
  if (!post && path === '/api/live') {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') throw new ActionError('Expected a live connection.', 426);
    // Browsers send cookies with cross-site sockets, so only the app's own pages may connect.
    if (request.headers.get('Origin') !== url.origin) throw new ActionError('Open the app to make this request.', 403);
    return roomFor(env, user).fetch('https://room.internal/live', { headers: {
      Upgrade: 'websocket', 'X-Room-Session': encodeURIComponent(JSON.stringify({ user, dev })),
    } });
  }
  if (!post && path === '/api/auth/nonce') {
    if (!clientId) throw new ActionError('Google sign-in is awaiting configuration.', 503);
    const nonce = crypto.randomUUID();
    const signed = await pack(secret, 'nonce', nonce, 10 * 60_000);
    return json({ nonce }, 200, { 'Set-Cookie': cookieHeader(NONCE, signed, 600, dev) });
  }
  if (post && path === '/api/auth/google') {
    if (!clientId) throw new ActionError('Google sign-in is awaiting configuration.', 503);
    const nonce = await unpack(secret, 'nonce', cookieValue(request, NONCE));
    const { credential } = await bodyOf(request);
    const account = await googleUser(credential, clientId, nonce);
    if (!account) throw new ActionError('Google sign-in expired or could not be verified. Reload and try again.', 401);
    return setLogin(await callRoom(env, admin(account, env), null, true, dev), secret, account, dev);
  }
  if (post && path === '/api/auth/dev' && dev) {
    const { name } = await bodyOf(request);
    if (typeof name !== 'string' || !/^[\p{L}\p{N} _-]{1,40}$/u.test(name.trim())) throw new ActionError('Enter a local test name.');
    const localName = name.trim();
    const key = localName.toLowerCase().replace(/ +/g, '-');
    const account = { id: `local:${key}`, name: localName, email: key === 'admin' ? env.ADMIN_EMAIL : `${encodeURIComponent(key)}@example.test` };
    return setLogin(await callRoom(env, admin(account, env), null, true, dev), secret, account, dev);
  }
  if (post && path === '/api/auth/logout') {
    return json({ ok: true }, 200, { 'Set-Cookie': cookieHeader(SESSION, '', 0, dev) });
  }
  if (post && path === '/api/action') {
    if (!user) throw new ActionError('Sign in to play.', 401);
    const action = await bodyOf(request);
    if (typeof action.type !== 'string' || action.type.length > 32) throw new ActionError('Choose an action.');
    const compact = url.searchParams.get('compact') === '1';
    const includeOutreach = url.searchParams.get('outreach') !== '0';
    // A client with a live connection asks for a receipt and reads the change there.
    const receipt = url.searchParams.get('ack') === '1';
    if (action.steward === true) {
      if (!user.admin || !STEWARD.has(action.type)) throw new ActionError('Administrator access required.', 403);
      const done = await callRoom(env, user, action, true, dev, { receipt: true }, sharedRoom(env));
      return done.ok ? callRoom(env, user, null, true, dev, { compact, includeOutreach }) : done;
    }
    return callRoom(env, user, action, true, dev, { compact, includeOutreach, receipt });
  }
  return json({ error: 'Endpoint not found.' }, 404);
}

function compressed(text) {
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
}

async function verifyMailEnvelope(request, env) {
  if (request.method !== 'POST' || !env.GMAIL_WAR_RELAY_URL) return json({ error: 'Endpoint not found.' }, 404);
  const { envelope } = await bodyOf(request);
  const data = await unpack(env.SESSION_SECRET, 'war-mail', envelope);
  if (!data) return json({ error: 'Invalid notice.' }, 401);
  return json({ notice: data });
}

export class WorldRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.makeTables();
    // Facts about this room itself, and the god it belongs to. Neither is cleared when a new world begins.
    this.sql.exec('CREATE TABLE IF NOT EXISTS room (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    this.meta = Object.fromEntries(this.sql.exec('SELECT key, value FROM room').toArray().map(row => [row.key, JSON.parse(row.value)]));
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.open();
  }

  makeTables() {
    this.sql.exec('CREATE TABLE IF NOT EXISTS world (id INTEGER PRIMARY KEY CHECK (id = 1), state TEXT NOT NULL)');
    this.sql.exec(`CREATE TABLE IF NOT EXISTS mail (
      id TEXT PRIMARY KEY, recipient TEXT NOT NULL, details TEXT NOT NULL, due INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0
    )`);
    // Earlier releases kept war briefings here. The War Room no longer has them.
    this.sql.exec('DROP TABLE IF EXISTS war_return_briefings');
    this.sql.exec(`CREATE TABLE IF NOT EXISTS ended_wars (
      id TEXT PRIMARY KEY, ended_at INTEGER NOT NULL, details TEXT NOT NULL
    )`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS intel_archives (
      nation TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, details TEXT NOT NULL,
      PRIMARY KEY (nation, id)
    )`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS diplomatic_cables (
      id TEXT PRIMARY KEY, at INTEGER NOT NULL, details TEXT NOT NULL
    )`);
    this.sql.exec('CREATE TABLE IF NOT EXISTS world_parts (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    // Everything that has happened in this campaign. The campaign itself keeps only the latest events.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS chronicle (
      id INTEGER PRIMARY KEY, level INTEGER NOT NULL, at INTEGER NOT NULL, nations TEXT NOT NULL, details TEXT NOT NULL
    )`);
    this.sql.exec('CREATE INDEX IF NOT EXISTS chronicle_level ON chronicle (level, id)');
    // How every country was doing, every ten game days, for replaying the map.
    this.sql.exec('CREATE TABLE IF NOT EXISTS frames (step INTEGER PRIMARY KEY, at INTEGER NOT NULL, state TEXT NOT NULL)');
  }

  // Loads the world whose tables are in place, and brings it up to the rules of this release.
  open() {
    const restored = this.load();
    this.savedFrame = undefined;
    const newest = this.sql.exec('SELECT MAX(id) AS id FROM chronicle').toArray()[0]?.id ?? 0;
    // After a rollback the campaign counts from an earlier event, and those numbers are written again.
    this.savedEventId = Math.min(newest, this.world?.eventSequence ?? 0);
    this.chroniclePrunedAt = 0;
    // What each live connection holds. After hibernation it is rebuilt from what the client reports.
    this.held = new WeakMap();
    this.revision ??= 0;
    this.savedEndedWarIds = new Set();
    this.savedIntelIds = new Map();
    this.savedCableIds = new Set();
    let migratedNormalized = restored;
    if (this.world) {
      // Hydrate ended_wars alongside active wars.
      const existingWarIds = new Set((this.world.wars ??= []).map(war => war.id));
      if (this.world.wars.some(war => war.status === 'ended')) migratedNormalized = true;
      for (const row of this.sql.exec('SELECT id, details FROM ended_wars ORDER BY ended_at DESC, id').toArray()) {
        this.savedEndedWarIds.add(row.id);
        if (!existingWarIds.has(row.id)) {
          this.world.wars.push(JSON.parse(row.details));
          existingWarIds.add(row.id);
        }
      }
      // Hydrate intel_archives.
      if (this.world.intelArchives && Object.keys(this.world.intelArchives).length) migratedNormalized = true;
      for (const row of this.sql.exec('SELECT nation, id, details FROM intel_archives ORDER BY at DESC, id').toArray()) {
        const archives = (this.world.intelArchives ??= {});
        const list = (archives[row.nation] ??= []);
        if (!list.some(item => item.id === row.id)) list.push(JSON.parse(row.details));
        if (!this.savedIntelIds.has(row.nation)) this.savedIntelIds.set(row.nation, new Set());
        this.savedIntelIds.get(row.nation).add(row.id);
      }
      // Hydrate diplomatic_cables.
      if (this.world.cables?.length) migratedNormalized = true;
      const existingCableIds = new Set((this.world.cables ??= []).map(cable => cable.id));
      for (const row of this.sql.exec('SELECT id, details FROM diplomatic_cables ORDER BY at DESC, id').toArray()) {
        this.savedCableIds.add(row.id);
        if (!existingCableIds.has(row.id)) {
          this.world.cables.push(JSON.parse(row.details));
          existingCableIds.add(row.id);
        }
      }
      if (this.world.cables.length > 1) this.world.cables.sort((a, b) => b.at - a.at);
    }
    const usUpdated = upgradeInitialUsParty(this.world);
    const partiesUpdated = upgradeInitialHistoricalParties(this.world);
    const beliefsUpdated = upgradeBeliefProfiles(this.world);
    const profilesUpdated = upgradeHistoricalProfiles(this.world);
    const poolsUpdated = upgradeMilitaryPools(this.world);
    const intelligenceUpdated = seedNationalIntelligence(this.world);
    const diplomacyUpdated = updateHistoricalDiplomacy(this.world, this.world?.lastTick);
    const balanceUpdated = upgradeBalance(this.world);
    const livingUpdated = enableLivingWorld(this.world);
    const featuresUpdated = upgradeFeatures(this.world);
    const briefingsCleared = upgradeWarPresence(this.world);
    const now = Date.now();
    const combatUpdated = upgradeContinuousCombat(this.world, now);
    const warsUpdated = startWaitingAiWars(this.world, now, id =>
      this.sql.exec("SELECT 1 FROM mail WHERE json_extract(details, '$.warId') = ? LIMIT 1", id).toArray().length > 0);
    if (migratedNormalized || usUpdated || partiesUpdated || beliefsUpdated || profilesUpdated || poolsUpdated || diplomacyUpdated || warsUpdated || intelligenceUpdated || combatUpdated || balanceUpdated || featuresUpdated || livingUpdated || briefingsCleared) this.save(this.world);
  }

  // Reads the campaign. Returns true when the rows need to be written again.
  load() {
    this.savedRows = new Map(this.sql.exec('SELECT key, value FROM world_parts').toArray().map(row => [row.key, row.value]));
    const snapshot = this.sql.exec("SELECT json_extract(state, '$.lastTick') AS tick FROM world WHERE id = 1").toArray()[0];
    this.snapshotTick = snapshot?.tick ?? 0;
    const stored = this.savedRows.size ? fromRows(this.savedRows) : null;
    // A snapshot newer than the rows was written by an earlier release after a rollback, so it wins.
    if (stored && !(this.snapshotTick > stored.lastTick)) {
      this.world = stored;
      return false;
    }
    this.world = JSON.parse(this.sql.exec('SELECT state FROM world WHERE id = 1').toArray()[0]?.state || 'null');
    return Boolean(this.world);
  }

  // `decision` marks a change made by a person, which the rollback snapshot should include at once.
  save(world, outbox = [], resetting = false, extraOps = null, decision = false) {
    const activeWars = [];
    const endedWars = new Map();
    for (const war of world.wars ?? []) {
      if (war.status === 'ended') endedWars.set(war.id, war);
      else activeWars.push(war);
    }
    const intel = new Map();
    for (const [nationId, reports] of Object.entries(world.intelArchives ?? {})) {
      if (reports?.length) intel.set(nationId, new Map(reports.map(report => [report.id, report])));
    }
    const cables = new Map((world.cables ?? []).map(cable => [cable.id, cable]));
    const { intelArchives: _archives, cables: _cables, ...baseWorld } = world;
    const state = { ...baseWorld, wars: activeWars };
    const rows = toRows(state);
    let snapshot = null;
    if (resetting || decision || !this.snapshotTick || world.lastTick - this.snapshotTick >= SNAPSHOT_INTERVAL) {
      const text = JSON.stringify(state);
      if (new TextEncoder().encode(text).byteLength <= SNAPSHOT_LIMIT) snapshot = text;
    }

    this.ctx.storage.transactionSync(() => {
      for (const [key, value] of rows) {
        if (this.savedRows.get(key) === value) continue;
        this.sql.exec('INSERT INTO world_parts (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
      }
      for (const key of this.savedRows.keys()) {
        if (!rows.has(key)) this.sql.exec('DELETE FROM world_parts WHERE key = ?', key);
      }
      if (world.watcher) this.remember('god', recordOf(world.watcher.god, [...new Set([...(this.meta.god?.finished ?? []), world.watcher.finished].filter(Boolean))]));
      if (snapshot) this.sql.exec('INSERT INTO world (id, state) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET state = excluded.state', snapshot);
      if (resetting) {
        this.sql.exec('DELETE FROM mail');
        this.sql.exec('DELETE FROM ended_wars');
        this.sql.exec('DELETE FROM intel_archives');
        this.sql.exec('DELETE FROM diplomatic_cables');
        this.sql.exec('DELETE FROM chronicle');
        this.sql.exec('DELETE FROM frames');
      } else {
        for (const id of this.savedEndedWarIds) {
          if (!endedWars.has(id)) this.sql.exec('DELETE FROM ended_wars WHERE id = ?', id);
        }
        for (const [nationId, ids] of this.savedIntelIds) {
          for (const id of ids) {
            if (!intel.get(nationId)?.has(id)) this.sql.exec('DELETE FROM intel_archives WHERE nation = ? AND id = ?', nationId, id);
          }
        }
        for (const id of this.savedCableIds) {
          if (!cables.has(id)) this.sql.exec('DELETE FROM diplomatic_cables WHERE id = ?', id);
        }
      }
      for (const [id, war] of endedWars) {
        if (resetting || !this.savedEndedWarIds.has(id)) {
          this.sql.exec('INSERT OR REPLACE INTO ended_wars (id, ended_at, details) VALUES (?, ?, ?)',
            id, war.endedAt ?? 0, JSON.stringify(war));
        }
      }
      for (const [nationId, reports] of intel) {
        for (const [id, report] of reports) {
          if (resetting || !this.savedIntelIds.get(nationId)?.has(id)) {
            this.sql.exec('INSERT OR REPLACE INTO intel_archives (nation, id, at, details) VALUES (?, ?, ?, ?)',
              nationId, id, report.receivedAt ?? report.at ?? 0, JSON.stringify(report));
          }
        }
      }
      for (const [id, cable] of cables) {
        if (resetting || !this.savedCableIds.has(id)) {
          this.sql.exec('INSERT OR REPLACE INTO diplomatic_cables (id, at, details) VALUES (?, ?, ?)',
            id, cable.at ?? 0, JSON.stringify(cable));
        }
      }
      for (const event of [...(world.events ?? [])].reverse()) {
        if (!resetting && event.id <= this.savedEventId) continue;
        this.sql.exec('INSERT OR REPLACE INTO chronicle (id, level, at, nations, details) VALUES (?, ?, ?, ?, ?)',
          event.id, levelRank(event.level), event.at, `|${event.nations.join('|')}|`, JSON.stringify(event));
      }
      if (world.living) {
        const step = Math.floor(domesticTime(world, world.lastTick) / (FRAME_DAYS * GAME_DAY));
        if (resetting || step !== this.savedFrame) {
          this.sql.exec('INSERT OR REPLACE INTO frames (step, at, state) VALUES (?, ?, ?)', step, world.lastTick, JSON.stringify(frameOf(world)));
          // The oldest frames are thinned rather than dropped.
          this.sql.exec('DELETE FROM frames WHERE step < ? AND step % 4 != 0', step - FRAMES_FULL);
          this.savedFrame = step;
        }
      }
      if (world.lastTick - this.chroniclePrunedAt > CHRONICLE_PRUNE_EVERY) {
        this.sql.exec('DELETE FROM chronicle WHERE level = 0 AND at < ?', world.lastTick - MURMURS_KEPT);
        this.chroniclePrunedAt = world.lastTick;
      }
      for (const item of outbox) {
        this.sql.exec('INSERT OR IGNORE INTO mail (id, recipient, details, due) VALUES (?, ?, ?, ?)', item.id, item.recipient, JSON.stringify(item.data), item.due);
      }
      extraOps?.();
    });
    this.savedEndedWarIds = new Set(endedWars.keys());
    this.savedIntelIds = new Map([...intel].map(([nationId, reports]) => [nationId, new Set(reports.keys())]));
    this.savedCableIds = new Set(cables.keys());
    this.savedEventId = world.eventSequence ?? 0;
    this.savedRows = rows;
    if (snapshot) this.snapshotTick = world.lastTick;
    this.world = world;
  }

  // A page of history, newest first. Filters: before (event id), level (this or more important), nation, kinds, q (words), ids, limit.
  chronicle(params) {
    const before = Number.parseInt(params.get('before') ?? '', 10);
    const limit = Math.max(1, Math.min(100, Number.parseInt(params.get('limit') ?? '', 10) || 50));
    const nation = params.get('nation') ?? '';
    if (nation && !Object.hasOwn(this.world?.nations ?? {}, nation)) throw new ActionError('Choose a country in this world.');
    const level = params.get('level') ?? 'story';
    if (!LEVELS.includes(level)) throw new ActionError('Choose one of the event levels.');
    const kinds = (params.get('kinds') ?? '').split(',').filter(Boolean).slice(0, 12);
    const search = (params.get('q') ?? '').trim().toLowerCase().slice(0, 60);
    const ids = (params.get('ids') ?? '').split(',').filter(Boolean).map(Number).filter(Number.isSafeInteger).slice(0, 20);
    const where = ['id < ?', 'level >= ?'];
    const values = [Number.isFinite(before) ? before : Number.MAX_SAFE_INTEGER, ids.length ? 0 : levelRank(level)];
    if (nation) { where.push('instr(nations, ?) > 0'); values.push(`|${nation}|`); }
    if (kinds.length) { where.push(`json_extract(details, '$.kind') IN (${kinds.map(() => '?').join(', ')})`); values.push(...kinds); }
    if (search) { where.push("instr(lower(json_extract(details, '$.message')), ?) > 0"); values.push(search); }
    if (ids.length) { where.push(`id IN (${ids.map(() => '?').join(', ')})`); values.push(...ids); }
    const rows = this.sql.exec(`SELECT details FROM chronicle WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ?`, ...values, limit).toArray();
    const events = rows.map(row => JSON.parse(row.details));
    return { worldId: this.world?.id ?? null, events, next: events.length === limit ? events.at(-1).id : null };
  }

  // The history of the map: one frame for every ten game days, thinned to what a replay can use.
  frames() {
    const rows = this.sql.exec('SELECT at, state FROM frames ORDER BY step').toArray();
    const every = Math.max(1, Math.ceil(rows.length / FRAMES_SENT));
    return { worldId: this.world?.id ?? null, nations: Object.keys(this.world?.nations ?? {}), frames: rows.filter((_, index) => index % every === 0 || index === rows.length - 1).map(row => ({ at: row.at, ...JSON.parse(row.state) })) };
  }

  remember(key, value) {
    const text = JSON.stringify(value);
    if (JSON.stringify(this.meta[key]) === text) return;
    this.meta[key] = value;
    this.sql.exec('INSERT INTO room (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, text);
  }

  get private() { return this.meta.role === 'private'; }

  // A private world runs on a clock of its own, which stands still while it is paused.
  now(real = Date.now()) {
    const { offset = 0, pausedAt = null } = this.meta.clock ?? {};
    return this.private ? (pausedAt ?? real) - offset : real;
  }

  pause(kind, at = Date.now()) {
    const clock = this.meta.clock ?? {};
    if (clock.pausedAt == null) this.remember('clock', { offset: clock.offset ?? 0, pausedAt: at, kind });
  }

  resume(real = Date.now()) {
    const clock = this.meta.clock;
    if (clock?.pausedAt == null) return;
    this.remember('clock', { offset: (clock.offset ?? 0) + Math.max(0, real - clock.pausedAt), pausedAt: null });
  }

  // Someone opened their world. One that stopped because nobody was there starts again.
  async arrive(real = Date.now()) {
    if (!this.private) return;
    if (this.meta.clock?.kind === 'away' && this.meta.clock.pausedAt != null) this.resume(real);
    if (real - (this.meta.seen ?? 0) > SEEN_EVERY) this.remember('seen', real);
    await this.schedule(real);
  }

  async schedule(real = Date.now()) {
    if (!this.world || !this.private || this.meta.clock?.pausedAt != null) return;
    const watched = this.ctx.getWebSockets().length > 0 || real - (this.meta.seen ?? 0) < WATCHED;
    const next = real + (watched ? TICK_WATCHED : TICK_ALONE);
    // An alarm that should have rung long ago was lost, and one set while nobody was here is too far off.
    const due = await this.ctx.storage.getAlarm();
    if (due !== null && due > real - TICK_WATCHED && due <= next) return;
    await this.ctx.storage.setAlarm(next);
  }

  async alarm() {
    const real = Date.now();
    if (!this.world || !this.private || this.meta.clock?.pausedAt != null) return;
    const limit = this.meta.whenAway === 'pause' ? AWAY_SHORT : AWAY_LONG;
    const stop = (this.meta.seen ?? real) + limit;
    if (real >= stop) {
      // Stop where the limit fell, however late this alarm rings.
      this.pause('away', Math.max(stop, Math.min(real, this.world.lastTick + (this.meta.clock?.offset ?? 0))));
      return;
    }
    const next = structuredClone(this.world);
    advanceWorld(next, this.now(real));
    this.save(next);
    this.announce();
    await this.schedule(real);
  }

  // The visitors' world is numbered in the configuration. Raising the number replaces it, once, and erases the one before.
  renewPublic(real) {
    const edition = this.env.PUBLIC_EDITION;
    if (this.private || !edition || this.meta.edition === edition) return false;
    const next = this.makeBusy(new Date(real).getUTCFullYear(), real);
    this.save(next, [], true, null, true);
    this.remember('edition', edition);
    this.announce();
    return true;
  }

  // A world that begins a little in the past, so that much is already going on in it.
  makeBusy(year, now) {
    const next = makeWorld(year, now - HEAD_START, new Date(now).getUTCFullYear());
    next.speed = PRIVATE_SPEEDS.at(-1);
    next.clockChanges = [{ at: next.startedAt, elapsed: 0, speed: next.speed }];
    enableLivingWorld(next);
    advanceWorld(next, now);
    return next;
  }

  // A moment in history, on its first morning.
  makeTimeline(id, goal, now) {
    const start = now - 30 * 60_000;
    const next = makeWorld(TIMELINES[id].year, start, undefined, { timeline: true });
    next.speed = PRIVATE_SPEEDS.at(-1);
    next.clockChanges = [{ at: start, elapsed: 0, speed: next.speed }];
    enableLivingWorld(next);
    beginTimeline(next, id, goal, start, (kind, message, details) => emit(next, kind, message, start, details));
    advanceWorld(next, now);
    return next;
  }

  // Puts the current world away. Its tables keep their contents under another name.
  park(real) {
    const slot = this.meta.slot ?? 'a';
    this.pause('parked', real);
    const { world } = this;
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('DROP INDEX IF EXISTS chronicle_level');
      for (const table of WORLD_TABLES) this.sql.exec(`ALTER TABLE ${table} RENAME TO ${table}__${slot}`);
      this.remember('saves', { ...this.meta.saves, [slot]: { ...this.describe(world), clock: this.meta.clock, at: real } });
      this.makeTables();
    });
    this.open();
  }

  // Brings another world back, as it was.
  fetchWorld(slot, real) {
    const { [slot]: held, ...saves } = this.meta.saves ?? {};
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('DROP INDEX IF EXISTS chronicle_level');
      for (const table of WORLD_TABLES) {
        this.sql.exec(`DROP TABLE ${table}`);
        this.sql.exec(`ALTER TABLE ${table}__${slot} RENAME TO ${table}`);
      }
      this.makeTables();
      this.remember('saves', saves);
      this.remember('slot', slot);
      this.remember('clock', held.clock ?? { offset: 0, pausedAt: null });
    });
    this.open();
    if (this.meta.clock?.kind === 'parked') this.resume(real);
    returnTo(this.world, this.meta.god);
    this.save(this.world, [], false, null, true);
  }

  // What the player's list of worlds says about one.
  describe(world) {
    const { timeline, watcher } = world;
    return { id: world.id, year: world.startYear, date: gameTimeAt(world, world.lastTick), timeline: timeline?.id ?? null, over: Boolean(timeline?.summary), favourites: (watcher?.god.favourites ?? []).map(item => world.nations[item.nation]?.name).filter(Boolean) };
  }
  worlds() {
    const parked = Object.entries(this.meta.saves ?? {}).map(([slot, { clock, ...save }]) => ({ slot, current: false, ...save }));
    return [...(this.world?.watcher ? [{ slot: this.meta.slot ?? 'a', current: true, ...this.describe(this.world) }] : []), ...parked];
  }

  // Asks for a different world or a new one. Returns false if the action is about something else.
  travel(action, real) {
    const saves = this.meta.saves ?? {};
    if (action.type === 'newWorld') {
      const id = action.timeline ? String(action.timeline) : null;
      if (id && !Object.hasOwn(TIMELINES, id)) throw new ActionError('Choose one of the timelines.');
      cleanName(action.name ?? this.meta.god?.name ?? 'The Watcher');
      if (!id) makeWorld(action.year, real);
      if (this.world) {
        if (action.keep === true) {
          if (Object.keys(saves).length + 1 >= WORLDS_MOST) throw new ActionError(`You can keep ${WORLDS_MOST} worlds. Let one go first.`, 409);
          this.settleNow(real);
          this.park(real);
          this.remember('slot', ['a', 'b', 'c', 'd'].find(slot => !this.meta.saves[slot]));
        } else if (action.confirm !== true) throw new ActionError('Confirm that you want to leave this world for a new one.', 409);
      }
      this.begin(action, real);
      return true;
    }
    if (action.type !== 'switchWorld' && action.type !== 'forgetWorld') return false;
    const slot = String(action.slot ?? '');
    if (!Object.hasOwn(saves, slot)) throw new ActionError('That world is not there any more.', 404);
    if (action.type === 'forgetWorld') {
      if (action.confirm !== true) throw new ActionError('Confirm that you want to let this world go.', 409);
      const { [slot]: _gone, ...rest } = saves;
      this.ctx.storage.transactionSync(() => {
        for (const table of WORLD_TABLES) this.sql.exec(`DROP TABLE IF EXISTS ${table}__${slot}`);
        this.remember('saves', rest);
      });
      return true;
    }
    if (this.world) {
      this.settleNow(real);
      this.park(real);
    }
    this.fetchWorld(slot, real);
    return true;
  }

  settleNow(real) {
    const next = structuredClone(this.world);
    advanceWorld(next, this.now(real));
    this.save(next, [], false, null, true);
  }

  begin({ year, name, sigil, rivals, timeline, goal }, real) {
    const held = this.meta.god ?? {};
    const record = { ...held, name: cleanName(name ?? held.name ?? 'The Watcher'), sigil: SIGILS.includes(sigil) ? sigil : held.sigil };
    const next = timeline ? this.makeTimeline(String(timeline), goal, real) : this.makeBusy(year, real);
    enterWorld(next, record, { temper: rivals });
    this.remember('clock', { offset: 0, pausedAt: null });
    this.save(next, [], true, null, true);
  }

  // The owner of a private world acts. Nothing else is possible here.
  async command(user, action, real) {
    if (this.travel(action, real)) return;
    if (!this.world?.watcher) throw new ActionError('Begin a world first.', 409);
    if (action.worldId !== this.world.id) throw new ActionError('The world changed. Refresh before trying again.', 409);
    if (action.type === 'clock') {
      if (action.paused === true) {
        const next = structuredClone(this.world);
        advanceWorld(next, this.now(real));
        this.save(next, [], false, null, true);
        this.pause('user', real);
      } else if (action.paused === false) this.resume(real);
      if (action.speed !== undefined) {
        if (!PRIVATE_SPEEDS.includes(action.speed)) throw new ActionError(`Choose a speed: ${PRIVATE_SPEEDS.join(', ')}.`);
        const next = structuredClone(this.world);
        const now = this.now(real);
        advanceWorld(next, now);
        if (next.speed !== action.speed) {
          next.clockChanges.push({ at: now, elapsed: gameElapsed(next, now), speed: action.speed });
          next.speed = action.speed;
        }
        this.save(next, [], false, null, true);
      }
      if (action.whenAway !== undefined) {
        if (!['run', 'pause'].includes(action.whenAway)) throw new ActionError('Choose what happens while you are away.');
        this.remember('whenAway', action.whenAway);
      }
      return;
    }
    if (!Object.hasOwn(WATCHER_ACTIONS, action.type)) throw new ActionError('That is not something a god does.');
    const now = this.now(real);
    const next = structuredClone(this.world);
    advanceWorld(next, now);
    try {
      WATCHER_ACTIONS[action.type](next, action, now, (kind, message, details) => emit(next, kind, message, now, details));
    } catch (error) {
      // A finished ritual that no longer makes sense has already been paid back.
      if (error.settled) this.save(next, [], false, null, true);
      throw new ActionError(error.message || 'That could not be done.');
    }
    this.save(next, [], false, null, true);
  }

  // Someone is looking at the world: bring it up to date and record their visit.
  observe(user, present, now) {
    if (!this.world || !user || !present) return;
    if (this.private) {
      if (now - this.world.lastTick >= STATE_INTERVAL) {
        const next = structuredClone(this.world);
        advanceWorld(next, now);
        witness(next);
        this.save(next);
      } else if (witness(this.world)) this.save(this.world);
      return;
    }
    const nation = nationOf(this.world, user.id);
    const returning = nation && now - nation.lastSeen > PRESENCE;
    if (returning || now - this.world.lastTick >= STATE_INTERVAL) {
      const next = structuredClone(this.world);
      const notices = [];
      advanceWorld(next, now, this.notifier(next, notices, now));
      markPresent(next, user, now);
      this.save(next, notices);
      if (notices.length) this.ctx.waitUntil(this.flushMail(now));
    } else {
      // Retain concurrent heartbeat arrivals, even when another player already advanced the simulation.
      markPresent(this.world, user, now);
    }
  }

  payload(user, dev, viewOptions, now) {
    return {
      ...viewWorld(this.world, user, viewOptions), serverNow: now,
      user: user ? { name: user.name, admin: user.admin } : null,
      googleClientId: this.env.SESSION_SECRET?.length >= 32 ? this.env.GOOGLE_CLIENT_ID || null : null,
      mode: this.private ? 'private' : 'shared',
      ...(this.private ? { god: this.meta.god ?? null, worlds: this.worlds(), worldsMost: WORLDS_MOST, clock: { paused: this.meta.clock?.pausedAt != null, whenAway: this.meta.whenAway ?? 'run', speeds: PRIVATE_SPEEDS } } : {}),
      mailReady: mailReady(this.env), development: dev, maxStartYear: new Date(now).getUTCFullYear(),
    };
  }

  // Tells connected players that something changed. Each asks for the difference when ready to show it.
  announce() {
    for (const socket of this.ctx.getWebSockets()) {
      try { socket.send('{"t":"changed"}'); } catch { /* The connection is already closing. */ }
    }
  }

  connect(request) {
    if (this.ctx.getWebSockets().length >= SOCKET_LIMIT) return json({ error: 'Live updates are busy.' }, 503);
    const session = JSON.parse(decodeURIComponent(request.headers.get('X-Room-Session')));
    if (session.user) this.remember('role', 'private');
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ ...session, until: Date.now() + SOCKET_LIFETIME });
    return new Response(null, { status: 101, webSocket: client });
  }

  // Waking from hibernation reads the whole campaign again, so stay loaded while someone is actively watching.
  // With no timer pending, quiet connections let the object hibernate.
  stayAwake() {
    clearTimeout(this.awake);
    this.awake = setTimeout(() => {}, AWAKE_AFTER_SYNC);
  }

  async webSocketMessage(socket, message) {
    let sequence = null;
    try {
      if (typeof message !== 'string' || message.length > MESSAGE_LIMIT) return socket.close(1009, 'Message not accepted');
      const request = JSON.parse(message);
      if (request?.t !== 'sync') return;
      sequence = request.n;
      const { user, dev, until } = socket.deserializeAttachment();
      const real = Date.now();
      if (real >= until) return socket.close(4001, 'Reconnect');
      this.stayAwake();
      if (request.present === true) await this.arrive(real);
      const now = this.now(real);
      const known = this.held.get(socket);
      let base = known && known.revision === request.rev ? known.hashes : null;
      if (!base && request.have && typeof request.have === 'object') base = new Map(Object.entries(request.have));
      if (!base) return socket.send(JSON.stringify({ t: 'need', n: sequence }));
      this.observe(user, request.present === true, now);
      const { serverNow, ...payload } = this.payload(user, dev, { compact: true, includeOutreach: request.outreach === true }, now);
      const { set, drop, hashes } = makeDelta(payload, base, ['publicOutreach']);
      const revision = `${real.toString(36)}-${++this.revision}`;
      this.held.set(socket, { revision, hashes });
      const reply = JSON.stringify({ t: 'state', n: sequence, rev: revision, serverNow, set, drop });
      socket.send(reply.length > COMPRESS_OVER ? await compressed(reply) : reply);
    } catch (error) {
      console.error('Live update failed', error);
      try { socket.send(JSON.stringify({ t: 'error', n: sequence })); } catch { /* The connection is gone. */ }
    }
  }

  webSocketClose(socket, code) {
    try { socket.close(code === 1005 || code === 1006 || code === 1015 ? 1000 : code); } catch { /* Already closed. */ }
  }

  webSocketError(socket) {
    try { socket.close(1011); } catch { /* Already closed. */ }
  }

  queueMail(world, outbox, targetId, data, now) {
    if (!mailReady(this.env)) throw new ActionError('Player war declarations open when email alerts are available.', 503);
    const recipient = world.players[targetId]?.email;
    if (!recipient) throw new ActionError('The other player needs to sign in again before they can receive a war warning.', 409);
    outbox.push({ id: `${world.id}/${data.warId}/${targetId}`, recipient, data, due: now });
    return 'pending';
  }

  // How AI governments send a player the war warning. Without email delivery they leave players alone.
  notifier(world, outbox, now) {
    return mailReady(this.env) ? (target, data) => this.queueMail(world, outbox, target, data, now) : undefined;
  }

  finishNotice(row, status, now) {
    const { warId } = JSON.parse(row.details);
    const next = this.world && structuredClone(this.world);
    const war = next?.wars.find(entry => entry.id === warId);
    if (!war?.noticePending || war.status === 'ended') {
      this.sql.exec('UPDATE mail SET done = ? WHERE id = ?', status, row.id);
      return;
    }
    delete war.noticePending;
    if (status < 0) {
      war.status = 'ended';
      war.result = 'cancelled';
      war.endedAt = now;
      emit(next, 'war', `The declaration between ${next.nations[war.attacker].name} and ${next.nations[war.defender].name} was cancelled because the email notice could not be sent.`, now);
    }
    this.save(next, [], false, () => {
      this.sql.exec('UPDATE mail SET done = ? WHERE id = ?', status, row.id);
    });
  }

  async flushMail(now) {
    const rows = this.sql.exec('SELECT * FROM mail WHERE done = 0 AND due <= ? ORDER BY due LIMIT 10', now).toArray();
    await Promise.all(rows.map(async row => {
      const { startsAt, warId } = JSON.parse(row.details);
      const war = this.world?.wars.find(entry => entry.id === warId);
      if (!war || war.status === 'ended' || row.attempts >= 8 || startsAt <= now) {
        this.finishNotice(row, -1, now);
        return;
      }
      if (!mailReady(this.env)) return;
      const delay = Math.min(60 * 60_000, 60_000 * 2 ** row.attempts);
      this.sql.exec('UPDATE mail SET due = ?, attempts = attempts + 1 WHERE id = ?', now + delay, row.id);
      try {
        await sendWarEmail(this.env, row);
        this.finishNotice(row, 1, Date.now());
      } catch (error) {
        console.warn('Declaration notice delivery pending', row.attempts + 1, String(error?.message));
      }
    }));
    this.sql.exec('DELETE FROM mail WHERE done != 0 AND due < ?', now - 2 * 86_400_000);
  }

  async fetch(request) {
    const now = Date.now();
    const path = new URL(request.url).pathname;
    if (path === '/tick') {
      if (this.renewPublic(now)) return new Response(null, { status: 204 });
      if (this.world) {
        const next = structuredClone(this.world);
        const notices = [];
        advanceWorld(next, now, this.notifier(next, notices, now));
        this.save(next, notices);
        this.announce();
      }
      await this.flushMail(now);
      return new Response(null, { status: 204 });
    }
    if (path === '/live') return this.connect(request);
    if (path === '/chronicle' || path === '/country' || path === '/quote' || path === '/replay') {
      try {
        const { searchParams } = new URL(request.url);
        if (path === '/replay') return json(this.frames());
        if (path === '/chronicle') return json(this.chronicle(searchParams));
        if (path === '/quote') {
          if (!this.world?.watcher) throw new ActionError('Begin a world first.', 409);
          const field = key => searchParams.get(key) || undefined;
          return json(viewQuote(this.world, { power: field('power'), target: field('target'), other: field('other'), war: field('war'), fate: field('fate'), option: field('option'), boost: Number(field('boost')) || 0 }));
        }
        const id = searchParams.get('id') ?? '';
        if (!this.world?.living || !Object.hasOwn(this.world.nations, id)) throw new ActionError('Choose a country in this world.', 404);
        return json(countryDetails(this.world, this.world.nations[id]));
      } catch (error) {
        if (error instanceof ActionError) return json({ error: error.message }, error.status);
        throw error;
      }
    }
    if (path === '/reference') {
      const ref = viewReference(this.world);
      const requested = new URL(request.url).searchParams.get('v');
      const cache = requested && requested === referenceVersion(this.world)
        ? { 'Cache-Control': 'public, max-age=3600, immutable' } : {};
      return json(ref, 200, cache);
    }
    if (path !== '/state') return json({ error: 'Endpoint not found.' }, 404);
    const { user, action, present, dev, viewOptions } = await request.json();
    if (user && !action?.steward && request.headers.get('X-Room-Role') === 'private') this.remember('role', 'private');
    try {
      if (this.private) {
        await this.arrive(now);
        if (action) {
          await this.command(user, action, now);
          await this.schedule(now);
          this.announce();
        } else this.observe(user, present, this.now(now));
        const at = this.now(now);
        return json(action && viewOptions?.receipt ? { ok: true, serverNow: at } : this.payload(user, dev, viewOptions, at));
      }
      if (action?.steward) action.worldId = this.world?.id;
      if (action?.type === 'init' || action?.type === 'reset') {
        if (!user?.admin) throw new ActionError('Administrator access required.', 403);
        if (action.type === 'init' && this.world) throw new ActionError('The world already exists.', 409);
        if (action.type === 'reset' && (!this.world || action.worldId !== this.world.id || action.confirm !== 'RESET')) throw new ActionError('Reload the current world and type RESET to confirm.', 409);
        const next = makeWorld(action.year, now);
        enableLivingWorld(next);
        markPresent(next, user, now);
        this.save(next, [], Boolean(this.world), null, true);
        this.announce();
      } else if (action) {
        if (!user) throw new ActionError('Sign in to play.', 401);
        const next = this.world && structuredClone(this.world);
        const notices = [];
        if (next) advanceWorld(next, now, this.notifier(next, notices, now));
        try {
          mutate(next, user, action, now, (target, data) => this.queueMail(next, notices, target, data, now));
        } catch (error) {
          if (error instanceof ActionError) throw error;
          throw new ActionError(error.message || 'That action could not be taken.');
        }
        this.save(next, notices, false, null, true);
        if (notices.length) this.ctx.waitUntil(this.flushMail(now));
        this.announce();
      } else this.observe(user, present, now);
      if (action && viewOptions?.receipt) return json({ ok: true, serverNow: now });
      return json(this.payload(user, dev, viewOptions, now));
    } catch (error) {
      if (error instanceof ActionError) return json({ error: error.message }, error.status);
      console.error('World request failed', error);
      return json({ error: 'The world could not save this request. Try again.' }, 500);
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      if (url.pathname === '/api/mail/verify') return await verifyMailEnvelope(request, env);
      return await api(request, env, url);
    }
    catch (error) {
      if (error instanceof ActionError) return json({ error: error.message }, error.status);
      console.error('API request failed', error);
      return json({ error: 'The server could not answer. Try again.' }, 500);
    }
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(sharedRoom(env).fetch('https://room.internal/tick').then(response => {
      if (!response.ok) throw new Error(`World tick failed (${response.status})`);
    }));
  },
};
