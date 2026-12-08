import { H, btn, options, rowButton, section, selectField, submit } from './ui.js';

export function googleCalendarLink(s) {
  if (!s.googleCalendarAvailable || s.mode !== 'firebase' || s.role !== 'owner') return '';
  return rowButton('Google Calendar sync', 'Send family activities or work shifts to a calendar you choose.', 'google-calendar', '', 'calendar');
}

export function calendarSyncStatus(status = {}) {
  if (status.error) return H(status.error);
  if (status.running) return 'Syncing…';
  if (!status.last) return '';
  const {at, results} = status.last;
  return 'Last sync ' + H(new Date(at).toLocaleString()) + results.map(r =>
    '<br>' + (r.type === 'family' ? 'Family' : 'Work') + ' · ' + H(r.added) + ' added, ' + H(r.updated) +
    ' updated, ' + H(r.removed) + ' removed' + (r.board ? ', ' + H(r.board) + ' already on the board' : '')).join('');
}

export function calendarConnectionView(s) {
  const title = 'Google Calendar sync';
  if (!googleCalendarLink(s)) return [title, '<p>Open the connected edition as the household owner to set up Google Calendar.</p>'];
  const status = s.googleCalendar || {}, saved = status.saved || {};
  const calendars = [['','Off'], ...(status.calendars || []).map(c => [c.value,c.name])];
  const reconnect = Boolean(status.saved && !status.connected);
  let body = '<p>Send the next 30 days of confirmed family activities, weekly practices or one person’s booked shifts to Google. KinDay checks every five minutes while it is open, online and connected. Edit the schedule in KinDay.</p>';
  if (!status.connected) {
    body += '<p>Google asks to list your calendars and edit events. Choose an account with editing access. You will pick the destinations before KinDay writes anything.</p>' +
      btn(reconnect ? 'Reconnect Google Calendar' : 'Connect Google Calendar','google-calendar-connect',{cls:'button primary',disabled:!s.online});
  } else {
    body += (status.calendars.length ? '' : '<p>This Google account has no writable calendars. Open Google Calendar and check which account can edit the family calendar.</p>') + '<form data-form="google-calendar">' +
      selectField('Family activities calendar','family',options(calendars,saved.family || '')) +
      selectField('Work calendar','work',options(calendars,saved.work || '')) +
      selectField('Whose work shifts?','person',options([['','Choose a person'], ...s.people.map(p=>[p.id,p.name])],saved.person || '')) +
      submit(status.enabled ? 'Save and sync now' : 'Start sync') + '</form>';
  }
  body += '<p role="status" data-calendar-sync-status>' + calendarSyncStatus(status) + '</p>' +
    section('What gets shared', '<p>People with access to the selected Google calendar can see names, activity titles, meeting and event times, and venues. That calendar controls its reminders. Optional activities appear once someone marks Going.</p>' +
      '<p>KinDay updates its own copies and skips matching entries already tagged by the old board. If the board still writes to Google, choose a separate calendar for your trial. Changing destinations leaves earlier copies in the previous calendar.</p>') +
    (status.saved || status.connected ? section('Disconnect this device','<p>Stopping sync leaves existing copies in Google Calendar.</p>' +
      btn('Stop Google Calendar sync','google-calendar-stop')) : '');
  return [title,body];
}

export function scheduleUpdatesView(s) {
  const permitted = globalThis.Notification?.permission === 'granted';
  const supported = Boolean(globalThis.Notification && globalThis.navigator?.serviceWorker);
  const enabled = s.updateAlerts && permitted;
  const alerts = supported ? '<p>Show schedule changes on this device when the open app receives them. Names, places and deadlines may appear on the lock screen.</p>' +
    btn(enabled ? 'Turn off update notifications' : 'Enable update notifications','schedule-update-alerts',{value:enabled ? 'off' : 'on'}) :
    '<p>This browser shows updates inside KinDay.</p>';
  const batches = (s.recentUpdates || []).map(batch => section(new Date(batch.at).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}),
    batch.lines.map(line=>'<p><strong>' + H(line.title) + '</strong>' + (line.detail ? '<br>' + H(line.detail) : '') + '</p>').join('') +
    (batch.count > batch.lines.length ? '<p>' + H(batch.count - batch.lines.length) + ' more changes.</p>' : ''))).join('');
  return ['Schedule updates',section('Device notifications',alerts) + section('This session',
    batches || '<p>New events, corrections and to-do changes will appear here while this household is open.</p>')];
}
