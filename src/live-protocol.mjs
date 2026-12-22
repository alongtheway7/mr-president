// Delta updates for the live connection. A state payload is cut into addressed parts; each side compares part hashes,
// so only changed parts travel. Shared by the Worker and the browser.

const list = (child = null) => ({ kind: 'list', child });
const map = (keys = {}) => ({ kind: 'map', keys });

// Containers that are cut into smaller parts. Everything else travels whole.
const SHAPE = map({
  intelligence: map(),
  features: map(),
  publicOutreach: map({ targets: list() }),
  world: map({
    nations: list(),
    news: list(),
    ticker: list(),
    watcher: map({ acts: list(), rivals: list() }),
    stories: list(),
    wars: list(map({ battles: list(), reports: list() })),
  }),
});

const segment = key => String(key).replaceAll('~', '~0').replaceAll('/', '~1');
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function itemKeys(items) {
  const keys = items.map((item, index) => String(item?.id ?? item?.number ?? index));
  return new Set(keys).size === keys.length ? keys : items.map((_, index) => String(index));
}

function split(value, shape, path, out) {
  if (shape?.kind === 'map' && isObject(value)) {
    const keys = Object.keys(value).filter(key => value[key] !== undefined);
    out.set(path, { m: keys });
    for (const key of keys) split(value[key], shape.keys[key], `${path}/${segment(key)}`, out);
  } else if (shape?.kind === 'list' && Array.isArray(value)) {
    const keys = itemKeys(value);
    out.set(path, { l: keys });
    value.forEach((item, index) => split(item, shape.child, `${path}/${segment(keys[index])}`, out));
  } else out.set(path, { v: value ?? null });
}

// Two independent 32-bit FNV-style passes. This only detects change; it is not a security measure.
export function hashText(text) {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x5bd1e995);
  }
  return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}

const within = (path, prefix) => path === prefix || path.startsWith(`${prefix}/`);

// `base` maps path to the hash the receiver holds. Parts under a `keep` key that the payload leaves out stay with the
// receiver, so a view that is only requested on some screens is not downloaded again each time.
export function makeDelta(payload, base = new Map(), keep = []) {
  const parts = new Map();
  split(payload, SHAPE, '', parts);
  const hashes = new Map();
  const set = {};
  for (const [path, part] of parts) {
    const hash = hashText(JSON.stringify(part));
    hashes.set(path, hash);
    if (base.get(path) !== hash) set[path] = [hash, part];
  }
  const held = keep.filter(key => !parts.has(`/${key}`)).map(key => `/${key}`);
  const drop = [];
  for (const [path, hash] of base) {
    if (hashes.has(path)) continue;
    if (held.some(prefix => within(path, prefix))) hashes.set(path, hash);
    else drop.push(path);
  }
  return { set, drop, hashes };
}

// `store` maps path to [hash, part].
export function applyDelta(store, { set = {}, drop = [] }) {
  for (const path of drop) store.delete(path);
  for (const [path, entry] of Object.entries(set)) store.set(path, entry);
  return store;
}

export const heldHashes = store => Object.fromEntries([...store].map(([path, [hash]]) => [path, hash]));

// Returns a fresh copy, so the interface can change it without touching the store.
export function assemble(store) {
  const build = path => {
    const entry = store.get(path);
    if (!entry) throw new Error(`Live update is missing ${path || 'the state'}.`);
    const [, part] = entry;
    if (part.m) return Object.fromEntries(part.m.map(key => [key, build(`${path}/${segment(key)}`)]));
    if (part.l) return part.l.map(key => build(`${path}/${segment(key)}`));
    return structuredClone(part.v);
  };
  return build('');
}
