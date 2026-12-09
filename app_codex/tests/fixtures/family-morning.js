// The unit journey runs on Wednesday. The interactive demo clock falls on Saturday.
export function familyMorning(date) {
  const day = new Date(date + 'T12:00Z').getUTCDay() || 7;
  const practice = { day, kid: 'kid', start: '17:00', end: '18:30', place: 'North Arena' };
  const school = { person: 'kid', kind: 'school', day };
  const shift = { person: 'adult', kind: 'work', day };
  return {
    household: { id: 'example', name: 'Example family', timezone: 'Europe/Stockholm' },
    people: [
      { id: 'kid', name: 'Alva', kind: 'kid', color: '#8a1c3f' },
      { id: 'adult', name: 'Robin', kind: 'adult', color: '#eeee44' },
    ],
    routine: [
      { ...practice, id: 'handball', label: 'Handball', club: 'north' },
      { ...practice, id: 'volley', label: 'Volleyball', yieldsTo: 'handball' },
    ],
    timetable: [
      { ...school, id: 'out', label: 'Bus to school', start: '08:00', end: '08:30' },
      { ...school, id: 'pe', label: 'PE', start: '09:00', end: '10:15', note: 'Gym clothes' },
      ...[1, 2].map(day => ({ ...school, day, id: 'home' + day, label: 'Bus home', start: '14:30', end: '15:00' })),
      { ...school, id: 'return', label: 'Bus home', start: '15:30', end: '16:00' },
      { ...shift, id: 'shift', label: 'Reception', start: '14:00', end: '18:00' },
      { ...shift, id: 'handover', label: 'Handover', start: '18:00', end: '21:15' },
    ],
    clubs: [{ id: 'north', name: 'Northside', short: 'NH', sport: 'Handball' }],
    events: [{ id: 'tent', title: 'Unconfirmed game', status: 'tentative', start: date + 'T07:15' }],
    todos: [], breaks: [], inbox: [], members: [], settings: {},
  };
}
