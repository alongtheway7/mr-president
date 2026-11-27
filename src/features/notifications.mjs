// Player notification feed and Web Push subscription management for key async events:
// approaching elections, a bill on your desk, war declarations, and finished queues.
import { constitutionOf } from '../domestic.mjs';
import { DEFAULT_SPEED } from '../clock.mjs';

const DAY_MS = 86_400_000;
const DOMESTIC_DAY = DAY_MS / DEFAULT_SPEED;
const ELECTION_NOTICE_DAYS = 24;
const MAX_ITEMS = 20;
const MAX_SUBSCRIPTIONS = 5;

export const NOTIFICATION_DEFAULTS = {
  elections: true,
  bills: true,
  wars: true,
  queues: true,
};

const VALID_KINDS = Object.keys(NOTIFICATION_DEFAULTS);

function queueSnapshot(nation) {
  return {
    buildRunning: nation.projects?.length ?? 0,
    buildQueued: nation.queue?.build?.length ?? 0,
    researchRunning: nation.research ? 1 : 0,
    researchQueued: nation.queue?.research?.length ?? 0,
  };
}

function ensureState(world, nation) {
  const player = world.players[nation.owner] ??= {};
  if (!player.notifications || player.notifications.nationId !== nation.id) {
    const existingWars = (world.wars ?? [])
      .filter(war => war.status !== 'ended' && (war.attackers.includes(nation.id) || war.defenders.includes(nation.id)))
      .map(war => war.id);
    player.notifications = {
      nationId: nation.id,
      prefs: { ...NOTIFICATION_DEFAULTS, ...(player.notifications?.prefs ?? {}) },
      seq: player.notifications?.seq ?? 0,
      readSeq: player.notifications?.seq ?? 0,
      items: [],
      sentKeys: existingWars.map(id => `war:${id}`),
      lastQueue: queueSnapshot(nation),
      pushSubscriptions: player.notifications?.pushSubscriptions ?? [],
    };
  }
  return player.notifications;
}

function pushAlert(state, key, kind, title, body, tab, at) {
  if (!state.prefs[kind]) return;
  if (state.sentKeys.includes(key)) return;
  state.sentKeys.push(key);
  if (state.sentKeys.length > 80) state.sentKeys = state.sentKeys.slice(-80);
  const seq = ++state.seq;
  state.items.unshift({ id: `n-${seq}`, seq, kind, title, body, tab, at });
  if (state.items.length > MAX_ITEMS) state.items.length = MAX_ITEMS;
}

function checkNationAlerts(world, nation, ctx) {
  const state = ensureState(world, nation);
  const now = ctx.to ?? ctx.now;
  const virtualNow = ctx.domesticTo ?? ctx.virtualNow;

  // 1. Approaching election
  if (nation.democratic && nation.nextElectionAt && !nation.candidate) {
    const remainingDays = (nation.nextElectionAt - virtualNow) / DOMESTIC_DAY;
    if (remainingDays > 0 && remainingDays <= ELECTION_NOTICE_DAYS) {
      pushAlert(
        state,
        `election:${nation.nextElectionAt}`,
        'elections',
        'Election approaching',
        `An election in ${nation.name} is approaching. Declare your candidacy on the Office desk.`,
        'office',
        now,
      );
    }
  }

  // 2. Bill on your desk
  if (nation.bill?.stage === 'review' && constitutionOf(nation).executiveReview) {
    const billKey = `bill:${nation.bill.id ?? nation.bill.name}:${Math.round((nation.bill.startedAt ?? 0) / 1000)}`;
    pushAlert(
      state,
      billKey,
      'bills',
      'Bill on your desk',
      `${nation.bill.name} awaits your signature or veto in ${nation.name}.`,
      'office',
      now,
    );
  }

  // 3. War declared
  for (const war of world.wars ?? []) {
    if (war.status === 'ended') continue;
    if (!war.attackers.includes(nation.id) && !war.defenders.includes(nation.id)) continue;
    const foes = (war.attackers.includes(nation.id) ? war.defenders : war.attackers)
      .map(id => world.nations[id]?.name ?? id)
      .join(', ');
    pushAlert(
      state,
      `war:${war.id}`,
      'wars',
      'War declared',
      war.status === 'warning'
        ? `War has been declared with ${foes}. Review your defenses before combat begins.`
        : `Your country is at war with ${foes}. Your war advisor has a recommendation.`,
      'war-room',
      now,
    );
  }

  const coalition = world.coalitions?.[nation.id];
  if (coalition) {
    const members = coalition.members.map(id => world.nations[id]?.name ?? id).join(', ');
    pushAlert(
      state,
      `coalition:${coalition.since}`,
      'wars',
      'Coalition formed against you',
      `${members} have united against ${nation.name} over its aggression. Open Diplomacy to review your reputation.`,
      'foreign',
      now,
    );
  }

  // 4. Queue finished (construction or research queue drained)
  const prev = state.lastQueue ?? queueSnapshot(nation);
  const curr = queueSnapshot(nation);
  if ((prev.buildRunning > 0 || prev.buildQueued > 0) && curr.buildRunning === 0 && curr.buildQueued === 0) {
    pushAlert(
      state,
      `queue:build:${Math.floor(now / 60_000)}`,
      'queues',
      'Construction queue finished',
      `All scheduled construction projects in ${nation.name} have completed.`,
      'economy',
      now,
    );
  }
  if ((prev.researchRunning > 0 || prev.researchQueued > 0) && curr.researchRunning === 0 && curr.researchQueued === 0) {
    pushAlert(
      state,
      `queue:research:${Math.floor(now / 60_000)}`,
      'queues',
      'Research queue finished',
      `Your research team in ${nation.name} is idle and ready for a new program.`,
      'economy',
      now,
    );
  }
  state.lastQueue = curr;
}

