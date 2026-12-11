import { eventStates, stateChips } from './event-states.js';
import { taskHistoryFor } from '../shared/task-status.js';
import { cardContext, countdown, isFeaturedActivity, overviewActivities, overviewHints } from './overview-card.js';
import { memberCardColor } from './member-colors.js';
import { privateWelcome } from './private-ui.js';
import { activityBadge, opponents } from './club-symbols.js';
import { timePlanner, calendarCategories, calendarCategory, normalizeCalendarPreferences, personColor, schoolScheduleView } from './calendar.js';
import { agenda, dayKey, addDays, wallKey, nextUpcomingCommitment, possibleEvent } from '../shared/schedule.js';
import {
  H,
  icon,
  mark,
  btn,
  navs,
  dateLabel,
  shortDate,
  hm,
  displayTime,
  displayDateTime,
  heroClock,
  otherZone,
  privacyLink,
  googleSignInButton,
  colorStyle,
  atLocal,
  who,
  chips,
  ids,
  itemKey,
  personName,
  external,
  mapLink,
  empty,
  rowButton,
  canEdit,
  isOwner,
} from './ui.js';

export const todayOf = (s) => dayKey(s.now || new Date(), s.household?.timezone || 'Europe/Stockholm');
export function entries(s, from, to, person = 'all') {
  // Read the preceding weekday for shifts/practices that run past midnight.
  // Keep the source occurrence intact while clipping its display to each visible date.
  const result = [];
  for (const row of agenda(s, addDays(from, -1), to, person)) {
    const first = row.date > from ? row.date : from;
    for (let d = first; d <= to; d = addDays(d, 1)) {
      if (row.end <= (row.allDay ? d : d + 'T00:00') && d !== row.date) break;
      result.push(d === row.date ? row : { ...row, date: d, occurrenceDate: row.date, continuation: true });
    }
  }
  return result.sort((a, b) => a.date.localeCompare(b.date) || a.practical.localeCompare(b.practical));
}
export function changeLabel(r) {
  if (r.changeNote) return r.changeNote.replace(/\b(?:[01]\d|2[0-3]):[0-5]\d\b/g, displayTime);
  const change = r.lastChange || r.changes?.at?.(-1);
  if (!change?.before) return '';
  for (const [key, label] of [
    ['meet', 'Meeting'],
    ['start', 'Start'],
    ['place', 'Venue'],
  ]) {
    const prev = change.before[key],
      next = change.after?.[key];
    if (prev && next && prev !== next)
      return label + ' moved from ' + (key === 'place' ? prev : displayDateTime(prev));
  }
  return '';
}
const dateOf = (t) => String(t || '').slice(0, 10);
export function weekStart(d, startsOn = 'monday') {
  const w = new Date(d + 'T12:00:00Z').getUTCDay();
  return addDays(d, startsOn === 'sunday' ? -w : -((w + 6) % 7));
}
export function monthStart(d) {
  return d.slice(0, 8) + '01';
}
export function monthMove(d, delta) {
  const t = new Date(monthStart(d) + 'T12:00:00Z');
  t.setUTCMonth(t.getUTCMonth() + delta);
  return t.toISOString().slice(0, 10);
}
function dayHeading(d, t) {
  return d === t ? 'Today' : d === addDays(t, 1) ? 'Tomorrow' : dateLabel(d, { weekday: 'long' });
}
function taskDay(t) {
  return dateOf(t.due);
}
export function taskGroup(t, local, today) {
  if (t.done) return 'Completed';
  if (!t.due) return 'No deadline';
  const d = taskDay(t);
  if (d < today || (d === today && hm(t.due) && t.due < local)) return 'Overdue';
  if (d === today) return 'Due today';
  if (d < addDays(weekStart(today), 7)) return 'This week';
  return 'Later';
}
function tasksSorted(s, u) {
  const now = atLocal(s.now, s.household.timezone),
    t = todayOf(s);
  const reason = taskHistoryFor(s, now, u.person);
  const rank = { Overdue: 0, 'Due today': 1, 'This week': 2, Later: 3, 'No deadline': 4, Completed: 5 };
  return (s.todos || [])
    .filter((x) => u.person === 'all' || ids(x).some((id) => id === u.person || id === 'both' || id === 'all'))
    .map(task => ({...task, historyReason: reason(task)}))
    .sort(
      (a, b) =>
        rank[taskGroup(a, now, t)] - rank[taskGroup(b, now, t)] ||
        String(a.due || '9999').localeCompare(b.due || '9999') ||
        Number(b.priority === 'high') - Number(a.priority === 'high'),
    );
}
function filters(s, u) {
  return (
    '<div class="filter-scroll" role="group" aria-label="People">' +
    [['all', 'Everyone'], ...(s.people || []).map((p) => [p.id, p.name])]
      .map(
        ([id, name]) =>
          '<button class="filter" type="button" aria-pressed="' +
          (id === u.person) +
          '" aria-label="' + H(name) + '" data-action="person" data-id="' +
          H(id) +
          '">' +
          (id === 'all'
            ? icon('users')
            : '<span class="filter-dot" aria-hidden="true"' + colorStyle(s, id) + '></span>') +
          '<span class="filter-name">' + H(name) + '</span>' +
          '</button>',
      )
      .join('') +
    '</div>'
  );
}
function timetableLabel(r) {
  const label = r.collection === 'timetable' && { school: 'School', work: 'Work' }[r.kind];
  return label && label.toLowerCase() !== r.title?.toLowerCase() ? label : '';
}
function memberBadge(s, row) {
  const members = ids(row);
  const person = members.length === 1 ? s.people?.find(p => p.id === members[0]) : null;
  const mark = person ? H(Array.from((person.initial || person.name || '').trim())[0]?.toLocaleUpperCase() || '') : icon('users');
  const color = memberCardColor(s.people || [], person?.id);
  return '<span class="agenda-member" aria-hidden="true" style="background-color:' + color + '">' + mark + '</span>';
}
export function eventRow(s, r, person = 'all', inProgress = false, includeChanges = false, overview = null) {
  const key = itemKey(r), states = eventStates(s, r, person);
  const showEnd = !r.differentEnds && !r.allDay && !overview && (inProgress || r.continuation);
  const time = displayTime(showEnd ? r.end : r.practical || r.start) || 'All day';
  const meet = hm(r.practical) && hm(r.practical) !== hm(r.start);
  const clockLabel = showEnd ? (r.estimatedEnd ? 'Est. end' : 'Ends') : meet ? 'Meet' : '';
  const end = dateOf(r.end) === r.date ? displayTime(r.end) : displayDateTime(r.end);
  const place = r.place?.trim(), title = r.title || 'Untitled';
  const byline = [who(s, r), timetableLabel(r), place?.toLowerCase() !== title.trim().toLowerCase() ? place : '']
    .filter(Boolean).join(' · ');
  const timing = [
    meet && !r.continuation ? 'Starts ' + displayTime(r.start) : '',
    r.differentEnds ? 'Notices list different end times' : !showEnd && !r.allDay && !r.estimatedEnd ? 'until ' + end : '',
    showEnd && dateOf(r.end) !== r.date ? 'Ends ' + shortDate(r.end) : '',
    r.allDay && r.end > addDays(r.date, 1) ? 'Through ' + shortDate(addDays(r.end, -1)) : '',
  ].filter(Boolean).join(' · ');
  const status = overview && r.practical <= overview.local ? (r.start <= overview.local ? 'In progress' : 'Meeting now') : '';
  const change = includeChanges ? changeLabel(r) : '';
  const reply = r.rsvpUrl && !['cancelled','skipped','declined'].includes(r.status)
    ? external('Answer club', r.rsvpUrl, 'external', 'agenda-reply') : '';
  const directions = overview && r.place && !reply ? '<a class="overview-directions" href="' + H(mapLink(r.place)) +
    '" target="_blank" rel="noopener noreferrer" aria-label="Directions to ' + H(r.place) + '">' + icon('location') + '</a>' : '';
  const action = reply || directions;
  const options = stateChips(states, 'row-states') + action;
  return '<div class="agenda-entry">' +
    '<button type="button" class="' + (overview ? 'overview-event' : 'event-row') + (r.eligible === false ? ' muted-row' : '') +
    '" data-action="event" data-id="' + H(key) + '" data-value="' + H(r.occurrenceDate || r.date) + '"' +
    (states.length ? ' aria-description="' + H(states.map(state => state.text).join(', ')) + '"' : '') + '>' +
    '<span class="time">' + H(time) + (clockLabel ? '<small>' + clockLabel + '</small>' : '') + '</span>' +
    '<span class="event-title"><strong>' + activityBadge(s,r,'small-crest') + H(title) + '</strong>' +
    '<small>' + memberBadge(s,r) + H(byline) +
    (timing && !meet ? ' · <span class="agenda-timing">' + H(timing) + '</span>' : '') + '</small>' +
    (timing && meet ? '<small>' + H(timing) + '</small>' : '') +
    (status ? '<span class="overview-status">' + status + '</span>' : '') +
    (change ? '<small class="row-change">' + H(change) + '</small>' : '') + opponents(s,r) + '</span>' +
    (options ? '' : icon('chevron')) + '</button>' +
    (options ? '<div class="agenda-options">' + options + '</div>' : '') + '</div>';
}
function taskRow(t, s) {
  const group = taskGroup(t, atLocal(s.now, s.household.timezone), todayOf(s)),
    urgent = !t.historyReason && group === 'Due today';
  const deadline = t.historyReason ? [t.historyReason, t.due && shortDate(t.due)].filter(Boolean).join(' · ') : group === 'Due today'
    ? ['Due today', displayTime(t.due)].filter(Boolean).join(' · ') : t.due ? shortDate(t.due) : t.dueLabel;
  return (
    '<button type="button" class="task-row" data-action="task" data-id="' +
    H(t.id) +
    '"><span class="task-symbol ' +
    (urgent ? 'urgent' : '') +
    '">' +
    icon(t.done ? 'check' : urgent ? 'clock' : 'tasks') +
    '</span><span><strong>' +
    H(t.title) +
    '</strong><small>' +
    H([who(s, t), deadline].filter(Boolean).join(' · ')) +
    '</small></span>' +
    icon('chevron') +
    '</button>'
  );
}
function header(title, desc, action = 'add', tools = '') {
  return (
    '<header class="page-head"><div class="title-stack"><h1>' +
    H(title) +
    '</h1><p id="page-description">' +
    H(desc) +
    '</p></div>' +
    tools +
    (action
      ? btn('Add', action, {
          cls: 'button primary add-main',
          glyph: 'plus',
          title: action === 'task-add' ? 'Add a to-do' : 'Add to the schedule',
        })
      : '') +
    '</header>'
  );
}
function sectionHead(title, extra = '') {
  return '<div class="section-head"><h2>' + H(title) + '</h2>' + extra + '</div>';
}
function calendarArt() {
  return '<div class="pitch-art" aria-hidden="true"><i></i><b></b><em></em><span></span></div>';
}
function hero(s, r, selectedPerson, local, now, activityFirst) {
  const today = dateOf(local), date = r.occurrenceDate || r.date;
  const meet = r.practical < r.start;
  const hasStarted = !r.allDay && r.start <= local && local < r.end;
  const relativeDay = r.date === today ? 'Today' : r.date === addDays(today, 1) ? 'Tomorrow' : '';
  const when = [relativeDay, dateLabel(r.date,{weekday:'short',day:'numeric',month:'short'})].filter(Boolean).join(' · ');
  const change = changeLabel(r);
  let status = r.allDay && r.date === today ? 'In progress' : activityFirst ? 'Next activity' : 'Up next';
  let clock = r.practical, clockLabel = meet ? 'Meet' : '';
  let startNote = meet ? 'Starts ' + displayTime(r.start) : '';
  if (hasStarted) {
    status = 'In progress';
    clock = r.differentEnds || r.estimatedEnd ? r.start : r.end;
    clockLabel = r.differentEnds || r.estimatedEnd ? 'Started' : dateOf(r.end) === today ? 'Ends' : 'Ends ' + shortDate(r.end);
    startNote = 'Started ' + (dateOf(r.start) === today ? displayTime(r.start) : displayDateTime(r.start));
  } else if (meet && r.practical <= local) {
    status = 'Meeting now';
    clock = r.start;
    clockLabel = 'Starts';
    startNote = '';
  }
  const people = ids(r);
  const background = memberCardColor(s.people,people.length === 1 ? people[0] : null);
  const monday = weekStart(r.date);
  const context = cardContext(s,r,selectedPerson,local,entries(s,monday,addDays(monday,6)));
  const states = eventStates(s,{...r,workOverlap:context.remainingWork},selectedPerson);
  const badge = r.allDay || (hasStarted && (r.differentEnds || r.estimatedEnd)) ? '' : countdown(clock, now, s.household.timezone, hasStarted);
  const finish = dateOf(r.end) === r.date ? displayTime(r.end) : displayDateTime(r.end);
  return (
    '<section class="hero" style="--card-color:' + background + '">' +
    '<div class="hero-copy"><div class="hero-top"><div class="hero-dateline"><span class="eyebrow">' +
    status + '</span><span aria-hidden="true">·</span>' +
    (r.date === today ? '<span class="hero-date">' + H(when) + '</span>' : openCalendarDay(r.date, when)) + '</div>' +
    (badge ? '<span class="hero-countdown">' + H(badge) + '</span>' : '') +
    '</div><div class="hero-time">' +
    heroClock(clock) +
    (clockLabel ? ' <small>' + H(clockLabel) + '</small>' : '') +
    (!r.allDay && !hasStarted && !r.differentEnds && !r.estimatedEnd ? ' <span class="hero-until">until ' + H(finish) + '</span>' : '') +
    '</div><h2><button data-action="event" data-id="' +
    H(itemKey(r)) +
    '" data-value="' +
    H(date) +
    '">' +
    activityBadge(s, r, 'hero-crest') +
    H(r.title) +
    '</button></h2><div class="hero-meta">' +
    H(
      [
        who(s, r),
        timetableLabel(r),
        r.differentEnds ? 'Notices list different end times' : r.estimatedEnd ? 'End time unconfirmed' : startNote,
        r.allDay && r.end > addDays(r.date, 1) ? 'Through ' + shortDate(addDays(r.end, -1)) : '',
        r.place,
      ]
        .filter(Boolean)
        .join(' · '),
    ) +
    '</div>' +
    opponents(s, r) +
    stateChips(states, 'hero-states') +
    (r.notes ? '<p class="hero-note">' + H(r.notes) + '</p>' : '') +
    (change ? '<p class="hero-change">' + icon('clock') + H(change) + '</p>' : '') +
    overviewHints(context.hints) +
    '<div class="hero-actions">' +
    btn('Details', 'event', { cls: 'button on-hero', id: itemKey(r), value: date, glyph: 'arrow' }) +
    external('Directions', mapLink(r.place), 'location', 'button ghost-hero') +
    '</div></div></section>'
  );
}
function activityOverview(s, rows, person, local) {
  const date = rows[0].date, today = dateOf(local);
  const monday = weekStart(date), week = entries(s,monday,addDays(monday,6));
  const hints = new Map();
  const day = date === today ? 'Today' : date === addDays(today,1) ? 'Tomorrow' : shortDate(date);
  const schoolOnly = rows.every(r => r.schoolLessons);
  const list = rows.map(r => {
    const context = cardContext(s,r,person,local,week);
    for (const [text,kind] of context.hints) hints.set(text,kind);
    return '<li class="overview-item" style="--activity-color:' + memberCardColor(s.people,ids(r).length === 1 ? ids(r)[0] : null) + '">' +
      eventRow(s,{...r,workOverlap:context.remainingWork},person,false,true,{local}) + '</li>';
  }).join('');
  return '<section class="activity-overview' + (schoolOnly ? ' school-overview' : '') + '" aria-label="Featured activities">' +
    '<header><h2>' + (schoolOnly ? (rows.every(r => r.practical <= local) ? 'At school' : 'School hours') : rows.every(r => r.practical <= local) ? 'Happening now' : rows.some(r => r.practical <= local) ? 'Now and next' : 'Upcoming activities') +
    '</h2>' + openCalendarDay(date,day) + '</header><ul>' + list + '</ul>' + overviewHints(hints) + '</section>';
}
function openDrafts(s) {
  return (s.inbox || []).filter((x) => ['review', 'pending', 'ready', 'draft'].includes(x.status || x.state));
}
function inboxButton(s) {
  const n = openDrafts(s).length;
  return (
    '<button class="icon-button" data-action="inbox" aria-label="Inbox' +
    (n ? ', ' + n + ' to review' : '') +
    '">' +
    icon('inbox') +
    (n ? '<i class="unread-dot"></i>' : '') +
    '</button>'
  );
}
function openCalendarDay(date, label) {
  return btn(label, 'planner-day', { id: date, cls: 'text-button open-calendar-day',
    glyph: 'calendar', title: 'Open calendar for ' + dateLabel(date) });
}
function soonPanel(s, rows, person, today, featuredRows, next) {
  const days = new Map();
  for (const row of rows) {
    if (featuredRows.has(row) || row === next || row.date <= today || !row.eligible || row.continuation) continue;
    if (!days.has(row.date)) {
      if (days.size === 3) break;
      days.set(row.date, []);
    }
    days.get(row.date).push(row);
  }
  if (!days.size) return '';
  const tomorrow = addDays(today, 1);
  return '<section class="panel upcoming-panel">' + sectionHead('Coming up') +
    [...days].map(([date, items]) => {
      const label = date === tomorrow ? 'Tomorrow' : shortDate(date);
      return '<div class="upcoming-day"><div class="upcoming-heading"><h3>' + H(label) + '</h3>' +
        openCalendarDay(date, items.length > 3 ? 'All ' + items.length : 'Open day') + '</div>' +
        items.slice(0, 3).map(row => eventRow(s, row, person, false, true)).join('') + '</div>';
    }).join('') + '</section>';
}
function today(s, u) {
  const now = s.now || Date.now(),
    local = wallKey(now, s.household.timezone).slice(0, 16),
    t = dateOf(local),
    expanded = entries(s, t, addDays(t, 14), u.person),
    tasks = tasksSorted(s, u).filter((x) => !x.historyReason);
  const {rows: all, choice} = schoolScheduleView(expanded, u.calendarPreferences, u.person);
  const dayRows = all.filter((r) => r.date === t);
  const current = dayRows.filter(r => r.eligible && !r.allDay && r.practical <= local && local < r.end)
    .sort((a, b) => a.end.localeCompare(b.end));
  const upcomingTimed = nextUpcomingCommitment(all, local);
  const futureAllDay = all.find(r => r.eligible && r.allDay && !r.continuation && r.date > t);
  const upcomingItem = futureAllDay && (!upcomingTimed || futureAllDay.date < upcomingTimed.date) ? futureAllDay : upcomingTimed;
  const activeAllDay = dayRows.find(r => r.eligible && r.allDay);
  const nextActivity = dayRows.find(r => isFeaturedActivity(r) && r.eligible && r.practical > local);
  const nextDayActivity = upcomingItem && !upcomingItem.allDay && upcomingItem.date > t ?
    all.find(r => r.date === upcomingItem.date && r.eligible && isFeaturedActivity(r)) : null;
  const featured = current.find(isFeaturedActivity) || nextActivity || current[0] ||
    (upcomingItem?.date !== t && activeAllDay) || nextDayActivity || upcomingItem;
  const focus = overviewActivities(all,featured,local,s.household.timezone);
  const featuredRows = new Set(focus);
  const following = nextActivity || upcomingItem;
  const next = featured === nextDayActivity || featuredRows.has(following) ? null : following;
  const nextPanel = next ? '<section class="panel next-panel">' + sectionHead('Up next',
    openCalendarDay(next.date, next.date === t ? 'Today' : next.date === addDays(t, 1) ? 'Tomorrow' : shortDate(next.date))) +
    eventRow(s, next, u.person, false, true) + '</section>' : '';
  const groups = {
    'In progress': [],
    'All day': [],
    'Later today': [],
    'Other events': [],
    'Earlier today': [],
  };
  for (const r of dayRows) {
    if (featuredRows.has(r) || r === next) continue;
    if (!r.eligible) groups['Other events'].push(r);
    else if (r.allDay) groups['All day'].push(r);
    else if (r.end <= local) groups['Earlier today'].push(r);
    else if (r.practical <= local) groups['In progress'].push(r);
    else groups['Later today'].push(r);
  }
  const sections = Object.entries(groups)
    .map(([title, rows]) => {
      if (!rows.length) return title === 'In progress' ? nextPanel : '';
      const body = rows.map(r => eventRow(s, r, u.person, title === 'In progress', true)).join('');
      return '<section class="schedule-list"' + (title === 'In progress' ? ' data-ongoing' : '') + '>' +
        sectionHead(title) + body + '</section>' + (title === 'In progress' ? nextPanel : '');
    })
    .join('');
  const urgent = tasks.filter(task => taskGroup(task, local, t) === 'Due today');
  const visibleTasks = urgent.length ? urgent : tasks;
  const alerts = s.spark ? [] : openDrafts(s);
  const upcoming = soonPanel(s, all, u.person, t, featuredRows, next);
  const date = dateLabel(t), count = dayRows.filter(r => r.eligible).length;
  const quietDay = count === groups['Earlier today'].length;
  const overview = !dayRows.length ? 'Nothing scheduled today' : !count ? 'No confirmed commitments today' :
    groups['Earlier today'].length === count ? 'Finished for today' : count + (count === 1 ? ' commitment' : ' commitments') + ' today';
  const invite = !s.privateFamily && s.mode === 'firebase' && isOwner(s) && s.members?.length === 1;
  const firstSchedule = isOwner(s) && s.mode !== 'demo' &&
    !['events','routine','timetable','breaks','todos'].some(group => s[group]?.length);
  return (
    header('Today', date, canEdit(s) ? 'add' : '') +
    filters(s, u) +
    '<div class="dashboard today-dashboard"><div class="main-col">' +
    (firstSchedule ? rowButton('Import your schedule', 'Bring in events, people and clubs from an existing calendar or board export.',
      'schedule-import', '', 'upload') : '') +
    (focus.length > 1 ? activityOverview(s,focus,u.person,local) : featured ? hero(s, featured, u.person, local, now, featured === nextActivity && featured !== upcomingItem) : '') +
    '<div class="day-overview"><h2>' + H(overview) + '</h2>' + openCalendarDay(t, 'Open day') + choice + '</div>' +
    sections + (quietDay ? upcoming : '') +
    '</div><aside class="right-col"><section class="panel attention-panel">' +
    sectionHead(urgent.length || alerts.length ? 'Needs attention' : 'To-dos',
      btn('View to-dos', 'nav', { cls: 'text-button', id: 'tasks', value: 'open' })) +
    (visibleTasks.length ? '<div class="task-cards">' + visibleTasks.slice(0, 3).map(x => taskRow(x, s)).join('') + '</div>' : '') +
    (alerts.length ? rowButton(alerts.length + (alerts.length === 1 ? ' item needs review' : ' items need review'),
      'Open the household inbox.', 'inbox', '', 'inbox') : '') +
    (!visibleTasks.length && !alerts.length ? '<p class="attention-empty">No open to-dos.</p>' : '') + '</section>' +
    (quietDay ? '' : upcoming) +
    (u.person === 'all' && s.recentUpdates?.length ? sectionHead('Schedule updates') +
      rowButton(s.recentUpdates[0].lines[0].title, s.recentUpdates[0].count > 1 ?
        s.recentUpdates[0].count + ' changes · View summary' : s.recentUpdates[0].lines[0].detail, 'schedule-updates', '', 'bell') : '') +
    (invite ? rowButton('Invite an adult', 'Send someone a link to this household.', 'invite-adult', '', 'mail') : '') +
    '</aside></div>'
  );
}
function controls(u) {
  const periods = ['Day', 'Week', 'Month'];
  return (
    '<div class="date-tools"><div class="switcher" aria-label="View">' +
    periods
      .map(
        (x) =>
          '<button type="button" data-action="period" data-id="' +
          H(x.toLowerCase()) +
          '" aria-pressed="' +
          (u.period === x.toLowerCase()) +
          '">' +
          H(x) +
          '</button>',
      )
      .join('') +
    '</div><label class="calendar-jump" title="Go to date">' + icon('calendar') +
    '<span>Go to date</span><input aria-label="Go to date" type="date" value="' + H(u.date) + '" data-calendar-jump></label></div>'
  );
}
function selectDay(d, u, t, rows) {
  return (
    '<button type="button" class="day-pick ' +
    (d === t ? 'is-today' : '') +
    '" data-action="date" data-id="' +
    d +
    '" aria-pressed="' +
    (d === u.date) +
    '" aria-label="' +
    H(shortDate(d) + ', ' + rows.length + ' items') +
    '"><small>' +
    H(dateLabel(d, { weekday: 'short' })) +
    '</small><b>' +
    Number(d.slice(8)) +
    '</b><i class="' +
    (rows.length ? 'has-items' : '') +
    '"></i></button>'
  );
}
export function planner(s, u, preview = false) {
  const { weekStartsOn, showPossible, showCancelled } = normalizeCalendarPreferences(u.calendarPreferences);
  const t = todayOf(s),
    d = u.date || t,
    ws = weekStart(d, weekStartsOn),
    start = monthStart(d);
  const from = u.period === 'month' ? weekStart(start, weekStartsOn) : ws,
    to = u.period === 'month' ? addDays(weekStart(addDays(monthMove(start, 1), -1), weekStartsOn), 6) : addDays(ws, 6);
  const scopes = u.calendarScopes || [];
  const clubs = new Map((s.clubs || []).map((club) => [club.id, club]));
  const statusVisible = (r) => (showPossible || !possibleEvent(r)) &&
    (showCancelled || (r.status !== 'cancelled' && r.status !== 'skipped'));
  const visible = entries(s, from, to, u.person).filter((r) =>
    statusVisible(r) && (!scopes.length || scopes.includes(calendarCategory(r, clubs))));
  const {rows: all, choice} = schoolScheduleView(visible, u.calendarPreferences, u.person);
  const rows = (x) => all.filter((r) => r.date === x);
  const rangeLabel =
    u.period === 'month'
      ? dateLabel(d, { month: 'long', year: 'numeric' })
      : u.period === 'week'
        ? shortDate(ws) + ' – ' + shortDate(addDays(ws, 6))
        : dateLabel(d);
  let picker = '';
  if (u.period === 'month') {
    let cells = '';
    for (let date = from; date <= to; date = addDays(date, 1)) {
      const rd = rows(date);
      cells +=
        '<button type="button" class="month-cell ' +
        (date.slice(0, 7) !== start.slice(0, 7) ? 'outside ' : '') +
        (date === t ? 'is-today' : '') +
        '" data-action="date" data-id="' +
        date +
        '" aria-pressed="' +
        (date === d) +
        '" aria-label="' +
        H(shortDate(date) + ', ' + rd.length + ' items') +
        '"><b>' +
        Number(date.slice(8)) +
        '</b><span>' +
        rd
          .slice(0, 3)
          .map((r) => '<i style="background-color:' + personColor(s, r.personIds.length === 1 ? r.personIds[0] : '') + '"></i>')
          .join('') +
        '</span></button>';
    }
    picker =
      '<div class="month-grid">' +
      Array.from({ length: 7 }, (_, i) => '<small>' + H(dateLabel(addDays(from, i), { weekday: 'narrow' })) + '</small>').join('') +
      cells +
      '</div>';
  } else if (u.period === 'day') {
    picker =
      '<div class="week-strip">' +
      Array.from({ length: 7 }, (_, i) => {
        const a = addDays(ws, i);
        return selectDay(a, u, t, rows(a));
      }).join('') +
      '</div>';
  }
  const drawDay = (date, rd) =>
    '<section class="schedule-list">' +
    sectionHead(
      u.period === 'day'
        ? 'Day agenda'
        : dayHeading(date, t) + ' · ' + dateLabel(date, { day: 'numeric', month: 'short' }),
      preview ? '' : choice,
    ) +
    (rd.length
      ? rd.map((r) => eventRow(s, r, u.person)).join('')
      : empty('Nothing scheduled', 'Choose another day or adjust the calendar filters.')) +
    '</section>';
  const dates = u.period === 'week' ? Array.from({ length: 7 }, (_, i) => addDays(ws, i)) : [d];
  // A child's calendar still needs the caregivers' work overlay for transport planning.
  const childFilter = s.people.some((p) => p.id === u.person && ['child', 'kid'].includes(p.kind));
  const workContext =
    !scopes.length && childFilter && u.period !== 'month'
      ? entries(s, from, to, 'all').filter(
          (r) =>
            r.collection === 'timetable' &&
            r.kind === 'work' &&
            statusVisible(r) &&
            !all.some((item) => item.date === r.date && itemKey(item) === itemKey(r)),
        )
      : [];
  const dayAgenda = '<div class="planner-agenda">' + drawDay(d, rows(d)) + '</div>';
  const board =
    u.period === 'month'
      ? dayAgenda
      : timePlanner({
          s,
          u,
          dates,
          rows: all,
          workContext,
          dayAgenda,
          status: (r) => eventStates(s, r, u.person),
        });
  const summary = [...scopes.map((id) => calendarCategories[id]),
    ...(!showPossible ? ['Possible events hidden'] : []),
    ...(!showCancelled ? ['Cancelled and skipped hidden'] : []),
  ].join(', ');
  const description = summary ? rangeLabel + ' · ' + summary : rangeLabel;
  const settings = '<button type="button" class="icon-button calendar-settings' + (summary ? ' is-filtered' : '') +
    '" data-action="calendar-settings" aria-label="Calendar settings" title="Calendar settings" aria-haspopup="dialog"' +
    (summary ? ' aria-describedby="page-description"' : '') + '>' + icon('sliders') + '</button>';
  const page = picker + board;
  if (preview) return page;
  return header('Calendar', description, canEdit(s) ? 'add' : '', settings) + filters(s, u) + controls(u) +
    '<div class="visual-planner" data-calendar-pages tabindex="0" role="region" aria-label="Calendar, use left and right arrow keys to change ' +
    H(u.period) + '"><div class="calendar-track"><div class="calendar-page">' + page + '</div></div></div>';
}
function tasksView(s, u) {
  const all = tasksSorted(s, u),
    done = u.todoView === 'done',
    items = all.filter((x) => Boolean(x.historyReason) === done);
  const now = atLocal(s.now, s.household.timezone),
    t = todayOf(s);
  let body = '';
  for (const name of done ? ['No longer active', 'Completed'] : ['Due today', 'This week', 'Later', 'No deadline']) {
    const group = items.filter(x => (done ? (x.done ? 'Completed' : 'No longer active') : taskGroup(x, now, t)) === name);
    if (group.length)
      body +=
        '<section class="schedule-list">' +
        sectionHead(name, '<span class="count">' + group.length + '</span>') +
        group.map((task) => taskRow(task, s)).join('') +
        '</section>';
  }
  return (
    header('To-dos', 'Shared replies, sign-ups and deadlines.', canEdit(s) ? 'task-add' : '') +
    filters(s, u) +
    '<div class="switcher">' +
    [
      ['open', 'Open'],
      ['done', 'History'],
    ]
      .map(
        ([v, n]) =>
          '<button data-action="task-filter" data-id="' +
          v +
          '" aria-pressed="' +
          (u.todoView === v) +
          '">' +
          n +
          ' · ' +
          all.filter((x) => Boolean(x.historyReason) === (v === 'done')).length +
          '</button>',
      )
      .join('') +
    '</div><div class="reading-width">' +
    (body ||
      empty(
        done ? 'No past to-dos' : 'All caught up',
        done ? 'Completed and expired items will appear here.' : 'There are no open items for this selection.',
        'tasks',
      )) +
    '</div>'
  );
}
function nav(s, u, mobile = false) {
  return (
    '<nav class="' +
    (mobile ? 'bottom-nav' : 'side-nav') +
    '" aria-label="' +
    (mobile ? 'Mobile' : 'Primary') +
    '">' +
    navs
      .map(
        ([v, n]) =>
          '<button data-action="nav" data-id="' +
          v +
          '"' +
          (v === u.view ? ' aria-current="page"' : '') +
          '>' +
          icon(v) +
          '<span>' +
          n +
          '</span></button>',
      )
      .join('') +
    '</nav>'
  );
}
// Fill this live region in place so a connectivity change also preserves onboarding inputs.
const connectionStatus = '<span class="connection-status" aria-live="polite" aria-atomic="true"></span>';
export function shell(s, u) {
  const contents =
    u.view === 'calendar'
      ? planner(s, u)
      : u.view === 'tasks'
        ? tasksView(s, u)
        : today(s, u);
  const pending = s.pending?.length || 0;
  const waiting = pending + (pending === 1 ? ' change' : ' changes') + ' waiting to sync';
  const sync = pending ? waiting : s.online && s.showingSavedCalendar ? 'Showing your saved calendar · Waiting to sync' : '';
  const c = (s.conflicts || []).length;
  const zone = otherZone(s.household.timezone);
  return (
    '<div class="app-shell"><aside class="sidebar"><div class="wordmark">' +
    mark() +
    'KinDay</div>' +
    nav(s, u) +
    '<div class="sidebar-bottom">' +
    btn('Settings', 'settings', { cls: 'utility', glyph: 'settings' }) +
    '</div></aside><div class="workspace"><header class="topbar"><div class="header-identity"><div class="mobile-brand">' +
    mark() +
    '<span>KinDay</span></div><button class="household-name" data-action="settings">' +
    icon('users') +
    '<span>' +
    H(s.household.name || 'Household') +
    '</span></button>' + connectionStatus + '</div><div class="top-tools">' +
    (s.mode === 'demo'
      ? s.canConnect
        ? btn('Leave demo', 'leave-demo', { cls: 'button small' })
        : '<span class="demo-badge">Demo</span>'
      : '') +
    (s.spark ? '' : inboxButton(s)) +
    btn('', 'schedule-updates', { cls:'icon-button', glyph:'bell', title:'Notifications' }) +
    btn('', 'settings', {
      cls: 'icon-button settings-mobile',
      glyph: 'settings',
      title: 'Household settings',
    }) +
    '</div></header><main id="content">' +
    (c
      ? rowButton(
          c + ' ' + (c === 1 ? 'edit needs' : 'edits need') + ' review',
          'Choose which change to keep.',
          'conflicts',
          '',
          'alert',
        )
      : '') +
    (s.foregroundMail?.enabled && s.foregroundMail.reconnect && s.online && s.role === 'owner'
      ? '<div class="sync-banner gmail-connection-banner">' + icon('mail') + '<span role="status">' +
        H(s.foregroundMail.connecting ? 'Waiting for Google…' : s.foregroundMail.connectionError || 'Gmail checks are paused.') + '</span>' +
        (s.foregroundMail.connecting ? '' : btn('Reconnect Gmail', 'gmail-check-enable', {cls:'text-button'})) + '</div>' : '') +
    (sync ? '<div class="sync-banner">' + icon('clock') + H(sync) + '</div>' : '') +
    (zone ? '<div class="zone-note">' + icon('clock') + 'Household time · ' + H(zone) + '</div>' : '') +
    contents +
    '</main></div>' +
    nav(s, u, true) +
    '</div>'
  );
}
export function onboarding(s, link) {
  let card = '';
  let privateIntro = '';
  if (link?.switchingAccount) {
    card = link.invite ? '<h1>Join a household.</h1><p role="status">Switching accounts…</p>' :
      '<h1 role="status">Signing out…</h1>';
  } else if (!s.user && s.googleLinkEmail) {
    card = '<h1>Connect your Google account.</h1><p>Enter your existing KinDay password once to keep using this account with Google.</p>' +
      '<form data-form="connect-google"><label class="field">Email<input type="email" name="username" autocomplete="username" readonly value="' +
      H(s.googleLinkEmail) + '"></label><label class="field">Password<input type="password" name="password" autocomplete="current-password" required></label>' +
      '<button class="button primary" type="submit">Connect Google</button>' +
      btn('Cancel', 'cancel-google-link', { cls: 'text-button' }) + '</form>';
  } else if (!s.user && (s.deviceOnly || (s.spark && !link?.invite))) {
    privateIntro = '<div class="welcome-intro"><h1>Your family calendar.</h1><p>' + (s.deviceOnly
      ? 'Create a schedule on this phone or import one from a file.'
      : 'Keep your schedule on this device or share it privately across family phones.') + '</p></div>';
    card = privateWelcome(s);
  } else if (!s.user) {
    card =
      (link?.invite
        ? '<h1>Join a household.</h1><p>Sign in or create an account with the email address from your invitation.</p>'
        : '<h1>Your family calendar.</h1><p>Keep practices, school days, work shifts and replies together in one shared schedule.</p>') +
      '<div class="intro-buttons">' +
      googleSignInButton +
      btn('Continue with email', 'auth') +
      (link?.invite ? '' : btn('Explore the demo', 'demo', { cls: 'button' })) +
      '</div>';
  } else if (s.accountClosing)
    card = '<h1>Finish deleting your account.</h1><p>Deletion started for ' + H(s.user.email) +
      ' and was interrupted.</p>' + btn('Finish account deletion', 'delete-account', { cls: 'button danger' }) +
      btn('Sign out', 'signout', { cls: 'text-button' });
  else if (link?.invite)
    card =
      '<h1>Join a household.</h1><p>Accept this invitation to see your shared family schedule.</p>' +
      invitationControls(s, link.invite);
  else if (s.online === false)
    card = '<h1>Your calendar is online.</h1><p>Connect once to open your household. In Settings, choose Offline access and trust this device to save your calendar for next time.</p>';
  else
    card =
      '<h1>Set up your household.</h1>' + signedInAs(s.user) +
      '<div class="actions">' + btn('Account settings', 'account', { cls: 'text-button' }) +
      btn('Sign out', 'signout', { cls: 'text-button' }) + '</div>' +
      '<form data-form="household"><label class="field">Household name<input name="name" required maxlength="70" placeholder="Family name"></label><label class="field">Children’s names<input name="children" placeholder="Names, separated by commas"></label><label class="field">Adults’ names<input name="adults" placeholder="Names, separated by commas"></label><label class="field">Time zone<input name="timezone" required value="' +
      H(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC') +
      '"></label><button class="button primary">Create household</button></form>';
  return (
    '<main id="content" class="welcome"><div class="welcome-brand">' +
    mark() +
    'KinDay' + connectionStatus + '</div><div class="welcome-card' + (privateIntro ? ' private-welcome' : '') + '"><div class="welcome-art">' +
    privateIntro + calendarArt() +
    '</div><div class="welcome-body">' +
    card +
    '</div></div><footer class="welcome-footer">' +
    (privateIntro && !s.deviceOnly ? btn('Explore the demo', 'demo', { cls: 'text-button' }) : '') +
    privacyLink + '</footer></main>'
  );
}

function signedInAs(user) {
  const identity = user.email || user.displayName;
  return identity ? '<p>Signed in as <strong>' + H(identity) + '</strong>.</p>' : '';
}

export function invitationControls(s, token) {
  return signedInAs(s.user) +
    (verificationControls(s) || btn('Accept invitation', 'accept-invite', { id: token, cls: 'button primary' })) +
    btn('Use a different account', 'switch-invite-account', { cls: 'text-button' });
}

export function verificationControls(s) {
  if (!s.privateFamily && s.user?.emailVerified === false && s.mode === 'firebase')
    return (
      '<p>Verify ' +
      H(s.user.email) +
      ' using the link in your inbox. After verification, return here and check again.</p><div class="actions">' +
      btn('Resend verification email', 'verify-email', { glyph: 'mail' }) +
      btn('I verified my email', 'refresh-user', { cls: 'button primary' }) +
      '</div>'
    );
  return '';
}
