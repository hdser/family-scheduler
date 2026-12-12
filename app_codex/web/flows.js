import { asksToEndSeries } from '../shared/series-endings.js';
import { reviewSeriesEndings, saveSeriesEndings, seriesEndingsView } from './series-endings.js';
import { mailChangeView, saveMailChange } from './mail-change.js';
import { taskHistoryFor } from '../shared/task-status.js';
import { emailCopies, pairKey } from './notice-matches.js';
import { aiReviewView, readWithAi, readerButton, readerFor, readerLabel, readerOptionsView, saveAiReview } from './import-reader.js';
import { eventStates, stateChips } from './event-states.js';
import { privateAccess, privatePanel } from './private-ui.js';
import { reviewedEdit } from './edits.js';
import { canFillImport, imageImportView, submitImageImport } from './image-import.js';
import {
  activityBadge,
  opponents,
  teamBadge,
  clubField,
  describedClub,
  editableClubField,
  clubDirectory,
  clubDetail,
  clubEdit,
  symbolLibrary,
  symbolDetail,
  symbolForm,
  symbolSubmit,
} from './club-symbols.js';
import {
  H,
  icon,
  btn,
  external,
  mapLink,
  field,
  textarea,
  selectField,
  options,
  submit,
  shortDate,
  dateLabel,
  hm,
  displayTime,
  displayDateTime,
  otherZone,
  atLocal,
  privacyLink,
  googleSignInButton,
  personName,
  who,
  chips,
  ids,
  canEdit,
  isOwner,
  rowButton,
  section,
  empty,
  itemKey,
} from './ui.js';
import { todayOf, entries, changeLabel, invitationControls, verificationControls } from './screens.js';
import { calendarCategories, calendarCategory, calendarLegend, normalizeCalendarPreferences, normalizeCalendarScopes, personColor, schoolDaySlots, schoolScheduleChoice } from './calendar.js';
import { validDate } from '../shared/records.js';
import { addDays, hasDailyTimeRange, persons, possibleEvent } from '../shared/schedule.js';
import { parseEventDescription, parseSchoolHoliday } from '../shared/event-description.js';
import { emailCopiesView, emailReviewView, forwardedMailView, openEmailReview, saveEmailSelection } from './email-review.js';
import { looksLikeEmail } from './email-share.js';
import { seriesSummary, weekdays, weeklyRecap, weeklySpan } from './weekly-event.js';
import { exportPossibleEvents, possibleEventPicker, personalCalendarActions } from './match-calendars.js';
import { householdImportView, submitHouseholdImport } from './household-import.js';
import { fixtureImportView, submitFixtureImport } from './fixture-import.js';
import { gmailFilterXml } from './gmail-filter.js';
import { canUseFamilyGmail, familyMailAddress, gmailForwardingStatus, gmailForwardingView } from './gmail-forwarding-ui.js';
import { calendarConnectionView, googleCalendarLink, scheduleUpdatesView } from './calendar-connections-ui.js';
import { saveFile } from './file-export.js';
import { guideTitle, helpGuide } from './help-guide.js';
import { memberColorPicker } from './member-colors.js';
import { saveSchoolNotice } from './school-notice.js';

const grid = (a, b) => '<div class="form-grid">' + a + b + '</div>';
const save = (label) => '<div class="form-footer">' + submit(label) + '</div>';
const linkTypes = {
  events: 'Event',
  routine: 'Weekly practice',
  timetable: 'Timetable slot',
  breaks: 'School holiday',
  todos: 'To-do',
};
function describeEvent(s, m) {
  const text = m.text || '';
  return [
    'Describe an event',
    '<form data-form="description" data-funded-provider="' + (readerFor(s).mode === 'hosted' ? H(readerFor(s).provider) : '') + '">' +
      textarea('What’s happening?', 'description', text, 'Birthday party tomorrow from 5pm to 8pm at Maple Hall') +
      readerButton(s) +
      '<button class="button primary" type="submit"' + (text.trim() ? '' : ' disabled') + '>' +
      (readerFor(s).mode === 'hosted' ? 'Review with Samdag' : 'Fill in details') + '</button>' +
    '</form>',
  ];
}
function manualEmailOnly(s) {
  return s.spark || s.mode === 'demo' || s.settings?.forwardingAvailable === false;
}
function forwardingAddress(cfg = {}) {
  return cfg.address || cfg.forwardingAddress || cfg.alias?.address || '';
}
function forwardingStatus(s) {
  if (canUseFamilyGmail(s)) return gmailForwardingStatus(s);
  if (manualEmailOnly(s)) return 'No receiving address';
  return forwardingAddress(s.settings) ? 'View or copy your address' : 'Check your receiving address';
}
function emailEntry(s, m) {
  const text = m.text || '';
  return ['Add from email',
    '<form data-form="email-message" data-funded-provider="' + (readerFor(s).mode === 'hosted' ? H(readerFor(s).provider) : '') + '"><p>Paste the whole email or open the original email file.</p>' +
      '<div class="field"><div class="email-field-heading"><label for="email-event-text">Email message</label>' +
        '<button type="button" class="text-button" data-action="paste-email"' + (text ? ' hidden' : '') + '>Paste</button></div>' +
        '<textarea id="email-event-text" name="description" aria-describedby="email-paste-help" placeholder="Paste your email here">' + H(text) + '</textarea>' +
        '<span class="hint" id="email-paste-help" role="status"></span></div>' +
      readerButton(s) + '<label class="email-file-picker">' + icon('upload') + 'Open an email file (.eml)' +
      '<input type="file" name="emailFile" accept=".eml,message/rfc822"></label>' +
      '<button class="button primary" type="submit"' + (text.trim() ? '' : ' disabled') + '>' +
      (readerFor(s).mode === 'hosted' ? 'Send to AI and review' : 'Find events and to-dos') + '</button></form>' +
    (s.deviceOnly ? '' : rowButton(canUseFamilyGmail(s) ? 'Gmail inbox' : 'Email forwarding', forwardingStatus(s), 'forwarding', '', 'mail'))];
}

