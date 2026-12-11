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

test('calendar events remain separate from each child’s timetable regardless of import ID or reply deadline', () => {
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
      assert.equal(group.schoolLessons.some(r => r.id === 'lab'),false);
      assert.deepEqual(itemFor(data,group.occurrenceId).schoolLessons.map(r => r.id),group.schoolLessons.map(r => r.id));
    }
    assert.deepEqual(rows.filter(r => r.collection === 'events').map(r => r.id).sort(), ['cancel','lab','notice','reply']);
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

test('a celebration in a dated timetable is visible beside lessons and a matching email confirms it once', async () => {
  const {planForward} = await import('../web/forwarded-updates.js');
  const {nearbyMailEvents} = await import('../web/notice-matches.js');
  const date = '2026-12-11', title = 'Lucia celebration at school';
  const family = {household:{timezone:'Europe/Stockholm'},people:[{id:'a',name:'Alex'}],events:[],routine:[],todos:[],timetable:[
    {id:'pe',label:'PE',kind:'school',day:5,person:'a',start:'08:10',end:'09:00',note:'Gym clothes'},
    {id:'art',label:'Art',kind:'school',day:5,person:'a',start:'09:00',end:'14:10'},
    {id:'concert',label:title,kind:'school',date,person:'a',start:'08:30',end:'10:00',place:'School hall'}]};
  const rows = visible(family,date,'a'), slot = rows.find(row=>row.schoolLessons);
  assert.deepEqual(slot.schoolLessons.map(row=>row.id),['pe','art']);
  const notice = rows.find(row=>row.title === title);
  assert.equal(notice.start,date+'T08:30');
  assert.equal(itemFor(family,notice.occurrenceId).id,'concert');
  const fields = {title,kind:'school',personIds:['a'],start:notice.start,end:notice.end,place:notice.place};
  const text = 'Lucia celebration at school for Alex on 11 December at 08:30.';
  const suggestions = nearbyMailEvents(family,text,'2026-12-07','office@school.example');
  assert.ok(suggestions.some(row=>row.id === notice.occurrenceId));
  assert.ok(!suggestions.some(row=>row.title === 'PE'));
  const [existing] = await planForward(text,{today:'2026-12-07',timezone:family.household.timezone,people:family.people},
    family,[{collection:'events',fields,warnings:[]}]);
  assert.equal(existing.id,notice.occurrenceId);
  assert.equal(existing.exists,true);
});

test('school notices from the email rules appear separately and retain their date, child and times', async () => {
  const {planForward} = await import('../web/forwarded-updates.js');
  const data = {...schedule,household:{timezone:'Europe/Stockholm'},people:[{id:'alva',name:'Alva'}],events:[],clubs:[],todos:[]};
  const context = {today:'2026-12-07',timezone:data.household.timezone,people:data.people};
  for (const text of [
    'Subject: Luciafirande\n\nLuciafirande för Alva fredag 11 december kl. 08:30–10:00 i skolans aula.',
    'Subject: School Lucia celebration\n\nLucia celebration for Alva on Friday 11 December from 08:30 to 10:00 at School Hall.',
  ]) {
    const [row] = await planForward(text,context,data);
    assert.equal(row.fields.kind,'school');
    assert.equal(row.fields.start,'2026-12-11T08:30');
    assert.equal(row.fields.end,'2026-12-11T10:00');
    assert.deepEqual(row.fields.personIds,['alva']);
    const saved = {...data,events:[{...row.fields,id:row.id}]};
    assert.equal(visible(saved,'2026-12-11','alva')[0].id,row.id);
    assert.equal((await planForward(text,context,saved))[0].exists,true);
  }
  const [club] = await planForward('Subject: Swim club Lucia\n\nLucia for Alva on 12 December at 09:00 at the pool.',context,data);
  assert.notEqual(club.fields.kind,'school');
});

test('a dated late start and no-PE notice affects only that child on that day', () => {
  const title = 'Winter assembly';
  const data = {...schedule,events:[{id:'letter',title,kind:'school',start:monday+'T08:30',personIds:['alva'],
    notes:'School starts at 08:30. Procession at 09:30. No PE. Bring a Chromebook.'}],
    timetable:[...schedule.timetable,{kind:'school',id:'pe',label:'PE (IDH)',day:1,personIds:['alva','theo'],start:'08:10',end:'09:10',note:'Bring gym kit.'}]};
  const rows = visible(data,monday);
  assert.equal(rows.find(r => r.schoolLessons && r.personIds.includes('alva')).start,monday+'T08:30');
  assert.equal(entries(data,monday,monday,'alva').some(r => r.id === 'pe'),false);
  assert.deepEqual(entries(data,monday,monday).find(r => r.id === 'pe').personIds,['theo']);
  assert.ok(rows.some(r => r.title === title));
  assert.ok(rows.some(r => r.id === 'travel'));
  assert.ok(entries(data,'2026-10-26','2026-10-26','alva').some(r => r.id === 'pe'));
  data.events[0].status = 'cancelled';
  assert.ok(entries(data,monday,monday,'alva').some(r => r.id === 'pe'));
});
