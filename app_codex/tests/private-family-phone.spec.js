import { devices, expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { button, dialog, openSettings, submitAccount } from './connected-household.js';
import { origin, ports } from './spark-emulators.js';

async function newFamily(page, name, shared = false, childName = 'Juno Fixture') {
  await page.goto('/');
  await button(page, 'Create a private household').click();
  const sheet = dialog(page);
  await sheet.getByLabel('Household name').fill(name);
  await sheet.getByLabel('Children’s names').fill(childName);
  await sheet.getByLabel('Adults’ names').fill('Robin Fixture');
  if (shared) await sheet.getByRole('radio', { name: 'Sync privately across phones' }).check();
  else await expect(sheet.getByRole('radio', { name: 'On this device' })).toBeChecked();
  await button(sheet, 'Create household').click();
  await expect(page.locator('.household-name')).toHaveText(name);
}
async function accessSettings(page) {
  await openSettings(page, 'family');
  await dialog(page).locator('[data-action=private-access]').click();
  return dialog(page);
}
async function addEvent(page, title) {
  await button(page, 'Add to the schedule').click();
  const sheet = dialog(page);
  await button(sheet, 'Enter details').click();
  await sheet.getByLabel('Event name').fill(title);
  await button(sheet, 'Add event').click();
  await expect(sheet.getByRole('heading', { name: title, exact: true })).toBeVisible();
}
async function storedRecords(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('team-sheet-device-v1');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const all = db.transaction('records').objectStore('records').getAll();
      all.onerror = () => reject(all.error);
      all.onsuccess = () => { db.close(); resolve(JSON.stringify(all.result)); };
    };
  }));
}

test('a schedule reset can be cancelled, then confirmed offline while keeping the family', async ({page,context}) => {
  const name = 'Reset fixture household';
  await newFamily(page, name);
  const sheet = dialog(page);
  await addEvent(page, 'Reset fixture event');
  await button(sheet, 'Close').click();
  await context.setOffline(true);
  await openSettings(page, 'files');
  const reset = sheet.locator('[data-action="review-schedule-reset"]');
  await reset.click();
  await expect(sheet.getByRole('heading', { name:'Reset schedule?' })).toBeVisible();
  await button(sheet, 'Go back').click();
  await reset.click();
  await expect(sheet.getByText('Events and exceptions', { exact:true })).toBeVisible();
  await button(sheet, 'Reset schedule').click();
  await expect(sheet).not.toBeVisible();
  await expect(page.locator('.household-name')).toHaveText(name);
  await openSettings(page, 'files');
  await reset.click();
  await expect(sheet.getByText(/already empty/)).toBeVisible();
  await button(sheet, 'Go back').click();
  await openSettings(page, 'family');
  await sheet.locator('[data-action="people"]').click();
  await expect(sheet.getByText('Juno Fixture', { exact:true })).toBeVisible();
});

test('default local family runs without Firebase and survives closing or clearing unrelated account data', async ({ page, context }) => {
  const backend = [], home = 'Fictional Cypress Home', title = 'Orchard rehearsal fixture';
  page.on('request', request => {
    if ([ports.firestore, ports.auth].includes(Number(new URL(request.url()).port))) backend.push(request.method());
  });
  await newFamily(page, home);
  await addEvent(page, title);
  const stored = await storedRecords(page);
  for (const text of [title, home, 'Juno Fixture', 'Robin Fixture']) expect(stored.includes(text)).toBe(false);
  const access = await accessSettings(page);
  await button(access, 'Close this family').click();
  await expect(button(page, 'Open family on this device')).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  await page.reload();
  const open = button(page, 'Open family on this device');
  if (await open.isVisible()) await open.click();
  await expect(page.locator('.household-name')).toHaveText(home);
  await expect(page.locator('#content')).toContainText(title);
  expect(backend).toEqual([]);
  await context.setOffline(false);
  await button(await accessSettings(page), 'Close this family').click();
  await button(page, 'Continue with email').click();
  await submitAccount(page, 'unrelated-' + randomUUID() + '@example.com', 'create');
  await expect(page.getByRole('heading', { name: 'Set up your household.' })).toBeVisible();
  await button(page, 'Sign out').click();
  await button(page, 'Open family on this device').click();
  await expect(page.locator('#content')).toContainText(title);
});

