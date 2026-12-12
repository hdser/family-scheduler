import { parseEventDescription, hasRepeatPattern } from './event-description.js';
import { emailDates } from './email-dates.js';
import { normalizeName } from './club-symbols.js';
import { validDate } from './records.js';

const activity = /(?:\b(?:cup|match|games?|meet(?:ing)?|practice|training|party|picnic|shift|duty|tournament|tävling|assembly|concert|trip|camp|race|gala|lesson|tryout|workshop|competition|class|uppvisning|utflykt|skolavslutning|föräldramöte|övning|samling|matchen|turnering(?:en)?|träning(?:en)?|träff|kiosk(?:en)?|bemanning|arbetspass|spelpass|funktionär|sekretariat|spelas|spelar)\b|[\p{L}-]+(?:cup(?:en)?|spelen|turnering|match|träning|pass|festival)\b)/iu;
const deadline = /\b(?:rsvp|reply by|please reply|respond by|register by|sign up by|registration deadline|payment due|deadline|svara?|osa|o\.s\.a\.?|anmäl(?:an|a|er| dig)?|meddela|betala|bekräfta)\b/iu;
const deadlineTiming = /\b(?:by|before|no later than|deadline|due|senast|före|innan|rsvp|osa)\b/iu;
const changed = /(?:\b(?:cancelled|canceled|postponed|rescheduled|moved (?:to|from)|inställd\w*|inställt|flyttas|flyttat\w*|uppskjuten|ändrad tid)\b)/iu;
const tentative = /\b(?:possible|tentative|provisional|preliminär\w*|eventuellt|möjligen)\b/iu;
const optional = /\b(?:optional|voluntary|choose a shift|shifts available|frivillig\w*|valfri\w*|välj ett pass)\b/iu;
const shifts = /(?:\b(?:shift|kiosk(?:en)?|duty|bemanning|sekretariat|funktionär)\b|(?:kiosk|arbets|funktionärs|caf[ée]|sekretariats|volontär)pass)/iu;
const signoff = /^(?:--|mvh|m\.v\.h\.|med vänlig(?:a)? hälsning(?:ar)?|vänliga hälsningar|hälsningar|kind regards|best regards|regards|cheers|unsubscribe|avregistrera)(?:[\s!,.]|$)/iu;
const replyHistory = /^(?:On .+ wrote:|Den .+ skrev .+:|Från min (?:iPhone|Android)|Sent from my (?:iPhone|Android))/iu;
const header = /^(subject|ämne|from|från|to|till|cc|bcc|sent|skickat|date|datum|reply-to):\s*(.*)$/iu;
const genericSubject = /^(?:(?:weekly|monthly|team|club|school)\s+)*(?:newsletter|update|nyhetsbrev|information|meddelande|reminder|påminnelse|schedule|schema)(?:\s*\d*)?[.!:]?$/iu;
const timeIn = /\b(?:[01]?\d|2[0-3])(?:[:.]\d{2}|\s*[ap]m\b)|\b(?:at|kl\.?|klockan)\s*\d/iu;
const clockRange = /\b(?:[01]?\d|2[0-3])[:.][0-5]\d\s*[-–—]\s*(?:[01]?\d|2[0-3])[:.][0-5]\d\b/gu;
const substantive = /[\p{L}]{2}/u;
const schoolOccasion = /\b(?:lucia(?:firande(?:t)?|tåg(?:et)?)?|assembly|celebration|concert|konsert|skolavslutning)\b/iu;
const schoolStart = /\b(?:start(?:s)? (?:the |our )?(?:school )?day|(?:school|the day|the celebration|the assembly) (?:starts|begins)|börjar (?:vi )?(?:skol)?dagen|(?:skol)?dagen (?:börjar|startar)|vi (?:börjar|startar)(?: dagen)?)\s+(?:(?:at|kl\.?|klockan)\s*)?([01]?\d|2[0-3])[:.]([0-5]\d)\b/iu;
const tidy = text => text.replace(/^[\s:;,.–—\-•*]+|[\s:;,.!–—\-]+$/gu, '').replace(/\s+/gu, ' ').trim();
const cleanSubject = text => tidy(text.replace(/^(?:(?:fwd?|re|vb|sv)\s*:\s*)+/iu, ''));

