// Movements that change how a country is governed. They grow in stages, and how a system arrives decides how long it lasts.
//
// nation.life.movement = { to, stage, strength, event, god, next, since }
import { GAME_DAY, setMark } from '../events.mjs';
import { hasTrait } from '../leaders.mjs';
import { chance } from '../seeded.mjs';

export const SYSTEMS = {
  'Presidential republic': 'a republic with a president', 'Parliamentary democracy': 'a parliamentary democracy', 'Constitutional monarchy': 'a constitutional monarchy', 'Federal republic': 'a federation of free states',
  'Absolute monarchy': 'an absolute monarchy', 'One-party republic': 'a one-party state', 'Military rule': 'military rule', Theocracy: 'rule by the faithful', 'Communist state': 'a communist state',
};
export const FREE = new Set(['Presidential republic', 'Parliamentary democracy', 'Constitutional monarchy', 'Federal republic']);
const CRIES = {
  'Presidential republic': 'Let us choose one of our own', 'Parliamentary democracy': 'Give us a parliament', 'Constitutional monarchy': 'A crown that answers to us', 'Federal republic': 'Let every province rule itself',
  'Absolute monarchy': 'Bring back the crown', 'One-party republic': 'One people, one party', 'Military rule': 'Only the army can save us', Theocracy: 'Let heaven govern', 'Communist state': 'Land, bread and the factories',
};
const STAGE_DAYS = 26;
const clamp = (value, low = 0, high = 100) => Math.max(low, Math.min(high, value));

// How far a system is from the one a country has. 0 is the same, 2 is the other side of the world.
export function distanceTo(nation, to) {
  if (nation.government === to) return 0;
  return Boolean(nation.democratic) === FREE.has(to) ? 1 : 2;
}

export function beginMovement(world, nation, to, strength, event, now, god) {
  nation.life.movement = { to, stage: 1, strength, event: event?.id ?? null, next: now + STAGE_DAYS * GAME_DAY, since: now, ...(god ? { god } : {}) };
}

const move = (nation, { happiness = 0, stability = 0, approval = 0 }) => {
  nation.happiness = clamp(nation.happiness + happiness);
  nation.approval = clamp(nation.approval + approval);
  nation.life.stability = clamp(nation.life.stability + stability);
};

// `replace` and `adopt` come from the core rules, which this module does not import.
export function advanceMovement(world, nation, day, now, real, emit, { replace, adopt }) {
  const movement = nation.life.movement;
  if (!movement || movement.next > now) return;
  if (nation.occupiedBy || nation.government === movement.to) { delete nation.life.movement; return; }
  const tell = (kind, message, level, extra = {}) => {
    const event = emit(kind, message, { type: 'movement', level, nations: [nation.id], at: real, causes: movement.event ? [movement.event] : [], ...extra });
    if (event) movement.event = event.id;
    return event;
  };
  const roll = chance(`${world.id}:movement:${nation.id}:${movement.to}:${movement.stage}:${day}`);
  const { stability } = nation.life;
  const willing = hasTrait(nation, 'reformer') || (hasTrait(nation, 'pious') && movement.to === 'Theocracy') || (hasTrait(nation, 'warlike') && movement.to === 'Military rule') || (hasTrait(nation, 'paranoid') && !FREE.has(movement.to));
  const push = movement.strength + (stability < 40 ? .15 : stability > 70 ? -.12 : 0) + (willing ? .15 : 0);
  movement.next = now + STAGE_DAYS * GAME_DAY;
  if (movement.stage === 1) {
    if (roll > push + .15) { tell('politics', `The meetings in ${nation.name} grow smaller, and the dream of ${SYSTEMS[movement.to]} fades.`, 'story'); delete nation.life.movement; return; }
    movement.stage = 2;
    const event = tell('politics', `“${CRIES[movement.to]}!” A movement for ${SYSTEMS[movement.to]} fills the squares of ${nation.name}.`, 'story', { why: 'It began as a pamphlet.', tags: ['unrest'] });
    move(nation, { stability: -7, approval: -5 });
    setMark(nation, 'unrest', 70, now, event);
    return;
  }
  if (movement.stage === 2) {
    movement.stage = 3;
    tell('politics', willing ? `${nation.leader} of ${nation.name} agrees to talk about ${SYSTEMS[movement.to]}.` : `${nation.life.spared ? 'The government' : nation.leader} of ${nation.name} refuses to hear another word about ${SYSTEMS[movement.to]}.`, 'story', { why: 'The squares have not emptied.' });
    move(nation, { stability: willing ? -2 : -9 });
    return;
  }
  delete nation.life.movement;
  if (roll > push) {
    const event = tell('politics', `The government of ${nation.name} outlasts the movement against it.`, 'story', { why: 'People went home when winter came.' });
    setMark(nation, 'ousted', 80, now, event);
    return;
  }
  const { leader } = nation;
  if (willing || stability >= 55) {
    adopt(nation, movement.to);
    const event = tell('reform', `${nation.name} becomes ${SYSTEMS[movement.to]}, without a shot fired.`, 'headline', { why: `${leader} signed what the squares had written.` });
    move(nation, { stability: 10, happiness: 6, approval: 8 });
    return event;
  }
  const next = replace(nation);
  adopt(nation, movement.to);
  const event = tell('revolution', `The old order falls in ${nation.name}. ${next} proclaims ${SYSTEMS[movement.to]}.`, 'headline', { why: 'Nobody in the palace would listen.', tags: ['ousted', 'reaction'] });
  move(nation, { stability: 4, happiness: 3 });
  // What was taken by force is not settled yet.
  setMark(nation, 'ousted', 150, now, event);
  setMark(nation, 'reaction', 260, now, event);
  return event;
}
