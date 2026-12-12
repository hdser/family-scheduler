import { calendarDescription, calendarFile, eventCalendarRows, instant, possibleEvent, wallKey } from '../shared/schedule.js';
import { H, btn, dateLabel, displayTime, empty, external, itemKey, options, selectField, who } from './ui.js';
import { saveFile } from './file-export.js';

function upcoming(s, person) {
  const now = wallKey(s.now || new Date(), s.household.timezone);
  return eventCalendarRows(s.events.filter(possibleEvent), { from: now.slice(0, 10), person }).filter(
    (row) => row.end > now,
  );
}

function clubOf(s, id) {
  return s.clubs.find((club) => club.id === id)?.name || id;
}

function scopedRows(rows, { club, team }) {
  return rows.filter((row) => (!club || row.club === club) && (!team || row.team === team));
}

export function possibleEventPicker(s, modal) {
  const rows = upcoming(s, modal.person);
  const clubs = [...new Set(rows.map((r) => r.club).filter(Boolean))];
  if (modal.club && !clubs.includes(modal.club)) clubs.push(modal.club);
  const clubRows = scopedRows(rows, { club: modal.club });
  const teams = [...new Set(clubRows.map((r) => r.team).filter(Boolean))].sort();
  const shown = scopedRows(clubRows, modal);
  const selected = shown.filter((r) => !modal.unchecked.has(itemKey(r)));
  const choices = shown
    .map((r) => {
      const date = dateLabel(r.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
      const when = date + (r.allDay ? ' · All day' : ' · ' + displayTime(r.start));
      const subtitle = [when, r.team, who(s, r), r.place].filter(Boolean).join(' · ');
      return (
        '<div class="fixture-choice"><label class="check-row"><input type="checkbox" name="fixture" value="' +
        H(itemKey(r)) +
        '"' +
        (modal.unchecked.has(itemKey(r)) ? '' : ' checked') +
        '><span><strong>' +
        H(r.title) +
        '</strong><small>' +
        H(subtitle) +
        '</small></span></label>' +
        btn('Details', 'event', { id: itemKey(r), value: r.date, cls: 'text-button' }) +
        '</div>'
      );
    })
    .join('');
  return [
    'Possible events',
    '<p>Select the events you want to save to your calendar. They stay marked as possible.</p>' +
      '<form data-form="fixtures"><div class="form-grid">' +
      (clubs.length ? selectField(
        'Club',
        'fixtureClub',
        options([['', 'All clubs'], ...clubs.map((id) => [id, clubOf(s, id)])], modal.club),
      ) : '') +
      (teams.length ? selectField(
        'Team',
        'fixtureTeam',
        options([['', 'All teams'], ...teams.map((team) => [team, team])], modal.team),
      ) : '') +
      '</div>' +
      (choices ||
        empty(
          'No upcoming possible events',
          modal.club || modal.team
            ? 'Choose another club or team to see more events.'
            : 'Choose Possible as an event’s status to list it here.',
        )) +
      '<div class="form-footer"><button type="submit" class="button primary"' +
      (selected.length ? '' : ' disabled') +
      '>Export selected (.ics)</button></div></form>',
  ];
}

export function personalCalendarActions(row, zone) {
  const googleDate = (value) =>
    row.allDay
      ? value.replaceAll('-', '')
      : instant(value, zone)
          .toISOString()
          .replace(/[-:]/g, '')
          .replace(/\.\d{3}Z$/, 'Z');
  const possible = possibleEvent(row);
  const query = new URLSearchParams({
    action: 'TEMPLATE',
    text: (possible && !/^possible\b/i.test(row.title) ? 'Possible: ' : '') + row.title,
    dates: googleDate(row.practical) + '/' + googleDate(row.end),
    ctz: zone,
    details: calendarDescription(row),
    location: row.place || '',
  });
  return (
    '<div class="actions">' +
    btn('Save .ics file', 'calendar-file', { id: row.occurrenceId, value: row.date }) +
    external('Google Calendar', 'https://calendar.google.com/calendar/render?' + query, 'calendar') +
    '</div>'
  );
}

export function downloadCalendar(s, rows, filename, name) {
  const file = calendarFile(rows, {
    timezone: s.household.timezone,
    householdId: s.household.id,
    name,
    origin: s.mode === 'demo' || s.privateFamily ? null : location.origin,
  });
  return saveFile(new Blob([file], { type: 'text/calendar;charset=utf-8' }), filename);
}

export async function exportPossibleEvents(s, modal, form) {
  const ids = new Set(new FormData(form).getAll('fixture'));
  const rows = scopedRows(upcoming(s, modal.person), modal).filter((row) => ids.has(itemKey(row)));
  if (!rows.length || rows.length !== ids.size)
    throw Error('The possible events have changed. Reopen the list and choose the events to export.');
  return downloadCalendar(
    s,
    rows,
    'possible-events.ics',
    modal.team || clubOf(s, modal.club) || 'Possible events',
  );
}
