import { dayKey } from '../shared/schedule.js';
import { aiModels } from '../shared/ai-extract.js';
import { hostedProviders } from './ai-config.js';
import { requireThat, assertQuota } from './domain.js';
import { db, family } from './store.js';
import { extract, importContent } from './imports.js';

// The operator grants funding to an account-based household. Membership is
// checked again in the same transaction that reserves the provider request.
export async function householdRead(user, data, credentials) {
  requireThat(user && user.firebase?.sign_in_provider !== 'anonymous', 403, 'Sign in with a household account.');
  const h = family(data.householdId);
  const reading = data.action === 'read';
  requireThat(reading || data.action === 'settings', 400, 'Unknown reader action.');
  let input;
  if (reading) {
    input = importContent(data.input || {});
    requireThat(typeof input.provider === 'string', 400, 'Choose an available AI reader.');
    const ctx = data.context;
    requireThat(ctx && Array.isArray(ctx.people) && ctx.people.length <= 60 &&
      ctx.people.every(p => typeof p?.name === 'string' && typeof p.id === 'string') &&
      /^\d{4}-\d{2}-\d{2}$/.test(ctx.today) &&
      [ctx.scheduled, ctx.schoolTimetable].every(rows => rows == null ||
        (Array.isArray(rows) && rows.every(row => Array.isArray(row?.personIds)))) &&
      (ctx.clubs == null || (Array.isArray(ctx.clubs) && ctx.clubs.every(club => typeof club?.name === 'string' &&
        (club.personIds == null || Array.isArray(club.personIds))))) &&
      (ctx.schoolAudience == null || Array.isArray(ctx.schoolAudience.personIds)) &&
      JSON.stringify(ctx).length <= 96000, 400, 'Use a smaller selection of schedule entries.');
  }
  const grant = db.collection('samdagAiHouseholds').doc(h.id);
  const settings = await db.runTransaction(async tx => {
    const [home, member, closure, funding] = await tx.getAll(h, h.collection('members').doc(user.uid),
      db.collection('accountClosures').doc(user.uid), grant);
    const available = home.exists && !home.get('deletedAt') && !home.get('deleting') && !closure.exists &&
      ['owner','adult'].includes(member.get('role')) && funding.get('enabled') === true;
    if (!reading && !available) return {fundedImports:false,aiProviders:[]};
    requireThat(available, 403, 'Samdag-funded imports require editing access to a funded household.');
    const timezone = home.get('timezone');
    const month = dayKey(new Date(), timezone).slice(0,7);
    const count = funding.get('month') === month ? funding.get('count') || 0 : 0;
    if (reading) {
      assertQuota(count);
      tx.update(grant, {month, count:count + 1});
    }
    const providers = hostedProviders();
    return {fundedImports:true, aiProviders:providers, timezone,
      aiModels:Object.fromEntries(providers.map(p => [p,process.env[p.toUpperCase()+'_MODEL'] || aiModels[p]])),
      usage:{month,count,limit:40}};
  });
  if (!reading) return settings;
  return extract(input, {...data.context, timezone:settings.timezone}, credentials);
}
