import { cleanFixtures, fixtureId, fixtureLimit, gamesPage, handballPage, publicUrl, readFixtureFile, savedFixture, teamMatches } from '../shared/fixture-source.js';
import { missingTeamSymbols } from '../shared/schedule-symbols.js';
import { isClubImage, normalizeName, symbolIndex } from '../shared/club-symbols.js';
import { loadFixtureLink, localFixturePreview, readPublicFile } from './fixture-links.js';
import { importLogoRows, resizedImage } from './club-symbols.js';
import { saveFile } from './file-export.js';
import { H, btn, displayDateTime, field, isOwner, options, selectField, submit } from './ui.js';

const scope = s => JSON.stringify([s.mode, s.user?.uid, s.household?.id]);
function check(s, expected) {
  if (!isOwner(s) || !s.household || scope(s) !== expected) throw Error('Open the schedule link again as the household owner.');
}
const clubNames = list => [...new Set(list.filter(Boolean))].sort((a,b) => a.localeCompare(b));
function officialFiles(url, expanded = false) {
  const league = url && handballPage(publicUrl(url));
  if (!league) return '';
  return '<details' + (expanded ? ' open' : '') + '><summary>Get the latest league files</summary><p>Open page 1 and save the JSON file from your browser. Repeat with the next page until a page contains fewer than 100 games. Choose the saved files together below.</p>' +
    selectField('League data page','leaguePage', options(Array.from({length:fixtureLimit/100},(_,i)=>[gamesPage(league,i+1),'Page '+(i+1)]),gamesPage(league,1))) +
    '<a class="button" data-league-file href="'+H(gamesPage(league,1))+'" target="_blank" rel="noopener noreferrer">Open league data</a></details>';
}
function picture(row,side) {
  const src = row[side+'Image'];
  return isClubImage(src) ? '<img alt="" width="26" height="26" style="object-fit:contain" src="'+H(src)+'">' : '';
}
export function fixtureImportView(s,m) {
  if (!isOwner(s)) return ['Import team fixtures','<p>The household owner can import team fixtures and crests.</p>'];
  if (m.name === 'fixture-import-done') return [m.crestsOnly ? 'Crests saved' : 'Fixtures imported', '<p>' + H(m.message) + '</p>' + btn('Done','close',{cls:'button primary'})];
  if (m.name === 'fixture-import-review') {
    const available = m.rows.filter(r=>!r.saved).length;
    return ['Review possible fixtures', '<form data-form="fixture-import-save">' +
      '<p>' + H([m.personName || 'Household',m.clubName].filter(Boolean).join(' · ')) + '. Choose the fixtures to add as possible events.</p>' +
      (m.note ? '<p class="hint">'+H(m.note)+'</p>' : '') +
      m.rows.map((r,i) => '<label class="email-item check-row"><input name="fixtureRow" type="checkbox" value="'+i+'" checked>' +
        '<span>'+picture(r,'home')+' '+picture(r,'away')+' <strong>'+H(r.title)+'</strong><br>'+H([displayDateTime(r.start),r.place,r.saved && 'Already on calendar'].filter(Boolean).join(' · '))+'</span></label>').join('') +
      '<div class="actions">' + submit(available ? 'Add selected fixtures' : 'Keep fixtures and save available crests') +
      (available && m.rows.some(r=>r.homeImage || r.awayImage) ? '<button class="button" type="submit" name="crests">Save crests only</button>' : '') +
      (!s.deviceOnly ? '<button class="button" type="submit" name="download" value="yes">Save selected for an offline phone</button>' : '') + '</div></form>'];
  }
  if (m.name === 'fixture-import-teams') {
    const names = clubNames(m.source.fixtures.flatMap(f=>[f.homeClub,f.awayClub,f.home,f.away]));
    const club = (s.clubs || []).find(c=>c.id === m.club);
    return ['Choose fixtures', '<form data-form="fixture-import-filter"><p>'+m.source.fixtures.length+' dated fixtures. Filter by a team or club to see its games.</p>' +
      (m.source.note ? '<p class="hint">'+H(m.source.note)+'</p>' : '') + field('Team or club in the source','query',{value:club?.short || '',placeholder:'All teams',attrs:'list="source-teams" maxlength="160"'}) +
      '<datalist id="source-teams">'+names.map(n=>'<option value="'+H(n)+'"></option>').join('')+'</datalist>' +
      selectField('Who is playing?','person',options([['','Household'],...(s.people || []).map(p=>[p.id,p.name])],'')) +
      field('Club on your calendar (optional)','clubName',{value:club?.name || '',attrs:'list="fixture-clubs" maxlength="160"'}) +
      '<datalist id="fixture-clubs">'+(s.clubs || []).map(c=>'<option value="'+H(c.name)+'"></option>').join('')+'</datalist>' +
      '<small class="hint">A new club name creates a club when you add the fixtures.</small>' +
      (m.source.fixtures.some(f=>f.homeImage || f.awayImage || (!s.deviceOnly && (f.homeLogo || f.awayLogo))) ? '<label class="check-row"><input type="checkbox" name="logos" checked>Include available team crests</label>' : '') +
      submit('Review fixtures')+'</form>' + officialFiles(m.url)];
  }
  const entry = !s.deviceOnly ? field('Public schedule link','url',{type:'url',value:m.url || '',placeholder:'https://…'}) : '';
  return ['Import team fixtures', '<form data-form="fixture-import-read">' +
    (s.deviceOnly ? '<p>Choose an .ics calendar, a league fixture file or a file saved with “Save selected for an offline phone” in the KinDay web app.</p>' :
      '<p>Paste a public competition, club calendar or iCalendar link. You’ll choose which games and crests to keep.</p>') + entry +
    (m.problem ? '<p role="status">'+H(m.problem)+'</p>' : '') +
    (m.problem ? officialFiles(m.url,true) : '') +
    '<label class="field">Fixture files (.ics or .json)<input name="files" type="file" accept=".json,.ics,text/calendar,application/json" multiple></label>' + submit('Read fixtures') + '</form>'];
}

