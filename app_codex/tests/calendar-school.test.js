import assert from 'node:assert/strict';
import test from 'node:test';
import { entries } from '../web/screens.js';
import { schoolDaySlots, schoolScheduleView } from '../web/calendar.js';
import { itemFor } from '../web/flows.js';

const monday = '2026-10-19';
const school = { kind: 'school', person: 'alva', day: 1 };
const schedule = {
  timetable: [
    { ...school, id: 'travel', label: 'Bus to school', start: '07:25', end: '07:55' },
    { ...school, id: 'studio', label: 'Business studies', start: '08:15', end: '12:00' },
    { ...school, id: 'reading', label: 'Library', start: '09:00', end: '09:30' },
    { ...school, id: 'project', label: 'Class visit', day: null, date: monday, start: '12:30', end: '14:00' },
    { ...school, id: 'theo-school', person: 'theo', label: 'School', start: '09:00', end: '13:00' },
    { kind: 'work', person: 'sam', day: 1, id: 'shift', label: 'Shift', start: '08:00', end: '16:00' },
  ],
  events: [], breaks: [],
};
const visible = (s, day, person) => schoolDaySlots(entries(s, day, day, person), person);

test('only generic transport inside this student’s school day joins the school slot', () => {
  const slot = (id, label, start, end, extra = {}) => ({ ...school, id, label, start, end, ...extra });
  const data = { ...schedule, timetable: [
    slot('outside', 'Transport', '07:00', '07:30'),
    slot('first', 'Science', '08:20', '09:40'),
    slot('out', 'Transport', '09:40', '10:20'),
    slot('lab', 'Workshop', '10:20', '11:40'),
    slot('back', 'Transport', '11:40', '12:00'),
    slot('last', 'Art', '12:00', '14:25'),
    slot('home', 'Bus home', '14:30', '15:00'),
    slot('early-bus', 'Bus home', '12:45', '13:15'),
    slot('another', 'Transport', '09:40', '10:20', { person: 'theo' }),
    slot('dated', 'Transport', '09:40', '10:20', { date: '2026-10-20', day: null }),
  ] };
  const rows = visible(data, monday);
  const day = rows.find(row => row.schoolLessons);
  assert.deepEqual(day.schoolLessons.map(row => row.id), ['first', 'out', 'lab', 'back', 'last']);
  assert.deepEqual(rows.filter(row => row !== day).map(row => row.id), ['outside', 'another', 'early-bus', 'home']);
  assert.equal(visible(data, '2026-10-20')[0].id, 'dated');
  const lessons = schoolScheduleView(entries(data, monday, monday, 'alva'), { schoolSchedule: 'lessons' }, 'alva');
  assert.deepEqual(lessons.rows.filter(row => row.title === 'Transport').map(row => row.id), ['outside','out','back']);
  assert.deepEqual(itemFor(data, day.id), day);
});

test('one slot per student combines weekly and dated lessons and keeps transport and work separate', () => {
  const rows = visible(schedule, monday);
  assert.deepEqual(rows.map(row => row.title), ['Bus to school', 'Shift', 'School', 'School']);
  const slot = rows.find(row => row.id === 'school-day:alva:' + monday);
  assert.equal(slot.start, monday + 'T08:15');
  assert.equal(slot.end, monday + 'T14:00');
  assert.deepEqual(slot.schoolLessons.map(row => row.id), ['studio', 'reading', 'project']);
  assert.deepEqual(itemFor(schedule, slot.occurrenceId), slot);
  assert.equal(itemFor(schedule, slot.schoolLessons[1].occurrenceId).id, 'reading');
  assert.deepEqual(visible(schedule, monday, 'theo').map(row => row.occurrenceId), ['school-day:theo:' + monday]);
  const holiday = { ...schedule, breaks: [{ id: 'break', label: 'Holiday', from: monday, to: monday, who: ['alva'] }] };
  const [dayOff, exception] = visible(holiday, monday, 'alva');
  assert.equal(dayOff.title, 'Holiday');
  assert.deepEqual(exception.schoolLessons.map(row => row.title), ['Class visit']);
  assert.equal(visible(holiday, monday, 'theo').length, 1);
});

