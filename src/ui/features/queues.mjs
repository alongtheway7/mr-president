// Build and research queues and standing orders on the Development tab.
import { ECONOMY_RULES, economyBasis, formatDollars, projectCost, projectMaxed, researchCost, RULES, techCost } from '../../domestic.mjs';
import { programCommitted, programName, PROGRAMS } from '../../programs.mjs';
import { QUEUE_RULES } from '../../features/queues.mjs';
import { app, due, featureState, gameDate, html, sendButton } from '../store.mjs';

const RESERVES = [0, 1, 2, 5, 10, 20, 40];
const name = (list, id) => list.find(entry => entry.id === id)?.name ?? id;
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const option = (value, text, selected) => `<option value="${html(value)}"${value === selected ? ' selected' : ''}>${html(text)}</option>`;
const statusLine = status => `${html(status.text)}${status.at ? ` · ${due(status.at)}` : ''}`;

function queuedJobs(items, list) {
  if (!items.length) return '<p class="subtle">Nothing is waiting.</p>';
  return items.map((item, index) => `<div class="war-participant">
    <strong>${index + 1}. ${html(name(list, item.id))} · ${formatDollars(item.cost)}</strong>
    <span>${statusLine(item.status)}</span>
    <div class="actions">${sendButton('Move up', 'queueMove', { key: item.key, move: 'up' }, '', index === 0)}
      ${sendButton('Move down', 'queueMove', { key: item.key, move: 'down' }, '', index === items.length - 1)}
      ${sendButton('Remove', 'queueRemove', { key: item.key })}</div>
  </div>`).join('');
}

function queueCard(kind, title, queue, list, choices, intro) {
  const full = queue.items.length >= queue.capacity;
  const unit = kind === 'build' ? 'project' : 'research program';
  return `<section class="card"><h3>${title}</h3>
    <p class="small subtle">${queue.items.length} of ${queue.capacity} waiting slots used${queue.items.length ? ` · about ${plural(queue.hours, 'real hour')} of work` : ''}. ${intro}</p>
    ${queuedJobs(queue.items, list)}
    ${full ? '<p class="small subtle">The queue is full.</p>' : choices.length ? `<form class="form" data-action="queueAdd">
      <input type="hidden" name="kind" value="${kind}">
      <label>Add to the queue<select name="item">${choices.join('')}</select></label>
      <div class="actions"><button type="submit" class="button">Queue ${unit}</button></div>
    </form>` : '<p class="small subtle">Nothing else can be queued right now.</p>'}
    ${queue.nextSlotIn ? `<p class="small subtle">Complete ${plural(queue.nextSlotIn, `more ${unit}`)} to earn another slot.</p>` : ''}
  </section>`;
}

function buildChoices(nation, queue) {
  const planned = [...(nation.projects ?? []), ...queue.items].filter(job => job.id === 'defense').length;
  const waiting = id => queue.items.filter(item => item.id === id).length;
  const planningRoom = entry => entry.id === 'defense' ? (nation.defenseLevel ?? 0) + planned < ECONOMY_RULES.maxDefenseLevel
    : !projectMaxed({ builds: { [entry.id]: (nation.builds?.[entry.id] ?? 0) + waiting(entry.id) } }, entry);
  return RULES.projects.filter(planningRoom)
    .map(entry => {
      const ahead = entry.repeatable ? 0 : queue.items.filter(item => item.id === entry.id).length;
      const builds = { ...nation.builds, [entry.id]: (nation.builds?.[entry.id] ?? 0) + ahead };
      return option(entry.id, `${entry.name} · ${formatDollars(projectCost({ ...nation, builds }, entry))}`);
    });
}

const currentYear = () => gameDate(Date.now() + app.clockOffset)?.getUTCFullYear();
const researchList = () => [...RULES.technologies,
  ...PROGRAMS.map(program => ({ id: program.id, name: programName(program, currentYear()) }))];

