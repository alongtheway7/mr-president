const unitTypes = ['troops', 'tanks', 'jets', 'ships'];

export function watchFormations(markers, members) {
  return unitTypes.flatMap(type => {
    let committed = 0;
    let remaining = 0;
    let estimated = 0;
    let estimateMargin = 0;
    const known = [];
    const hidden = [];
    for (const id of members) {
      const force = markers?.[id];
      if (Object.hasOwn(force?.deployed ?? {}, type)) {
        const count = force.deployed[type] ?? 0;
        remaining += count;
        committed += Math.max(count, force.committed?.[type] ?? 0);
        if (count > 0) known.push(id);
      } else if (force?.types?.includes(type)) {
        hidden.push(id);
        if (force.estimated?.[type] > 0) {
          estimated += force.estimated[type];
          estimateMargin = Math.max(estimateMargin, force.estimateMargin ?? 0);
        }
      }
    }
    const icons = committed ? Math.min(10, Math.ceil(10 * remaining / committed)) : 0;
    return committed || hidden.length ? [{
      type, committed, remaining, icons, known, hidden,
      ...(estimated > 0 ? { estimated, estimateMargin } : {}),
    }] : [];
  });
}
