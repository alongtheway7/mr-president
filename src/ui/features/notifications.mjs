// Browser & Web Push notification preferences and recent alerts on the Office desk.
import { button, dateFormat, featureState, gameDate, html, sendButton } from '../store.mjs';
import { notificationPermission } from '../notifications.mjs';

const CATEGORIES = [
  ['elections', 'Approaching elections'],
  ['bills', 'Bills awaiting your signature'],
  ['wars', 'War declarations'],
  ['queues', 'Finished construction & research queues'],
];

function renderNotifications() {
  const data = featureState('notifications');
  if (!data) return '';
  const perm = notificationPermission();
  const statusText = perm === 'granted' ? 'Browser alerts enabled'
    : perm === 'denied' ? 'Blocked in browser settings'
      : perm === 'unsupported' ? 'Not supported in this browser'
        : 'Browser alerts off';
  const items = data.items ?? [];
  return `<details class="card" data-panel-key="notifications-panel">
    <summary>Alerts &amp; notifications · <strong>${html(statusText)}</strong>${data.unread ? ` · <span class="positive">${data.unread} new</span>` : ''}</summary>
    <p class="small subtle">Get alerted for approaching elections, bills on your desk, war declarations, and finished queues. Email alerts continue to cover player war declarations.</p>
    <div class="actions">
      ${perm === 'default' ? button('Enable browser notifications', 'enable-notifications', {}, 'primary') : ''}
      ${data.unread ? sendButton('Mark alerts read', 'ackNotifications', { 'up-to': data.latestSeq }) : ''}
    </div>
    <form class="form notif-prefs" data-action="notificationPrefs">
      ${CATEGORIES.map(([key, caption]) => `<label class="checkbox-row">
        <input type="checkbox" name="${key}" value="on"${data.prefs?.[key] ? ' checked' : ''}>
        <span>${html(caption)}</span>
      </label>`).join('')}
      <div class="actions"><button type="submit" class="button">Save alert preferences</button></div>
    </form>
    ${items.length ? `<ul class="notif-list">${items.slice(0, 8).map(item => `<li class="notif-item${item.unread ? ' unread' : ''}">
      <div><strong>${html(item.title)}</strong> <span class="small subtle">${html(dateFormat.format(gameDate(item.at)))}</span></div>
      <p class="small subtle">${html(item.body)}</p>
    </li>`).join('')}</ul>` : '<p class="small subtle">No recent alerts yet.</p>'}
  </details>`;
}

export default {
  id: 'notifications',
  after: { office: renderNotifications },
  messages: {
    notificationPrefs: 'Notification preferences saved.',
    ackNotifications: 'Alerts marked read.',
    savePushSubscription: 'Push notifications connected.',
  },
};