const schoolChildren = s => s.people.filter(p => ['kid', 'child'].includes(p.kind));
function describedEntry(s, u, text, person) {
  const today = todayOf(s);
  const context = { today, selectedDate: u.view === 'calendar' ? u.date || today : today, people: s.people };
  const holiday = parseSchoolHoliday(text, context);
  if (holiday) {
    const draft = holiday.schoolHoliday;
    if (!draft.who.length && !holiday.unresolvedChildren) {
      const children = schoolChildren(s).map(child => child.id);
      draft.who = children.includes(person) ? [person] : children;
    }
    return { value: 'breaks', needsReview: holiday.needsReview, entryDrafts: { breaks: draft } };
  }
  const { needsReview, recurrence, recurrenceIssue, clubName, ...fields } = parseEventDescription(text, context);
  if (recurrenceIssue) throw Error(recurrenceIssue);
  if (!fields.personIds.length && person && !['both', 'all'].includes(person) && !needsReview.length)
    fields.personIds = [person];
  if (clubName) fields.club = describedClub(s, clubName);
  const collection = recurrence ? (['work', 'school'].includes(fields.kind) ? 'timetable' : 'routine') : 'events';
  const draft = recurrence ? {
    label: fields.title, day: recurrence.day, from: recurrence.from, to: recurrence.to,
    start: hm(fields.start), end: hm(fields.end), personIds: fields.personIds, kind: fields.kind,
    club: fields.club || '', place: fields.place, note: fields.notes || '',
  } : fields;
  return { value: collection, needsReview, series: Boolean(recurrence), entryDrafts: { [collection]: draft } };
}
function reviewDescription(s, u, m, text, open, person) {
  if (!text) throw Error('Describe the event first.');
  m.text = text;
  if (m.review?.description !== text || m.review.selectedPerson !== person) {
    m.review = {
      name: 'calendar-entry', description: text, selectedPerson: person, shareId: m.shareId,
      ...describedEntry(s, u, text, person),
    };
  }
  open(m.review.savedEvent || m.review);
}
const nameOf = (r) => r?.title || r?.label || r?.name || '';
export function itemFor(s, id, date) {
  const schoolDay = id.match(/^school-day:([A-Za-z0-9_-]+):(\d{4}-\d{2}-\d{2})$/);
  if (schoolDay && validDate(schoolDay[2])) {
    const [, person, day] = schoolDay;
    return schoolDaySlots(entries(s, day, day, person), person).find(row => row.id === id);
  }
  const dated = id.match(/^[rsbd]:.+:(\d{4}-\d{2}-\d{2})$/);
  const ev = s.events.find((e) => e.id === id);
  if (ev?.hidden && (ev.mailDuplicateOf || id.startsWith('email-') || ev.source === 'email'))
    return emailCopies(s,id)[0]?.original;
  const d = dated?.[1] || ev?.start?.slice(0, 10) || date || todayOf(s);
  const rows = entries(s, d, d);
  return rows.find(r => itemKey(r) === id || r.id === id) ||
    rows.flatMap(r => r.meetingNotices || []).find(r => r.id === id);
}
function attrs(values) {
  return (
    '<dl>' +
    values
      .filter(([, v]) => v)
      .map(([k, v]) => '<dt>' + H(k) + '</dt><dd>' + H(v) + '</dd>')
      .join('') +
    '</dl>'
  );
}
function personCheckboxes(s, assigned, hint = 'Leave empty for the whole household.', legend = 'Who') {
  return (
    '<fieldset class="people-field"><legend>' + H(legend) + '</legend>' +
    (s.people || [])
      .map(
        (p) =>
          '<label class="check-row"><input type="checkbox" name="personIds" value="' +
          H(p.id) +
          '"' +
          (assigned.includes(p.id) ? ' checked' : '') +
          '>' +
          H(p.name) +
          '</label>',
      )
      .join('') +
    '<small>' + H(hint) + '</small></fieldset>'
  );
}
function savedPhotos(s, collection, row) {
  if (s.mode !== 'demo' || !row.localPhotos?.length) return '';
  return '<div class="source-images" data-source-images data-photo-collection="' + H(collection) +
    '" data-photo-record="' + H(row.id) + '"></div>';
}
function eventDetail(s, id, date) {
  const r = itemFor(s, id, date);
  if (!r)
    return [
      'Item unavailable',
      empty('This item is unavailable', 'It may have been removed or belong to another household.'),
    ];
  if (r.schoolLessons) {
    const lessons = r.schoolLessons.map(lesson => rowButton(lesson.title,
      [displayTime(lesson.start) + '–' + displayTime(lesson.end), lesson.place].filter(Boolean).join(' · '),
      'event', itemKey(lesson), 'chevron', lesson.date)).join('');
    return ['School day', chips(s, r) + attrs([
      ['Date', shortDate(r.date)], ['Time', displayTime(r.start) + '–' + displayTime(r.end)],
      ['Time zone', otherZone(s.household.timezone)],
    ]) + section('Timetable', lessons)];
  }
  const original = s[r.collection]?.find((x) => x.id === r.id) || r;
  const can = canEdit(s),
    isRoutine = r.collection === 'routine',
    isEvent = r.collection === 'events';
  const weekly = Boolean(original.day && !original.date && (isRoutine || r.collection === 'timetable'));
  const weeklyName = isRoutine && !original.kind ? 'weekly practice' : 'weekly event';
  const rangeDate = value => dateLabel(value, { day: 'numeric', month: 'short', year: 'numeric' });
  const time = r.allDay ? 'All day' : displayTime(r.start) + (r.differentEnds ? ' · End times differ' : r.estimatedEnd ? ' · End time unconfirmed' : r.end ? '–' + displayTime(r.end) : '') +
    (weekly && r.end?.slice(0, 10) > r.date ? ' (next day)' : '');
  const spansDates = isEvent && !r.allDay && !original.dailyHours && r.end?.slice(0,10) > r.date;
  let b =
    savedPhotos(s, r.collection, original) +
    '<div class="toolbar">' +
    activityBadge(s, r, 'large-crest') +
    chips(s, r) +
    (can && isEvent ? btn('Change people','event-people',{id:original.id,cls:'text-button'}) : '') +
    '</div>' +
    stateChips(eventStates(s, r), 'detail-states') +
    (r.games?.length ? '' : opponents(s, r)) +
    attrs([
      ...(r.collection === 'breaks'
        ? [['From', rangeDate(original.from)], ['Through', rangeDate(original.to || original.from)]]
        : [['Date', shortDate(r.date)]]),
      ['Meet', displayTime(r.meet)],
      ['Time', spansDates ? displayDateTime(original.start) + ' – ' + displayDateTime(original.end) : time],
      ['Daily sessions',original.dailyHours ? rangeDate(original.start.slice(0,10)) + ' – ' + rangeDate(original.end.slice(0,10)) : ''],
      ...(r.collection === 'timetable' && r.kind === 'school' ? [['Schedule', 'School timetable']] : []),
      ...(weekly ? [['Repeats', 'Every ' + weekdays[original.day - 1] +
        (original.from ? ' from ' + rangeDate(original.from) : '') +
        (original.to ? ' through ' + rangeDate(original.to) : '')]] : []),
      ['Time zone', otherZone(s.household.timezone)],
      ['Club', r.club && !s.clubs?.some(c => c.id === r.club) ? r.club : ''],
      ['Place', r.place],
      ['Notes', r.notes],
      ['Changed', changeLabel(r)],
      ['Reason', r.reason || r.cancelReason],
      ['Reply by', displayDateTime(r.rsvpBy)],
      ['Registration opens', displayDateTime(r.registrationOpens)],
    ]);
  if (can && spansDates && hasDailyTimeRange(original.start,original.end))
    b += btn('Use these hours each day','daily-hours',{id:original.id});
  b +=
    '<div class="actions">' +
    external('Directions', mapLink(r.place), 'location') +
    external('Answer the club', r.rsvpUrl) +
    external(r.infoLabel || 'More info', r.infoUrl) +
    external('Open email', r.sourceUrl, 'mail') +
    '</div>';
  const invitations = s.events.filter(e => e.hidden && e.mailDuplicateOf === r.occurrenceId);
  if (r.meetingNotices) b += section('Meeting notices', r.meetingNotices.map(notice =>
    '<strong>' + H(notice.title) + '</strong>' + attrs([['Listed for',who(s,notice)],
      ['Time',displayTime(notice.start) + (notice.estimatedEnd ? '' : '–' + displayTime(notice.end))],
      ['Place',notice.place],['Notes',notice.notes]]) + external('Answer the club',notice.rsvpUrl) +
    external('Open email',notice.sourceUrl,'mail')).join('') +
    (can ? btn('Show as two separate events','separate-meeting',{id:r.id,value:r.meetingNotices[1].id,cls:'text-button'}) : ''));
  if (invitations.length) b += section('Club invitations', invitations.map(e =>
    '<strong>' + H(e.title) + '</strong>' + attrs([['Listed for',who(s,e)],['Meet',e.meet && e.meet !== r.meet ? displayTime(e.meet) : ''],
      ['Invitation ends',e.end && (r.estimatedEnd || e.end !== r.end) ? displayDateTime(e.end) : ''],
      ['Place',e.place !== r.place && e.place],['Notes',e.notes],['Reply by',displayDateTime(e.rsvpBy)]]) +
    external('Answer the club',e.rsvpUrl) + external('Open email',e.sourceUrl,'mail')).join(''));
  if (can && ['events','routine'].includes(r.collection) && emailCopies(s, undefined, r.date, true).some(pair =>
    (pair.copy.id === r.id || pair.original?.occurrenceId === r.occurrenceId) &&
    s.mailComparisons?.classifications?.[pairKey(pair)] !== 'separate'))
    b += rowButton('Matched invitations', 'Compare both entries or undo a match.', 'email-copies', r.occurrenceId, 'calendar', r.date);
  if (!['cancelled', 'skipped'].includes(r.status)) {
    b += section('Add to your calendar', personalCalendarActions(r, s.household.timezone));
    if (can && isEvent && possibleEvent(r))
      b += btn('Confirm in household schedule', 'confirm-event', { id: r.id, cls: 'button primary' });
  }
  if (r.clashes?.length)
    b += section(
      'Overlapping commitments',
      r.clashes
        .map((key) => {
          const other = itemFor(s, key, r.date);
          return other
            ? rowButton(
                other.title,
                displayTime(other.practical) + ' · ' + who(s, other),
                'event',
                key,
                'calendar',
                r.date,
              )
            : '';
        })
        .join(''),
    );
  if (r.workOverlap?.length)
    b += section(
      'Work overlap',
      '<p>' +
        H(r.workOverlap.map((pid) => personName(s, pid)).join(' & ')) +
        ' working near this activity. Allow 30 minutes either side for travel.</p>',
    );
  if (r.club && s.clubs?.some((x) => x.id === r.club))
    b += rowButton('Club information', s.clubs.find((x) => x.id === r.club)?.name, 'club', r.club, 'flag');
  if (r.games?.length)
    b += section(
      'Games',
      r.games
        .map((g) => {
          const teams = [g.home, g.away]
            .filter(Boolean)
            .map((name) => teamBadge(s, name, r) + H(name))
            .join(' – ');
          return (
            '<p class="match-logos">' +
            [H(displayTime(g.time) || g.time), teams, H(g.place)].filter(Boolean).join(' · ') +
            '</p>'
          );
        })
        .join(''),
    );
  if (isEvent && r.status !== 'cancelled') {
    const assignees = r.personIds?.length ? r.personIds : ['both'];
    b += section(
      'Family attendance',
      '<p>Share your plan with the household.' +
        (r.rsvpUrl ? ' Send the club’s reply using “Answer the club.”' : '') +
        '</p>' +
        assignees
          .map((p) => {
            const v = original.attendBy?.[p]?.v || original.attendBy?.[p] || original.attend;
            return (
              '<div class="attend-line"><strong>' +
              H(personName(s, p)) +
              '</strong><div class="switcher">' +
              [
                ['going', 'Going'],
                ['maybe', 'Maybe'],
                ['not', 'Not going'],
              ]
                .map(
                  ([key, l]) =>
                    '<button data-action="attend" data-attendance="' +
                    H(key) +
                    '" data-id="' +
                    H(r.id) +
                    '" data-person="' +
                    H(p) +
                    '" data-value="' +
                    key +
                    '" aria-pressed="' +
                    (v === key) +
                    '"' +
                    (can ? '' : ' disabled') +
                    '>' +
                    l +
                    '</button>',
                )
                .join('') +
              '</div></div>'
            );
          })
          .join(''),
    );
  }
  if (isRoutine && can) {
    const same = entries(s, r.date, r.date).filter(
      (x) =>
        x.collection === 'routine' &&
        x.id !== r.id &&
        ids(x).some((p) => ids(r).includes(p)) &&
        x.start < r.end &&
        x.end > r.start,
    );
    const ex = s.events.find(
      (x) => x.start?.slice(0, 10) === r.date && (x.cancelsRoutine === r.id || x.overrideRoutine === r.id),
    );
    const actions = ex
      ? ex.source === 'manual' || ex.cancelsRoutine === undefined
        ? btn('Undo this exception', 'remove', { id: ex.id, value: 'events' })
        : ''
      : btn('Skip ' + shortDate(r.date), 'skip-routine', { id: r.id, value: r.date });
    b += section(
      'This occurrence',
      '<div class="actions">' +
        actions +
        '</div>' +
        same
          .map(
            (o) =>
              '<div class="review-item"><strong>' +
              H(o.title) +
              ' overlaps this event</strong><small>' +
              H(time + ' · ' + shortDate(r.date)) +
              '</small><div class="actions">' +
              btn('Choose ' + r.title + ' this time', 'switch-routine', {
                id: r.id,
                value: o.id + '|' + r.date,
              }) +
              btn('Usually prefer ' + r.title, 'prefer-routine', { id: r.id, value: o.id }) +
              '</div></div>',
          )
          .join(''),
    );
  }
  if (can)
    b += section(
      'Manage',
      '<div class="actions">' +
        btn('Edit ' + (weekly ? weeklyName : 'details'), 'edit', {
          id: r.id,
          value: r.collection,
          glyph: 'edit',
        }) +
        (isEvent
          ? btn(r.status === 'cancelled' ? 'Restore event' : 'Cancel event', 'cancel-event', {
              id: r.id,
              value: r.status === 'cancelled' ? 'confirmed' : 'cancelled',
            })
          : '') +
        btn(weekly ? 'Remove ' + weeklyName : 'Remove', 'remove', {
          id: r.id,
          value: r.collection,
          cls: 'button danger',
        }) +
        '</div>',
    );
  if (r.collection === 'breaks')
    b += btn('View saved holidays', 'holidays', { cls: 'text-button' });
  return [r.title, b];
}
function taskDetail(s, id, person) {
  const t = s.todos.find((x) => x.id === id);
  if (!t) return ['To-do unavailable', empty('This to-do is unavailable')];
  return [
    t.title,
    savedPhotos(s, 'todos', t) + '<div class="toolbar">' +
      chips(s, t) +
      '</div>' +
      attrs([
        ['Deadline', t.due ? displayDateTime(t.due) : t.dueLabel],
        ['Time zone', hm(t.due) && otherZone(s.household.timezone)],
        ['Details', t.detail],
        ['Status', taskHistoryFor(s, atLocal(s.now,s.household.timezone), person)(t) || 'Open'],
      ]) +
      '<div class="actions">' +
      external(t.linkLabel || 'Open link', t.url) +
      external('Email', t.email ? 'mailto:' + t.email : '', 'mail') +
      (t.eventId ? btn('See event', 'event', { id: t.eventId, glyph: 'calendar' }) : '') +
      '</div>' +
      (canEdit(s)
        ? section(
            'Shared to-do',
            '<div class="actions">' +
              btn(t.done ? 'Reopen to-do' : 'Mark done', 'task-done', {
                id,
                value: t.done ? 'false' : 'true',
                cls: 'button primary',
                glyph: 'check',
              }) +
              btn('Edit', 'edit', { id, value: 'todos', glyph: 'edit' }) +
              btn('Remove', 'remove', { id, value: 'todos', cls: 'button danger' }) +
              '</div>',
          )
        : ''),
  ];
}
function editor(s, u, collection, id, entry = null) {
  const old = (s[collection] || []).find((x) => x.id === id),
    r = old || entry?.entryDrafts?.[collection] || {},
    date = u.date || todayOf(s),
    person = u.person === 'all' ? 'both' : u.person;
  const assigned =
    r.personIds || (r.kid && r.kid !== 'both' ? [r.kid] : person && person !== 'both' ? [person] : []);
  const series = entry?.series || (old?.from && old.day && old.kind && ['routine', 'timetable'].includes(collection));
  if (series) {
    const timetable = collection === 'timetable';
    const people = r.personIds || (r.person ? [r.person] : assigned);
    const row = { ...r, person: people[0], personIds: people };
    const summary = seriesSummary(row, s.breaks);
    const checks = (entry?.needsReview || []).map(hint => '<p>' + H(hint) + '</p>').join('');
    const sports = calendarCategory({ ...r, collection: 'events' }, new Map()) === 'sports';
    const categories = [
      ...(!old || !timetable ? [[sports ? r.kind : 'training', 'Sports'],
        [!sports && !timetable ? r.kind || 'other' : 'other', 'Other']] : []),
      ...(!old || timetable ? [['school', 'School'], ['work', 'Work']] : []),
    ];
    return [
      old ? 'Edit weekly event' : 'Review weekly event',
      '<form data-form="edit" data-weekly-review data-id="' + H(id) + '" data-collection="' + H(collection) + '">' +
        (old ? '' : '<section class="series-recap" data-series-recap aria-label="Weekly event summary">' + weeklyRecap(s, row) +
          '</section><section class="entry-details" data-series-fields><h3>Edit details</h3><div class="entry-fields">') +
        (checks ? '<div class="description-check">' + checks + '</div>' : '') +
        field('Event name', 'label', { value: r.label, required: true }) +
        selectField('Repeats every', 'day', options(weekdays.map((n, i) => [String(i + 1), n]), String(r.day))) +
        grid(field('Starts on', 'from', { type: 'date', value: r.from, required: true }),
          field('Through', 'to', { type: 'date', value: r.to })) +
        '<p class="series-summary">' + icon('repeat') +
          '<span data-series-summary aria-live="polite">' + H(summary) + '</span></p>' +
        grid(field('Start time', 'start', { type: 'time', value: r.start, required: true }),
          field('End time', 'end', { type: 'time', value: r.end, required: true })) +
        personCheckboxes(s, people, timetable ? 'Choose the person whose timetable this belongs to.' : undefined) +
        editableClubField(s, r.club) + field('Place', 'place', { value: r.place }) +
        selectField('Category', 'kind', options(categories, r.kind)) +
        textarea('Notes', 'note', r.note) + (old ? '' : '</div></section>') +
        save(old ? 'Save changes' : 'Save series') + '</form>',
    ];
  }
  const title =
    (old ? 'Edit ' : 'Add ') +
    {
      events: 'event',
      todos: 'to-do',
      routine: 'weekly practice',
      timetable: 'timetable slot',
      breaks: 'school holiday',
      people: 'family member',
    }[collection];
  const entryType = entry ? selectField('Entry type', 'entryType', options([
    ['events', 'Event'],
    ['timetable', 'Lesson or shift'],
    ['routine', 'Weekly practice'],
    ['breaks', 'School holiday'],
    ['todos', 'To-do'],
  ], collection)) : '';
  const reviewingHoliday = collection === 'breaks' && Boolean(entry?.description);
  let b = '';
  if (collection === 'events') {
    const reviewing = Boolean(entry?.description);
    const eventDate = r.start?.slice(0, 10) || (reviewing ? '' : date);
    const throughDate = r.end?.slice(0, 10) || '';
    const dateField = field('Date', 'date', { type: 'date', value: eventDate, required: true });
    const lastDateField = field('Last date', 'endDate', {
      type: 'date', value: reviewing && throughDate === eventDate ? '' : throughDate,
    });
    const showLastDate = reviewing && throughDate && throughDate !== eventDate;
    const startField = field('Start time', 'startTime', { type: 'time', value: hm(r.start) });
    const endField = field('End time', 'endTime', { type: 'time', value: hm(r.end) });
    const placeField = field('Place', 'place', { value: r.place });
    b = (reviewing && entry.needsReview.length
      ? '<div class="description-check">' + entry.needsReview.map((hint) => '<p>' + H(hint) + '</p>').join('') + '</div>'
      : '') + field('Event name', 'title', { value: r.title, required: true }) +
      (reviewing
        ? (showLastDate ? grid(dateField, lastDateField) : dateField) + grid(startField, endField) + placeField
        : grid(dateField, startField)) +
      personCheckboxes(s, assigned) + (reviewing && r.club ? editableClubField(s, r.club) : '') +
      (reviewing ? '' : entryType);
    const details =
      (reviewing ? entryType + (showLastDate ? '' : lastDateField) : placeField + grid(lastDateField, endField)) +
      '<label class="check-row"><input type="checkbox" name="dailyHours"' + (r.dailyHours ? ' checked' : '') + '>Repeat these hours each day between the two dates</label>' +
      field('Meet time', 'meet', { type: 'time', value: r.meet }) +
      textarea('What to bring or know', 'notes', r.notes) +
      grid(
        selectField(
          entry ? 'Category' : 'Type',
          'kind',
          options(
            [
              'match',
              'training',
              'tournament',
              'team',
              'meet',
              'camp',
              'fan',
              'school',
              'work',
              'social',
              'change',
              'other',
            ].map((x) => [x, x[0].toUpperCase() + x.slice(1)]),
            r.kind || 'other',
          ),
        ),
        selectField(
          'Status',
          'status',
          options(
            [
              ['confirmed', 'Confirmed'],
              ['tentative', 'Possible'],
              ['cancelled', 'Cancelled'],
            ],
            possibleEvent(r) ? 'tentative' : r.status || 'confirmed',
          ),
        ),
      ) +
      grid(
        field('Reply by', 'rsvpBy', { type: 'date', value: r.rsvpBy?.slice(0, 10) }),
        field('Reply time', 'rsvpTime', { type: 'time', value: hm(r.rsvpBy) }),
      ) +
      (reviewing && r.club ? '' : clubField(s, r.club)) +
      field('Team', 'team', { value: r.team }) +
      field('Club reply link', 'rsvpUrl', { type: 'url', value: r.rsvpUrl }) +
      field('More information link', 'infoUrl', { type: 'url', value: r.infoUrl }) +
      '<label class="check-row"><input type="checkbox" name="optional" ' +
      (r.optional ? 'checked' : '') +
      '>Optional activity</label>';
    b += entry
      ? '<section class="entry-details"><h3>More details</h3><div class="entry-fields">' + details + '</div></section>'
      : details;
  } else if (collection === 'todos') {
    b =
      field('To-do', 'title', { value: r.title, required: true }) +
      entryType +
      personCheckboxes(s, assigned) +
      grid(
        field('Due date', 'date', { type: 'date', value: r.due?.slice(0, 10) }),
        field('Due time', 'dueTime', { type: 'time', value: hm(r.due) }),
      ) +
      textarea('Details', 'detail', r.detail) +
      field('Action link', 'url', { type: 'url', value: r.url }) +
      selectField(
        'Priority',
        'priority',
        options(
          [
            ['normal', 'Normal'],
            ['high', 'High'],
          ],
          r.priority || 'normal',
        ),
      );
  } else if (collection === 'people') {
    b =
      '<p class="hint">A schedule profile lets you assign activities and filter the calendar by name.</p>' +
      field('Name', 'name', { value: r.name, required: true, attrs: 'maxlength="160" autocomplete="off"' }) +
      selectField(
        'Profile',
        'kind',
        options(
          [
            ['child', 'Child'],
            ['adult', 'Adult'],
          ],
          ['adult', 'caregiver'].includes(r.kind) ? 'adult' : 'child',
        ),
      ) +
      memberColorPicker(s.people || [], r);
    if (s.privateFamily && s.gmailAvailable && isOwner(s))
      b += field('Forwarding email (optional)', 'forwardingEmail', {type:'email', value:r.forwardingEmail,
        attrs:'autocomplete="off" maxlength="254" aria-describedby="forwarding-email-help"'}) +
        '<p class="hint" id="forwarding-email-help">Clear notices sent from this address to your family inbox can go straight onto the calendar.</p>';
  } else if (collection === 'breaks') {
    const children = schoolChildren(s);
    b = (reviewingHoliday && entry.needsReview.length
      ? '<div class="description-check">' + entry.needsReview.map(hint => '<p>' + H(hint) + '</p>').join('') + '</div>'
      : '') +
      field('Holiday name', 'label', { value: r.label, required: true }) +
      (reviewingHoliday ? '' : entryType) +
      grid(
        field('From', 'from', { type: 'date', value: r.from || (reviewingHoliday ? '' : date), required: true }),
        field('Through', 'to', { type: 'date', value: r.to || (reviewingHoliday ? '' : date), required: true }),
      ) +
      (reviewingHoliday
        ? (children.length ? personCheckboxes({ people: children }, r.who || [],
            'Weekly lessons pause for the selected children through the last day.', 'Children') : '') +
          '<section class="entry-details"><h3>More details</h3><div class="entry-fields">' +
          textarea('Notes', 'note', r.note) + entryType + '</div></section>'
        : personCheckboxes(s, r.who || assigned) + textarea('Notes', 'note', r.note));
    if (entry && !reviewingHoliday && s.breaks?.length)
      b += btn('View saved holidays', 'holidays', { cls: 'text-button' });
  } else {
    const routine = collection === 'routine';
    const onlyCategory = u.calendarScopes?.length === 1 ? u.calendarScopes[0] : '';
    const slotKind = r.kind || (['work', 'other'].includes(onlyCategory) ? onlyCategory : 'school');
    const defaultPerson = u.person !== 'all'
      ? u.person
      : s.people.find((p) => slotKind === 'work' ? ['adult', 'caregiver'].includes(p.kind) : ['kid', 'child'].includes(p.kind))?.id;
    b = field(routine ? 'Practice name' : 'Slot name', 'label', { value: r.label, required: true }) + entryType;
    b += routine
      ? personCheckboxes(s, assigned) + clubField(s, r.club)
      : selectField(
          'Person',
          'person',
          options(
            s.people.map((p) => [p.id, p.name]),
            r.person || r.personId || defaultPerson,
          ),
        ) +
        selectField(
          'Type',
          'kind',
          options(
            [
              ['school', 'School'],
              ['work', 'Work'],
              ['other', 'Other'],
            ],
            slotKind,
          ),
        );
    if (!routine)
      b += selectField(
        'Schedule',
        'frequency',
        options(
          [
            ['dated', 'This date'],
            ['weekly', 'Every week'],
          ],
          r.day ? 'weekly' : 'dated',
        ),
      );
    b +=
      '<div data-week-field' +
      (!routine && !r.day ? ' hidden' : '') +
      '>' +
      selectField(
        'Weekday',
        'day',
        options(
          weekdays.map((n, i) => [String(i + 1), n]),
          String(r.day || new Date(date + 'T12:00Z').getUTCDay() || 7),
        ),
      ) +
      grid(field('Starts on', 'from', { type: 'date', value: r.from }),
        field('Through', 'to', { type: 'date', value: r.to })) +
      '</div>';
    if (!routine)
      b +=
        '<div data-date-field' +
        (r.day ? ' hidden' : '') +
        '>' +
        field('Date', 'date', { type: 'date', value: r.date || date }) +
        '</div>';
    b +=
      grid(
        field('Start', 'start', { type: 'time', value: r.start, required: true }),
        field('End', 'end', { type: 'time', value: r.end, required: true }),
      ) +
      field('Place', 'place', { value: r.place }) +
      (!routine && r.club ? clubField(s, r.club) : '') +
      textarea('Notes', 'note', r.note);
  }
  return [
    reviewingHoliday ? 'Review school holiday' : entry?.description && collection === 'events'
      ? 'Review event' : entry ? 'Enter details' : title,
    '<form data-form="edit" data-id="' +
      H(id) +
      '" data-collection="' +
      H(collection) +
      '"' + (reviewingHoliday ? ' data-holiday-review' : '') + '>' +
      b +
      save(
        old
          ? 'Save changes'
          : 'Add ' + (collection === 'people' ? 'family member' : linkTypes[collection]?.toLowerCase() || 'item'),
      ) +
      '</form>',
  ];
}
export function changeEntryType(s, u, m, form) {
  const next = form.elements.entryType.value;
  const drafts = m.entryDrafts ||= {};
  const current = editData(s, form, false);
  drafts[form.dataset.collection] = current;
  const values = new FormData(form);
  const shared = m.entryValues ||= {};
  // A holiday has dates but no clock times. Retain the last values for fields
  // the current form cannot express when moving between entry types.
  shared.start = values.get('startTime') ?? values.get('start') ?? values.get('dueTime') ?? shared.start ?? '';
  shared.end = values.get('endTime') ?? values.get('end') ?? shared.end ?? '';
  shared.until = values.get('endDate') ?? values.get('to') ?? shared.until ?? '';
  shared.place = current.place ?? shared.place;
  shared.club = current.club ?? shared.club;
  const date = current.day ? current.from || shared.date : values.get('date') || values.get('from');
  shared.date = date || shared.date || u.date || todayOf(s);
  const weekday = new Date(shared.date + 'T12:00Z').getUTCDay() || 7;
  if (current.day) shared.date = addDays(shared.date, (current.day - weekday + 7) % 7);
  const person = form.elements.person;
  if (!person) shared.people = current.personIds || current.who || [];
  else if (!shared.people || person.value !== person.querySelector('option[selected]')?.value)
    shared.people = [person.value];
  const people = shared.people;
  const title = current.title ?? current.label;
  const note = current.notes ?? current.detail ?? current.note ?? '';
  const at = (day, time) => time ? day + 'T' + time : day;
  const { start, end, place, club } = shared;
  const until = shared.until && shared.until >= shared.date ? shared.until : shared.date;
  const target = drafts[next] ||= {};
  switch (next) {
    case 'events':
      Object.assign(target, {
        title, personIds: people, place, club, notes: note,
        start: at(shared.date, start),
        end: end || until !== shared.date ? at(until, end) : null,
      });
      break;
    case 'todos':
      Object.assign(target, { title, personIds: people, detail: note, due: at(shared.date, start) });
      break;
    case 'breaks':
      Object.assign(target, { label: title, who: people, from: shared.date, to: until, note });
      break;
    case 'timetable':
      Object.assign(target, { label: title, person: people[0] || target.person, date: shared.date, start, end, place, note });
      if (target.day) target.day = current.day || weekday;
      break;
    case 'routine':
      Object.assign(target, { label: title, personIds: people, club, place, note, start, end, day: current.day || weekday });
      break;
  }
  m.value = next;
}
export function editData(s, form, validating = true) {
  const f = new FormData(form),
    v = (k) => String(f.get(k) || '').trim(),
    people = f.getAll('personIds'),
    coll = form.dataset.collection;
  const club = f.has('clubName') ? describedClub(s, v('clubName'), validating) : v('club');
  const time = (d, t) => d + (t ? 'T' + t : '');
  if (coll === 'events') {
    if (validating && v('endTime') && !v('startTime'))
      throw Error('Choose a start time or clear the end time.');
    const end =
      v('endDate') || v('endTime') ? time(v('endDate') || v('date'), v('endTime') || v('startTime')) : null;
    if (validating && end && end < time(v('date'), v('startTime')))
      throw Error('The end must follow the start.');
    return {
      title: v('title'),
      club,
      personIds: people,
      kid: people.length === 1 ? people[0] : 'both',
      start: time(v('date'), v('startTime')),
      end,
      ...(f.has('dailyHours') || s.events?.find(e => e.id === form.dataset.id)?.dailyHours ? {dailyHours:f.has('dailyHours')} : {}),
      meet: v('meet'),
      team: v('team'),
      place: v('place'),
      notes: v('notes'),
      kind: v('kind'),
      status: v('status'),
      optional: f.has('optional'),
      rsvpBy: v('rsvpBy') ? time(v('rsvpBy'), v('rsvpTime')) : null,
      rsvpUrl: v('rsvpUrl'),
      infoUrl: v('infoUrl'),
    };
  }
  if (coll === 'todos')
    return {
      title: v('title'),
      kid: people.length === 1 ? people[0] : 'both',
      personIds: people,
      due: v('date') ? time(v('date'), v('dueTime')) : null,
      detail: v('detail'),
      url: v('url'),
      priority: v('priority'),
    };
  if (coll === 'people') return { name: v('name'), kind: v('kind'),
    ...(v('useProfileColor') === 'true' ? {color:v('color'), useProfileColor:true} : {}),
    ...(f.has('forwardingEmail') ? {forwardingEmail:v('forwardingEmail').toLowerCase() || null} : {}) };
  if (coll === 'breaks') {
    if (validating && (!validDate(v('from')) || !validDate(v('to')) || v('to') < v('from')))
      throw Error('Choose a first and last day. The last day must be on or after the first.');
    if (validating && form.hasAttribute('data-holiday-review') && schoolChildren(s).length && !people.length)
      throw Error('Select the children whose lessons should pause.');
    return { label: v('label'), from: v('from'), to: v('to'), who: people, note: v('note') };
  }
  const common = { label: v('label'), start: v('start'), end: v('end'), place: v('place'), note: v('note') };
  if (validating && (!common.start || !common.end || common.end === common.start))
    throw Error('Choose a start time and a different end time.');
  const series = form.hasAttribute('data-weekly-review');
  const repeating = coll === 'routine' || series || v('frequency') === 'weekly';
  const bounds = repeating ? { from: v('from') || null, to: v('to') || null } : {};
  const day = repeating ? Number(v('day')) : null;
  if (validating && bounds.from && bounds.to &&
      weeklySpan({ ...bounds, day, kind: v('kind'), person: people[0] || v('person') }, s.breaks)?.count === 0)
    throw Error('This range has no occurrences. Check the weekday and dates.');
  if (coll === 'routine')
    return {
      ...common, ...bounds,
      club, day,
      ...(series ? { kind: v('kind') } : {}),
      kid: people.length === 1 ? people[0] : 'both',
      personIds: people,
    };
  if (series && validating && people.length !== 1)
    throw Error('Choose one person for this weekly timetable.');
  return {
    ...common, ...bounds,
    ...(club || f.has('clubName') || f.has('club') ? { club } : {}),
    ...(!validating && series ? { personIds: people } : {}),
    person: series ? people[0] || '' : v('person'),
    kind: v('kind'),
    date: repeating ? null : v('date'),
    day,
  };
}
function inbox(s, group = 'review', drafts = []) {
  const rows = s.inbox || [];
  const groups = [
    ['review', 'Needs review', ['review', 'ready', 'draft', 'pending']],
    ['waiting', 'Processing', ['processing', 'queued']],
    [
      'history',
      'History',
      ['applied', 'ignored', 'dismissed', 'rejected', 'archived', 'auto-applied', 'reviewed'],
    ],
    ['failed', 'Failed', ['failed']],
  ];
  const chosen = groups.find((g) => g[0] === group) || groups[0];
  const byGroup = (g) => rows.filter((r) => g[2].includes(r.status || 'review'));
  const buttons =
    '<div class="filter-scroll inbox-filters">' +
    groups
      .map(
        (g) =>
          '<button class="filter" data-action="inbox-filter" data-id="' +
          g[0] +
          '" aria-pressed="' +
          (g === chosen) +
          '">' +
          g[1] +
          ' ' +
          byGroup(g).length +
          '</button>',
      )
      .join('') +
    '</div>';
  const labels = {
    queued: 'Waiting to be read',
    review: 'Ready for review',
    applied: 'Applied to schedule',
    ignored: 'No schedule items',
    failed: 'Could not read message',
  };
  const body = byGroup(chosen)
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .map((q) =>
      rowButton(
        q.subject || q.title || 'Imported message',
        [labels[q.status] || q.status || 'Review', q.createdAt ? shortDate(q.createdAt) : '']
          .filter(Boolean)
          .join(' · '),
        'review',
        q.id,
      ),
    )
    .join('');
  const saved = drafts.length
    ? section(
        'Saved on this device',
        drafts
          .map((d) => {
            const text = (d.text || '').split('\n').find((line) => line.trim()) || 'Image draft';
            const summary = new Intl.DateTimeFormat(undefined, {
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            }).format(d.created);
            return (
              '<div class="review-item"><strong>' +
              H(text.slice(0, 100)) +
              '</strong><small>' +
              H(summary) +
              (d.fileCount ? ' · ' + d.fileCount + ' image' + (d.fileCount === 1 ? '' : 's') : '') +
              '</small><div class="actions">' +
              btn('Resume', 'draft-resume', { id: d.id }) +
              btn('Discard', 'draft-discard', { id: d.id, cls: 'button danger' }) +
              '</div></div>'
            );
          })
          .join(''),
      )
    : '';
  return [
    'Household inbox',
    (canEdit(s) ? btn('Import a message', 'import', { cls: 'button primary', glyph: 'upload' }) : '') +
      saved +
      buttons +
      (body ||
        empty(chosen[0] === 'review' ? 'Nothing waiting for review' : 'No items in this group', '', 'inbox')),
  ];
}
function reviewFields(collection) {
  if (collection === 'events')
    return [
      ['meet', 'Meet time', 'time'],
      ['end', 'Ends', 'text'],
      ['place', 'Venue', 'text'],
      ['notes', 'Practical notes', 'text'],
      ['rsvpBy', 'Reply deadline', 'text'],
    ];
  if (collection === 'todos')
    return [
      ['detail', 'Details', 'text'],
      ['url', 'Action link', 'url'],
    ];
  if (collection === 'breaks')
    return [
      ['from', 'First date', 'date'],
      ['to', 'Last date', 'date'],
      ['note', 'Notes', 'text'],
    ];
  return [
    ['start', 'Starts', 'time'],
    ['end', 'Ends', 'time'],
    ['place', 'Place', 'text'],
    ['note', 'Notes', 'text'],
    ...(collection === 'timetable' ? [['date', 'One-off date', 'date']] : []),
  ];
}
function reviewEdits(s, r, i) {
  const values = r.fields || r,
    coll = r.collection || 'events';
  const controls = reviewFields(coll)
    .map(([key, title, type]) => field(title, 'review-' + i + '-' + key, { type, value: values[key] }))
    .join('');
  const profiles =
    coll === 'timetable'
      ? selectField(
          'Person',
          'review-' + i + '-person',
          options(
            s.people.map((p) => [p.id, p.name]),
            values.person || values.personId,
          ),
        )
      : '';
  return (
    '<section class="review-edits"><h3>Edit extracted details</h3>' +
    profiles +
    controls +
    '</section>'
  );
}
function displayField(key, value) {
  if (value == null || value === '') return '—';
  if (
    ['start', 'end', 'meet', 'due', 'rsvpBy', 'from', 'to', 'date'].includes(key) &&
    typeof value === 'string'
  )
    return displayDateTime(value);
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}
function reviewView(s, id) {
  const q = (s.inbox || []).find((x) => x.id === id);
  if (!q)
    return [
      'Import review',
      empty('Import is being prepared', 'Open the inbox to see its progress.', 'clock'),
    ];
  const rows = q.candidates || q.items || q.drafts || [];
  const can = canEdit(s) && ['review', 'pending', 'ready', 'draft'].includes(q.status || 'review');
  const rowsHtml = rows
    .map((r, i) => {
      const fields = r.fields || r,
        coll = r.collection || 'events',
        target = (s[coll] || []).find((x) => x.id === r.targetId);
      const lines = Object.entries(fields)
        .filter(([, v]) => v !== null && v !== '' && typeof v !== 'object')
        .map(
          ([k, v]) =>
            '<dt>' +
            H(k) +
            '</dt><dd>' +
            (target && target[k] != null && String(target[k]) !== String(v)
              ? '<del>' + H(displayField(k, target[k])) + '</del> → '
              : '') +
            H(displayField(k, v)) +
            '</dd>',
        )
        .join('');
      const decisions = [
        ['add', 'Add new'],
        ...((s[coll] || []).length ? [['update', 'Update existing']] : []),
        ['skip', 'Skip'],
      ];
      return (
        '<div class="review-item"><small>' +
        H(linkTypes[coll] || 'Item') +
        (r.ambiguous ? ' · Check matching item' : '') +
        '</small><strong>' +
        H(nameOf(fields) || 'Untitled item') +
        '</strong>' +
        (r.warning ? '<p class="review-warning">' + icon('alert') + H(r.warning) + '</p>' : '') +
        '<dl>' +
        lines +
        '</dl>' +
        (can
          ? selectField(
              'Save as',
              'decision-' + i,
              options(decisions, r.suggestedAction || r.action || 'add'),
            ) +
            '<div data-target-for="' +
            i +
            '"' +
            ((r.suggestedAction || r.action) === 'update' ? '' : ' hidden') +
            '>' +
            selectField(
              'Existing item',
              'target-' + i,
              options(
                [
                  ['', 'Choose an item'],
                  ...(s[coll] || []).map((x) => [
                    x.id,
                    nameOf(x) + (x.start ? ' · ' + displayDateTime(x.start) : ''),
                  ]),
                ],
                r.targetId || '',
              ),
            ) +
            '</div>' +
            field('Name or title', 'label-' + i, { value: nameOf(fields) }) +
            (['events', 'todos'].includes(coll)
              ? field(coll === 'events' ? 'Starts' : 'Due', 'when-' + i, {
                  value: fields.start || fields.due || '',
                  attrs: 'placeholder="YYYY-MM-DD or YYYY-MM-DDTHH:MM"',
                })
              : '') +
            reviewEdits(s, r, i)
          : '') +
        '</div>'
      );
    })
    .join('');
  const timetable = rows.length && rows.every((r) => r.collection === 'timetable');
  const keys =
    q.status === 'queued'
      ? 'Waiting for the import service. You can close this sheet.'
      : q.error ||
        q.message ||
        (q.status === 'failed'
          ? 'The import could not be read. You can import the source again.'
          : 'No entries were found.');
  const rosterDates = [...new Set(rows.map((r) => r.fields?.date).filter(Boolean))].sort();
  const datedWork = timetable && rows.every((r) => r.fields?.kind === 'work') && rosterDates.length > 0;
  const replacement =
    can && timetable
      ? '<label class="check-row"><input type="checkbox" name="roster" ' +
        (datedWork ? 'checked' : '') +
        '>' +
        H(
          datedWork
            ? 'Replace this person’s work shifts on ' + rosterDates.map(shortDate).join(', ')
            : 'Import as this person’s timetable',
        ) +
        '</label>' +
        (rows.some((x) => x.fields?.day && !x.fields?.date)
          ? '<label class="check-row"><input type="checkbox" name="replaceWeekly">Also replace this person’s repeating weekly slots</label>'
          : '')
      : '';
  return [
    q.subject || 'Review import',
    '<form data-form="review" data-id="' +
      H(id) +
      '">' +
      (rowsHtml || '<p>' + H(keys) + '</p>') +
      replacement +
      (can && rows.length ? save('Apply reviewed changes') : '') +
      '</form>',
  ];
}
const settingsGroups = {
  family: ['Family & clubs', 'People, team logos and household access', 'users'],
  connections: ['Email & calendars', 'Email imports and calendar sync', 'calendar'],
  files: ['Schedule files', 'Import, export or reset your schedule', 'upload'],
  device: ['App & privacy', 'Notifications, appearance, offline access and help', 'settings'],
};
function settings(s, group) {
  const owner = isOwner(s);
  if (!Object.hasOwn(settingsGroups, group) || (group === 'files' && !owner)) {
    const groups = Object.entries(settingsGroups).filter(([id]) => id !== 'files' || owner);
    const conflicts = s.conflicts || [];
    return ['Settings', '<nav aria-label="Settings categories">' + groups.map(([id, [title, hint, glyph]]) =>
      rowButton(title, hint, 'settings-group', id, glyph)).join('') + '</nav>' +
      (conflicts.length ? rowButton(conflicts.length + ' conflicting changes', 'Choose which edit to keep.', 'conflicts', '', 'alert') : '')];
  }
  const [title] = settingsGroups[group];
  if (group === 'family') {
    const switches = !s.privateFamily && s.spark && s.households?.length > 1 ? section('Switch household',
      s.households.filter(h => h.id !== s.household.id).map(h => rowButton(h.name, h.role, 'select-household', h.id, 'users')).join('')) : '';
    return [title, rowButton('Family members', 'Profiles, colors and invitations', 'people', '', 'users') +
      rowButton('Club directory', s.clubs.length + ' clubs and organisations', 'clubs', '', 'flag') +
      (s.privateFamily ? rowButton('Private household access', s.deviceOnly ? 'Backup, close or delete this family.' :
        s.localFamily ? 'Back up this device or share across phones.' : 'Sharing and access on this device.', 'private-access', '', 'users') : '') +
      section(s.household.name, verificationControls(s) + attrs([['Time zone', s.household.timezone], ['Your role', s.role], ['Account', s.user?.email]])) +
      switches + (!s.privateFamily && s.mode !== 'demo' ? section('Account',
        rowButton('Account and membership', 'Manage your membership or delete your account.', 'account') +
        (s.spark && owner ? rowButton('Copy to a private household', 'Save a copy of the schedule on this device.', 'private-migrate') : '') +
        rowButton('Sign out', '', 'signout')) : '')];
  }
  if (group === 'files') return [title,
    rowButton('Import schedule or logos', 'Add items from a board, calendar, or logo file.', 'schedule-import', '', 'upload') +
    rowButton('Import team fixtures', s.deviceOnly ? 'Choose a saved fixture file.' : 'Use a competition link or a fixture file.', 'fixture-import', '', 'flag') +
    rowButton('Export schedule and logos', 'Save a file to use on another device.', 'schedule-export') +
    rowButton('Compare schedules', 'Check this household against a board export.', 'schedule-compare') +
    (!s.privateFamily ? rowButton('Export household data', 'Download a JSON copy.', 'export') : '') +
    (s.role === 'owner' ? rowButton('Reset schedule', 'Clear calendar items and to-dos while keeping this family.', 'review-schedule-reset', '', 'repeat') : '')];
  if (group === 'connections') {
    const usage = (!s.spark || s.settings?.fundedImports) && s.settings?.usage;
    return [title, (!s.deviceOnly && (canEdit(s) || canUseFamilyGmail(s)) ?
      rowButton(canUseFamilyGmail(s) ? 'Gmail inbox' : 'Email forwarding', forwardingStatus(s), 'forwarding', '', 'mail') : '') +
      (canEdit(s) ? rowButton('Import reader', readerLabel(s), 'import-reader', '', 'note') +
        rowButton('Add from email', 'Paste a message or open an email file.', 'describe', '', 'mail', 'email') : '') +
      googleCalendarLink(s) + (s.spark ? rowButton('Export possible events', 'Download a calendar file.', 'fixtures', '', 'calendar') :
        rowButton('Calendar subscriptions', 'Subscribe from another calendar app.', 'feeds', '', 'calendar')) +
      (usage ? '<p>' + H(usage.count || 0) + ' of ' + H(usage.limit || 40) + ' monthly imports used.</p>' : '')];
  }
  const storage = s.mode === 'demo' ? 'Fictional calendar on this device' :
    s.localFamily ? 'Encrypted on this device' : s.privateFamily ? 'Encrypted sync across family devices' : 'Account-based shared calendar';
  return [title, selectField('Appearance', 'theme', options([['light','Light'],['dark','Dark'],['auto','Match device']],
    globalThis.document?.documentElement.dataset.theme || 'light')) +
    (s.mode === 'firebase' ? rowButton('Schedule updates', 'Recent changes and device notifications.', 'schedule-updates', '', 'bell') : '') +
    rowButton(s.spark ? 'Offline access' : 'Reminders and offline access', offlineStatus(s), 'devices', '', 'bell') +
    (s.spark ? '' : rowButton('Home screen widget', 'Approve or disconnect a widget.', 'widgets', '', 'layers')) +
    rowButton(guideTitle, 'Events, a second phone and email.', 'help-guide', '', 'note') +
    section('Your privacy', attrs([['Calendar storage', storage], ['Import reader', readerLabel(s)],
      ['Edition', s.deviceOnly ? (s.personalAi ? 'Android · on-device calendar with optional AI' : 'Android · fully offline') : '']]) + privacyLink)];
}
function members(s) {
  const owner = isOwner(s);
  const profiles = (s.people || []).map((p) => {
    const kind = ['adult', 'caregiver'].includes(p.kind) ? 'Adult' : 'Child';
    const dot = '<span class="member-dot" aria-hidden="true" style="--swatch:' + personColor(s,p.id) + '"></span>';
    const label = '<span><strong>' + H(p.name) + '</strong><small>' + kind + '</small></span>';
    if (!owner) return '<div class="link-row">' + dot + label + '</div>';
    return '<div class="member-row"><button type="button" class="member-shortcut" data-action="member-color" data-id="' +
      H(p.id) + '" aria-label="Change color for ' + H(p.name) + '" title="Change color">' + dot + '</button>' +
      '<button type="button" class="link-row" data-action="edit" data-value="people" data-id="' +
      H(p.id) + '">' + label + icon('edit') + '</button></div>';
  });
  const list = section(
    'Schedule profiles',
    '<p>Add a profile to put someone on the schedule.' + (s.privateFamily ? '' : ' To give an adult access on their phone, send them an invitation.') + '</p>' +
      (owner ? btn('Add family member', 'person-add', { cls: 'button primary', glyph: 'plus' }) : '') +
      (profiles.join('') || '<p class="hint">Your household has no profiles yet.</p>'),
  );
  if (s.privateFamily) return ['Family members', list + (owner ? rowButton('Private household access',
    s.deviceOnly ? 'Manage this family on this device.' : s.localFamily ? 'Share this schedule across phones.' : 'Share an editor or viewer link.', 'private-access', '', 'users') : '')];
  if (s.mode === 'demo')
    return [
      'Family members',
      list +
        section(
          'Household access',
          '<p>This demo saves profiles on this device. A connected household can also invite adults to share the schedule.</p>' +
            (s.canConnect ? btn('Leave demo to sign in', 'leave-demo') : ''),
        ),
    ];
  const roleNames = { owner: 'Owner', adult: 'Can edit', viewer: 'Can view' };
  const accounts = (s.members || []).map((p) => {
    const uid = p.uid || p.id;
    const description = [p.name && p.email, roleNames[p.role] || p.role, uid === s.user?.uid && 'You'];
    const manage = owner && p.role !== 'owner' ? btn('Manage', 'member', { id: uid, cls: 'button small' }) : '';
    return (
      '<div class="link-row"><span><strong>' +
      H(p.name || p.email || 'Household member') +
      '</strong><small>' + H(description.filter(Boolean).join(' · ')) + '</small></span>' +
      manage + '</div>'
    );
  });
  const invite = owner
    ? rowButton('Invite an adult', 'Share a link for editing or view-only access.', 'invite-adult', '', 'mail')
    : '';
  return [
    'Family members',
    list + section('Household access', invite + accounts.join('')),
  ];
}
function inviteAdult(s) {
  if (!isOwner(s) || s.mode === 'demo') return members(s);
  return [
    'Invite an adult',
    '<p>Create a link for the email address the adult will use to sign in. You can send it by message or email.</p>' +
      '<form data-form="invite">' +
      field('Email address', 'email', { type: 'email', required: true, attrs: 'autocomplete="email"' }) +
      selectField(
        'Access', 'role',
        options([['adult', 'Can edit the schedule'], ['viewer', 'Can view the schedule']], 'adult'),
      ) +
      submit('Create invitation') +
      '</form>',
  ];
}
function forwarding(s, m) {
  const title = 'Email forwarding', cfg = s.settings || {};
  if (canUseFamilyGmail(s)) return gmailForwardingView(s, copyBox, m);
  if (!canEdit(s)) return [title, '<p>A household editor can add events from email.</p>'];
  const paste = btn('Add from email', 'describe', { value: 'email' });
  if (manualEmailOnly(s))
    return [title, '<p><strong>This household has no forwarding address.</strong></p><p>' +
      (s.mode === 'demo' ? 'The demo reads email on this device.' : 'The mail receiving service is not connected to this installation.') +
      ' Use <b>Add from email</b> to paste a whole message or open an email file.</p>' + paste];
  const addr = forwardingAddress(cfg);
  if (!addr && !Object.hasOwn(cfg, 'address') && !Object.hasOwn(cfg, 'forwardingAvailable'))
    return [title, '<p>' + (s.online === false ? 'Connect to check your forwarding address.' : 'Checking your forwarding settings…') + '</p>' +
      btn('Check forwarding status', 'refresh-forwarding', { disabled: s.online === false }) + paste];
  if (!addr) return [title, '<p>Create a private address for messages you want to add to the household schedule.</p>' +
    btn('Create forwarding address', 'alias', { cls: 'button primary', disabled: s.online === false }) + paste];
  if (m.name === 'gmail-forwarding') {
    const verify = cfg.verification?.expiresAt > Date.now() ? cfg.verification : null;
    return ['Set up a Gmail filter',
      section('Add your address', '<p>On a computer, open the Gmail account that receives the notices. Choose <b>Add a forwarding address</b> and paste this address.</p>' +
        copyBox(addr, 'Copy address', 'Your forwarding address') + external('Open Gmail forwarding settings', 'https://mail.google.com/mail/#settings/fwdandpop')) +
      section('Confirm in Gmail', '<p>After Gmail sends a confirmation, check for it here using the same Samdag account.</p>' +
        (verify ? (verify.code ? copyBox(verify.code, 'Copy code', 'Gmail confirmation code') : '') + external('Confirm address with Google', verify.url) : '') +
        btn('Check for confirmation', 'refresh-forwarding', { disabled: s.online === false })) +
      section('Choose a sender', '<form data-form="gmail-filter" data-recipient="' + H(addr) + '">' +
        field('Sender email', 'sender', { type: 'email', value: m.sender || '', required: true, attrs: 'maxlength="254" placeholder="coach@example.com"' }) +
        submit('Download Gmail filter') + '</form><p>After confirming your address in Gmail, open <b>Import filters</b>, choose the downloaded XML, review the sender and click <b>Create filters</b>. Leave forwarding for all mail turned off.</p>' +
        external('Open Gmail filters', 'https://mail.google.com/mail/#settings/filters') +
        '<section class="form-section"><h3>Set up manually or stop forwarding</h3><p>In Gmail search options, enter the sender under <b>From</b>, choose <b>Create filter</b> and select <b>Forward it to</b> with your Samdag address. To stop, delete that filter.</p></section>')];
  }
  let body = section('Your forwarding address', copyBox(addr, 'Copy address', 'Your forwarding address') +
    '<p>Open a message in your mail app, choose <b>Forward</b> and paste this address. Check the household inbox for the result.</p>') +
    rowButton('Set up a Gmail filter', 'Automatically forward future messages from one sender.', 'gmail-forwarding', '', 'mail') +
    btn('Open household inbox', 'inbox');
  if (isOwner(s)) body += '<section class="form-section"><h3>Trusted senders</h3>' +
    '<p>Clear notices from verified, trusted senders can update the schedule automatically. Other messages need review.</p>' +
    (cfg.sources || []).map(x => '<div class="link-row"><span>' + H(x.email) + '</span>' +
      btn(x.trusted ? 'Stop trusting' : 'Trust', 'trust-toggle', { id: x.email, value: x.trusted ? 'false' : 'true', cls: 'button small' }) + '</div>').join('') +
    '<form data-form="trust">' + field('Sender email', 'email', { type: 'email', required: true }) + submit('Trust sender') + '</form></section>';
  body += '<section class="form-section"><h3>Replace this address</h3><p>Update your saved recipient and Gmail filters after replacing it.</p>' +
    btn('Replace forwarding address', 'alias', { value: 'replace', disabled: s.online === false }) + '</section>';
  return [title, body];
}
function copyBox(value, label = 'Copy', fieldLabel = 'Link or address') {
  return (
    '<div class="result"><input class="copy-input" aria-label="' + H(fieldLabel) + '" value="' +
    H(value) +
    '" readonly>' +
    btn(label, 'copy', { value, glyph: 'note' }) +
    '</div>'
  );
}
export function feedTeamOptions(s, club) {
  const teams = new Set();
  for (const profile of s.clubs)
    if ((!club || profile.id === club) && profile.team) teams.add(profile.team);
  for (const event of s.events)
    if (!event.hidden && (!club || event.club === club) && event.team)
      teams.add(event.team);
  return options([['', 'All teams'], ...[...teams].sort().map((team) => [team, team])], '');
}
function feeds(s) {
  const exportPossible = rowButton('Export possible events', '', 'fixtures', '', 'calendar');
  if (s.mode === 'demo')
    return [
      'Calendar subscriptions',
      '<p>Calendar subscriptions are available in a connected household. You can export possible events from this demo.</p>' +
        exportPossible,
    ];
  const cfg = s.settings || {};
  const clubs = new Map(s.clubs.map((club) => [club.id, club.name || club.id]));
  for (const event of s.events)
    if (!event.hidden && event.club && !clubs.has(event.club))
      clubs.set(event.club, event.club);
  const subscriptions = (cfg.feeds || []).map((feed) => {
    let title = 'Family activities', detail = 'Household';
    if (feed.type === 'work') {
      title = 'Work shifts';
      detail = personName(s, feed.personId);
    } else if (feed.type === 'matches') {
      title = feed.name || 'Matches';
      detail = 'Possible, confirmed and cancelled matches';
    } else if (feed.type === 'possible') {
      title = feed.name || 'Possible events';
      detail = 'Includes later confirmations and cancellations';
    }
    return (
      '<div class="link-row"><span><strong>' + H(title) + '</strong><small>' + H(detail) + '</small></span>' +
      btn('Revoke', 'revoke-feed', { id: feed.id, cls: 'button small danger' }) + '</div>'
    );
  });
  let b =
    '<p>Subscribe to a private read-only calendar. Calendar apps choose when to refresh it.</p>' +
    section('Subscriptions', subscriptions.join('') || empty('No active subscriptions', '', 'calendar'));
  b += section(
    'Create a subscription',
    '<form data-form="feed">' +
      selectField(
        'Calendar',
        'type',
        options(
          [
            ['family', 'Family activities'],
            ['work', 'Work shifts'],
            ['possible', 'Possible events'],
            ['matches', 'Club and team matches'],
          ],
          'family',
        ),
      ) +
      '<div data-work-person hidden>' +
      selectField(
        'Whose shifts',
        'personId',
        options(
          s.people.map((p) => [p.id, p.name]),
          '',
        ),
      ) +
      '</div>' +
      '<div data-match-scope hidden>' +
      selectField('Club', 'club', options([['', 'All clubs'], ...clubs], '')) +
      selectField('Team', 'team', feedTeamOptions(s, '')) +
      '<p class="hint">Subscribed events update when they are confirmed, moved or cancelled.</p></div>' +
      submit('Create private link') +
      '</form>',
  );
  return ['Calendar subscriptions', b + exportPossible];
}
function offlineStatus(s) {
  if (s.deviceOnly) return 'Ready to open offline. Your calendar is saved on this device.';
  if (s.offlineLaunch === 'unavailable') return 'Offline setup is incomplete. Reopen Samdag while connected.';
  if (s.offlineLaunch !== 'ready') return 'Preparing Samdag for offline use. Keep it open until it is ready.';
  if (s.localFamily || s.mode === 'demo' || (s.trustedDevice ?? s.settings?.trustedDevice))
    return 'Ready to open offline. Your calendar is saved on this device.';
  return 'Samdag can open offline. Trust this device to save your calendar here.';
}
function devices(s) {
  if (s.localFamily) return ['Offline access',
    '<p role="status">' + H(offlineStatus(s)) + '</p><p>Close Samdag, switch on airplane mode and open the home-screen icon to try it.</p>'];
  const cfg = s.settings || {},
    p = cfg.preferences || cfg,
    trust = s.trustedDevice ?? cfg.trustedDevice,
    active = cfg.deviceEnabled ?? s.deviceEnabled ?? false;
  let b = s.spark ? '' : section(
    'Notifications',
    '<p>Receive reminders on this phone when the browser and device allow them.</p><div class="actions">' +
      btn(active ? 'Disable on this device' : 'Enable on this device', 'device', {
        value: active ? 'false' : 'true',
        glyph: 'bell',
      }) +
      '</div>',
  );
  if (!s.spark) b += section(
    'Reminder preferences',
    '<form data-form="preferences"><label class="check-row"><input type="checkbox" name="enabled" ' +
      (p.reminders !== false && p.enabled !== false ? 'checked' : '') +
      '>Family reminders</label><label class="check-row"><input type="checkbox" name="workReminders" ' +
      (p.workReminders ? 'checked' : '') +
      '>Work reminders</label>' +
      selectField(
        'Work profile',
        'workPersonId',
        options(
          [
            ['', 'Any work shift'],
            ...s.people.filter((x) => ['adult', 'caregiver'].includes(x.kind)).map((x) => [x.id, x.name]),
          ],
          p.workPersonId || '',
        ),
      ) +
      grid(
        field('Quiet hours start', 'quietStart', { type: 'time', value: p.quietStart }),
        field('Quiet hours end', 'quietEnd', { type: 'time', value: p.quietEnd }),
      ) +
      submit('Save preferences') +
      '</form>',
  );
  b += section(
    'Offline access',
    '<p role="status">' + H(offlineStatus(s)) + '</p><p>Enable this only on a device you control.</p><div class="actions">' +
      btn(trust ? 'Remove saved household data' : 'Trust this device', 'trusted-device', {
        value: trust ? 'false' : 'true',
      }) +
      '</div>',
  );
  return [s.spark ? 'Offline access' : 'Reminders and offline access', b];
}
function widgets(s, code = '') {
  return [
    'Android widget',
    section(
      'Pair a widget',
      '<p>Add the Samdag widget on your Android home screen. Enter the code it shows to give that widget read-only schedule access.</p><form data-form="widget">' +
        field('Pairing code', 'code', {
          value: code,
          required: true,
          attrs: 'autocomplete="off" maxlength="24"',
        }) +
        submit('Approve pairing') +
        '</form>',
    ) +
      section(
        'Paired widgets',
        (s.settings?.widgets || [])
          .map(
            (x) =>
              '<div class="link-row"><span><strong>' +
              H(x.name || x.label || 'Android widget') +
              '</strong><small>' +
              H(x.createdAt?.slice(0, 10) || '') +
              '</small></span>' +
              btn('Revoke', 'revoke-widget', { id: x.id, cls: 'button small danger' }) +
              '</div>',
          )
          .join('') || empty('No paired widgets', '', 'layers'),
      ),
  ];
}
function conflictView(s) {
  const items = (s.conflicts || []).map((x) => {
    const { fields, base, current } = reviewedEdit(x);
    const record = s[x.collection]?.find((r) => r.id === x.recordId);
    const values = Object.entries(fields)
      .map(([field, mine]) => {
        return (
          '<div><dt>' +
          H(field) +
          '</dt><dd><del>' +
          H(displayField(field, base[field])) +
          '</del> → ' +
          H(displayField(field, mine)) +
          '</dd></div>'
        );
      })
      .join('');
    return (
      '<div class="review-item"><strong>' +
      H(nameOf(current) || nameOf(record) || x.title || 'Shared edit') +
      '</strong><p class="hint">Latest saved value → your edit</p><dl class="conflict-fields">' +
      values +
      '</dl><div class="actions">' +
      btn('Keep latest', 'resolve', { id: x.id, value: 'false' }) +
      btn('Apply my edit', 'resolve', { id: x.id, value: 'true' }) +
      '</div></div>'
    );
  });
  return [
    'Review conflicting changes',
    items.join('') || empty('No conflicts', 'Your saved edits are up to date.', 'check'),
  ];
}
export function modalContent(s, u, m) {
  if (m.name.startsWith('fixture-import')) return fixtureImportView(s, m);
  if (m.name.startsWith('private-')) return privatePanel(s, m, copyBox);
  if (s.privateFamily && ['account', 'member', 'invite', 'invite-adult', 'devices', 'confirm-deletion', 'verify-deletion'].includes(m.name))
    return privateAccess(s);
  switch (m.name) {
    case 'school-notice':
      return ['Review school notice','<form data-form="school-notice"><h3>' + H(m.title) + '</h3>' +
        attrs([['Household',s.household.name],['Starts',displayDateTime(m.start)],['Notes',m.notes]]) +
        selectField('Student','student',options([['','Choose a student'],...s.people.filter(p => p.kind !== 'adult').map(p => [p.id,p.name])],m.student)) +
        '<p class="hint">Samdag checks this date for an existing event before saving.</p>' + save('Open or add to calendar') + '</form>'];
    case 'fixtures':
      return possibleEventPicker(s, m);
    case 'event':
      return eventDetail(s, m.id, m.value);
    case 'task':
      return taskDetail(s, m.id, u.person);
    case 'edit':
      return editor(s, u, m.value, m.id);
    case 'calendar-entry':
      return editor(s, u, m.value || 'events', '', m);
    case 'add':
      return [
        'Add to calendar',
        '<div class="entry-methods">' +
          btn('Describe an event', 'describe', { cls: 'entry-method', glyph: 'note' }) +
          btn('Enter details', 'calendar-entry', { cls: 'entry-method', glyph: 'edit' }) +
          btn('Import an image', 'import', { cls: 'entry-method', glyph: 'upload' }) +
        '</div>',
      ];
    case 'describe':
      return m.value === 'email' ? emailEntry(s, m) : describeEvent(s, m);
    case 'import-reader': return readerOptionsView(s, m);
    case 'daily-hours': {
      const e = m.original;
      if (!e || !canEdit(s) || m.household !== s.household?.id || m.user !== s.user?.uid || !hasDailyTimeRange(e.start,e.end))
        return ['Daily hours','<p>Open the event in a household you can edit.</p>'];
      return ['Daily hours','<form data-form="daily-hours"><h3>' + H(e.title) + '</h3>' +
        attrs([['Dates',shortDate(e.start) + ' – ' + shortDate(e.end)],['Each day',displayTime(e.start) + '–' + displayTime(e.end)]]) +
        (e.rsvpBy && !e.registrationOpens ? '<label class="check-row"><input type="checkbox" name="opens">Change “Reply by ' +
          H(displayDateTime(e.rsvpBy)) + '” to “Registration opens”</label>' : '') + submit('Save daily hours') + '</form>'];
    }
    case 'event-people':
      if (!m.original || !canEdit(s) || m.household !== s.household?.id || m.user !== s.user?.uid)
        return ['Change people', '<p>Open the event in a household you can edit.</p>'];
      return ['Change people', '<form data-form="event-people"><h3>' + H(m.original.title) + '</h3>' +
        personCheckboxes(s,persons(m.original)) + submit('Save people') + '</form>'];
    case 'series-endings': return seriesEndingsView(s,m);
    case 'mail-change': return mailChangeView(s,m);
    case 'ai-review': return aiReviewView(s, m);
    case 'email-review':
      return emailReviewView(s, m);
    case 'email-copies': return emailCopiesView(s, m.id, m.value);
    case 'forwarded-mail':
      return forwardedMailView(s, m);
    case 'import':
      return imageImportView(s, u, m);
    case 'inbox':
      return inbox(s, m.value, m.localDrafts);
    case 'review':
      return reviewView(s, m.id);
    case 'settings': return settings(s);
    case 'settings-group': return settings(s, m.id);
    case 'schedule-reset': {
      if (!m.review || s.role !== 'owner' || m.review.household !== s.household?.id)
        return ['Reset schedule', '<p>Open the schedule reset from the owner’s Settings.</p>'];
      const groups = [['events','Events and exceptions'], ['routine','Weekly activities'], ['timetable','School and work slots'],
        ['breaks','School breaks'], ['todos','To-dos']];
      const counts = groups.map(([key, title]) => [title, m.review.targets.filter(item => item.collection === key).length]);
      if (!m.review.targets.length) return ['Reset schedule', '<p>The schedule for <strong>' + H(s.household.name) +
        '</strong> is already empty.</p>' + btn('Go back', 'back')];
      return ['Reset schedule?', '<p>These items will be removed from <strong>' + H(s.household.name) + '</strong>.</p>' +
        attrs(counts) + '<p>You keep your family members, access, clubs, logos and settings. Items added or changed after this review are kept.</p>' +
        (s.mode === 'firebase' && !s.spark ? '<p>Inbox messages and pending imports stay available. New imports can add events again.</p>' : '') +
        (s.googleCalendarAvailable ? '<p>If you plan to import a replacement, stop Google Calendar sync on each device that publishes this schedule. You can restart it after the import.</p>' : '') +
        '<p>This reset cannot be undone. You can export your schedule before continuing.</p>' +
        '<div class="actions">' + btn('Go back', 'back') + btn('Export schedule and logos', 'schedule-export') +
        btn('Reset schedule', 'apply-schedule-reset', { cls: 'button danger' }) + '</div>'];
    }
    case 'help-guide':
      return helpGuide(s, m);
    case 'schedule-import':
    case 'schedule-compare':
    case 'comparison-result':
    case 'review-schedule-import':
    case 'import-complete':
      return householdImportView(s, m);
    case 'clubs':
      return clubDirectory(s);
    case 'club-edit':
      return clubEdit(s, m.id);
    case 'symbol-library':
      return symbolLibrary(s, m);
    case 'symbol-detail':
      return symbolDetail(s, m);
    case 'symbol-import':
    case 'symbol-upload':
      return symbolForm(s, m);
    case 'club': {
      const c = s.clubs.find((x) => x.id === m.id);
      if (!c) return ['Club', empty('Club unavailable')];
      return clubDetail(
        s,
        c,
        attrs([
          ['Reply via', c.system],
          ['Contact', c.contact],
          ['Fees', c.fees],
          ['Notes', c.notes],
        ]),
      );
    }
    case 'people':
      return members(s);
    case 'member-color': {
      const person = s.people.find(p => p.id === m.id);
      if (!person || !isOwner(s)) return members(s);
      return ['Color for ' + person.name, '<form data-form="member-color" data-collection="people">' +
        memberColorPicker(s.people,person,true) + '<button class="button primary" type="submit" data-save-color hidden>Save custom color</button></form>'];
    }
    case 'invite-adult':
      return inviteAdult(s);
    case 'member': {
      const member = (s.members || []).find((x) => (x.uid || x.id) === m.id);
      if (!isOwner(s) || !member || member.role === 'owner') return members(s);
      return [
        member.name || member.email || 'Caregiver',
        attrs([
          ['Email', member.email],
          ['Current access', member.role],
        ]) +
          '<div class="actions">' +
          btn(member.role === 'viewer' ? 'Allow edits' : 'Set read-only access', 'member-role', {
            id: m.id,
            value: member.role === 'viewer' ? 'adult' : 'viewer',
          }) +
          btn('Transfer ownership', 'member-role', { id: m.id, value: 'owner' }) +
          btn('Remove access', 'remove-member', { id: m.id, cls: 'button danger' }) +
          '</div>',
      ];
    }
    case 'devices':
      return devices(s);
    case 'google-calendar':
      return calendarConnectionView(s);
    case 'schedule-updates':
      return scheduleUpdatesView(s);
    case 'forwarding':
    case 'gmail-forwarding':
      return forwarding(s, m);
    case 'widgets':
      return widgets(s, m.id);
    case 'feeds':
      return feeds(s);
    case 'conflicts':
      return conflictView(s);
    case 'confirm-deletion':
      return [
        'Delete your account?',
        '<p>This permanently deletes the Samdag account for <strong>' + H(s.user?.email) +
        '</strong> and signs you out. Any household where you are the only member, including its schedule, will also be deleted. Other households keep their schedules.</p>' +
        (s.pending?.length || s.conflicts?.length ? '<p>Unsynced edits on this device will be discarded.</p>' : '') +
        '<div class="actions">' + btn('Cancel', 'back') +
        btn('Delete account', 'confirm-account-deletion', { id: m.id, cls: 'button danger' }) + '</div>',
      ];
    case 'verify-deletion': {
      const providers = (s.user?.providerData || []).map(p => p.providerId);
      return [
        'Confirm your identity',
        '<p>Sign in again as <strong>' + H(s.user?.email) + '</strong> to continue with account deletion.</p>' +
        (providers.includes('google.com') ? btn('Verify with Google', 'verify-deletion-google', { id: m.id }) : '') +
        (providers.includes('password') ? '<form data-form="verify-deletion">' +
          field('Password', 'password', { type: 'password', required: true, attrs: 'autocomplete="current-password"' }) +
          submit('Verify password') + '</form>' : '') + btn('Cancel', 'back', { cls: 'text-button' }),
      ];
    }
    case 'account':
      return [
        'Account and membership',
        attrs([
          ['Account', s.user?.email],
          ['Household', s.household?.name],
          ['Role', s.role],
        ]) +
          section(
            'Membership',
            '<div class="actions">' +
              (s.spark && (!s.household || isOwner(s)) ? '' : btn('Leave household', 'leave-household', { cls: 'button danger' })) +
              btn('Delete my account', 'delete-account', { cls: 'button danger' }) +
              '</div>',
          ),
      ];
    case 'calendar-settings': {
      const scopes = u.calendarScopes || [];
      const prefs = normalizeCalendarPreferences(u.calendarPreferences);
      const choices = Object.entries({ all: 'All', ...calendarCategories }).map(([id, name]) =>
        '<button type="button" data-action="calendar-scope" data-id="' + id + '" aria-pressed="' +
        (id === 'all' ? scopes.length === 0 : scopes.includes(id)) + '"><span>' + H(name) + '</span></button>',
      ).join('');
      const layout = selectField('Week starts on', 'weekStartsOn',
        options([['monday', 'Monday'], ['sunday', 'Sunday']], prefs.weekStartsOn)) +
        selectField('Timeline hours', 'timelineHours',
          options([['fit', 'Fit schedule'], ['full', 'Full day']], prefs.timelineHours)) +
        schoolScheduleChoice(prefs.schoolSchedule);
      const visibility = [
        ['showPossible', 'Show possible events'], ['showCancelled', 'Show cancelled or skipped events'],
      ].map(([key, label]) => '<label class="calendar-check">' + label +
        '<input type="checkbox" name="' + key + '"' + (prefs[key] ? ' checked' : '') + '></label>').join('');
      return [
        'Calendar settings',
        section('Layout', '<div class="calendar-layout">' + layout + '</div>') +
        section(
          'Show on calendar',
          '<div class="calendar-scopes" role="group" aria-label="Calendar categories">' + choices + '</div>' + visibility,
        ) + googleCalendarLink(s) + (s.spark ? rowButton('Export possible events', '', 'fixtures') : rowButton('Calendar subscriptions', '', 'feeds')) +
        calendarLegend(s),
      ];
    }
    case 'holidays':
      return [
        'School holidays',
        (s.breaks || [])
          .map((r) =>
            rowButton(
              r.label,
              shortDate(r.from) + ' – ' + shortDate(r.to || r.from),
              canEdit(s) ? 'edit' : 'event',
              canEdit(s) ? r.id : 'b:' + r.id + ':' + r.from,
              'calendar',
              canEdit(s) ? 'breaks' : r.from,
            ),
          )
          .join('') || empty('No school holidays recorded'),
      ];
    case 'result':
      return [
        m.title,
        (m.message ? '<p>' + H(m.message) + '</p>' : '') +
          (m.shareInvite && navigator.share
            ? btn('Share invitation', 'share-invite', { value: m.result, cls: 'button primary' })
            : '') +
          (m.result ? copyBox(m.result) : ''),
      ];
    case 'confirm':
      return [
        m.title,
        '<p>' +
          H(m.message) +
          '</p><div class="actions">' +
          btn('Go back', 'back') +
          btn(m.label, 'confirm-now', { cls: 'button danger' }) +
          '</div>',
      ];
    case 'invite':
      return [
        'Household invitation',
        '<p>Accept this invitation using the account it was sent to.</p>' + invitationControls(s, m.id),
      ];
    case 'unavailable':
      return [
        'Link unavailable',
        empty('This link cannot be opened', m.message || 'Sign in to the household that shared it.', 'alert'),
      ];
    case 'auth':
      return [
        'Sign in',
        '<form data-form="email-auth">' + googleSignInButton +
          field('Email', 'email', { type: 'email', required: true }) +
          field('Password', 'password', {
            type: 'password',
            required: true,
            attrs: 'minlength="6" autocomplete="current-password"',
          }) +
          selectField(
            'Account',
            'mode',
            options(
              [
                ['signin', 'Sign in'],
                ['create', 'Create account'],
              ],
              'signin',
            ),
          ) +
          submit('Continue') +
          '</form>',
      ];
    default:
      return ['Samdag', empty('Unavailable')];
  }
}
export async function submitFlow({ store, s, u, m, open, back, close, notify }, form, submitter) {
  if (form.dataset.form.startsWith('fixture-import-'))
    return submitFixtureImport({ store, s, m, open, notify }, form, submitter);
  const type = form.dataset.form,
    f = new FormData(form),
    v = (k) => String(f.get(k) || '').trim(),
    act = (n, p) => store.action(n, p);
  if (type === 'school-notice') {
    const student = v('student');
    const id = await saveSchoolNotice(store,s,m,student);
    if (m.household === s.household?.id && m.user === s.user?.uid) {
      if (u.calendarScopes?.length && !u.calendarScopes.includes('school'))
        u.calendarScopes = normalizeCalendarScopes([...u.calendarScopes,'school']);
      if (u.person !== 'all') u.person = student;
      u.date = m.start.slice(0,10); u.period = 'day'; u.view = 'calendar';
      open({name:'event',id,value:u.date},true);
    }
    return;
  }
  if (type === 'member-color') {
    if (!m.original || !isOwner(s)) return;
    const color = submitter?.name === 'preset' ? submitter.value : v('color');
    await store.patch('people',m.id,{color,useProfileColor:true},
      {color:m.original.color ?? null,useProfileColor:m.original.useProfileColor ?? null});
    back();
    return;
  }
  if (type === 'google-calendar') {
    const includeWork = f.has('includeWork');
    if (includeWork && !v('work')) throw Error('Choose a Google calendar for the work shifts.');
    await store.startGoogleCalendar({family:v('family'),reminders:v('reminders'),work:includeWork ? v('work') : '',person:includeWork ? v('person') : ''});
    return;
  }
  if (type === 'connect-family-mail') {
    await store.setupGmailForwarding(v('gmailTag'));
    return;
  }
  if (type === 'gmail-source') {
    await store.updateGmailSource(v('sender'));
    return;
  }
  if (type === 'gmail-filter') {
    const cfg = s.settings || {};
    const familyGmail = canUseFamilyGmail(s) && (m.name === 'gmail-forwarding' || (m.name === 'forwarding' && !isOwner(s)));
    const direct = m.name === 'gmail-forwarding' && canEdit(s) && s.mode === 'firebase' && !s.spark && cfg.forwardingAvailable !== false;
    const recipient = familyGmail ? familyMailAddress(s) : forwardingAddress(cfg);
    if ((!familyGmail && !direct) || !recipient || form.dataset.recipient !== recipient)
      throw Error('Open Email forwarding to check your receiving address.');
    const xml = gmailFilterXml(v('sender'), recipient);
    if (await saveFile(new Blob([xml], { type: 'application/xml' }), 'samdag-gmail-filter.xml'))
      notify('Filter file ready to import in Gmail.');
    return;
  }
  if (type === 'reader-settings') {
    const model = v('modelChoice') === 'custom' ? v('customModel') : v('modelChoice');
    await store.saveReader(v('reader'), v('apiKey'), f.has('automatic'), model, f.has('rememberKey'));
    form.reset();
    if (form.hasAttribute('data-setup-gmail') && f.has('automatic') && isOwner(s))
      open({ name: 'forwarding' }, true);
    else back();
    notify(f.has('rememberKey') ? 'API key remembered on this device.' : 'Import reader updated.');
    return;
  }
  if (type === 'daily-hours') {
    const e = m.original;
    if (!e || !canEdit(s) || m.household !== s.household?.id || m.user !== s.user?.uid) throw Error('Open the event again.');
    const current = s.events.find(row => row.id === e.id && !row.hidden);
    if (!current || current.start !== e.start || current.end !== e.end) throw Error('The dates have changed. Reopen the event to check its hours.');
    const fields = {dailyHours:true,start:e.start,end:e.end}, base = {dailyHours:e.dailyHours ?? null,start:e.start,end:e.end};
    if (f.has('opens') && e.rsvpBy && !e.registrationOpens) {
      Object.assign(fields,{registrationOpens:e.rsvpBy,rsvpBy:null});
      Object.assign(base,{registrationOpens:null,rsvpBy:e.rsvpBy});
    }
    await store.patch('events',e.id,fields,base);
    if (m.household === s.household?.id && m.user === s.user?.uid) back();
    return;
  }
  if (type === 'event-people') {
    if (!m.original || !canEdit(s) || m.household !== s.household?.id || m.user !== s.user?.uid ||
        !s.events.some(e => e.id === m.id && !e.hidden)) throw Error('Open the event again in its household.');
    const personIds = f.getAll('personIds');
    if (!personIds.every(id => s.people.some(p => p.id === id))) throw Error('The family profiles changed. Open the event again.');
    await store.patch('events',m.id,{personIds},{personIds:m.original.personIds ?? null});
    if (m.household === s.household?.id && m.user === s.user?.uid) back();
    return;
  }
  if (type === 'series-endings') return saveSeriesEndings({s,m,store,close,notify},f);
  if (['description','email-message','import'].includes(type) && readerFor(s).mode === 'hosted' &&
      form.dataset.fundedProvider !== readerFor(s).provider && submitter?.name !== 'manualImage')
    throw Error('The household reader changed. Reopen this import to review the provider before sending.');
  if (type === 'description' && asksToEndSeries(v('description'))) {
    const reader = readerFor(s);
    if (reader.needsKey) return open({name:'import-reader'});
    if (reader.mode === 'personal' && s.online === false) throw Error('Reconnect to use the AI reader. Your description is still here.');
    const review = await reviewSeriesEndings(s,v('description'),reader);
    if (s.household?.id === review.household && s.user?.uid === review.user && canEdit(s) &&
        (reader.mode === 'personal' ? reader === readerFor(s) : reader.mode === readerFor(s).mode && reader.provider === readerFor(s).provider)) open(review);
    return;
  }
  if (type === 'mail-change') return saveMailChange({s,m,store,open,notify}, f);
  if (type === 'ai-selection') return saveAiReview({s,m,store,close,notify}, f);
  if (readerFor(s).mode !== 'rules') {
    if (type === 'email-message' || type === 'description')
      return readWithAi({s,store,m,open}, {text:v('description')});
    if (type === 'import') return submitImageImport({store,s,u,m,open,notify}, form, submitter);
  }
  if (type === 'email-message') return openEmailReview(s, m, v('description'), open);
  if (type === 'email-selection') return saveEmailSelection({ s, m, u, store, form, open, close, notify });
  if (type === 'description' || (type === 'import' && canFillImport(s, m, v('text')))) {
    const text = v(type === 'description' ? 'description' : 'text');
    if (looksLikeEmail(text)) return openEmailReview(s, m, text, open);
    reviewDescription(s, u, m, text, open, v('personId') || m.draft?.personId || u.person);
    return;
  }
  if (type === 'fixtures') {
    if (await exportPossibleEvents(s, m, form)) notify('Possible events calendar ready.');
    return;
  }
  if (['preview-schedule-import','apply-schedule-import','compare-schedule'].includes(type))
    return submitHouseholdImport({ store, s, m, open }, form);
  if (type.startsWith('symbol-') || type === 'club-edit')
    return symbolSubmit({ s, store, m, open, notify }, form);
  if (type === 'private-open') {
    await store.openPrivateFamily(v('link'));
    close();
    return;
  }
  if (type === 'household' || type === 'private-create') {
    const people = ['children', 'adults'].flatMap((k) =>
      v(k)
        .split(',')
        .map((n) => n.trim())
        .filter(Boolean)
        .map((name) => ({ name, kind: k === 'children' ? 'child' : 'adult' })),
    );
    if (type === 'private-create') {
      const localOnly = s.deviceOnly || v('storage') !== 'shared';
      await store.createPrivateFamily(v('name'), v('timezone'), people, { localOnly });
      if (localOnly) close();
      else open({ name: 'private-recovery' }, true);
    } else await store.createHousehold(v('name'), v('timezone'), people);
    return;
  }
  if (type === 'email-auth') {
    await store.signIn(v('email'), String(f.get('password')), v('mode') === 'create');
    close();
    return;
  }
  if (type === 'verify-deletion') {
    await store.verifyDeletion(m.id, 'password', String(f.get('password')));
    open({ name: 'confirm-deletion', id: m.id }, true);
    return;
  }
  if (type === 'connect-google') {
    await store.connectGoogle(String(f.get('password')));
    notify('Google is connected.');
    return;
  }
  if (type === 'edit') {
    const collection = form.dataset.collection,
      id = form.dataset.id,
      fields = editData(s, form);
    const sameHoliday = !id && collection === 'breaks' && m.description && (s.breaks || []).find(row => {
      const who = row.who || row.personIds || [];
      return row.from === fields.from && row.to === fields.to && (row.note || '') === fields.note &&
        row.label?.trim().toLowerCase() === fields.label.toLowerCase() &&
        who.length === fields.who.length && who.every(person => fields.who.includes(person));
    });
    let recordId = id || sameHoliday?.id;
    if (id) {
      const changed = {},
        base = {};
      for (const [key, value] of Object.entries(fields)) {
        const initial = m.formStart?.[key];
        const normalize = (x) => (x == null || x === '' ? null : Array.isArray(x) ? [...x].sort() : x);
        if (JSON.stringify(normalize(value)) === JSON.stringify(normalize(initial))) continue;
        changed[key] = value;
        base[key] = m.original?.[key] ?? null;
      }
      if (collection === 'events' && Object.hasOwn(changed, 'status')) {
        changed.statusByHand = true;
        base.statusByHand = m.original?.statusByHand ?? null;
      }
      if (Object.keys(changed).length) await store.patch(collection, id, changed, base);
    } else if (!recordId) {
      const result = await store.add(collection, fields, m.sourceImages, m.shareId);
      recordId = result.id;
    } else if (m.shareId) {
      await store.removeDraft(m.shareId);
    }
    if (['events', 'routine', 'timetable', 'breaks'].includes(collection)) {
      const category = calendarCategory({ ...fields, collection }, new Map(s.clubs.map((club) => [club.id, club])));
      if (u.calendarScopes?.length && !u.calendarScopes.includes(category))
        u.calendarScopes = normalizeCalendarScopes([...u.calendarScopes, category]);
      const targets = fields.who || fields.personIds || (fields.person ? [fields.person] : []);
      if (u.person !== 'all' && targets.length && !targets.includes(u.person)) u.person = targets[0];
      u.view = 'calendar';
      if (fields.day && fields.from) u.date = weeklySpan(fields, s.breaks)?.first || fields.from;
      else if (fields.date || fields.from) u.date = fields.date || fields.from;
      else if (fields.day) {
        const anchor = u.date || todayOf(s);
        const weekday = new Date(anchor + 'T12:00Z').getUTCDay() || 7;
        u.date = addDays(anchor, (fields.day - weekday + 7) % 7);
      }
    }
    if (collection === 'events') {
      u.date = fields.start.slice(0, 10);
      u.view = 'calendar';
      u.period = 'day';
      const event = { name: 'event', id: recordId, value: u.date };
      if (m.description) m.savedEvent = event;
      open(event, true);
    } else if (collection === 'breaks' && (m.description || id)) {
      u.period = 'day';
      const event = { name: 'event', id: 'b:' + recordId + ':' + fields.from, value: fields.from };
      if (m.description) m.savedEvent = event;
      open(event, true);
    } else if (m.series) {
      u.period = 'day';
      const prefix = collection === 'timetable' ? 's:' : 'r:';
      m.savedEvent = { name: 'event', id: prefix + recordId + ':' + u.date, value: u.date };
      open(m.savedEvent, true);
    } else if (collection === 'people') {
      back();
      notify(id ? 'Profile updated.' : fields.name + ' added to the family schedule.');
      return;
    } else if (collection === 'todos') open({ name: 'task', id: recordId }, true);
    else close();
    notify(sameHoliday ? 'This school holiday is already on the calendar.' : 'Saved to the schedule.');
    return;
  }
  if (type === 'import') return submitImageImport({ store, s, u, m, open, notify }, form, submitter);
  if (type === 'review') {
    const q = s.inbox.find((x) => x.id === form.dataset.id),
      rows = q.candidates || q.items || q.drafts || [];
    const decisions = rows.map((r, i) => {
      const action = v('decision-' + i),
        targetId = v('target-' + i),
        fields = { ...r.fields };
      const label = v('label-' + i);
      if (label)
        fields['title' in fields || ['events', 'todos'].includes(r.collection) ? 'title' : 'label'] = label;
      const whenKey = r.collection === 'events' ? 'start' : r.collection === 'todos' ? 'due' : null;
      if (whenKey && f.has('when-' + i) && v('when-' + i)) fields[whenKey] = v('when-' + i);
      for (const [key] of reviewFields(r.collection || 'events')) {
        const keyName = 'review-' + i + '-' + key;
        if (f.has(keyName) && v(keyName) !== String(fields[key] ?? '')) fields[key] = v(keyName);
      }
      if (r.collection === 'timetable' && v('review-' + i + '-person'))
        fields.person = v('review-' + i + '-person');
      if (action === 'update' && !targetId) throw Error('Choose an existing item for each update.');
      return {
        index: i,
        action,
        ...(action === 'update' ? { targetId } : {}),
        ...(action !== 'skip' ? { fields } : {}),
      };
    });
    let timetableReplacement;
    if (f.has('replaceWeekly') && !f.has('roster'))
      throw Error('Select the timetable replacement option to replace repeating slots.');
    if (f.has('roster')) {
      const selected = decisions.filter((x) => x.action !== 'skip').map((x) => x.fields);
      const personId = selected[0]?.person || selected[0]?.personIds?.[0],
        kind = selected[0]?.kind;
      if (
        !personId ||
        !kind ||
        selected.some((x) => (x.person || x.personIds?.[0]) !== personId || x.kind !== kind)
      )
        throw Error('Select slots for one person and timetable type.');
      if (f.has('replaceWeekly') && !selected.some((x) => x.day && !x.date))
        throw Error('Select at least one repeating slot to replace weekly entries.');
      timetableReplacement = { personId, kind, replaceWeekly: f.has('replaceWeekly') };
    }
    await act('review', { id: q.id, decisions, ...(timetableReplacement ? { timetableReplacement } : {}) });
    open({ name: 'inbox' });
    notify('Review saved.');
    return;
  }
  if (type === 'invite') {
    const r = await act('invite', { email: v('email'), role: v('role') });
    open({
      name: 'result',
      title: 'Invitation ready',
      message: 'Send this link to ' + v('email') + '. They have seven days to sign in with that address and accept.',
      result: r.url,
      shareInvite: true,
    });
    return;
  }
  if (type === 'trust') {
    await act('trustSource', { email: v('email'), trusted: true });
    open({ name: 'forwarding' });
    notify('Sender preference saved.');
    return;
  }
  if (type === 'widget') {
    await act('approveWidget', { code: v('code') });
    close();
    notify('Widget paired.');
    return;
  }
  if (type === 'preferences') {
    if (Boolean(v('quietStart')) !== Boolean(v('quietEnd')))
      throw Error('Choose both a start and end for quiet hours.');
    await act('preferences', {
      enabled: f.has('enabled'),
      reminders: f.has('enabled'),
      workReminders: f.has('workReminders'),
      workPersonId: v('workPersonId') || null,
      quietStart: v('quietStart'),
      quietEnd: v('quietEnd'),
    });
    notify('Preferences saved.');
    return;
  }
  if (type === 'feed') {
    const r = await act('feed', {
      type: v('type'),
      ...(v('type') === 'work' ? { personId: v('personId') } : {}),
      ...(['possible', 'matches'].includes(v('type')) ? { club: v('club'), team: v('team') } : {}),
    });
    open({
      name: 'result',
      title: 'Calendar link',
      message: 'Add this private link as a subscription in your calendar app.',
      result: r.url,
    });
    return;
  }
}