test('a fresh phone can close Chrome and cold-start its calendar offline even if feature packs never download', async ({ playwright }, testInfo) => {
  let blocked = 0;
  const server = createServer(async (req, res) => {
    const target = new URL(req.url, origin);
    if (target.origin !== origin || req.method !== 'GET') return res.writeHead(400).end();
    if (target.pathname.startsWith('/ocr/') || target.pathname.startsWith('/chunks/club-crests-')) {
      blocked++;
      return res.writeHead(503).end();
    }
    try {
      const source = await fetch(target);
      res.writeHead(source.status, {'Content-Type': source.headers.get('content-type'), 'Cache-Control': 'no-store'});
      res.end(Buffer.from(await source.arrayBuffer()));
    } catch { res.writeHead(502).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const baseURL = 'http://127.0.0.1:' + server.address().port;
  const profile = testInfo.outputPath('chrome-profile');
  const options = {...devices['Pixel 7'], baseURL, channel:'chromium'};
  async function stopOrigin() {
    if (!server.listening) return;
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  let phone;
  try {
    phone = await playwright.chromium.launchPersistentContext(profile, options);
    const page = await phone.newPage();
    await newFamily(page, 'Offline fixture home');
    await addEvent(page, 'Park rehearsal');
    await button(dialog(page), 'Close').click();
    await openSettings(page, 'device');
    const status = dialog(page).locator('[data-action=devices]');
    await expect(status).toContainText('Ready to open offline');
    await expect.poll(() => blocked).toBeGreaterThan(0);
    const start = await page.evaluate(async () => (await (await fetch(document.querySelector('link[rel=manifest]').href)).json()).start_url);
    await phone.close();
    await stopOrigin();
    phone = await playwright.chromium.launchPersistentContext(profile, {...options, offline:true});
    const cold = await phone.newPage();
    const result = await cold.goto(start);
    expect(result.fromServiceWorker()).toBe(true);
    await expect(cold.locator('.connection-status')).toHaveText('Offline');
    await expect(cold.locator('.household-name')).toHaveText('Offline fixture home');
    await expect(cold.locator('main')).toContainText('Park rehearsal');
    await button(cold, 'Calendar').click();
    await expect(cold.locator('.planner-agenda')).toContainText('Park rehearsal');
    await addEvent(cold, 'Offline addition');
  } finally {
    try { await phone?.close(); } finally { await stopOrigin(); }
  }
});

test('two phones open a private calendar by link and only the editor can add to it', async ({ page, browser }) => {
  const home = 'Fictional Pine Lanterns', title = 'Night choir fixture';
  const requests = [];
  function observe(p) {
    p.on('request', req => {
      if ([ports.firestore, ports.auth, ports.hosting].includes(Number(new URL(req.url()).port)))
        requests.push(req.url() + '\n' + (req.postData() || ''));
    });
  }
  observe(page);
  await newFamily(page, home, true);
  await expect(dialog(page).getByRole('heading', { name: 'Save your recovery link' })).toBeVisible();
  await button(dialog(page), 'Close').click();
  const links = {};
  for (const role of ['editor','viewer']) {
    const settings = await accessSettings(page);
    await settings.getByRole('button', { name: new RegExp('^Create ' + role + ' link') }).click();
    links[role] = await settings.getByRole('textbox', { name: 'Private link', exact: true }).inputValue();
    expect(new URL(links[role]).search).toBe('');
    expect(new URL(links[role]).hash.startsWith('#family=')).toBe(true);
  }
  const guests = [];
  try {
    for (const role of ['editor','viewer']) {
      const context = await browser.newContext({ ...devices['Pixel 7'], baseURL: origin });
      guests.push(context);
      const p = await context.newPage();
      observe(p);
      await p.goto(links[role]);
      await expect(p.locator('.household-name')).toHaveText(home);
      expect(new URL(p.url()).hash).toBe('');
      if (role === 'editor') await addEvent(p, title);
      else {
        await expect(p.locator('#content')).toContainText(title);
        await expect(button(p, 'Add to the schedule')).toHaveCount(0);
      }
    }
    await button(dialog(page), 'Close').click();
    await expect(page.locator('#content')).toContainText(title);
    await openSettings(page, 'family');
    await dialog(page).locator('[data-action="people"]').click();
    await button(dialog(page), 'Change color for Juno Fixture').click();
    await button(dialog(page), 'Teal').click();
    const viewer = guests[1].pages()[0];
    await expect(button(viewer, 'Juno Fixture').locator('.filter-dot')).toHaveCSS('background-color', 'rgb(8, 127, 130)');
    await openSettings(viewer, 'family');
    await dialog(viewer).locator('[data-action="people"]').click();
    await expect(button(dialog(viewer), 'Change color for Juno Fixture')).toHaveCount(0);
    const wire = requests.join('\n');
    for (const clear of [home, title, 'Juno Fixture', 'Robin Fixture',
      ...Object.values(links).map(link => new URL(link).hash.slice('#family='.length))])
      expect(wire.includes(clear) || wire.includes(encodeURIComponent(clear))).toBe(false);
    await button(dialog(viewer), 'Close').click();
    await button(await accessSettings(viewer), 'Trust this device').click();
    await expect(button(dialog(viewer), 'Forget saved key')).toBeVisible();
    await viewer.context().setOffline(true);
    await viewer.goto(origin);
    await expect(viewer.locator('.household-name')).toHaveText(home);
    await button(dialog(page), 'Close').click();
    await button(await accessSettings(page), 'Revoke viewer link').click();
    await button(dialog(page), 'Revoke link').click();
    await expect(page.getByRole('status')).toContainText('Link revoked');
    await viewer.context().setOffline(false);
    await expect(button(viewer, 'Open a private household')).toBeVisible({timeout:20000});
    await viewer.context().setOffline(true);
    await viewer.goto(origin);
    await expect(button(viewer, 'Open a private household')).toBeVisible();
    await expect(viewer.locator('.household-name')).toHaveCount(0);
  } finally { await Promise.all(guests.map(context => context.close())); }
});

test('a trusted phone reopens a queued private edit offline and delivers it to the other phone after reconnect', async ({ page, context, browser }) => {
  const home = 'Fictional Aspen House', title = 'Copper chimes fixture';
  await newFamily(page, home, true);
  await button(dialog(page), 'Close').click();
  const settings = await accessSettings(page);
  await button(settings, 'Trust this device').click();
  await expect(button(settings, 'Forget saved key')).toBeVisible();
  await settings.getByRole('button', { name: /^Create viewer link/ }).click();
  const link = await settings.getByRole('textbox', { name: 'Private link', exact: true }).inputValue();
  await button(settings, 'Close').click();
  const viewer = await browser.newContext({ ...devices['Pixel 7'], baseURL: origin });
  try {
    const other = await viewer.newPage();
    await other.goto(link);
    await expect(other.locator('.household-name')).toHaveText(home);
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await context.setOffline(true);
    await addEvent(page, title);
    // The phone still reports a network interface when Wi-Fi cannot reach Firebase.
    await context.addInitScript(() => Object.defineProperty(navigator, 'onLine', {get: () => true}));
    await page.goto('/');
    await expect(page.locator('.household-name')).toHaveText(home);
    await expect(page.locator('.connection-status')).toHaveText('Reconnecting');
    await expect(page.locator('#content')).toContainText(title);
    await expect(other.locator('#content')).not.toContainText(title);
    const local = await storedRecords(page);
    for (const text of [title, home, 'Juno Fixture', 'Robin Fixture', new URL(link).hash.slice('#family='.length)])
      expect(local.includes(text)).toBe(false);
    await context.setOffline(false);
    await expect(other.locator('#content')).toContainText(title, { timeout: 20000 });
    await expect(page.locator('.connection-status')).toHaveText('Online');
    await page.reload();
    await expect(page.locator('#content')).toContainText(title);
  } finally { await viewer.close(); }
});

test('a forward from an unlisted sender can be reviewed and saved to the family calendar', async ({ page }) => {
  const inbox = 'fictional.parent@gmail.com', subject = 'School concert', expectedScope = 'https://www.googleapis.com/auth/gmail.readonly';
  let chooserLoads = 0, address = '', loadedBodies = 0, correction = false;
  const clubSender = 'BB 59 Juniors <notices@club.example>';
  const updatedVenue = 'Juniper Hall';
  const correctionBody = 'For the school concert, use Juniper Hall. All times stay the same.';
  const requests = [];
  await page.route('https://api.anthropic.com/v1/messages', async route => {
    requests.push(JSON.parse(route.request().postDataJSON().messages[0].content[0].text));
    await route.fulfill({json:{stop_reason:'tool_use',content:[{type:'tool_use',name:'suggest_schedule',input:{
      candidates:[{collection:'events',intent:'update',certain:true,fields:{title:subject,place:updatedVenue}}],
    }}]}});
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: async ({ text }) => { window.fixtureShared = text; } });
  });
  await page.route('https://accounts.google.com/gsi/client', async route => {
    chooserLoads++;
    await route.fulfill({ contentType: 'text/javascript', body: `
      window.google = { accounts: { oauth2: {
        hasGrantedAllScopes: () => true,
        initTokenClient: options => ({ requestAccessToken() {
          window.fixtureScope = options.scope;
          options.callback({ access_token: 'fictional-token', expires_in: 3600 });
        } })
      } } };
    ` });
  });
  await page.route('https://gmail.googleapis.com/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    expect(route.request().method()).toBe('GET');
    let data;
    if (path.endsWith('/profile')) data = { emailAddress: inbox };
    else if (path.endsWith('/messages')) {
      expect(url.searchParams.get('q')).toContain('to:' + address);
      data = { messages: [{ id: correction ? 'correction' : 'notice' }, { id: 'unrelated' }] };
    } else {
      const id = path.split('/').pop();
      const headers = [{ name: 'To', value: id !== 'unrelated' ? address : inbox }, {name:'From', value:correction ? clubSender : 'Another Adult <adult@example.org>'}, { name: 'Subject', value: id === 'correction' ? 'Concert venue' : id === 'notice' ? subject : 'Private unrelated message' }];
      data = { id, labelIds: ['INBOX'], internalDate: String(Date.UTC(2031, 1, 1)), payload: { headers } };
      if (url.searchParams.get('format') === 'full') {
        expect(id).toBe(correction ? 'correction' : 'notice'); loadedBodies++;
        const content = Buffer.from(correction ? correctionBody : 'Hello parents,\nSchool concert for Mira on 15 December 2026 from 15:00 to 16:00 at Maple Hall.\nBest regards,\nFictional confidential footer');
        Object.assign(data.payload, { mimeType: 'text/plain', body: { data: content.toString('base64url'), size: content.length } });
      }
    }
    await route.fulfill({ json: data });
  });
  await newFamily(page, 'Gmail local fixture', false, 'Mira');
  await openSettings(page, 'connections');
  const sheet = dialog(page);
  expect(chooserLoads).toBe(0);
  await sheet.getByRole('button', { name: /^Gmail inbox/ }).click();
  await expect.poll(() => chooserLoads).toBe(1);
  await expect(button(sheet, 'Copy address')).toHaveCount(0);
  await expect(sheet).toContainText('entire Gmail account');
  await expect(sheet.getByRole('button', { name: /^Add from email/ })).toBeVisible();
  await button(sheet, 'Connect family Gmail').click();
  const field = sheet.getByRole('textbox', { name: 'Household forwarding address' });
  await expect(field).toHaveCount(0);
  await sheet.getByRole('button',{name:/^Forward from another inbox/}).click();
  await expect(field).toBeVisible();
  address = await field.inputValue();
  expect(address).toMatch(/^fictional\.parent\+samdag-[a-f0-9]{12}@gmail\.com$/);
  expect(await page.evaluate(() => window.fixtureScope)).toBe(expectedScope);
  await button(sheet, 'Share address').click();
  expect(await page.evaluate(() => window.fixtureShared)).toBe(address);
  await expect(sheet.getByRole('heading', {name:'Forward future messages automatically'})).toBeVisible();
  await sheet.getByLabel('Sender email').fill('coach@example.com');
  const download = page.waitForEvent('download');
  await button(sheet, 'Download Gmail filter').click();
  const filter = await download;
  expect(filter.suggestedFilename()).toBe('samdag-gmail-filter.xml');
  const chunks = [];
  for await (const chunk of await filter.createReadStream()) chunks.push(chunk);
  const contents = Buffer.concat(chunks).toString('utf8');
  expect(contents).toContain('name="from" value="coach@example.com"');
  expect(contents).toContain('name="forwardTo" value="' + address + '"');
  await button(sheet,'Back').click();
  await sheet.getByRole('button', { name: /^Review emails/ }).click();
  await expect(sheet.getByRole('button', { name: new RegExp(subject) })).toBeVisible();
  await expect(sheet).not.toContainText('Private unrelated message');
  expect(loadedBodies).toBe(0);
  await sheet.getByRole('button', { name: new RegExp(subject) }).click();
  await expect(sheet.getByRole('heading', { name: 'Review email' })).toBeVisible();
  await expect(sheet.locator('.email-item')).toHaveCount(1);
  await expect(sheet.locator('[data-email-meta]')).toHaveText('Mira · Maple Hall');
  await button(sheet, 'Add selected').click();
  await expect(sheet.getByRole('heading', { name: new RegExp(subject) })).toBeVisible();
  expect(loadedBodies).toBe(1);
  expect(requests).toHaveLength(0);
  correction = true;
  await openSettings(page, 'connections');
  await sheet.getByRole('button',{name:/^Import reader/}).click();
  await sheet.getByLabel('Read emails, descriptions and images with').selectOption('personal-anthropic');
  await sheet.getByLabel('Anthropic API key').fill('fictional-test-key');
  await button(sheet,'Use this reader').click();
  await sheet.getByRole('button',{name:/^Gmail inbox/}).click();
  await sheet.getByRole('button',{name:/^Review emails/}).click();
  await sheet.getByRole('button',{name:/Concert venue/}).click();
  await button(sheet,'Update an existing event').click();
  const select = sheet.getByLabel('Existing event');
  const target = await select.locator('option').filter({hasText:subject}).getAttribute('value');
  await select.selectOption(target);
  await expect(sheet).toContainText('Maple Hall → Juniper Hall');
  await button(sheet,'Apply to this event').click();
  await expect(sheet.getByRole('heading',{name:subject,exact:true})).toBeVisible();
  await expect(sheet).toContainText(updatedVenue);
  expect(requests).toHaveLength(1);
  expect(requests[0].mailSender).toBe(clubSender);
  expect(requests[0].notice).toContain('Subject: Concert venue');
  expect(requests[0].notice).toContain(correctionBody);
  expect(await storedRecords(page)).not.toContain('notices@club.example');
  await openSettings(page, 'connections');
  await sheet.getByRole('button', { name: /^Gmail inbox/ }).click();
  await sheet.getByRole('button',{name:/^Forward from another inbox/}).click();
  await expect(field).toHaveValue(address);
  await button(sheet,'Back').click();
  await button(sheet, 'Disconnect Gmail').click();
  await expect(sheet.getByRole('heading', {name:'Disconnect Gmail on this device?'})).toBeVisible();
  await expect(sheet).toContainText(address);
  await button(sheet, 'Disconnect Gmail').click();
  await expect(button(sheet, 'Connect family Gmail')).toBeVisible();
  await expect(button(sheet, 'Copy address')).toHaveCount(0);
  expect(await storedRecords(page)).not.toMatch(/Fictional confidential footer|fictional-token/);
});

test('independent encrypted households import the same source ID and compare only against their own calendar', async ({page,browser}) => {
  const second = await browser.newContext({...devices['Pixel 7'],baseURL:origin});
  try {
    const other = await second.newPage();
    const board = title => ({name:'schedule.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
      format:'family-team-sheet',version:1,records:{events:{first:{title,start:'2031-02-04T13:45'}}}
    }))});
    for (const [tab,family,title] of [[page,'Birch fixture','Choir recital'],[other,'Willow fixture','Practice cup']]) {
      await newFamily(tab,family,true);
      const sheet = dialog(tab);
      await expect(sheet.getByRole('heading',{name:'Save your recovery link'})).toBeVisible();
      await button(sheet,'Close').click();
      await tab.getByRole('button',{name:/^Import your schedule/}).click();
      await sheet.locator('input[type=file]').setInputFiles(board(title));
      await button(sheet,'Preview import').click();
      await button(sheet,'Import').click();
      await button(sheet,'Done').click();
      await openSettings(tab, 'files');
      await sheet.getByRole('button',{name:/^Compare schedules/}).click();
      await sheet.locator('input[type=file]').setInputFiles(board('Choir recital'));
      await button(sheet,'Compare schedules').click();
      await expect(sheet).toContainText(family);
      if (tab === page) await expect(sheet).toContainText('1 identical');
      else {
        await expect(sheet).toContainText('Export · Choir recital');
        await expect(sheet).toContainText('Samdag · Practice cup');
      }
    }
    await expect(dialog(page)).not.toContainText('Practice cup');
  } finally { await second.close(); }
});

