// A war that has just been declared, for tests that need one.
export function warBetween(world, attacker, defender, at = world.startedAt) {
  const war = { id: `war-${world.wars.length + 1}`, attacker, defender, attackers: [attacker], defenders: [defender], declaredAt: at, startsAt: at, status: 'active', progress: 0, defenseProgress: 0, battleDays: 0 };
  delete world.relations[[attacker, defender].sort().join('|')];
  world.wars.unshift(war);
  return war;
}
