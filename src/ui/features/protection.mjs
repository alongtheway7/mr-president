import { due, featureState } from '../store.mjs';

function renderShield() {
  const until = featureState('protection')?.until;
  if (!until) return '';
  return `<div class="notice"><p><strong>New-leader protection</strong> · ${due(until)} real time left. Nobody can declare war on you, skirmish with you or run covert operations against you. Declaring or joining a war, skirmishing or launching a covert operation ends your protection for good.</p></div>`;
}

export default { id: 'protection', before: { office: renderShield } };
