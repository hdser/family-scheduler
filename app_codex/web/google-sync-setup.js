import { btn, H, section } from './ui.js';

export function googleSyncSetup(modal, available, online) {
  const last = modal.lastGoogleRun;
  const age = Date.now() - Date.parse(last);
  const state = last ? (age > 7200000 ? 'Check-in overdue' : 'On') : modal.pairPending ? 'Waiting for Google approval' : 'Off';
  const actions = (available && (!last || age > 7200000)
    ? btn(modal.pairPending ? 'Retry Google setup' : 'Turn on automatic sync', 'gmail-sync-enable', {cls:'button primary',disabled:!online}) : '') +
    (last || modal.pairPending ? btn(modal.pairPending && !last ? 'Cancel setup' : 'Turn off automatic sync','gmail-sync-disable',{disabled:!online}) : '');
  return section('Checks while all devices are closed', '<p role="status"><b>' + state + '</b>' +
    (last ? ' · Last check-in ' + H(new Date(last).toLocaleString()) : '') + '</p><p>' +
    (available || last ? 'Google checks for new forwards about every five minutes using English and Swedish rules, even with KinDay closed. Your personal AI key is available only in the open KinDay session. A clear event you forward yourself can appear on the family calendar. Other notices stay in Review forwarded mail.' :
      'Phone setup for background checks is unavailable on this installation. You can review forwarded mail here.') + '</p>' +
    (modal.pairPending ? '<p>Finish approval in the Google tab, then return here. Setup expires in ten minutes.</p>' : '') + '<div class="actions">' + actions + '</div>');
}
