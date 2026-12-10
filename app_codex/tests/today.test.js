import test from 'node:test';
import assert from 'node:assert/strict';
import { agenda, nextCommitment } from '../shared/schedule.js';
import { shell } from '../web/screens.js';
import { familyMorning } from './fixtures/family-morning.js';
import { displayTime, heroClock } from '../web/ui.js';

const timezone = 'Europe/Stockholm';
const people = [{ id: 'kid', name: 'Alva' }, { id: 'adult', name: 'Robin' }];
function today(now, records, person = 'all') {
  return shell({ household: { timezone }, people, now, ...records }, { view: 'today', person, calendarPreferences: { schoolSchedule: 'lessons' } });
}
function section(page, title) {
  return [...page.matchAll(/<section class="schedule-list"[^>]*>([\s\S]*?)<\/section>/g)]
    .map((match) => match[1])
    .find((html) => html.includes('<h2>' + title + '</h2>')) || '';
}
function card(page) {
  return page.match(/<section class="(?:hero|activity-overview)"[^>]*>([\s\S]*?)<\/section>/)?.[1] || '';
}

test('the household day includes overnight work and multi-day all-day items at local midnight', () => {
  const records = {
    events: [
      { id: 'trip', title: 'Family trip', start: '2026-10-16', end: '2026-10-19' },
      { id: 'past', title: 'Yesterday only', start: '2026-10-17' },
    ],
    timetable: [
      { id: 'shift', person: 'adult', kind: 'work', label: 'Night reception', date: '2026-10-17', start: '22:00', end: '06:00' },
    ],
  };
  const page = today('2026-10-17T22:00:00Z', records);
  const active = card(page);
  assert.ok(active.includes('In progress'));
  assert.ok(active.includes('Robin · Work'));
  assert.ok(active.includes(heroClock('06:00') + ' <small>Ends</small>'));
  assert.ok(active.includes('data-id="s:shift:2026-10-17" data-value="2026-10-17"'));
  assert.ok(section(page, 'All day').includes('Family trip'));
  assert.equal((page.match(/Family trip/g) || []).length, 1);
  assert.ok(!page.includes('Yesterday only'));
  assert.ok(!page.includes('A little breathing room'));
  const after = today('2026-10-18T04:00:00Z', records);
  assert.ok(!section(after, 'In progress'));
  assert.ok(section(after, 'Earlier today').includes('Night reception'));
});

test('a school day keeps the selected child’s lessons and household items, including the first lesson once', () => {
  const records = {
    timetable: [
      { id: 'lesson', person: 'kid', kind: 'school', label: 'Science', date: '2026-10-19', start: '08:00', end: '09:00' },
      { id: 'art', person: 'kid', kind: 'school', label: 'Art', date: '2026-10-19', start: '12:00', end: '13:00' },
      { id: 'early', person: 'adult', kind: 'work', label: 'Early shift', date: '2026-10-19', start: '07:35', end: '12:00' },
    ],
    events: [{ id: 'day', title: 'Library due date', start: '2026-10-19' }],
    todos: [
      { id: 'reply', title: 'Answer the school', kid: 'kid' },
      { id: 'paper', title: 'Send timesheet', person: 'adult' },
    ],
  };
  const page = today('2026-10-19T05:30:00Z', records, 'kid');
  assert.equal((page.match(/Science/g) || []).length, 1);
  assert.ok(card(page).includes('Alva · School'));
  assert.ok(card(page).includes('until ' + displayTime('09:00')));
  assert.ok(section(page, 'Later today').includes('Art'));
  assert.ok(section(page, 'All day').includes('Library due date'));
  assert.ok(page.includes('Answer the school'));
  assert.ok(!page.includes('Early shift') && !page.includes('Send timesheet'));
  const tomorrow = today('2026-10-18T20:00:00Z', records, 'kid');
  assert.ok(tomorrow.includes('Science'));
  assert.ok(tomorrow.includes('Tomorrow'));
  assert.ok(tomorrow.includes('Art'));
  assert.ok(card(tomorrow).includes('Science') && card(tomorrow).includes('Tomorrow'));
  assert.equal((tomorrow.match(/Science/g) || []).length, 1);
});