test('fresh setup from an empty browser to the first shared event on a second phone', async ({page,browser}) => {
  const started = performance.now(), elapsed = () => Math.round(performance.now()-started);
  await newFamily(page,'Sample Morning Household',true);
  await expect(dialog(page).getByRole('heading',{name:'Save your recovery link'})).toBeVisible();
  const createdMs = elapsed();
  await button(dialog(page),'Close').click();
  await addEvent(page,'Breakfast rehearsal');
  const firstEventMs = elapsed();
  await button(dialog(page),'Close').click();
  const settings = await accessSettings(page);
  await settings.getByRole('button',{name:/^Create editor link/}).click();
  const link = await settings.getByRole('textbox',{name:'Private link',exact:true}).inputValue();
  const second = await browser.newContext({...devices['Pixel 7']});
  try {
    const other = await second.newPage(); await other.goto(link);
    await expect(other.locator('#content')).toContainText('Breakfast rehearsal');
    const secondPhoneMs = elapsed();
    // Consent and Gmail are simulated. The household, phone setup and writer grant use the real app and emulators.
    await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({contentType:'text/javascript',
      body:"window.google={accounts:{oauth2:{hasGrantedAllScopes:()=>true,initTokenClient:({callback})=>({requestAccessToken:()=>callback({access_token:'test',expires_in:3600})})}}};"}));
    await page.route('https://gmail.googleapis.com/gmail/v1/users/me/profile?**', route => route.fulfill({json:{emailAddress:'fixture.parent@gmail.com'}}));
    await page.evaluate(() => { Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text => { window.fixtureCopy=text; }}}); });
    await openSettings(page, 'connections');
    await dialog(page).getByRole('button',{name:/^Gmail inbox/}).click();
    await button(dialog(page),'Connect family Gmail').click();
    await page.context().route('https://script.google.com/**',route=>route.fulfill({body:'Fictional Google approval'}));
    await dialog(page).getByRole('button',{name:/^Forward from another inbox/}).click();
    const [approval] = await Promise.all([page.waitForEvent('popup'), button(dialog(page),'Turn on automatic sync').click()]);
    await approval.waitForURL(/script\.google\.com/);
    const url = new URL(approval.url());
    expect(url.searchParams.get('family')).toMatch(/^[a-f0-9]{32}$/);
    expect(url.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
    expect(url.href).not.toContain('gmail.com');
    await approval.close();
    await expect(dialog(page)).toContainText('Waiting for Google approval');
    await button(dialog(page),'Cancel setup').click();
    await expect(button(dialog(page),'Turn on automatic sync')).toBeVisible();
    console.info('Fresh setup timings (automated, elapsed ms)',JSON.stringify({createdMs,firstEventMs,secondPhoneMs,approvalOpenedMs:elapsed()}));
  } finally { await second.close(); }
});

