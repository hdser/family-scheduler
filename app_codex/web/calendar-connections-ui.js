import { H, btn, empty, options, rowButton, section, selectField, submit } from './ui.js';
import { persons } from '../shared/schedule.js';
import { canUseFamilyGmail, gmailCheckStatus } from './gmail-forwarding-ui.js';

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

function workChoices(s, calendars, saved) {
  const workers = new Set((s.timetable || []).filter(r => r.kind === 'work').flatMap(persons));
  if (saved.work) workers.add(saved.person);
  const people = s.people.filter(p => workers.has(p.id));
  if (!people.length && !saved.work) return '';
  const only = people.length === 1 && (!saved.work || people[0].id === saved.person) ? people[0] : null;
  const label = only ? 'Include work shifts for ' + only.name : 'Include work shifts';
  return '<label class="calendar-check">' + H(label) +
    '<input type="checkbox" name="includeWork" aria-controls="work-destination"' + (saved.work ? ' checked' : '') + '></label>' +
    '<fieldset class="work-destination" id="work-destination"' + (saved.work ? '' : ' hidden disabled') + '><legend>Work shifts</legend>' +
    (only ? '<input type="hidden" name="person" value="' + H(only.id) + '">' :
      selectField('Person with booked shifts','person',options([['','Choose a person'], ...people.map(p=>[p.id,p.name])],saved.person || ''))) +
    selectField('Send work shifts to','work',options([['','Choose a calendar'], ...calendars],saved.work || '')) + '</fieldset>';
}

export function calendarConnectionView(s) {
  const title = 'Google Calendar sync';
  if (!googleCalendarLink(s)) return [title, '<p>Open the connected edition as the household owner to set up Google Calendar.</p>'];
  const status = s.googleCalendar || {}, saved = status.saved || {};
  const calendars = (status.calendars || []).map(c => [c.value,c.name]);
  const reconnect = Boolean(status.saved && !status.connected);
  let body = '<p>Choose where your schedule appears in Google Calendar. KinDay syncs the next 30 days every five minutes while it is open, online and connected.</p>';
  if (!status.connected) {
    body += '<p>Google asks to list your calendars and edit events. Choose an account with editing access. You will pick the destinations before KinDay writes anything.</p>' +
      btn(reconnect ? 'Reconnect Google Calendar' : 'Connect Google Calendar','google-calendar-connect',{cls:'button primary',disabled:!s.online});
  } else {
    body += (status.calendars.length ? '' : '<p>This Google account has no writable calendars. Open Google Calendar and check which account can edit the family calendar.</p>') + '<form data-form="google-calendar">' +
      selectField('Family activities calendar','family',options([['','Off'],...calendars],saved.family || '')) +
      selectField('Family event reminders','reminders',options([['','Keep current Google settings'],['kinday','Use KinDay reminder times'],['defaults','Restore calendar defaults']],saved.reminders || '')) +
      '<p class="hint">Google Calendar can alert this account after KinDay closes. Matches use the evening before and one hour before meeting. All-day events use the previous evening.</p>' +
      workChoices(s,calendars,saved) +
      submit(status.enabled ? 'Save and sync now' : 'Start sync') + '</form>';
  }
  body += '<p role="status" data-calendar-sync-status>' + calendarSyncStatus(status) + '</p>' +
    section('What gets shared', '<p>People with access to the selected Google calendar can see names, activity titles, meeting and event times, and venues. That calendar controls its reminders. Optional activities appear once someone marks Going.</p>' +
      '<p>KinDay updates its own copies and skips matching entries already tagged by the old board. If the board still writes to Google, choose a separate calendar for your trial. Changing destinations leaves earlier copies in the previous calendar.</p>') +
    (status.saved || status.connected ? section('Disconnect this device','<p>Stopping sync leaves existing copies in Google Calendar.</p>' +
      btn('Stop Google Calendar sync','google-calendar-stop')) : '');
  return [title,body];
}

function syncStatusRows(s) {
  if (s.mode !== 'firebase' || s.role !== 'owner') return '';
  let rows = '';
  if (canUseFamilyGmail(s) && s.gmailAvailable) rows += rowButton('Gmail checks',gmailCheckStatus(s),'forwarding','','mail');
  if (s.gmailAvailable && canUseFamilyGmail(s) && s.settings?.gmailForwarding?.status === 'connected')
    rows += rowButton('Scan last 7 days','Check approved senders and family forwards for missed notices.','gmail-week-scan','','mail');
  if (s.googleCalendarAvailable) {
    const cal = s.googleCalendar || {};
    const status = cal.error || (cal.running ? 'Syncing…' : cal.saved && !cal.connected ? 'Reconnect Google Calendar' :
      cal.enabled && cal.last ? 'Last synced ' + new Date(cal.last.at).toLocaleString(undefined,{timeZone:s.household?.timezone}) :
      cal.connected ? 'Choose destinations to start syncing' : 'Off');
    rows += rowButton('Google Calendar',status,'google-calendar','','calendar');
  }
  return rows ? section('Sync on this device',rows) : '';
}

export function scheduleUpdatesView(s) {
  const permitted = globalThis.Notification?.permission === 'granted';
  const supported = Boolean(globalThis.Notification && globalThis.navigator?.serviceWorker);
  const enabled = s.updateAlerts && permitted;
  const alerts = supported ? '<p>Show schedule changes on this device when the open app receives them. Names, places and deadlines may appear on the lock screen.</p>' +
    btn(enabled ? 'Turn off update notifications' : 'Enable update notifications','schedule-update-alerts',{value:enabled ? 'off' : 'on'}) :
    '<p>This browser shows updates inside KinDay.</p>';
  const days = new Map(), zone = s.household?.timezone;
  for (const batch of s.recentUpdates || []) {
    const date = new Date(batch.at);
    const day = date.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric',timeZone:zone});
    const time = date.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit',timeZone:zone});
    let items = days.get(day) || '';
    for (const line of batch.lines) {
      const action = line.group === 'events' ? 'event' : line.group === 'todos' ? 'task' : '';
      const exists = action && (line.reminder || s[line.group]?.some(row => row.id === line.id));
      const content = '<small>' + H(time) + '</small><strong>' + H(line.title) + '</strong>' +
        (line.detail ? '<span>' + H(line.detail) + '</span>' : '');
      const examples = line.examples?.length ? '<ul class="sync-report-examples">' +
        line.examples.map(text => '<li>' + H(text) + '</li>').join('') + '</ul>' : '';
      const review = line.reviewMail && canUseFamilyGmail(s) && s.role === 'owner' && s.gmailAvailable &&
        s.settings?.gmailForwarding?.status === 'connected' ? btn('Review emails','forwarded-mail',{cls:'text-button'}) : '';
      items += exists ? '<button class="notification-entry" data-action="' + action + '" data-id="' + H(line.id) + '">' + content + '</button>' :
        '<div class="notification-entry">' + content + examples + review + '</div>';
    }
    if (batch.count > batch.lines.length) items += '<p>' + H(batch.count-batch.lines.length) + ' more changes in this update.</p>';
    days.set(day,items);
  }
  const feed = [...days].map(([day,items]) => section(day,items)).join('') ||
    empty('No notifications yet','Schedule changes received on this device will appear here.','bell');
  const retention = s.localFamily || s.settings?.trustedDevice
    ? 'Shows the last seven days of updates received on this device.' : 'Updates are available while this household is open.';
  return ['Notifications',feed + '<p class="hint">' + retention + '</p>' + syncStatusRows(s) +
    (s.mode === 'firebase' ? section('Device notifications',alerts) : '')];
}
