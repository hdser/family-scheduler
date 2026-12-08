import { persons } from '../shared/schedule.js';

// Google accepts a palette ID for event colors. Its rendered shades vary by theme.
const eventColors = ['7986cb','33b679','8e24aa','e67c73','f6bf26','f4511e','039be5','616161','3f51b5','0b8043','d50000'];
const defaults = ['11','10','9','6','3'];
function tone(hex) {
  const [r,g,b] = hex.match(/../g).map(channel => parseInt(channel,16)/255);
  const high = Math.max(r,g,b), low = Math.min(r,g,b), range = high-low;
  const hue = !range ? 0 : high === r ? (g-b)/range : high === g ? 2+(b-r)/range : 4+(r-g)/range;
  return {hue:(hue/6+1)%1, saturation:high ? range/high : 0, value:high};
}
const tones = eventColors.map(tone);
function profileColor(person, index) {
  const color = person.color || person.colour;
  if (!/^#[a-f0-9]{6}$/i.test(color || '')) return defaults[index % defaults.length];
  const target = tone(color.slice(1));
  if (target.saturation < 0.12) return '8';
  let best = Infinity, chosen;
  tones.forEach((candidate,i) => {
    if (!candidate.saturation) return;
    const hue = Math.abs(target.hue-candidate.hue);
    const distance = 16*Math.min(hue,1-hue)**2 + 0.10*(target.saturation-candidate.saturation)**2 + 0.07*(target.value-candidate.value)**2;
    if (distance < best) { best = distance; chosen = String(i+1); }
  });
  return chosen;
}

const group = ids => ids.length === 1 ? ids[0] : null;
export function boardPalette(entries, data) {
  const owners = new Map();
  for (const [prefix,rows] of [['ev:',data.events],['r:',data.routine]]) {
    for (const row of rows || []) owners.set(prefix+row.id,group(persons(row)));
  }
  const counts = new Map();
  for (const entry of entries) {
    if (!/^(?:[1-9]|10|11)$/.test(entry.colorId || '')) continue;
    const tag = /\[team-sheet:(ev:[^\]\r\n]+|r:[^\]\r\n]+:\d{4}-\d{2}-\d{2})\]/.exec(entry.description || '');
    if (!tag) continue;
    const key = tag[1].startsWith('r:') ? tag[1].slice(0,-11) : tag[1];
    if (!owners.has(key)) continue;
    const id = owners.get(key);
    if (!counts.has(id)) counts.set(id,new Map());
    const colors = counts.get(id);
    colors.set(entry.colorId,(colors.get(entry.colorId) || 0)+1);
  }
  // One manually recolored fixture should not redefine a whole person's season.
  return new Map([...counts].map(([id,colors]) => [id,[...colors].sort((a,b)=>b[1]-a[1] || Number(a[0])-Number(b[0]))[0][0]]));
}

export function familyCalendarStyle(people, boardColors) {
  const profiles = new Map(people.map((p,i) => [p.id,{name:p.name,color:profileColor(p,i),chosen:p.useProfileColor === true}]));
  return row => {
    const id = group(row.personIds), person = profiles.get(id);
    const colorId = person?.chosen ? person.color : boardColors.get(id) || person?.color || '8';
    return {summary:(person?.name || 'Family') + ' · ' + row.title, colorId};
  };
}