async function collectImages(rows,offline) {
  const sources = [...new Set(rows.flatMap(r=>['home','away'].map(side=>!r[side+'Image'] && r[side+'Logo'])).filter(Boolean))].slice(0,80);
  const images = new Map();
  if (!offline) {
    const deadline = Date.now() + 14_000;
    async function worker() {
      while (sources.length && Date.now() < deadline) {
        const source = sources.shift();
        try {
          const image = await resizedImage(await readPublicFile(source, 512_000));
          if (isClubImage(image)) images.set(source,image);
        } catch { /* A missing or unreadable crest never blocks its fixture. */ }
      }
    }
    await Promise.all(Array.from({length:4},worker));
  }
  return rows.map(f => ({...f,homeImage:f.homeImage || images.get(f.homeLogo),awayImage:f.awayImage || images.get(f.awayLogo)}));
}
function logoRows(rows,sport) {
  const crests = new Map();
  for (const f of rows) for (const side of ['home','away']) {
    const image = f[side+'Image'];
    if (!isClubImage(image) || !f[side]) continue;
    const aliases = crests.get(image) || new Set();
    aliases.add(f[side]);
    if (f[side+'Club']) aliases.add(f[side+'Club']);
    crests.set(image,aliases);
  }
  return [...crests].map(([image,names])=>({sport,image,names:[...names]}));
}
export async function makeFixtureRecords(s, rows, {clubName, person, sport, query}) {
  const records = [], logos = logoRows(rows,sport);
  let club = (s.clubs || []).find(c => normalizeName(c.name) === normalizeName(clubName));
  if (clubName) {
    const resolveCrest = symbolIndex(logos);
    const crest = [club?.logoName,clubName,club?.short].filter(Boolean).map(name=>resolveCrest(name,sport)).find(Boolean);
    if (!club) {
      const id = await fixtureId('club:' + normalizeName(sport) + ':' + normalizeName(clubName));
      const fields = {name:clubName, sport, ...(crest ? {symbol:crest.image} : {})};
      club = {id,...fields};
      records.push({collection:'clubs',id,fields});
    } else if (club.symbol == null && crest) records.push({collection:'clubs',id:club.id,expectedName:club.name,fillSymbol:true,fields:{symbol:crest.image}});
  }
  const events = [];
  for (const f of rows) {
    const id = await fixtureId(f.key);
    const fields = {title:f.title, start:f.start, kind:'match', status:'tentative', ...(f.end ? {end:f.end} : {}),
      ...(f.place ? {place:f.place} : {}), ...(club ? {club:club.id} : {}), ...(person ? {personIds:[person]} : {})};
    if (f.home && f.away) {
      fields.games = [{home:f.home,away:f.away,time:f.start.slice(11) || 'TBA',place:f.place || ''}];
      const teamQuery = normalizeName(query || clubName);
      if (teamQuery) {
        const side = ['home','away'].find(side => [f[side],f[side+'Club']].some(n => normalizeName(n).includes(teamQuery)));
        if (side) fields.team = f[side];
      }
    }
    events.push({...fields,id});
    if (!savedFixture(s.events || [],f,id)) records.push({collection:'events',id,fields});
  }
  records.push(...await missingTeamSymbols(events,club ? [club] : [],logos,s.teamSymbols || []));
  return {records, logos};
}
export async function submitFixtureImport({s,store,m,open,notify},form,submitter) {
  const expected = m.scope || scope(s);
  check(s,expected);
  const fd = new FormData(form), zone = s.household.timezone;
  if (form.dataset.form === 'fixture-import-read') {
    const files = [...form.elements.files.files];
    let source, url;
    if (files.length) {
      if (files.length > 12 || files.reduce((total,f)=>total+f.size,0) > 16_000_000) throw Error('Choose up to 12 fixture files totalling at most 16 MB.');
      const sources = [];
      for (const file of files) sources.push(await readFixtureFile(await file.text(),zone));
      source = cleanFixtures({ sport:sources[0].sport, fixtures:sources.flatMap(g=>g.fixtures), note:sources.map(g=>g.note).filter(Boolean).join(' ') });
    } else {
      if (s.deviceOnly) throw Error('Choose a fixture file to open on this phone.');
      url = publicUrl(fd.get('url'));
      try { source = await loadFixtureLink(url,zone); }
      catch (err) {
        check(s,expected);
        let problem = 'KinDay could not read this link. Choose a downloadable calendar (.ics) or league fixture file. '+(err instanceof TypeError ? '' : err.message);
        if (handballPage(url)) {
          problem = localFixturePreview() ?
            ((err instanceof TypeError || err.name === 'TimeoutError' ? 'The local preview could not finish reading the league.' : err.message) + ' Use the official match files below.') :
            'This league could not be read directly. On your Mac, use Open KinDay.command to import the link with crests, or choose the official match files here.';
        }
        open({name:'fixture-import', id:m.id, url:url.href, problem},true);
        return;
      }
    }
    check(s,expected);
    open({name:'fixture-import-teams', source, scope:expected, club:m.id, url:url?.href});
    return;
  }
  if (form.dataset.form === 'fixture-import-filter' && m.name === 'fixture-import-teams') {
    const query = String(fd.get('query') || '').trim(), person = String(fd.get('person') || ''), clubName = String(fd.get('clubName') || '').trim();
    const personName = (s.people || []).find(p=>p.id === person)?.name;
    if (person && !personName) throw Error('Choose a current household profile.');
    let rows = m.source.fixtures.filter(f=>teamMatches(f,query));
    if (!rows.length) throw Error('No fixtures match that team or club. Try a shorter name.');
    if (rows.length > 120) throw Error('More than 120 fixtures match. Enter a club or team name to narrow the list.');
    if (fd.has('logos')) rows = await collectImages(rows,s.deviceOnly);
    else rows = rows.map(r=>({...r,homeImage:'',awayImage:''}));
    rows = await Promise.all(rows.map(async r=>({...r,saved:Boolean(savedFixture(s.events || [],r,await fixtureId(r.key)))})));
    const missed = fd.has('logos') && rows.some(r=>r.homeLogo && !r.homeImage || r.awayLogo && !r.awayImage);
    check(s,expected);
    open({name:'fixture-import-review',rows,scope:expected,person,personName,clubName,query,sport:m.source.sport,
      note:[m.source.note,missed && 'Some crests could not be saved. You can upload those images in the club directory.'].filter(Boolean).join(' ')});
    return;
  }
  if (m.name !== 'fixture-import-review') throw Error('Review the fixtures first.');
  const selected = new Set(fd.getAll('fixtureRow'));
  const rows = m.rows.filter((r,i)=>selected.has(String(i)));
  if (!rows.length) throw Error('Choose at least one fixture.');
  if (submitter?.name === 'download') {
    const fixtures = rows.map(({saved,homeLogo,awayLogo,...r})=>r);
    if (await saveFile(new Blob([JSON.stringify({format:'kinday-fixtures',version:1,sport:m.sport,timezone:zone,fixtures})],{type:'application/json'}),'kinday-fixtures.json')) notify('Fixture file saved.');
    return;
  }
  if (s.mode === 'firebase' && !s.localFamily && !s.online) throw Error('Connect to add fixtures to the shared household.');
  if (m.person && !s.people.some(p=>p.id === m.person)) throw Error('The selected person has changed. Choose the profile again.');
  const {records,logos} = await makeFixtureRecords(s,rows,m);
  check(s,expected);
  const crestsOnly = submitter?.name === 'crests';
  if (crestsOnly && !logos.length) throw Error('The selected fixtures have no available crests.');
  const addedLogos = logos.length ? await importLogoRows(s,logos) : null;
  check(s,expected);
  const writes = crestsOnly ? records.filter(record=>record.collection === 'clubs') : records;
  const result = writes.length ? await store.importSchedule(writes) : {};
  check(s,expected);
  if (crestsOnly) {
    open({name:'fixture-import-done', crestsOnly:true, message:logos.length + (logos.length === 1 ? ' team crest is' : ' team crests are') + ' in the symbol library on this device.'},true);
    return;
  }
  const count = records.filter(r=>r.collection === 'events').length;
  const message = [(result.existing || result.conflicts) ? 'Import complete. Existing calendar entries were preserved.' :
    count ? count + (count === 1 ? ' possible fixture added.' : ' possible fixtures added.') : 'All selected fixtures were already on your calendar.',
    addedLogos?.added && (addedLogos.added + (addedLogos.added === 1 ? ' crest added.' : ' crests added.'))].filter(Boolean).join(' ');
  open({name:'fixture-import-done', message},true);
}
