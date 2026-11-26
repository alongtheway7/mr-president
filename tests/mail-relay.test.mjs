import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const code = readFileSync(new URL('../scripts/mr-president-war-mail.gs', import.meta.url), 'utf8');

test('Gmail relay rejects unverified notices and sends accepted notices only once', () => {
  const delivery = [];
  const properties = new Map();
  const context = {
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ setMimeType: () => JSON.parse(text) }) },
    UrlFetchApp: { fetch: (url, options) => {
      assert.equal(url, 'https://mr-president.example.com/api/mail/verify');
      assert.equal(options.followRedirects, false);
      const accepted = JSON.parse(options.payload).envelope === 'authorized.notice';
      return {
        getResponseCode: () => accepted ? 200 : 401,
        getContentText: () => JSON.stringify({ notice: { id: 'war-1', recipient: 'verified@example.test', attacker: 'A', defender: 'B', startsAt: Date.now() + 45_000 } }),
      };
    } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: name => properties.get(name), setProperty: (name, value) => properties.set(name, value) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    MailApp: { getRemainingDailyQuota: () => 10, sendEmail: message => delivery.push(message) },
  };
  runInNewContext(code, context);
  const post = envelope => context.doPost({ postData: { contents: JSON.stringify({ envelope, recipient: 'unverified@example.test' }) } });
  assert.equal(post('invalid.notice').accepted, false);
  assert.equal(delivery.length, 0);
  assert.equal(post('authorized.notice').accepted, true);
  assert.equal(post('authorized.notice').accepted, true);
  assert.equal(delivery.length, 1);
  assert.equal(delivery[0].to, 'verified@example.test');
  assert.match(delivery[0].body, /A declared war on B/);
});
