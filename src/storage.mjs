// The saved campaign is spread over several rows so that a save rewrites only what changed.

// Country reference data that changes only when a world is made or upgraded.
export const STATIC_NATION_FIELDS = ['historicalName', 'historicalAuthority', 'startingName', 'startingAuthority', 'isoA3', 'centroid',
  'verified', 'historicalNotes', 'historicalLeader', 'historicalEvidence', 'partySource', 'neighbors'];
// Top-level collections with a row of their own. All other top-level values share the `core` row.
const OWN_ROW = ['players', 'wars', 'relations', 'news', 'events', 'trends'];
// SQLite storage limits a value to 2 MB. Longer parts continue in further rows.
export const ROW_LENGTH = 500_000;
const isStatic = new Set(STATIC_NATION_FIELDS);

function pieces(text, length) {
  const result = [];
  for (let start = 0; start < text.length;) {
    let end = Math.min(text.length, start + length);
    // Never cut a surrogate pair in half.
    const last = text.charCodeAt(end - 1);
    if (end < text.length && end - start > 1 && last >= 0xd800 && last <= 0xdbff) end--;
    result.push(text.slice(start, end));
    start = end;
  }
  return result;
}

export function toRows(state, length = ROW_LENGTH) {
  const { nations, ...rest } = state;
  const reference = {};
  const live = {};
  for (const [id, nation] of Object.entries(nations)) {
    reference[id] = {};
    live[id] = {};
    for (const [key, value] of Object.entries(nation)) (isStatic.has(key) ? reference : live)[id][key] = value;
  }
  const core = { ...rest };
  const parts = { reference, nations: live };
  for (const key of OWN_ROW) {
    if (core[key] === undefined) continue;
    parts[key] = core[key];
    delete core[key];
  }
  parts.core = core;
  const rows = new Map();
  for (const [key, value] of Object.entries(parts)) {
    pieces(JSON.stringify(value), length).forEach((text, index) => rows.set(`${key}#${index}`, text));
  }
  return rows;
}

export function fromRows(rows) {
  const parts = new Map();
  for (const [row, text] of rows) {
    const [key, index] = row.split('#');
    if (!parts.has(key)) parts.set(key, []);
    parts.get(key)[Number(index)] = text;
  }
  const read = key => parts.has(key) ? JSON.parse(parts.get(key).join('')) : undefined;
  const core = read('core');
  const reference = read('reference');
  const live = read('nations');
  if (!core || !reference || !live) throw new Error('The saved campaign is incomplete.');
  const nations = Object.fromEntries(Object.entries(live).map(([id, nation]) => [id, { ...reference[id], ...nation }]));
  const state = { ...core, nations };
  for (const key of OWN_ROW) {
    const value = read(key);
    if (value !== undefined) state[key] = value;
  }
  return state;
}