test('a timetable supplied for one date collapses for that day and can be reopened from its stable link', () => {
  const timetable = schedule.timetable.filter(row => row.id === 'studio' || row.id === 'reading')
    .map(row => ({ ...row, date: monday, day: null }));
  const data = { ...schedule, timetable };
  const [slot] = visible(data, monday);
  assert.deepEqual(slot.schoolLessons.map(row => row.title), ['Business studies', 'Library']);
  assert.deepEqual(itemFor(data, slot.id), slot);
  assert.deepEqual(visible(data, '2026-10-26'), []);
});

test('shared classes group once per child while notices that need attention and return buses stay on the agenda', () => {
  const lesson = {id:'lab', title:'Lab', kind:'school', personIds:['alva','theo'],
    start:monday+'T10:00', end:monday+'T11:00'};
  const data = {...schedule, events:[lesson,
    {...lesson,id:'reply',title:'Permission needed',rsvpBy:monday},
    {...lesson,id:'cancel',title:'Cancelled lesson',status:'cancelled'},
    {...lesson,id:'notice',title:'School notice',start:monday,end:monday},
  ], timetable:[...schedule.timetable, {...school,id:'home',label:'Afternoon bus',start:'14:30',end:'15:00'}]};
  for (const person of ['all','alva','theo']) {
    const rows = visible(data,monday,person);
    const groups = rows.filter(r => r.schoolLessons);
    assert.equal(groups.length,person === 'all' ? 2 : 1);
    for (const group of groups) {
      assert.equal(group.schoolLessons.filter(r => r.id === 'lab').length,1);
      assert.deepEqual(itemFor(data,group.occurrenceId).schoolLessons.map(r => r.id),group.schoolLessons.map(r => r.id));
    }
    assert.deepEqual(rows.filter(r => r.collection === 'events').map(r => r.id).sort(), ['cancel','notice','reply']);
    assert.equal(rows.some(r => r.id === 'home'), person !== 'theo');
  }
});

test('school closures suppress weekly school and buses for the selected children and preserve dated exceptions and shifts', () => {
  const holiday = {id:'winter', label:'Winter break', from:'2026-12-18',to:'2027-01-06',who:[],personIds:['a']};
  const slots = [{id:'bus',kind:'school',day:5,label:'Bus home',personId:'a',start:'14:30',end:'15:00'},
    {id:'pe',kind:'school',day:5,label:'PE',personIds:['a','b'],start:'10:00',end:'11:00'},
    {id:'shift',kind:'work',day:5,label:'Shift',person:'adult',start:'13:00',end:'21:00'},
    {id:'visit',kind:'school',date:'2026-12-25',label:'Booked visit',person:'a',start:'12:00',end:'12:30'}];
  const data = {timetable:slots,breaks:[holiday],events:[]};
  const rows = day => entries(data,day,day).filter(r=>r.collection === 'timetable');
  assert.deepEqual(rows('2026-12-25').map(r=>[r.id,r.personIds]),[['pe',['b']],['visit',['a']],['shift',['adult']]]);
  assert.deepEqual(entries(data,'2026-12-25','2026-12-25','a').map(r=>r.id),['winter','visit']);
  assert.deepEqual(rows('2027-01-08').map(r=>r.id),['pe','shift','bus']);
  data.breaks = [{...holiday,from:'2026-12-25',to:undefined}];
  assert.deepEqual(rows('2026-12-25').map(r=>r.id),['pe','visit','shift']);
  data.breaks = [];
  data.events = [{id:'legacy',kind:'school',title:'Christmas break',start:holiday.from,end:holiday.to,personIds:['a']}];
  assert.deepEqual(rows('2026-12-25').map(r=>r.id),['pe','visit','shift']);
  data.events[0].title = 'Training during Christmas break';
  assert.deepEqual(rows('2026-12-25').map(r=>r.id),['pe','visit','shift','bus']);
});