function splitMail(raw) {
  const lines = raw.normalize('NFC').replace(/\r\n?/g, '\n').split('\n');
  const body = [];
  let subject = '', sent = '', inHeaders = true;
  for (const rawLine of lines) {
    const line = rawLine.replace(/^(?:\s*>\s*)+/u, '').trim();
    if (!line) { inHeaders = false; continue; }
    if (/^-*\s*(?:forwarded message|vidarebefordrat meddelande|original message|ursprungligt meddelande)\s*-*$/iu.test(line)) {
      if (body.some(note => changed.test(note)) || changed.test(subject)) break;
      body.length = 0; subject = ''; sent = ''; inHeaders = true; continue;
    }
    if (replyHistory.test(line) || signoff.test(line)) break;
    const meta = header.exec(line);
    if (meta && (inHeaders || /^(?:subject|ämne|from|från)$/iu.test(meta[1]))) {
      const key = meta[1].toLowerCase();
      if (key === 'subject' || key === 'ämne') subject = cleanSubject(meta[2]);
      if (['sent', 'skickat', 'date', 'datum'].includes(key)) sent = meta[2];
      inHeaders = true;
      continue;
    }
    inHeaders = false;
    // Signatures and message headers never supply people, dates or calendar notes.
    const text = line.replace(/^(?:hej|hejsan|hi|hello|dear)\b[^.!?\n]{0,55}?[!,](?:\s+|$)/iu, '').trim();
    if (!text || /^(?:hej(?: alla)?(?: föräldrar)?|dear parents|hi (?:everyone|all)|hello families|thanks|tack)[.,!]?$/iu.test(text)) continue;
    for (const part of text.split(/(?<=[!?])\s+|(?<=[\p{L}\d]{2}\.)\s+(?=[\p{Lu}])|;\s*|,\s*(?=(?:[Rr][Ss][Vv][Pp]|[Rr]eply by|[Ss]vara|[Oo][Ss][Aa]|[Aa]nmäl|[Mm]eddela)\b)/u)) {
      if (!/^(?:https?:\/\/|www\.|unsubscribe|avregistrera)/iu.test(part)) body.push(part);
    }
  }
  // Keep labelled continuations with their event (email templates often put each field on its own line).
  const clauses = [];
  for (const line of body) {
    if (clauses.length && /^(?:time|tid|place|plats|venue|location|date|datum)\s*:/iu.test(line))
      clauses[clauses.length - 1] += ' ' + line;
    else clauses.push(line);
  }
  return { subject: genericSubject.test(subject) ? '' : subject, sent, clauses };
}
// A club can put the session time and addressee in the subject and only the day in the body.
const addressedSession = /^(?:kallelse|invitation)\s*:?\s+(.+?)\s+(\d{4}-\d{2}-\d{2})[ T]([01]?\d|2[0-3])[:.]([0-5]\d)\s+(?:för|for)\s+([\p{L}][\p{L}\p{M} .’'&-]*)$/iu;

export function invitedPeople(name, people) {
  const invited = normalizeName(name);
  if (/\s(?:och|and)\s/u.test(invited) || name.includes('&')) return [];
  const exact = people.filter(p => normalizeName(p.name) === invited);
  const matches = exact.length ? exact : people.filter(p => {
    const profile = normalizeName(p.name);
    return profile.split(' ')[0] === invited.split(' ')[0] && (!profile.includes(' ') || !invited.includes(' '));
  });
  return matches.length === 1 ? [matches[0].id] : [];
}

export function invitationSubject(text) {
  if (!/(?:kallelse|invitation)/iu.test(text)) return null;
  return addressedSession.exec(splitMail(text).subject);
}

// Reconcile independently printed facts before computing the email ID or matching the schedule.
export function applyInvitationSubject(fields, subjectMatch, people) {
  const heading = fields.title || '';
  const inTitle = addressedSession.exec(heading);
  const printed = subjectMatch || inTitle;
  if (!printed) {
    return fields.start?.length === 10 && /\b\d{4}-\d{2}-\d{2}[ T](?:[01]?\d|2[0-3])[:.][0-5]\d\b/u.test(heading) ? 'conflict' : '';
  }
  if (inTitle && subjectMatch && normalizeName(inTitle[0]) !== normalizeName(subjectMatch[0])) return 'conflict';
  const [subject, title, date, hour, minute, recipient] = printed;
  const start = date + 'T' + hour.padStart(2,'0') + ':' + minute;
  if (!validDate(date) || (fields.start !== date && fields.start !== start) ||
      (fields.end && fields.end !== date && (fields.end.length === 10 || fields.end < start))) return 'conflict';
  const namesActivity = normalizeName(title).includes(normalizeName(heading)) && Boolean(normalizeName(heading));
  if (!inTitle && !namesActivity && (fields.start === date || !fields.personIds?.length)) return 'conflict';
  const personIds = invitedPeople(recipient,people);
  if (!personIds.length || (fields.personIds?.length &&
      (fields.personIds.length !== 1 || fields.personIds[0] !== personIds[0]))) return 'person';
  fields.start = start;
  fields.personIds = personIds;
  if (fields.end === date) delete fields.end;
  if (fields.title === subject || namesActivity) fields.title = title;
  return '';
}

// A purchase timestamp often has both a date and a clock, just like an activity.
// For a receipt, pass on only independently dated activities or outstanding actions.
const receiptHeading = /^(?:(?:digitalt |ditt |betalnings)?kvitto(?:$|\s*[:#–—-]|\s+(?:på|för|från|nr)(?!\p{L}))|(?:(?:your|payment|purchase|sales|digital)\s+)*receipt(?:$|\s*[:#–—-]|\s+(?:for|from|no\.?)(?!\p{L}))|(?:payment received|betalning mottagen|tack för ditt köp|thank you for your purchase)\b)/iu;
const transaction = /\b(?:köp(?:tillfälle|datum|tid)?|betald|betalades|betalningstid|transaktion(?:sdatum)?|ordernummer|orderdatum|purchase(?:d)?|payment received|paid|transaction|order placed|receipt|kvitto|subtotal|total|moms|sek)\b/iu;
const eventLabel = /^(?:event(?: date)?|match(?: date)?|game(?: date)?|evenemang|matchstart|avkast|avspark|matchdatum|evenemangsdatum|föreställning|kickoff|kick-off|tip-off)\s*:/iu;

export function schedulingText(text, context) {
  // Avoid splitting ordinary notices twice.
  if (!/(?:kvitto|receipt|payment received|betalning mottagen|tack för ditt köp|thank you for your purchase)/iu.test(text)) return text;
  const {subject,sent,clauses} = splitMail(text);
  if (!receiptHeading.test(subject) && !receiptHeading.test(clauses[0] || '')) return text;
  const dated = clauses.filter(line => {
    if (transaction.test(line) || receiptHeading.test(line)) return false;
    if (!activity.test(line) && !eventLabel.test(line) && !(deadline.test(line) && deadlineTiming.test(line))) return false;
    return emailDates(line,context.today,undefined,true,context.timezone).dates.some(Boolean);
  });
  if (!dated.length) return '';
  // Retain a named fixture as context for a separately printed match date.
  const title = receiptHeading.test(subject) ? subject.split(/\s+[-–—]\s+/u).slice(1).join(' - ') : subject;
  return (title ? 'Subject: ' + title + '\n' : '') + (sent ? 'Date: ' + sent + '\n' : '') + '\n' + dated.join('\n');
}

function introTitle(line) {
  // Introductions commonly carry the only event name in a Swedish team notice.
  const match = /^(?:nu\s+)?(.{2,85}?)\s+(?:närmar sig|is (?:coming up|almost here)|is approaching|är snart här)\b/iu.exec(line);
  return match && activity.test(match[1]) ? tidy(match[1]) : '';
}
function clockText(text) {
  return text.replace(/\b([01]?\d|2[0-3])\.([0-5]\d)\b/gu, '$1:$2')
    .replace(/\b(?:kl\.?|klockan|time:|tid:)\s*(\d{1,2})(?![\d:.])/giu, 'at $1:00')
    .replace(/\b(?:kl\.?|klockan|time:|tid:)\s*(?=\d)/giu, 'at ')
    .replace(/\bmellan\s+(?=\d)/giu, 'between ').replace(/(?<=\d)\s+och\s+(?=\d)/giu, ' and ');
}
function timesForRow(text) {
  const matches = [...text.matchAll(clockRange)];
  if (matches.length < 2) return [{ text }];
  const joins = matches.slice(1).map((range, i) => text.slice(matches[i].index + matches[i][0].length, range.index));
  if (!joins.every(join => /^\s*(?:,|\/|och|eller|or|and)\s*$/iu.test(join))) return [{ text }];
  const optional = joins.some(join => /eller|or|\//iu.test(join));
  const prefix = text.slice(0, matches[0].index), suffix = text.slice(matches.at(-1).index + matches.at(-1)[0].length);
  return matches.map(range => ({ text: prefix + range[0] + suffix, optional }));
}
function parseFields(line, date, people, fallback) {
  // Normalise labels before using the same clock, activity and household-name parser as manual entry.
  const normalized = clockText(line.replace(/\u0000(?:[\s,–—-]|(?:or|eller|och|and|to|till)\b)*\u0000/giu, ' ').replaceAll('\u0000', ' ')).replace(/\b(?:datum|date):\s*/giu, '')
    .replace(/\b(?:plats|place|location|venue):\s*/giu, ' at ')
    .replace(/(?:\s|^)(?:i|på)\s+(?=\p{Lu})/gu, ' at ').replace(/\bför\s+(?=\p{Lu})/gu, 'for ');
  const parsed = parseEventDescription(normalized + ' on ' + date, { today: date, people });
  let title = tidy(parsed.title.replace(/\b(?:äger rum|kommer att spelas|spelas|takes place|is scheduled|(?:is|blir) (?:either|antingen))\b.*$/iu, '')
    .replace(/(?:\s+(?:den|mellan|och|till|on|from|through|to|and|between|at|is|starts|begins|börjar|kl|i|på))+[\s,.:–—-]*$/iu, '')
    .replace(/^(?:(?:den|on|from|to|through|and|och|till)\s*[:–—-]?\s*)+\b/iu, ''));
  if (fallback && (!substantive.test(title) || title.length > 78 || !activity.test(title) ||
    /^(?:(?:the|our|your) (?:tournament|event|cup|match|trip|camp|meeting|practice)|turneringen|cupen|vi (?:spelar|träffas))\b/iu.test(title))) title = fallback;
  const occasion = /\b(?:lucia(?:firande|tåg|firandet)?|celebration|assembly|concert|konsert)\b/iu.test(title + ' ' + line);
  const atSchool = occasion && /\b(?:school|classroom|skola|skolan|skolans)\b|[\p{L}]+skolan(?:s)?\b/iu.test([title,line,fallback].join(' '));
  const kind = shifts.test(title) ? 'work' : /(?:cup(?:en)?|spelen|turnering|tournament|festival)\b/iu.test(title) ? 'tournament' :
    (atSchool || /skolavslutning|föräldramöte|skolutflykt|class trip/iu.test(title)) ? 'school' :
    /träning/iu.test(title) ? 'training' : parsed.kind;
  return { title, kind, personIds: parsed.personIds, place: parsed.place,
    start: parsed.start, end: parsed.end, needsReview: parsed.needsReview.filter(hint =>
      !hint.includes('event date') && !(title && hint === 'Give this event a name.')) };
}
function taskTitle(line, context) {
  const swedish = /\b(?:svara?|osa|anmäl\w*|meddela|betala|bekräfta)\b/iu.test(line);
  const verb = /\b(?:regist|sign up|anmäl)/iu.test(line) ? (swedish ? 'Anmälan' : 'Register') :
    /\b(?:pay|betal)/iu.test(line) ? (swedish ? 'Betalning' : 'Payment') : (swedish ? 'Svara' : 'Reply');
  return context ? verb + ' · ' + context : verb;
}

/** Review candidates for a pasted email. An empty date must be resolved by a parent. */
export function parseEmailEvents(text, { today, people = [], timezone }) {
  text = schedulingText(text, {today,timezone});
  if (!text) return [];
  const { subject, sent, clauses } = splitMail(text);
  const swedish = /\b(?:hej|föräldrar|spelas|kl|svara|skickat|senast|kioskpass|skolavslutning|föräldramöte|utflykt|den|och|till|måndag|tisdag|onsdag|torsdag|fredag|lördag|söndag)\b|(?:^|\s)(?:ämne:|på\s)/iu.test(text);
  const sentDays = emailDates(sent, today, undefined, swedish, timezone).dates;
  const sentDate = /\b(?:19|20)\d{2}\b/u.test(sent) && sentDays.length === 1 && sentDays[0];
  const reference = sentDate || today;
  const intro = clauses.map(introTitle).find(Boolean);
  const context = (subject || intro || '').slice(0, 150);
  const contextYear = Number(context.match(/\b(?:19|20)\d{2}\b/u)?.[0]) || undefined;
  const results = [], seen = new Set();
  let heading = context, carriedDate = '', carriedSource = '', carriedRelative = false, undated;
  function offer(collection, fields, source, needsReview, choices = {}) {
    const key = JSON.stringify([collection, fields.title.toLowerCase(), fields.start || fields.due, fields.end, fields.place, fields.personIds, choices]);
    if (!seen.has(key)) {
      results.push({ collection, fields, source, needsReview: [...new Set(needsReview)], ...choices });
      seen.add(key);
    }
  }
  for (const [index, original] of clauses.entries()) {
    let line = original, schoolNotes = [];
    // A newsletter can name tomorrow's celebration, then give its starting time
    // in the following sentence. A later programme time is not its finish.
    if (schoolOccasion.test(line) && !timeIn.test(line) && clauses[index + 1] &&
        !emailDates(clauses[index + 1], reference, contextYear, swedish, timezone).dates.length) {
      const start = schoolStart.exec(clauses[index + 1]);
      if (start) {
        const time = start[1].padStart(2,'0') + ':' + start[2];
        line += ' at ' + time;
        if (/(?:school|day|skol|dagen)/iu.test(start[0])) schoolNotes.push('School starts at ' + time + '.');
        for (const sentence of clauses.slice(index + 1)) {
          if (emailDates(sentence,reference,contextYear,swedish,timezone).dates.length ||
              /^(?:on |på |nästa |next |på den sista|on the last)/iu.test(sentence)) break;
          if (/\b(?:procession|lucia train|luciatåg(?:et)?)\b/iu.test(sentence)) {
            const clocks = [...sentence.matchAll(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/gu)];
            if (clocks.length === 1) schoolNotes.push('Procession at ' + clocks[0][1].padStart(2,'0') + ':' + clocks[0][2] + '.');
          }
          if (/\b(?:no (?:sports|PE|physical education)|ingen idrott)\b/iu.test(sentence)) schoolNotes.push('No PE.');
          if (/\b(?:bring (?:a |your |their )?|need (?:a |their )|behöver (?:sin |sina )?|ta med (?:sin |din )?)chromebook\b/iu.test(sentence) &&
              !/\b(?:not|don.t|inte|ingen)\b/iu.test(sentence)) schoolNotes.push('Bring a Chromebook.');
        }
      }
    }
    if (signoff.test(line)) break;
    const fromIntro = introTitle(line);
    if (fromIntro) { heading = context || fromIntro; continue; }
    const info = emailDates(line, reference, contextYear, swedish, timezone);
    const raw = tidy(info.text.replaceAll('\u0000', ' ').replace(/\b(?:on|den)\b/giu, ' '));
    const task = deadline.test(line) && deadlineTiming.test(line);
    if (info.dates.length === 1 && !task && !timeIn.test(info.text) && (!substantive.test(raw) || line.endsWith(':'))) {
      if (substantive.test(raw)) heading = raw;
      carriedDate = info.dates[0]; carriedSource = line; carriedRelative = info.relativeOnly; continue;
    }
    if (!info.dates.length && (!timeIn.test(line) || !carriedDate) && !task) {
      if (line.endsWith(':') && line.length <= 90 && substantive.test(line)) heading = /bemanna kiosken/iu.test(line) ? 'Kioskpass' : tidy(line);
      else if (activity.test(line) && (timeIn.test(line) || /\b(?:starts?|will take place|spelas|äger rum|scheduled|date to follow)\b/iu.test(line)))
        undated = { line, heading };
      continue;
    }
    const fallback = heading || context;
    if (!task && !activity.test(line) && !activity.test(fallback) && !timeIn.test(line)) continue;
    if (changed.test(subject) || changed.test(line) || hasRepeatPattern(line) || /\bvarje\b/iu.test(line)) continue;
    const inherited = !info.dates.length && !task && carriedDate;
    const dates = inherited ? [carriedDate] : info.dates;
    const source = inherited ? carriedSource + '\n' + line : line;
    const missingSentDate = !sentDate && (inherited ? carriedRelative : info.relativeOnly);
    const ambiguous = dates.length > 1 && !info.isRange && !info.list || dates.some(date => !date) ||
      (info.isRange && dates.at(-1) < dates[0]);
    const dateOptions = ambiguous || !dates.length || missingSentDate ? [''] : info.isRange ? [dates[0]] : dates;
    // A standalone date heading is the only date implicitly inherited by following rows.
    if (info.dates.length) { carriedDate = ''; carriedSource = ''; }
    for (const date of dateOptions) for (const timing of task ? [{ text: info.text }] : timesForRow(info.text)) {
      const { needsReview, ...fields } = parseFields(timing.text, date || reference, people, fallback);
      if (fields.kind === 'school' && schoolNotes.length) fields.notes = [...new Set(schoolNotes)].join(' ');
      if (fields.kind === 'school' && /\b(?:celebrate (?:saint )?lucia|firar (?:vi )?lucia|luciafirande(?:t)?)\b/iu.test(original)) {
        fields.title = 'Lucia celebration at school';
        if (/^(?:the school|school|skolan)$/iu.test(fields.place)) fields.place = '';
      }
      const choices = {};
      if (info.checkZone) needsReview.push('Check the time in your household’s time zone.');
      if (!date) {
        choices.startTime = fields.start.slice(11);
        choices.endTime = fields.end?.slice(11) || '';
        if (ambiguous && !missingSentDate) choices.dateOptions = dates.filter(Boolean);
        fields.start = ''; fields.end = null;
        needsReview.unshift(missingSentDate ? 'The email uses a relative date. Its sent date is missing.' :
          ambiguous ? 'Choose the date from the email.' : 'The email does not give a date.');
      }
      if (task) {
        const title = taskTitle(line, context).slice(0, 160);
        if (context && /^(?:Reply|Svara) · /u.test(title)) choices.relatedTitle = context;
        offer('todos', { title, due: fields.start, personIds: fields.personIds }, source, needsReview, choices);
      } else {
        if (!fields.title || fields.title.length > 150 || !substantive.test(fields.title)) continue;
        if (info.isRange && date && dates.length > 1) {
          if (fields.start.includes('T') && !fields.end) needsReview.push('Check the ending time on the last day.');
          else fields.end = dates.at(-1) + (fields.end?.slice(10) || '');
        }
        if (tentative.test(line)) fields.status = 'tentative';
        if (optional.test(line) || timing.optional) fields.optional = true;
        offer('events', fields, source, needsReview, choices);
      }
    }
  }
  if (undated && !results.some(row => row.collection === 'events') && !changed.test(subject) &&
      !changed.test(undated.line) && !hasRepeatPattern(undated.line) && !/\bvarje\b/iu.test(undated.line)) {
    const { needsReview, ...fields } = parseFields(undated.line, reference, people, undated.heading);
    const choices = { startTime: fields.start.slice(11), endTime: fields.end?.slice(11) || '' };
    fields.start = ''; fields.end = null;
    offer('events', fields, undated.line, ['The email does not give a date.', ...needsReview], choices);
  }
  const events = results.filter(row => row.collection === 'events');
  const invitation = events.length === 1 ? addressedSession.exec(subject) : null;
  for (const row of events) {
    const issue = applyInvitationSubject(row.fields, invitation, people);
    if (issue) row.needsReview.push(issue === 'person' ? 'Check the invited person.' : 'Check the invitation date and time.');
  }
  return results;
}