test('an on-device family catches up visible Gmail forwards, pauses offline and reconnects without a hosted calendar', async ({page,context}) => {
  const inbox = 'device.fixture@gmail.com', cloud = [], full = [];
  let address, searches = 0, selections = 0, serverError = false, readDenied = false, delivered, subject, forwardedBody, onlyApplied = false;
  page.on('request',req=>{
    if (/firestore\.googleapis|identitytoolkit\.googleapis|script\.google\.com|:(18089|19089)\//.test(req.url())) cloud.push(req.url());
  });
  await page.route('https://accounts.google.com/gsi/client',route=>route.fulfill({contentType:'text/javascript',
    body:`window.google={accounts:{oauth2:{hasGrantedAllScopes:()=>true,initTokenClient:({callback,error_callback})=>({
      requestAccessToken:({prompt})=>{
        window.chooserPrompt=prompt;
        if(window.blockChooser) error_callback({type:'popup_failed_to_open'});
        else callback({access_token:'foreground-fixture',expires_in:3600});
      }
    })}}};`}));
  await page.route('https://gmail.googleapis.com/**',async route=>{
    const url = new URL(route.request().url()), path = url.pathname;
    if(path.endsWith('/profile')) { selections++; return route.fulfill({json:{emailAddress:inbox}}); }
    if(path.endsWith('/labels')) return route.fulfill({json:{labels:[]}});
    if(path.endsWith('/messages')) {
      searches++;
      if(readDenied) return route.fulfill({status:403,json:{error:{errors:[{reason:'insufficientPermissions'}]}}});
      if(serverError) return route.fulfill({status:503,body:''});
      if (!delivered) return route.fulfill({status:204});
      if (onlyApplied) return route.fulfill({json:{messages:[{id:'one'}]}});
      const ids = ['one','repeat','member','guest','unclear','private'];
      if (url.searchParams.get('q').includes('from:office@school.example')) ids.push('direct');
      return route.fulfill({json:{messages:ids.map(id => ({id}))}});
    }
    const id=path.split('/').pop();
    if(url.searchParams.get('format')==='full') full.push(id);
    const self = ['one','repeat','private'].includes(id);
    const direct = id === 'direct';
    const name = self ? subject : direct ? 'Piano lesson' : 'School concert';
    const message = self ? forwardedBody : direct ? 'Piano lesson for Mira on 16 December 2026 from 15:00 to 16:00 at School Hall.' : id === 'unclear' ? 'School concert on 14 or 15 December 2026 at 15:00.' :
      'School concert for Mira on 15 December 2026 from 15:00 to 16:00 at Maple Hall.';
    const sender = self ? inbox : direct ? 'office@school.example' : id === 'guest' ? 'visitor@example.org' : 'robin@example.org';
    return route.fulfill({json:{id,internalDate:String(delivered),labelIds:[self ? 'SENT' : 'INBOX'],payload:{mimeType:'text/plain',
      headers:[{name:'To',value:id==='private'||direct?inbox:address},{name:'From',value:sender},{name:'Subject',value:direct ? name : 'Fwd: ' + name},
        {name:'Authentication-Results',value:'mx.google.com; dmarc=pass (p=NONE) header.from=' + sender.split('@')[1]}],
      body:{data:Buffer.from(message).toString('base64url')}}}});
  });
  const base = Date.now();
  await page.clock.install({time:new Date(base)});
  await newFamily(page,'Practice family',false,'Mira');
  const sheet = dialog(page);
  await openSettings(page, 'family'); await sheet.getByRole('button',{name:/^Family members/}).click();
  await sheet.getByRole('button',{name:/^Robin Fixture/}).click();
  await sheet.getByLabel('Forwarding email (optional)').fill('Robin@Example.org');
  await button(sheet,'Save changes').click();
  await openSettings(page, 'connections'); await sheet.getByRole('button',{name:/^Gmail inbox/}).click();
  const guideLink = sheet.getByRole('link',{name:'Try your first family email'});
  const [guide] = await Promise.all([page.waitForEvent('popup'), guideLink.click()]);
  await expect(guide.getByRole('heading',{name:'Try your first family email'})).toBeVisible();
  subject = await guide.locator('#sample-subject').innerText();
  const sample = await guide.locator('#sample-message').innerText();
  forwardedBody = ['---------- Forwarded message ---------', 'From: Swim School <swim@example.org>',
    'Date: Sat, 5 Dec 2026 at 08:00', 'Subject: ' + subject, 'To: ' + inbox, '', sample].join('\n');
  await guide.close();
  await sheet.getByText('Use an existing forwarding address',{exact:true}).click();
  await sheet.getByLabel('Existing Gmail tag (optional)').fill('+board');
  await button(sheet,'Connect family Gmail').click();
  await sheet.getByRole('button',{name:/^Forward from another inbox/}).click();
  address=await sheet.getByLabel('Household forwarding address').inputValue();
  await button(sheet,'Back').click();
  expect(address).toBe('device.fixture+board@gmail.com');
  await sheet.getByLabel('Club or school email address').fill('office@school.example');
  await button(sheet,'Add sender').click();
  await expect(button(sheet,'Remove office@school.example')).toBeVisible();
  await button(sheet,'Turn on checks').click();
  await expect(button(sheet,'Turn off checks')).toBeVisible();
  await expect(button(sheet,'Check now')).toBeEnabled();
  await page.clock.setSystemTime(new Date(base+30000));
  await button(sheet,'Check now').click();
  await expect(sheet.getByText(/No new approved notices/)).toBeVisible();
  await sheet.getByRole('button',{name:/^Review emails/}).click();
  await expect(sheet.getByText('No matching emails to review')).toBeVisible();
  await expect(sheet).toContainText(address);
  const search = new URL(await sheet.getByRole('link',{name:'Find notices in Gmail'}).getAttribute('href', {timeout:3000}));
  expect(search.origin).toBe('https://mail.google.com');
  expect(search.searchParams.get('authuser')).toBe(inbox);
  expect(decodeURIComponent(search.hash)).toBe('#search/in:anywhere {to:' + address + ' cc:' + address + ' deliveredto:' + address + ' from:office@school.example}');
  const visibility = hidden => page.evaluate(hidden=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,value:hidden?'hidden':'visible'});
    Object.defineProperty(document,'hidden',{configurable:true,value:hidden});
    document.dispatchEvent(new Event('visibilitychange'));
  },hidden);
  const baseline = searches;
  delivered = base + 60000;
  await page.clock.setSystemTime(new Date(base+70000));
  await visibility(true); await context.setOffline(true); await context.setOffline(false);
  expect(searches).toBe(baseline);
  await visibility(false);
  await expect.poll(()=>full).toEqual(['one','repeat','member','unclear','direct']);
  const imported = sheet.getByRole('button',{name:/Swimming practice.*Added to schedule/i});
  await expect(imported).toBeVisible();
  await expect(sheet.getByRole('button',{name:/Swimming practice.*Already on the schedule/i})).toBeVisible();
  await expect(sheet.locator('[data-action="review-forwarded-mail"][data-id="guest"]')).toBeVisible();
  await imported.click();
  await expect(sheet.getByRole('heading',{name:'Swimming practice',exact:true})).toBeVisible();
  await button(sheet,'Back').click();
  await button(sheet,'Back').click();
  await expect(sheet.getByText(/^Last checked/)).toBeVisible();
  expect(cloud).toEqual([]);
  const raw = await storedRecords(page);
  expect(raw).not.toContain('foreground-fixture'); expect(raw).not.toContain('swim@example.org');
  expect(raw).not.toContain('office@school.example');
  const beforeTimer=searches;
  await page.clock.fastForward(300001);
  await expect.poll(()=>searches).toBeGreaterThan(beforeTimer);
  await expect(button(sheet,'Check now')).toBeEnabled();
  await context.setOffline(true); await expect(sheet.getByText('Waiting for internet')).toBeVisible();
  await page.clock.fastForward(300001);
  serverError=true;
  await context.setOffline(false); await expect(sheet.getByText(/Gmail is temporarily unavailable/)).toBeVisible();
  serverError=false; await button(sheet,'Check now').click(); await expect(sheet.getByText(/^Last checked/)).toBeVisible();
  await button(dialog(page),'Close').click();
  await button(page,'Calendar').click(); await page.getByLabel('Go to date').fill('2026-12-12');
  const practice = page.locator('.planner-agenda').getByRole('button',{name:/Swimming practice.*Mira.*Central Pool/});
  await expect(practice).toHaveCount(1);
  await practice.click();
  await expect(sheet.getByRole('heading',{name:'Swimming practice'})).toBeVisible();
  await expect(sheet).toContainText('10:00');
  await expect(sheet).toContainText('11:00');
  await button(sheet,'Close').click();
  await page.getByLabel('Go to date').fill('2026-12-15');
  const concert = page.locator('.planner-agenda').getByRole('button',{name:/School concert.*Mira.*Maple Hall/});
  await expect(concert).toHaveCount(1);
  await page.getByLabel('Go to date').fill('2026-12-16');
  await expect(page.locator('.planner-agenda').getByRole('button',{name:/Piano lesson.*Mira.*School Hall/})).toHaveCount(1);
  await page.getByLabel('Go to date').fill('2026-12-14');
  await expect(page.locator('.planner-agenda').getByRole('button',{name:/School concert/})).toHaveCount(0);
  await openSettings(page, 'connections'); await sheet.getByRole('button',{name:/^Gmail inbox/}).click();
  await sheet.getByRole('button',{name:/^Review emails/}).click();
  await expect(sheet.locator('[data-action="review-forwarded-mail"][data-id="guest"]')).toBeVisible();
  await expect(sheet.locator('[data-action="review-forwarded-mail"][data-id="one"]')).toHaveCount(0);
  onlyApplied = true;
  await button(sheet,'Refresh').click();
  await expect(imported).toBeVisible();
  await expect(sheet.getByText('No matching emails to review')).toHaveCount(0);
  onlyApplied = false;
  await button(sheet,'Close').click();
  await openSettings(page, 'files'); await sheet.locator('[data-action="review-schedule-reset"]').click();
  await button(sheet,'Reset schedule').click();
  await expect(sheet).not.toBeVisible();
  await openSettings(page, 'connections'); await sheet.getByRole('button',{name:/^Gmail inbox/}).click();
  await sheet.getByRole('button',{name:/^Forward from another inbox/}).click();
  await expect(sheet.getByLabel('Household forwarding address')).toHaveValue(address);
  await button(sheet,'Back').click();
  const readsBeforeResetCheck = full.length;
  await page.clock.setSystemTime(new Date(base+900000));
  await button(sheet,'Check now').click();
  await expect(sheet.getByText(/No new approved notices/)).toBeVisible();
  expect(full.length).toBe(readsBeforeResetCheck);
  await sheet.getByRole('button',{name:/^Review emails/}).click();
  const previous = sheet.locator('[data-action="review-forwarded-mail"][data-id="one"]');
  await previous.click();
  await expect(sheet).toContainText('Swimming practice');
  await page.reload(); await expect(page.getByText(/Gmail checks are paused/)).toBeVisible();
  expect(selections).toBe(1);
  await page.evaluate(() => { window.blockChooser = true; });
  await button(page,'Reconnect Gmail').click();
  await expect(page.locator('.gmail-connection-banner')).toContainText('Allow pop-ups for Samdag');
  expect(await page.evaluate(() => window.chooserPrompt)).toBe('');
  await visibility(true); await visibility(false);
  await expect(page.locator('.gmail-connection-banner')).toContainText('Allow pop-ups for Samdag');
  expect(selections).toBe(1);
  await openSettings(page, 'connections'); await sheet.getByRole('button',{name:/^Gmail inbox/}).click();
  await expect(sheet.getByRole('status').filter({hasText:'Allow pop-ups'})).toBeVisible();
  await button(sheet,'Close').click();
  readDenied = true;
  await page.clock.setSystemTime(new Date(base+960000));
  await page.evaluate(() => { window.blockChooser = false; });
  await button(page,'Reconnect Gmail').click();
  await expect(page.locator('.gmail-connection-banner')).toContainText('allow read access');
  readDenied = false;
  await button(page,'Reconnect Gmail').click();
  await expect(page.locator('.gmail-connection-banner')).toHaveCount(0);
  expect(await page.evaluate(() => window.chooserPrompt)).toBe('consent');
  await openSettings(page, 'connections'); await sheet.getByRole('button',{name:/^Gmail inbox/}).click();
  await expect(sheet.getByText(/^Last checked/)).toBeVisible();
  await expect(button(sheet,'Turn off checks')).toBeVisible(); expect(selections).toBe(3);
  const checkedBeforeResume = searches;
  await visibility(true);
  await page.clock.fastForward(16000);
  await visibility(false);
  await expect.poll(() => searches).toBeGreaterThan(checkedBeforeResume);
  await page.clock.fastForward(16000);
  await expect(sheet.getByText(/^Last checked/)).toBeVisible();
  await expect(button(sheet,'Check now')).toBeEnabled();
  expect(selections).toBe(3);
  const remember = sheet.getByLabel('Remember Gmail on this device');
  await expect(remember).not.toBeChecked();
  await remember.check();
  await expect(remember).toBeEnabled();
  const beforeRefresh = searches;
  await page.clock.setSystemTime(new Date(base+1040000));
  await page.reload();
  await expect.poll(() => searches).toBeGreaterThan(beforeRefresh);
  await expect(page.locator('.gmail-connection-banner')).toHaveCount(0);
  expect(selections).toBe(3);
  expect(await storedRecords(page)).not.toContain('foreground-fixture');
  await openSettings(page, 'connections'); await sheet.getByRole('button',{name:/^Gmail inbox/}).click();
  await expect(remember).toBeChecked();
  await page.clock.setSystemTime(new Date(base+4800000));
  await page.reload();
  await expect(button(page,'Reconnect Gmail')).toBeVisible();
  expect(selections).toBe(3);
  await button(page,'Reconnect Gmail').click();
  await openSettings(page, 'connections'); await sheet.getByRole('button',{name:/^Gmail inbox/}).click();
  await expect(button(sheet,'Check now')).toBeEnabled();
  await expect(remember).toBeChecked();
  expect(selections).toBe(4);
  expect(await page.evaluate(() => window.chooserPrompt)).toBe('');
  readDenied = true;
  await page.clock.setSystemTime(new Date(base+4860000));
  await button(sheet,'Check now').click();
  await expect(sheet.getByRole('status').filter({hasText:'allow read access'})).toBeVisible();
  const deniedSearches = searches;
  await page.reload();
  await expect(button(page,'Reconnect Gmail')).toBeVisible();
  expect(searches).toBe(deniedSearches);
  readDenied = false;
  await button(page,'Reconnect Gmail').click();
  await openSettings(page, 'connections'); await sheet.getByRole('button',{name:/^Gmail inbox/}).click();
  await expect(button(sheet,'Check now')).toBeEnabled();
  await remember.uncheck();
  await expect(remember).toBeEnabled();
  await page.reload();
  await expect(button(page,'Reconnect Gmail')).toBeVisible();
  await button(page,'Reconnect Gmail').click();
  await openSettings(page, 'connections'); await sheet.getByRole('button',{name:/^Gmail inbox/}).click();
  await expect(remember).not.toBeChecked();
  await expect(button(sheet,'Check now')).toBeEnabled();
  const senderRow = sheet.locator('.mail-sender-row').filter({hasText:'office@school.example'});
  const addressBox = await senderRow.locator('span').boundingBox();
  const removeBox = await button(senderRow,'Remove office@school.example').boundingBox();
  expect(removeBox.x).toBeGreaterThanOrEqual(addressBox.x + addressBox.width);
  expect(removeBox.height).toBeGreaterThanOrEqual(48);
  await button(sheet,'Remove office@school.example').click();
  await expect(button(sheet,'Remove office@school.example')).toHaveCount(0);
  await button(sheet,'Undo removal of office@school.example').click();
  await expect(button(sheet,'Remove office@school.example')).toBeVisible();
  await button(sheet,'Disconnect Gmail').click();
  await button(sheet,'Go back').click();
  await sheet.getByRole('button',{name:/^Forward from another inbox/}).click();
  await expect(sheet.getByLabel('Household forwarding address')).toHaveValue(address);
  await button(sheet,'Back').click();
  await button(sheet,'Turn off checks').click();
  await expect(button(sheet,'Turn on checks')).toBeVisible();
  const stopped=searches;
  await visibility(true); await visibility(false);
  expect(searches).toBe(stopped); expect(cloud).toEqual([]);
});
