const GAME_URL = 'https://mr-president.example.com';
const DAILY_LIMIT = 20;
const DAY = 86400000;

function answer(accepted) {
  return ContentService.createTextOutput(JSON.stringify({ accepted }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(event) {
  try {
    const content = event && event.postData && event.postData.contents;
    if (!content || content.length > 5000) return answer(false);
    const envelope = JSON.parse(content).envelope;
    if (typeof envelope !== 'string' || !/^[\w-]+\.[\w-]+$/.test(envelope)) return answer(false);
    const verified = UrlFetchApp.fetch(GAME_URL + '/api/mail/verify', {
      method: 'post', contentType: 'application/json', payload: JSON.stringify({ envelope }),
      muteHttpExceptions: true, followRedirects: false,
    });
    if (verified.getResponseCode() !== 200) return answer(false);
    const notice = JSON.parse(verified.getContentText()).notice;
    const current = Date.now();
    if (!notice || typeof notice.id !== 'string' || notice.id.length > 150 ||
        !Number.isSafeInteger(notice.startsAt) || notice.startsAt <= current || notice.startsAt > current + DAY + 60000 ||
        typeof notice.recipient !== 'string' || notice.recipient.length > 254 ||
        !/^[^\s@<>;,]+@[^\s@<>;,]+\.[^\s@<>;,]+$/.test(notice.recipient)) return answer(false);

    const lock = LockService.getScriptLock();
    if (!lock.tryLock(5000)) return answer(false);
    try {
      const props = PropertiesService.getScriptProperties();
      const today = Math.floor(current / DAY);
      const ledger = JSON.parse(props.getProperty('DELIVERIES') || '{}');
      const sent = Object.fromEntries(Object.entries(ledger.sent || {}).filter(([id, entry]) => entry.at >= current - DAY));
      if (sent[notice.id]?.status === 'accepted') return answer(true);
      if (sent[notice.id]?.status === 'pending') return answer(false);
      const count = ledger.day === today ? ledger.count : 0;
      if (count >= DAILY_LIMIT || MailApp.getRemainingDailyQuota() < 1) return answer(false);
      sent[notice.id] = { status: 'pending', at: current };
      props.setProperty('DELIVERIES', JSON.stringify({ day: today, count: count + 1, sent }));
      MailApp.sendEmail({ to: notice.recipient, name: 'Mr. President',
        subject: 'Mr. President — Declaration of war',
        body: notice.attacker + ' declared war on ' + notice.defender + ' in Mr. President.\n\n' +
          'Fighting can start at ' + new Date(notice.startsAt).toUTCString() + ' (real time).\n\n' +
          'Open the war room: ' + GAME_URL + '/',
      });
      sent[notice.id].status = 'accepted';
      props.setProperty('DELIVERIES', JSON.stringify({ day: today, count: count + 1, sent }));
      return answer(true);
    } finally {
      lock.releaseLock();
    }
  } catch (_) {
    return answer(false);
  }
}

function checkMrPresidentMailSetup() {
  return MailApp.getRemainingDailyQuota();
}
