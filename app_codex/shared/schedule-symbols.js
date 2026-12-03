import { fixtureTeamNames, normalizeName, symbolIndex, withAssignedSymbols } from './club-symbols.js';

// Scope the shared images to names that actually appear in the household schedule.
// The rest of the imported library can remain on the device.
export async function missingTeamSymbols(events, clubs, catalog, saved = []) {
  if (!catalog.length || !events.length) return [];
  const match = symbolIndex(catalog);
  const householdMatch = symbolIndex(withAssignedSymbols([], clubs));
  const clubSports = new Map(clubs.map(c => [c.id, c.sport]));
  const keyOf = (name, sport) => JSON.stringify([normalizeName(sport), normalizeName(name)]);
  const known = new Set(saved.map(s => keyOf(s.name, s.sport)));
  const needed = new Map();
  for (const event of events) {
    const sport = clubSports.get(event.club);
    for (const name of fixtureTeamNames(event, label => match(label, sport))) {
      if (name.length > 280) continue;
      const logo = match(name, sport);
      if (!logo || householdMatch(name, sport)?.image === logo.image) continue;
      const key = keyOf(name, logo.sport);
      if (!known.has(key) && !needed.has(key))
        needed.set(key, { name, sport: logo.sport, symbol: logo.image });
    }
  }
  return Promise.all([...needed].map(async ([key, fields]) => {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
    const id = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
    return { collection: 'teamSymbols', id, fields };
  }));
}
