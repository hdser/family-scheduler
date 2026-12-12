import { normalizeName } from './club-symbols.js';

// School platforms put the distribution list in the body, even when Gmail's To is blank.
// Read the family's own school roster locally. Only matching profile IDs leave this function.
export function schoolAudience(text, people = [], clubs = []) {
  const body = text.split(/^(?:On .+ wrote:|Den .+ skrev .+:)/imu)[0];
  const lines = [...body.matchAll(/^\s*(?:sent to|(?:meddelandet\s+)?(?:skickat|skickades) till(?: följande grupper)?)\s*:\s*([^\r\n]+)/gimu)];
  if (lines.length !== 1) return;
  const groups = normalizeName(lines[0][1]).split(' ').filter(token => /^\d{1,2}[a-z]$/.test(token));
  if (!groups.length) return;
  const schools = clubs.filter(club => /\b(?:school|skola)\b/u.test(normalizeName([club.short,club.sport].join(' '))));
  const school = schools.length === 1 ? schools[0] : undefined;
  const personIds = new Set();
  for (const entry of (school?.team || '').split(/[·,;|/\n]/u)) {
    const words = normalizeName(entry).split(' ');
    if (!groups.includes(words.at(-1))) continue;
    const name = words.slice(0,-1).join(' ');
    const children = people.filter(person => person.kind !== 'adult' &&
      [normalizeName(person.name),normalizeName(person.name).split(' ')[0]].includes(name));
    if (children.length === 1) personIds.add(children[0].id);
  }
  return {personIds:[...personIds]};
}
