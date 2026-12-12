import { openSettings } from './connected-household.js';
import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { verifyWeeklyTraining } from './weekly-journey.js';
import { familyMorning } from './fixtures/family-morning.js';
const cup = 'ev-20261017-northside-cup';
const cupRow = page => page.locator('.overview-item').filter({ has: page.locator('[data-action="event"][data-id="' + cup + '"]') });
const partyDescription = 'Tomorrow there is a party for Alva from 5pm to 8pm in Lönnvik';
async function openCalendarSettings(page) {
  await page.getByRole('button', { name: 'Calendar settings', exact: true }).click();
  return page.getByRole('dialog', { name: 'Calendar settings', exact: true });
}
async function openAdd(page) {
  await page.getByRole('button', { name: 'Add to the schedule', exact: true }).click();
  return page.getByRole('dialog');
}
async function openDescription(page) {
  const sheet = await openAdd(page);
  await sheet.getByRole('button', { name: 'Describe an event', exact: true }).click();
  return sheet;
}
async function closeSheet(page) {
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
}
async function waitForOfflineShell(page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  });
}
async function waitForOfflinePack(page, pack) {
  await waitForOfflineShell(page);
  await page.waitForFunction(async name => {
    const [key] = (await caches.keys()).filter(key => key.startsWith('team-sheet-'));
    if (!key) return false;
    const paths = (await (await caches.open(key)).keys()).map(req => new URL(req.url).pathname);
    if (name === 'crests') return paths.some(path => path === '/club-crests.json' || path.startsWith('/chunks/club-crests-'));
    return ['tesseract.esm.min.js','worker.min.js','tesseract-core-lstm.wasm.js','eng.traineddata','swe.traineddata']
      .every(file => paths.includes('/ocr/' + file));
  }, pack);
}
async function shareTextFromAndroid(page, text) {
  await page.evaluate(message => {
    const form = document.createElement('form');
    form.method = 'POST';
    form.enctype = 'multipart/form-data';
    form.action = '/share-target';
    const input = document.createElement('textarea');
    input.name = 'text';
    input.value = message;
    form.append(input);
    document.body.append(form);
    form.submit();
  }, text);
  await expect(page).toHaveURL(/share=/);
}
async function openPossibleEvents(page) {
  const settings = await openCalendarSettings(page);
  await settings.getByRole('button', { name: 'Calendar subscriptions', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Calendar subscriptions', exact: true });
  await sheet.getByRole('button', { name: 'Export possible events', exact: true }).click();
  return page.getByRole('dialog', { name: 'Possible events', exact: true });
}
async function readCalendarDownload(page, button) {
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  return { filename: download.suggestedFilename(), ics: Buffer.concat(chunks).toString('utf8') };
}
async function openEmailEntry(page) {
  await openSettings(page, 'connections');
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: /^Add from email/ }).click();
  await expect(sheet.getByRole('heading', { name: 'Add from email', exact: true })).toBeVisible();
  return sheet;
}
test('the Settings guide opens offline, shows the guide sections and returns to Settings', { tag: '@description' }, async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
  await waitForOfflineShell(page);
  await context.setOffline(true);
  await page.reload();
  await openSettings(page, 'device');
  const sheet = page.getByRole('dialog');
  const guideEntry = sheet.getByRole('button', { name: /^How .+ works/ });
  await guideEntry.click();
  await expect(sheet.getByRole('heading', { name: /^How .+ works$/ })).toBeVisible();
  await expect(sheet.getByRole('heading', { name: 'Use a second phone' })).toBeVisible();
  await expect(sheet.locator('details')).toHaveCount(0);
  const addFromEmail = sheet.getByRole('button', { name: 'Add from email', exact: true });
  await addFromEmail.click();
  await expect(sheet.getByRole('heading', { name: 'Add from email', exact: true })).toBeVisible();
  await page.goBack();
  await expect(addFromEmail).toBeVisible();
  await page.goBack();
  await expect(guideEntry).toBeVisible();
});
test.describe('Privacy notice appearance', { tag: '@description' }, () => {
  test.use({ colorScheme: 'dark' });
  for (const destination of ['privacy notice', 'deletion instructions']) {
    test(`use the saved appearance on the ${destination} page, including offline`, async ({ page, context }) => {
      await page.goto('/');
      await openSettings(page, 'device');
      const sheet = page.getByRole('dialog');
      const appearance = sheet.getByLabel('Appearance');
      await expect(appearance).toHaveValue('light');
      await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
      await appearance.selectOption('auto');
      await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
      await appearance.selectOption('light');
      await waitForOfflineShell(page);
      const [notice] = await Promise.all([
        context.waitForEvent('page'),
        sheet.getByRole('link', { name: 'Privacy notice' }).click(),
      ]);
      const root = notice.locator('html');
      await expect(notice.getByRole('heading', { name: 'Your family’s privacy' })).toBeVisible();
      if (destination === 'deletion instructions') {
        const noticeWidth = await notice.getByRole('main').evaluate(el => el.getBoundingClientRect().width);
        await notice.locator('a[href="/delete-account"]').click();
        await expect(notice).toHaveURL(/\/delete-account$/);
        await expect(notice.getByRole('heading', { level: 1, name: /^Delete/ })).toBeVisible();
        await expect(notice.getByRole('link', { name: '← Samdag' })).toBeVisible();
        expect(await notice.getByRole('main').evaluate(el => el.getBoundingClientRect().width)).toBe(noticeWidth);
      }
      await expect(root).toHaveCSS('color-scheme', 'light');
      await expect(notice.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#f7f8fa');
      await context.setOffline(true);
      await notice.reload();
      await expect(root).toHaveCSS('background-color', 'rgb(247, 248, 250)');
      await notice.emulateMedia({ colorScheme: 'light' });
      await appearance.selectOption('dark');
      await expect(root).toHaveCSS('color-scheme', 'dark');
      await expect(notice.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#0e1117');
      await appearance.selectOption('auto');
      await expect(root).toHaveCSS('color-scheme', 'light');
      await notice.emulateMedia({ colorScheme: 'dark' });
      await expect(root).toHaveCSS('color-scheme', 'dark');
    });
  }
});
test('a change from another tab produces one opted-in device update @description', async ({page,context,baseURL}) => {
  test.skip(process.env.TS_DESCRIPTION_SOURCE !== '1' && !process.env.TS_TEST_URL, 'Requires a connected web configuration.');
  await context.route('**/firebase-config.js',route=>route.fulfill({contentType:'text/javascript',
    body:'export const runtime = {spark:true,firebase:{projectId:"demo-device-only"}};'}));
  await context.grantPermissions(['notifications'],{origin:baseURL});
  await page.goto('/');
  await page.getByRole('button',{name:'Create a private household'}).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Household name').fill('Updates test family');
  await sheet.getByRole('button',{name:'Create household'}).click();
  await expect(sheet).toBeHidden();
  await waitForOfflineShell(page);
  const other = await context.newPage(); await other.goto('/');
  await expect(other.locator('.household-name')).toHaveText('Updates test family');
  const bell = page.getByRole('button',{name:'Notifications',exact:true});
  await bell.click();
  await expect(sheet.getByRole('heading',{name:'Notifications',exact:true})).toBeVisible();
  await expect(sheet.getByText('No notifications yet')).toBeVisible();
  await sheet.getByRole('button',{name:'Enable update notifications'}).click();
  await expect(sheet.getByRole('button',{name:'Turn off update notifications'})).toBeVisible();
  const editor = await openAdd(other);
  await editor.getByRole('button',{name:'Enter details'}).click();
  await editor.getByLabel('Event name').fill('Evening at the library');
  await editor.getByRole('button',{name:'Add event',exact:true}).click();
  await expect(sheet.getByText('Added event · Evening at the library',{exact:true})).toBeVisible();
  await expect.poll(()=>page.evaluate(async()=>{
    const r = await navigator.serviceWorker.ready;
    return (await r.getNotifications({tag:'kinday-updates'})).map(n=>n.title);
  })).toEqual(['Added event · Evening at the library']);
  const notifications = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready)
    .getNotifications({tag:'kinday-updates'})).map(n=>n.title));
  const clearAlerts = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready)
    .getNotifications({tag:'kinday-updates'})).forEach(n=>n.close()));
  await clearAlerts();
  await editor.getByRole('button',{name:'Going',exact:true}).click();
  await expect(editor.getByRole('button',{name:'Going',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(other.locator('#notice')).not.toContainText('Family attendance saved');
  await closeSheet(other);
  await openAdd(other);
  await editor.getByRole('button',{name:'Enter details'}).click();
  await editor.getByLabel('Entry type').selectOption('todos');
  await editor.getByLabel('To-do',{exact:true}).fill('Pack the library card');
  await editor.locator('button[type="submit"]').click();
  await expect.poll(notifications).toEqual(['Added to-do · Pack the library card']);
  await expect(sheet.getByText('Updated event · Evening at the library')).toHaveCount(0);
  await clearAlerts();
  await editor.getByRole('button',{name:'Mark done',exact:true}).click();
  await expect(editor.getByRole('button',{name:'Reopen to-do'})).toBeVisible();
  await expect(editor.getByText('Completed',{exact:true})).toBeVisible();
  await expect(other.locator('#notice')).not.toContainText('To-do completed');
  // Give both tabs a complete notification batching window before reopening.
  await page.waitForTimeout(800);
  expect(await notifications()).toEqual([]);
  await editor.getByRole('button',{name:'Reopen to-do'}).click();
  await expect(editor.getByRole('button',{name:'Mark done',exact:true})).toBeVisible();
  await page.waitForTimeout(800);
  expect(await notifications()).toEqual([]);
  await expect(other.locator('#notice')).not.toContainText('To-do reopened');
  await expect(sheet.getByText(/(?:Completed|Updated to-do) · Pack the library card/)).toHaveCount(0);
  await sheet.getByRole('button',{name:'Turn off update notifications'}).click();
  await expect(sheet.getByRole('button',{name:'Enable update notifications'})).toBeVisible();
  await closeSheet(other);
  await openAdd(other);
  await editor.getByRole('button',{name:'Enter details'}).click();
  await editor.getByLabel('Event name').fill('Visit the museum');
  await editor.getByRole('button',{name:'Add event',exact:true}).click();
  await expect(sheet.getByText('Added event · Visit the museum',{exact:true})).toBeVisible();
  expect(await notifications()).toEqual([]);
  await context.setOffline(true);
  await page.reload();
  await expect(sheet.getByRole('heading',{name:'Notifications',exact:true})).toBeVisible();
  const added = sheet.getByRole('button',{name:/Added event · Evening at the library/});
  await expect(added).toHaveCount(1);
  await expect(sheet.getByText('Added to-do · Pack the library card',{exact:true})).toHaveCount(1);
  await added.click();
  await expect(sheet.getByRole('heading',{name:'Evening at the library'})).toBeVisible();
  await sheet.getByRole('button',{name:'Back',exact:true}).click();
  await expect(sheet.getByRole('heading',{name:'Notifications',exact:true})).toBeVisible();
  await closeSheet(page);
  for (const screen of ['calendar','tasks','today']) {
    await page.locator('[data-action="nav"][data-id="'+screen+'"]:visible').click();
    await expect(bell).toBeVisible();
  }
});
test.describe('Private device agenda', { tag: '@description' }, () => {
  test.use({ serviceWorkers: 'block' });
  test('a parent opts into Google Calendar and sees actual schedule updates', async ({page}) => {
    test.skip(process.env.TS_DESCRIPTION_SOURCE !== '1' && !process.env.TS_TEST_URL, 'Requires a connected web configuration.');
    await page.route('**/firebase-config.js', route => route.fulfill({contentType:'text/javascript',
      body:'export const runtime = {spark:true,firebase:{projectId:"demo-device-only"},gmailClientId:"fictional.apps.googleusercontent.com"};'}));
    await page.addInitScript(() => {
      globalThis.google = {accounts:{oauth2:{hasGrantedAllScopes:()=>true,initTokenClient:config=>({
        requestAccessToken:()=> config.callback({access_token:'fictional-test-token',expires_in:3600})})}}};
    });
    const writes = [], rows = [];
    await page.route('https://www.googleapis.com/calendar/v3/**',async route=>{
      const request = route.request(), url = new URL(request.url());
      if (request.headers().authorization !== 'Bearer fictional-test-token') throw Error('Expected the fictional Google session.');
      if (url.pathname.endsWith('/calendarList')) return route.fulfill({json:{items:[
        {id:'test-family@example.invalid',summary:'Test Family',accessRole:'writer'},
        {id:'test-work@example.invalid',summary:'Test Work',accessRole:'writer'}]}});
      if (request.method() === 'GET') return route.fulfill({json:{items:url.searchParams.has('q') ? [] :
        rows.filter(row=>row.extendedProperties.private.kindayStream === url.searchParams.get('privateExtendedProperty').split('=')[1])}});
      const body = request.postDataJSON(); writes.push(body); rows.push({...body,etag:'v1'});
      return route.fulfill({json:rows.at(-1)});
    });
    await page.goto('/');
    await page.getByRole('button',{name:'Create a private household'}).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('Household name').fill('Calendar test family');
    await sheet.getByLabel('Children’s names').fill('Alex');
    await sheet.getByLabel('Adults’ names').fill('Sam');
    await sheet.getByRole('button',{name:'Create household'}).click();
    await expect(sheet).toBeHidden();
    await openAdd(page);
    await sheet.getByRole('button',{name:'Enter details'}).click();
    await sheet.getByLabel('Event name').fill('Library meetup');
    await sheet.getByRole('button',{name:'Add event',exact:true}).click();
    await expect(sheet.getByRole('heading',{name:'Library meetup'})).toBeVisible();
    await closeSheet(page);
    await openSettings(page, 'device');
    await sheet.getByRole('button',{name:/^Schedule updates/}).click();
    await expect(sheet.getByText('Added event · Library meetup',{exact:true})).toBeVisible();
    await openSettings(page, 'connections');
    await sheet.getByRole('button',{name:/^Google Calendar sync/}).click();
    await sheet.getByRole('button',{name:'Connect Google Calendar',exact:true}).click();
    await sheet.getByLabel('Family activities calendar').selectOption({label:'Test Family'});
    await sheet.getByLabel('Family event reminders').selectOption('kinday');
    await expect(sheet.getByRole('checkbox',{name:/work shifts/})).toHaveCount(0);
    expect(writes).toHaveLength(0);
    await sheet.getByRole('button',{name:'Start sync',exact:true}).click();
    await expect(sheet.getByRole('status')).toContainText('1 added');
    expect(writes[0]).toMatchObject({summary:'Family · Library meetup',colorId:'8',reminders:{useDefault:false,overrides:[{method:'popup',minutes:360}]}});
    await sheet.getByRole('button',{name:'Save and sync now',exact:true}).click();
    await expect(sheet.getByRole('status')).toContainText('0 added');
    await sheet.getByRole('button',{name:'Stop Google Calendar sync',exact:true}).click();
    await expect(sheet.getByRole('button',{name:'Connect Google Calendar',exact:true})).toBeVisible();
    expect(writes).toHaveLength(1);
    await closeSheet(page);
    await openAdd(page);
    await sheet.getByRole('button',{name:'Enter details'}).click();
    await sheet.getByLabel('Entry type').selectOption('timetable');
    await sheet.getByLabel('Type',{exact:true}).selectOption('work');
    await sheet.getByLabel('Person',{exact:true}).selectOption({label:'Sam'});
    await sheet.getByLabel('Slot name').fill('Library shift');
    await sheet.locator('[name=date]').fill(new Date(Date.now()+86400000).toISOString().slice(0,10));
    await sheet.getByLabel('Start',{exact:true}).fill('09:00');
    await sheet.getByLabel('End',{exact:true}).fill('15:00');
    await sheet.getByLabel('Place',{exact:true}).fill('Central Library');
    await sheet.locator('button[type=submit]').click();
    await expect(sheet).toBeHidden();
    await openSettings(page, 'connections');
    await sheet.getByRole('button',{name:/^Google Calendar sync/}).click();
    await sheet.getByRole('button',{name:'Connect Google Calendar',exact:true}).click();
    const shifts = sheet.getByRole('checkbox',{name:'Include work shifts for Sam'});
    await expect(shifts).not.toBeChecked();
    await expect(sheet.getByLabel('Send work shifts to')).toBeHidden();
    await shifts.check();
    await expect(sheet.getByLabel('Person with booked shifts')).toHaveCount(0);
    await sheet.getByLabel('Send work shifts to').selectOption({label:'Test Work'});
    await sheet.getByRole('button',{name:'Start sync',exact:true}).click();
    await expect(sheet.getByRole('status')).toContainText('Work · 1 added');
    expect(writes.at(-1)).toMatchObject({summary:'Work · Central Library'});
    expect(writes.at(-1)).not.toHaveProperty('colorId');
    await expect(shifts).toBeChecked();
    await shifts.uncheck();
    await sheet.getByLabel('Family activities calendar').selectOption({label:'Test Family'});
    await sheet.getByRole('button',{name:'Save and sync now',exact:true}).click();
    await expect(sheet.getByRole('status')).toContainText('Family · 0 added');
    await expect(sheet.getByRole('status')).not.toContainText('Work ·');
    expect(writes).toHaveLength(2);
    await page.goto('/?notifications=1');
    const reports = sheet.locator('.notification-entry').filter({has:page.getByText('Google Calendar sync',{exact:true})});
    await expect(reports.filter({hasText:'Added · Family · Library meetup'})).toContainText('Family · 1 added');
    await expect(reports.filter({hasText:'Added · Work · Central Library'})).toContainText('Work · 1 added');
    await expect(reports.first()).toContainText('Family · 0 added');
    await expect(sheet.getByRole('button',{name:/Google Calendar.*Reconnect/})).toBeVisible();
  });
  test('welcome choices and storage disclosures fit phone, large text and desktop layouts', async ({ page }) => {
    test.skip(process.env.TS_DESCRIPTION_SOURCE !== '1', 'Uses the source Spark configuration.');
    await page.route('**/firebase-config.js', route => route.fulfill({ contentType: 'text/javascript',
      body: 'export const runtime = { spark: true, firebase: {projectId: "demo-device-only"} };' }));
    await page.goto('/');
    const create = page.getByRole('button', { name: 'Create a private household' });
    await expect(create).toBeVisible();
    for (const [width, height, size] of [[360, 740, 100], [1280, 800, 100], [320, 640, 200]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(size => { document.documentElement.style.fontSize = size + '%'; }, size);
      const { overflow, targets, heading, primary } = await page.locator('.welcome').evaluate(el => ({
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        targets: [...el.querySelectorAll('button, a')].map(b => b.getBoundingClientRect().height),
        heading: el.querySelector('h1').getBoundingClientRect().top + scrollY,
        primary: el.querySelector('[data-action="private-create"]').getBoundingClientRect().bottom + scrollY,
      }));
      expect(overflow).toBe(false);
      expect(targets.length).toBe(6);
      expect(Math.min(...targets)).toBeGreaterThanOrEqual(48);
      if (size === 100) {
        expect(heading).toBeLessThan(220);
        expect(primary).toBeLessThan(height / 2);
      }
      await expect(page.getByRole('link', { name: 'Privacy notice' })).toHaveAttribute('href', '/privacy');
    }
    await create.click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('radio', { name: 'On this device' })).toHaveAccessibleDescription(/backup/);
    await expect(sheet.getByRole('radio', { name: 'Sync privately across phones' })).toHaveAccessibleDescription(/family link/);
    await expect(sheet.getByRole('link', { name: 'Privacy notice' })).toBeVisible();
  });
  test('a family can create, reopen and delete a real local schedule without contacting a cloud service', async ({ page }) => {
    test.skip(process.env.TS_DESCRIPTION_SOURCE !== '1', 'Uses the source Spark configuration.');
    const external = [];
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname !== '127.0.0.1') { external.push(url.hostname); return route.abort(); }
      if (url.pathname === '/firebase-config.js')
        return route.fulfill({ contentType: 'text/javascript', body:
          'export const runtime = { spark: true, firebase: {projectId: "demo-device-only"} };' });
      return route.continue();
    });
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
    await page.getByRole('button', { name: 'Create a private household' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByLabel('On this device')).toBeChecked();
    await sheet.getByLabel('Household name').fill('Oak family');
    await sheet.getByLabel('Children’s names').fill('Alva');
    await sheet.getByRole('button', { name: 'Create household' }).click();
    await expect(page.locator('.household-name')).toHaveText('Oak family');
    await expect(sheet).toBeHidden();
    await openAdd(page);
    await sheet.getByRole('button', { name: 'Enter details' }).click();
    await sheet.getByLabel('Event name').fill('Library visit');
    await sheet.getByRole('button', { name: 'Add event' }).click();
    await expect(sheet.getByRole('heading', { name: 'Library visit' })).toBeVisible();
    expect(new URL(page.url()).search).toBe('');
    await page.reload();
    await expect(sheet.getByRole('heading', { name: 'Library visit' })).toBeVisible();
    await closeSheet(page);
    const access = async () => {
      await openSettings(page, 'family');
      await sheet.getByRole('button', { name: /^Private household access/ }).click();
    };
    await access();
    await sheet.getByRole('button', { name: 'Close this family', exact: true }).click();
    await page.getByRole('button', { name: 'Open family on this device' }).click();
    await expect(page.locator('.household-name')).toHaveText('Oak family');
    await access();
    await sheet.getByRole('button', { name: 'Delete from this device', exact: true }).click();
    await expect(sheet.getByRole('heading', { name: 'Delete from this device?' })).toBeVisible();
    await sheet.getByRole('button', { name: 'Delete from this device', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Create a private household' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open family on this device' })).toHaveCount(0);
    expect(external).toEqual([]);
  });
});

