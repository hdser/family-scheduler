import assert from 'node:assert/strict';
import test from 'node:test';
import { parseEventDescription, hasRepeatPattern } from '../shared/event-description.js';
import { agenda } from '../shared/schedule.js';

const context = {
  today: '2026-10-17', selectedDate: '2026-12-24',
  people: [{ id: 'a', name: 'Alva' }, { id: 't', name: 'Theo' }, { id: 's', name: 'Sam' }],
};
const parse = (input, overrides = {}) => parseEventDescription(input, { ...context, ...overrides });
const training = 'Every Monday starting next week and till end of February, there is Handball training between 16 and 18:30 for Alva, club Fjord HC';

test('a described training season has a name, person, club and 19 Mondays across the year boundary', () => {
  const d = parse(training);
  assert.deepEqual(d, {
    title: 'Handball training', kind: 'training', place: '', clubName: 'Fjord HC', personIds: ['a'], needsReview: [],
    start: '2026-10-19T16:00', end: '2026-10-19T18:30',
    recurrence: { frequency: 'weekly', day: 1, from: '2026-10-19', to: '2027-02-28' },
  });
  const calendar = { routine: [{ id: 'training', label: d.title, start: d.start.slice(11),
    end: d.end.slice(11), personIds: d.personIds, ...d.recurrence }] };
  const rows = agenda(calendar, '2026-10-12', '2027-03-08', 'a');
  assert.equal(rows.length, 19);
  assert.equal(rows[0].start, '2026-10-19T16:00');
  assert.equal(rows.at(-1).start, '2027-02-22T16:00');
  for (const row of rows) {
    assert.equal(new Date(row.date + 'T12:00Z').getUTCDay(), 1);
    assert.equal(row.start.slice(11), '16:00');
    assert.equal(row.end.slice(11), '18:30');
    assert.equal(row.occurrenceId, 'r:training:' + row.date);
  }
  assert.deepEqual(agenda(calendar, '2026-10-19', '2026-10-26', 't'), []);
});

for (const [description, expected] of [
  ['Night shift for Sam every Friday from 22:00 to 06:00, starting 2026-12-18 through 2027-01-08 at Cedar Hall',
    ['Night shift', '2026-12-18T22:00', '2026-12-19T06:00', 5, '2027-01-08', 'Cedar Hall', ['s'], 'work']],
  ['Every Wednesday Theo has chess from 5 to 6pm at Town Hall, through March',
    ['Chess', '2026-10-21T17:00', '2026-10-21T18:00', 3, '2027-03-31', 'Town Hall', ['t'], 'other']],
  ['On Wednesdays Alva has swimming from 17:00 to 18:00 at North Pool',
    ['Swimming', '2026-10-21T17:00', '2026-10-21T18:00', 3, null, 'North Pool', ['a'], 'training']],
  ['Training every Mon 16–18 for Alva',
    ['Training', '2026-10-19T16:00', '2026-10-19T18:00', 1, null, '', ['a'], 'training']],
  ['Choir practice for Alva and Theo each Thurs at seven pm until further notice',
    ['Choir practice', '2026-10-22T19:00', null, 4, null, '', ['a', 't'], 'other']],
  ['Music lesson every Friday for 3 weeks at noon',
    ['Music lesson', '2026-10-23T12:00', null, 5, '2026-11-06', '', [], 'other']],
  ['School tutoring weekly starting Monday, January 4 at 4pm until 5pm',
    ['School tutoring', '2027-01-04T16:00', '2027-01-04T17:00', 1, null, '', [], 'school']],
  ['Monday nights, basketball for Alva at 19:00',
    ['Basketball', '2026-10-19T19:00', null, 1, null, '', ['a'], 'training']],
  ['Starting next week until end of February, Monday training at 19:00',
    ['Training', '2026-10-19T19:00', null, 1, '2027-02-28', '', [], 'training']],
  ['Chess club on Mondays at 17:00 until 22 February 2027 at North Hall',
    ['Chess club', '2026-10-19T17:00', null, 1, '2027-02-22', 'North Hall', [], 'other']],
]) {
  test(description, () => {
    const d = parse(description);
    assert.deepEqual([d.title, d.start, d.end, d.recurrence?.day, d.recurrence?.to, d.place, d.personIds, d.kind], expected);
    assert.equal(d.recurrence.from, d.start.slice(0, 10));
    assert.deepEqual(d.needsReview, []);
  });
}

