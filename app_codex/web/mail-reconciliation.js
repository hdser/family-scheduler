import { compareMailCopies } from '../shared/ai-extract.js';
import { digestResetKey, resetRecordKey } from '../shared/schedule-reset.js';
import { emailCopies, invitationPair } from './notice-matches.js';

// A model decision can only archive the email-derived half of an unchanged pair.
export function eligiblePair({copy,original}) {
  if (!original || copy.hidden != null || original.status !== 'confirmed' || (copy.status && copy.status !== 'confirmed')) return false;
  if (copy.cancelsRoutine || copy.overrideRoutine || copy.statusByHand || copy.games?.length || copy.attend || Object.keys(copy.attendBy || {}).length) return false;
  return !(copy.end && !original.estimatedEnd && copy.end !== original.end) &&
    !(copy.meet && copy.meet !== (original.meet || original.start.slice(11))) &&
    !(copy.place && original.place && copy.place.trim().toLowerCase() !== original.place.trim().toLowerCase());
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
    return emailCopies(state,onlyId).filter(eligiblePair).map(pair => {
      const data = invitationPair(state,pair);
      return {...pair,data,signature:resetRecordKey([pair.copy.id,pair.original.occurrenceId,pair.original.personIds,data])};
    });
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
      for (const pair of all) {
        if (!active()) return;
        const outcome = outcomes[pair.hash];
        if (!outcome) { dirty = true; continue; }
        if (outcome !== 'same') { classifications[pair.copy.id] = outcome; continue; }
        const now = candidates(pair.copy.id).find(p => p.signature === pair.signature);
        if (now && active()) await archive(now);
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
