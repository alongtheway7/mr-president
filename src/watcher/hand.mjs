// Called for every new event: an event that follows from one of the player's acts carries their mark too.
export function traceHand(world, event, act) {
  const { watcher } = world;
  if (!watcher) return;
  const hands = [...new Set([act, ...(event.causes ?? []).flatMap(id => watcher.touched[id] ?? [])].filter(Boolean))];
  if (!hands.length) return;
  event.hand = hands;
  watcher.touched[event.id] = hands;
  const ids = Object.keys(watcher.touched);
  if (ids.length > 400) for (const id of ids.slice(0, ids.length - 400)) delete watcher.touched[id];
  for (const id of hands) {
    const mine = watcher.acts.find(item => item.id === id);
    if (!mine || id === act) continue;
    mine.count += 1;
    if (event.level !== 'murmur') mine.echoes = [{ id: event.id, message: event.message, at: event.at, level: event.level }, ...mine.echoes].slice(0, 5);
  }
}