test('a quiet Friday shows the clear day, the overdue reply and the next occupied dates separately', () => {
  const page = today('2026-12-04T18:00:00Z', {
    events: [
      { id: 'game', title: 'Sunday game', start: '2026-12-06T09:00', place: 'West Hall',
        lastChange: { before: { place: 'East Hall' }, after: { place: 'West Hall' } } },
      { id: 'maybe', title: 'Possible Saturday game', start: '2026-12-05T10:00', status: 'tentative' },
      { id: 'late', title: 'Concert', start: '2026-12-09T19:00' },
    ],
    todos: [{ id: 'reply', title: 'Confirm bus seats', due: '2026-12-03' }],
  });
  assert.ok(page.includes('Nothing scheduled today'));
  assert.ok(page.includes('Needs attention') && page.includes('Confirm bus seats'));
  assert.ok(page.includes('Coming up') && page.includes('Sunday game') && page.includes('Concert'));
  assert.ok(page.includes('Venue moved from East Hall'));
  assert.ok(!page.includes('Possible Saturday game') && card(page).includes('Sunday game'));
  assert.equal((page.match(/Sunday game/g) || []).length, 1);
  for (const date of ['2026-12-04', '2026-12-06', '2026-12-09'])
    assert.ok(page.includes('data-action="planner-day" data-id="' + date + '"'));
});

test('today distinguishes completed commitments from open ones and shows deadlines for the selected person', () => {
  const page = today('2026-12-04T18:00:00Z', {
    events: [{ title: 'Dentist', id: 'dentist', start: '2026-12-04T09:00', end: '2026-12-04T10:30' }],
    todos: [
      { id: 'reply', title: 'Reply today', due: '2026-12-04', kid: 'kid' },
      { id: 'later', title: 'Review next month', due: '2027-01-03', kid: 'kid' },
      { id: 'other', title: 'Adult-only errand', due: '2026-12-04', kid: 'adult' },
    ],
  }, 'kid');
  assert.ok(page.includes('Finished for today') && section(page, 'Earlier today').includes('Dentist'));
  assert.ok(page.includes('Needs attention') && page.includes('Reply today'));
  assert.ok(!page.includes('Review next month') && !page.includes('Adult-only errand'));
});

test('the next commitment changes at the practical meeting minute and the widget can fall back to the active cup', () => {
  const date = '2026-10-17';
  const events = [
    { id: 'cup', title: 'Autumn Cup', start: date + 'T09:00', meet: '08:15', end: date + 'T12:00' },
    { id: 'lesson', title: 'Lesson', start: date + 'T10:00' },
    { id: 'maybe', title: 'Possible game', start: date + 'T08:10', status: 'tentative' },
  ];
  const rows = agenda({ events }, date, date);
  assert.equal(nextCommitment(rows, '2026-10-17T06:14:00Z', timezone)?.id, 'cup');
  assert.equal(nextCommitment(rows, '2026-10-17T06:15:00Z', timezone)?.id, 'lesson');
  const withoutLesson = rows.filter((row) => row.id !== 'lesson');
  assert.equal(nextCommitment(withoutLesson, '2026-10-17T06:15:00Z', timezone)?.id, 'cup');
  assert.equal(nextCommitment(withoutLesson, '2026-10-17T10:00:00Z', timezone), null);
  const page = today('2026-10-17T06:15:00Z', { events });
  assert.ok(card(page).includes('Meeting now') && card(page).includes('Autumn Cup'));
  assert.ok(card(page).includes('Starts ' + displayTime('09:00')));
  assert.ok(card(page).includes('Lesson'));
  assert.ok(!section(page, 'Later today').includes('Lesson'));
  assert.ok(section(page, 'Other events').includes('Possible game'));
  assert.ok(!section(page, 'In progress').includes('Possible game'));
});

