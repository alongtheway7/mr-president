import { pack } from './session.mjs';

const isRelay = value => /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(value || '');
export const mailReady = env => Boolean(env.DEVELOPMENT === '1' || (env.SESSION_SECRET && isRelay(env.GMAIL_WAR_RELAY_URL)) || (env.RESEND_API_KEY && env.WAR_EMAIL_FROM));

async function sendGmail(env, row, data) {
  const envelope = await pack(env.SESSION_SECRET, 'war-mail', {
    id: row.id, recipient: row.recipient, attacker: data.attacker, defender: data.defender, startsAt: data.startsAt,
  }, 5 * 60_000);
  const response = await fetch(env.GMAIL_WAR_RELAY_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ envelope }), redirect: 'manual', signal: AbortSignal.timeout(15_000),
  });
  let result = response;
  if (response.status === 302 || response.status === 303) {
    const target = new URL(response.headers.get('Location'));
    if (target.origin !== 'https://script.googleusercontent.com' || target.username || target.password) throw new Error('Unexpected Gmail relay redirect');
    result = await fetch(target, { redirect: 'error', signal: AbortSignal.timeout(8000) });
  }
  if (!result.ok || !(await result.json()).accepted) throw new Error('Gmail relay did not accept the notice');
}

export async function sendWarEmail(env, row) {
  if (env.DEVELOPMENT === '1') return;
  const data = JSON.parse(row.details);
  if (isRelay(env.GMAIL_WAR_RELAY_URL)) return sendGmail(env, row, data);
  const { attacker, defender, startsAt } = data;
  const start = new Date(startsAt).toUTCString();
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `mr-president/${row.id}`,
    },
    body: JSON.stringify({
      from: env.WAR_EMAIL_FROM, to: [row.recipient],
      subject: 'Mr. President — Declaration of war',
      text: `${attacker} has declared war on ${defender} in Mr. President.\n\nThe 24-hour notice began when the war was declared. Fighting can start at ${start} (real time).\n\nOpen the war room: ${env.GAME_ORIGIN}/`,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Email provider returned HTTP ${response.status}`);
}