test('relative series use the household day and ISO weeks, including leap-year February', () => {
  const { recurrence } = parse(training, { today: '2027-11-01' });
  assert.deepEqual(recurrence, { frequency: 'weekly', day: 1, from: '2027-11-08', to: '2028-02-29' });
  assert.equal(parse('Choir every Monday starting this week at 6pm').recurrence.from, '2026-10-12');
  const sunday = parse('Every Sunday next week dinner at 16:00');
  assert.equal(sunday.start, '2026-10-25T16:00');
  const scheduled = parse('Reading every Monday from January 12, 2027 to February 12, 2027 at 17:00');
  assert.deepEqual(scheduled.recurrence, { frequency: 'weekly', day: 1, from: '2027-01-18', to: '2027-02-12' });
});

test('club labels preserve what was typed and stay separate from a location or an activity name', () => {
  for (const input of [
    'Handball training every Monday at North Arena for Alva at 16:00, club fjord HC',
    'Club: fjord HC, handball training every Monday at 16:00 at North Arena for Alva',
    'Handball training every Monday at 16:00 with club fjord HC at North Arena for Alva',
  ]) {
    const { clubName, place, title, personIds } = parse(input);
    assert.deepEqual([clubName, place, title, personIds], ['fjord HC', 'North Arena', 'Handball training', ['a']], input);
  }
  assert.equal(parse('Book club for Theo on Wednesdays at 5pm').clubName, undefined);
  for (const [title, kind] of [['Handball match', 'match'], ['Winter cup', 'tournament'], ['Piano practice', 'other'], ['Board game', 'other']]) {
    assert.equal(parse(title + ' every Thursday at 5pm').kind, kind, title);
  }
});

test('unrepresentable rules request clarification and retain the description', () => {
  for (const input of [
    'Board games every other Friday at 19:00', 'Night shift every 2 weeks for Sam',
    'Every Monday and Thursday practice for Theo at 16:00', 'Weekly swimming at 18:00',
    'Practice every Monday through the school holidays', 'Swimming every Monday except holidays',
    'Night shift every Friday in January at 20:00', 'School practice every Monday until 5/6 at noon',
    'Practice every Monday from 2026-10-19 through 2026-10-15', 'Practice every Monday until 2027-02-30',
    'Swimming every Monday starting 2026-10-19 starting 2026-10-26',
    'Math every Wednesday at 10:00 and 16:00', 'Lunch every Monday and a concert tomorrow',
    'Reading every 2nd Monday', 'Guitar alternate Monday', 'Basketball every M/W at 16:00',
    'Sports every Monday, skipping summer break', 'Practice every Monday for the next three months',
    'Training every Monday October to February 16:30–18:00', 'Practice Monday and Thursday until end of February',
    'Dentist every month on the first Friday', 'Practice on weekdays', 'Lunch weekly during term',
    'Practice every Monday for three months', 'School every Monday through March and until further notice',
  ]) {
    assert.ok(hasRepeatPattern(input), input);
    const draft = parse(input);
    assert.ok(draft.recurrenceIssue, input);
    assert.ok(draft.needsReview.includes(draft.recurrenceIssue), input);
    assert.equal(draft.recurrence, undefined, input);
    assert.equal(draft.notes, input, input);
  }
});

test('a single weekday or a club activity can still describe a one-off', () => {
  for (const input of ['Game for Alva next Monday 16:00', 'Book club on Tues at noon', 'Party tomorrow at 4pm']) {
    assert.equal(hasRepeatPattern(input), false, input);
    const draft = parse(input);
    assert.equal(draft.recurrence, undefined, input);
    assert.equal(draft.recurrenceIssue, undefined, input);
    assert.deepEqual(draft.needsReview, [], input);
  }
});

