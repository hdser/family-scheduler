import { emailCopies } from './notice-matches.js';
import { changeSheet, mailChangeOptions } from './mail-change.js';
import { checkClaudeForm, readerFor, readWithAi } from './import-reader.js';
import { ReaderRequestError } from '../shared/ai-extract.js';
import { loadSymbols, mountClubEditor, symbolResults, saveSymbols, syncScheduleSymbols } from './club-symbols.js';
import { store } from './adapter.js';
import { schoolNoticeDraft } from './school-notice.js';
import { readEmailFile } from './email-file.js';
import { pruneDrafts } from './local.js';
import { canUseFamilyGmail, deviceChecks, familyMailAddress } from './gmail-forwarding-ui.js';
import { calendarSyncStatus } from './calendar-connections-ui.js';
import { bindCalendarNavigation } from './calendar-navigation.js';
import { validDate } from '../shared/records.js';
import { addDays, possibleEvent } from '../shared/schedule.js';
import { shell, planner, onboarding, todayOf, monthMove, entries } from './screens.js';
import { calendarCategories, normalizeCalendarPreferences, normalizeCalendarScopes } from './calendar.js';
import { modalContent, submitFlow, editData, changeEntryType, itemFor, feedTeamOptions } from './flows.js';
import { updateMemberColor } from './member-colors.js';
import { updateSeriesPreview } from './weekly-event.js';
import { canReadForwardedMail, openEmailReview, updateEmailSelection } from './email-review.js';
import { downloadCalendar } from './match-calendars.js';
import { saveFile } from './file-export.js';
import { exportHouseholdSchedule } from './household-import.js';
import { clearImagePreviews, selectImportImages, showImportImages, updateImportSubmit } from './image-import.js';
import { H, icon, btn, canEdit, personName, shortDate } from './ui.js';

const app = document.querySelector('#app'),
  sheet = document.querySelector('#sheet'),
  notice = document.querySelector('#notice');
const openingScreen = app.innerHTML;
let openingAnimation = app.getAnimations?.().find(animation => animation.animationName === 'samdag-launch');
const ui = {
  view: 'today', person: 'all', date: null, period: 'day', todoView: 'open',
  calendarScopes: [], calendarPreferences: normalizeCalendarPreferences(),
};
const calendarPeriods = ['day', 'week', 'month'];
const stack = [];
const sessionKey = crypto.randomUUID(),
  historyModals = new Map();
const pageDepth = () => (history.state?.tsSession === sessionKey ? Number(history.state.depth) || 0 : 0);
let undoAction = null;
let s = store.state,
  scope = '',
  busy = false,
  signingInWithGoogle = false,
  signingOut = false,
  focusReturn = null,
  timer,
  openedLink = '',
  lastMarkup = openingScreen,
  sheetVersion = '',
  pendingLink = false;