function cleanSubscription(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid push subscription.');
  const endpoint = typeof raw.endpoint === 'string' ? raw.endpoint.trim() : '';
  if (!/^https:\/\/[^\s]{10,1000}$/.test(endpoint)) throw new Error('Push subscription endpoint must be a valid HTTPS URL.');
  const p256dh = typeof raw.keys?.p256dh === 'string' ? raw.keys.p256dh.trim() : '';
  const auth = typeof raw.keys?.auth === 'string' ? raw.keys.auth.trim() : '';
  if (!p256dh || !auth || p256dh.length > 256 || auth.length > 128) throw new Error('Push subscription keys are missing.');
  return { endpoint, keys: { p256dh, auth }, savedAt: Date.now() };
}

export default {
  id: 'notifications',

  actions: {
    notificationPrefs(world, nation, action) {
      const state = ensureState(world, nation);
      for (const kind of VALID_KINDS) {
        if (Object.hasOwn(action, kind)) {
          state.prefs[kind] = action[kind] === true || action[kind] === 'true' || action[kind] === 'on';
        }
      }
    },

    ackNotifications(world, nation, action) {
      const state = ensureState(world, nation);
      const upTo = Number(action.upTo ?? state.seq);
      if (Number.isFinite(upTo) && upTo > state.readSeq) {
        state.readSeq = Math.min(state.seq, upTo);
      }
    },

    savePushSubscription(world, nation, action) {
      const state = ensureState(world, nation);
      if (action.removeEndpoint) {
        state.pushSubscriptions = state.pushSubscriptions.filter(sub => sub.endpoint !== action.removeEndpoint);
        return;
      }
      const sub = cleanSubscription(action.subscription);
      state.pushSubscriptions = [
        sub,
        ...state.pushSubscriptions.filter(existing => existing.endpoint !== sub.endpoint),
      ].slice(0, MAX_SUBSCRIPTIONS);
    },
  },

  advance(world, ctx) {
    for (const nation of Object.values(world.nations)) {
      if (!nation.owner) continue;
      checkNationAlerts(world, nation, ctx);
    }
  },

  view(world, nation) {
    if (!nation?.owner) return null;
    const state = ensureState(world, nation);
    const items = state.items.map(item => ({ ...item, unread: item.seq > state.readSeq }));
    return {
      prefs: { ...state.prefs },
      unread: items.filter(item => item.unread).length,
      latestSeq: state.seq,
      items: items.slice(0, 12),
      subscriptionCount: state.pushSubscriptions.length,
    };
  },

  claim(world, nation) {
    ensureState(world, nation);
  },

  release(world, nation) {
    const player = world.players[nation.owner];
    if (player?.notifications) {
      player.notifications.items = [];
      player.notifications.nationId = null;
    }
  },
};
