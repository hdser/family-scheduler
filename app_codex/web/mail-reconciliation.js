import { compareMailCopies } from '../shared/ai-extract.js';
import { digestResetKey, resetRecordKey } from '../shared/schedule-reset.js';
import { emailCopies, invitationPair, mayShareMeeting, pairKey } from './notice-matches.js';

// Keep family choices intact when linking an unchanged invitation and activity.
export function reviewDifference({copy,original}, sharedMeeting = false) {
  if (!original || original.status !== 'confirmed' || (copy.status && copy.status !== 'confirmed'))
    return 'Check the activity’s current status.';
  if (copy.cancelsRoutine || copy.overrideRoutine || copy.statusByHand || copy.games?.length || copy.attend || Object.keys(copy.attendBy || {}).length)
    return 'The email entry has its own attendance, programme or schedule change.';
  if (copy.meet && copy.meet !== (original.meet || original.start.slice(11))) return 'The entries give different meeting times.';
  if (copy.place && original.place && copy.place.trim().toLowerCase() !== original.place.trim().toLowerCase())
    return 'The entries give different venues.';
  if (!sharedMeeting && copy.end && !original.estimatedEnd && copy.end !== original.end) return 'The entries give different finish times.';
  return '';
}
export function keptSeparate(copy) {
  return copy.hidden === false && Boolean(copy.mailDuplicateOf);
}
export function eligiblePair(pair, sharedMeeting = false) {
  return !pair.copy.hidden && !keptSeparate(pair.copy) && !reviewDifference(pair, sharedMeeting);
}

export function mailReconciliation({state, session, load, save, archive, changed, compare = compareMailCopies}) {
  let selected, token, timer, busy = false, dirty = false, retryAt = 0;
  function select() {
    const next = session();
    if (next?.scope !== selected?.scope || next?.reader !== selected?.reader) {
      token?.abort(); selected = next; retryAt = 0;
      changed({});
    }
    clearTimeout(timer);
    if (!selected) return;
    if (busy) { dirty = true; return; }
    timer = setTimeout(run, Math.max(250,retryAt - Date.now()));
  }
  function candidates(onlyId) {
    const keepers = new Set(state.events.filter(row => row.hidden && row.mailDuplicateOf).map(row => row.mailDuplicateOf));
    const pairs = emailCopies(state,onlyId).filter(({copy,original}) => original && !keepers.has(copy.id) && !copy.hidden && !keptSeparate(copy)).map(pair => {
      const data = invitationPair(state,pair);
      return {...pair,data,signature:resetRecordKey(['meeting-finish-v2',pair.copy.id,pair.original.occurrenceId,pair.original.personIds,data]),
        eligible:eligiblePair(pair, mayShareMeeting(state,pair))};
    });
    const actionable = new Set(pairs.filter(p => p.eligible).map(p => p.copy.id));
    return pairs.filter(p => actionable.has(p.copy.id));
  }
  async function run() {
    const current = selected;
    if (busy || !current) return;
    busy = true; dirty = false;
    const controller = new AbortController();
    token = controller;
    const active = () => !controller.signal.aborted && session()?.scope === current.scope && session()?.reader === current.reader;
    const work = async () => {
      if (!active()) return;
      const all = candidates();
      if (!all.length) { changed({}); return; }
      const history = await load(current.scope) || {};
      const decisions = {};
      for (const pair of all) pair.hash = await digestResetKey(pair.signature);
      if (!active()) return;
      const pending = all.filter(p => !history[p.hash]).slice(0,12);
      if (pending.length) {
        changed({running:true});
        const results = await compare(current.reader,pending.map(p => p.data),controller.signal);
        if (!active()) return;
        pending.forEach((p,i) => { decisions[p.hash] = results[i]; });
        await save(current.scope,decisions,active,new Set(all.map(p => p.hash)));
      }
      const outcomes = {...history,...decisions};
      const classifications = {};
      const byCopy = new Map();
      for (const pair of all) {
        if (!byCopy.has(pair.copy.id)) byCopy.set(pair.copy.id,[]);
        byCopy.get(pair.copy.id).push(pair);
      }
      for (const [id,options] of byCopy) {
        if (!active()) return;
        for (const option of options) {
          const outcome = outcomes[option.hash];
          // A positive match needs a unique keeper across all batches.
          if (outcome) classifications[pairKey(option)] = ['same','sharedMeeting'].includes(outcome) ? 'uncertain' : outcome;
        }
        if (options.some(p => !outcomes[p.hash])) { dirty = true; continue; }
        const remaining = options.filter(p => outcomes[p.hash] !== 'separate');
        const established = remaining.filter(p => !p.emailPeer);
        const possible = established.length ? established : remaining;
        if (possible.length > 1) {
          for (const p of possible) classifications[pairKey(p)] = 'ambiguous';
          continue;
        }
        if (possible.length !== 1) continue;
        const outcome = outcomes[possible[0].hash];
        if (!['same','sharedMeeting'].includes(outcome)) continue;
        const latest = candidates(id);
        if (latest.length !== options.length || latest.some(p => !options.some(o => o.signature === p.signature))) continue;
        const match = latest.find(p => p.signature === possible[0].signature);
        if (match && (!match.unattributed || outcome === 'sharedMeeting') && match.eligible && eligiblePair(match,outcome === 'sharedMeeting') && active())
          await archive(match);
      }
      if (active()) changed({classifications});
    };
    try {
      if (globalThis.navigator?.locks) await navigator.locks.request('kinday-invitations:' + current.scope,{signal:controller.signal},work);
      else await work();
    } catch (error) {
      if (active()) {
        retryAt = Date.now() + 300000; dirty = true;
        changed({error:error.message || 'The reader could not check the saved invitations.'});
      }
    } finally {
      busy = false;
      if (dirty || selected !== current) select();
    }
  }
  return {select};
}