const detailKeys = ['event', 'task', 'invite', 'pair', 'share', 'shareError', 'accountDeletion', 'schoolBreak', 'through', 'notifications', 'schoolNotice'];
navigator.serviceWorker?.addEventListener('message', ({data}) => {
  if (data?.type === 'open-schedule-updates' && s.household && s.role &&
      (data.scope ? data.scope === store.notificationScope : s.recentUpdates?.some(batch => batch.id === data.id)) &&
      stack.at(-1)?.name !== 'schedule-updates')
    open({name:'schedule-updates'});
});
function notify(msg, undo = null) {
  undoAction = undo;
  notice.textContent = msg;
  if (undo) {
    const action = document.createElement('button');
    action.type = 'button';
    action.dataset.action = 'undo';
    action.textContent = 'Undo';
    notice.append(' ', action);
  }
  clearTimeout(timer);
  timer = setTimeout(
    () => {
      notice.textContent = '';
      undoAction = null;
    },
    undo ? 8000 : 4000,
  );
}
function fail(e) {
  const msg = e?.message || String(e);
  if (sheet.open) {
    const area = sheet.querySelector('.error-line');
    if (area) {
      area.textContent = msg;
      area.scrollIntoView({ block: 'nearest' });
      return;
    }
  }
  notify(msg);
}
function remember() {
  if (!s.household) return;
  try {
    localStorage.setItem(
      'ts-ui:' + s.household.id,
      JSON.stringify({
        ...(savePersonFilter(s) ? { person: ui.person } : {}), calendarScopes: ui.calendarScopes, period: ui.period,
        calendarPreferences: ui.calendarPreferences,
      }),
    );
  } catch {}
}
function savePersonFilter(state) {
  return !state.privateFamily && (state.mode === 'demo' || Boolean(state.trustedDevice ?? state.settings?.trustedDevice));
}
window.addEventListener('storage', event => {
  if (!s.household || event.key !== 'ts-ui:' + s.household.id || !event.newValue) return;
  let saved;
  try { saved = JSON.parse(localStorage.getItem(event.key))?.calendarPreferences; } catch { return; }
  if (!saved) return;
  const {schoolSchedule} = normalizeCalendarPreferences(saved);
  if (schoolSchedule === ui.calendarPreferences.schoolSchedule) return;
  ui.calendarPreferences = {...ui.calendarPreferences, schoolSchedule};
  draw();
});
function routeURL(m = null) {
  const url = new URL(location.href);
  if (s.privateFamily) {
    url.search = m?.name === 'schedule-updates' ? 'notifications=1' : '';
    url.hash = '';
    return url;
  }
  // Email authentication is an intermediate screen for inbound Android and web links.
  if (m?.name === 'auth') return url;
  for (const k of detailKeys) url.searchParams.delete(k);
  if (m?.name === 'schedule-updates') url.searchParams.set('notifications','1');
  if (m && ['event', 'task'].includes(m.name)) {
    url.searchParams.set(m.name, m.id);
    if (s.household) url.searchParams.set('household', s.household.id);
  }
  return url;
}
function replaceRoute(m) {
  const url = routeURL(m);
  const state = { ...history.state };
  if (!m) delete state.privateDetail;
  history.replaceState(state, '', url);
  openedLink = url.search;
}
function rememberEntryDraft() {
  const m = stack.at(-1), form = sheet.querySelector('form[data-form="edit"]');
  if (m?.name === 'calendar-entry' && form)
    (m.entryDrafts ||= {})[form.dataset.collection] = editData(s, form, false);
}
function clearForwardedReview(m) {
  if (m?.forwardedId) { m.rows = null; delete m.proposal; delete m.original; }
}
function forgetListedMail(id, weekOnly = false) {
  for (const modal of stack) {
    if (modal.name === 'forwarded-mail' && modal.messages && (!weekOnly || modal.weekScan))
      modal.messages = modal.messages.filter(message => message.id !== id);
  }
}
function clearWeekScan(list) {
  if (!list?.weekScan) return;
  list.scan?.abort();
  delete list.scan;
  list.messages = [];
  list.loading = false;
  delete list.totals;
  delete list.addedPreview;
  list.error = 'Run the scan to check again.';
}
function open(m, replace = false, writeRoute = true) {
  if (s.household && !canEdit(s) && ['edit', 'add', 'describe', 'calendar-entry', 'email-review', 'import', 'ai-review', 'import-reader'].includes(m.name)) {
    m = { name: 'unavailable', message: 'A caregiver with edit access can add or change household items.' };
  }
  const parent = stack.at(-1);
  if (m.name === 'import-reader') m.fromSettings = parent?.name === 'settings-group' && parent.id === 'connections';
  if (replace && parent?.forwardedId && !parent.rows) {
    const applied = store.forwardedMailOutcome(parent.forwardedId);
    forgetListedMail(parent.forwardedId, Boolean(applied));
  }
  if (m.name === 'describe' && parent?.name === 'add') {
    parent.descriptionDraft ??= m;
    m = parent.descriptionDraft;
  }
  if (!sheet.open) {
    focusReturn = document.activeElement;
    stack.length = 0;
  }
  if (!replace) rememberEntryDraft();
  if (replace) stack.pop();
  if (m.name === 'club-edit' && m.id) m.original = structuredClone(s.clubs.find((c) => c.id === m.id) || {});
  if (m.name === 'member-color') m.original = structuredClone(s.people.find(p => p.id === m.id));
  if (m.name === 'event-people' || m.name === 'daily-hours') {
    m.household = s.household?.id;
    m.user = s.user?.uid;
    m.original = structuredClone(s.events.find(e => e.id === m.id && !e.hidden));
  }
  if (m.name === 'edit' && m.id)
    m.original = structuredClone((s[m.value] || []).find((x) => x.id === m.id) || {});
  const priorDepth = pageDepth(),
    depth = replace && priorDepth ? priorDepth : priorDepth + 1;
  const destination = writeRoute || s.privateFamily ? routeURL(m) : new URL(location.href);
  if (!priorDepth && !writeRoute)
    history.replaceState({ tsSession: sessionKey, depth: 0 }, '', routeURL(null));
  stack.push(m);
  historyModals.set(depth, [...stack]);
  const method = replace && priorDepth ? 'replaceState' : 'pushState';
  const state = { tsSession: sessionKey, depth };
  if (s.privateFamily && ['event', 'task'].includes(m.name)) {
    state.privateDetail = { household: s.household.id, name: m.name, id: m.id, date: ui.date };
  }
  history[method](state, '', destination);
  openedLink = destination.search;
  drawSheet(true);
  if (m.name === 'google-calendar' && s.googleCalendarAvailable && s.role === 'owner' && s.online)
    void store.prepareGmailConsent().catch(() => {});
  if (m.name === 'forwarding' && canUseFamilyGmail(s) && s.gmailAvailable && s.role === 'owner' && s.online) {
    // Load the chooser on entering forwarding settings. The next tap can open Google's
    // consent popup while the browser still grants transient user activation.
    void store.prepareGmailConsent().catch(() => {});
    if (s.privateFamily && !s.localFamily && familyMailAddress(s)) {
      refreshMailStatus();
    }
  }
  if (m.name === 'inbox' && canEdit(s) && store.listDrafts) {
    const household = s.household.id;
    store
      .listDrafts()
      .then((drafts) => {
        if (s.household?.id !== household) return;
        m.localDrafts = drafts;
        if (stack.at(-1) === m) drawSheet();
      })
      .catch(fail);
  }
}
function back() {
  if (pageDepth()) {
    history.back();
    return;
  }
  if (stack.length < 2) {
    close();
    return;
  }
  stack.pop();
  drawSheet(true);
}
function forgetEmailInputs() {
  let clearedEmail = false;
  for (const trail of historyModals.values()) {
    for (const modal of trail) {
      if (modal.name === 'mail-change') { delete modal.proposal; delete modal.original; }
      if (modal.emailReview || (modal.name === 'describe' && modal.value === 'email') ||
          (['email-review','ai-review'].includes(modal.name) && !modal.forwardedId)) {
        delete modal.text;
        delete modal.emailReview;
        if (['email-review','ai-review'].includes(modal.name)) modal.rows = [];
        clearedEmail = true;
      }
    }
  }
  return clearedEmail;
}
function dismiss() {
  clearImagePreviews(sheet);
  const clearedEmail = forgetEmailInputs();
  let clearedImages = false;
  for (const trail of historyModals.values()) {
    for (const modal of trail) {
      clearForwardedReview(modal);
      if (modal.name === 'import') {
        delete modal.imageDescription;
        delete modal.pickedFiles;
        delete modal.text;
        delete modal.draft;
        clearedImages = true;
      }
      if (modal.sourceImages) {
        delete modal.sourceImages;
        clearedImages = true;
      }
      if (modal.name === 'private-link') delete modal.link;
      if (modal.name === 'comparison-result') delete modal.report;
      if (modal.name === 'forwarded-mail') {
        clearWeekScan(modal);
        delete modal.messages;
        delete modal.nextPageToken;
        delete modal.loaded;
      }
    }
  }
  if (clearedEmail || clearedImages || stack.some(m => m.forwardedId || ['forwarded-mail', 'private-open', 'private-link'].includes(m.name))) sheet.replaceChildren();
  stack.length = 0;
  sheetVersion = '';
  if (sheet.open) sheet.close();
  if (focusReturn?.isConnected) focusReturn.focus({ preventScroll: true });
  else if (focusReturn?.dataset.action === 'calendar-settings')
    app.querySelector('[data-action="calendar-settings"]')?.focus({ preventScroll: true });
}
function close(clear = true) {
  const depth = pageDepth();
  dismiss();
  if (clear) {
    if (depth) history.go(-depth);
    else replaceRoute(null);
  }
}
function drawSheet(force = false) {
  const m = stack.at(-1);
  if (!m) return;
  let title = '',
    body = '';
  if (m.name === 'saved-draft') {
    const url = new URL(location.href);
    for (const k of detailKeys) url.searchParams.delete(k);
    url.searchParams.set('share', m.id);
    title = 'Draft saved';
    body =
      '<p>This draft is stored on this device for 24 hours. Open it when you’re back online.</p><div class="actions"><a class="button" href="' +
      H(url.href) +
      '">Open saved draft</a>' +
      btn('Household inbox', 'inbox') +
      btn('Copy draft link', 'copy', { value: url.href }) +
      '</div>';
  } else [title, body] = modalContent(s, ui, m);
  if (m.sourceImages?.length) {
    const images = '<div class="source-images" data-source-images></div>';
    body = m.imageReview ? body + '<section class="source-reference"><h3>Original image</h3>' + images + '</section>' : images + body;
  }
  const markup =
    '<header class="sheet-head"><div class="title-line">' +
    (stack.length > 1 ? btn('', 'back', { cls: 'icon-button', glyph: 'left', title: 'Back' }) : '') +
    '<h2 id="sheet-title">' +
    H(title) +
    '</h2></div>' +
    btn('', 'close', { cls: 'icon-button', glyph: 'close', title: 'Close' }) +
    '</header><div class="sheet-body"><p class="error-line" role="alert"></p>' +
    body +
    '</div>';
  if (!force) {
    if (m.name === 'google-calendar') {
      const current = sheet.querySelector('[data-calendar-sync-status]');
      if (current) current.innerHTML = calendarSyncStatus(s.googleCalendar);
      if (sheet.querySelector('form') && !s.googleCalendar?.connected) force = true;
    }
    if (m.name === 'import') {
      const form = sheet.querySelector('form[data-form="import"]');
      if (form && !busy) updateImportSubmit(form, m, s);
    }
    if (m.name === 'forwarding') {
      const sourceForm = sheet.querySelector('[data-form="gmail-source"]');
      if (sourceForm && (!familyMailAddress(s) || sourceForm.dataset.sources !== JSON.stringify(s.settings?.gmailSources || []))) force = true;
      const area = sheet.querySelector('[data-device-checks]');
      const checks = deviceChecks(s);
      if (area && area.renderedChecks !== checks) {
        area.innerHTML = checks;
        area.renderedChecks = checks;
      }
    }
    if (sheetVersion === markup) return;
    if (
      !force && sheet.querySelector('form') &&
      !(m.name === 'review' && !sheet.querySelector('[data-id][data-form="review"] .review-item'))
    )
      return;
  }
  sheetVersion = markup;
  const pos = sheet.scrollTop;
  clearImagePreviews(sheet);
  sheet.innerHTML = markup;
  if (m.name === 'club-edit') mountClubEditor(s, m, sheet.querySelector('form'));
  const saved = sheet.querySelector('[data-photo-record]');
  const photoRecord = saved && s[saved.dataset.photoCollection].find((r) => r.id === saved.dataset.photoRecord);
  showImportImages(sheet, photoRecord ? { sourceImages: photoRecord.localPhotos } : m, s);
  if (m.name === 'edit' && !m.formStart) {
    const form = sheet.querySelector('form[data-form="edit"]');
    if (form) m.formStart = editData(s, form, false);
  }
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = force ? 0 : pos;
  if (force) {
    const focus = m.name === 'club-edit' ? sheet.querySelector(m.value === 'crest' ? '[name="crestSearch"]' : '[name="name"]')
      : m.name === 'describe' ? sheet.querySelector('[name="description"]') : sheet.querySelector('[data-action="close"]');
    focus?.focus({ preventScroll: true });
  }
}
async function openSharedDraft(id, writeRoute = true) {
  const household = s.household?.id, user = s.user?.uid;
  const draft = await store.sharedDraft(id);
  if (s.household?.id !== household || s.user?.uid !== user) return;
  if (draft.kind === 'email' && canEdit(s)) {
    if (draft.reviewRows) {
      for (const row of draft.reviewRows) {
        if (s[row.collection]?.some(record => record.id === row.id)) {
          row.saved = true;
          row.selected = false;
        }
      }
      open({ name: 'email-review', household, user, shareId: id, rows: draft.reviewRows }, false, writeRoute);
      return;
    }
    const source = { name: 'describe', value: 'email', shareId: id, text: draft.text };
    open(source, false, writeRoute);
    if (readerFor(s).mode !== 'rules') return;
    let review;
    await openEmailReview(s, { ...source }, draft.text, next => { review = next; });
    if (!review || s.household?.id !== household || s.user?.uid !== user) return;
    await store.rememberEmailRows(id, review.rows);
    if (stack.at(-1) === source && s.household?.id === household && s.user?.uid === user) {
      source.emailReview = review;
      open(review, false, writeRoute);
    }
  } else open({ name: 'import', shareId: id, draft }, false, writeRoute);
}
function applyQuery() {
  const detail = history.state?.privateDetail;
  if (s.privateFamily && detail?.household === s.household?.id && history.state.tsSession !== sessionKey &&
      ['event', 'task'].includes(detail.name) && typeof detail.id === 'string') {
    if (detail.date) ui.date = detail.date;
    ui.view = detail.name === 'task' ? 'tasks' : 'calendar';
    open({ name: detail.name, id: detail.id, value: ui.date }, false, false);
    draw();
    return;
  }
  if (stack.at(-1)?.name === 'auth' || pendingLink || signingOut || s.deletingAccount || openedLink === location.search || s.loading || !s.user) return;
  openedLink = location.search;
  const p = new URLSearchParams(location.search),
    hid = p.get('household');
  if (s.privateFamily && (p.has('invite') || (hid && hid !== s.household?.id))) {
    open({ name: 'unavailable', message: 'Open the link for this private household or use Existing account for a Firebase invitation.' }, false, false);
    return;
  }
  if (p.has('accountDeletion')) {
    open({ name: 'account' }, false, false);
    return;
  }
  if (!s.household && !p.has('invite')) {
    openedLink = '';
    return;
  }
  if (p.has('shareError')) {
    open(
      {
        name: 'unavailable',
        message: 'The share could not be saved. Share one .eml, plain text, or up to four JPEG, PNG or WebP images. Files can total up to 6 MB.',
      },
      false,
      false,
    );
    return;
  }
  if (p.has('invite')) {
    if (s.household) open({ name: 'invite', id: p.get('invite') }, false, false);
    else openedLink = ''; // Onboarding shows it inline until the signed-in household loads.
    return;
  }
  if (hid && hid !== s.household?.id) {
    pendingLink = true;
    store
      .action('selectHousehold', { id: hid })
      .then(() => {
        openedLink = '';
      })
      .catch((e) =>
        open(
          {
            name: 'unavailable',
            message: [403, 404].includes(e.status)
              ? 'This account does not have access to the household that shared this link.'
              : e.message,
          },
          false,
          false,
        ),
      )
      .finally(() => {
        pendingLink = false;
        draw();
      });
    return;
  }
  if (p.has('schoolNotice')) {
    const draft = schoolNoticeDraft(location.hash,s);
    const url = new URL(location.href);
    url.searchParams.delete('schoolNotice'); url.hash = '';
    history.replaceState(history.state,'',url);
    open(canEdit(s) && draft ? draft : {name:'unavailable',message:'Open a valid school notice in a household you can edit.'},false,false);
    return;
  }
  if (p.has('notifications')) {
    open({name:'schedule-updates'},false,false);
    return;
  }
  if (p.has('pair')) {
    open(s.spark ? { name: 'unavailable', message: 'Widget pairing requires the full-service edition. You can install the shared agenda from your browser menu.' } : { name: 'widgets', id: p.get('pair') }, false, false);
    return;
  }
  if (p.has('share')) {
    const id = p.get('share');
    pendingLink = true;
    openSharedDraft(id, false)
      .catch((e) => open({ name: 'unavailable', message: e.message }, false, false))
      .finally(() => {
        pendingLink = false;
      });
    return;
  }
  if (p.has('schoolBreak') && canEdit(s)) {
    const from = p.get('schoolBreak'), to = p.get('through') || from;
    if (!validDate(from) || !validDate(to) || to < from) {
      open({name:'unavailable',message:'Choose valid start and end dates for the school holiday.'}, false, false);
      return;
    }
    const who = s.people.filter(p => ['kid','child'].includes(p.kind)).map(p => p.id);
    const existing = s.breaks?.find(row => row.from <= from && (row.to || row.from) >= to &&
      (!(row.who?.length || row.personIds?.length) || who.length && who.every(id => (row.who?.length ? row.who : row.personIds).includes(id))));
    if (existing) open({name:'event',id:'b:' + existing.id + ':' + from}, false, false);
    else open({name:'calendar-entry',value:'breaks',description:true,needsReview:[],
      entryDrafts:{breaks:{label:'School holiday',from,to,who}}}, false, false);
    return;
  }
  if (p.has('event') || p.has('task')) {
    const name = p.has('event') ? 'event' : 'task';
    open({ name, id: p.get(name) }, false, false);
  }
}
const gridObserver = new ResizeObserver(entries => {
  for (const {target} of entries) target.toggleAttribute('data-horizontal-scroll', target.scrollWidth > target.clientWidth + 2);
});
function draw() {
  if (openingAnimation && !s.error && !s.deletingAccount) return;
  openingAnimation = null;
  if (s.deletingAccount) {
    if (sheet.open) dismiss();
    const progress = '<main class="boot" id="content"><h1 role="status">Deleting your account…</h1></main>';
    if (lastMarkup !== progress) { app.innerHTML = progress; lastMarkup = progress; }
    return;
  }
  loadSymbols(s, draw);
  if (stack.some(m => (m.name === 'forwarded-mail' || m.forwardedId) &&
      (!canReadForwardedMail(s) || m.household !== s.household?.id || m.user !== s.user?.uid))) dismiss();
  if (stack.some(m => m.weekScan && m.sourceScope !== JSON.stringify([familyMailAddress(s),s.settings?.gmailSources]))) dismiss();
  void syncScheduleSymbols(s, store.importSchedule, notify);
  if (scope && s.household?.id !== scope) {
    historyModals.clear();
    dismiss();
    history.replaceState({ tsSession: sessionKey, depth: 0 }, '', location.href);
    undoAction = null;
    notice.textContent = '';
    try {
      localStorage.removeItem('ts-ui:' + scope);
    } catch {}
  }
  if (s.household && s.household.id !== scope) {
    scope = s.household.id;
    Object.assign(ui, {
      date: todayOf(s), person: 'all', calendarScopes: [], period: 'day',
      calendarPreferences: normalizeCalendarPreferences(),
    });
    try {
      const saved = JSON.parse(localStorage.getItem('ts-ui:' + scope) || '{}');
      if (!savePersonFilter(s) && saved.person) {
        delete saved.person;
        localStorage.setItem('ts-ui:' + scope, JSON.stringify(saved));
      }
      const savedScopes = Array.isArray(saved.calendarScopes) ? saved.calendarScopes : [];
      const schoolWasHidden = !savedScopes.length && (saved.includeSchool ?? saved.layers) === false;
      Object.assign(ui, {
        ...(calendarPeriods.includes(saved.period) ? { period: saved.period } : {}),
        ...(savePersonFilter(s) && saved.person ? { person: saved.person } : {}),
        calendarPreferences: normalizeCalendarPreferences(saved.calendarPreferences),
        calendarScopes: normalizeCalendarScopes(
          schoolWasHidden ? Object.keys(calendarCategories).filter((key) => key !== 'school') : savedScopes,
        ),
      });
    } catch {}
    const query = new URLSearchParams(location.search);
    const period = query.get('calendar');
    if (calendarPeriods.includes(period)) {
      Object.assign(ui, { view: 'calendar', period });
      const date = query.get('date') || '';
      if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && addDays(date, 0) === date)
        ui.date = date;
    }
  }
  if (!s.household && scope) {
    scope = '';
    close(false);
    openedLink = '';
  }
  const params = new URLSearchParams(location.search);
  if (s.household && !s.privateFamily && (ui.view === 'calendar' || params.has('calendar'))) {
    const url = new URL(location.href);
    if (ui.view === 'calendar') {
      url.searchParams.set('calendar', ui.period);
      if (ui.date !== todayOf(s)) url.searchParams.set('date', ui.date);
      else url.searchParams.delete('date');
    } else {
      url.searchParams.delete('calendar');
      url.searchParams.delete('date');
    }
    if (url.href !== location.href) {
      const alreadyOpened = openedLink === location.search;
      history.replaceState(history.state, '', url);
      if (alreadyOpened) openedLink = url.search;
    }
  }
  let m = s.household
    ? shell(s, ui)
    : s.loading
      ? openingScreen
      : onboarding(s, { invite: params.get('invite'), switchingAccount: signingOut });
  if (s.error) m = '<div class="sync-banner" role="alert">' + H(s.error) + '</div>' + m;
  // Refreshes from another caregiver should keep the active input, focus and scroll.
  if (m !== lastMarkup) {
    const previousGrid = app.querySelector('.planner-scroll');
    const gridKey = app.querySelector('.planner-day-column')?.dataset.date;
    const scrollLeft = previousGrid?.scrollLeft || 0;
    const scrollTop = previousGrid?.scrollTop || 0;
    const key = document.activeElement?.dataset?.action,
      id = document.activeElement?.dataset?.id,
      hasFocus = app.contains(document.activeElement);
    app.innerHTML = m;
    lastMarkup = m;
    const nextGrid = app.querySelector('.planner-scroll');
    gridObserver.disconnect();
    if (nextGrid) gridObserver.observe(nextGrid);
    if (previousGrid && nextGrid && gridKey === app.querySelector('.planner-day-column')?.dataset.date) {
      nextGrid.scrollLeft = scrollLeft;
      nextGrid.scrollTop = scrollTop;
    }
    if (hasFocus && key) {
      const match = [...app.querySelectorAll('[data-action]')].find(
        (x) => x.dataset.action === key && x.dataset.id === id,
      );
      match?.focus({ preventScroll: true });
    }
  }
  const connection = app.querySelector('.connection-status');
  if (connection) {
    const label = !s.online ? 'Offline' : s.showingSavedCalendar ? 'Reconnecting' : 'Online';
    if (connection.textContent !== label) {
      connection.dataset.state = label.toLowerCase();
      connection.textContent = label;
    }
  }
  document.title =
    (s.household
      ? { today: 'Today', calendar: 'Calendar', tasks: 'To-dos' }[ui.view] + ' · '
      : '') + 'Samdag';
  if (stack.length && s.household) drawSheet();
  applyQuery();
}
const confirm = (title, message, label, run) => open({ name: 'confirm', title, message, label, run });
async function loadForwardedMail(list, more) {
  list.loading = true;
  list.error = '';
  drawSheet(true);
  try {
    const result = await store.listForwardedMail(more ? list.nextPageToken : undefined);
    if (stack.at(-1) !== list || !canReadForwardedMail(s) || s.user?.uid !== list.user || s.household?.id !== list.household) return;
    const messages = [...(more ? list.messages : []), ...result.messages];
    list.messages = [...new Map(messages.map(message => [message.id, message])).values()];
    list.hasMatches = Boolean((more && list.hasMatches) || result.hasMatches || result.messages.length);
    list.paged = more;
    list.nextPageToken = result.nextPageToken;
    list.loaded = true;
  } catch (error) {
    list.error = error.message || 'Gmail could not load your messages.';
  } finally {
    list.loading = false;
    if (stack.at(-1) === list) drawSheet(true);
    if (stack.at(-1) === list && list.refreshOnReturn) {
      list.refreshOnReturn = false;
      refreshVisibleForwardedMail();
    }
  }
}
async function scanRecentMail(list) {
  const scan = new AbortController();
  list.scan = scan;
  list.progress = {stage:'search',found:0};
  list.totals = {checked:0,added:0,existing:0,noItems:0};
  list.addedPreview = [];
  list.loading = true;
  list.messages = [];
  list.error = '';
  list.readerFailed = false;
  drawSheet(true);
  try {
    await store.scanRecentMail(scan.signal, (result, review) => {
      if (scan.signal.aborted || stack.at(-1) !== list) return;
      list.totals.checked++;
      for (const key of ['existing','noItems']) list.totals[key] += result[key] || 0;
      if (review) list.messages.push(review);
      drawSheet();
    }, (title,date) => {
      list.totals.added++;
      if (list.addedPreview.length < 3) list.addedPreview.push({title,date});
    }, progress => {
      if (scan.signal.aborted || stack.at(-1) !== list) return;
      list.progress = progress;
      drawSheet();
    },list.deviceOnly === true);
  } catch (error) {
    if (!scan.signal.aborted) {
      list.error = error.message || 'Gmail could not finish this scan.';
      list.readerFailed = error instanceof ReaderRequestError;
    }
  } finally {
    if (list.scan === scan) {
      delete list.scan;
      list.loading = false;
      if (stack.at(-1) === list) drawSheet(true);
    }
  }
}
function refreshVisibleForwardedMail() {
  const list = stack.at(-1);
  if (list?.name !== 'forwarded-mail' || list.weekScan || list.paged || document.hidden || !s.online ||
      !store.gmailAuthorized || !canReadForwardedMail(s) || list.household !== s.household?.id || list.user !== s.user?.uid) return;
  if (list.loading) list.refreshOnReturn = true;
  else void loadForwardedMail(list, false);
}
async function handle(t) {
  const { action: a, id = '', value = '', person = '' } = t.dataset,
    act = (name, p = {}) => store.action(name, p);
  if (a === 'import-reader') {
    const family = s.household?.id, user = s.user?.uid, parent = stack.at(-1);
    await store.readerReady;
    if (family === s.household?.id && user === s.user?.uid && stack.at(-1) === parent) {
      const provider = s.foregroundMail?.waitingForReader;
      open({name:a,...(provider ? {choice:'personal-' + provider,resumeProvider:provider} : {})});
    }
    return;
  }
  if (a === 'test-claude-access' && t.form?.dataset.form === 'reader-settings') {
    void checkClaudeForm(s,t.form).catch(fail);
    return;
  }
  if (a === 'email-copies') return open({name:'email-copies',id,value});
  if (a === 'separate-meeting') {
    const meeting = canEdit(s) && itemFor(s,id);
    const notice = meeting?.meetingNotices?.find(n => n.id === value && n.id !== id);
    if (!notice) throw Error('This meeting has changed. Reopen its details.');
    await store.patch('events',notice.id,{hidden:false,mailDuplicateOf:id},
      {hidden:notice.hidden ?? null,mailDuplicateOf:notice.mailDuplicateOf ?? null});
    drawSheet(true);
    notify('Both notices now appear separately.');
    return;
  }
  if (a === 'toggle-email-copy') {
    const hide = value !== 'show';
    const pair = canEdit(s) && emailCopies(s,id,undefined,true).find(p => !hide || p.original?.occurrenceId === value);
    if (!pair || (hide && (pair.original?.occurrenceId !== value || s.events.some(e => e.hidden && e.mailDuplicateOf === id))) || Boolean(pair.copy.hidden) === hide)
      throw Error('The calendar changed. Reopen Matched invitations.');
    const fields = hide ? {hidden:true,mailDuplicateOf:value} : {hidden:false};
    const base = hide ? {hidden:pair.copy.hidden ?? null,mailDuplicateOf:pair.copy.mailDuplicateOf ?? null} : {hidden:true};
    await store.patch('events',id,fields,base);
    drawSheet(true);
    notify(hide ? 'Invitations linked in the calendar.' : 'Both entries are visible again.');
    return;
  }
  if (a === 'forget-reader-key') {
    await store.forgetReaderKey();
    drawSheet(true);
    notify('API key forgotten on this device.');
    return;
  }
  if (a === 'compare-page') {
    const m = stack.at(-1);
    if (m?.name === 'comparison-result' && m.report) {
      m.page = Math.max(0,Number(value) || 0);
      drawSheet(true);
      sheet.querySelector('.sheet-body')?.scrollTo(0,0);
    }
    return;
  }
  if (a === 'symbol-page') {
    currentSymbolSearch(null, Number(value));
    sheet.querySelector('[data-symbol-results]')?.scrollIntoView({ block: 'start' });
    return;
  }
  if (a === 'symbol-export') {
    if (await saveSymbols(s, value, id, saveFile)) notify('Club icon export saved.');
    return;
  }
  if (a === 'undo' && undoAction) {
    const undo = undoAction;
    undoAction = null;
    await undo();
    notify('Change undone.');
    return;
  }
  if (a === 'close') {
    close();
    return;
  }
  if (a === 'back') {
    back();
    return;
  }
  if (a === 'private-link') {
    if (!s.privateFamily || s.localFamily || s.role !== 'owner' || !['owner', 'editor', 'viewer'].includes(id))
      throw Error('Open private household access as the owner.');
    const household = s.household.id;
    const link = await store.privateFamilyLink(id);
    if (s.privateFamily && s.household?.id === household && s.role === 'owner') open({ name: a, link, id, household });
    return;
  }
  if (a === 'private-device-open') {
    await store.openDeviceFamily();
    return;
  }
  if (a === 'private-device-close') {
    if (!s.localFamily) throw Error('Open the family on this device first.');
    await store.leavePrivateFamily();
    close();
    return;
  }
  if (a === 'private-migrate-now') {
    if (!s.spark || s.privateFamily || s.role !== 'owner' || stack.at(-1)?.name !== 'private-migrate')
      throw Error('Open Settings in your original household as the owner.');
    await store.migratePrivateFamily({ localOnly: true });
    close();
    notify('Your private copy is saved on this device.');
    return;
  }
  if (a === 'private-share-now') {
    if (!s.localFamily || !s.privateFamily || s.role !== 'owner' || stack.at(-1)?.name !== 'private-share-local')
      throw Error('Open the household saved on this device.');
    await store.shareLocalFamily();
    open({ name: 'private-recovery' }, true);
    return;
  }
  if (a === 'private-revoke') {
    if (!s.privateFamily || s.role !== 'owner' || !['editor', 'viewer'].includes(id)) throw Error('Open the household as its owner.');
    const household = s.household.id;
    confirm('Revoke ' + id + ' link?', 'Devices using this link will lose access to future changes. Previously downloaded schedules may remain on those devices.',
      'Revoke link', async () => {
        if (s.household?.id !== household || s.role !== 'owner') throw Error('The active household changed.');
        await store.revokePrivateFamilyLink(id);
        back();
        notify('Link revoked.');
      });
    return;
  }
  if (a === 'private-delete' || a === 'private-leave') {
    if (!s.privateFamily || (a === 'private-delete' && s.role !== 'owner')) throw Error('Open your private household first.');
    const household = s.household.id, deleting = a === 'private-delete';
    confirm(s.localFamily && deleting ? 'Delete from this device?' : deleting ? 'Delete this private household?' : 'Leave this device?',
      deleting && s.localFamily ? 'Permanently delete the schedule stored on this device. You can restore a previously exported backup.' :
        deleting ? 'Permanently delete the shared household and its schedule for everyone. Its links will stop working.' :
        'Remove this device’s saved access. Keep your private link to reopen the household.',
      deleting && s.localFamily ? 'Delete from this device' : deleting ? 'Delete household' : 'Leave this device', async () => {
        if (!s.privateFamily || s.household?.id !== household) throw Error('The active household changed.');
        if (deleting) await store.deletePrivateFamily();
        else await store.leavePrivateFamily();
        close();
      });
    return;
  }
  if (['gmail-week-scan','gmail-week-retry','gmail-week-device'].includes(a)) {
    if (!canReadForwardedMail(s)) throw Error('Open Email forwarding as the connected household owner.');
    if (a === 'gmail-week-scan') open({name:'forwarded-mail',weekScan:true,loading:true,
      sourceScope:JSON.stringify([familyMailAddress(s),s.settings.gmailSources]),household:s.household.id,user:s.user.uid});
    const list = stack.at(-1);
    if (list?.weekScan && !list.scan) {
      if (a === 'gmail-week-device') list.deviceOnly = true;
      void scanRecentMail(list);
    }
    return;
  }
  if (['forwarded-mail', 'refresh-forwarded-mail', 'more-forwarded-mail'].includes(a)) {
    if (!canReadForwardedMail(s)) throw Error('Open Email forwarding and connect Gmail as the household owner.');
    if (a === 'forwarded-mail') open({ name: a, household: s.household.id, user: s.user.uid, outcome:store.forwardedMailOutcome });
    const list = stack.at(-1);
    if (list?.name === 'forwarded-mail' && !list.loading) void loadForwardedMail(list, a === 'more-forwarded-mail');
    return;
  }
  if (a === 'review-forwarded-mail') {
    const list = stack.at(-1), message = list?.messages?.find(mail => mail.id === id);
    if (!canReadForwardedMail(s) || !message) throw Error('Refresh your forwarded emails and open the message again.');
    const outcome = !list.weekScan && store.forwardedMailOutcome(id);
    if (outcome?.action) return open({name:outcome.action,id:outcome.id});
    const active = () => stack.at(-1) === list && canReadForwardedMail(s) &&
      s.user?.uid === list.user && s.household?.id === list.household;
    const {text:source,sender} = await store.readForwardedMail(id);
    if (active() && readerFor(s).mode !== 'rules') {
      return readWithAi({s,store,m:{forwardedId:id,sender,receivedAt:message.receivedAt},open:next => { if (active()) open(next); }}, {text:source});
    }
    if (active()) await openEmailReview(s, { forwardedId: id, sender, receivedAt: message.receivedAt }, source, review => {
      if (active()) open(review);
    });
    return;
  }
  if (a === 'choose-mail-change') {
    const review = stack.at(-1), row = review?.rows?.[Number(id)];
    if (!canEdit(s) || !row || row.saved || review.household !== s.household?.id || review.user !== s.user?.uid)
      throw Error('Reopen the email in its family.');
    open(changeSheet(s,review,row));
    return;
  }
  if (a === 'hide-forwarded-mail') {
    const review = stack.at(-1);
    if (!canReadForwardedMail(s) || !review?.forwardedId || review.household !== s.household.id || review.user !== s.user.uid)
      throw Error('Open the email again in its household.');
    await store.finishForwardedMail(review.forwardedId);
    if (stack.at(-1) !== review) return;
    forgetListedMail(review.forwardedId);
    clearForwardedReview(review);
    back();
    return;
  }
  if (a === 'confirm-now') {
    const m = stack.at(-1);
    await m.run();
    return;
  }
  if (a === 'nav') {
    close();
    ui.view = id === 'timetable' ? 'calendar' : id;
    if (ui.view === 'tasks' && value === 'open') ui.todoView = 'open';
    ui.date = ui.date || todayOf(s);
    draw();
    window.scrollTo(0, 0);
    return;
  }
  if (a === 'calendar-scope') {
    if (id === 'all') ui.calendarScopes = [];
    else if (Object.hasOwn(calendarCategories, id))
      ui.calendarScopes = ui.calendarScopes.includes(id)
        ? ui.calendarScopes.filter((key) => key !== id)
        : normalizeCalendarScopes([...ui.calendarScopes, id]);
    remember();
    draw();
    sheet.querySelector('[data-action="calendar-scope"][data-id="' + CSS.escape(id) + '"]')?.focus({ preventScroll: true });
    return;
  }
  if (a === 'person') {
    ui.person = id;
    remember();
    draw();
    return;
  }
  if (a === 'period') {
    ui.period = id;
    remember();
    draw();
    return;
  }
  if (a === 'date' || a === 'planner-day') {
    ui.date = id;
    if (a === 'planner-day') {
      ui.view = 'calendar';
      ui.period = 'day';
      remember();
      window.scrollTo(0, 0);
    }
    draw();
    return;
  }
  if (a === 'task-filter') {
    ui.todoView = id;
    draw();
    return;
  }
  if (a === 'leave-demo') {
    window.location.reload();
    return;
  }
  if (a === 'signin') {
    signingInWithGoogle = true;
    try {
      const emailSheet = stack.at(-1);
      const result = await store.signIn();
      if (emailSheet?.name === 'auth' && stack.at(-1) === emailSheet && (result?.user || result?.linkEmail)) close();
    }
    finally { signingInWithGoogle = false; }
    return;
  }
  if (a === 'cancel-google-link') {
    store.cancelGoogleLink();
    return;
  }
  if (a === 'demo') {
    await store.demo();
    return;
  }
  if (a === 'signout' || a === 'switch-invite-account') {
    const invitation = a === 'switch-invite-account' ? location.href : null;
    signingOut = true;
    try {
      draw();
      await store.signOut();
      if (invitation) {
        dismiss();
        historyModals.clear();
        history.replaceState({ tsSession: sessionKey, depth: 0 }, '', invitation);
        openedLink = '';
      } else close();
    } finally {
      signingOut = false;
      draw();
    }
    return;
  }
  if (a === 'verify-email') {
    await act('sendVerification');
    notify('Verification email sent.');
    return;
  }
  if (a === 'refresh-user') {
    await act('refreshUser');
    draw();
    if (sheet.open) drawSheet(true);
    if (!s.user?.emailVerified)
      notify('Verification is still pending. Open the link in your email, then check again.');
    return;
  }
  if (a === 'select-household') {
    await act('selectHousehold', { id });
    dismiss();
    const url = new URL(location.href);
    for (const key of [...detailKeys, 'household']) url.searchParams.delete(key);
    historyModals.clear();
    history.replaceState({ tsSession: sessionKey, depth: 0 }, '', url);
    openedLink = url.search;
    draw();
    return;
  }
  if (a === 'accept-invite') {
    await act('acceptInvite', { token: id });
    close();
    notify('Household joined.');
    return;
  }
  if (a === 'attend') {
    await store.patch('events', id, { ['attendBy.' + person]: value });
    drawSheet();
    sheet.querySelector('[data-action="attend"][data-person="' + CSS.escape(person) + '"][aria-pressed="true"]')?.focus({preventScroll:true});
    return;
  }
  if (a === 'task-done') {
    await store.patch('todos', id, {
      done: value === 'true',
      doneAt: value === 'true' ? new Date().toISOString() : null,
    });
    drawSheet();
    sheet.querySelector('[data-action="task-done"]')?.focus({preventScroll:true});
    return;
  }
  if (a === 'cancel-event') {
    const restore = value === 'confirmed';
    confirm(
      restore ? 'Restore event?' : 'Cancel event?',
      restore
        ? 'This event will return to the household schedule.'
        : 'Both caregivers will see the cancellation. Calendar reminders for this event will stop.',
      restore ? 'Restore event' : 'Cancel event',
      async () => {
        await store.patch('events', id, { status: value, statusByHand: true });
        close();
        notify(restore ? 'Event restored.' : 'Event cancelled.');
      },
    );
    return;
  }
  if (a === 'skip-routine') {
    confirm(
      'Skip this session?',
      shortDate(value) + ' will be marked skipped. The weekly practice continues on its usual day.',
      'Skip this session',
      async () => {
        await store.add('events', {
          title: 'Skipped practice',
          kind: 'change',
          start: value,
          cancelsRoutine: id,
          status: 'confirmed',
        });
        close();
        notify('Session skipped.');
      },
    );
    return;
  }
  if (a === 'switch-routine' || a === 'prefer-routine') {
    const [otherId, date] = value.split('|'),
      always = a === 'prefer-routine';
    confirm(
      always ? 'Change the weekly preference?' : 'Switch this practice?',
      always
        ? 'The selected practice will take priority whenever these weekly sessions overlap.'
        : 'The preference changes only for ' + shortDate(date) + '.',
      always ? 'Set weekly preference' : 'Switch this session',
      async () => {
        await act(always ? 'preferRoutine' : 'switchRoutine', { id, otherId, date });
        close();
        notify('Practice choice saved.');
      },
    );
    return;
  }
  if (a === 'remove') {
    const revision = s[value]?.find(row => row.id === id)?.revision;
    confirm('Remove this item?', 'This change affects the shared household schedule.', 'Remove', async () => {
      await act('removeRecord', { collection: value, id, revision });
      close();
      notify('Item removed.');
    });
    return;
  }
  if (a === 'paste-email') {
    const form = t.form, input = form.elements.description, help = form.querySelector('#email-paste-help');
    let text;
    try { text = await navigator.clipboard.readText(); } catch { /* Use the system paste menu below. */ }
    if (!input.isConnected || input.value) return;
    if (text?.trim()) {
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      form.querySelector('[type="submit"]').focus();
    } else {
      help.textContent = text === '' ? 'Your clipboard is empty. Copy the event text in your mail app first.'
        : 'Use your keyboard or the Paste command in the text field.';
      input.focus();
    }
    return;
  }
  if (a === 'refresh-forwarding') {
    const current = stack.at(-1), household = s.household?.id, user = s.user?.uid;
    await act('refreshForwarding');
    if (stack.at(-1) !== current || s.household?.id !== household || s.user?.uid !== user) return;
    drawSheet(true);
    if (current.name === 'gmail-forwarding')
      notify(s.settings?.verification?.expiresAt > Date.now() ? 'Gmail confirmation received.' : 'No confirmation yet. Try again after Gmail sends it.');
    return;
  }
  if (a === 'google-calendar-connect' || a === 'google-calendar-stop' || a === 'schedule-update-alerts') {
    const modal = stack.at(-1);
    if (a === 'google-calendar-connect') await store.connectGoogleCalendar();
    else if (a === 'google-calendar-stop') await store.stopGoogleCalendar();
    else await store.setUpdateAlerts(value === 'on');
    if (stack.at(-1) === modal) drawSheet(true);
    return;
  }
  if (a === 'gmail-connect') {
    const current = stack.at(-1), household = s.household?.id, user = s.user?.uid;
    await store.setupGmailForwarding();
    if (stack.at(-1) !== current || household !== s.household?.id || user !== s.user?.uid) return;
    drawSheet(true);
    if (s.settings?.gmailForwarding?.status === 'connected') notify('Your household forwarding address is ready.');
    return;
  }
  if (a === 'gmail-check-enable') {
    // The mailbox publishes progress and deduplicates taps while Google owns the window.
    void store.enableForegroundMail().catch(fail);
    return;
  }
  if (a === 'gmail-check-disable') {
    await store.disableForegroundMail();
    return;
  }
  if (['gmail-source-remove','gmail-source-undo','gmail-source-domain'].includes(a)) {
    const current = stack.at(-1);
    if (current?.name !== 'forwarding') return;
    const remove = a === 'gmail-source-remove';
    await store.updateGmailSource(a === 'gmail-source-undo' ? current.removedSender : value, remove);
    if (stack.at(-1) === current) {
      current.removedSender = remove ? value : '';
      drawSheet(true);
    }
    return;
  }
  if (a === 'gmail-sync-enable') {
    const modal = stack.at(-1), household = s.household.id;
    const googleTab = window.open('about:blank','_blank');
    if (!googleTab) throw Error('Allow Samdag to open the Google approval screen and try again.');
    googleTab.opener = null;
    try {
      const url = await store.beginGoogleMailSync();
      if (stack.at(-1) !== modal || s.household?.id !== household) { googleTab.close(); return; }
      modal.pairPending = true;
      googleTab.location.replace(url);
      drawSheet(true);
    } catch (error) { googleTab.close(); throw error; }
    return;
  }
  if (a === 'gmail-sync-disable') {
    const modal = stack.at(-1);
    await store.stopGoogleMailSync();
    modal.lastGoogleRun = ''; modal.pairPending = false;
    if (stack.at(-1) === modal) { drawSheet(true); notify('Automatic sync turned off.'); }
    return;
  }
  if (a === 'gmail-share') {
    if (!value || value !== familyMailAddress(s))
      throw Error('Open Email forwarding to check your address.');
    try { await navigator.share({ title: 'Family forwarding address', text: value }); }
    catch (error) { if (error.name !== 'AbortError') throw Error('Use Copy address to share it.'); }
    return;
  }
  if (a === 'gmail-disconnect') {
    const household = s.household?.id, user = s.user?.uid;
    const shared = s.privateFamily && !s.localFamily;
    confirm(shared ? 'Disconnect Gmail for this family?' : 'Disconnect Gmail on this device?',
      'Remove ' + familyMailAddress(s) + ' and its saved senders ' + (shared ? 'from the household' : 'from this device') +
      '? Samdag will stop checking this inbox. Existing events and Gmail messages stay where they are.', 'Disconnect Gmail', async () => {
      if (s.household?.id !== household || s.user?.uid !== user) throw Error('Reopen the intended household first.');
      await store.disconnectGmailForwarding();
      back();
      notify(shared ? 'Gmail disconnected for this family.' : 'Gmail disconnected on this device.');
    });
    return;
  }
  if (a === 'alias') {
    const run = async () => {
      const current = stack.at(-1), household = s.household?.id, user = s.user?.uid;
      await act('alias');
      if (stack.at(-1) !== current || s.household?.id !== household || s.user?.uid !== user) return;
      if (current.name === 'confirm') back();
      else drawSheet(true);
      notify('Your forwarding address is ready.');
    };
    if (value === 'replace')
      confirm(
        'Replace forwarding address?',
        'New mail sent to the old address will no longer reach the household.',
        'Replace address',
        run,
      );
    else await run();
    return;
  }
  if (a === 'review-schedule-reset') {
    const review = await store.previewScheduleReset();
    open({ name: 'schedule-reset', review });
    return;
  }
  if (a === 'apply-schedule-reset') {
    const modal = stack.at(-1);
    if (modal?.name !== 'schedule-reset') return;
    try {
      const { changed } = await store.resetSchedule(modal.review);
      if (s.household?.id === modal.review.household) {
        close();
        notify(changed ? 'Schedule reset. Kept ' + changed + ' recently changed ' + (changed === 1 ? 'item.' : 'items.') : 'Schedule reset.');
      }
    } catch (error) {
      throw Error(error.message + ' You can retry this reviewed reset.');
    }
    return;
  }
  if (a === 'schedule-export') {
    if (await exportHouseholdSchedule(s, store, todayOf(s))) notify('Schedule and logos export ready.');
    return;
  }
  if (a === 'export') {
    const data = await act('export');
    if (await saveFile(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), 'samdag-' + todayOf(s) + '.json'))
      notify('Household export ready.');
    return;
  }
  if (a === 'fixtures') {
    open({ name: 'fixtures', club: id, team: '', person: id ? 'all' : ui.person, unchecked: new Set() });
    return;
  }
  if (a === 'calendar-file') {
    const row = itemFor(s, id, value);
    if (!row) throw Error('This event is no longer available.');
    if (await downloadCalendar(s, [row], 'family-event-' + row.date + '.ics', row.title))
      notify('Calendar file ready.');
    return;
  }
  if (a === 'confirm-event') {
    const row = s.events.find((event) => event.id === id);
    if (!canEdit(s) || !possibleEvent(row)) throw Error('This event cannot be confirmed.');
    confirm('Confirm this event?', row.title + ' will be marked as confirmed in your household calendar.', 'Confirm event', async () => {
      await store.patch('events', id, { status: 'confirmed', statusByHand: true }, { status: row.status, statusByHand: row.statusByHand ?? null });
      back();
      notify('Event confirmed in the household schedule.');
    });
    return;
  }
  if (a === 'inbox-filter') {
    stack.at(-1).value = id;
    drawSheet(true);
    return;
  }
  if (a === 'draft-resume') {
    await openSharedDraft(id);
    return;
  }
  if (a === 'draft-discard') {
    confirm(
      'Discard this draft?',
      'The saved text and images will be removed from this device.',
      'Discard draft',
      async () => {
        await store.removeDraft(id);
        open({ name: 'inbox' }, true);
        notify('Draft discarded.');
      },
    );
    return;
  }
  if (a === 'copy') {
    try {
      await navigator.clipboard.writeText(value);
      notify('Copied.');
    } catch {
      const box = t.closest('.result')?.querySelector('.copy-input');
      if (box) {
        box.hidden = false;
        box.focus();
        box.select();
        notify('Select Copy to copy this value.');
      } else throw Error('Clipboard access is unavailable.');
    }
    return;
  }
  if (a === 'share-invite') {
    try {
      await navigator.share({ title: 'Samdag invitation', url: value });
    } catch (error) {
      if (error.name !== 'AbortError') throw Error('Copy the invitation link to share it.');
    }
    return;
  }
  if (a === 'member-role' || a === 'remove-member') {
    const remove = a === 'remove-member',
      changingOwner = value === 'owner';
    const title = remove
      ? 'Remove household access?'
      : changingOwner
        ? 'Transfer ownership?'
        : 'Change household access?';
    const msg = remove
      ? 'This account will lose access to the shared schedule.'
      : changingOwner
        ? 'This caregiver will manage household access and become its owner.'
        : 'The new permission applies to this caregiver on every device.';
    confirm(
      title,
      msg,
      remove ? 'Remove access' : changingOwner ? 'Transfer ownership' : 'Change access',
      async () => {
        await act('member', remove ? { uid: id, action: 'remove' } : { uid: id, role: value });
        close();
        notify('Household access updated.');
      },
    );
    return;
  }
  if (a === 'device' || a === 'trusted-device') {
    await act(a === 'device' ? 'device' : 'trustedDevice', { enabled: value === 'true' });
    drawSheet(true);
    notify('Device preference saved.');
    return;
  }
  if (a === 'trust-toggle') {
    await act('trustSource', { email: id, trusted: value === 'true' });
    drawSheet(true);
    notify('Sender preference saved.');
    return;
  }
  if (a === 'resolve') {
    const result = await store.resolve(id, value === 'true');
    drawSheet(true);
    notify(result === 'pending' ? 'Your edit is waiting to sync.' : 'Conflict resolved.');
    return;
  }
  if (a === 'delete-account') {
    const uid = s.user.uid;
    const mustVerify = await store.deletionNeedsVerification(uid);
    open({ name: mustVerify ? 'verify-deletion' : 'confirm-deletion', id: uid });
    return;
  }
  if (a === 'verify-deletion-google') {
    if (await store.verifyDeletion(id, 'google.com')) open({ name: 'confirm-deletion', id }, true);
    return;
  }
  if (a === 'confirm-account-deletion') {
    try {
      await act('deleteAccount', { uid: id });
    } catch (error) {
      if (s.user?.uid === id && error.code === 'auth/requires-recent-login') {
        open({ name: 'verify-deletion', id });
        return;
      }
      if (s.user?.uid === id && !sheet.open) open({ name: 'account' });
      throw error;
    }
    dismiss();
    historyModals.clear();
    history.replaceState({ tsSession: sessionKey, depth: 0 }, '', '/');
    openedLink = '';
    draw();
    notify('Your Samdag account was deleted.');
    return;
  }
  if (['revoke-feed', 'revoke-widget', 'remove-member', 'leave-household'].includes(a)) {
    const map = {
      'revoke-feed': [
        'Revoke subscription?',
        'Existing calendar apps will lose access.',
        'Revoke',
        'revokeFeed',
      ],
      'revoke-widget': [
        'Revoke widget?',
        'The paired widget will lose access on its next refresh.',
        'Revoke',
        'revokeWidget',
      ],
      'remove-member': [
        'Remove caregiver access?',
        'This account will lose access to the household.',
        'Remove access',
        'removeMember',
      ],
      'leave-household': [
        'Leave this household?',
        'You will lose access to the shared schedule.',
        'Leave household',
        'leaveHousehold',
      ],
    };
    const [title, msg, button, name] = map[a];
    confirm(title, msg, button, async () => {
      await act(name, id ? { id } : {});
      close();
      notify('Done.');
    });
    return;
  }
  const shortcuts = {
    'task-add': 'todos',
    'person-add': 'people',
  };
  if (shortcuts[a]) {
    open({ name: 'edit', value: shortcuts[a], id: '' });
    return;
  }
  open({ name: a, id, value });
}
async function refreshMailStatus() {
  const modal = stack.at(-1), household = s.household?.id;
  if (modal?.name !== 'forwarding' || !s.privateFamily || s.localFamily || s.role !== 'owner' || !familyMailAddress(s) || !s.online) return;
  try {
    const {last, expires} = await store.googleMailStatus();
    if (stack.at(-1) !== modal || s.household?.id !== household) return;
    const pending = expires > Date.now();
    if (modal.lastGoogleRun !== last || modal.pairPending !== pending) {
      modal.lastGoogleRun = last; modal.pairPending = pending; drawSheet(true);
    }
  } catch { /* Offline devices can still copy their saved family address. */ }
}
window.addEventListener('focus', refreshMailStatus);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshMailStatus(); });
function adjacentDate(direction) {
  return ui.period === 'month' ? monthMove(ui.date, direction) : addDays(ui.date, direction * (ui.period === 'week' ? 7 : 1));
}
bindCalendarNavigation(app, direction => {
  if (sheet.open || ui.view !== 'calendar') return;
  ui.date = adjacentDate(direction);
  draw();
}, direction => planner(s, { ...ui, date: adjacentDate(direction) }, true));
document.addEventListener('click', async (e) => {
  if (e.target.name === 'memberSwatch') updateMemberColor(e.target);
  const target = e.target.closest('[data-action]');
  if (!target || target.disabled || busy) return;
  if (target.type === 'checkbox') return;
  e.preventDefault();
  busy = true;
  try {
    await handle(target);
  } catch (err) {
    fail(err);
  } finally {
    busy = false;
  }
});
document.addEventListener('submit', async (e) => {
  const form = e.target;
  if (!form.dataset.form) return;
  e.preventDefault();
  if (busy) return;
  const button = e.submitter;
  busy = true;
  if (button) button.disabled = true;
  try {
    await submitFlow({ store, s, u: ui, m: stack.at(-1) || {}, open, back, close, notify }, form, button);
    if (form.dataset.form === 'email-selection') forgetEmailInputs();
    if (form.dataset.form === 'google-calendar' && stack.at(-1)?.name === 'google-calendar') drawSheet(true);
    if (['connect-family-mail','gmail-source'].includes(form.dataset.form) && stack.at(-1)?.name === 'forwarding') drawSheet(true);
    if (['edit','school-notice'].includes(form.dataset.form)) remember();
    draw();
  } catch (err) {
    fail(err);
  } finally {
    busy = false;
    if (button?.isConnected) button.disabled = false;
  }
});
function currentSymbolSearch(target, page = 0) {
  const m = stack.at(-1),
    results = sheet.querySelector('[data-symbol-results]');
  if (m?.name !== 'symbol-library' || !results) return;
  if (target?.name === 'symbolSearch') m.search = target.value;
  if (target?.name === 'symbolSport') m.sport = target.value;
  m.page = page;
  results.innerHTML = symbolResults(s, m);
}
document.addEventListener('input', (e) => {
  if (e.target.name === 'mailChangeSearch' && e.target.form?.dataset.form === 'mail-change') {
    const m = stack.at(-1);
    m.search = e.target.value;
    e.target.form.elements.mailChangeTarget.innerHTML = mailChangeOptions(s,m);
  }
  updateMemberColor(e.target);
  if (e.target.form?.dataset.form === 'reader-settings') {
    const status = e.target.form.querySelector('[data-claude-test]');
    if (status) status.textContent = '';
  }
  if (e.target.form?.dataset.form === 'gmail-filter' && e.target.name === 'sender')
    stack.at(-1).sender = e.target.value;
  if (e.target.form?.hasAttribute('data-weekly-review')) updateSeriesPreview(e.target.form, s);
  if (e.target.name === 'symbolSearch') currentSymbolSearch(e.target);
  if (e.target.form?.dataset.form === 'email-selection')
    updateEmailSelection(s, e.target.form, stack.at(-1), e.target);
  if (e.target.name === 'description' && ['description', 'email-message'].includes(e.target.form?.dataset.form)) {
    stack.at(-1).text = e.target.value;
    e.target.form.querySelector('[type="submit"]').disabled = !e.target.value.trim();
    const paste = e.target.form.querySelector('[data-action="paste-email"]');
    if (paste) {
      paste.hidden = Boolean(e.target.value);
      e.target.form.querySelector('#email-paste-help').textContent = '';
    }
  }
  if (['text', 'imageDescription'].includes(e.target.name) && e.target.form?.dataset.form === 'import') {
    stack.at(-1)[e.target.name] = e.target.value;
    updateImportSubmit(e.target.form, stack.at(-1), s);
  }
});
document.addEventListener('change', async (e) => {
  if (e.target.matches('[data-calendar-jump]') && /^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) { ui.date = e.target.value; draw(); return; }
  const el = e.target;
  if (el.name === 'rememberGmailAccess') {
    el.disabled = true;
    try { await store.rememberGmailAccess(el.checked); }
    catch (error) { el.checked = !el.checked; fail(error); }
    finally { el.disabled = false; }
    return;
  }
  if (el.name === 'includeWork' && el.form?.dataset.form === 'google-calendar') {
    const fields = el.form.querySelector('#work-destination');
    fields.hidden = fields.disabled = !el.checked;
    return;
  }
  if (el.name === 'mailChangeTarget' && el.form?.dataset.form === 'mail-change') {
    stack.at(-1).original = structuredClone(s.events.find(event => event.id === el.value && !event.hidden));
    drawSheet(true);
    return;
  }
  if (el.name === 'automatic' && el.form?.hasAttribute('data-setup-gmail')) {
    el.form.querySelector('[type=submit]').textContent = el.checked ? 'Save and open email checks' : 'Use this reader';
    return;
  }
  if (el.name === 'modelChoice' && el.form?.dataset.form === 'reader-settings') {
    const custom = el.value === 'custom';
    el.form.querySelector('[data-custom-model]').hidden = !custom;
    el.form.elements.customModel.required = custom;
    if (custom) el.form.elements.customModel.focus();
    return;
  }
  if (el.name === 'reader' && el.form?.dataset.form === 'reader-settings') {
    stack.at(-1).choice = el.value;
    drawSheet(true);
    sheet.querySelector('[name="reader"]')?.focus();
    return;
  }
  if (el.name === 'leaguePage' && el.closest('[data-league-files]')?.querySelector('[data-league-file]')) {
    el.closest('[data-league-files]').querySelector('[data-league-file]').href = el.value;
    return;
  }
  if (el.name === 'emailFile' && el.files?.length) {
    const modal = stack.at(-1), file = el.files[0], input = el.form.elements.description;
    const previousText = input.value;
    try {
      const text = await readEmailFile(file);
      if (!el.isConnected || modal !== stack.at(-1) || file !== el.files[0] || previousText !== input.value) return;
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      if (readerFor(s).mode !== 'rules') return;
      await openEmailReview(s, modal, text, next => {
        if (el.isConnected && modal === stack.at(-1) && file === el.files[0]) open(next);
      });
    } catch (error) {
      if (el.isConnected && modal === stack.at(-1)) fail(error);
    } finally { if (file === el.files[0]) el.value = ''; }
    return;
  }
  const inlineSchoolView = el.name === 'schoolSchedule' && el.closest('.school-view-choice');
  if (inlineSchoolView || (stack.at(-1)?.name === 'calendar-settings' && Object.hasOwn(ui.calendarPreferences, el.name))) {
    ui.calendarPreferences = normalizeCalendarPreferences({
      ...ui.calendarPreferences, [el.name]: el.type === 'checkbox' ? el.checked : el.value,
    });
    remember();
    draw();
    (inlineSchoolView ? app : sheet).querySelector('[name="' + el.name + '"]')?.focus({ preventScroll: true });
    return;
  }
  if (el.name === 'kind' && el.form?.hasAttribute('data-weekly-review') && !el.form.dataset.id) {
    const timetable = ['school', 'work'].includes(el.value);
    el.form.dataset.collection = timetable ? 'timetable' : 'routine';
    stack.at(-1).value = el.form.dataset.collection;
    el.form.querySelector('.people-field small').textContent = timetable
      ? 'Choose the person whose timetable this belongs to.' : 'Leave empty for the whole household.';
  }
  if (el.name === 'files' && el.form?.dataset.form === 'import') {
    const modal = stack.at(-1);
    try {
      selectImportImages(el, modal);
      sheet.querySelector('.error-line').textContent = '';
    } catch (error) { fail(error); }
    showImportImages(sheet, modal, s);
    return;
  }
  if (el.name === 'entryType' && stack.at(-1)?.name === 'calendar-entry') {
    changeEntryType(s, ui, stack.at(-1), el.form);
    drawSheet(true);
    sheet.querySelector('[name="entryType"]')?.focus({ preventScroll: true });
    return;
  }
  if (el.form?.dataset.form === 'fixtures') {
    const modal = stack.at(-1);
    if (el.name === 'fixture') {
      if (el.checked) modal.unchecked.delete(el.value);
      else modal.unchecked.add(el.value);
      el.form.querySelector('[type=submit]').disabled = !el.form.querySelector('[name=fixture]:checked');
    } else {
      if (el.name === 'fixtureClub') {
        modal.club = el.value;
        modal.team = '';
      } else if (el.name === 'fixtureTeam') modal.team = el.value;
      drawSheet(true);
      sheet.querySelector('[name="' + el.name + '"]')?.focus({ preventScroll: true });
    }
    return;
  }
  if (el.name === 'symbolSport') currentSymbolSearch(el);
  if (el.name === 'frequency') {
    const f = el.form;
    f.querySelector('[data-week-field]').hidden = el.value !== 'weekly';
    f.querySelector('[data-date-field]').hidden = el.value === 'weekly';
  }
  if (el.form?.dataset.form === 'feed') {
    if (el.name === 'type') {
      el.form.querySelector('[data-work-person]').hidden = el.value !== 'work';
      el.form.querySelector('[data-match-scope]').hidden = !['possible', 'matches'].includes(el.value);
    } else if (el.name === 'club') {
      el.form.elements.team.innerHTML = feedTeamOptions(s, el.value);
    }
  }
  if (el.name?.startsWith('decision-')) {
    const n = el.name.slice(9),
      tar = el.form.querySelector('[data-target-for="' + n + '"]');
    if (tar) tar.hidden = el.value !== 'update';
  }
});
sheet.addEventListener('cancel', (e) => {
  e.preventDefault();
  back();
});
sheet.addEventListener('click', (e) => {
  if (e.target === sheet) {
    const r = sheet.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
  }
});
window.addEventListener('pagehide', () => {
  if (stack.at(-1)?.forwardedId) {
    clearForwardedReview(stack.at(-1));
    drawSheet(true);
  }
});
// Android Back can restore a frozen page whose redirect promise is still pending.
window.addEventListener('pageshow', event => {
  void pruneDrafts().catch(() => {});
  if (event.persisted && signingInWithGoogle) location.reload();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    refreshVisibleForwardedMail();
    void pruneDrafts().catch(() => {});
    if (s.household && ui.view === 'today' && !sheet.open) draw();
  }
});
window.addEventListener('popstate', () => {
  rememberEntryDraft();
  const trail = historyModals.get(pageDepth());
  const previous = stack.at(-1);
  if (previous?.weekScan && !trail?.includes(previous)) clearWeekScan(previous);
  if (previous?.name === 'private-link' && previous !== trail?.at(-1)) delete previous.link;
  if (previous !== trail?.at(-1)) clearForwardedReview(previous);
  if (trail) {
    stack.splice(0, stack.length, ...trail);
    openedLink = location.search;
    drawSheet(true);
  } else {
    dismiss();
    openedLink = '';
    draw();
  }
});
setInterval(() => {
  if (!document.hidden && s.mode !== 'demo' && s.household) draw();
}, 60000);
// Loading runs in parallel. Reveal the latest state when the mark has settled,
// including when reduced motion cancels the animation during startup.
function finishOpening() {
  if (openingAnimation) {
    openingAnimation = null;
    draw();
  }
}
openingAnimation?.finished.then(finishOpening, finishOpening);
store.subscribe((state) => {
  s = state;
  draw();
});
