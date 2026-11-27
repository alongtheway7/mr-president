// Wording shared by the map, Battle Watch and the War Room. Pure functions, so they can be tested.

// Long official names read badly in "…-led coalition", so a few get their common short form.
const SHORT_NAMES = {
  'United States of America': 'US',
  'United States': 'US',
  'United Kingdom': 'UK',
  'USSR': 'Soviet',
  'Union of Soviet Socialist Republics': 'Soviet',
  'Russian Empire': 'Russian',
};

export const shortCountryName = name => SHORT_NAMES[name] ?? name;

// A side is named after the country leading it, so "attacking" never has to mean two different things.
export function coalitionName(war, side, nameOf) {
  const leader = side === 'attackers' ? war.attacker : war.defender;
  const name = nameOf(leader) ?? leader;
  if ((war[side]?.length ?? 0) < 2) return name;
  return `${shortCountryName(name)}-led coalition`;
}

export function movementText(war, nameOf) {
  if (war.status === 'ended') return 'Campaign ended';
  if (war.status === 'paused') return 'Combat paused';
  if (!war.fightingSince) return 'Combat pending';
  if (war.frontMovement === 'attackers') return `${coalitionName(war, 'attackers', nameOf)} advancing`;
  if (war.frontMovement === 'defenders') return `${coalitionName(war, 'defenders', nameOf)} counter-attacking`;
  return 'Front holding';
}

// A routine update carries the front summary. The summary says how the front is moving, so the
// "holding" note about the minutes since the last report is dropped rather than contradicting it.
export function battleUpdateText({ message, detail }) {
  if (!detail || !message.startsWith('Battle update:')) return message;
  return message === 'Battle update: The front is holding.' ? `Battle update: ${detail}` : `${message} ${detail}`;
}

// The War Room's dispatch list, newest first. Consecutive reports saying the same thing become one
// row that totals their losses.
export function mergeDispatches(reports) {
  const rows = [];
  for (const report of [...reports].sort((a, b) => b.at - a.at)) {
    const text = battleUpdateText(report);
    const last = rows.at(-1);
    if (last?.text === text && last.scale === report.scale) {
      last.from = report.at;
      last.count += 1;
      addTally(last.losses, report.losses);
      for (const [id, tally] of Object.entries(report.unitLosses ?? {})) addTally(last.unitLosses[id] ??= {}, tally);
    } else {
      rows.push({ ...report, text, from: report.at, count: 1, losses: { ...report.losses },
        unitLosses: Object.fromEntries(Object.entries(report.unitLosses ?? {}).map(([id, tally]) => [id, { ...tally }])) });
    }
  }
  return rows;
}

function addTally(total, more) {
  for (const [key, count] of Object.entries(more ?? {})) total[key] = (total[key] ?? 0) + count;
}

// Collapses a battle log so that it records changes. Repeats of the same status update, and one
// country's successive losses, join the row they continue. Anything else that happens ends those runs.
export function groupBattleLog(records) {
  const rows = [];
  let status = null;
  const losses = new Map();
  for (const [key, entry] of [...records].sort(([, a], [, b]) => a.at - b.at)) {
    if (entry.kind === 'loss') {
      const row = losses.get(entry.nation);
      if (row) {
        row.to = entry.at;
        row.count += 1;
        for (const [type, count] of Object.entries(entry.tally)) row.tally[type] = (row.tally[type] ?? 0) + count;
      } else {
        const next = { ...entry, key, from: entry.at, to: entry.at, count: 1, tally: { ...entry.tally } };
        losses.set(entry.nation, next);
        rows.push(next);
      }
    } else if (entry.kind === 'status') {
      if (status?.text === entry.text) {
        status.to = entry.at;
        status.count += 1;
      } else {
        status = { ...entry, key, from: entry.at, to: entry.at, count: 1 };
        rows.push(status);
      }
    } else {
      status = null;
      losses.clear();
      rows.push({ ...entry, key, from: entry.at, to: entry.at, count: 1 });
    }
  }
  return rows.sort((a, b) => b.to - a.to);
}
