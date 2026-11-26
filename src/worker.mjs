import { DurableObject } from 'cloudflare:workers';
import { ActionError, advanceWorld, emit, makeWorld, markPresent, mutate, nationOf, PRESENCE, referenceVersion,
  upgradeBalance, upgradeBeliefProfiles, upgradeContinuousCombat, upgradeHistoricalProfiles, upgradeInitialHistoricalParties, upgradeInitialUsParty, upgradeMilitaryPools, viewReference, viewWorld } from './world.mjs';
import { startWaitingAiWars } from './diplomacy.mjs';
import { updateHistoricalDiplomacy } from './historical-diplomacy.mjs';
import { cookieHeader, cookieValue, development, googleUser, pack, unpack } from './session.mjs';
import { mailReady, sendWarEmail } from './mail.mjs';
import { seedNationalIntelligence } from './intelligence.mjs';
import { upgradeFeatures } from './features.mjs';

const SESSION = 'mr_session';
const NONCE = 'mr_nonce';
const SESSION_SECONDS = 14 * 86_400;
const STATE_INTERVAL = 10_000;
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

const room = env => env.WORLD.get(env.WORLD.idFromName('shared-world-v1'));

function callRoom(env, user, action, present, dev, viewOptions = {}) {
  return room(env).fetch('https://room.internal/state', {
    method: 'POST', body: JSON.stringify({ user, action, present, dev, viewOptions }),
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
    return room(env).fetch(`https://room.internal/reference?v=${encodeURIComponent(version)}`);
  }
  if (!post && path === '/api/state') {
    const compact = url.searchParams.get('compact') === '1';
    const includeOutreach = url.searchParams.get('outreach') !== '0';
    return callRoom(env, user, null, url.searchParams.get('present') === '1', dev, { compact, includeOutreach });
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
    return callRoom(env, user, action, true, dev, { compact, includeOutreach });
  }
  return json({ error: 'Endpoint not found.' }, 404);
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
    this.sql.exec('CREATE TABLE IF NOT EXISTS world (id INTEGER PRIMARY KEY CHECK (id = 1), state TEXT NOT NULL)');
    this.sql.exec(`CREATE TABLE IF NOT EXISTS mail (
      id TEXT PRIMARY KEY, recipient TEXT NOT NULL, details TEXT NOT NULL, due INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0
    )`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS war_return_briefings (
      player TEXT NOT NULL, id TEXT NOT NULL, observed INTEGER NOT NULL, details TEXT NOT NULL,
      PRIMARY KEY (player, id)
    )`);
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
    this.world = JSON.parse(this.sql.exec('SELECT state FROM world WHERE id = 1').toArray()[0]?.state || 'null');
    this.savedBriefingIds = new Map();
    this.savedEndedWarIds = new Set();
    this.savedIntelIds = new Map();
    this.savedCableIds = new Set();
    let migratedNormalized = false;
    if (this.world) {
      // Hydrate war_return_briefings (deduplicating against any legacy inline copy).
      for (const player of Object.values(this.world.players ?? {})) {
        if (player.warBriefings?.length) migratedNormalized = true;
      }
      for (const row of this.sql.exec('SELECT player, id, details FROM war_return_briefings ORDER BY observed DESC, id').toArray()) {
        const player = this.world.players[row.player] ??= {};
        const list = (player.warBriefings ??= []);
        if (!list.some(item => item.id === row.id)) list.push(JSON.parse(row.details));
        if (!this.savedBriefingIds.has(row.player)) this.savedBriefingIds.set(row.player, new Set());
        this.savedBriefingIds.get(row.player).add(row.id);
      }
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
    const featuresUpdated = upgradeFeatures(this.world);
    const now = Date.now();
    const combatUpdated = upgradeContinuousCombat(this.world, now);
    const warsUpdated = startWaitingAiWars(this.world, now, id =>
      this.sql.exec("SELECT 1 FROM mail WHERE json_extract(details, '$.warId') = ? LIMIT 1", id).toArray().length > 0);
    if (migratedNormalized || usUpdated || partiesUpdated || beliefsUpdated || profilesUpdated || poolsUpdated || diplomacyUpdated || warsUpdated || intelligenceUpdated || combatUpdated || balanceUpdated || featuresUpdated) this.save(this.world);
  }

  save(world, outbox = [], resetting = false, extraOps = null) {
    const briefings = new Map();
    const players = Object.fromEntries(Object.entries(world.players).map(([id, { warBriefings, ...player }]) => {
      if (warBriefings?.length) briefings.set(id, new Map(warBriefings.map(report => [report.id, report])));
      return [id, player];
    }));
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
    const compactState = JSON.stringify({ ...baseWorld, players, wars: activeWars });

    this.ctx.storage.transactionSync(() => {
      this.sql.exec('INSERT INTO world (id, state) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET state = excluded.state', compactState);
      if (resetting) {
        this.sql.exec('DELETE FROM mail');
        this.sql.exec('DELETE FROM war_return_briefings');
        this.sql.exec('DELETE FROM ended_wars');
        this.sql.exec('DELETE FROM intel_archives');
        this.sql.exec('DELETE FROM diplomatic_cables');
      } else {
        for (const [player, ids] of this.savedBriefingIds) {
          for (const id of ids) {
            if (!briefings.get(player)?.has(id)) this.sql.exec('DELETE FROM war_return_briefings WHERE player = ? AND id = ?', player, id);
          }
        }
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
      for (const [player, reports] of briefings) {
        for (const [id, report] of reports) {
          if (resetting || !this.savedBriefingIds.get(player)?.has(id)) {
            this.sql.exec('INSERT OR REPLACE INTO war_return_briefings (player, id, observed, details) VALUES (?, ?, ?, ?)',
              player, id, report.to, JSON.stringify(report));
          }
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
      for (const item of outbox) {
        this.sql.exec('INSERT OR IGNORE INTO mail (id, recipient, details, due) VALUES (?, ?, ?, ?)', item.id, item.recipient, JSON.stringify(item.data), item.due);
      }
      extraOps?.();
    });
    this.savedBriefingIds = new Map([...briefings].map(([player, reports]) => [player, new Set(reports.keys())]));
    this.savedEndedWarIds = new Set(endedWars.keys());
    this.savedIntelIds = new Map([...intel].map(([nationId, reports]) => [nationId, new Set(reports.keys())]));
    this.savedCableIds = new Set(cables.keys());
    this.world = world;
  }

  queueMail(world, outbox, targetId, data, now) {
    if (!mailReady(this.env)) throw new ActionError('Player war declarations open when email alerts are available.', 503);
    const recipient = world.players[targetId]?.email;
    if (!recipient) throw new ActionError('The other player needs to sign in again before they can receive a war warning.', 409);
    outbox.push({ id: `${world.id}/${data.warId}/${targetId}`, recipient, data, due: now });
    return 'pending';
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
      if (this.world) {
        const next = structuredClone(this.world);
        advanceWorld(next, now);
        this.save(next);
      }
      await this.flushMail(now);
      return new Response(null, { status: 204 });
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
    const arriving = present && this.world && user ? nationOf(this.world, user.id) : null;
    const returning = arriving && now - arriving.lastSeen > PRESENCE;
    try {
      if (action?.type === 'init' || action?.type === 'reset') {
        if (!user?.admin) throw new ActionError('Administrator access required.', 403);
        if (action.type === 'init' && this.world) throw new ActionError('The world already exists.', 409);
        if (action.type === 'reset' && (!this.world || action.worldId !== this.world.id || action.confirm !== 'RESET')) throw new ActionError('Reload the current world and type RESET to confirm.', 409);
        const next = makeWorld(action.year, now);
        markPresent(next, user, now);
        this.save(next, [], Boolean(this.world));
      } else if (action) {
        if (!user) throw new ActionError('Sign in to play.', 401);
        const next = this.world && structuredClone(this.world);
        if (next) advanceWorld(next, now);
        const notices = [];
        try {
          mutate(next, user, action, now, (target, data) => this.queueMail(next, notices, target, data, now));
        } catch (error) {
          if (error instanceof ActionError) throw error;
          throw new ActionError(error.message || 'That action could not be taken.');
        }
        this.save(next, notices);
        if (notices.length) this.ctx.waitUntil(this.flushMail(now));
      } else if (this.world && user && present && (returning || now - this.world.lastTick >= STATE_INTERVAL)) {
        const next = structuredClone(this.world);
        advanceWorld(next, now);
        markPresent(next, user, now);
        this.save(next);
      } else if (this.world && user && present) {
        // Retain concurrent heartbeat arrivals, even when another player already advanced the simulation.
        markPresent(this.world, user, now);
      }
      return json({
        ...viewWorld(this.world, user, viewOptions), serverNow: now,
        user: user ? { name: user.name, admin: user.admin } : null,
        googleClientId: this.env.SESSION_SECRET?.length >= 32 ? this.env.GOOGLE_CLIENT_ID || null : null,
        mailReady: mailReady(this.env), development: dev, maxStartYear: new Date(now).getUTCFullYear(),
      });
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
    ctx.waitUntil(room(env).fetch('https://room.internal/tick').then(response => {
      if (!response.ok) throw new Error(`World tick failed (${response.status})`);
    }));
  },
};
