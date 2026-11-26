const encoder = new TextEncoder();
const decoder = new TextDecoder();
const googleKeys = 'https://www.googleapis.com/oauth2/v3/certs';
let keyCache;

const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function unb64(text) {
  if (!/^[\w-]+$/.test(text)) throw new Error('Invalid encoding');
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
}
const parse = text => JSON.parse(decoder.decode(unb64(text)));
const hmac = secret => crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

export function development(env, url) {
  return env.DEVELOPMENT === '1' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

export async function pack(secret, kind, value, ttl, now = Date.now()) {
  const encoded = b64(encoder.encode(JSON.stringify({ kind, value, expires: now + ttl })));
  const signed = await crypto.subtle.sign('HMAC', await hmac(secret), encoder.encode(encoded));
  return `${encoded}.${b64(new Uint8Array(signed))}`;
}

export async function unpack(secret, kind, token, now = Date.now()) {
  if (!secret || !token || token.length > 4096) return null;
  try {
    const [body, signature, extra] = token.split('.');
    if (extra !== undefined || !await crypto.subtle.verify('HMAC', await hmac(secret), unb64(signature), encoder.encode(body))) return null;
    const packet = parse(body);
    return packet.kind === kind && packet.expires > now ? packet.value : null;
  } catch { return null; }
}

export function cookieValue(request, key) {
  const pair = request.headers.get('cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(`${key}=`));
  return pair?.slice(key.length + 1);
}

export function cookieHeader(key, value, duration, dev) {
  return `${key}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${duration}${dev ? '' : '; Secure'}`;
}

async function readKeys(now) {
  if (keyCache?.expires > now) return keyCache.keys;
  const response = await fetch(googleKeys);
  if (!response.ok) throw new Error('Google keys unavailable');
  const data = await response.json();
  const ttl = Number(response.headers.get('Cache-Control')?.match(/max-age=(\d+)/)?.[1] || 60);
  keyCache = { keys: data.keys, expires: now + Math.min(3600, ttl) * 1000 };
  return data.keys;
}

export async function googleUser(token, clientId, nonce, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 8192 || !nonce || !clientId) return null;
  try {
    const [head, body, signature, extra] = token.split('.');
    if (extra !== undefined) return null;
    const { alg, kid } = parse(head);
    const p = parse(body);
    const seconds = Math.floor(now / 1000);
    if (alg !== 'RS256' || typeof kid !== 'string' || !['accounts.google.com', 'https://accounts.google.com'].includes(p.iss) ||
        p.aud !== clientId || (p.azp && p.azp !== clientId) || p.nonce !== nonce || !Number.isInteger(p.exp) || p.exp <= seconds ||
        !Number.isInteger(p.iat) || p.iat > seconds + 60 || p.email_verified !== true || !/^[\x21-\x7e]{1,255}$/.test(p.sub || '') ||
        typeof p.email !== 'string' || p.email.length > 254 || !/^[^\s@<>;,]+@[^\s@<>;,]+\.[^\s@<>;,]+$/.test(p.email)) return null;
    const match = key => key.kid === kid && key.kty === 'RSA' && (!key.alg || key.alg === 'RS256');
    const jwk = (await readKeys(now)).find(match);
    if (!jwk) return null;
    const algorithm = 'RSASSA-PKCS1-v1_5';
    const key = await crypto.subtle.importKey('jwk', jwk, { name: algorithm, hash: 'SHA-256' }, false, ['verify']);
    if (!await crypto.subtle.verify(algorithm, key, unb64(signature), encoder.encode(`${head}.${body}`))) return null;
    const id = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(`google:${p.sub}`))));
    const email = p.email.toLowerCase();
    return { id, email, name: typeof p.name === 'string' ? p.name.trim().slice(0, 60) || email.split('@')[0] : email.split('@')[0] };
  } catch { return null; }
}