test('a Gmail owner reviews one forwarded message, retries an edited selection and hides another on this device', { tag: '@description' }, async ({ page }) => {
  test.skip(process.env.TS_DESCRIPTION_SOURCE !== '1', 'Uses the source store with a fictional Gmail mailbox.');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
  await page.evaluate(async () => {
    const { store } = await import('/adapter.js');
    const state = store.state;
    Object.assign(state, { mode: 'firebase', spark: true, gmailAvailable: true, online: true });
    state.settings.gmailForwarding = { status: 'connected', address: 'family+example@gmail.com' };
    const headers = [
      { id: 'one', subject: 'School update', receivedAt: '2026-10-17T14:00:00Z' },
      { id: 'two', subject: 'Thank you', receivedAt: '2026-10-17T13:00:00Z' },
    ];
    const calls = window.mailTest = { read: [], hidden: [], saved: [] };
    let failed = false;
    store.listForwardedMail = async cursor => ({
      messages: headers.slice(cursor ? 1 : 0, cursor ? 2 : 1).filter(mail => !calls.hidden.includes(mail.id)),
      nextPageToken: cursor ? undefined : 'next',
    });
    store.readForwardedMail = async id => {
      calls.read.push(id);
      return {sender:'Club <club@example.org>',text:id === 'two' ? 'Subject: Thank you\n\nThanks for helping us.' :
        'Subject: School update\n\nBasketball practice for Alva on 2031-02-04 from 16:00 to 18:00 at Maple Hall.\nThanks, the coach.'};
    };
    store.saveForwardedMail = async (id, rows) => {
      calls.saved.push(rows.map(row => ({ ...row })));
      if (!failed) { failed = true; throw Error('Try again after reconnecting.'); }
      for (const row of rows) state[row.collection].push({ id: row.id, ...row.fields });
      calls.hidden.push(id);
    };
    store.finishForwardedMail = async id => { calls.hidden.push(id); };
  });
  const sheet = page.getByRole('dialog');
  const openMail = async () => {
    await openSettings(page, 'connections');
    await sheet.getByRole('button', { name: /^Email forwarding/ }).click();
    await sheet.getByRole('button', { name: /^Review forwarded mail/ }).click();
  };
  await openMail();
  const message = sheet.getByRole('button', { name: /^School update/ });
  await expect(message).toBeVisible();
  expect(await page.evaluate(() => window.mailTest.read)).toEqual([]);
  await message.click();
  await expect(sheet.getByRole('heading', { name: 'Review email' })).toBeVisible();
  await closeSheet(page);
  expect(await page.evaluate(() => window.mailTest.hidden)).toEqual([]);
  await openMail();
  await message.click();
  const card = sheet.locator('.email-item');
  await card.getByLabel('Place', { exact: true }).fill('Elm Hall');
  await card.getByRole('checkbox').first().check();
  await sheet.getByRole('button', { name: 'Add selected' }).click();
  await expect(sheet.getByRole('alert')).toContainText('Try again');
  await sheet.getByRole('button', { name: 'Add selected' }).click();
  await expect(sheet.getByRole('heading', { name: /Basketball practice/i })).toBeVisible();
  await expect(sheet).toContainText('Elm Hall');
  const saved = await page.evaluate(() => window.mailTest.saved);
  expect(saved).toHaveLength(2);
  expect(saved[0]).toEqual(saved[1]);
  expect(saved[1][0]).toMatchObject({ id: expect.stringMatching(/^email-[0-9a-f]{64}$/), collection: 'events', index: 0,
    fields: { place: 'Elm Hall', start: '2031-02-04T16:00' } });
  expect(Object.keys(saved[1][0]).sort()).toEqual(['collection', 'fields', 'id', 'index']);
  await closeSheet(page);
  await openMail();
  await expect(message).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Show more' }).click();
  await sheet.getByRole('button', { name: /^Thank you/ }).click();
  await expect(sheet.getByRole('heading', { name: 'No schedule items found' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Hide for this session' }).click();
  await expect(sheet.getByRole('heading', { name: 'Forwarded emails' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: /^Thank you/ })).toHaveCount(0);
  expect(await page.evaluate(() => window.mailTest.hidden)).toEqual(['one', 'two']);
});
test('opening or sharing an HTML email file offline reads the table and leaves remote content unloaded', { tag: '@description' }, async ({page, context}) => {
  const raw = ['Subject: Team training', 'Date: Thu, 3 Dec 2026 00:20:00 +0200', 'Content-Type: text/html; charset=utf-8', '',
    '<html><head><style>.secret { color: red }</style></head><body><p>Dear parents,</p><table>',
    '<tr><td><p>Basketball training on 22 December 2026</p></td><td>16:00–18:00</td><td>at North Arena</td></tr>',
    '</table><img src="https://tracking.example.org/email.gif"><script>window.emailRan = true</script></body></html>'].join('\r\n');
  const externalRequests = [];
  page.on('request', request => { if (request.url().includes('tracking.example.org')) externalRequests.push(request.url()); });
  await page.goto('/');
  await waitForOfflineShell(page);
  await context.setOffline(true);
  const sheet = await openEmailEntry(page);
  await sheet.locator('input[name=emailFile]').setInputFiles({ name:'invite.eml', mimeType:'message/rfc822', buffer:Buffer.from(raw) });
  async function checkReview() {
    await expect(sheet.getByRole('heading', {name:'Review email'})).toBeVisible();
    await expect(sheet.locator('.email-item')).toHaveCount(1);
    await sheet.getByRole('button', {name:'Back', exact:true}).click();
    const text = await sheet.locator('textarea[name=description]').inputValue();
    expect(text).toContain('Date: Thu, 3 Dec 2026 00:20:00 +0200');
    expect(text).toContain('Basketball training on 22 December 2026 16:00–18:00 at North Arena');
    expect(text).not.toMatch(/\.secret|emailRan|tracking\.example/);
    expect(externalRequests).toEqual([]);
    await closeSheet(page);
  }
  await checkReview();
  await page.evaluate(source => {
    const form = document.createElement('form'), input = document.createElement('input');
    form.method = 'POST'; form.enctype = 'multipart/form-data'; form.action = '/share-target';
    const files = new DataTransfer();
    files.items.add(new File([source], 'invite.eml', {type:'message/rfc822'}));
    input.type = 'file'; input.name = 'files'; input.files = files.files;
    form.append(input); document.body.append(form); form.submit();
  }, raw);
  await expect(page).toHaveURL(/share=/);
  await checkReview();
});
const forwardedWorkshop = [
  '---------- Forwarded message ---------',
  'From: The club <coach@example.org>',
  'Date: 1 February 2031 at 09:00',
  'Subject: Basketball practice',
  '',
  'Hello parents,',
  'Basketball practice for Alva on 2031-02-04 from 16:00 to 18:00 at Maple Hall.',
  '',
  'Best regards,',
  'The club',
].join('\n');
test('a shared email resumes from extracted fields offline and stale drafts expire without opening the inbox', { tag: '@description' }, async ({ page, context }) => {
  await page.goto('/');
  await waitForOfflineShell(page);
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
  await page.evaluate(async () => {
    const database = await new Promise(resolve => {
      const request = indexedDB.open('team-sheet-device-v1', 1);
      request.onsuccess = () => resolve(request.result);
    });
    const tx = database.transaction('records', 'readwrite'), records = tx.objectStore('records');
    records.put({ kind: 'email', text: 'Expired unclaimed fixture', created: Date.now() - 3600000, scope: null, files: [] }, 'draft:abandoned');
    records.put({ kind: 'email', text: 'Expired claimed fixture', created: Date.now() - 90000000, scope: 'demo:example', files: [] }, 'draft:expired');
    await new Promise(resolve => { tx.oncomplete = resolve; });
    database.close();
  });
  await context.setOffline(true);
  await shareTextFromAndroid(page, forwardedWorkshop + '\nFictional signature 002179');
  const sheet = page.getByRole('dialog'), draftURL = page.url();
  await expect(sheet.getByRole('heading', {name:'Review email'})).toBeVisible();
  const drafts = () => page.evaluate(async () => {
    const db = await new Promise(resolve => {
      const request = indexedDB.open('team-sheet-device-v1', 1);
      request.onsuccess = () => resolve(request.result);
    });
    const range = IDBKeyRange.bound('draft:', 'draft:\uffff');
    const request = db.transaction('records').objectStore('records').getAll(range);
    const result = await new Promise(resolve => { request.onsuccess = () => resolve(request.result); });
    db.close();
    return result;
  });
  await expect.poll(async () => (await drafts()).length).toBe(1);
  const [stored] = await drafts();
  expect(stored.reviewRows).toHaveLength(1);
  expect(stored.text).toBe('');
  expect(stored.files).toHaveLength(0);
  expect(JSON.stringify(stored)).not.toMatch(/coach@example\.org|Fictional signature|Best regards|"source"/);
  await page.goto(draftURL);
  await expect(sheet.getByRole('heading', { name: 'Review email' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Add selected' }).click();
  await expect(sheet.getByRole('heading', { name: 'Basketball practice' })).toBeVisible();
  expect(await drafts()).toEqual([]);
});
const swedishCup = [
  'Hej alla föräldrar! Vintercupen 2026 närmar sig.',
  'Vintercupen spelas 26–29 december i Nordhallen.',
  'Kioskpass: 27 december kl. 16.30–18.30 i Nordhallen.',
  'Svara senast 4 december.',
  '',
  'Vänliga hälsningar,',
  'Klubbkansliet',
].join('\n');
for (const allowPaste of [true, false]) {
  const scenario = allowPaste ? 'reads the clipboard on request' : 'allows manual paste when clipboard access is denied';
  test('Add from email ' + scenario + ' and preserves the text through review', { tag: '@description' }, async ({ page }) => {
    const text = forwardedWorkshop;
    await page.addInitScript(({ allowPaste, text }) => {
      window.emailClipboardReads = 0;
      Object.defineProperty(navigator, 'clipboard', { value: {
        async readText() {
          window.emailClipboardReads++;
          if (!allowPaste) throw new DOMException('Clipboard access denied', 'NotAllowedError');
          return text;
        },
      } });
    }, { allowPaste, text });
    await page.goto('/?calendar=day&date=2031-02-04');
    const sheet = await openEmailEntry(page);
    const field = sheet.getByRole('textbox', { name: 'Email message', exact: true });
    const paste = sheet.getByRole('button', { name: 'Paste', exact: true });
    const review = sheet.getByRole('button', { name: 'Find events and to-dos', exact: true });
    await expect(field).toBeEmpty();
    await expect(paste).toBeVisible();
    expect(await page.evaluate(() => window.emailClipboardReads)).toBe(0);
    await paste.click();
    if (!allowPaste) {
      await expect(field).toBeEmpty();
      await field.fill(text);
    }
    await expect(field).toHaveValue(text);
    await expect(paste).toBeHidden();
    await review.click();
    await expect(sheet.getByRole('heading', { name: 'Review email', exact: true })).toBeVisible();
    const item = sheet.locator('.email-item');
    await expect(item).toHaveCount(1);
    await expect(item.getByRole('checkbox', { name: /basketball practice/i })).toBeChecked();
    await expect(item.getByLabel('Date', { exact: true })).toHaveValue('2031-02-04');
    await expect(item.getByLabel('Start time', { exact: true })).toHaveValue('16:00');
    await expect(item.getByLabel('End time', { exact: true })).toHaveValue('18:00');
    await expect(item.getByLabel('Place', { exact: true })).toHaveValue('Maple Hall');
    const title = await item.getByLabel('Title', { exact: true }).inputValue();
    expect(title).toMatch(/basketball practice/i);
    expect(title).not.toMatch(/subject:|parents|forwarded|regards/i);
    await page.goBack();
    await expect(field).toHaveValue(text);
    await expect(paste).toBeHidden();
    expect(await page.evaluate(() => window.emailClipboardReads)).toBe(1);
    await review.click();
    const entry = page.locator('.planner-agenda .event-row').filter({ hasText: title });
    await expect(entry).toHaveCount(0);
    if (allowPaste) {
      await sheet.getByRole('button', { name: 'Add selected', exact: true }).click();
      await expect(sheet.getByRole('heading', { name: title, exact: true })).toBeVisible();
      await closeSheet(page);
      await expect(entry).toHaveCount(1);
    } else {
      await closeSheet(page);
      await expect(entry).toHaveCount(0);
    }
  });
}
test('Describe an event recognizes a pasted whole email without extra instructions', { tag: '@description' }, async ({ page }) => {
  await page.goto('/');
  const sheet = await openDescription(page);
  await sheet.getByLabel('What’s happening?').fill(swedishCup.replaceAll('\n', ' '));
  await sheet.getByRole('button', { name: 'Fill in details' }).click();
  await expect(sheet.getByRole('heading', { name: 'Review email' })).toBeVisible();
  await expect(sheet.locator('.email-item')).toHaveCount(3);
  await expect(sheet.locator('[data-email-title]').first()).toContainText('Vintercupen');
});

test('a whole Swedish club email keeps the tournament, shift and reply deadline separate', { tag: '@description' }, async ({ page }) => {
  await page.goto('/?calendar=day&date=2026-12-03');
  const sheet = await openEmailEntry(page);
  await sheet.getByRole('textbox', { name: 'Email message' }).fill(swedishCup);
  await sheet.getByRole('button', { name: 'Find events and to-dos' }).click();
  const items = sheet.locator('.email-item');
  await expect(items).toHaveCount(3);
  const tournament = items.filter({ has: page.locator('[data-email-title]').filter({ hasText: /^Vintercupen(?: 2026)?$/i }) });
  const shift = items.filter({ has: page.getByRole('checkbox', { name: /Kiosk/i }) });
  const deadline = items.filter({ has: page.getByLabel('Due date', { exact: true }) });
  await expect(tournament.getByLabel('Date', { exact: true })).toHaveValue('2026-12-26');
  await expect(tournament.getByLabel('Last date', { exact: true })).toHaveValue('2026-12-29');
  await expect(shift.getByLabel('Start time', { exact: true })).toHaveValue('16:30');
  await expect(shift.getByLabel('End time', { exact: true })).toHaveValue('18:30');
  await expect(shift.getByLabel('Date', { exact: true })).toHaveValue('2026-12-27');
  await shift.getByRole('checkbox').first().uncheck();
  await expect(deadline.getByLabel('Due date', { exact: true })).toHaveValue('2026-12-04');
  await deadline.getByLabel('Title', { exact: true }).fill('Answer the cup invitation');
  await sheet.getByRole('button', { name: 'Add selected', exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(page.locator('.planner-agenda')).toContainText('Vintercupen');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('teamsheet-demo-v1')));
  const cups = saved.events.filter(row => row.title.includes('Vintercupen'));
  expect(cups).toHaveLength(1);
  expect(cups[0]).toMatchObject({ start: '2026-12-26', end: '2026-12-29' });
  expect(cups[0].title).not.toMatch(/Hej|föräldrar|närmar sig/i);
  expect(saved.events.some(row => /kiosk/i.test(row.title))).toBe(false);
  expect(saved.todos.filter(row => row.title === 'Answer the cup invitation')).toMatchObject([{ due: '2026-12-04', eventId: cups[0].id }]);
  await openEmailEntry(page);
  await sheet.getByRole('textbox', { name: 'Email message' }).fill(swedishCup);
  await sheet.getByRole('button', { name: 'Find events and to-dos' }).click();
  await expect(sheet.getByRole('checkbox', { name: /Already added/ })).toHaveCount(2);
  await expect(shift.getByRole('checkbox', { name: /Kiosk/i })).toBeEnabled();
});
test('adding a time to a multi-day email event validates all selected items before saving', { tag: '@description' }, async ({ page }) => {
  const email = [
    'Subject: Harbor Cup 2026', '', 'Hello families,',
    'Please reply by 4 December.',
    'Harbor Cup takes place 26–29 December at West Arena.',
    'Kiosk shift on 27 December from 16:00 to 18:00 at West Arena.',
  ].join('\n');
  await page.goto('/?calendar=day&date=2026-12-03');
  const sheet = await openEmailEntry(page);
  await sheet.getByRole('textbox', { name: 'Email message' }).fill(email);
  await sheet.getByRole('button', { name: 'Find events and to-dos' }).click();
  const items = sheet.locator('.email-item');
  await expect(items).toHaveCount(3);
  await expect(items.first().getByRole('checkbox', { name: /Reply/ })).toBeChecked();
  const tournament = items.filter({ has: page.getByText('Harbor Cup', { exact: true }) });
  const skipped = items.filter({ has: page.getByText('Kiosk shift', { exact: true }) });
  await skipped.getByRole('checkbox', { name: /Kiosk shift/ }).uncheck();
  await skipped.getByLabel('Date', { exact: true }).fill('');
  await tournament.getByLabel('Start time', { exact: true }).fill('14:00');
  const add = sheet.getByRole('button', { name: 'Add selected', exact: true });
  await add.click();
  await expect(sheet.getByRole('alert')).toContainText(/end time/i);
  const savedEmailItems = () => page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('teamsheet-demo-v1')) || {};
    return [...(saved.events || []), ...(saved.todos || [])].filter(row => row.id.startsWith('email-'));
  });
  expect(await savedEmailItems()).toHaveLength(0);
  await tournament.getByLabel('End time', { exact: true }).fill('18:30');
  await add.click();
  await expect(sheet).toBeHidden();
  await expect(page.locator('.planner-agenda')).toContainText('Harbor Cup');
  const records = await savedEmailItems();
  expect(records).toHaveLength(2);
  expect(records).toEqual(expect.arrayContaining([
    expect.objectContaining({ title: 'Harbor Cup', start: '2026-12-26T14:00', end: '2026-12-29T18:30' }),
    expect.objectContaining({ due: '2026-12-04' }),
  ]));
});
test('a club thank-you email with no schedule does not create an event for today', { tag: '@description' }, async ({ page }) => {
  await page.goto('/?calendar=day&date=2026-12-03');
  const sheet = await openEmailEntry(page);
  const email = 'Subject: Thank you\n\nHi parents,\nThanks for all your help at the raffle! We will send the new schedule once the venue is booked.\n\nThe club';
  await sheet.getByRole('textbox', { name: 'Email message' }).fill(email);
  await sheet.getByRole('button', { name: 'Find events and to-dos' }).click();
  await expect(sheet.getByRole('heading', { name: 'No schedule items found' })).toBeVisible();
  await expect(sheet.locator('.email-item')).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'Add selected' })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Back to email' }).click();
  await expect(sheet.getByRole('textbox', { name: 'Email message' })).toHaveValue(email);
});
test('sharing a whole club message on Android opens its calendar proposals without retyping', { tag: '@description' }, async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.activity-overview')).toBeVisible();
  await waitForOfflineShell(page);
  await shareTextFromAndroid(page, forwardedWorkshop);
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('heading', { name: 'Review email', exact: true })).toBeVisible();
  const item = sheet.locator('.email-item');
  await expect(item).toHaveCount(1);
  await expect(item.getByRole('checkbox', { name: /basketball practice/i })).toBeChecked();
  await expect(sheet.getByRole('button', { name: 'Add selected' })).toBeEnabled();
  await expect(sheet.getByRole('textbox', { name: 'Email message' })).toHaveCount(0);
});
test('calendar slots and title-only match details display the two club crests', async ({ page }) => {
  const id = 'ev-20261018-hoops-match';
  for (const [period, width] of [['day', 1200], ['week', 390]]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/?calendar=' + period + '&date=2026-10-18');
    const slot = page.locator('.planner-block[data-id="' + id + '"]');
    const badges = slot.locator('img.grid-crest');
    await expect(badges).toHaveCount(2);
    await expect(badges.first()).toBeVisible();
    await expect(badges.nth(1)).toBeVisible();
    await expect(badges.nth(1)).toHaveAttribute('title', 'Eastside BK');
    const agenda = page.locator('.planner-agenda .event-row[data-id="' + id + '"]');
    await expect(agenda.locator('.club-opponents img')).toBeVisible();
    await slot.click();
    const detail = page.getByRole('dialog');
    await expect(detail.locator('.club-opponents')).toContainText('Eastside BK');
    await expect(detail.locator('.club-opponents img')).toBeVisible();
    await closeSheet(page);
  }
});
test('Add stays above the phone tab bar after scrolling and opens the current action', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/');
  const add = page.getByRole('button', { name: 'Add to the schedule', exact: true });
  await expect(add).toHaveCount(1);
  const initial = await add.boundingBox();
  const nav = await page.locator('.bottom-nav').boundingBox();
  expect(initial.width).toBeGreaterThanOrEqual(48);
  expect(initial.height).toBeGreaterThanOrEqual(48);
  expect(360 - initial.x - initial.width).toBeCloseTo(16, 0);
  expect(nav.y - initial.y - initial.height).toBeGreaterThanOrEqual(8);
  expect(nav.y - initial.y - initial.height).toBeLessThan(24);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
  expect(await add.boundingBox()).toEqual(initial);
  await add.click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('heading', { name: 'Add to calendar', exact: true })).toBeVisible();
  const choices = sheet.locator('.sheet-body button');
  await expect(choices).toHaveCount(3);
  const names = ['Describe an event', 'Enter details', 'Import an image'];
  for (const name of names) await expect(sheet.getByRole('button', { name, exact: true })).toBeVisible();
  const sizes = await choices.evaluateAll(buttons => buttons.map(button => {
    const { top, bottom, height, width } = button.getBoundingClientRect();
    return { top, bottom, height, width };
  }));
  for (const size of sizes) {
    expect(size.top).toBeGreaterThanOrEqual(0);
    expect(size.bottom).toBeLessThanOrEqual(640);
    expect(size.height).toBeGreaterThanOrEqual(48);
    expect(size.height).toBeCloseTo(sizes[0].height, 0);
    expect(size.width).toBeCloseTo(sizes[0].width, 0);
  }
  await expect(sheet.getByRole('textbox')).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('.bottom-nav [data-id="tasks"]').click();
  const taskAdd = page.getByRole('button', { name: 'Add a to-do', exact: true });
  await taskAdd.click();
  await expect(sheet.locator('form[data-collection="todos"]')).toBeVisible();
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await page.setViewportSize({ width: 1200, height: 800 });
  await expect(taskAdd).not.toHaveCSS('position', 'fixed');
  await expect(taskAdd).toHaveText('Add');
  await page.setViewportSize({ width: 320, height: 675 });
  await page.locator('.bottom-nav [data-id="calendar"]').click();
  await page.addStyleTag({ content: ':root { font-size: 21px !important; }' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const narrow = await add.boundingBox();
  expect(narrow.x + narrow.width).toBeLessThanOrEqual(320);
  await page.locator('.bottom-nav [data-id="today"]').click();
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
});
test('describing Alva’s party offline creates an editable event that can be removed from its details', { tag: '@description' }, async ({ page, context }) => {
  // The household demo clock says Saturday Oct 17 even when a different date is open.
  await page.goto('/?calendar=day&date=2026-10-25');
  await waitForOfflineShell(page);
  await context.setOffline(true);
  const sheet = await openDescription(page);
  const description = sheet.getByLabel('What’s happening?');
  const fill = sheet.getByRole('button', { name: 'Fill in details' });
  await description.fill(partyDescription);
  await fill.click();
  await expect(sheet.getByRole('heading', { name: 'Review event' })).toBeVisible();
  await expect(sheet.getByLabel('Event name')).toHaveValue('Party');
  await expect(sheet.getByLabel('Date', { exact: true })).toHaveValue('2026-10-18');
  await expect(sheet.getByLabel('Start time')).toHaveValue('17:00');
  await expect(sheet.getByLabel('End time', { exact: true })).toBeVisible();
  await expect(sheet.getByLabel('End time', { exact: true })).toHaveValue('20:00');
  const place = sheet.getByLabel('Place', { exact: true });
  await expect(place).toBeVisible();
  await expect(place).toHaveValue('Lönnvik');
  await expect(sheet.getByLabel('Alva', { exact: true })).toBeChecked();
  await expect(sheet.locator('input[name=personIds]:checked')).toHaveCount(1);
  await place.fill('Lönnvik community hall');
  await sheet.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(description).toHaveValue(partyDescription);
  await fill.click();
  await expect(place).toHaveValue('Lönnvik community hall');
  await sheet.getByRole('button', { name: 'Add event' }).click();
  await expect(sheet.getByRole('heading', { name: 'Party', exact: true })).toBeVisible();
  const link = page.url();
  expect(new URL(link).searchParams.get('event')).toBeTruthy();
  await page.reload();
  await expect(page).toHaveURL(link);
  await expect(sheet).toContainText('Lönnvik community hall');
  await sheet.getByRole('button', { name: 'Edit details' }).click();
  await expect(sheet.getByLabel('Date', { exact: true })).toHaveValue('2026-10-18');
  await expect(sheet.getByLabel('Start time')).toHaveValue('17:00');
  await expect(sheet.getByLabel('End time', { exact: true })).toHaveValue('20:00');
  await expect(sheet.getByLabel('Alva', { exact: true })).toBeChecked();
  await closeSheet(page);
  await page.goto('/?calendar=day&date=2026-10-18');
  const party = page.locator('.planner-agenda .event-row').filter({ hasText: 'Party' });
  await expect(party).toHaveCount(1);
  await party.click();
  await sheet.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(sheet.getByRole('heading', { name: 'Remove this item?' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Go back', exact: true }).click();
  await expect(sheet.getByRole('heading', { name: 'Party', exact: true })).toBeVisible();
  await sheet.getByRole('button', { name: 'Remove', exact: true }).click();
  await sheet.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(sheet).toBeHidden();
  await page.reload();
  await expect(page.locator('.planner-agenda')).toBeVisible();
  await expect(party).toHaveCount(0);
});

test('pasting the party description from the image screen can be reviewed and dismissed without saving', { tag: '@description' }, async ({ page }) => {
  await page.goto('/?calendar=day&date=2026-10-18');
  const sheet = await openAdd(page);
  await sheet.getByRole('button', { name: 'Import an image', exact: true }).click();
  await sheet.getByLabel('Message', { exact: true }).fill(partyDescription);
  await sheet.locator('form[data-form=import] button[type=submit]:not([name])').click();
  await expect(sheet.getByRole('heading', { name: 'Review event' })).toBeVisible();
  await expect(sheet.getByLabel('Place', { exact: true })).toHaveValue('Lönnvik');
  await expect(sheet.getByLabel('End time', { exact: true })).toHaveValue('20:00');
  await closeSheet(page);
  await page.reload();
  await expect(page.locator('.planner-agenda')).toBeVisible();
  await expect(page.locator('.planner-agenda .event-row').filter({ hasText: 'Party' })).toHaveCount(0);
});

test('a short description uses the selected day and invites the parent to check it', { tag: '@description' }, async ({ page }) => {
  await page.goto('/?calendar=day&date=2026-10-25');
  const sheet = await openDescription(page);
  await sheet.getByLabel('What’s happening?').fill('Dentist appointment');
  await sheet.getByRole('button', { name: 'Fill in details' }).click();
  await expect(sheet.getByLabel('Event name')).toHaveValue('Dentist appointment');
  await expect(sheet.getByLabel('Date', { exact: true })).toHaveValue('2026-10-25');
  await expect(sheet.getByLabel('Start time')).toHaveValue('');
  await expect(sheet.getByLabel('End time', { exact: true })).toHaveValue('');
  await expect(sheet.getByText(/check the date/i)).toBeVisible();
});

test('a bounded weekly training series can be reviewed and revisited offline', { tag: '@description' }, async ({ page, context }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await page.goto('/');
  await waitForOfflineShell(page);
  await context.setOffline(true);
  await verifyWeeklyTraining(page, () => page.screenshot({ path: testInfo.outputPath('review-series.png') }));
});

test('pasting a Friday night shift saves a weekly roster across New Year', { tag: '@description' }, async ({ page }) => {
  await page.goto('/?calendar=day&date=2026-10-17');
  const sheet = await openAdd(page);
  await sheet.getByRole('button', { name: 'Import an image', exact: true }).click();
  await sheet.getByLabel('Message', { exact: true }).fill(
    'Night shift for Sam every Friday from 22:00 to 06:00, starting 2026-12-18 through 2027-01-08 at Cedar Hall'
  );
  await sheet.locator('form[data-form=import] button[type=submit]:not([name])').click();
  await expect(sheet.getByRole('heading', { name: 'Review weekly event' })).toBeVisible();
  await expect(sheet.getByLabel('Event name')).toHaveValue('Night shift');
  await expect(sheet.getByLabel('Repeats every')).toHaveValue('5');
  await expect(sheet.getByLabel('Starts on')).toHaveValue('2026-12-18');
  await expect(sheet.getByLabel('Through')).toHaveValue('2027-01-08');
  await expect(sheet.getByLabel('Sam', { exact: true })).toBeChecked();
  await expect(sheet.getByLabel('Place', { exact: true })).toHaveValue('Cedar Hall');
  await sheet.getByRole('button', { name: 'Save series' }).click();
  await expect(page).toHaveURL(url => /^s:.+:2026-12-18$/.test(url.searchParams.get('event') || ''));
  await expect(sheet.getByRole('heading', { name: 'Night shift' })).toBeVisible();
  const occurrence = new URL(page.url()).searchParams.get('event');
  expect(occurrence).toMatch(/^s:.+:2026-12-18$/);
  const data = await page.evaluate(() => JSON.parse(localStorage.getItem('teamsheet-demo-v1')));
  const shifts = data.timetable.filter(row => row.id === occurrence.split(':')[1]);
  expect(shifts).toHaveLength(1);
  expect(shifts[0]).toMatchObject({ kind: 'work', person: 'sam', day: 5, from: '2026-12-18', to: '2027-01-08',
    start: '22:00', end: '06:00' });
  await page.goto('/?calendar=day&date=2027-01-01');
  await expect(page.locator('.planner-block.kind-work').filter({ hasText: 'Night shift' })).toBeVisible();
});

test('complex repeats ask for clarification and the parent can rephrase in place', { tag: '@description' }, async ({ page }) => {
  await page.goto('/');
  const sheet = await openDescription(page);
  const description = sheet.getByLabel('What’s happening?');
  for (const text of ['Every other Friday, board games for Sam at 7pm',
    'Every Monday and Thursday, practice for Theo at 16:00']) {
    await description.fill(text);
    await sheet.getByRole('button', { name: 'Fill in details' }).click();
    await expect(sheet.getByRole('alert')).toBeVisible();
    await expect(description).toHaveValue(text);
    await expect(sheet.getByRole('button', { name: /save series|add event/i })).toHaveCount(0);
  }
  await description.fill('Reading circle every Wednesday at 18:00 for Alva');
  await sheet.getByRole('button', { name: 'Fill in details' }).click();
  await expect(sheet.getByLabel('Event name')).toHaveValue('Reading circle');
  await expect(sheet.getByLabel('Repeats every')).toHaveValue('3');
  await expect(sheet.getByLabel('Through')).toHaveValue('');
  await expect(sheet.getByLabel('Starts on')).toHaveValue('2026-10-21');
  const end = sheet.getByLabel('End time', { exact: true });
  await expect(end).toBeVisible();
  await expect(end).toHaveValue('');
  await end.fill('19:00');
  await sheet.getByRole('button', { name: 'Save series' }).click();
  await expect(page).toHaveURL(url => /^r:.+:2026-10-21$/.test(url.searchParams.get('event') || ''));
  await expect(sheet.getByRole('heading', { name: 'Reading circle', exact: true })).toBeVisible();
});

test('a revised weekly description reuses the known club and the revised weekday', { tag: '@description' }, async ({ page }) => {
  await page.goto('/');
  const sheet = await openDescription(page);
  const describe = sheet.getByLabel('What’s happening?');
  const fill = sheet.getByRole('button', { name: 'Fill in details' });
  await describe.fill('Court practice for Theo every Tuesday from 17:00 to 18:00, club northside hk');
  await fill.click();
  await expect(sheet.getByLabel('Repeats every')).toHaveValue('2');
  await sheet.getByRole('button', { name: 'Back' }).click();
  await describe.fill('Court practice for Theo every Thursday from 17:00 to 18:00, club northside hk');
  await fill.click();
  await expect(sheet.getByLabel('Repeats every')).toHaveValue('4');
  await expect(sheet.getByLabel('Starts on')).toHaveValue('2026-10-22');
  await sheet.getByRole('button', { name: 'Save series' }).click();
  await expect(page).toHaveURL(url => /^r:.+:2026-10-22$/.test(url.searchParams.get('event') || ''));
  await expect(sheet.getByRole('heading', { name: 'Court practice' })).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('teamsheet-demo-v1')));
  const rows = saved.routine.filter(row => row.label === 'Court practice');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ day: 4, from: '2026-10-22', start: '17:00', personIds: ['theo'], club: 'northside' });
});