test('the card follows a cup from meeting to play to finish and keeps simultaneous shifts visible', () => {
  const records = {events:[
    {id:'cup', title:'Autumn Cup', personIds:['kid'], meet:'08:15', start:'2026-10-17T09:00', end:'2026-10-17T12:00'},
    {id:'shift', title:'Long shift', personIds:['adult'], start:'2026-10-17T08:30', end:'2026-10-17T16:00'},
    {id:'next', title:'Choir', personIds:['kid'], start:'2026-10-18T10:00'},
  ]};
  const playing = today('2026-10-17T07:00:00Z', records);
  assert.match(card(playing), /In progress/);
  assert.match(card(playing), /Autumn Cup/);
  const next = playing.match(/class="panel next-panel"([\s\S]*?)<\/section>/)[1];
  assert.match(next, /Tomorrow/);
  assert.match(next, /Choir/);
  assert.equal(playing.match(/Choir/g).length, 1);
  assert.ok(card(playing).includes('until ' + displayTime('12:00')));
  assert.ok(card(playing).includes('Long shift'));
  const finished = today('2026-10-17T10:00:00Z', records, 'kid');
  assert.ok(card(finished).includes('Up next') && card(finished).includes('Tomorrow') && card(finished).includes('Choir'));
  assert.ok(section(finished, 'Earlier today').includes('Autumn Cup'));
});

test('the card supports all-day-only schedules and skips cancelled, tentative and declined events', () => {
  const events = [
    {id:'cancel', title:'Cancelled session', status:'cancelled', start:'2026-10-17T11:00'},
    {id:'maybe', title:'Possible session', status:'tentative', start:'2026-10-18T11:00'},
    {id:'declined', title:'Declined session', attend:'not', start:'2026-10-19T11:00'},
  ];
  assert.equal(card(today('2026-10-17T08:00:00Z', {events})), '');
  events.push({id:'fair', title:'Autumn fair', start:'2026-10-17'});
  const allDay = card(today('2026-10-17T08:00:00Z', {events}));
  assert.ok(allDay.includes('Autumn fair') && allDay.includes('All day') && allDay.includes('In progress'));
});

test('an active shift and tomorrow’s all-day event lead Today ahead of a later timed event', () => {
  const page = today('2026-10-19T13:00:00Z', {events:[
    {id:'shift', title:'Front desk', start:'2026-10-19T12:00', end:'2026-10-19T17:00'},
    {id:'trip', title:'School outing', start:'2026-10-20'},
    {id:'party', title:'Cinema evening', start:'2026-10-22T19:00'},
  ]});
  assert.match(card(page), /In progress/);
  assert.match(card(page), /Front desk/);
  const next = page.match(/class="panel next-panel"([\s\S]*?)<\/section>/)[1];
  assert.match(next, /School outing/);
  assert.match(next, /Tomorrow/);
  assert.equal(page.match(/School outing/g).length, 1);
});

test('a family morning features the next activity with kit, exceptional transport, the skipped practice and the booked work block', () => {
  const date = '2026-12-09';
  const records = familyMorning(date);
  const morning = today(date+'T05:16:00Z',records);
  const featured = card(morning);
  for (const text of ['Next activity','in 11 h','Handball','North Arena','Alva · PE · Gym clothes',
    'Alva · Bus home '+displayTime('15:30'),'Volleyball skipped','Robin · Work '+displayTime('14:00')+'–'+displayTime('21:15')])
    assert.ok(featured.includes(text),text);
  assert.ok(!featured.includes('Bus to school') && !featured.includes('Work overlap'));
  assert.ok(section(morning,'Later today').includes('Bus to school'));
  assert.ok(!card(today(date+'T05:16:00Z',records,'adult')).includes('Gym clothes'));
  assert.ok(card(today(date+'T05:16:00Z',records,'kid')).includes('Robin · Work'));
  const atSchool = today(date+'T08:30:00Z',records);
  assert.ok(card(atSchool).includes('Handball') && section(atSchool,'In progress').includes('PE'));
  const practice = card(today(date+'T16:30:00Z',records));
  assert.ok(practice.includes('Handball') && practice.includes('In progress') && practice.includes('1 h left'));
  assert.ok(practice.includes('Robin · At work until '+displayTime('21:15')));
  assert.ok(!practice.includes('Gym clothes') && !practice.includes('Bus home'));
  const ordinaryBus = structuredClone(records);
  ordinaryBus.timetable.find(row => row.id === 'return').start = '14:30';
  assert.ok(!card(today(date+'T05:16:00Z',ordinaryBus)).includes('Bus home'));
  const shortShift = {...records, timetable: records.timetable.filter(row => row.id !== 'handover')};
  assert.ok(!card(today(date+'T17:10:00Z',shortShift)).includes('Robin'));
  records.routine = [];
  assert.ok(card(today(date+'T05:16:00Z',records)).includes('Bus to school'));
});