test('ending two weekly activities preserves the final Sunday and earlier sessions', async () => {
  const {asksToEndSeries,endingCandidates,endingEdit,finalSession} = await import('../shared/series-endings.js');
  const {reviewSeriesEndings} = await import('../web/series-endings.js');
  const {agenda} = await import('../shared/schedule.js');
  const text = 'The swimming events for Alex ended this week and for Jo this Sunday is the last one. Update the schedule';
  const s = {now:'2026-12-11T08:00:00Z',household:{id:'family',timezone:'Europe/Stockholm'},user:{uid:'user'},people:[
    {id:'a',name:'Alex'},{id:'j',name:'Jo'}],routine:[
    {id:'crawl',label:'Swimming · Crawl 1',kid:'a',day:1,start:'19:30',end:'20:15'},
    {id:'lessons',label:'Simträning · Sjöstjärnor',personIds:['j'],day:7,start:'11:15',end:'12:00',to:'2027-01-31'},
    {id:'volley',label:'Volleyball',personIds:['a'],day:1,start:'16:45',end:'18:00'},
    {id:'shared',label:'Swimming',personIds:['a','other'],day:5,start:'18:00',end:'19:00'}]};
  assert.equal(asksToEndSeries(text),true);
  assert.equal(asksToEndSeries('Create a swimming class that starts today and ends next week'),false);
  assert.equal(asksToEndSeries('The match ends on Sunday'),false);
  for (const [mode,provider] of [['rules'],['personal','anthropic']]) {
    const m = await reviewSeriesEndings(s,text,{mode,provider,key:'fixture-key'},async (_url,opts)=>{
      const body = JSON.parse(opts.body);
      const context = JSON.parse(body.messages[0].content[0].text);
      assert.deepEqual(context.weeklySeries.map(r=>r.activity),['Swimming · Crawl 1','Simträning · Sjöstjärnor']);
      assert.ok(!opts.body.includes('Volleyball'));
      return Response.json({stop_reason:'tool_use',content:[{type:'tool_use',name:'end_weekly_series',
        input:{changes:[{series:1,through:'2026-12-11',certain:true},{series:2,through:'2026-12-13',certain:true}]}}]});
    });
    assert.deepEqual(m.rows.map(r=>[r.original.id,r.date,r.selected]),[['crawl','2026-12-07',true],['lessons','2026-12-13',true]]);
    const changed = structuredClone(s);
    for(const row of m.rows) {
      const current = changed.routine.find(r=>r.id===row.original.id);
      Object.assign(current,endingEdit(current,row.original,row.date));
      assert.equal(endingEdit(current,row.original,row.date),current);
    }
    const ids = (from,to)=>agenda(changed,from,to).map(r=>r.id);
    assert.ok(ids('2026-12-07','2026-12-07').includes('crawl'));
    assert.ok(ids('2026-12-13','2026-12-13').includes('lessons'));
    assert.ok(!ids('2026-12-14','2026-12-20').includes('crawl'));
    assert.ok(!ids('2026-12-14','2026-12-20').includes('lessons'));
    assert.ok(ids('2026-12-14','2026-12-20').includes('volley'));
    assert.throws(()=>endingEdit({...s.routine[0],to:'2026-12-15'},m.rows[0].original,m.rows[0].date),/changed/);
  }
  assert.equal(finalSession(endingCandidates(s,text,'2026-12-11')[0],'bad date'),'');
  const mismatch = await reviewSeriesEndings(s,'For Alex this Sunday is the last swimming session.',{mode:'rules'});
  assert.equal(mismatch.rows[0].selected,false);
  assert.equal(asksToEndSeries('This Sunday is not the last one.'),false);
  const fall = await reviewSeriesEndings(s,'The swimming sessions for Alex ended last week.',{mode:'rules'});
  assert.equal(fall.rows[0].date,'2026-11-30');
  const ambiguous = await reviewSeriesEndings({...s,routine:[...s.routine,{...s.routine[0],id:'swim2',day:3}]},text,{mode:'rules'});
  assert.ok(ambiguous.rows.filter(row=>row.original.people.includes('a')).every(row=>!row.selected));
  const noMatch = await reviewSeriesEndings(s,'Tennis for Alex ended this week.',{mode:'rules'});
  assert.deepEqual(noMatch.rows,[]);
  assert.deepEqual(noMatch.missing,['Alex']);
});