function researchChoices(nation, queue) {
  const year = currentYear();
  const programs = PROGRAMS.flatMap(program => {
    const level = programCommitted(nation, program) + queue.items.filter(item => item.id === program.id).length;
    return level < program.maxLevel
      ? [option(program.id, `${programName(program, year)} · level ${level + 1} · ${formatDollars(researchCost(nation, program, level))}`)] : [];
  });
  const taken = new Set([...(nation.knownTech ?? []), nation.research?.id, ...queue.items.map(item => item.id)]);
  return [...RULES.technologies.filter(tech => !taken.has(tech.id) && tech.year <= year)
    .map(tech => option(tech.id, `${tech.name} · ${formatDollars(techCost(nation, tech))}`)), ...programs];
}

function orderCard(nation, key, title, description, order, fields = '') {
  const reserve = order.reserve === undefined ? '' : `<label>Never spend the treasury below<select name="reserve">${
    [...new Set([...RESERVES, order.reserve])].sort((a, b) => a - b).map(days =>
      option(days, days ? `${plural(days, 'day')} of income · ${formatDollars(economyBasis(nation) * days)}` : 'No reserve', order.reserve)).join('')}</select></label>`;
  return `<details class="card" data-panel-key="order-${key}"><summary>${html(title)} · <strong>${order.on ? 'On' : 'Off'}</strong></summary>
    ${order.on ? `<p>${statusLine(order.status)}</p>` : ''}
    <p class="small subtle">${description}</p>
    <form class="form" data-action="queueOrder">
      <input type="hidden" name="order" value="${key}">
      <label>Order<select name="enabled">${option('on', 'On', order.on ? 'on' : 'off')}${option('off', 'Off', order.on ? 'on' : 'off')}</select></label>
      ${fields}${reserve}
      <div class="actions"><button type="submit" class="button">Save order</button></div>
    </form></details>`;
}

function standingOrders(nation, orders) {
  const { min, max } = QUEUE_RULES.happiness;
  const levels = [];
  for (let level = min; level <= max; level += 5) levels.push(level);
  const levelChoices = [...new Set([...levels, orders.happiness.min])].sort((a, b) => a - b)
    .map(level => option(level, `${level}%`, orders.happiness.min)).join('');
  const projectChoices = RULES.projects.map(entry => option(entry.id, entry.name, orders.reinvest.item)).join('');
  return `<section class="card"><h3>Standing orders</h3>
    <p class="small subtle">Your government follows these while you are away.</p>
    ${orderCard(nation, 'happiness', 'Keep happiness up', 'Starts Public services when happiness falls below your level. It takes the next free crew ahead of the queue.',
      orders.happiness, `<label>Start Public services below<select name="min">${levelChoices}</select></label>`)}
    ${orderCard(nation, 'reinvest', 'Reinvest surplus', 'Starts your chosen project when a crew is free, the construction queue is empty and no queued research is saving up.',
      orders.reinvest, `<label>Project<select name="item">${projectChoices}</select></label>`)}
    ${orderCard(nation, 'campaign', 'Stand for re-election', `Announces your candidacy ${QUEUE_RULES.campaignDays} game days before an election, for the usual ${RULES.campaignCost} influence.`,
      orders.campaign)}
  </section>`;
}

function render(nation) {
  const state = featureState('queues');
  if (!state) return '';
  return `${state.note ? `<p class="small subtle">${html(state.note)}</p>` : ''}
    ${queueCard('build', 'Construction queue', state.build, RULES.projects, buildChoices(nation, state.build),
      'The next job starts when one of your two crews is free and the treasury covers its price, paid at the start.')}
    ${queueCard('research', 'Research queue', state.research, researchList(), researchChoices(nation, state.research),
      'The next program starts when your research team is free and the treasury covers its price, paid at the start.')}
    ${standingOrders(nation, state.orders)}`;
}

export default {
  id: 'queues',
  after: { economy: render },
  messages: {
    queueAdd: 'Added to your plans. Work starts when a slot and the money are free.',
    queueRemove: 'Removed from the queue.',
    queueMove: 'Queue reordered.',
    queueOrder: 'Standing order saved.',
  },
};