test('a forwarded school concert keeps its name, venue and place on Today in both school views', () => {
  const date = '2026-12-09', data = familyMorning(date);
  for (const identity of [{ id: 'notice', source: 'email' }, { id: 'email-' + 'a'.repeat(64), source: 'manual' }]) {
    data.events = [{ ...identity, kind: 'school', personIds: ['kid'], title: 'School concert', place: 'Maple Hall',
      start: date + 'T13:00', end: date + 'T14:00' }];
    for (const schoolSchedule of ['slot', 'lessons']) {
      const page = shell({...data, now: date + 'T05:30:00Z'},
        { view: 'today', person: 'all', calendarPreferences: { schoolSchedule } });
      assert.match(card(page), /School concert/);
      assert.match(card(page), /Maple Hall/);
      assert.match(section(page, 'Later today'), /Handball/);
    }
  }
});

test('Today gives simultaneous activities and short hand-offs their own rows at their practical times', () => {
  const date = '2026-12-10';
  function activity(id, title, start, end, extra = {}) {
    return {id,title,personIds:['kid'],start:date+'T'+start,end:date+'T'+end,...extra};
  }
  const events = [
    activity('hand','Handball','16:30','18:00',{place:'Oak Hall'}),
    activity('basket','Basketball','17:00','18:15',{personIds:['adult'],place:'Elm Hall'}),
    activity('meet','Team photo','16:45','17:00',{meet:'16:30'}),
    activity('choir','Choir','18:30','19:15'),
    activity('dinner','Dinner','18:31','19:30'),
    activity('off','Called off','17:15','18:00',{status:'cancelled'}),
    activity('maybe','Possible fixture','17:00','18:00',{status:'tentative'}),
    activity('skip','Declined session','16:30','17:00',{attend:'not'}),
  ];
  const morning = today(date+'T06:00Z',{events});
  const featured = card(morning);
  assert.match(featured,/Upcoming activities/);
  for (const title of ['Handball','Basketball','Team photo','Choir']) {
    assert.ok(featured.includes(title), title);
    assert.equal(morning.split(title).length,2,title+' appears once');
  }
  for (const title of ['Dinner','Called off','Possible fixture','Declined session']) assert.ok(!featured.includes(title));
  for (const place of ['Oak Hall','Elm Hall']) assert.ok(featured.includes('aria-label="Directions to '+place+'"'));
  assert.ok(featured.includes('Alva · Oak Hall') && featured.includes('Robin · Elm Hall'));
  assert.ok(featured.includes('Starts '+displayTime('16:45')));
  assert.ok(!card(today(date+'T06:00Z',{events},'kid')).includes('Basketball'));
  assert.match(card(today(date+'T15:40Z',{events})), /Now and next/);
  const after = card(today(date+'T17:05Z',{events}));
  assert.ok(after.includes('Basketball') && !after.includes('Handball'));
});

test('an agenda line only promises a finish time when the notice gives one', () => {
  const events = [
    {id:'early', title:'Warm-up', start:'2026-12-10T16:30', end:'2026-12-10T18:00'},
    {id:'open', title:'Open hall', start:'2026-12-10T17:00'},
  ];
  const featured = card(today('2026-12-10T06:00Z',{events}));
  assert.ok(featured.includes('until '+displayTime('18:00')));
  assert.ok(!featured.includes('until '+displayTime('18:30')));
});

test('after the day ends the next school celebration leads the buses and keeps both bus entries in the agenda', () => {
  const date = '2026-12-11';
  const records = {
    timetable: people.map(p => ({id:'bus-'+p.id, person:p.id, kind:'school', date, label:'Bus to school', start:'07:00', end:'07:30'})),
    events:[{id:'ev-20261211-school-concert', source:'manual', kind:'school', personIds:['kid'], title:'Winter celebration',
      start:date+'T08:30', end:date+'T10:00', place:'School hall'}],
  };
  const page = shell({household:{timezone},people,now:'2026-12-10T21:40:00Z',...records},{view:'today',person:'all'});
  assert.match(card(page),/Winter celebration/);
  assert.match(card(page),/Tomorrow/);
  assert.doesNotMatch(card(page),/Bus to school/);
  assert.equal((page.match(/Bus to school/g)||[]).length,2);
});