test('describing a Christmas break reviews both dates and pauses only the selected children’s lessons', { tag: '@description' }, async ({ page, context }) => {
  await page.goto('/?calendar=day&date=2026-10-19');
  await waitForOfflineShell(page);
  await context.setOffline(true);
  const sheet = await openDescription(page);
  const description = 'From 18 of december ro 6 of January is school Christmas brrak for Alva and Theo';
  const fill = sheet.getByRole('button', { name: 'Fill in details' });
  await sheet.getByLabel('What’s happening?').fill(description);
  await fill.click();
  await expect(sheet.getByRole('heading', { name: 'Review school holiday' })).toBeVisible();
  await expect(sheet.getByLabel('Holiday name')).toHaveValue('Christmas break');
  await expect(sheet.getByLabel('From', { exact: true })).toHaveValue('2026-12-18');
  await expect(sheet.getByLabel('Through', { exact: true })).toHaveValue('2027-01-06');
  const children = sheet.getByRole('group', { name: 'Children' });
  await expect(children.getByRole('checkbox', { checked: true })).toHaveCount(2);
  await expect(children.getByLabel('Sam', { exact: true })).toHaveCount(0);
  await expect(sheet.locator('input[type=time], input[name=place]')).toHaveCount(0);
  await children.getByLabel('Theo', { exact: true }).uncheck();
  await sheet.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(sheet.getByLabel('What’s happening?')).toHaveValue(description);
  await fill.click();
  await expect(children.getByLabel('Theo', { exact: true })).not.toBeChecked();
  await sheet.getByRole('button', { name: 'Add school holiday' }).click();
  await expect(sheet.getByRole('heading', { name: 'Christmas break' })).toBeVisible();
  const link = page.url();
  expect(new URL(link).searchParams.get('event')).toMatch(/^b:.+:2026-12-18$/);
  await expect(sheet.locator('dl')).toContainText('Jan 6, 2027');
  await sheet.getByRole('button', { name: 'Back', exact: true }).click();
  await fill.click();
  await expect(page).toHaveURL(link);
  await page.reload();
  await expect(sheet.getByRole('heading', { name: 'Christmas break' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Edit details' }).click();
  await sheet.getByLabel('Holiday name').fill('Christmas school break');
  await sheet.getByRole('button', { name: 'Save changes' }).click();
  await expect(sheet.getByRole('heading', { name: 'Christmas school break' })).toBeVisible();
  await closeSheet(page);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('teamsheet-demo-v1')));
  const holidays = saved.breaks.filter(row => row.from === '2026-12-18');
  expect(holidays).toHaveLength(1);
  expect(holidays[0]).toMatchObject({ label: 'Christmas school break', who: ['alva'], to: '2027-01-06' });
  expect(saved.events.some(row => /Christmas/i.test(row.title))).toBe(false);
  for (const [day, lessonsPaused] of [['2027-01-04', true], ['2027-01-11', false]]) {
    await page.goto('/?calendar=day&date=' + day);
    await expect(page.locator('.planner-block[data-id="school-day:theo:' + day + '"]')).toBeVisible();
    await expect(page.locator('.planner-block[data-id="school-day:alva:' + day + '"]')).toHaveCount(lessonsPaused ? 0 : 1);
    await expect(page.locator('.planner-agenda .event-row').filter({ hasText: 'Christmas school break' }))
      .toHaveCount(lessonsPaused ? 1 : 0);
  }
});

test('an incomplete holiday asks for the missing date and child before saving', { tag: '@description' }, async ({ page }) => {
  await page.goto('/');
  const sheet = await openDescription(page);
  await sheet.getByLabel('What’s happening?').fill('Winter break until December 19 for Zoe');
  await sheet.getByRole('button', { name: 'Fill in details' }).click();
  const first = sheet.getByLabel('From', { exact: true });
  await expect(first).toHaveValue('');
  await expect(sheet.getByLabel('Through', { exact: true })).toHaveValue('2026-12-19');
  await expect(sheet.locator('input[name=personIds]:checked')).toHaveCount(0);
  await first.fill('2026-12-18');
  await sheet.getByRole('button', { name: 'Add school holiday' }).click();
  await expect(sheet.getByRole('alert')).toContainText('Select the children');
  await sheet.getByLabel('Theo', { exact: true }).check();
  await sheet.getByRole('button', { name: 'Add school holiday' }).click();
  await expect(sheet.getByRole('heading', { name: 'Winter break', exact: true })).toBeVisible();
});

test('a school description previews just the lessons that appear around autumn break', { tag: '@description' }, async ({ page }) => {
  await page.goto('/');
  const sheet = await openDescription(page);
  await sheet.getByLabel('What’s happening?').fill(
    'Every Monday starting next week through November 2, school tutoring for Alva from 14:00 to 15:00 at Maple Hall'
  );
  await sheet.getByRole('button', { name: 'Fill in details' }).click();
  const recap = sheet.getByRole('region', { name: 'Weekly event summary' });
  await expect(recap).toContainText('2 occurrences');
  await expect(recap).toContainText('Maple Hall');
  await sheet.getByRole('button', { name: 'Save series' }).click();
  await expect(page).toHaveURL(url => /^s:.+:2026-10-19$/.test(url.searchParams.get('event') || ''));
  await closeSheet(page);
  const settings = await openCalendarSettings(page);
  await settings.getByRole('combobox', { name: 'School schedule' }).selectOption('lessons');
  await closeSheet(page);
  for (const [date, count] of [['2026-10-26', 0], ['2026-11-02', 1], ['2026-11-09', 0]]) {
    await page.goto('/?calendar=day&date=' + date);
    await expect(page.locator('.planner-day-column[data-date="' + date + '"]')).toBeAttached();
    await expect(page.locator('.planner-block.kind-school').filter({ hasText: 'School tutoring' })).toHaveCount(count);
  }
});
test('select a possible match, export it and confirm the same household event', async ({ page }) => {
  const match = 'ev-20261024-northside-t1';
  const sheet = page.getByRole('dialog');
  await page.goto('/?calendar=week');
  await openPossibleEvents(page);
  await sheet.getByLabel('Club', { exact: true }).selectOption('northside');
  await sheet.getByLabel('Team', { exact: true }).selectOption('Northside HF 1');
  const choice = sheet.getByRole('checkbox', { name: /Northside HF 1/ });
  const save = sheet.getByRole('button', { name: 'Export selected (.ics)' });
  await choice.uncheck();
  await expect(save).toBeDisabled();
  await choice.check();
  const { filename, ics } = await readCalendarDownload(page, save);
  expect(filename).toBe('possible-events.ics');
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  expect(ics).toContain('STATUS:TENTATIVE');
  expect(ics).toContain('ev%3A' + match);
  await sheet.getByRole('button', { name: 'Details', exact: true }).click();
  const google = new URL(await sheet.getByRole('link', { name: 'Google Calendar' }).getAttribute('href'));
  expect(google.searchParams.get('dates')).toBe('20261024T080000Z/20261024T094000Z');
  expect(google.searchParams.get('location')).toBe('West Hall');
  await sheet.getByRole('button', { name: 'Going', exact: true }).click();
  await expect(sheet.locator('.detail-states .state-word')).toHaveText(['Possible', 'Going']);
  await sheet.getByRole('button', { name: 'Confirm in household schedule' }).click();
  await sheet.getByRole('button', { name: 'Confirm event', exact: true }).click();
  await expect(sheet.locator('.detail-states .state-word')).toHaveText(['Clash', 'Confirmed', 'Going']);
  await expect(sheet.getByRole('button', { name: 'Going', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(sheet.locator('.detail-states .state-word')).toHaveText(['Clash', 'Confirmed', 'Going']);
  await page.goto('/?calendar=day');
  await openPossibleEvents(page);
  await expect(sheet).toContainText('No upcoming possible events');
});

test('a possible all-day school event exports and confirms under the same event and calendar IDs', async ({ page }) => {
  await page.goto('/?calendar=day&date=2026-10-25');
  const sheet = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Add to the schedule' }).click();
  await sheet.getByRole('button', { name: 'Enter details', exact: true }).click();
  await sheet.getByLabel('Event name').fill('Class museum visit');
  await sheet.getByLabel('Category', { exact: true }).selectOption('school');
  await sheet.getByLabel('Status', { exact: true }).selectOption('tentative');
  await sheet.getByLabel('Alva', { exact: true }).check();
  await sheet.getByRole('button', { name: 'Add event' }).click();
  await expect(sheet.getByRole('heading', { name: 'Class museum visit' })).toBeVisible();
  const eventId = new URL(page.url()).searchParams.get('event');
  expect(eventId).toBeTruthy();
  await closeSheet(page);

  const list = await openPossibleEvents(page);
  await list.getByRole('checkbox', { name: /Northside HF 1/ }).uncheck();
  await expect(list.getByRole('checkbox', { name: /Class museum visit/ })).toBeChecked();
  const { ics } = await readCalendarDownload(page, list.getByRole('button', { name: 'Export selected (.ics)' }));
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  expect(ics).toContain('SUMMARY:Class museum visit');
  expect(ics).toContain('DTSTART;VALUE=DATE:20261025');
  expect(ics).toContain('DTEND;VALUE=DATE:20261026');
  expect(ics).toContain('STATUS:TENTATIVE');
  const uid = ics.split('\r\n').find((line) => line.startsWith('UID:'));
  expect(uid).toContain(encodeURIComponent('ev:' + eventId));
  await list.locator('[data-action=event][data-id="' + eventId + '"]').click();
  expect(new URL(page.url()).searchParams.get('event')).toBe(eventId);
  const going = sheet.getByRole('button', { name: 'Going', exact: true });
  await going.click();
  await sheet.getByRole('button', { name: 'Confirm in household schedule' }).click();
  await sheet.getByRole('button', { name: 'Confirm event', exact: true }).click();
  await expect(sheet.getByRole('heading', { name: 'Class museum visit' })).toBeVisible();
  await expect(going).toHaveAttribute('aria-pressed', 'true');
  const confirmed = await readCalendarDownload(page, sheet.getByRole('button', { name: 'Save .ics file' }));
  expect(confirmed.ics).toContain(uid);
  expect(confirmed.ics).toContain('STATUS:CONFIRMED');
  await page.goto('/?calendar=week');
  await openPossibleEvents(page);
  await expect(sheet.getByRole('checkbox', { name: /Class museum visit/ })).toHaveCount(0);
  await expect(sheet.getByRole('checkbox', { name: /Northside HF 1/ })).toBeVisible();
});
test('a parent can add and edit child and adult profiles and their colors @description', async ({ page }) => {
  await page.setViewportSize({width:320,height:780});
  await page.goto('/');
  const demo = page.getByRole('button', {name:'Explore the demo'});
  const settings = page.getByRole('button', {name:'Household settings'});
  async function enterDemo() {
    await expect(demo.or(settings)).toBeVisible();
    if (await demo.isVisible()) await demo.click();
  }
  await enterDemo();
  await openSettings(page, 'family');
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: /Family members/ }).click();
  await expect(sheet.getByRole('button', { name: /Invite an adult/ })).toHaveCount(0);
  for (const [name, kind] of [['Kit', 'Child'], ['Lee', 'Adult']]) {
    await sheet.getByRole('button', { name: 'Add family member', exact: true }).click();
    await sheet.getByLabel('Name', { exact: true }).fill(name);
    await expect(sheet.locator('[data-member-name]')).toHaveText(name);
    await sheet.getByLabel('Profile', { exact: true }).selectOption({ label: kind });
    const swatches = sheet.getByRole('group', {name:'Member color'});
    expect(await swatches.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    const teal = swatches.getByRole('radio',{name:'Teal',exact:true});
    if (kind === 'Child') {
      await teal.check();
      await expect(swatches.locator('[data-color-name]')).toHaveText('Teal');
    } else {
      await expect(teal).not.toBeChecked();
      await swatches.getByLabel('Custom color').fill('#31684a');
      await expect(swatches.locator('[data-color-name]')).toHaveText('#31684A');
      await expect(swatches.locator('input:checked')).toHaveCount(0);
    }
    await sheet.getByRole('button', { name: 'Add family member', exact: true }).click();
    await expect(sheet.getByRole('button', { name: name + ' ' + kind })).toBeVisible();
  }
  await sheet.getByRole('button', { name: 'Kit Child' }).click();
  await expect(sheet.getByRole('radio',{name:'Teal'})).toBeChecked();
  await sheet.getByLabel('Name', { exact: true }).fill('Kit Rowan');
  await sheet.getByRole('button', { name: 'Save changes' }).click();
  await expect(sheet.getByRole('button', { name: 'Kit Rowan Child' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await page.reload();
  await enterDemo();
  await expect(page.locator('.filter').filter({ hasText: 'Kit Rowan' })).toBeVisible();
  await expect(page.locator('.filter').filter({ hasText: 'Lee' })).toBeVisible();
  await expect(page.getByRole('button',{name:'Kit Rowan',exact:true}).locator('.filter-dot')).toHaveCSS('background-color','rgb(8, 127, 130)');
  await expect(page.getByRole('button',{name:'Lee',exact:true}).locator('.filter-dot')).toHaveCSS('background-color','rgb(49, 104, 74)');
  await page.setViewportSize({width:1280,height:800});
  await page.emulateMedia({colorScheme:'dark'});
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  await sheet.locator('[data-id=family][data-action=settings-group]').click();
  await sheet.getByRole('button', {name:/Family members/}).click();
  const lee = sheet.getByRole('button',{name:'Lee Adult'});
  const shortcut = sheet.getByRole('button',{name:'Change color for Lee',exact:true});
  await expect(shortcut.locator('.member-dot')).toHaveCSS('background-color','rgb(49, 104, 74)');
  await lee.click();
  await expect(sheet.getByLabel('Custom color')).toHaveValue('#31684a');
  await sheet.getByRole('radio',{name:'Coral'}).focus();
  await page.keyboard.press('Space');
  await expect(sheet.locator('[data-color-name]')).toHaveText('Coral');
  await sheet.getByRole('button',{name:'Back',exact:true}).click();
  await expect(shortcut.locator('.member-dot')).toHaveCSS('background-color','rgb(49, 104, 74)');
  await shortcut.click();
  await sheet.getByRole('button',{name:'Plum',exact:true}).click();
  await expect(shortcut.locator('.member-dot')).toHaveCSS('background-color','rgb(121, 81, 162)');
  await shortcut.click();
  await expect(sheet.getByRole('button',{name:'Plum',exact:true})).toHaveAttribute('aria-pressed','true');
  await sheet.getByLabel('Custom color').fill('#aa7814');
  await sheet.getByRole('button',{name:'Save custom color'}).click();
  await expect(shortcut.locator('.member-dot')).toHaveCSS('background-color','rgb(170, 120, 20)');
});
test('Today opens the filtered calendar on the requested date from phone and desktop layouts', { tag: '@description' }, async ({ page }) => {
  for (const width of [393, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Theo', exact: true }).click();
    const tomorrow = page.locator('.hero');
    await expect(tomorrow).toContainText('River Hoops');
    await expect(tomorrow).toContainText('Tomorrow');
    expect(await page.locator('main').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await tomorrow.getByRole('button', { name: /^Open calendar for/ }).click();
    await expect(page.getByRole('heading', { name: 'Calendar', exact: true })).toBeVisible();
    await expect(page.locator('.day-pick[aria-pressed=true]')).toHaveAttribute('data-id', '2026-10-18');
    await expect(page.getByRole('button', { name: 'Theo', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.planner-agenda')).toContainText('River Hoops');
  }
});

test('the morning agenda and attendance survive reopening the exact event', async ({ page }) => {
  await page.goto('/');
  const hero = cupRow(page);
  await expect(hero).toContainText('Autumn Cup');
  const expectedMeet = await page.evaluate(() =>
    new Intl.DateTimeFormat(undefined, {
      timeStyle: 'short',
      timeZone: 'UTC',
    }).format(new Date('2000-01-01T08:30:00Z')),
  );
  await expect(hero).toContainText(expectedMeet);
  await expect(hero.getByRole('link', { name: 'Directions to North Arena' })).toHaveAttribute(
    'href',
    /destination=North%20Arena/,
  );
  await hero.getByRole('button', { name: /Autumn Cup/ }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Going', exact: true }).click();
  await expect(sheet.getByRole('button', { name: 'Going', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // An immediate Android force-stop can discard WebView's buffered localStorage write.
  await page.evaluate(() => localStorage.removeItem('teamsheet-demo-v1'));
  await page.goto('/?event=' + cup + '&household=example');
  await expect(sheet.getByRole('heading', { name: 'Autumn Cup' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Going', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('Today opens the exact in-progress and all-day events after a meeting time changes', { tag: '@description' }, async ({ page }) => {
  const sheet = page.getByRole('dialog');
  const todayTab = page.locator('.bottom-nav [data-id="today"]');
  await page.goto('/');
  await cupRow(page).getByRole('button', { name: /Autumn Cup/ }).click();
  await sheet.getByRole('button', { name: 'Going', exact: true }).click();
  await sheet.getByRole('button', { name: 'Edit details' }).click();
  await sheet.getByLabel('Meet time').fill('07:30'); // The fictional household's current time.
  await sheet.getByRole('button', { name: 'Save changes' }).click();
  await expect(sheet.getByRole('heading', { name: 'Autumn Cup' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await todayTab.click();
  const underway = cupRow(page);
  await expect(underway).toContainText('Meeting now');
  await expect(page.locator('.overview-item').nth(1)).toBeVisible();
  await expect(underway).toContainText('Autumn Cup');
  await expect(underway).toContainText('Starts');
  await expect(page.locator('.event-row').filter({ hasText: 'Autumn Cup' })).toHaveCount(0);
  await underway.getByRole('button', { name: /Autumn Cup/ }).click();
  await expect(sheet.getByRole('button', { name: 'Going', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(new RegExp('event=' + cup));
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByRole('button', { name: 'Add to the schedule' }).click();
  await sheet.getByRole('button', { name: 'Enter details', exact: true }).click();
  await sheet.getByLabel('Event name').fill('School closed');
  await sheet.getByRole('button', { name: 'Add event' }).click();
  await expect(sheet.getByRole('heading', { name: 'School closed' })).toBeVisible();
  const allDayId = new URL(page.url()).searchParams.get('event');
  expect(allDayId).toBeTruthy();
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await todayTab.click();
  const allDay = page.locator('section').filter({ has: page.getByRole('heading', { name: 'All day', exact: true }) });
  await allDay.getByRole('button', { name: /School closed/ }).click();
  await expect(sheet.getByRole('heading', { name: 'School closed' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp('event=' + allDayId));
});

for (const clock of [
  { locale: 'en-US', zone: 'America/Los_Angeles', meet: '8:30 AM', finish: '3:00 PM' },
  { locale: 'en-GB', zone: 'Europe/Stockholm', meet: '08:30', finish: '15:00' },
]) {
  test.describe(clock.locale + ' household clock', () => {
    test.use({ locale: clock.locale, timezoneId: clock.zone });
    test('localizes displayed times and preserves the editable household wall time', async ({ page }) => {
      await page.goto('/');
      const hero = cupRow(page);
      await expect(hero.locator('.time')).toContainText(clock.meet);
      await expect(hero.locator('.event-title')).toContainText('until ' + clock.finish);
      if (clock.zone !== 'Europe/Stockholm')
        await expect(page.locator('.zone-note')).toContainText('Europe/Stockholm');
      else await expect(page.locator('.zone-note')).toHaveCount(0);
      await hero.getByRole('button', { name: /Autumn Cup/ }).click();
      const sheet = page.getByRole('dialog');
      await expect(sheet).toContainText(clock.finish);
      await sheet.getByRole('button', { name: 'Edit details', exact: true }).click();
      await expect(sheet.locator('input[name="meet"]')).toHaveValue('08:30');
      await expect(sheet.locator('input[name="endTime"]')).toHaveValue('15:00');
    });
  });
}
test('a calendar day and task details are reachable on a narrow phone', async ({ page }) => {
  await page.goto('/');
  await page.locator('.bottom-nav [data-id="calendar"]').click();
  await expect(page.getByRole('heading', { name: 'Calendar', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  await expect(page.locator('.month-cell').first()).toBeVisible();
  await page.goto('/?task=t-northside-cup-rsvp&household=example');
  await expect(page.getByRole('dialog')).toContainText('Answer the Autumn Cup call-up');
  await expect(page.getByRole('dialog')).toContainText('Autumn Cup');
});

test('day slots show duration, meeting time and overlapping commitments side by side', async ({ page }) => {
  await page.goto('/?calendar=day');
  const grid = page.locator('.time-planner[data-period="day"]');
  const cupSlot = grid.locator('.planner-block[data-id="' + cup + '"]');
  const practice = grid.locator('.planner-block[data-id="r:r-northside-sat:2026-10-17"]');
  await expect(cupSlot).toHaveAttribute('data-start-minute', '510');
  await expect(cupSlot).toHaveAttribute('data-activity-minute', '540');
  await expect(cupSlot).toHaveAttribute('data-end-minute', '900');
  const a = await cupSlot.boundingBox();
  const b = await practice.boundingBox();
  expect(a.height).toBeGreaterThan(b.height * 3);
  expect(a.y).toBeLessThan(b.y);
  expect(a.y + a.height).toBeGreaterThan(b.y + b.height);
  expect(a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1).toBeTruthy();
  await cupSlot.click();
  await expect(page.getByRole('dialog')).toContainText('North Arena');
  await page.goBack();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(cupSlot).toBeVisible();
});

test('each Add choice opens from one menu and Back retains a description until the menu closes', { tag: '@description' }, async ({ page }) => {
  await page.goto('/?calendar=week&date=2026-10-19');
  const sheet = await openAdd(page);
  const title = sheet.getByRole('heading', { name: 'Add to calendar', exact: true });
  const choose = label => sheet.getByRole('button', { name: label, exact: true }).click();
  const description = sheet.getByLabel('What’s happening?');
  const note = 'Swim practice for Alva on Wednesday at 18:00';
  await choose('Describe an event');
  await expect(description).toBeFocused();
  await description.fill(note);
  await page.goBack();
  await expect(title).toBeVisible();
  await choose('Enter details');
  await expect(sheet.getByLabel('Event name')).toBeVisible();
  await page.goBack();
  await expect(title).toBeVisible();
  await choose('Import an image');
  await expect(sheet.getByLabel('Photos or screenshots')).toBeVisible();
  await page.goBack();
  await expect(title).toBeVisible();
  await choose('Describe an event');
  await expect(description).toHaveValue(note);
  await closeSheet(page);
  await expect(page.locator('.time-planner[data-period=week]')).toBeVisible();
  await openDescription(page);
  await expect(description).toHaveValue('');
});

test('calendar preferences change the time grid, week boundaries, agendas and month counts and survive reload', async ({ page }) => {
  await page.addInitScript(() => {
    const date = '2026-10-24';
    const event = { start: date + 'T09:00', end: date + 'T10:00', kind: 'training', kid: 'alva' };
    localStorage.setItem('teamsheet-demo-v1', JSON.stringify({
      household: { id: 'example', name: 'Calendar preferences family', timezone: 'Europe/Stockholm' },
      people: [{ id: 'alva', name: 'Alva', kind: 'child', color: '#236e53' }],
      events: [
        { ...event, id: 'confirmed', title: 'Family breakfast', status: 'confirmed' },
        { ...event, id: 'possible', title: 'Open gym', status: 'tentative' },
        { ...event, id: 'cancelled', title: 'Book fair', status: 'cancelled' },
        { id: 'notice', title: 'No choir', start: date, cancelsRoutine: 'choir' },
      ],
      routine: [{ id: 'choir', kid: 'alva', label: 'Choir', day: 6, start: '11:00', end: '12:00' }],
      timetable: [], todos: [], breaks: [], clubs: [], inbox: [], members: [], settings: {},
    }));
  });
  await page.goto('/?calendar=day&date=2026-10-24');
  const agenda = page.locator('.planner-agenda .event-row');
  const ticks = page.locator('.hour-tick');
  const strip = page.locator('.week-strip [data-action=date]');
  await expect(agenda).toHaveCount(4);
  await expect(strip.first()).toHaveAttribute('data-id', '2026-10-19');
  expect(await ticks.count()).toBeLessThan(24);

  const settings = await openCalendarSettings(page);
  const firstDay = settings.getByRole('combobox', { name: 'Week starts on', exact: true });
  const hours = settings.getByRole('combobox', { name: 'Timeline hours', exact: true });
  const possible = settings.getByRole('checkbox', { name: 'Show possible events', exact: true });
  const inactive = settings.getByRole('checkbox', { name: 'Show cancelled or skipped events', exact: true });
  await expect(firstDay).toHaveValue('monday');
  await expect(hours).toHaveValue('fit');
  await expect(possible).toBeChecked();
  await expect(inactive).toBeChecked();
  await hours.selectOption({ label: 'Full day' });
  await firstDay.selectOption({ label: 'Sunday' });
  await possible.uncheck();
  await inactive.uncheck();
  await closeSheet(page);
  await expect(strip.first()).toHaveAttribute('data-id', '2026-10-18');
  await expect(page.locator('.day-pick[aria-pressed=true]')).toHaveAttribute('data-id', '2026-10-24');
  await expect(ticks).toHaveCount(24);
  await expect(agenda).toHaveCount(1);
  await expect(agenda).toContainText('Family breakfast');
  await expect(page.locator('.planner-block')).toHaveCount(1);

  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(page.locator('.planner-day-column').first()).toHaveAttribute('data-date', '2026-10-18');
  await expect(page.locator('.planner-day-column').last()).toHaveAttribute('data-date', '2026-10-24');
  await expect(ticks).toHaveCount(24);
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  await expect(page.locator('.month-cell').first()).toHaveAttribute('data-id', '2026-09-27');
  const selected = page.locator('.month-cell[aria-pressed=true]');
  await expect(selected).toHaveAttribute('data-id', '2026-10-24');
  await expect(selected).toHaveAttribute('aria-label', /1 items?$/);
  await expect(agenda).toHaveCount(1);
  await page.reload();
  await expect(selected).toHaveAttribute('aria-label', /1 items?$/);
  await openCalendarSettings(page);
  await expect(firstDay).toHaveValue('sunday');
  await expect(hours).toHaveValue('full');
  await expect(possible).not.toBeChecked();
  await expect(inactive).not.toBeChecked();

  await settings.getByRole('button', { name: 'Calendar subscriptions', exact: true }).click();
  const subscriptions = page.getByRole('dialog', { name: 'Calendar subscriptions', exact: true });
  await subscriptions.getByRole('button', { name: 'Export possible events', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /Open gym/ })).toBeVisible();
  await page.goBack();
  await expect(subscriptions).toBeVisible();
  await page.goBack();
  await expect(settings).toBeVisible();
  await inactive.check();
  await closeSheet(page);
  await expect(agenda).toHaveCount(3);
  await expect(agenda.filter({ hasText: 'Book fair' })).toBeVisible();
  await expect(agenda.filter({ hasText: 'Choir' })).toBeVisible();
  await expect(agenda.filter({ hasText: 'Open gym' })).toHaveCount(0);
});

test('calendar categories have compact labels, full touch targets and wrap at large text sizes', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 800 });
  await page.goto('/?calendar=week');
  const settings = await openCalendarSettings(page);
  const categories = settings.getByRole('group', { name: 'Calendar categories' });
  const choices = categories.getByRole('button');
  await expect(choices).toHaveText(['All', 'Sports', 'Work', 'School', 'Other']);
  const sizes = await choices.evaluateAll(buttons => buttons.map(button => {
    const target = button.getBoundingClientRect();
    const label = button.querySelector('span').getBoundingClientRect();
    return { width: target.width, height: target.height, labelWidth: label.width, labelHeight: label.height };
  }));
  for (const size of sizes) {
    expect(size.width).toBeGreaterThanOrEqual(48);
    expect(size.height).toBeGreaterThanOrEqual(48);
    expect(size.labelHeight).toBeLessThanOrEqual(32);
    expect(size.labelWidth).toBeLessThanOrEqual(size.width);
  }
  expect(sizes[0].labelWidth).toBeLessThan(sizes[3].labelWidth);
  await page.setViewportSize({ width: 320, height: 675 });
  await page.addStyleTag({ content: ':root { font-size: 21px !important; }' });
  const layout = await categories.evaluate(group => {
    const targets = [...group.querySelectorAll('button')].map(button => button.getBoundingClientRect());
    const bounds = group.getBoundingClientRect();
    return {
      rows: new Set(targets.map(target => target.top)).size,
      fits: targets.every(target => target.left >= bounds.left && target.right <= bounds.right + 1),
      pageWidth: document.documentElement.scrollWidth,
    };
  });
  expect(layout.rows).toBeGreaterThan(1);
  expect(layout.fits).toBe(true);
  expect(layout.pageWidth).toBe(320);
});

test('one calendar isolates or combines sports and work, preserves filters and includes weekly practices', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('ts-ui:example'))
      localStorage.setItem('ts-ui:example', JSON.stringify({ calendarScopes: [], routines: false }));
  });
  await page.setViewportSize({ width: 320, height: 675 });
  await page.goto('/?calendar=week');
  const week = page.locator('.time-planner[data-period="week"]');
  await expect(week.locator('.planner-day-column')).toHaveCount(7);
  const monday = week.locator('.planner-day-column[data-date="2026-10-12"]');
  const sunday = week.locator('.planner-day-column[data-date="2026-10-18"]');
  expect((await monday.boundingBox()).y).toBe((await sunday.boundingBox()).y);
  expect((await monday.boundingBox()).x).toBeLessThan((await sunday.boundingBox()).x);
  const icon = page.getByRole('button', { name: 'Calendar settings', exact: true });
  await expect(icon).toHaveCount(1);
  const box = await icon.boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(48);
  expect(box.height).toBeGreaterThanOrEqual(48);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  await expect(page.getByRole('group', { name: 'Calendar categories' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Possible events', exact: true })).toHaveCount(0);
  await expect(week.locator('.kind-school').first()).toBeVisible();
  const saturdayPractice = week.locator('[data-id="r:r-northside-sat:2026-10-17"]');
  await expect(saturdayPractice).toBeVisible();
  const settings = await openCalendarSettings(page);
  await expect(settings.getByRole('checkbox', { name: /weekly practices/i })).toHaveCount(0);
  const categories = settings.getByRole('group', { name: 'Calendar categories' });
  const category = (name) => categories.getByRole('button', { name, exact: true });
  await expect(category('All')).toHaveAttribute('aria-pressed', 'true');
  await category('Work').click();
  await expect(category('Work')).toHaveAttribute('aria-pressed', 'true');
  await closeSheet(page);
  await expect(icon).toHaveAccessibleDescription(/Work/);
  await expect(week.locator('.kind-work').first()).toBeVisible();
  await expect(week.locator('.kind-school,.routine,.events')).toHaveCount(0);
  await openCalendarSettings(page);
  await category('Sports').click();
  await expect(category('Work')).toHaveAttribute('aria-pressed', 'true');
  await expect(category('Sports')).toHaveAttribute('aria-pressed', 'true');
  await closeSheet(page);
  await expect(week.locator('.kind-work').first()).toBeVisible();
  await expect(week.locator('.routine').first()).toBeVisible();
  await expect(week.locator('.kind-school')).toHaveCount(0);
  await page.reload();
  await openCalendarSettings(page);
  await expect(category('Work')).toHaveAttribute('aria-pressed', 'true');
  await expect(category('Sports')).toHaveAttribute('aria-pressed', 'true');
  await category('Work').click();
  await closeSheet(page);
  await expect(week.locator('.kind-work')).toHaveCount(0);
  await expect(saturdayPractice).toBeVisible();
  await week.locator('[data-action="planner-day"][data-id="2026-10-18"]').click();
  const day = page.locator('.time-planner[data-period="day"]');
  await expect(day.locator('[data-id="ev-20261018-hoops-match"]')).toBeVisible();
  await expect(page.locator('.time-planner[data-period="week"]')).toHaveCount(0);
  await openCalendarSettings(page);
  await expect(category('Sports')).toHaveAttribute('aria-pressed', 'true');
  await category('Sports').click();
  await expect(category('All')).toHaveAttribute('aria-pressed', 'true');
});

test('month filters school meetings, holidays and family events, and restores a previous household preference', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('ts-ui:example'))
      localStorage.setItem('ts-ui:example', JSON.stringify({ person: 'alva', layers: false, routines: true }));
  });
  await page.goto('/?calendar=month&date=2026-10-22');
  const alva = page.locator('[data-action=person][data-id=alva]');
  const date = page.locator('.month-cell[data-id="2026-10-22"]');
  await expect(alva).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.planner-agenda')).not.toContainText("Parents' evening");
  const settings = await openCalendarSettings(page);
  const categories = settings.getByRole('group', { name: 'Calendar categories' });
  for (const name of ['Sports', 'Work', 'Other'])
    await expect(categories.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(categories.getByRole('button', { name: 'School' })).toHaveAttribute('aria-pressed', 'false');
  await expect(settings.getByLabel('Include school in All')).toHaveCount(0);
  await categories.getByRole('button', { name: 'All', exact: true }).click();
  await closeSheet(page);
  await expect(page.locator('.planner-agenda')).toContainText("Parents' evening");
  await openCalendarSettings(page);
  await categories.getByRole('button', { name: 'School' }).click();
  await closeSheet(page);
  await expect(date.locator('i').first()).toBeVisible();
  await expect(alva).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.month-cell[data-id="2026-10-26"]').click();
  await expect(page.locator('.planner-agenda')).toContainText('Autumn break');
  await expect(page.locator('.planner-agenda .event-row')).toHaveCount(1);
  await openCalendarSettings(page);
  await categories.getByRole('button', { name: 'All', exact: true }).click();
  await categories.getByRole('button', { name: 'Other' }).click();
  await closeSheet(page);
  await expect(page.locator('.planner-agenda')).not.toContainText('Autumn break');
});

test('entering a shift from Add keeps the title, selected date and Work filter', async ({ page }) => {
  await page.goto('/?calendar=day&date=2026-10-19');
  const settings = await openCalendarSettings(page);
  await settings.getByRole('button', { name: 'Work', exact: true }).click();
  await closeSheet(page);
  const sheet = await openAdd(page);
  await sheet.getByRole('button', { name: 'Enter details', exact: true }).click();
  await expect(sheet.getByLabel('Entry type')).toHaveValue('events');
  await expect(sheet.getByLabel('Place', { exact: true })).toBeVisible();
  await sheet.getByLabel('Event name').fill('Evening reception');
  await sheet.getByLabel('Entry type').selectOption('timetable');
  await expect(sheet.getByLabel('Type', { exact: true })).toHaveValue('work');
  await expect(sheet.locator('[name=date]')).toHaveValue('2026-10-19');
  await expect(sheet.getByLabel('Slot name')).toHaveValue('Evening reception');
  await sheet.getByLabel('Start', { exact: true }).fill('17:00');
  await sheet.getByLabel('End', { exact: true }).fill('19:00');
  await sheet.locator('button[type=submit]').click();
  await expect(sheet).toBeHidden();
  const shift = page.locator('.planner-block.kind-work').filter({ hasText: 'Evening reception' });
  await shift.click();
  await expect(sheet.getByRole('heading', { name: 'Evening reception' })).toBeVisible();
  await expect(sheet.locator('[data-action=edit][data-value=timetable]')).toBeVisible();
});

test('adding a weekly practice keeps the selected weekday and shows it alongside the Work calendar', async ({ page }) => {
  await page.goto('/?calendar=day&date=2026-10-20');
  const settings = await openCalendarSettings(page);
  await settings.getByRole('button', { name: 'Work', exact: true }).click();
  await closeSheet(page);
  const sheet = await openAdd(page);
  await sheet.getByRole('button', { name: 'Enter details', exact: true }).click();
  await sheet.getByLabel('Entry type').selectOption('routine');
  await expect(sheet.getByLabel('Weekday')).toHaveValue('2');
  await sheet.getByLabel('Practice name').fill('Midweek training');
  await sheet.getByLabel('Weekday').selectOption('3');
  await sheet.getByLabel('Start', { exact: true }).fill('19:00');
  await sheet.getByLabel('End', { exact: true }).fill('20:00');
  await sheet.locator('button[type=submit]').click();
  await expect(page.locator('.planner-day-column[data-date="2026-10-21"] .planner-block.routine').filter({ hasText: 'Midweek training' })).toBeVisible();
  await openCalendarSettings(page);
  await expect(settings.getByRole('button', { name: 'Sports', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(settings.getByRole('button', { name: 'Work', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('a new family imports its baseline and compares a later board export without applying it @description', async ({page}) => {
  if (process.env.TS_DESCRIPTION_SOURCE === '1') {
    await page.route('**/firebase-config.js', route => route.fulfill({contentType:'text/javascript',
      body:'export const runtime = { spark:true, firebase:{projectId:"demo-parallel"}, gmailClientId:"trial.apps.googleusercontent.com" };'}));
  } else test.skip(!process.env.TS_TEST_URL, 'Uses the shared edition.');
  await page.goto('/');
  const create = page.getByRole('button',{name:'Create a private household'});
  await create.or(page.getByRole('heading',{name:'Today',exact:true})).first().waitFor();
  test.skip(!await create.isVisible(), 'The bundled demo has no household setup.');
  await create.click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Household name').fill('Pine family');
  await sheet.getByRole('button',{name:'Create household',exact:true}).click();
  await page.getByRole('button',{name:/^Import your schedule/}).click();
  const board = {format:'family-team-sheet',version:1,family:{kids:[{id:'p',name:'Mira'}]},
    records:{events:{cup:{kid:'p',title:'Junior cup',start:'2026-12-12T09:40',end:'2026-12-12T13:30',meet:'09:00'}}}};
  const upload = () => sheet.locator('input[type=file]').setInputFiles({name:'board.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(board))});
  await upload();
  await sheet.getByRole('button',{name:'Preview import',exact:true}).click();
  await expect(sheet).toContainText('Pine family');
  await sheet.getByRole('button',{name:'Import',exact:true}).click();
  await expect(sheet.getByRole('heading',{name:'Import complete'})).toBeVisible();
  await expect(sheet.getByRole('button',{name:/^Email forwarding/})).toBeVisible();
  await expect(sheet.getByRole('button',{name:/^Google Calendar sync/})).toBeVisible();
  await sheet.getByRole('button',{name:'Done'}).click();
  await openSettings(page, 'files');
  await sheet.getByRole('button',{name:/^Compare schedules/}).click();
  board.records.events.cup.meet = '08:45';
  await upload();
  await sheet.getByRole('button',{name:'Compare schedules',exact:true}).click();
  await expect(sheet).toContainText('Export · 08:45');
  await expect(sheet).toContainText('Samdag · 09:00');
  await expect(sheet.getByRole('button',{name:'Import',exact:true})).toHaveCount(0);
  await sheet.getByRole('button',{name:'Choose another export'}).click();
  board.records.events.cup.meet = '09:00';
  await upload();
  await sheet.getByRole('button',{name:'Compare schedules',exact:true}).click();
  await expect(sheet).toContainText('1 identical');
});

test('a private household owner backs up, resets and restores a full artifact schedule @description', async ({page}) => {
  if (process.env.TS_DESCRIPTION_SOURCE === '1') {
    await page.route('**/firebase-config.js', route => route.fulfill({contentType:'text/javascript',
      body:'export const runtime = { spark:true, firebase:{projectId:"demo-fresh-start"} };'}));
  } else test.skip(!process.env.TS_TEST_URL, 'Uses the shared edition with an on-device household.');
  await page.goto('/');
  const create = page.getByRole('button',{name:'Create a private household'});
  await create.or(page.getByRole('heading',{name:'Today',exact:true})).first().waitFor();
  test.skip(!await create.isVisible(), 'The bundled demo has no household setup.');
  await create.click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Household name').fill('Pine trial home');
  await sheet.getByRole('button',{name:'Create household',exact:true}).click();
  await expect(sheet).toBeHidden();
  const file = async path => JSON.parse(await readFile(new URL(path,import.meta.url),'utf8'));
  const [family,records,logos] = await Promise.all(['./fixtures/family.json','./fixtures/autumn-cup.json',
    '../web/icons/fictional-clubs.json'].map(file));
  records.events[cup].attend = 'going';
  records.todos['t-northside-cup-rsvp'].done = true;
  const board = {format:'family-team-sheet',version:1,family,records,logos};
  const settings = () => openSettings(page, 'files');
  async function restore() {
    await sheet.getByRole('button',{name:/^Import schedule or logos/}).click();
    const request = sheet.getByRole('button',{name:'Copy request for Claude'});
    await expect(request).toHaveAttribute('data-value',/same artifact.*live database.*original record IDs/);
    await sheet.getByLabel('Schedule or logo file').setInputFiles({name:'family-team-sheet-fixture.json',
      mimeType:'application/json',buffer:Buffer.from(JSON.stringify(board))});
    await sheet.getByRole('button',{name:'Preview import',exact:true}).click();
    await expect(sheet).toContainText('Pine trial home');
    await expect(sheet).toContainText('6 events');
    await sheet.getByRole('button',{name:'Import',exact:true}).click();
    await expect(sheet.getByRole('heading',{name:'Import complete'})).toBeVisible();
    await sheet.getByRole('button',{name:'Done'}).click();
    await expect(sheet).toBeHidden();
  }
  async function backup() {
    const {ics} = await readCalendarDownload(page,sheet.getByRole('button',{name:/^Export schedule and logos/}));
    return JSON.parse(ics);
  }
  await settings();
  await restore();
  await settings();
  const before = await backup();
  expect(before.records.events[cup]).toMatchObject({attend:'going',meet:'08:30',club:'northside'});
  expect(before.records.todos['t-northside-cup-rsvp']).toMatchObject({done:true,eventId:cup});
  expect(before.records.clubs.northside.symbol).toMatch(/^data:image/);
  const review = sheet.getByRole('button',{name:/^Reset schedule/});
  await review.click();
  await expect(sheet.getByRole('heading',{name:'Reset schedule?'})).toBeVisible();
  await sheet.getByRole('button',{name:'Go back',exact:true}).click();
  await review.click();
  await sheet.getByRole('button',{name:'Reset schedule',exact:true}).click();
  await expect(sheet).toBeHidden();
  await settings();
  const cleared = await backup();
  expect(cleared.family).toEqual(before.family);
  expect(cleared.records.people).toEqual(before.records.people);
  expect(cleared.records.clubs).toEqual(before.records.clubs);
  for (const group of ['events','routine','timetable','breaks','todos']) expect(cleared.records[group]).toEqual({});
  await restore();
  // The source server's offline demo shell has a different Firebase configuration from this routed test.
  if (process.env.TS_DESCRIPTION_SOURCE !== '1') await page.reload();
  await expect(page.locator('.household-name')).toHaveText('Pine trial home');
  await settings();
  const restored = await backup();
  expect(restored.records).toEqual(before.records);
  expect(restored.logos).toEqual(before.logos);
});

test('a calendar screenshot saves without typing and the original photo reopens offline', async ({ page, context }) => {
  await page.goto('/?calendar=day&date=2026-10-19');
  await expect(page.locator('.time-planner')).toBeVisible();
  await waitForOfflineShell(page);
  const screenshot = await page.screenshot();
  const secondImage = await page.locator('.planner-block').first().screenshot();
  const sheet = await openAdd(page);
  await sheet.getByRole('button', { name: 'Import an image', exact: true }).click();
  await context.setOffline(true);
  await sheet.getByLabel('Photos or screenshots').setInputFiles([
    { name: 'Monday-agenda.png', mimeType: 'image/png', buffer: screenshot },
    { name: 'IMG_1234.png', mimeType: 'image/png', buffer: secondImage },
  ]);
  await sheet.getByRole('button', { name: 'Enter details myself', exact: true }).click();
  await expect(sheet.getByLabel('Event name')).toHaveValue('Monday agenda');
  const preview = sheet.getByRole('img', { name: 'Monday-agenda.png', exact: true });
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  await expect(sheet.getByLabel('Date', { exact: true })).toHaveValue('2026-10-19');
  await sheet.getByRole('button', { name: 'Add event' }).click();
  await expect(sheet.getByRole('heading', { name: 'Monday agenda' })).toBeVisible();
  const savedLink = page.url();
  await page.reload();
  await expect(page).toHaveURL(savedLink);
  await expect(sheet.getByRole('heading', { name: 'Monday agenda' })).toBeVisible();
  await expect(preview).toBeVisible();
  for (const [name, original] of [['Monday-agenda.png', screenshot], ['IMG_1234.png', secondImage]]) {
    const savedPhoto = sheet.getByRole('img', { name, exact: true });
    const digest = await savedPhoto.evaluate(async img => {
      await img.decode();
      const bytes = await (await fetch(img.currentSrc)).arrayBuffer();
      return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
    });
    expect(Buffer.from(digest).toString('hex')).toBe(createHash('sha256').update(original).digest('hex'));
  }
  await closeSheet(page);
  await page.goto('/?calendar=day&date=2026-10-19');
  await expect(page.locator('.planner-agenda')).toContainText('Monday agenda');
});

test('a school-day slot opens each original lesson and the preferred view survives reload @description', async ({ page }) => {
  await page.addInitScript(() => {
    const monday = { person: 'alva', kind: 'school', day: 1 };
    localStorage.setItem('teamsheet-demo-v1', JSON.stringify({
      household: { id: 'example', name: 'School family', timezone: 'Europe/Stockholm' },
      people: [{ id: 'alva', name: 'Alva', kind: 'child' }],
      timetable: [
        { ...monday, id: 'bus', label: 'Bus to school', start: '07:25', end: '07:55' },
        { ...monday, id: 'art', label: 'Art', start: '08:15', end: '09:00' },
        { ...monday, id: 'travel', label: 'Transport', start: '09:40', end: '10:20' },
        { ...monday, id: 'music', label: 'Music', start: '12:00', end: '14:20' },
      ], events: [], routine: [], todos: [], breaks: [], clubs: [], inbox: [], members: [], settings: {},
    }));
  });
  const day = '2026-10-19';
  await page.goto('/?calendar=day&date=' + day);
  const slot = page.locator('.planner-block[data-id="school-day:alva:' + day + '"]');
  await expect(slot).toHaveAttribute('data-start-minute', '495');
  await expect(slot).toHaveAttribute('data-end-minute', '860');
  await expect(page.locator('.time-planner .context-label')).toHaveCount(1);
  await expect(page.locator('.time-planner .school-hours-card')).toHaveCount(1);
  await expect(page.locator('.planner-block[data-id="s:travel:' + day + '"]')).toHaveCount(0);
  await slot.click();
  await expect(page.getByRole('dialog', { name: 'School day' })).toBeVisible();
  await page.reload();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('heading', { name: 'School day' })).toBeVisible();
  await sheet.getByRole('button', { name: /Transport/ }).click();
  await expect(sheet.getByRole('heading', { name: 'Transport' })).toBeVisible();
  await expect(sheet).toContainText('School timetable');
  await page.goBack();
  await sheet.getByRole('button', { name: /Music/ }).click();
  await expect(page).toHaveURL(url => url.searchParams.get('event') === 's:music:' + day);
  await expect(sheet.getByRole('heading', { name: 'Music' })).toBeVisible();
  await page.goBack();
  await expect(sheet.getByRole('heading', { name: 'School day' })).toBeVisible();
  await closeSheet(page);
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(slot).toBeVisible();
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  const selected = page.locator('.month-cell[aria-pressed=true]');
  await expect(selected).toHaveAttribute('aria-label', /2 items$/);
  const settings = await openCalendarSettings(page);
  await settings.getByRole('combobox', { name: 'School schedule' }).selectOption('lessons');
  await closeSheet(page);
  await expect(selected).toHaveAttribute('aria-label', /4 items$/);
  await page.goto('/?calendar=day&date=' + day);
  await expect(page.locator('.planner-agenda .event-row')).toHaveCount(4);
  await expect(page.locator('.planner-block[data-id="s:travel:' + day + '"]')).toBeVisible();
  await expect(page.locator('.planner-block[data-id="s:art:' + day + '"]')).toBeVisible();
});

test('Today and the day agenda share the school view, including dated lessons and separate buses @description', async ({page,context}) => {
  const date = '2026-10-17'; // The demo opens at 07:30 household time, between these lessons.
  await page.addInitScript(({date}) => {
    if (localStorage.getItem('teamsheet-demo-v1')) return;
    const school = {person:'alva', kind:'school', day:6};
    localStorage.setItem('teamsheet-demo-v1', JSON.stringify({
      household:{id:'example',name:'School family',timezone:'Europe/Stockholm'},
      people:[{id:'alva',name:'Alva',kind:'child'}, {id:'theo',name:'Theo',kind:'child'}],
      timetable:[
        {...school,id:'out',label:'Bus to school',start:'06:20',end:'06:40'},
        {...school,id:'art',label:'Art',start:'07:00',end:'07:20'},
        {...school,id:'choir',label:'Choir',date,day:null,start:'08:15',end:'10:00'},
        {...school,id:'home',label:'Bus home',start:'14:30',end:'15:00'},
        {...school,id:'theo',person:'theo',label:'French',start:'08:40',end:'11:05'},
      ],
      events:[{id:'math',personIds:['alva'],kind:'school',title:'Math workshop',start:date+'T12:15',end:date+'T14:00'},
        {id:'swim',personIds:['alva'],kind:'training',title:'Swimming',start:date+'T16:30'}],
      routine:[],todos:[],breaks:[],clubs:[],inbox:[],members:[],settings:{},
    }));
  },{date});
  await page.setViewportSize({width:360,height:800});
  async function enter(tab = page) {
    const demo = tab.getByRole('button',{name:'Explore the demo'});
    await expect(demo.or(tab.locator('.today-dashboard'))).toBeVisible();
    if (await demo.isVisible()) await demo.click();
  }
  await page.goto('/'); await enter();
  await page.getByRole('button',{name:'Alva',exact:true}).click();
  const choice = page.getByRole('combobox',{name:'School schedule',exact:true});
  const today = page.locator('.today-dashboard');
  const agenda = page.locator('.planner-agenda');
  const hero = today.locator('.hero');
  await expect(choice).toHaveValue('slot');
  await expect(hero.locator('h2')).toHaveText('Swimming');
  const activeSchool = today.locator('[data-ongoing] .event-row[data-id^="school-day:"]');
  await expect(activeSchool).toContainText('School');
  await expect(today.locator('.day-overview h2')).toHaveText('4 commitments today');
  await expect(today).toContainText('Bus home');
  await expect(today).toContainText('Bus to school');
  await expect(today).not.toContainText('Math workshop');
  await activeSchool.click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('heading',{name:'School day'})).toBeVisible();
  await expect(sheet.locator('[data-action="event"] strong')).toHaveText(['Art','Choir','Math workshop']);
  await closeSheet(page);
  const second = await context.newPage();
  await second.setViewportSize({width:1280,height:800});
  await second.goto('/'); await enter(second);
  const secondChoice = second.getByRole('combobox',{name:'School schedule',exact:true});
  await expect(secondChoice).toHaveValue('slot');
  await choice.selectOption('lessons');
  await expect(choice).toBeFocused();
  await expect(secondChoice).toHaveValue('lessons');
  await expect(today.locator('.event-row[data-id="s:choir:' + date + '"]')).toContainText('Choir');
  await expect(today.locator('.day-overview h2')).toHaveText('6 commitments today');
  await today.locator('.day-overview [data-action="planner-day"]').click();
  await expect(choice).toHaveValue('lessons');
  await expect(agenda.locator('.event-row')).toHaveCount(6);
  await expect(agenda).toContainText('Math workshop');
  await choice.selectOption('slot');
  await expect(secondChoice).toHaveValue('slot');
  await second.close();
  await expect(agenda.locator('.event-row')).toHaveCount(4);
  await expect(page.locator('.planner-block[data-id="school-day:alva:' + date + '"]')).toHaveAttribute('data-end-minute','840');
  await expect(agenda).toContainText('Bus home');
  await expect(agenda).not.toContainText('Choir');
  const settings = await openCalendarSettings(page);
  await expect(settings.getByLabel('School schedule')).toHaveValue('slot');
  await closeSheet(page);
  await page.locator('[data-action="nav"][data-id="today"]:visible').click();
  await expect(activeSchool).toContainText('School');
  await choice.selectOption('lessons');
  await page.reload(); await enter();
  await expect(choice).toHaveValue('lessons');
  await expect(today.locator('.event-row[data-id="s:choir:' + date + '"]')).toContainText('Choir');
});

test('a school holiday entered with the same form pauses lessons only for the selected child @description', async ({ page }) => {
  await page.goto('/?calendar=day&date=2026-10-19');
  const timetable = page.locator('.time-planner');
  const alva = timetable.locator('.planner-block[data-id="school-day:alva:2026-10-19"]');
  const theo = timetable.locator('.planner-block[data-id="school-day:theo:2026-10-19"]');
  await expect(alva).toBeVisible();
  await expect(theo).toBeVisible();
  const sheet = await openAdd(page);
  await sheet.getByRole('button', { name: 'Enter details', exact: true }).click();
  await sheet.getByLabel('Entry type').selectOption('breaks');
  await sheet.getByLabel('Holiday name').fill('Teacher training day');
  await sheet.getByLabel('Alva', { exact: true }).check();
  await sheet.locator('button[type=submit]').click();
  await expect(sheet).toBeHidden();
  await expect(page.locator('.planner-agenda')).toContainText('Teacher training day');
  await expect(alva).toHaveCount(0);
  await expect(theo).toBeVisible();
});

test('returning to the image picker shows the selected file and an invalid replacement clears it', async ({ page }) => {
  await page.goto('/?calendar=day');
  const sheet = await openAdd(page);
  await sheet.getByRole('button', { name: 'Import an image', exact: true }).click();
  const file = sheet.getByLabel('Photos or screenshots');
  const submit = sheet.locator('form[data-form=import] button[type=submit]:not([name])');
  await expect(submit).toBeDisabled();
  await file.setInputFiles({ name: 'notice.png', mimeType: 'image/png', buffer: await page.screenshot() });
  await sheet.getByRole('button', { name: /Enter details/ }).click();
  await expect(sheet.getByLabel('Event name')).toBeVisible();
  await sheet.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(sheet.getByRole('img', { name: 'notice.png' })).toBeVisible();
  await file.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Plain text') });
  await expect(sheet.getByRole('alert')).toContainText('JPEG, PNG or WebP');
  await expect(sheet.getByRole('img', { name: 'notice.png' })).toHaveCount(0);
  await expect(submit).toBeDisabled();
  await sheet.getByLabel('Message', { exact: true }).fill('   ');
  await expect(submit).toBeDisabled();
  await sheet.getByLabel('Message', { exact: true }).fill('Autumn Cup meet 08:15');
  await expect(submit).toBeEnabled();
});

test('all-day entries and midnight continuations stay on the correct dates', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('teamsheet-demo-v1', JSON.stringify({
      household: { id: 'example', name: 'Example family', timezone: 'Europe/Stockholm' },
      people: [{ id: 'sam', name: 'Sam', kind: 'adult', color: '#236e53' }],
      events: [{ id: 'break', title: 'Family weekend', start: '2026-10-16', end: '2026-10-17' }],
      timetable: [{ id: 'night', label: 'Night shift', kind: 'work', person: 'sam', day: 5, start: '22:30', end: '06:00' }],
      routine: [], todos: [], breaks: [], clubs: [], inbox: [], members: [], settings: {},
    }));
  });
  await page.goto('/?calendar=week');
  const allDay = page.locator('.planner-all-day [data-id="break"]');
  await expect(allDay).toHaveCount(2);
  const settings = await openCalendarSettings(page);
  await settings.getByRole('button', { name: 'Work', exact: true }).click();
  await closeSheet(page);
  const saturday = page.locator('.planner-day-column[data-date="2026-10-17"]');
  await expect(saturday.locator('.kind-work')).toHaveCount(1);
  await expect(page.locator('.planner-day-column[data-date="2026-10-18"] .kind-work')).toHaveCount(0);
});

test('calendar uses the artifact canvas and panel colors in light and dark mode', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/?calendar=week');
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(247, 248, 250)');
  await expect(page.locator('.time-planner')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(14, 17, 23)');
  await expect(page.locator('.time-planner')).toHaveCSS('background-color', 'rgb(21, 26, 34)');
});
test('connection indicator follows the device across phone and desktop views @description', async ({page, context}) => {
  await page.setViewportSize({width:320, height:720});
  await page.goto('/');
  const demo = page.getByRole('button', {name:'Explore the demo'});
  const state = page.locator('.connection-status');
  await expect(state).toHaveText('Online');
  if (await demo.isVisible()) await demo.click();
  await expect(page.locator('.topbar .connection-status')).toBeVisible();
  const badge = await state.boundingBox(), tools = await page.locator('.top-tools').boundingBox();
  expect(badge.x + badge.width).toBeLessThanOrEqual(tools.x);
  await waitForOfflineShell(page);
  await context.setOffline(true);
  await expect(state).toHaveText('Offline');
  await page.getByRole('button', {name:'Calendar', exact:true}).click();
  await expect(state).toHaveText('Offline');
  await page.reload();
  await expect(state).toHaveText('Offline');
  if (await demo.isVisible()) await demo.click();
  await page.setViewportSize({width:1280, height:800});
  await page.emulateMedia({colorScheme:'dark'});
  await expect(page.locator('.household-name')).toBeVisible();
  await expect(state).toBeVisible();
  await context.setOffline(false);
  await expect(state).toHaveText('Online');
});

test('Samdag shows the full launch animation even when the schedule is ready @description', async ({page}) => {
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('/');
  const opening = page.locator('.launch-screen');
  await expect(opening.getByRole('heading', {name:'Samdag'})).toBeVisible();
  const frames = await opening.evaluate(el => {
    const animation = el.parentElement.getAnimations().find(a => a.animationName === 'samdag-launch');
    animation.pause();
    const timing = animation.effect.getTiming();
    const stroke = el.querySelector('.brand-stroke'), sun = el.querySelector('.brand-sun');
    const values = [0, .35, .9].map(fraction => {
      animation.currentTime = fraction * timing.duration;
      return [parseFloat(getComputedStyle(stroke).strokeDashoffset), Number(getComputedStyle(sun).opacity)];
    });
    return {values, duration:timing.duration, iterations:timing.iterations};
  });
  expect(frames.duration).toBe(4200);
  expect(frames.iterations).toBe(1);
  expect(frames.values[0]).toEqual([1, 0]);
  expect(frames.values[1][0]).toBeGreaterThan(0);
  expect(frames.values[1][0]).toBeLessThan(1);
  expect(frames.values[1][1]).toBe(0);
  expect(frames.values[2]).toEqual([0, 1]);
  await expect(page.locator('.connection-status')).toHaveCount(0);
  await opening.evaluate(el => el.parentElement.getAnimations()[0].play());
  await expect(opening).toHaveCount(0);
  await expect(page.locator('.connection-status')).toBeVisible();
});

test('Samdag waits for slow initialization only once and honors reduced motion @description', async ({page}) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/main.js', async route => { await gate; await route.continue(); }, {times:1});
  await page.emulateMedia({reducedMotion:'no-preference'});
  try {
    await page.goto('/', {waitUntil:'commit'});
    const opening = page.locator('.launch-screen');
    await expect.poll(() => opening.locator('.brand-sun').evaluate(el => el.getBBox().width)).toBeGreaterThan(0);
    await opening.evaluate(el => el.parentElement.getAnimations()[0].finish());
    await expect(opening.getByRole('heading')).toHaveCSS('opacity', '1');
  } finally { release(); }
  await expect(page.locator('.connection-status')).toBeVisible();
  await page.reload();
  await expect(page.locator('.launch-screen')).toBeVisible();
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(page.locator('.connection-status')).toBeVisible();
  await page.reload();
  await expect(page.locator('.connection-status')).toBeVisible();
  await expect(page.locator('#app')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('.brand-mark:visible .brand-sun')).toHaveCSS('opacity', '1');
});

test('installed shell opens offline and Android shared text becomes a review draft', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(page.locator('.activity-overview')).toBeVisible();
  await waitForOfflineShell(page);
  await context.setOffline(true);
  await page.reload();
  await expect(cupRow(page)).toContainText('Autumn Cup');
  await shareTextFromAndroid(page, 'Autumn Cup meet 08:15');
  const sheet = page.getByRole('dialog');
  await expect(sheet.locator('textarea[name=text]')).toHaveValue('Autumn Cup meet 08:15');
  await context.setOffline(false);
  await sheet.locator('form[data-form=import] button[type=submit]:not([name])').click();
  await expect(sheet.getByLabel('Save as', { exact: true })).toHaveValue('update');
  await expect(sheet.getByLabel('Existing item', { exact: true })).toHaveValue(cup);
  await sheet.getByRole('button', { name: 'Apply reviewed changes' }).click();
  await expect(page.getByRole('status')).toContainText('Review saved');
  await page.goto('/?event=' + cup);
  await sheet.getByRole('button', { name: 'Edit details' }).click();
  await expect(sheet.getByLabel('Meet time')).toHaveValue('08:15');
  await expect(sheet.getByLabel('Start time')).toHaveValue('09:00');
});

test('importing then exporting a board schedule and logos on a phone preserves the file across a reload', async ({ page, request }) => {
  const pack = await (await request.get('/icons/fictional-clubs.json')).json();
  const symbol = ['Handball', ['Fictional Blue'], pack.l[0][2]];
  const board = {
    format: 'family-team-sheet', version: 1,
    family: { board: { title: 'Board household', timezone: 'Europe/Stockholm' }, kids: [], adults: [], clubs: [] },
    records: { clubs: { fictionalblue: { name: 'Fictional Blue', sport: 'Handball' } },
      events: { 'board-practice': { title: 'Afternoon training', club: 'fictionalblue', start: '2026-10-18T15:00' } } },
    logos: { v: 2, l: [symbol] },
  };
  await page.goto('/');
  const sheet = page.getByRole('dialog');
  await openSettings(page, 'files');
  const review = async data => {
    await sheet.locator('[data-action=schedule-import]').click();
    await sheet.getByLabel('Schedule or logo file').setInputFiles({
      name: 'family.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
    });
    await sheet.getByRole('button', { name: 'Preview import' }).click();
    await expect(sheet.getByRole('heading', { name: 'Review import' })).toBeVisible();
  };
  await review(board);
  await expect(sheet).toContainText('1 event');
  await expect(sheet).toContainText('1 club');
  await sheet.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(sheet).toContainText('2 schedule items added');
  await closeSheet(page);
  await page.goto('/?event=board-practice');
  await expect(sheet.getByRole('heading', { name: 'Afternoon training' })).toBeVisible();
  await expect(sheet.locator('img.club-crest').first()).toHaveAttribute('src', symbol[2]);
  await closeSheet(page);
  await openSettings(page, 'files');
  const [download] = await Promise.all([page.waitForEvent('download'), sheet.locator('[data-action=schedule-export]').click()]);
  expect(download.suggestedFilename()).toMatch(/schedule-.*\.json$/);
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  const exported = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  expect(exported.format).toBe('family-team-sheet');
  expect(exported.logos.l.some(([, names, image]) => names.includes('Fictional Blue') && image === symbol[2])).toBe(true);
  await review(exported);
  // The demo's three original clubs previously resolved their images from its bundled catalog.
  await expect(sheet).toContainText('3 existing clubs will receive their logos');
  await sheet.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(sheet).toContainText('0 schedule items added');
  await expect(sheet).toContainText('3 existing clubs received logos');
  await closeSheet(page);
  await openSettings(page, 'files');
  await review(exported);
  await expect(sheet.getByRole('button', { name: 'Import', exact: true })).toHaveCount(0);
  await expect(sheet).toContainText('already exist');
});

test('choose a built-in club crest while adding a team offline @club-crest', async ({page, context}) => {
  await page.setViewportSize({width: 360, height: 800});
  await page.goto('/');
  await waitForOfflinePack(page, 'crests');
  const externalRequests = [];
  page.on('request', request => {
    if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== new URL(page.url()).origin)
      externalRequests.push(request.url());
  });
  await context.setOffline(true);
  const sheet = page.getByRole('dialog');
  const directory = async () => {
    await openSettings(page, 'family');
    await sheet.getByRole('button', {name:/Club directory/}).click();
  };
  await directory();
  await sheet.getByRole('button', {name:'Add club'}).click();
  const name = sheet.getByLabel('Club name', {exact:true});
  await name.fill('THW');
  await sheet.getByRole('button', {name:'Use THW Kiel crest'}).click();
  await expect(name).toHaveValue('THW Kiel');
  await expect(sheet.getByLabel('Sport',{exact:true})).toHaveValue('Handball');
  await name.fill('Maple Juniors');
  await expect(sheet.getByText('No matching logos.',{exact:false})).toBeVisible();
  await expect(sheet.locator('[name=pickedCrest]')).toHaveValue('');
  await sheet.getByRole('button',{name:'Search another club name'}).click();
  await sheet.getByLabel('Search club crests').fill('Flob VK');
  const volleyball = sheet.getByRole('button', {name:'Use Floby VK crest'});
  await expect(volleyball.locator('img')).toBeVisible();
  await volleyball.click();
  const crest = await sheet.locator('.crest-selected img').getAttribute('src');
  expect(crest).toMatch(/^data:image\/webp;base64,/);
  await expect(name).toHaveValue('Maple Juniors');
  await expect(sheet.getByLabel('Sport',{exact:true})).toHaveValue('Volleyball');
  await sheet.getByLabel('Team',{exact:true}).fill('U12');
  await sheet.getByRole('button',{name:'Save club'}).click();
  await expect(sheet.locator('.profile-crest')).toHaveAttribute('src',crest);
  await sheet.getByRole('button',{name:'Edit club'}).click();
  await sheet.getByLabel('Team',{exact:true}).fill('U13');
  await sheet.getByRole('button',{name:'Save club'}).click();
  await closeSheet(page);
  await page.reload();
  await directory();
  const club = sheet.getByRole('button',{name:/Maple Juniors/});
  await expect(club).toContainText('U13');
  await expect(club.locator('img')).toHaveAttribute('src',crest);
  expect(externalRequests).toEqual([]);
});

test('browse, assign, upload and export a complete club symbol library on a phone', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const sheet = page.getByRole('dialog'),
    settings = page.getByRole('button', { name: 'Household settings' });
  const pack = await (await request.get('/icons/fictional-clubs.json')).json();
  const own = () => sheet.getByRole('button', { name: /Northside HK/ }).first();
  const directory = async () => {
    await openSettings(page, 'family');
    await sheet.getByRole('button', { name: /Club directory/ }).click();
  };
  await expect(cupRow(page).locator('.club-crest')).toBeVisible();
  await directory();
  await own().click();
  await sheet.getByRole('button', { name: 'Choose symbol' }).click();
  await sheet.getByLabel('Search club crests').fill('Westbay');
  await sheet.getByRole('button', { name: /Use Westbay.* crest/ }).click();
  await sheet.getByRole('button', { name: 'Save club' }).click();
  await expect(sheet.locator('.profile-crest')).toHaveAttribute('src', pack.l[3][2]);
  await sheet.getByRole('button', { name: 'Upload image' }).click();
  await sheet
    .getByLabel('Club image')
    .setInputFiles({
      name: 'crest.png',
      mimeType: 'image/png',
      buffer: Buffer.from(pack.l[4][2].split(',')[1], 'base64'),
    });
  await sheet.getByRole('button', { name: 'Use image' }).click();
  const uploaded = await sheet.locator('.profile-crest').getAttribute('src');
  expect(uploaded).toMatch(/^data:image\/png/);
  expect(uploaded).not.toEqual(pack.l[3][2]);
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await page.reload();
  await expect(cupRow(page).locator('.club-crest')).toHaveAttribute('src', uploaded);
  await directory();
  await sheet.getByRole('button', { name: 'Symbol library' }).click();
  await sheet.getByRole('button', { name: 'Import logos.json' }).click();
  const rows = pack.l
    .slice(2)
    .map(([sport, names, image]) => [sport, ['Imported ' + names[0], ...names], image]);
  await sheet
    .locator('input[name=pack]')
    .setInputFiles({
      name: 'logos.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ v: 2, l: rows })),
    });
  await sheet.getByRole('button', { name: 'Import library' }).click();
  await expect(sheet.locator('.symbol-tile').filter({ hasText: 'Imported Eastside BK' })).toBeVisible();
  let download = page.waitForEvent('download');
  await sheet.getByRole('button', { name: 'Export logos.json' }).click();
  const json = await download;
  expect(json.suggestedFilename()).toBe('logos.json');
  let buffer = [];
  for await (const chunk of await json.createReadStream()) buffer.push(chunk);
  const exported = JSON.parse(Buffer.concat(buffer));
  for (const r of rows)
    expect(exported.l.some((x) => x[0] === r[0] && x[1].includes(r[1][0]) && x[2] === r[2])).toBeTruthy();
  download = page.waitForEvent('download');
  await sheet.getByRole('button', { name: 'Export all icons (.zip)' }).click();
  expect((await download).suggestedFilename()).toBe('club-icons.zip');
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await page.reload();
  await directory();
  await sheet.getByRole('button', { name: 'Symbol library' }).click();
  await expect(sheet.locator('.symbol-tile').filter({ hasText: 'Imported Eastside BK' })).toBeVisible();
});

test('calendar and agenda retain readable event state labels on a 320px phone in both themes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/?calendar=week');
  const grid = page.locator('.time-planner'),
    item = grid.locator('.planner-block[data-id="' + cup + '"]');
  await expect(item).toHaveAccessibleName(/Clash/);
  await expect(item.locator('.grid-state-mark')).toBeVisible();
  await expect(grid.locator('.planner-state-key, .planner-key, .calendar-legend')).toHaveCount(0);
  const settings = await openCalendarSettings(page);
  const legend = settings.locator('.calendar-legend');
  await expect(legend.getByRole('heading', { name: 'Calendar legend' })).toBeVisible();
  await expect(legend.locator('dl')).toBeVisible();
  await expect(legend.locator('.state-word')).toHaveText([
    'Confirmed', 'Possible', 'Optional', 'Cancelled', 'Skipped', 'Clash', 'Work overlap',
    'Going', 'Maybe', 'Not going', 'Mixed attendance',
  ]);
  await expect(legend.locator('.work-key').first()).toBeVisible();
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    const chip = legend.locator('[data-event-state="clash"]');
    await expect(chip.locator('.state-word')).toHaveText('Clash');
    const contrast = await chip.evaluate((el) => {
      const { color, backgroundColor } = getComputedStyle(el);
      function luminance(rgb) {
        const [r, g, b] = rgb
          .match(/[\d.]+/g)
          .map((n) => Number(n) / 255)
          .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      }
      const a = luminance(color),
        b = luminance(backgroundColor);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
    expect(contrast).toBeGreaterThanOrEqual(4.5);
  }
  await closeSheet(page);
  const row = page.locator('.agenda-entry').filter({has:page.locator('.event-row[data-id="' + cup + '"]')});
  await expect(row.locator('[data-event-state="clash"] .state-word')).toHaveText('Clash');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await item.click();
  await expect(
    page.getByRole('dialog').locator('.detail-states [data-event-state="clash"] .state-word'),
  ).toHaveText('Clash');
});

async function seedEventStates(page) {
  await page.addInitScript(() => {
    const date = '2026-10-17',
      event = { kid: 'alva', start: date + 'T10:00', end: date + 'T11:00' };
    localStorage.setItem(
      'teamsheet-demo-v1',
      JSON.stringify({
        household: { id: 'example', name: 'Example family', timezone: 'Europe/Stockholm' },
        people: [
          { id: 'alva', name: 'Alva', kind: 'child' },
          { id: 'parent', name: 'Robin', kind: 'adult' },
        ],
        events: [
          { ...event, id: 'match', title: 'Match', kind: 'match', attend: 'going' },
          { ...event, id: 'class', title: 'Lesson', start: date + 'T10:30' },
          { ...event, id: 'practice', title: 'Swimming', start: date + 'T12:15', end: date + 'T13:15' },
          { ...event, id: 'cancel', title: 'Trip', status: 'cancelled' },
          { ...event, id: 'maybe', title: 'Camp', status: 'tentative', attend: 'maybe', optional: true },
        ],
        timetable: [
          { id: 'shift', person: 'parent', label: 'Work', kind: 'work', date, start: '10:30', end: '14:30' },
        ],
        routine: [],
        todos: [],
        breaks: [],
        clubs: [],
        inbox: [],
        members: [],
        settings: {},
      }),
    );
  });
}

test('calendar slots omit work-overlap boxes and agenda rows put the information on the right', async ({ page }) => {
  await seedEventStates(page);
  for (const period of ['day', 'week']) {
    await page.goto('/?calendar=' + period + '&date=2026-10-17');
    const slot = page.locator('.planner-block[data-id="practice"]');
    await expect(slot).toHaveAccessibleName(/Swimming.*Work overlap · Robin/);
    await expect(slot.locator('[data-event-state="work-overlap"]')).toHaveCount(0);
    await expect(page.locator('.planner-block[data-id="cancel"] [data-event-state="cancelled"]').first()).toBeAttached();
  }
  const row = page.locator('.agenda-entry').filter({has:page.locator('.event-row[data-id="practice"]')});
  const badge = row.locator('[data-event-state="work-overlap"]');
  await expect(badge).toHaveText(/Work overlap · Robin/);
  for (const [width, fontSize] of [[1280,16], [420, 16], [320, 24]]) {
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate(size => { document.documentElement.style.fontSize = size + 'px'; }, fontSize);
    const title = await row.locator('.event-title').boundingBox();
    const status = await badge.boundingBox();
    const bounds = await row.boundingBox();
    expect(Math.abs(bounds.x + bounds.width - status.x - status.width)).toBeLessThan(2);
    if (width === 1280) expect(status.x).toBeGreaterThanOrEqual(title.x + title.width);
    else expect(status.y).toBeGreaterThanOrEqual(title.y + title.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await row.getByRole('button').click();
  await expect(page.getByRole('dialog')).toContainText('Work overlap');
});

test('upcoming match titles keep their width beside meeting times, statuses and club replies', async ({page}) => {
  const data = familyMorning('2026-10-17'), day = '2026-10-18';
  const match = {kid:'kid', kind:'match', club:'north', place:'Harbour Sports Hall',
    status:'confirmed', attend:'going', start:day+'T09:40', meet:'09:00', end:day+'T11:30'};
  data.events.push({...match,id:'orange',title:'Basketball Orange tournament morning'},
    {...match,id:'league',title:'Handball league match day', meet:'12:15',start:day+'T13:00',end:day+'T14:30',
      team:'Northside',games:[{home:'Northside',away:'East Harbour Juniors'}],rsvpUrl:'https://example.org/team/reply'});
  data.timetable.push({id:'sunday',person:'adult',kind:'work',label:'Reception',place:'Reception',
    date:day,start:'07:00',end:'16:00'});
  await page.addInitScript(seed => localStorage.setItem('teamsheet-demo-v1',JSON.stringify(seed)),data);
  await page.goto('/');
  const upcoming = page.locator('.upcoming-panel'), demo = page.getByRole('button',{name:'Explore the demo'});
  await expect(demo.or(upcoming)).toBeVisible();
  if (await demo.isVisible()) await demo.click();
  const entries = upcoming.locator('.agenda-entry').filter({has:page.locator('[data-id="orange"], [data-id="league"]')});
  await expect(entries).toHaveCount(2);
  for (const [width, fontSize] of [[393,16],[360,16],[320,16],[320,24],[1280,16]]) {
    await page.setViewportSize({width,height:840});
    await page.evaluate(size => { document.documentElement.style.fontSize = size+'px'; },fontSize);
    for (const entry of await entries.all()) {
      const bounds = await entry.boundingBox(), title = await entry.locator('.event-title strong').boundingBox();
      const status = await entry.locator('.row-states').boundingBox();
      if (width <= 393) {
        expect(title.width).toBeGreaterThan(bounds.width * (fontSize === 16 ? .62 : .5));
        expect(status.y).toBeGreaterThanOrEqual(title.y + title.height - 1);
      }
      await expect(entry.locator('.state-word')).toHaveText(['Confirmed','Work overlap · Robin','Going']);
      expect(status.x + status.width).toBeLessThanOrEqual(bounds.x + bounds.width + 1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width === 393 || width === 1280) {
      await upcoming.locator('.upcoming-day').first().screenshot({path:test.info().outputPath('upcoming-'+width+'.png')});
    }
  }
  const row = entries.last(), reply = row.getByRole('link',{name:'Answer club'});
  await expect(row.locator('.time')).toContainText('Meet');
  await expect(row.locator('.club-opponents')).toContainText('East Harbour Juniors');
  await expect(reply).toHaveAttribute('href','https://example.org/team/reply');
  expect((await reply.boundingBox()).height).toBeGreaterThanOrEqual(48);
  await row.getByRole('button',{name:/Handball league/}).click();
  await expect(page.getByRole('dialog',{name:'Handball league match day'})).toBeVisible();
});

test('overlapping activities are both visible and open the correct details on phone and desktop @description', async ({page}) => {
  const date = '2026-10-17', data = familyMorning(date);
  data.routine = [];
  data.events = [
    {id:'handball',title:'Handball',personIds:['kid'],start:date+'T16:30',end:date+'T18:00',place:'Oak Hall'},
    {id:'basketball',title:'Basketball',personIds:['adult'],start:date+'T17:00',end:date+'T18:00',place:'Elm Hall',rsvpUrl:'https://example.org/team/reply'},
  ];
  await page.addInitScript(seed => localStorage.setItem('teamsheet-demo-v1',JSON.stringify(seed)),data);
  await page.goto('/');
  const group = page.getByRole('region',{name:'Featured activities'}), demo = page.getByRole('button',{name:'Explore the demo'});
  await expect(demo.or(group)).toBeVisible();
  if (await demo.isVisible()) await demo.click();
  const hand = group.getByRole('button',{name:/Handball/}), basket = group.getByRole('button',{name:/Basketball/});
  for (const width of [320,393,1280]) {
    await page.setViewportSize({width,height:800});
    await expect(hand).toBeInViewport({ratio:1});
    await expect(basket).toBeInViewport({ratio:1});
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect((await basket.boundingBox()).height).toBeGreaterThanOrEqual(48);
  }
  await expect(group.getByRole('link',{name:'Directions to Oak Hall'})).toHaveAttribute('href',/destination=/);
  await expect(group.getByRole('link',{name:'Answer club'})).toHaveAttribute('href','https://example.org/team/reply');
  await expect(group.locator('.agenda-member')).toHaveText(['A','R']);
  for (const [button,title] of [[hand,'Handball'],[basket,'Basketball']]) {
    await button.click();
    await expect(page.getByRole('dialog').getByRole('heading',{name:title,exact:true})).toBeVisible();
    await closeSheet(page);
  }
  await page.getByRole('button',{name:'Alva',exact:true}).click();
  await expect(page.locator('.hero')).toContainText('Handball');
  await expect(page.locator('.today-dashboard')).not.toContainText('Basketball');
});

test('the overview features the family activity with its time, school kit and work context @description', async ({page}) => {
  await page.addInitScript(data => localStorage.setItem('teamsheet-demo-v1', JSON.stringify(data)),
    familyMorning('2026-10-17'));
  await page.goto('/');
  const demo = page.getByRole('button', {name:'Explore the demo'}), hero = page.locator('.hero');
  await expect(demo.or(hero)).toBeVisible();
  if (await demo.isVisible()) await demo.click();
  await expect(hero.getByRole('heading', {name:/Handball/})).toBeVisible();
  await expect(hero).toHaveCSS('background-color', 'rgb(138, 28, 63)');
  await expect(hero.locator('.hero-meta')).toContainText('Alva · North Arena');
  await expect(hero.locator('.hero-hints')).toContainText('Gym clothes');
  await expect(hero.locator('.hint-skipped')).toHaveText('Volleyball skipped');
  await expect(hero.locator('.hint-bus')).toContainText('Alva · Bus home');
  await expect(hero.locator('.hint-work')).toContainText('Robin · Work');
  await expect(hero.locator('.hero-countdown')).toHaveText('in 10 h');
  await expect(page.locator('.event-row[data-id="s:out:2026-10-17"]')).toContainText('Bus to school');
  for (const width of [320, 393, 1280]) {
    await page.setViewportSize({width, height:850});
    const card = await hero.boundingBox(), overview = await page.locator('.day-overview').boundingBox();
    expect(card.y + card.height).toBeLessThanOrEqual(overview.y + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(await hero.getByRole('button', {name:'Details'}).evaluate(el => el.offsetHeight)).toBeGreaterThanOrEqual(48);
  }
  await hero.getByRole('button', {name:'Details'}).click();
  await expect(page.getByRole('dialog').getByRole('heading', {name:'Handball'})).toBeVisible();
  await closeSheet(page);
  await page.getByRole('button', {name:'Robin', exact:true}).click();
  const shifts = page.locator('.activity-overview');
  await expect(shifts.getByRole('button', {name:/Reception/})).toBeVisible();
  await expect(shifts.getByRole('button', {name:/Handover/})).toBeVisible();
  await expect(shifts).not.toContainText('Gym clothes');
});

test('today distinguishes cancellation, clash and possible with readable text in each theme', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await seedEventStates(page);
  await page.goto('/');
  const hero = page.locator('.agenda-entry:has(.overview-event[data-id="match"]) .row-states');
  await expect(hero.locator('.state-word')).toHaveText([
    'Clash',
    'Confirmed',
    'Going',
  ]);
  await expect(page.locator('.activity-overview .hint-work')).toContainText('Robin · Work');
  await expect(page.locator('.agenda-entry:has(.event-row[data-id="cancel"]) .state-word')).toHaveText(['Cancelled']);
  await expect(page.locator('.agenda-entry:has(.event-row[data-id="maybe"]) .state-word')).toHaveText([
    'Possible',
    'Maybe',
    'Optional',
  ]);
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    const chips = await page.locator('.agenda-entry .event-state').evaluateAll((els) => {
      function luminance(rgb) {
        const [r, g, b] = rgb
          .match(/[\d.]+/g)
          .map((n) => Number(n) / 255)
          .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      }
      return els.map((el) => {
        const { color, backgroundColor } = getComputedStyle(el),
          a = luminance(color),
          b = luminance(backgroundColor);
        const word = el.querySelector('.state-word'),
          rect = word.getBoundingClientRect();
        return {
          key: el.dataset.eventState,
          color,
          ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
          fits: rect.left >= 0 && rect.right <= innerWidth && word.scrollWidth <= word.clientWidth + 1,
        };
      });
    });
    const critical = chips.filter((chip) => ['cancelled', 'clash', 'possible'].includes(chip.key));
    expect(new Set(critical.map((chip) => chip.color)).size).toBe(3);
    expect(chips.every((chip) => chip.ratio >= 4.5 && chip.fits)).toBe(true);
  }
});

test('editing a weekly category puts library duty in the selected person’s work timetable', { tag: '@description' }, async ({ page }) => {
  await page.goto('/');
  const sheet = await openDescription(page);
  await sheet.getByLabel('What’s happening?').fill('Library duty for Sam every Friday from 15:00 to 18:00');
  await sheet.getByRole('button', { name: 'Fill in details' }).click();
  await sheet.getByLabel('Category', { exact: true }).selectOption({ label: 'Work' });
  await sheet.getByRole('button', { name: 'Back', exact: true }).click();
  await sheet.getByRole('button', { name: 'Fill in details' }).click();
  await expect(sheet.locator('[data-series-recap]')).toContainText('Every Friday');
  await sheet.getByRole('button', { name: 'Save series' }).click();
  await expect(sheet.getByRole('heading', { name: 'Library duty', level: 2 })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('event')).toMatch(/^s:.+:2026-10-23$/);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('teamsheet-demo-v1')));
  expect(saved.timetable.filter(row => row.label === 'Library duty')).toMatchObject([
    { person: 'sam', kind: 'work', from: '2026-10-23', day: 5, start: '15:00', end: '18:00' },
  ]);
  expect(saved.routine.filter(row => row.label === 'Library duty')).toHaveLength(0);
});

test('a parent reviews a team fixture, saves a portable copy and adds a possible game once', {tag:'@description'}, async ({page}) => {
  const packet = {format:'kinday-fixtures',version:1,sport:'Volleyball',timezone:'Europe/Stockholm',fixtures:[
    {key:'maple:first',title:'Maple Juniors – Berry Juniors',start:'2027-01-08T17:00',home:'Maple Juniors',away:'Berry Juniors',place:'Maple Hall',
      homeImage:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg=='},
    {key:'maple:other',title:'City – Oak',start:'2027-01-09T15:00',home:'City',away:'Oak'},
  ]};
  await page.goto('/');
  await openSettings(page, 'files');
  const sheet=page.getByRole('dialog');
  async function review() {
    await sheet.getByRole('button',{name:/^Import team fixtures/}).click();
    await sheet.locator('input[type="file"]').setInputFiles({name:'fixtures.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(packet))});
    await sheet.getByRole('button',{name:'Read fixtures'}).click();
    await sheet.getByLabel('Team or club in the source').fill('Maple');
    await sheet.getByLabel('Club on your calendar (optional)').fill('Maple');
    await sheet.getByRole('button',{name:'Review fixtures'}).click();
    await expect(sheet.getByText('Maple Juniors – Berry Juniors',{exact:true})).toBeVisible();
    await expect(sheet.getByText('City – Oak',{exact:true})).toHaveCount(0);
  }
  await review();
  const download=page.waitForEvent('download');
  await sheet.getByRole('button',{name:'Save selected for an offline phone'}).click();
  expect((await download).suggestedFilename()).toBe('samdag-fixtures.json');
  await sheet.getByRole('button',{name:'Save crests only'}).click();
  await expect(sheet.getByRole('heading',{name:'Crests saved'})).toBeVisible();
  await sheet.getByRole('button',{name:'Done',exact:true}).click();
  await openSettings(page, 'files');
  await review();
  await sheet.getByRole('button',{name:'Add selected fixtures'}).click();
  await expect(sheet.getByText('1 possible fixture added.',{exact:true})).toBeVisible();
  await sheet.getByRole('button',{name:'Done',exact:true}).click();
  await openSettings(page, 'files');
  await review();
  await expect(sheet.getByText(/Already on calendar/)).toBeVisible();
  await sheet.getByRole('button',{name:'Keep fixtures and save available crests'}).click();
  await expect(sheet.getByText('All selected fixtures were already on your calendar.')).toBeVisible();
});

test('calendar gestures page days, weeks and months and keep vertical gestures and event taps distinct', {tag:'@description'}, async ({ page }) => {
  await page.goto('/?calendar=day');
  const jump = page.getByLabel('Go to date');
  await expect(jump).toHaveValue('2026-10-17');
  const nav = page.locator('[data-calendar-pages]');
  const strip = page.locator('.week-strip');
  const box = await strip.boundingBox();
  const cdp = await page.context().newCDPSession(page);
  async function swipe(dx, dy, area=box) {
    const x = area.x + area.width/2, y = area.y + area.height/2;
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart', touchPoints:[{x,y}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove', touchPoints:[{x:x+dx,y:y+dy}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd', touchPoints:[]});
  }
  const x = box.x + box.width/2, y = box.y + box.height/2;
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-30,y}]});
  await expect(nav.locator('.calendar-page.preview')).toBeAttached();
  await expect(nav.locator('.calendar-track')).toHaveCSS('transform', /matrix.+-30/);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect(nav.locator('.calendar-page.preview')).toHaveCount(0);
  await expect(jump).toHaveValue('2026-10-17');
  await swipe(-85,2); await expect(jump).toHaveValue('2026-10-18');
  await swipe(85,-2); await expect(jump).toHaveValue('2026-10-17');
  await swipe(4,-55); await expect(jump).toHaveValue('2026-10-17');
  await page.getByRole('button',{name:'Week',exact:true}).click();
  const grid = page.locator('.planner-scroll');
  // Families with many columns pan across the current week before paging to the next.
  await grid.locator('.planner-inner').evaluate(el=>{el.style.minWidth='900px';});
  const area = await grid.boundingBox(); area.height = 80;
  await grid.evaluate(el=>{el.scrollLeft=0;});
  await swipe(-85,2,area); await expect(jump).toHaveValue('2026-10-17');
  await grid.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
  await swipe(-85,2,area); await expect(jump).toHaveValue('2026-10-24');
  await jump.fill('2026-10-17');
  await page.setViewportSize({width:1280,height:850});
  await page.getByRole('button',{name:'Week',exact:true}).click();
  await nav.focus(); await page.keyboard.press('ArrowRight'); await expect(jump).toHaveValue('2026-10-24');
  await page.getByRole('button',{name:'Month',exact:true}).click();
  const month = await page.locator('.month-grid').boundingBox();
  await page.mouse.move(month.x+200,month.y+20); await page.mouse.down(); await page.mouse.move(month.x+70,month.y+24,{steps:6}); await page.mouse.up();
  await expect(jump).toHaveValue('2026-11-01');
  await page.mouse.wheel(-100,0); await page.mouse.wheel(-100,0); await expect(jump).toHaveValue('2026-10-01');
  await jump.fill('2027-01-04'); await expect(page.locator('#page-description')).toContainText('January');
});

test('a parent reads a photographed timetable with a session key, edits one slot and skips another', { tag:'@description' }, async ({page}) => {
  const calls = [];
  await page.route('https://api.openai.com/v1/responses', async route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});
    calls.push(req.postDataJSON());
    const candidates = ['Painting','Music'].map((label,i) => ({collection:'timetable',certain:true,
      fields:{label,person:'p1',kind:'school',day:2,start:i ? '10:00' : '08:15',end:i ? '11:00' : '09:45'}}));
    await route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{status:'completed',output:[{
      type:'function_call',name:'suggest_schedule',arguments:JSON.stringify({candidates})}]}});
  });
  await page.goto('/');
  const sheet = await openAdd(page);
  await sheet.getByRole('button',{name:'Import an image',exact:true}).click();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
  await sheet.getByLabel('Photos or screenshots').setInputFiles({name:'timetable.png',mimeType:'image/png',buffer:png});
  await sheet.getByRole('button',{name:'Reader · On-device rules'}).click();
  await sheet.getByLabel('Read emails, descriptions and images with').selectOption('personal-openai');
  await sheet.getByLabel('OpenAI API key').fill('fixture-key');
  await sheet.getByLabel('Model', { exact: true }).selectOption('gpt-4.1');
  await sheet.getByRole('button',{name:'Use this reader'}).click();
  await expect(sheet.getByRole('img',{name:'timetable.png'})).toBeVisible();
  expect(calls).toHaveLength(0);
  await sheet.getByRole('button',{name:'Read and review'}).click();
  await expect(sheet.getByRole('heading',{name:'Review OpenAI suggestions'})).toBeVisible();
  expect(calls).toHaveLength(1);
  expect(calls[0].input[0].content[1].image_url).toBe('data:image/png;base64,'+png.toString('base64'));
  const slots = sheet.locator('.email-item');
  await slots.nth(1).locator('input[name="pick-1"]').uncheck();
  await slots.first().getByLabel('Lesson or shift').fill('Painting workshop');
  await sheet.getByRole('button',{name:'Add selected'}).click();
  await expect(sheet).toBeHidden();
  await page.goto('/?calendar=day&date=2026-10-20');
  const calendarSettings = await openCalendarSettings(page);
  await calendarSettings.getByLabel('School schedule').selectOption('lessons');
  await closeSheet(page);
  await expect(page.locator('.planner-agenda')).toContainText('Painting workshop');
  await expect(page.locator('.planner-agenda')).not.toContainText('Music');
  await openDescription(page);
  await sheet.getByRole('button',{name:'Reader · GPT-4.1 · enter key'}).click();
  await expect(sheet.getByLabel('OpenAI API key')).toHaveValue('');
  await expect(sheet.getByLabel('OpenAI API key')).toHaveAttribute('required', '');
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('fixture-key');
  expect(calls).toHaveLength(1);
});

test('a chat screenshot carries optional guidance into AI review and a conflicting time stays unselected', { tag: '@description' }, async ({page}) => {
  const calls = [];
  await page.route('https://api.openai.com/v1/responses', async route => {
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({status:204, headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});
    calls.push(route.request().postDataJSON());
    const candidates = [{ collection:'events', certain:false, reviewIssue:'conflict',
      fields:{title:'Handball practice', start:'2026-10-23T16:30', place:'Maple Hall', personIds:['p1']} }];
    await route.fulfill({headers:{'Access-Control-Allow-Origin':'*'}, json:{status:'completed',output:[
      {type:'function_call',name:'suggest_schedule',arguments:JSON.stringify({candidates})}]}});
  });
  const chat = await page.context().newPage();
  await chat.setContent('<article style="padding:24px;width:280px;font:18px sans-serif"><h2>Team chat</h2><p>Coach · 08:15</p><p>Alva’s practice is Friday 23 October at 16:30 in Maple Hall.</p><p>Theo’s game is Saturday at 10.</p></article>');
  const png = await chat.locator('article').screenshot();
  await chat.close();
  await page.goto('/');
  const sheet = await openAdd(page);
  await sheet.getByRole('button',{name:'Import an image',exact:true}).click();
  await sheet.getByLabel('Photos or screenshots').setInputFiles({name:'team-chat.png',mimeType:'image/png',buffer:png});
  const description = 'Only Alva’s Friday practice. I thought it started at 17:00.';
  const hint = sheet.getByLabel('What should the AI look for? (optional)');
  await expect(sheet.locator('textarea:visible')).toHaveCount(0);
  await sheet.getByRole('button',{name:'Reader · On-device rules'}).click();
  await sheet.getByLabel('Read emails, descriptions and images with').selectOption('personal-openai');
  await sheet.getByLabel('OpenAI API key').fill('fixture-key');
  await sheet.getByLabel('Model', {exact:true}).selectOption('custom');
  await sheet.getByLabel('Model ID').fill('example-vision-model');
  await sheet.getByRole('button',{name:'Use this reader'}).click();
  await expect(sheet.locator('textarea:visible')).toHaveCount(1);
  await hint.fill(description);
  expect(calls).toHaveLength(0);
  await sheet.getByRole('button',{name:'Read and review'}).click();
  await expect(sheet.getByRole('heading',{name:'Review OpenAI suggestions'})).toBeVisible();
  expect(calls).toHaveLength(1);
  expect(calls[0].model).toBe('example-vision-model');
  const [text, image] = calls[0].input[0].content;
  expect(JSON.parse(text.text)).toMatchObject({notice:'',imageDescription:description});
  expect(image.image_url).toBe('data:image/png;base64,'+png.toString('base64'));
  await expect(sheet.getByText('The image and your description disagree.', {exact:false})).toBeVisible();
  await expect(sheet.locator('[name="pick-0"]')).not.toBeChecked();
  await expect(sheet.getByLabel('Notes',{exact:true})).toHaveValue('');
  await expect(sheet.getByLabel('Start time',{exact:true})).toHaveValue('16:30');
});

test('on-device OCR reads a dark Swedish invitation offline, saves its real slot and keeps the club reply separate', { tag:'@description' }, async ({page,context}) => {
  test.setTimeout(60000);
  const fixture = await context.newPage();
  await fixture.setViewportSize({width:540,height:420});
  await fixture.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><article style="box-sizing:border-box;width:510px;padding:22px;background:#191720;color:#fff;font:20px Arial">' +
    '<p>Team mail · 5:08 PM</p><p>Alva Lind är kallad till:</p><b>Träning, tis 15 dec kl. 17:00</b> (Samling: 16:45)<br>Plats: Norra Hallen C' +
    '<p>Kan du närvara? Svara på:<br>www.example.org/reply/team</p></article>');
  const photo = await fixture.locator('article').screenshot({scale:'css'});
  await fixture.close();
  await page.goto('/');
  await waitForOfflinePack(page, 'ocr');
  await context.setOffline(true);
  const sheet = await openAdd(page);
  await sheet.getByRole('button',{name:'Import an image',exact:true}).click();
  await sheet.getByLabel('Photos or screenshots').setInputFiles({name:'Screenshot.png',mimeType:'image/png',buffer:photo});
  await sheet.getByRole('button',{name:'Read on this device',exact:true}).click();
  await expect(sheet.getByRole('heading',{name:'Review image'})).toBeVisible({timeout:30000});
  await expect(sheet.getByLabel('Title',{exact:true})).toHaveValue('Träning');
  await expect(sheet.getByLabel('Date',{exact:true})).toHaveValue('2026-12-15');
  await expect(sheet.getByLabel('Start time',{exact:true})).toHaveValue('17:00');
  await expect(sheet.getByLabel('Meeting time')).toHaveValue('16:45');
  await expect(sheet.getByLabel('Place',{exact:true})).toHaveValue('Norra Hallen C');
  await expect(sheet.getByLabel('Alva',{exact:true})).toBeChecked();
  await expect(sheet.getByLabel('Club reply link')).toHaveValue('https://www.example.org/reply/team');
  await sheet.getByRole('button',{name:'Add selected'}).click();
  await expect(sheet.getByRole('heading',{name:'Träning',exact:true})).toBeVisible();
  await expect(sheet.getByRole('link',{name:'Answer the club'})).toHaveAttribute('href','https://www.example.org/reply/team');
});

test('a blank image keeps the parent in the picker with an explicit manual route', {tag:'@description'}, async ({page}) => {
  await page.goto('/');
  const blank = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 200;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = 'white'; ctx.fillRect(0,0,200,200);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const sheet = await openAdd(page);
  await sheet.getByRole('button',{name:'Import an image',exact:true}).click();
  await sheet.getByLabel('Photos or screenshots').setInputFiles({name:'Screenshot.png',mimeType:'image/png',buffer:Buffer.from(blank,'base64')});
  await sheet.getByRole('button',{name:'Read on this device',exact:true}).click();
  await expect(sheet.getByRole('alert')).toContainText('No calendar item found',{timeout:20000});
  await sheet.getByRole('button',{name:'Enter details myself',exact:true}).click();
  await expect(sheet.getByLabel('Event name')).toHaveValue('');
});

test('save a personal reader and open scheduled Gmail checks in the same flow', {tag:'@description'}, async ({page}) => {
  test.skip(process.env.TS_DESCRIPTION_SOURCE !== '1', 'Uses the source store with a fictional connected mailbox.');
  await page.goto('/');
  await expect(page.getByRole('heading', {name:'Today', exact:true})).toBeVisible();
  await page.evaluate(async () => {
    const {store} = await import('/adapter.js');
    Object.assign(store.state, {mode:'firebase', spark:true, gmailAvailable:true, online:true});
    store.state.settings.gmailForwarding = {status:'connected',address:'family+example@gmail.com'};
  });
  const sheet = page.getByRole('dialog');
  await openSettings(page, 'connections');
  await sheet.getByRole('button', {name:/^Import reader/}).click();
  await sheet.getByLabel('Read emails, descriptions and images with').selectOption('personal-anthropic');
  await expect(sheet.getByLabel('Model', {exact:true})).toHaveValue('claude-haiku-5-5');
  await sheet.getByLabel('Model', {exact:true}).selectOption('claude-sonnet-5-5');
  await sheet.getByLabel('Anthropic API key').fill('fictional-test-key');
  const toggle = sheet.getByLabel(/Use Claude for Gmail checks/);
  for (const width of [320, 393, 1280]) {
    await page.setViewportSize({width,height:820});
    expect((await toggle.boundingBox()).width).toBeGreaterThanOrEqual(22);
    expect((await sheet.locator('label.reader-mail').boundingBox()).height).toBeGreaterThanOrEqual(48);
    expect(await sheet.locator('button[type=submit]').count()).toBe(1);
    expect(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await toggle.check();
  await expect(sheet.getByLabel('Anthropic API key')).toHaveValue('fictional-test-key');
  await sheet.getByRole('button', {name:'Save and open email checks'}).click();
  await expect(sheet.getByRole('heading',{name:'Email forwarding',exact:true})).toBeVisible();
  await expect(sheet.getByText('Reader for these checks · claude-sonnet-5-5')).toBeVisible();
  await expect(sheet.getByRole('button',{name:'Turn on checks'})).toBeVisible();
});

test('family summary fits the members, prints the overview cards and gives simultaneous activities their own space @description', async ({page}) => {
  const day = '2026-10-17', family = familyMorning(day);
  family.people.push({id:'sibling',name:'Theo',color:'#227249'}, {id:'parent',name:'Alexandra',color:'#36669a'});
  family.routine = [];
  family.events = [
    {id:'practice-a',title:'Handball',personIds:['kid'],start:day+'T16:30',end:day+'T18:00',place:'Oak Hall',
      games:[{home:'Northside',away:'East Harbour'}]},
    {id:'practice-b',title:'Basketball',personIds:['sibling'],start:day+'T17:00',end:day+'T18:00',place:'Elm Hall'},
    {id:'late',title:'Volunteer briefing',personIds:['kid'],start:day+'T18:00',end:day+'T19:00'},
  ];
  family.todos = [{id:'reply',title:'Reply to the club',due:day}, {id:'kit',title:'Pack a kit',due:day}];
  await page.addInitScript(seed => localStorage.setItem('teamsheet-demo-v1',JSON.stringify(seed)),family);
  await page.goto('/');
  const demo = page.getByRole('button',{name:'Explore the demo'}), focus = page.locator('.activity-overview');
  await demo.or(focus).first().waitFor();
  if (await demo.isVisible()) await demo.click();
  const members = page.getByRole('group',{name:'People',exact:true});
  const teams = focus.locator('[data-id="practice-a"] .club-opponents');
  await expect(teams.locator(':scope > span').filter({hasText:'East Harbour'})).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(teams.getByText('vs', {exact:true})).toHaveCSS('color', 'rgb(255, 255, 255)');
  for (const [width, font] of [[320,24],[393,16],[1280,16]]) {
    await page.setViewportSize({width,height:850});
    await page.evaluate(font => document.documentElement.style.fontSize = font+'px', font);
    await expect(members.getByRole('button')).toHaveCount(5);
    expect(await members.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    for (const b of await members.getByRole('button').all()) {
      const box = await b.boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(48);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    await expect(focus.locator('.overview-item')).toHaveCount(3);
    const colors = await focus.locator('.overview-item').evaluateAll(rows => rows.map(el=>getComputedStyle(el).backgroundColor));
    expect(colors[0]).not.toBe(colors[1]);
    expect(colors[0]).not.toBe('rgba(0, 0, 0, 0)');
    if (width === 393) await page.screenshot({path:test.info().outputPath('today.png')});
  }
  await page.emulateMedia({media:'print'});
  await expect(page.locator('.task-cards')).toBeVisible();
  await expect(focus.getByRole('button',{name:/Handball/})).toBeVisible();
  await expect(page.locator('.sidebar')).toBeHidden();
  await page.pdf({path:test.info().outputPath('today.pdf'),format:'A4'});
  await page.emulateMedia({media:'screen'});
  await page.locator('[data-action="nav"][data-id="calendar"]:visible').click();
  const grid = page.locator('.time-planner'), first = grid.locator('[data-id="practice-a"]'),
    second = grid.locator('[data-id="practice-b"]'), late = grid.locator('[data-id="late"]');
  for (const width of [320,393,1280]) {
    await page.setViewportSize({width,height:850});
    const [a,b,c] = await Promise.all([first,second,late].map(block => block.boundingBox()));
    expect(a.x + a.width).toBeLessThanOrEqual(b.x+1);
    expect(a.y + a.height).toBeGreaterThan(b.y);
    expect(c.width).toBeGreaterThan(a.width*1.8);
    expect(a.width).toBeGreaterThan(92);
    expect(await grid.locator('.planner-scroll').evaluate(el=>el.scrollWidth <= el.clientWidth+1)).toBe(true);
    if (width === 393) await grid.screenshot({path:test.info().outputPath('day.png')});
  }
  const school = grid.locator('.context-rail[data-id^="school-day:kid:"]');
  await grid.getByRole('button',{name:/PE · Gym clothes/}).click();
  await expect(page.getByRole('dialog',{name:'PE'})).toContainText('Gym clothes');
  await closeSheet(page);
  await school.click();
  await expect(page.getByRole('dialog',{name:'School day'})).toContainText('PE');
  await closeSheet(page);
  await first.click();
  await expect(page.getByRole('dialog',{name:'Handball'})).toContainText('Oak Hall');
  await closeSheet(page);
  await members.getByRole('button',{name:'Theo',exact:true}).click();
  await expect(second).toBeVisible();
  await expect(first).toHaveCount(0);
});

test('tomorrow’s school celebration stays on the main card in the evening and on paper @description', async ({page}) => {
  const date = '2026-10-18', family = familyMorning('2026-10-17');
  family.routine = [];
  family.timetable = family.people.map(person => ({
    id:'bus-'+person.id, person:person.id, kind:'school', date, label:'Bus to school', start:'07:00', end:'07:30',
  }));
  family.events = [{id:'ev-20261018-school-fair',title:'Winter celebration',kind:'school',source:'manual',personIds:['kid'],
    start:date+'T08:30',end:date+'T10:00',place:'Maple school'}];
  family.todos = [{id:'kit',title:'Pack a scarf'}];
  await page.addInitScript(seed => localStorage.setItem('teamsheet-demo-v1',JSON.stringify(seed)),family);
  await page.goto('/');
  const hero = page.locator('.hero'), demo = page.getByRole('button',{name:'Explore the demo'});
  await demo.or(hero).first().waitFor({timeout:30000});
  if (await demo.isVisible()) await demo.click();
  await expect(hero.getByRole('heading',{name:'Winter celebration'})).toBeVisible();
  await expect(hero).toContainText('Tomorrow');
  await expect(hero).toContainText('Maple school');
  await expect(page.getByRole('button',{name:/Bus to school/})).toHaveCount(2);
  await page.screenshot({path:test.info().outputPath('celebration.png')});
  await page.emulateMedia({media:'print',colorScheme:'dark'});
  await expect(hero).toBeVisible();
  await expect(page.locator('.task-cards')).toContainText('Pack a scarf');
  await expect(page.locator('body')).toHaveCSS('background-color','rgb(255, 255, 255)');
  await page.pdf({path:test.info().outputPath('celebration.pdf'),format:'A4'});
});

test('a timetable-only day groups each child’s buses and school hours together @description', async ({page}) => {
  const date = '2026-10-17', family = familyMorning(date);
  family.people = [{id:'a',name:'Alva',color:'#813149'},{id:'b',name:'Theo',color:'#247347'}];
  family.events = []; family.routine = [];
  family.timetable = family.people.flatMap(({id},index) => [
    {label:'Bus to school',start:'07:00',end:'07:30'},
    {label:'Maths',start:index ? '08:20' : '08:10',end:index ? '14:00' : '14:10'},
    {label:'Bus home',start:'14:30',end:'15:00'},
  ].map((row,i) => ({...row,id:id+i,person:id,kind:'school',date}))).reverse();
  await page.addInitScript(seed => localStorage.setItem('teamsheet-demo-v1',JSON.stringify(seed)),family);
  await page.goto('/');
  const demo = page.getByRole('button',{name:'Explore the demo'});
  await demo.or(page.locator('.today-dashboard')).first().waitFor({timeout:30000});
  if (await demo.isVisible()) await demo.click();
  await page.locator('[data-action="nav"][data-id="calendar"]:visible').click();
  const grid = page.locator('.time-planner[data-layout="summary"]');
  await expect(grid.locator('.context-label b')).toHaveText(['Bus to school','Bus to school','Bus home','Bus home']);
  for (const width of [320,393,1280]) {
    await page.setViewportSize({width,height:820});
    for (const child of ['Alva','Theo']) {
      const blocks = grid.locator('.context-label').filter({hasText:child});
      await expect(blocks).toHaveCount(2);
      await expect(grid.locator('.school-hours-card').filter({hasText:child})).toBeVisible();
      await expect(blocks.locator('small').first()).toHaveText(/7:00.*7:30/);
    }
    const buses = await grid.locator('.context-label').filter({hasText:'Bus to school'}).evaluateAll(els =>
      els.map(el => ({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right})).sort((a,b)=>a.left-b.left));
    expect(buses[0].right).toBeLessThanOrEqual(buses[1].left);
    expect(await grid.locator('.planner-scroll').evaluate(el=>el.scrollWidth <= el.clientWidth+1)).toBe(true);
    if (width === 393) await grid.screenshot({path:test.info().outputPath('school-day.png')});
  }
  const slot = grid.locator('.school-hours-card[data-id="school-day:a:'+date+'"]');
  await expect(slot).toHaveAttribute('data-start-minute','490');
  await slot.click();
  await expect(page.getByRole('dialog',{name:'School day'})).toContainText('Maths');
  await closeSheet(page);
  await page.getByRole('button',{name:'Week',exact:true}).click();
  await expect(page.locator('.context-rail[data-id="school-day:a:'+date+'"]')).toBeVisible();
});

test('school hours stay visible for both children when PE starts with school or later @description', async ({page}) => {
  const thu = '2026-10-15', fri = '2026-10-16', family = familyMorning(thu);
  family.people = [{id:'a',name:'Alva',kind:'child',color:'#813149'},{id:'b',name:'Theo',kind:'child',color:'#247347'}];
  family.events = [{id:'visitor',title:'Guest speaker',start:fri+'T08:10',end:fri+'T08:45',personIds:['a']}];
  family.routine = [];
  family.timetable = [thu,fri].flatMap(date => [
    {person:'a',label:'PE',start:date === thu ? '10:20' : '08:10',end:date === thu ? '11:00' : '09:00',note:'Gym clothes'},
    {person:'a',label:'Maths',start:date === thu ? '08:15' : '09:00',end:'14:10'},
    {person:'b',label:'Art',start:'08:20',end:'14:00'},
    {person:'b',label:'Bus home',start:'14:30',end:'15:00'},
  ].map((row,i)=>({...row,date,kind:'school',id:date+'-'+i})));
  await page.addInitScript(seed => localStorage.setItem('teamsheet-demo-v1',JSON.stringify(seed)),family);
  await page.goto('/?calendar=day&date='+thu);
  const demo = page.getByRole('button',{name:'Explore the demo'}), grid = page.locator('.time-planner');
  await demo.or(grid).first().waitFor({timeout:30000});
  if (await demo.isVisible()) await demo.click();
  const cards = grid.getByRole('region',{name:'School hours'}).getByRole('button');
  for (const [date,first,pe] of [[thu,'495','10:20'],[fri,'490','8:10']]) {
    if (date === fri) await page.getByRole('button',{name:/Fri, Oct 16,/}).click();
    await expect(cards.locator('strong')).toHaveText(['Alva','Theo']);
    await expect(cards.first()).toHaveAttribute('data-start-minute',first);
    await expect(cards.first()).toHaveAttribute('data-end-minute','850');
    await expect(cards.last()).toHaveAttribute('data-start-minute','500');
    await expect(cards.last()).toHaveAttribute('data-end-minute','840');
    await expect(grid.locator('.lesson-note')).toContainText(pe);
    await expect(grid.locator('.context-label').filter({hasText:'Bus home'})).toBeVisible();
    await cards.first().click();
    await expect(page.getByRole('dialog',{name:'School day'})).toContainText('Maths');
    await closeSheet(page);
  }
  await expect(grid.locator('.planner-block[data-id="visitor"]')).toBeVisible();
  await grid.locator('.lesson-note').click();
  await expect(page.getByRole('dialog',{name:'PE'})).toContainText('Gym clothes');
  await closeSheet(page);
  await page.getByRole('button',{name:'Theo',exact:true}).click();
  await expect(cards.locator('strong')).toHaveText(['Theo']);
  await expect(grid.locator('.lesson-note')).toHaveCount(0);
  await page.getByLabel('School schedule').selectOption('lessons');
  await expect(cards).toHaveCount(0);
  await expect(grid.locator('.planner-block').filter({hasText:'Art'})).toBeVisible();
});

test('a school celebration is visible at its time with the school day collapsed @description', async ({page}) => {
  const date = '2026-10-17', family = familyMorning(date);
  family.timetable = [
    {id:'pe',kind:'school',person:'kid',day:6,label:'PE',start:'08:10',end:'09:00',note:'Gym clothes'},
    {id:'art',kind:'school',person:'kid',day:6,label:'Art',start:'09:00',end:'14:10'},
    {id:'assembly',kind:'school',person:'kid',date,label:'School assembly',start:'11:00',end:'11:30'},
  ];
  family.events = [{id:'school-message-42',title:'Lucia celebration at school',kind:'school',source:'manual',
    personIds:['kid'],start:date+'T08:30',end:date+'T10:00',place:'School hall'}];
  await page.addInitScript(seed=>localStorage.setItem('teamsheet-demo-v1',JSON.stringify(seed)),family);
  await page.goto('/?calendar=day&date='+date);
  const demo = page.getByRole('button',{name:'Explore the demo'}), grid = page.locator('.time-planner');
  await demo.or(grid).first().waitFor({timeout:30000});
  if (await demo.isVisible()) await demo.click();
  const celebration = grid.locator('.planner-block[data-id="school-message-42"]');
  await expect(celebration).toHaveAttribute('data-start-minute','510');
  await expect(celebration).toHaveAttribute('data-end-minute','600');
  await expect(grid.locator('.planner-block').filter({hasText:'School assembly'})).toHaveCount(1);
  await expect(grid.locator('.lesson-note')).toContainText('Gym clothes');
  await expect(grid.locator('.school-hours-card')).toHaveCount(1);
  await page.getByRole('button',{name:'Alva',exact:true}).click();
  await expect(page.locator('.planner-agenda')).toContainText('Lucia celebration');
  await celebration.click();
  await expect(page.getByRole('dialog')).toContainText('School hall');
});

test('expired tasks and answered RSVPs stay in History while packing stays on Today @description', async ({page}) => {
  const day = '2026-10-17', family = familyMorning(day);
  family.events = [{id:'game',title:'Autumn game',start:'2026-10-18T16:30',personIds:['kid'],attendBy:{kid:{v:'going'}}},
    {id:'off',title:'Class trip',start:'2026-10-19T13:00',status:'cancelled'}];
  family.todos = [
    {id:'late',title:'Buy early tickets',due:'2026-10-16'},
    {id:'rsvp',title:'RSVP · Autumn game',eventId:'game'},
    {id:'cancel',title:'Bring trip forms',eventId:'off'},
    {id:'bag',title:'Pack a kit',eventId:'game',due:day},
  ];
  await page.addInitScript(seed => localStorage.setItem('teamsheet-demo-v1',JSON.stringify(seed)),family);
  await page.goto('/');
  const demo = page.getByRole('button',{name:'Explore the demo'}), today = page.locator('.today-dashboard');
  await demo.or(today).first().waitFor({timeout:30000});
  if (await demo.isVisible()) await demo.click();
  await expect(today.locator('.task-cards .task-row strong')).toHaveText(['Pack a kit']);
  await today.getByRole('button',{name:'View to-dos'}).click();
  await expect(page.locator('.task-row strong')).toHaveText(['Pack a kit']);
  await page.getByRole('button',{name:'History · 3'}).click();
  await expect(page.locator('[data-action="task"][data-id="rsvp"]')).toContainText('Attendance decided');
  await expect(page.locator('[data-action="task"][data-id="cancel"]')).toContainText('Event cancelled');
  await page.getByRole('button',{name:/Buy early tickets/}).click();
  await expect(page.getByRole('dialog',{name:'Buy early tickets'})).toContainText('Deadline passed');
});

test('two saved meeting notices share one block and a saved school holiday removes the buses @description', async ({page}) => {
  const day = '2026-10-17', family = familyMorning(day);
  family.routine = [];
  family.events = [
    {id:'program',title:'Northside volunteer training meeting for Vintercupen',source:'manual',personIds:['kid'],club:'north',
      optional:true,start:day+'T18:00',end:day+'T20:30'},
    {id:'invite',title:'Utbildningsmötet – Northside-föräldrar inför Vintercupen',source:'manual',personIds:['adult'],
      place:'Microsoft Teams (online)',club:'north',start:day+'T18:00',end:day+'T19:30'},
    {id:'swim',title:'Swimming',personIds:['kid'],start:day+'T19:30',end:day+'T20:15'},
  ];
  await page.addInitScript(seed => {
    if (!localStorage.getItem('teamsheet-demo-v1')) localStorage.setItem('teamsheet-demo-v1',JSON.stringify(seed));
  },family);
  await page.goto('/');
  const demo = page.getByRole('button',{name:'Explore the demo'});
  await demo.or(page.locator('.today-dashboard')).first().waitFor({timeout:30000});
  if (await demo.isVisible()) await demo.click();
  await page.locator('[data-action="nav"][data-id="calendar"]:visible').click();
  const grid = page.locator('.time-planner'), meeting = grid.locator('.planner-block[data-id="invite"]');
  await expect(grid.locator('.planner-block[data-id="program"]')).toHaveCount(0);
  await expect(grid.locator('.planner-block[data-id="swim"]')).toBeVisible();
  await expect(meeting).toContainText('End times differ');
  await meeting.click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('heading',{name:'Meeting notices'})).toBeVisible();
  for (const time of ['7:30 PM','8:30 PM']) await expect(sheet).toContainText(time);
  await closeSheet(page);
  await page.goto('/?schoolBreak=2026-10-16&through=2026-10-18');
  await demo.or(sheet).first().waitFor({timeout:30000});
  if (await demo.isVisible()) await demo.click();
  await expect(sheet.getByRole('heading',{name:'Review school holiday'})).toBeVisible();
  await expect(sheet.getByLabel('From',{exact:true})).toHaveValue('2026-10-16');
  await expect(sheet.getByRole('checkbox',{name:'Alva'})).toBeChecked();
  await sheet.locator('button[type="submit"]').click();
  await expect(sheet.getByRole('heading',{name:'School holiday',exact:true})).toBeVisible();
  await closeSheet(page);
  await page.locator('[data-action="nav"][data-id="calendar"]:visible').click();
  await page.getByRole('button',{name:/Sat, Oct 17,/}).click();
  await expect(grid.locator('.context-label').filter({hasText:'Bus to school'})).toHaveCount(0);
  await expect(grid.getByRole('button',{name:/PE · Gym clothes/})).toHaveCount(0);
  await expect(grid.locator('.context-label').filter({hasText:'Reception'})).toBeVisible();
  await expect(grid.locator('.planner-block[data-id="swim"]')).toBeVisible();
});
