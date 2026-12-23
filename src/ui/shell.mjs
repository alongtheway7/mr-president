// The frame around the map: grouped navigation, the nation header, the signed-out introduction
// and long desk sections that open on request.
import { icon, mark } from './icons.mjs';
import { app, byId, gameDate, worldNow } from './store.mjs';

const SCREENS = [['world', 'World', 'world'], ['brief', 'Country', 'country'], ['powers', 'Powers', 'hand'], ['chronicle', 'Chronicle', 'history']];

// The main screens. A dot marks something waiting for a decision.
export function renderScreens() {
  const own = app.state.world?.watcher;
  const waiting = own && (own.unspent || own.offer || own.plea);
  const items = [...(app.watchView ? [['battle', 'Battle', 'war']] : []), ...SCREENS];
  return items.map(([id, title, sign]) => `<button type="button" class="screen" data-cmd="tab" data-id="${id}"${app.activeTab === id ? ' aria-current="page"' : ''}>${icon(sign)}<span>${title}</span>${id === 'powers' && waiting ? '<i class="dot"><span class="visually-hidden">needs a decision</span></i>' : ''}</button>`).join('');
}

// The introduction a visitor sees over the map until they sign in or choose to browse.
export function renderLanding() {
  const root = byId('landing');
  const world = app.state.world;
  const show = Boolean(world && !app.state.user && !app.landingDismissed && !app.watchView && !app.forceSelection);
  root.hidden = !show;
  if (!show) {
    app.landingMarkup = '';
    root.replaceChildren();
    return false;
  }
  const date = gameDate(worldNow());
  const signIn = app.state.development ? '<button type="button" class="button" data-cmd="devlogin">Sign in</button>'
    : app.state.googleClientId ? '<div id="landing-login" class="landing-login"></div>' : '';
  const markup = `${mark(56)}<h2>A world that runs itself</h2>
    <p>${world.nations.length} countries, living through ${date.getUTCFullYear()}. Leaders rise and fall, and wars start for reasons you can trace. Watch it as long as you like. Sign in, and you get a world of your own to bend.</p>
    <div class="actions"><button type="button" class="button primary" data-cmd="browse-nations">Start watching</button>${signIn}</div>`;
  if (app.landingMarkup === markup) return false;
  app.landingMarkup = markup;
  root.innerHTML = markup;
  return true;
}
