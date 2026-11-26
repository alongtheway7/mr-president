// The World Council desk: this week's motion, voting, lobbying, filing motions and past results.
import { COUNCIL, MOTIONS, motionTitle } from '../../features/council.mjs';
import { amount, app, due, featureState, html, label } from '../store.mjs';

const TAB = 'world-council';
const countryName = id => app.nations.get(id)?.name ?? id;
const titleOf = item => motionTitle(item.motion, countryName(item.target));
const leanings = { yes: 'Leaning yes', no: 'Leaning no', abstain: 'Undecided' };
const outcome = item => item.passed ? 'Passed' : item.lapsed ? 'Set aside' : 'Rejected';
const option = (value, text, disabled = false, selected = false) =>
  `<option value="${html(value)}"${disabled ? ' disabled' : ''}${selected ? ' selected' : ''}>${html(text)}</option>`;
const submit = (text, disabled, variant = '') =>
  `<div class="actions"><button type="submit" class="button ${variant}"${disabled ? ' disabled' : ''}>${html(text)}</button></div>`;
const row = (title, detail) => `<div class="war-participant"><strong>${html(title)}</strong><span>${html(detail)}</span></div>`;

function voteForm(nation, own) {
  const steps = (COUNCIL.commitMax - own.commit) / COUNCIL.commitStep;
  const amounts = Array.from({ length: steps + 1 }, (_, i) => i * COUNCIL.commitStep);
  return `<form class="form" data-action="councilVote">
    <label>Your vote<select name="vote" required>${option('yes', 'Yes', false, own.vote === 'yes')}${option('no', 'No', false, own.vote === 'no')}</select></label>
    <label>Commit more influence (1 extra vote per ${COUNCIL.commitStep})<select name="spend">${amounts.map(value =>
      option(value, value ? `${value} influence · +${value / COUNCIL.commitStep} votes` : 'None', value > nation.influence)).join('')}</select></label>
    ${submit(own.vote ? 'Update vote' : 'Cast vote', false, 'primary')}
  </form>`;
}

function currentMotion(nation, data) {
  const { session, own, approaches } = data;
  const motion = MOTIONS[session.motion];
  const standing = own.vote
    ? `You voted ${own.vote} with ${amount(own.weight)} votes${own.commit ? `, backed by ${amount(own.commit)} committed influence` : ''}.`
    : `You have not voted. Your delegation would carry ${amount(own.weight)} votes before any committed influence.`;
  return `<section class="card"><h3>${html(titleOf(session))}</h3>
    <p class="small subtle">${session.by ? `Moved by ${html(countryName(session.by))}` : 'From the council’s rotating agenda'}</p>
    <p>${html(motion.summary)}</p>
    <p><strong>If it passes:</strong> ${html(motion.effect)} It holds for ${COUNCIL.cycleMs / 86_400_000} real days after voting closes.</p>
    ${session.target === nation.id ? `<p class="danger-text">Your government is named. You may vote and lobby against this motion.${approaches ? ` Lobbying approaches for sanctions so far: ${amount(approaches)}.` : ''}</p>` : ''}
    ${session.open ? `<p>Voting closes in ${due(session.closesAt)} real time.</p><p>${html(standing)}</p>${voteForm(nation, own)}`
      : `<p>Voting has closed. The next session opens in ${due(session.nextAt)} real time.</p>`}
  </section>`;
}

function delegations(nation, data) {
  const { session, own, seats } = data;
  if (!session.open || !seats.length) return '';
  const waiting = seats.filter(seat => !seat.lobbied);
  const blocked = !own.lobbiesLeft || !waiting.length || nation.influence < COUNCIL.lobbyCost;
  return `<section class="card"><h3>Delegations</h3>
    <p class="small subtle">A lobbying cable can move an AI government, and allies listen more closely than rivals. ${own.lobbiesLeft} of ${COUNCIL.lobbyLimit} cables left this session. Leanings include only your own lobbying. Lobby player governments with ordinary cables.</p>
    <form class="form" data-action="councilLobby">
      <label>Delegation<select name="target" required>${waiting.map(seat =>
        option(seat.id, `${countryName(seat.id)} · ${seat.weight} votes · ${leanings[seat.stance]}`)).join('')}</select></label>
      <label>Ask them to vote<select name="stance" required>${option('yes', 'Yes')}${option('no', 'No')}</select></label>
      <label>Note (optional)<textarea name="message" maxlength="280"></textarea></label>
      ${submit(`Send lobbying cable · ${COUNCIL.lobbyCost} influence`, blocked)}
    </form>
    <details data-panel-key="council-seats"><summary>All ${seats.length} AI delegations</summary>
      ${seats.map(seat => row(countryName(seat.id),
        `${seat.weight} votes · ${leanings[seat.stance]}${seat.lobbied ? ` · You asked for a ${seat.lobbied} vote` : ''}`)).join('')}
    </details>
  </section>`;
}

