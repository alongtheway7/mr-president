// Desk extensions for the feature systems. Each module in ./features default-exports any of:
//   id        matches the server feature id; read its state with featureState(id) from ../store.mjs
//   tab       [tabId, title] for a desk tab of its own, shown to players who hold a country
//   render    (nation) => markup for that tab
//   before    { [tabId]: (nation) => markup }   placed above an existing tab
//   after     { [tabId]: (nation) => markup }   placed below an existing tab
//   badge     { [tabId]: (nation) => number }   attention count on a tab button
//   messages  { [actionType]: toast text }
// Controls must use sendButton() or <form data-action="...">; both post straight to the server action.
// Existing tab ids: brief, office, council (the cabinet tab), economy (Development), foreign, intel, war-room.
import protection from './features/protection.mjs';
import reputation from './features/reputation.mjs';
import queues from './features/queues.mjs';
import dilemmas from './features/dilemmas.mjs';
import council from './features/council.mjs';
import espionage from './features/espionage.mjs';
import legacy from './features/legacy.mjs';
import seasons from './features/seasons.mjs';
import agenda from './features/agenda.mjs';
import notifications from './features/notifications.mjs';
import returnReport from './features/return-report.mjs';
import crises from './features/crises.mjs';
import treaties from './features/treaties.mjs';
import warAdvisor from './features/war-advisor.mjs';
import deskAdvisors from './features/desk-advisors.mjs';

// Order sets the order of panels on a shared tab.
const UI_FEATURES = [returnReport, deskAdvisors, dilemmas, agenda, protection, reputation, queues, treaties, espionage, crises, council, legacy, seasons, notifications, warAdvisor];

export const featureTabs = () => [...new Map(UI_FEATURES.filter(feature => feature.tab)
  .map(feature => [feature.tab[0], feature.tab])).values()];

function panels(slot, tabId, nation) {
  return UI_FEATURES.map(feature => feature[slot]?.[tabId]?.(nation) ?? '').join('');
}

export function featureTabViews(nation) {
  return Object.fromEntries(featureTabs().map(([tabId]) => [tabId, () => UI_FEATURES
    .filter(feature => feature.tab?.[0] === tabId).map(feature => feature.render(nation)).join('')]));
}

export function withFeaturePanels(tabId, markup, nation) {
  if (!nation) return markup;
  return panels('before', tabId, nation) + markup + panels('after', tabId, nation);
}

export function featureBadge(tabId, nation) {
  return nation ? UI_FEATURES.reduce((sum, feature) => sum + (feature.badge?.[tabId]?.(nation) ?? 0), 0) : 0;
}

export const featureMessages = () => Object.assign({}, ...UI_FEATURES.map(feature => feature.messages ?? {}));
