// A historical timeline as the player sees it: what history holds next, how far this world has strayed, and how it ended.
import { TIMELINES } from '../timelines/index.mjs';
import { icon } from './icons.mjs';
import { app, html, longDate, plural } from './store.mjs';

const line = () => app.state.world?.timeline;
const article = title => `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`;
const source = title => `<a href="${html(article(title))}" target="_blank" rel="noopener">What happened</a>`;
const bar = (share, label) => `<span class="bar" role="img" aria-label="${html(label)}"><i style="width:${Math.max(1, Math.round(share))}%"></i></span>`;
const until = days => days <= 0 ? 'any moment now' : days < 45 ? `in ${plural(days, 'day')}` : days < 700 ? `in ${plural(Math.round(days / 30.4), 'month')}` : `in ${plural(Math.round(days / 365), 'year')}`;

export function strayed(drift) {
  return drift <= 2 ? 'Everything is as we remember it' : drift < 15 ? 'Almost as we remember it' : drift < 35 ? 'Not quite as we remember it' : drift < 65 ? 'A different history' : 'A world of its own';
}

export function renderTimeline() {
  const held = line();
  if (!held) return '';
  const { goal } = held;
  if (!held.running) return `<section class="timeline"><p class="era"><strong>${html(held.name)}</strong><span>Beyond the last page. Nobody knows what comes next.</span></p><button type="button" class="button" data-cmd="ending">How it ended</button></section>`;
  return `<section class="timeline"><p class="era"><strong>${html(held.name)}</strong><span>${strayed(held.drift)}${held.drift > 2 ? `: ${held.drift}% has gone another way` : ''}</span></p>
      ${goal && goal.share !== null ? `<div class="goal"><p><strong>${html(goal.name)}</strong><b>${goal.share}%</b></p>${bar(goal.share, `${goal.share}% of your goal`)}<p class="quiet-text">${html(goal.about)}</p></div>` : ''}</section>
    <section class="history"><h2>What history holds</h2><ol>${held.next.map(item => {
      const open = app.pressureOpen === item.id;
      return `<li class="${item.weight === 5 ? 'great ' : ''}${item.grave ? 'grave' : ''}${open ? ' open' : ''}"><button type="button" class="pressure" data-cmd="pressure" data-id="${html(item.id)}" aria-expanded="${open}"><span><strong>${html(item.title)}</strong><span>${html(item.on)}, ${until(item.days)}</span></span><b>${item.pull}%</b></button>
        ${bar(item.pull, `${item.pull}% likely to happen here`)}
        ${open ? `<div class="pressure-more">${item.reasons.length ? `<ul>${item.reasons.map(reason => `<li>${html(reason)}.</li>`).join('')}</ul>` : `<p class="quiet-text">Nothing stands in its way. ${item.grave ? 'You could.' : 'Friendships, new leaders and peaceful thoughts can change that, and so can you.'}</p>`}
          <div class="actions">${app.state.world.watcher && item.pull > 0 ? `<button type="button" class="button" data-cmd="power" data-id="fate" data-fate="${html(item.id)}">${icon('history')}${item.grave ? 'Stand against it' : 'Bend it'}</button>` : ''}${source(item.source)}</div>
          ${item.nations.length ? `<div class="chips">${item.nations.map(id => `<button type="button" class="chip" data-cmd="map-select" data-id="${html(id)}">${html(app.nations.get(id)?.name)}</button>`).join('')}</div>` : ''}</div>` : ''}</li>`;
    }).join('') || '<li><p class="quiet-text">Nothing more is written.</p></li>'}</ol></section>`;
}

// What did and did not happen, for the chronicle.
export function renderRecord() {
  const held = line();
  if (!held?.past.length) return '';
  return `<section class="record"><details data-panel-key="timeline:record"><summary>Our history and this one</summary><ol>${held.past.map(item => `<li class="${item.went ? 'went' : 'not'}"><span>${html(item.on)}</span><p>${html(item.title)}</p><b>${item.went ? 'So it was' : 'Not here'}</b>${source(item.source)}</li>`).join('')}</ol></details></section>`;
}

export const pressureOf = id => line()?.next.find(item => item.id === id);
export const openingOf = id => TIMELINES[id];

// The last page.
export function renderEnding(summary) {
  const script = TIMELINES[line()?.id];
  if (!summary || !script) return '';
  const goal = script.goals[summary.goal];
  const list = (title, items) => items.length ? `<div><h3>${title}</h3><ul>${items.map(item => `<li>${html(item.title)}<span>${html(item.on)}</span></li>`).join('')}</ul></div>` : '';
  return `<div class="ending">
    <div class="maps"><figure><canvas data-map="yours" aria-hidden="true"></canvas><figcaption>Your world</figcaption></figure><figure><canvas data-map="record" aria-hidden="true"></canvas><figcaption>Ours, around ${summary.record}</figcaption></figure></div>
    ${summary.score !== null ? `<p class="score"><strong>${summary.score}%</strong><span>${html(goal.name)}</span></p>` : ''}
    <p class="quiet-text">${plural(summary.kept, 'thing')} went as we remember. ${plural(summary.broken, 'thing')} did not.${summary.points ? ` You learned ${summary.points} points’ worth.` : ''}</p>
    <div class="ledger">${list('Not here', summary.changed)}${list('Here too', summary.same)}</div></div>`;
}

const kindOf = world => world.timeline ? TIMELINES[world.timeline].name : world.year >= 2020 ? 'The world today' : `A world from ${world.year}`;
export function worldList() {
  const { worlds = [], worldsMost = 3 } = app.state;
  return `<ul class="worlds">${worlds.map(world => `<li${world.current ? ' class="current-world"' : ''}><div><p><strong>${html(kindOf(world))}</strong></p><p class="quiet-text">${longDate.format(new Date(world.date))}${world.over ? ', after the end' : ''}${world.favourites.length ? `. Raising ${html(world.favourites.join(' and '))}` : ''}</p></div>
      ${world.current ? '<span class="quiet-text">You are here</span>' : `<button type="button" class="button" data-cmd="switch-world" data-id="${world.slot}">Go there</button><button type="button" class="icon-button" data-cmd="forget-world" data-id="${world.slot}" aria-label="Let ${html(kindOf(world))} go">${icon('close')}</button>`}</li>`).join('')}</ul>
    <p class="quiet-text">You can keep ${worldsMost} worlds. The ones you leave stand still until you come back.</p>`;
}