function resolution({ active }) {
  return `<section class="card"><h3>Resolution in force</h3>
    ${active ? `<p><strong>${html(titleOf(active))}</strong></p><p>${html(MOTIONS[active.motion].effect)}</p><p>Ends in ${due(active.until)} real time.</p>`
      : '<p class="subtle">No resolution is in force.</p>'}
  </section>`;
}

function results({ last, history }) {
  if (!last) return '';
  return `<section class="card"><h3>Last result</h3>
    <p><strong>${html(titleOf(last))}</strong> · ${outcome(last)}</p>
    <p>Yes ${amount(last.yes)} · No ${amount(last.no)} · Abstain ${amount(last.abstain)}</p>
    ${last.lapsed ? '<p class="small subtle">The named country has a new or protected leader, so no penalty applies.</p>' : ''}
    <details data-panel-key="council-roll"><summary>Roll call</summary>
      ${(last.roll ?? []).map(([id, vote, weight]) => row(countryName(id), `${label(vote)} · ${amount(weight)} votes`)).join('')}
    </details>
    ${history.length > 1 ? `<details data-panel-key="council-history"><summary>Earlier sessions</summary>
      ${history.slice(1).map(item => row(`Session ${item.number}: ${titleOf(item)}`, `${outcome(item)} · ${amount(item.yes)} to ${amount(item.no)}`)).join('')}
    </details>` : ''}
  </section>`;
}

function filing(nation, { queue, closedTargets }) {
  const closed = new Set([nation.id, ...closedTargets]);
  const targets = [...app.nations.values()].filter(other => !closed.has(other.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  const form = queue.some(entry => entry.by === nation.id) ? '<p class="small">Your motion is on the agenda.</p>'
    : queue.length >= COUNCIL.queueLimit ? '<p class="small">The agenda is full.</p>'
      : `<form class="form" data-action="councilPropose">
      <label>Motion<select name="motion" required>${Object.entries(MOTIONS).map(([id, motion]) => option(id, motion.title)).join('')}</select></label>
      <label>Country to name (sanctions only)<select name="target">${option('', 'Choose a country')}${targets.map(other => option(other.id, other.name)).join('')}</select></label>
      ${submit(`File motion · ${COUNCIL.proposeCost} influence`, nation.influence < COUNCIL.proposeCost)}
    </form>`;
  return `<section class="card"><h3>File a motion</h3>
    <p class="small subtle">Filed motions come before the rotating agenda, oldest first, and your delegation starts as a yes vote. No government gets two sessions in a row. Protected new leaders cannot be named, and a player government can be named only over a war it started.</p>
    ${queue.map(entry => row(titleOf(entry), `Waiting · moved by ${countryName(entry.by)}`)).join('')}
    ${form}
  </section>`;
}

function render(nation) {
  const data = featureState('council');
  if (!data?.own) return '<p class="subtle">The World Council has not convened yet.</p>';
  return `<div class="nation-head"><p class="eyebrow">World Council</p><h2>Session ${data.session.number}</h2></div>
    ${currentMotion(nation, data)}${delegations(nation, data)}${resolution(data)}${results(data)}${filing(nation, data)}`;
}

export default {
  id: 'council',
  tab: [TAB, 'World Council'],
  render,
  badge: {
    [TAB]: () => {
      const data = featureState('council');
      return data?.own && data.session.open && !data.own.vote ? 1 : 0;
    },
  },
  messages: {
    councilVote: 'Council vote recorded.',
    councilLobby: 'Lobbying cable sent.',
    councilPropose: 'Motion filed with the World Council.',
  },
};
