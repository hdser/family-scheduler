import { randomUUID } from 'node:crypto';
import { devices, expect, test } from '@playwright/test';
import { button, dialog, fillInvitation, inviteCaregiver, openSettings, password, submitAccount, verifyEmail } from './connected-household.js';
import { authOrigin, host, origin, ports, projectId } from './spark-emulators.js';

async function signUp(page, email, invite) {
  await page.goto(invite || '/');
  await button(page, 'Continue with email').click();
  await submitAccount(page, email, 'create');
  await expect(page.getByRole('heading', { name: invite ? 'Join a household.' : 'Set up your household.' })).toBeVisible();
  await verifyEmail(email, authOrigin, projectId);
  if (invite) await button(page, 'I verified my email').click();
}

async function createHousehold(page, name) {
  const form = page.locator('form[data-form=household]');
  await form.getByLabel('Household name').fill(name);
  await form.locator('[name=children]').fill('Robin');
  await form.getByLabel('Time zone').fill('UTC');
  await button(form, 'Create household').click();
  await expect(page.locator('.household-name')).toHaveText(name);
}

test('a parent can read a whole forwarded email and cancel before saving in the free household', async ({ page }) => {
  await signUp(page, 'paste-' + randomUUID() + '@example.com');
  await createHousehold(page, 'Fictional mail family');
  await openSettings(page, 'connections');
  const sheet = dialog(page);
  await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'text/javascript', body: '/* fixture */' }));
  await sheet.getByRole('button', { name: /^Gmail inbox/ }).click();
  await expect(sheet.getByRole('heading', { name: 'Gmail inbox', exact: true })).toBeVisible();
  await expect(button(sheet, 'Connect family Gmail')).toBeVisible();
  await expect(button(sheet, 'Copy address')).toHaveCount(0);
  await button(sheet, 'Back').click();
  await sheet.getByRole('button', { name: /^Add from email/ }).click();
  await expect(sheet.getByRole('heading', { name: 'Add from email', exact: true })).toBeVisible();
  await expect(button(sheet, 'Paste')).toBeVisible();
  await sheet.getByRole('textbox', { name: 'Email message', exact: true }).fill([
    'From: The coach <coach@example.org>',
    'Date: 1 February 2031 at 09:00',
    'Subject: Basketball practice',
    '',
    'Hi parents,',
    'Basketball practice for Robin on 2031-02-04 from 16:00 to 18:00 at Maple Hall.',
    'Thanks, the coach',
  ].join('\n'));
  await expect(button(sheet, 'Paste')).toBeHidden();
  await button(sheet, 'Find events and to-dos').click();
  const item = sheet.locator('.email-item');
  await expect(item).toHaveCount(1);
  await expect(item.getByLabel('Date', { exact: true })).toHaveValue('2031-02-04');
  await expect(item.getByLabel('Start time', { exact: true })).toHaveValue('16:00');
  await expect(item.getByLabel('Place', { exact: true })).toHaveValue('Maple Hall');
  await expect(button(sheet, 'Add selected')).toBeVisible();
  await button(sheet, 'Close').click();
  await page.goto('/?calendar=day&date=2031-02-04');
  await expect(page.locator('.planner-agenda')).not.toContainText('Basketball practice');
});

test('an account household combines club senders and remembers their domain on this phone', async ({page}) => {
  const inbox = 'reader.fixture@gmail.com', domain = 'club.example', sender = 'office@post.club.example';
  let arrived = 0, approvals = 0;
  const bodyReads = [];
  await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({contentType:'text/javascript',
    body:"window.google={accounts:{oauth2:{hasGrantedAllScopes:()=>true,initTokenClient:({callback})=>({requestAccessToken:()=>callback({access_token:'fixture',expires_in:3600})})}}};"}));
  await page.route('https://gmail.googleapis.com/**', route => {
    const url = new URL(route.request().url());
    expect(route.request().method()).toBe('GET');
    if (url.pathname.endsWith('/profile')) {
      approvals++;
      return route.fulfill({json:{emailAddress:inbox}});
    }
    if (url.pathname.endsWith('/messages')) {
      const selected = url.searchParams.get('q').includes('from:' + domain);
      return route.fulfill({json:{messages:selected && arrived ? [{id:'original'},{id:'unrelated'}] : []}});
    }
    const id = url.pathname.split('/').pop();
    if (url.searchParams.get('format') === 'full') bodyReads.push(id);
    return route.fulfill({json:{id,internalDate:String(arrived),labelIds:['INBOX'],payload:{mimeType:'text/plain',
      headers:[{name:'To',value:inbox},{name:'From',value:id === 'original' ? sender : 'other@myclub.example'},
        {name:'Subject',value:'Basketball practice'},{name:'Authentication-Results',value:'mx.google.com; dmarc=pass header.from=' +
          (id === 'original' ? 'post.club.example' : 'myclub.example')}],
      body:{data:Buffer.from('Basketball practice for Robin on 17 December 2026 from 17:00 to 18:00 at Maple Hall.').toString('base64url')}}}});
  });
  await signUp(page,'club-reader-' + randomUUID() + '@example.com');
  await createHousehold(page,'Club mail household');
  const sheet = dialog(page);
  const openMail = async () => {
    await openSettings(page, 'connections');
    await sheet.getByRole('button',{name:/^Gmail inbox/}).click();
  };
  await openMail(); await button(sheet,'Connect family Gmail').click();
  const source = sheet.getByLabel('Club or school email address or domain');
  await source.fill(sender + '\ncoach@mail.club.example');
  await button(sheet,'Add sender').click();
  for (const address of [sender,'coach@mail.club.example']) {
    await expect(button(sheet,'Remove ' + address)).toBeVisible();
  }
  await button(sheet,'Use all senders from ' + domain).click();
  await expect(button(sheet,'Remove ' + sender)).toHaveCount(0);
  await page.reload(); await expect(page.locator('.household-name')).toHaveText('Club mail household');
  await openMail(); await expect(button(sheet,'Remove ' + domain)).toBeVisible();
  await button(sheet,'Turn on checks').click(); await expect(button(sheet,'Check now')).toBeEnabled();
  const remember = sheet.getByLabel('Remember Gmail on this device');
  await remember.check();
  await expect(remember).toBeEnabled();
  const beforeRefresh = approvals;
  await page.reload(); await expect(page.locator('.household-name')).toHaveText('Club mail household');
  await openMail(); await expect(remember).toBeChecked();
  await expect(button(sheet,'Check now')).toBeEnabled();
  expect(approvals).toBe(beforeRefresh);
  arrived = Date.now();
  await expect(async () => {
    await button(sheet,'Check now').click();
    await expect(sheet.getByText(/1 calendar item added/)).toBeVisible({timeout:1500});
  }).toPass({timeout:15000});
  await sheet.getByRole('button',{name:/^Review emails/}).click();
  await sheet.getByRole('button',{name:/Basketball practice.*Added to schedule/}).click();
  await expect(sheet.getByRole('heading',{name:'Basketball practice'})).toBeVisible();
  expect(bodyReads).toEqual(['original']);
  await button(sheet,'Close').click();
  await button(page,'Notifications').click();
  await expect(sheet.locator('.notification-entry').filter({hasText:'Gmail check'}).filter({hasText:'Added · Basketball practice'})).toContainText('Checked 1 email.');
  await openMail(); await button(sheet,'Remove ' + domain).click();
  await expect(button(sheet,'Remove ' + domain)).toHaveCount(0);
  await source.fill('@CLUB.EXAMPLE');
  await button(sheet,'Add sender').click();
  await button(sheet,'Remove ' + domain).click();
  await expect(button(sheet,'Remove ' + domain)).toHaveCount(0);
  await sheet.getByRole('button',{name:/^Review emails/}).click();
  await expect(sheet.getByText('No matching emails to review')).toBeVisible();
  await openMail(); await button(sheet,'Disconnect Gmail').click();
  await button(sheet,'Disconnect Gmail').click();
  await expect(button(sheet,'Connect family Gmail')).toBeVisible();
  await page.reload(); await expect(page.locator('.household-name')).toHaveText('Club mail household');
  await openMail(); await expect(button(sheet,'Connect family Gmail')).toBeVisible();
  expect(approvals).toBe(beforeRefresh);
});

test('the seven-day scan adds clear notices and reply deadlines automatically and only lists exceptions', async ({page}) => {
  const inbox = 'scan.fixture@gmail.com', bodies = [];
  let failReadingInvite = true, clearOnly = false, arrived = 0;
  const notices = {
    notice:['Basketball practice','Basketball practice for Robin on 17 December 2026 from 17:00 to 18:00 at Maple Hall.'],
    invite:['Volleyball training','Optional volleyball training for Robin on 19 December 2026 at 10:30–12:00 at North Hall.\nReply by 19 December at 10:30.'],
    news:['Club newsletter','Thank you to all volunteers for a wonderful season.'],
    newPractice:['Tennis practice','Tennis practice for Robin on 21 December 2026 from 16:00 to 17:00 at Rose Hall.'],
    dateOnly:['Extra träning','Extra träning den 19 december.'],
    change:['Practice moved','Practice moved to Friday at 18:00.'],
    guest:['Visitor notice','Unapproved invitation'],old:['Old notice','Outside the scan window'],
  };
  await page.route('https://accounts.google.com/gsi/client',route => route.fulfill({contentType:'text/javascript',
    body:"window.google={accounts:{oauth2:{hasGrantedAllScopes:()=>true,initTokenClient:({callback})=>({requestAccessToken:()=>callback({access_token:'fixture',expires_in:3600})})}}};"}));
  let address;
  await page.route('https://gmail.googleapis.com/**',route => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (path.endsWith('/profile')) return route.fulfill({json:{emailAddress:inbox}});
    if (path.endsWith('/labels')) return route.fulfill({json:{labels:[]}});
    if (path.endsWith('/messages')) {
      const q = url.searchParams.get('q');
      expect(q).toContain('from:club.example');
      address = q.match(/to:([^ ]+)/)[1];
      if (arrived) return route.fulfill({json:{messages:[{id:'newPractice'}]}});
      if (clearOnly) return route.fulfill({json:{messages:[{id:'notice'},{id:'invite'},{id:'news'}]}});
      if (url.searchParams.get('pageToken')) {
        return route.fulfill({json:{messages:[{id:'notice'},{id:'invite'},{id:'news'},{id:'change'},{id:'dateOnly'},{id:'guest'}]}});
      }
      return route.fulfill({json:{messages:[{id:'old'},{id:'notice'}],nextPageToken:'two'}});
    }
    const id = path.split('/').pop(), guest = id === 'guest';
    if (id === 'invite' && failReadingInvite) return route.fulfill({status:503,json:{error:{message:'unavailable'}}});
    if (url.searchParams.get('format') === 'full') bodies.push(id);
    return route.fulfill({json:{id,internalDate:String(id === 'newPractice' ? arrived : Date.now() - (id === 'old' ? 8 : 3)*86400000),labelIds:['INBOX'],
      payload:{mimeType:'text/plain',headers:[{name:'To',value:guest ? address : inbox},
        {name:'From',value:guest ? 'visitor@example.org' : 'coach@post.club.example'},
        {name:'Authentication-Results',value:'mx.google.com; dmarc=pass header.from=post.club.example'},
        {name:'Subject',value:notices[id][0]}],body:{data:Buffer.from(notices[id][1]).toString('base64url')}}}});
  });
  await page.goto('/');
  await button(page,'Create a private household').click();
  const sheet = dialog(page);
  await expect(sheet.getByRole('radio',{name:'On this device'})).toBeChecked();
  await sheet.getByLabel('Household name').fill('Week scan family');
  await sheet.getByLabel('Children’s names').fill('Robin');
  await button(sheet,'Create household').click();
  await expect(page.locator('.household-name')).toHaveText('Week scan family');
  const settings = async () => {
    await openSettings(page, 'connections');
    await sheet.getByRole('button',{name:/^Gmail inbox/}).click();
  };
  const scan = () => sheet.getByRole('button',{name:/^Scan last 7 days/}).click();
  await settings(); await button(sheet,'Connect family Gmail').click();
  await sheet.getByLabel('Club or school email address or domain').fill('club.example');
  await button(sheet,'Add sender').click();
  await scan();
  await expect(sheet.getByText(/^Scan incomplete/)).toBeVisible();
  await expect(sheet.getByRole('heading',{name:'Added 1 calendar item',exact:true})).toBeVisible();
  await expect(sheet.getByRole('listitem').filter({hasText:'Basketball practice'})).toBeVisible();
  failReadingInvite = false;
  await button(sheet,'Retry scan').click();
  await expect(sheet.getByRole('heading',{name:'Added 2 calendar items',exact:true})).toBeVisible();
  await expect(sheet).toContainText('6 emails checked · 1 item already on the schedule · 1 email with no schedule items');
  await expect(sheet.getByRole('heading',{name:'Needs review (3)'})).toBeVisible();
  await expect(sheet.locator('[data-action=review-forwarded-mail]')).toHaveCount(3);
  await expect(sheet.getByRole('button',{name:/^Extra träning/})).toBeVisible();
  await expect(sheet.getByRole('button',{name:/^Practice moved.*Choose which event to update/})).toBeVisible();
  await expect(sheet.getByRole('button',{name:/^Visitor notice.*Confirm this sender/})).toBeVisible();
  await expect(sheet).not.toContainText('Club newsletter');
  await expect(sheet).not.toContainText('Old notice');
  await button(sheet,'Back').click();
  await expect(button(sheet,'Turn on checks')).toBeVisible();
  await page.reload();
  await expect(page.locator('.household-name')).toHaveText('Week scan family');
  await settings(); await scan();
  await expect(sheet.getByRole('heading',{name:'No new calendar items added'})).toBeVisible();
  await expect(sheet).toContainText('3 items already on the schedule');
  await expect(sheet.locator('[data-action=review-forwarded-mail]')).toHaveCount(3);
  clearOnly = true;
  await button(sheet,'Back').click();
  await scan();
  await expect(sheet.getByText('No notices need review.')).toBeVisible();
  await expect(sheet.locator('[data-action=review-forwarded-mail]')).toHaveCount(0);
  await page.goto('/?calendar=day&date=2026-12-17');
  await expect(page.locator('.planner-agenda button').filter({hasText:'Basketball practice'})).toHaveCount(1);
  await page.goto('/?calendar=day&date=2026-12-19');
  await expect(page.locator('.planner-agenda button').filter({hasText:'Volleyball training'})).toHaveCount(1);
  await expect(page.locator('.planner-agenda button').filter({hasText:'Extra träning'})).toHaveCount(0);
  expect(bodies).not.toContain('guest');
  expect(bodies).not.toContain('old');
  await page.goto('/?notifications=1');
  const reports = sheet.locator('.notification-entry').filter({hasText:'Gmail · last 7 days'});
  const interrupted = reports.filter({hasText:'Scan interrupted.'});
  await expect(interrupted).toContainText('Added 1 calendar item.');
  await expect(interrupted).toContainText('Basketball practice');
  const finished = reports.filter({hasText:'Added 2 calendar items.'});
  await expect(finished).toContainText('Volleyball training');
  await expect(finished).toContainText('1 item already on the schedule.');
  await expect(finished).toContainText('3 notices to review.');
  await expect(finished.getByRole('button',{name:'Review emails'})).toBeVisible();
  await expect(reports.first()).toContainText('3 items already on the schedule.');
  await sheet.getByRole('button',{name:/^Gmail checks/}).click();
  await button(sheet,'Turn on checks').click();
  await expect(button(sheet,'Check now')).toBeEnabled();
  arrived = Date.now();
  await expect.poll(() => Math.floor(Date.now()/1000)*1000).toBeGreaterThan(arrived);
  await button(sheet,'Check now').click();
  await expect(sheet.getByText(/1 calendar item added/)).toBeVisible();
  await button(sheet,'Back').click();
  const recent = sheet.locator('.notification-entry').filter({hasText:'Gmail check'}).filter({hasText:'Tennis practice'});
  await expect(recent).toContainText('Added 1 calendar item.');
});

async function changeVenue(page, place) {
  const sheet = dialog(page);
  await sheet.locator('button[data-action=edit][data-value=events]').click();
  await sheet.getByLabel('Place', { exact: true }).fill(place);
  await button(sheet, 'Save changes').click();
  await expect(sheet).toContainText(place);
}

async function googleChooserReady(chooser) {
  await expect(chooser).toHaveURL(url => url.origin === authOrigin && url.searchParams.get('providerId') === 'google.com');
  await chooser.waitForLoadState('domcontentloaded');
}

async function addGoogleIdentity(chooser, email) {
  await googleChooserReady(chooser);
  await chooser.getByRole('button', { name: 'Add new account' }).click();
  await chooser.locator('#email-input').fill(email);
  await chooser.locator('#sign-in').click();
}

test('Google on a phone returns to the invitation and reopens the exact event on a later sign-in', async ({ page }) => {
  const run = randomUUID();
  const home = 'Shared home ' + run.slice(0, 6);
  const guest = 'invited-' + run + '@example.com';
  await signUp(page, 'owner-' + run + '@example.com');
  await createHousehold(page, home);
  await page.locator('#content button[data-action=add]').click();
  const sheet = dialog(page);
  await button(sheet, 'Enter details').click();
  await sheet.getByLabel('Event name').fill('Family picnic');
  await button(sheet, 'Add event').click();
  await expect(sheet.getByRole('heading', { name: 'Family picnic' })).toBeVisible();
  await expect(page).toHaveURL(/[?&]event=/);
  const eventLink = page.url();
  const invite = await inviteCaregiver(page, guest);
  await openSettings(page, 'family');
  await sheet.locator('[data-action=signout]').click();
  await expect(button(page, 'Continue with email')).toBeVisible();

  const google = button(page, 'Continue with Google');
  await page.goto(invite);
  await google.click();
  await googleChooserReady(page);
  expect(new URL(page.url()).searchParams.get('redirectUrl')).toBe(invite);
  await page.goBack();
  await expect(page).toHaveURL(invite);
  await expect(google).toBeVisible();
  await expect(button(page, 'Continue with email')).toBeVisible();

  await button(page, 'Continue with email').click();
  await button(sheet, 'Continue with Google').click();
  await addGoogleIdentity(page, guest);
  await expect(page).toHaveURL(invite);
  await expect(page.locator('main')).toContainText(guest);
  await button(page, 'Accept invitation').click();
  await expect(page.locator('.household-name')).toHaveText(home);
  await openSettings(page, 'family');
  await sheet.locator('[data-action=signout]').click();
  await expect(google).toBeVisible();
  await page.goto(eventLink);
  await google.click();
  await googleChooserReady(page);
  await page.getByText(guest, { exact: true }).click();
  await expect(page).toHaveURL(eventLink);
  await expect(sheet.getByRole('heading', { name: 'Family picnic' })).toBeVisible();
  await expect(page.locator('.household-name')).toHaveText(home);
});

test('Google on desktop opens the household of an existing verified email user', async ({ browser }) => {
  const context = await browser.newContext({ ...devices['Desktop Chrome'], baseURL: origin });
  try {
    const page = await context.newPage();
    const run = randomUUID(), email = 'phone-test-' + run + '@gmail.com';
    const home = 'Family ' + run.slice(0, 6);
    const signup = page.waitForResponse(r => r.url().startsWith(authOrigin) && r.url().includes('accounts:signUp?'));
    await signUp(page, email);
    const { localId } = await (await signup).json();
    expect(localId).toBeTruthy();
    await createHousehold(page, home);
    await page.locator('.household-name').click();
    await dialog(page).locator('[data-action=settings-group][data-id=family]').click();
    await dialog(page).locator('[data-action=signout]').click();
    await button(page, 'Continue with email').click();
    const google = button(dialog(page), 'Continue with Google');
    const [chooser] = await Promise.all([page.waitForEvent('popup'), google.click()]);
    const signin = page.waitForResponse(r => r.url().startsWith(authOrigin) && r.url().includes('accounts:signInWithIdp?'));
    await addGoogleIdentity(chooser, email);
    expect((await (await signin).json()).localId).toBe(localId);
    await expect(page.locator('.household-name')).toHaveText(home);
    await expect(dialog(page)).not.toBeVisible();
    await page.reload();
    await expect(page.locator('.household-name')).toHaveText(home);
  } finally {
    await context.close();
  }
});

test('a Google account requiring a link cannot enter the existing household without its password', async ({ page }) => {
  const run = randomUUID(), email = 'caregiver-' + run + '@example.com';
  const home = 'Birch family ' + run.slice(0, 6);
  await signUp(page, email);
  await createHousehold(page, home);
  await openSettings(page, 'family');
  await dialog(page).locator('[data-action=signout]').click();

  // The Auth emulator's Google chooser always marks its fictional email verified.
  // Exercise an identity for which Firebase requires proof of the existing account.
  await page.route(url => url.origin === authOrigin && url.pathname.endsWith('/accounts:signInWithIdp'), async route => {
    const body = route.request().postDataJSON();
    if (body.idToken) return route.continue();
    const requestUri = new URL(body.requestUri);
    const claims = JSON.parse(requestUri.searchParams.get('id_token'));
    claims.email_verified = false;
    requestUri.searchParams.set('id_token', JSON.stringify(claims));
    await route.continue({ postData: JSON.stringify({ ...body, requestUri: requestUri.href }) });
  });
  await button(page, 'Continue with Google').click();
  await addGoogleIdentity(page, email);
  const linkForm = page.locator('form[data-form=connect-google]');
  await expect(linkForm.getByLabel('Email')).toHaveValue(email);
  await linkForm.locator('[name=password]').fill('fictional-wrong-password');
  const rejected = page.waitForResponse(r => r.url().startsWith(authOrigin) && r.url().includes('accounts:signInWithPassword?'));
  await button(linkForm, 'Connect Google').click();
  expect((await rejected).status()).toBe(400);
  await expect(linkForm).toBeVisible();
  await expect(page.locator('.household-name')).toHaveCount(0);
  await linkForm.locator('[name=password]').fill(password);
  await button(linkForm, 'Connect Google').click();
  await expect(page.getByRole('status')).toContainText('Google is connected.');
  await expect(page.locator('.household-name')).toHaveText(home);
  await page.reload();
  await expect(page.locator('.household-name')).toHaveText(home);
  await openSettings(page, 'family');
  await dialog(page).locator('[data-action=signout]').click();
  await button(page, 'Continue with Google').click();
  await googleChooserReady(page);
  await page.getByText(email, { exact: true }).click();
  await expect(page.locator('.household-name')).toHaveText(home);
  await expect(linkForm).toHaveCount(0);
});

test('two signed-in phones share an event and resolve offline edits on the free plan', async ({ context, browser, page }) => {
  const phone = await browser.newContext({ ...devices['Pixel 7'], baseURL: origin });
  const other = await phone.newPage();
  const apiRequests = [];
  for (const ctx of [context, phone]) {
    ctx.on('request', request => {
      if (new URL(request.url()).pathname.startsWith('/api/')) apiRequests.push(request.url());
    });
  }
  const run = randomUUID();
  const name = 'Shared family ' + run.slice(0, 6);
  const guestEmail = 'guest-' + run + '@example.com';
  const title = 'Autumn Cup ' + run.slice(0, 6);
  try {
    await signUp(page, 'owner-' + run + '@example.com');
    await createHousehold(page, name);
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    await page.locator('main').getByRole('button', { name: /Invite an adult/ }).click();
    const displayedLink = await fillInvitation(page, guestEmail);
    await button(dialog(page), 'Copy').click();
    await expect(page.getByRole('status')).toContainText('Copied.');
    const copiedLink = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiedLink).toBe(displayedLink);
    await signUp(other, guestEmail, copiedLink);
    await button(other, 'Accept invitation').click();
    await expect(other.locator('.household-name')).toHaveText(name);

    await button(dialog(page), 'Close').click();
    await page.locator('#content button[data-action=add]').click();
    const first = dialog(page), second = dialog(other);
    await button(first, 'Describe an event').click();
    await first.getByLabel('What’s happening?').fill('Today there is a party for Robin from 5pm to 8pm in North Arena');
    await button(first, 'Fill in details').click();
    await expect(first.getByLabel('Robin', { exact: true })).toBeChecked();
    await expect(first.getByLabel('Start time')).toHaveValue('17:00');
    await expect(first.getByLabel('End time')).toHaveValue('20:00');
    await first.getByLabel('Event name').fill(title);
    await button(first, 'Add event').click();
    await expect(first.getByRole('heading', { name: title })).toBeVisible();
    await expect(page).toHaveURL(/[?&]event=/);
    const eventLink = page.url();
    const initial = new URL(eventLink);
    expect(initial.searchParams.get('household')).toBeTruthy();
    await expect(other.locator('main')).toContainText(title);
    await other.goto(eventLink);
    await expect(second.getByRole('heading', { name: title })).toBeVisible();

    // Saving a form opened before the other parent's RSVP must preserve both edits.
    await second.locator('button[data-action=edit][data-value=events]').click();
    await second.getByLabel('Place', { exact: true }).fill('West Arena');
    await button(first, 'Going').click();
    await button(second, 'Save changes').click();
    await expect(first).toContainText('West Arena');
    await expect(button(first, 'Going')).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(first).toContainText('West Arena');
    await expect(button(first, 'Going')).toHaveAttribute('aria-pressed', 'true');

    await openSettings(other, 'device');
    await second.locator('[data-action=devices]').click();
    await button(second, 'Trust this device').click();
    await expect(button(second, 'Remove saved household data')).toBeVisible();
    await other.goto(eventLink);
    await expect(second).toContainText('West Arena');
    await other.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller)
        await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    });
    await phone.setOffline(true);
    await other.reload();
    await expect(second).toContainText('West Arena');
    await button(second, 'Maybe').click();
    await changeVenue(other, 'East Arena');
    await changeVenue(page, 'South Arena');
    await page.reload();
    await expect(first).toContainText('South Arena');
    await phone.setOffline(false);
    await expect(button(first, 'Maybe')).toHaveAttribute('aria-pressed', 'true', { timeout: 25_000 });
    await openSettings(other);
    await second.locator('[data-action=conflicts]').click();
    await expect(second.locator('.conflict-fields')).toContainText('East Arena');
    await expect(second.locator('.conflict-fields')).toContainText('South Arena');
    await button(second, 'Apply my edit').click();
    await expect(first).toContainText('East Arena');
    await page.reload();
    await expect(first).toContainText('East Arena');
    await expect(button(first, 'Maybe')).toHaveAttribute('aria-pressed', 'true');

    await openSettings(page, 'family');
    await first.locator('[data-action=people]').click();
    await button(first, 'Manage').click();
    await button(first, 'Set read-only access').click();
    await button(first, 'Change access').click();
    await expect(page.getByRole('status')).toContainText('Household access updated');
    await other.goto('/?household=' + initial.searchParams.get('household') + '&calendar=day');
    await expect(button(other, 'Calendar settings')).toBeVisible();
    await expect(button(other, 'Add to the schedule')).toHaveCount(0);
    await expect(other.locator('main')).toContainText(title);

    await openSettings(other, 'family');
    await second.locator('[data-action=signout]').click();
    await expect(button(other, 'Continue with email')).toBeVisible();
    await other.goto(eventLink);
    await button(other, 'Continue with email').click();
    await submitAccount(other, guestEmail, 'signin');
    await expect(second.getByRole('heading', { name: title })).toBeVisible();
    await expect(second).toContainText('East Arena');
    await openSettings(other, 'family');
    await second.locator('[data-action=signout]').click();
    await expect(button(other, 'Continue with email')).toBeVisible();
    await signUp(other, 'outside-' + run + '@example.com');
    const separateHome = 'Another family ' + run.slice(0, 6);
    await createHousehold(other, separateHome);
    await other.goto(eventLink);
    await expect(second).toContainText('does not have access');
    await expect(other.locator('.household-name')).toHaveText(separateHome);
    await expect(other.locator('body')).not.toContainText(title);
    expect(apiRequests).toEqual([]);
  } finally {
    await phone.close();
  }
});

const authEndpoint = authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:';
const firestoreDocuments = 'http://' + host + ':' + ports.firestore + '/v1/projects/' + projectId +
  '/databases/(default)/documents/';
const emulatorAdmin = { Authorization: 'Bearer owner' };

const savedHomes = (page) => page.evaluate(() => new Promise((resolve, reject) => {
  const request = indexedDB.open('team-sheet-device-v1');
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    const db = request.result;
    const read = db.transaction('records').objectStore('records').getAll();
    read.onsuccess = () => { db.close(); resolve(read.result.flatMap(row => row?.household?.name || [])); };
    read.onerror = () => { db.close(); reject(read.error); };
  };
}));

async function expectAccountGone(page, request, token) {
  await expect(button(page, 'Continue with Google')).toBeVisible();
  await page.reload();
  await expect(button(page, 'Continue with Google')).toBeVisible();
  await expect(page.locator('.household-name')).toHaveCount(0);
  const oldAccount = await request.post(authEndpoint + 'lookup?key=demo', { data: { idToken: token } });
  expect(oldAccount.status()).toBe(400);
  expect((await oldAccount.json()).error.message).toMatch(/USER_NOT_FOUND|INVALID_ID_TOKEN/);
}

test('deleting a sole-owner Google account removes its family and signs the phone out', async ({ page, request }) => {
  const email = 'family-owner-' + randomUUID() + '@example.com';
  await page.goto('/');
  await button(page, 'Continue with Google').click();
  const response = page.waitForResponse(r => r.url().startsWith(authOrigin) && r.url().includes('accounts:signInWithIdp?'));
  await addGoogleIdentity(page, email);
  const account = await (await response).json();
  expect(account.localId).toBeTruthy();
  await createHousehold(page, 'Fictional deletion family');
  let hid;
  await expect.poll(async () => {
    const profile = await request.get(firestoreDocuments + 'users/' + account.localId, { headers: emulatorAdmin });
    hid = (await profile.json()).fields?.householdId?.stringValue;
    return hid;
  }).toBeTruthy();
  const homeUrl = firestoreDocuments + 'households/' + hid;
  await openSettings(page, 'device');
  const sheet = dialog(page);
  await sheet.locator('[data-action=devices]').click();
  await button(sheet, 'Trust this device').click();
  await expect.poll(() => savedHomes(page)).toEqual(['Fictional deletion family']);
  await openSettings(page, 'family');
  await sheet.locator('[data-action=account]').click();
  await button(sheet, 'Delete my account').click();
  await button(sheet, 'Cancel').click();
  await expect(button(sheet, 'Delete my account')).toBeVisible();
  expect((await request.get(homeUrl, { headers: emulatorAdmin })).status()).toBe(200);
  await button(sheet, 'Delete my account').click();
  await button(sheet, 'Delete account').click();
  await expectAccountGone(page, request, account.idToken);
  await expect.poll(() => savedHomes(page)).toEqual([]);
  const erased = await (await request.get(homeUrl, { headers: emulatorAdmin })).json();
  expect(Object.keys(erased.fields)).toEqual(['deletedAt']);
  for (const url of [homeUrl + '/members/' + account.localId, firestoreDocuments + 'users/' + account.localId]) {
    expect((await request.get(url, { headers: emulatorAdmin })).status()).toBe(404);
  }
  expect((await (await request.get(homeUrl + '/people', { headers: emulatorAdmin })).json()).documents || []).toEqual([]);
  // A later, explicit Google sign-in starts a fresh account.
  await button(page, 'Continue with Google').click();
  await googleChooserReady(page);
  const nextSignin = page.waitForResponse(r => r.url().startsWith(authOrigin) && r.url().includes('accounts:signInWithIdp?'));
  // The Auth emulator builds its Google account list from existing Firebase users.
  await addGoogleIdentity(page, email);
  const fresh = await (await nextSignin).json();
  expect(fresh.localId).toBeTruthy();
  expect(fresh.localId).not.toBe(account.localId);
  await expect(page.getByRole('heading', { name: 'Set up your household.' })).toBeVisible();
  await expect(page.locator('.household-name')).toHaveCount(0);
});

test('a second trusted phone clears the deleted family and signs out when it reconnects', async ({ browser, page }) => {
  const second = await browser.newContext({ ...devices['Pixel 7'], baseURL: origin });
  const email = 'two-phones-' + randomUUID() + '@example.com';
  const name = 'Two trusted phones family';
  try {
    await signUp(page, email);
    await createHousehold(page, name);
    const other = await second.newPage();
    await other.goto('/');
    await button(other, 'Continue with email').click();
    await submitAccount(other, email, 'signin');
    await expect(other.locator('.household-name')).toHaveText(name);
    await openSettings(other, 'device');
    await dialog(other).locator('[data-action=devices]').click();
    await button(dialog(other), 'Trust this device').click();
    await expect.poll(() => savedHomes(other)).toEqual([name]);
    await second.setOffline(true);
    await openSettings(page, 'family');
    await dialog(page).locator('[data-action=account]').click();
    await button(dialog(page), 'Delete my account').click();
    await button(dialog(page), 'Delete account').click();
    await expect(button(page, 'Continue with Google')).toBeVisible();
    await second.setOffline(false);
    await expect(button(other, 'Continue with Google')).toBeVisible({ timeout: 25_000 });
    await expect.poll(() => savedHomes(other)).toEqual([]);
    await other.reload();
    await expect(button(other, 'Continue with Google')).toBeVisible();
    await expect(other.locator('.household-name')).toHaveCount(0);
  } finally {
    await second.close();
  }
});

test('a household-free adult can see their identity, switch sign-in and delete from setup', async ({ page, request }) => {
  const email = 'setup-' + randomUUID() + '@example.com';
  const signup = page.waitForResponse(r => r.url().startsWith(authOrigin) && r.url().includes('accounts:signUp?'));
  await signUp(page, email);
  const account = await (await signup).json();
  await expect(page.locator('main')).toContainText('Signed in as ' + email);
  await button(page, 'Sign out').click();
  await expect(button(page, 'Continue with Google')).toBeVisible();
  await button(page, 'Continue with email').click();
  await submitAccount(page, email, 'signin');
  await button(page, 'Account settings').click();
  await button(dialog(page), 'Delete my account').click();
  await expect(dialog(page)).toContainText(email);
  await button(dialog(page), 'Delete account').click();
  await expectAccountGone(page, request, account.idToken);
});

test('a signed-out adult with an old request can delete their household-free account from the public page', async ({ page, request }) => {
  const email = 'deletion-' + randomUUID() + '@example.com';
  const signup = await request.post(authEndpoint + 'signUp?key=demo', {
    data: { email, password, returnSecureToken: true },
  });
  const account = await signup.json();
  expect(account.localId).toBeTruthy();
  const legacy = firestoreDocuments + 'deletionRequests/' + account.localId;
  expect((await request.patch(legacy, { headers: emulatorAdmin,
    data: { fields: { requestedAt: { timestampValue: new Date().toISOString() } } },
  })).ok()).toBe(true);
  await page.goto('/delete-account');
  await page.getByRole('link', { name: 'Open account settings' }).click();
  await button(page, 'Continue with email').click();
  await submitAccount(page, email, 'signin');
  const sheet = dialog(page);
  await expect(sheet).toContainText(email);
  // Advance only this browser's session age. The account stays usable until confirmation.
  await page.clock.setFixedTime(new Date(Date.now() + 15 * 60_000));
  await button(sheet, 'Delete my account').click();
  await expect(sheet.getByRole('heading', { name: 'Confirm your identity' })).toBeVisible();
  expect((await request.get(legacy, { headers: emulatorAdmin })).status()).toBe(200);
  await page.clock.setFixedTime(new Date());
  await sheet.getByLabel('Password', { exact: true }).fill(password);
  await button(sheet, 'Verify password').click();
  await button(sheet, 'Delete account').click();
  await expectAccountGone(page, request, account.idToken);
  expect((await request.get(legacy, { headers: emulatorAdmin })).status()).toBe(404);
});

test('a board import reaches an invited phone with its club logo and preserves a later venue change', async ({ page, browser, request }) => {
  const second = await browser.newContext({ ...devices['Pixel 7'], baseURL: origin });
  try {
    const viewer = await second.newPage(), ownerSheet = dialog(page);
    const run = randomUUID(), home = 'Schedule family ' + run.slice(0, 6), email = 'reader-' + run + '@example.com';
    await signUp(page, 'schedule-owner-' + run + '@example.com');
    await createHousehold(page, home);
    await page.locator('[data-action=invite-adult]').click();
    await ownerSheet.getByLabel('Access').selectOption('viewer');
    const invite = await fillInvitation(page, email);
    await signUp(viewer, email, invite);
    await button(viewer, 'Accept invitation').click();
    await expect(viewer.locator('.household-name')).toHaveText(home);
    await openSettings(viewer, 'family');
    await expect(dialog(viewer).locator('[data-action=schedule-import]')).toHaveCount(0);
    await expect(dialog(viewer).locator('[data-action=review-schedule-reset]')).toHaveCount(0);
    await dialog(viewer).locator('[data-action=clubs]').click();
    const viewerClub = dialog(viewer).locator('[data-action=club][data-id=bluehk]');
    const pack = await (await request.get('/icons/fictional-clubs.json')).json();
    const crest = pack.l[0][2], opponent = pack.l[1][2], records = { clubs: { bluehk: { name: 'Fictional Blue HK', sport: 'Handball' } },
      events: { 'board-practice': { title: 'Family handball', start: '2027-01-17T17:00', end: '2027-01-17T18:00',
        place: 'Practice hall', club: 'bluehk', kind: 'match',
        games: [{ home: 'Fictional Blue HK', away: 'Elm HK P12', time: '17:00' }] } } };
    const board = { format: 'family-team-sheet', version: 1, family: { board: { title: home, timezone: 'UTC' },
      kids: [], adults: [], clubs: [] }, records, logos: { v: 2, l: [
        ['Handball', ['Fictional Blue HK'], crest], ['Handball', ['Elm HK'], opponent],
        ['Handball', ['Unused HK'], pack.l[2][2]],
      ] } };
    const review = async () => {
      await openSettings(page, 'files');
      await ownerSheet.locator('[data-action=schedule-import]').click();
      await ownerSheet.getByLabel('Schedule or logo file').setInputFiles({
        name: 'board.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(board)),
      });
      await button(ownerSheet, 'Preview import').click();
      await expect(ownerSheet.getByRole('heading', { name: 'Review import' })).toBeVisible();
    };
    await review();
    await button(ownerSheet, 'Close').click();
    await expect(viewerClub).toHaveCount(0);
    await review();
    await button(ownerSheet, 'Import').click();
    await expect(ownerSheet).toContainText('2 schedule items added');
    await expect(viewerClub.locator('img')).toHaveAttribute('src', crest);
    await viewer.goto('/?event=board-practice');
    await expect(dialog(viewer).getByRole('heading', { name: 'Family handball' })).toBeVisible();
    await expect(dialog(viewer)).toContainText('Practice hall');
    await expect(dialog(viewer).locator('.match-logos img').nth(1)).toHaveAttribute('src', opponent);
    await page.goto('/?event=board-practice');
    await changeVenue(page, 'Updated hall');
    await expect(dialog(viewer)).toContainText('Updated hall');
    await review();
    await expect(ownerSheet).toContainText('same ID with different details');
    await expect(button(ownerSheet, 'Import')).toHaveCount(0);
    await expect(dialog(viewer)).toContainText('Updated hall');
    await button(ownerSheet, 'Close').click();
    await openSettings(page, 'files');
    await ownerSheet.locator('[data-action=review-schedule-reset]').click();
    await expect(ownerSheet).toContainText(home);
    await button(ownerSheet, 'Reset schedule').click();
    await expect(dialog(viewer).getByRole('heading', { name:'Family handball' })).not.toBeVisible();
    await expect(viewer.locator('.household-name')).toHaveText(home);
    await button(dialog(viewer), 'Close').click();
    await openSettings(viewer, 'family');
    await dialog(viewer).locator('[data-action=clubs]').click();
    await expect(viewerClub.locator('img')).toHaveAttribute('src', crest);
  } finally { await second.close(); }
});

test('a caregiver can return to their original household and clear its trusted offline copy on sign-out', async ({ page, browser }) => {
  const secondPhone = await browser.newContext({ ...devices['Pixel 7'], baseURL: origin });
  const run = randomUUID();
  const email = 'caregiver-' + run + '@example.com';
  const home = 'First family ' + run.slice(0, 6), otherHome = 'Second family ' + run.slice(0, 6);
  try {
    await signUp(page, email);
    await createHousehold(page, home);
    const hostPage = await secondPhone.newPage();
    await signUp(hostPage, 'host-' + run + '@example.com');
    await createHousehold(hostPage, otherHome);
    const invitation = await inviteCaregiver(hostPage, email);
    await page.goto(invitation);
    const sheet = dialog(page);
    await button(sheet, 'I verified my email').or(button(sheet, 'Accept invitation')).waitFor();
    if (await button(sheet, 'I verified my email').isVisible()) await button(sheet, 'I verified my email').click();
    await button(sheet, 'Accept invitation').click();
    await expect(page.locator('.household-name')).toHaveText(otherHome);
    await openSettings(page, 'family');
    await expect(sheet.getByText('Switch household', { exact: true })).toBeVisible();
    await sheet.getByRole('button', { name: new RegExp(home) }).click();
    await expect(page.locator('.household-name')).toHaveText(home);
    await page.reload();
    await expect(page.locator('.household-name')).toHaveText(home);
    await openSettings(page, 'family');
    await expect(sheet.getByRole('button', { name: new RegExp(otherHome) })).toBeVisible();
    await openSettings(page, 'device');
    await sheet.locator('[data-action=devices]').click();
    await button(sheet, 'Trust this device').click();
    await expect.poll(() => savedHomes(page)).toEqual([home]);
    await openSettings(page, 'family');
    await sheet.locator('[data-action=signout]').click();
    await expect(button(page, 'Continue with email')).toBeVisible();
    await expect.poll(() => savedHomes(page)).toEqual([]);
    await page.reload();
    await expect(button(page, 'Continue with email')).toBeVisible();
    await expect(page.locator('body')).not.toContainText(home);
  } finally {
    await secondPhone.close();
  }
});

test('the remembered Claude reader compares two differently worded notices after the phone app reopens', async ({page,context}) => {
  const inbox = 'reader.fixture@gmail.com', key = 'fixture-browser-reader-secret', calls = [];
  const comparisons = [];
  const notices = {one:'Extra volleyball training',two:'F15: Extra träning med F16',fresh:'Club newsletter'};
  let release, arrived;
  const waiting = new Promise(resolve => { release = resolve; });
  await context.route('https://accounts.google.com/gsi/client',route => route.fulfill({contentType:'text/javascript',
    body:"window.google={accounts:{oauth2:{hasGrantedAllScopes:()=>true,initTokenClient:({callback})=>({requestAccessToken:()=>callback({access_token:'example-only',expires_in:3600})})}}};"}));
  await context.route('https://gmail.googleapis.com/**',route => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (path.endsWith('/profile')) return route.fulfill({json:{emailAddress:inbox}});
    if (path.endsWith('/labels')) return route.fulfill({json:{labels:[]}});
    if (path.endsWith('/messages')) {
      const recent = url.searchParams.get('maxResults') === '500' ? ['one','two'] : arrived ? ['fresh'] : [];
      return route.fulfill({json:{messages:recent.map(id => ({id}))}});
    }
    const id = path.split('/').pop();
    return route.fulfill({json:{id,internalDate:String(id === 'fresh' ? arrived : Date.now()-86400000),labelIds:['INBOX'],payload:{mimeType:'text/plain',
      headers:[{name:'To',value:inbox},{name:'From',value:'Birch Volley <coach@club.example>'},
        {name:'Authentication-Results',value:'mx.google.com; dmarc=pass header.from=club.example'},
        {name:'Subject',value:notices[id]}],
      body:{data:Buffer.from(id === 'fresh' ? 'Thanks to our volunteers.' : notices[id]+' for Robin on 2026-12-12 at 10:30 in Birch Hall.').toString('base64url')}}}});
  });
  await context.route('https://api.anthropic.com/v1/messages',async route => {
    const request = route.request(), body = request.postDataJSON();
    expect(request.headers()['x-api-key']).toBe(key);
    expect(body.model).toBe('claude-sonnet-5-5');
    expect(body.tool_choice.type).toBe('auto');
    const sent = JSON.parse(body.messages[0].content[0].text);
    if (body.tools[0].name === 'compare_schedule_invitations') {
      comparisons.push(sent.pairs);
      return route.fulfill({json:{stop_reason:'tool_use',content:[{type:'tool_use',name:body.tools[0].name,
        input:{decisions:sent.pairs.map(({pair,differentProfiles,scheduled})=>({pair,
          outcome:differentProfiles ? (scheduled.title === 'Club volunteer training' ? 'sharedMeeting' : 'separate') : 'same'}))}}]}});
    }
    calls.push(sent);
    if (sent.notice.includes(notices.fresh))
      return route.fulfill({json:{stop_reason:'tool_use',content:[{type:'tool_use',name:'suggest_schedule',input:{candidates:[]}}]}});
    const second = sent.notice.includes(notices.two);
    if (!second) await waiting;
    const person = sent.context.people.find(p => p.name === 'Robin').id;
    const candidate = {collection:'events',certain:true,intent:second ? 'confirm' : 'add',
      ...(second ? {scheduledItem:sent.context.scheduled?.[0]?.id} : {}),
      fields:{title:second ? notices.two : notices.one,personIds:[person],place:'Birch Hall',
        start:'2026-12-12T10:30',end:second ? '2026-12-12' : '2026-12-12T12:00',optional:true}};
    return route.fulfill({json:{stop_reason:'tool_use',content:[{type:'tool_use',name:'suggest_schedule',input:{candidates:[candidate]}}]}});
  });
  await page.goto('/');
  await button(page,'Create a private household').click();
  let sheet = dialog(page);
  await sheet.getByLabel('Household name').fill('Reader fixture family');
  await sheet.getByLabel('Children’s names').fill('Robin');
  await button(sheet,'Create household').click();
  await expect(page.locator('.household-name')).toHaveText('Reader fixture family');
  await openSettings(page, 'connections');
  await sheet.locator('[data-action=import-reader]').click();
  await sheet.locator('[name=reader]').selectOption('personal-anthropic');
  const remember = sheet.getByLabel('Remember API key on this device');
  await expect(remember).not.toBeChecked();
  await sheet.getByLabel('Anthropic API key').fill(key);
  const model = sheet.getByLabel('Model',{exact:true});
  await expect(model).toHaveValue('claude-haiku-5-5');
  await expect(model.getByRole('option',{name:'Claude Opus 5.5'})).toHaveCount(1);
  await model.selectOption('claude-sonnet-5-5');
  await remember.check();
  await sheet.getByLabel(/Use Claude for Gmail checks/).check();
  await button(sheet,'Save and open email checks').click();
  await button(sheet,'Connect family Gmail').click();
  await sheet.getByLabel('Club or school email address or domain').fill('club.example');
  await button(sheet,'Add sender').click();
  await expect(button(sheet,'Remove club.example')).toBeVisible();
  await button(sheet,'Turn on checks').click();
  await sheet.getByLabel('Remember Gmail on this device').check();
  await expect(sheet.getByLabel('Remember Gmail on this device')).toBeEnabled();

  const readStored = p => p.evaluate(async secret => {
    const db = await new Promise(resolve => { const r = indexedDB.open('team-sheet-device-v1'); r.onsuccess = () => resolve(r.result); });
    const data = await new Promise(resolve => {
      const cursor = db.transaction('records').objectStore('records').openCursor();
      cursor.onsuccess = () => {
        const c = cursor.result;
        if (!c) return resolve(null);
        if (!String(c.key).startsWith('reader-key:')) return c.continue();
        const v = c.value;
        resolve({algorithm:v.key.algorithm.name,extractable:v.key.extractable,encrypted:v.ciphertext.byteLength>0,
          plaintext:[JSON.stringify(v),JSON.stringify(localStorage),JSON.stringify(sessionStorage)].some(x=>x.includes(secret))});
      };
    });
    db.close(); return data;
  },key);
  expect(await readStored(page)).toEqual({algorithm:'AES-GCM',extractable:false,encrypted:true,plaintext:false});
  const reopened = await context.newPage();
  await page.close();
  arrived = Date.now();
  // The Gmail API receives an exclusive end time rounded down to whole seconds.
  await expect.poll(() => Math.floor(Date.now()/1000)*1000).toBeGreaterThan(arrived);
  await reopened.goto('/');
  await expect(reopened.locator('.household-name')).toHaveText('Reader fixture family');
  await expect.poll(() => calls.some(call => call.notice.includes(notices.fresh))).toBe(true);
  await openSettings(reopened, 'connections'); sheet = dialog(reopened);
  await sheet.getByRole('button',{name:/^Gmail inbox/}).click();
  if (await button(sheet,'Reconnect Gmail').isVisible()) await button(sheet,'Reconnect Gmail').click();
  await sheet.getByRole('button',{name:/Scan last 7 days/}).click();
  try {
    await expect(sheet.getByText('Waiting for Claude…')).toBeVisible();
    await expect(sheet.getByRole('progressbar')).toHaveAttribute('max','2');
    await expect(sheet.getByText('0 of 2 messages checked')).toBeVisible();
    await expect(sheet.getByText(notices.one,{exact:true})).toBeVisible();
  } finally { release(); }
  await expect(sheet.getByRole('heading',{name:'Added 1 calendar item',exact:true})).toBeVisible();
  await expect(sheet).toContainText('1 item already on the schedule');
  expect(calls).toHaveLength(3);
  expect(calls[2].context.scheduled[0].title).toBe(notices.one);
  // Recreate a pre-fix calendar with an imported family entry and an email copy.
  await button(sheet,'Close').click();
  await button(reopened,'Add to the schedule').click();
  await button(sheet,'Enter details').click();
  await sheet.getByLabel('Event name').fill('Volleyball from family schedule');
  await sheet.getByLabel('Date',{exact:true}).fill('2026-12-12');
  await sheet.getByLabel('Start time',{exact:true}).fill('10:30');
  await sheet.getByLabel('Robin',{exact:true}).check();
  await sheet.getByLabel('Place',{exact:true}).fill('Birch Hall');
  await button(sheet,'Add event').click();
  await expect(sheet.getByRole('heading',{name:'Volleyball from family schedule'})).toBeVisible();
  await expect.poll(() => comparisons.length).toBe(1);
  expect(comparisons[0][0].scheduled).toMatchObject({title:'Volleyball from family schedule',source:'family calendar event'});
  expect(comparisons[0][0].invitation).toMatchObject({title:notices.one,source:'email invitation'});
  await reopened.goto('/?calendar=day&date=2026-12-12');
  await expect(reopened.locator('.planner-agenda')).toContainText('Volleyball from family schedule');
  await expect(reopened.locator('.planner-agenda')).not.toContainText(notices.one);
  await openSettings(reopened, 'connections');
  await sheet.getByRole('button',{name:/^Gmail inbox/}).click();
  await sheet.getByRole('button',{name:/Matched invitations/}).click();
  await expect(sheet.getByRole('heading',{name:'Volleyball from family schedule',exact:true})).toBeVisible();
  await button(sheet,'Show as separate event').click();
  await expect(sheet.getByText('Kept as a separate event',{exact:true})).toBeVisible();
  await reopened.goto('/?calendar=day&date=2026-12-12');
  await expect(reopened.locator('.planner-agenda')).toContainText(notices.one);
  expect(comparisons).toHaveLength(1);
  // The notice is under an adult. The established meeting and a separate practice are under a child.
  const day = '2026-12-14', start = day + 'T18:00', invitation = 'Utbildningsmötet för Birch HC-föräldrar';
  const records = {
    people:{robin:{name:'Robin',kind:'child'},alex:{name:'Alex',kind:'adult'}},
    clubs:{birch:{name:'Birch HC',sport:'Handball'}},
    events:{meeting:{title:'Club volunteer training',start,end:day+'T20:30',kind:'fan',optional:true,club:'birch',personIds:['robin']},
      practice:{title:'Goalkeeper practice',start,club:'birch',personIds:['robin']},
      ['email-'+'4'.repeat(64)]:{title:invitation,start,end:day+'T19:30',hidden:false,club:'birch',personIds:['alex']},
      'ev-20261216-birch-volunteers':{title:'Club volunteer training',start:'2026-12-16T18:00',end:'2026-12-16T20:30',optional:true,club:'birch',personIds:['robin']},
      'board-copy':{title:invitation,start:'2026-12-16T18:00',end:'2026-12-16T19:30',club:'birch',personIds:['alex']}},
  };
  await openSettings(reopened, 'files');
  await sheet.locator('[data-action=schedule-import]').click();
  await sheet.getByLabel('Schedule or logo file').setInputFiles({name:'fictional.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({format:'family-team-sheet',version:1,records}))});
  await button(sheet,'Preview import').click();
  await button(sheet,'Import').click();
  await button(sheet,'Done').click();
  await reopened.goto('/?calendar=day&date='+day);
  await expect.poll(()=>comparisons.flat().filter(p=>p.differentProfiles && p.scheduled.start === start).map(p=>p.scheduled.title).sort())
    .toEqual(['Club volunteer training','Goalkeeper practice']);
  await expect(reopened.locator('.planner-agenda')).toContainText('Club volunteer training');
  await expect(reopened.locator('.planner-agenda')).toContainText('Goalkeeper practice');
  await expect(reopened.locator('.planner-agenda')).not.toContainText(invitation);
  await reopened.goto('/?event=meeting');
  await expect(sheet.getByRole('heading',{name:'Club invitations'})).toBeVisible();
  await expect(sheet).toContainText(invitation);
  await expect(sheet).toContainText('Invitation ends');
  await reopened.goto('/?event=board-copy');
  await expect(sheet.getByRole('heading',{name:'Club volunteer training',exact:true})).toBeVisible();
  await expect(sheet).toContainText('Invitation ends');
  await openSettings(reopened, 'connections'); await sheet.locator('[data-action=import-reader]').click();
  await expect(sheet.getByLabel('Remember API key on this device')).toBeChecked();
  await expect(sheet.getByLabel('Anthropic API key')).toHaveValue('');
  await button(sheet,'Forget saved key').click();
  await expect(button(sheet,'Forget saved key')).toHaveCount(0);
  expect(await readStored(reopened)).toBeNull();
  await reopened.reload();
  await openSettings(reopened, 'connections');
  await sheet.getByRole('button',{name:/^Gmail inbox/}).click();
  await button(sheet,'Connect Claude').click();
  await expect(sheet.locator('[name=reader]')).toHaveValue('personal-anthropic');
  await expect(sheet.getByLabel(/Use Claude for Gmail checks/)).toBeChecked();
  await expect(sheet.getByLabel('Remember API key on this device')).not.toBeChecked();
});

test('a parent reassigns one named camp and can change its people directly on the phone', async ({page}) => {
  const title = 'Birch HC Camp – Spring 2027', other = 'Birch HC spring camp 2027';
  const records = {
    people:{robin:{name:'Robin',kind:'child'},alex:{name:'Alex',kind:'child'}},
    clubs:{birch:{name:'Birch HC',kids:['robin']}},
    events:{camp:{title,start:'2027-02-25T10:00',end:'2027-02-25T15:00',personIds:[],place:'Birch Hall',club:'birch',attendBy:{robin:'going'}},
      other:{title:other,start:'2027-02-25',personIds:['alex'],optional:true,club:'birch'}}
  };
  await page.route('https://api.anthropic.com/v1/messages',route => {
    const body = route.request().postDataJSON();
    const sent = JSON.parse(body.messages[0].content[0].text);
    expect(sent.context.scheduled.map(e => e.title)).toEqual([title]);
    const who = sent.context.people.find(p => p.name === 'Robin').id;
    return route.fulfill({json:{stop_reason:'tool_use',content:[{type:'tool_use',name:'suggest_schedule',
      input:{candidates:[{collection:'events',intent:'update',certain:true,changeParticipants:true,
        fields:{title,personIds:[who]}}]}}]}});
  });
  await page.goto('/');
  await button(page,'Create a private household').click();
  const sheet = dialog(page);
  await sheet.getByLabel('Household name').fill('Camp fixture family');
  await button(sheet,'Create household').click();
  await expect(sheet).toBeHidden();
  await openSettings(page,'files');
  await sheet.locator('[data-action=schedule-import]').click();
  await sheet.getByLabel('Schedule or logo file').setInputFiles({name:'fixture.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({format:'family-team-sheet',version:1,records}))});
  await button(sheet,'Preview import').click();
  await button(sheet,'Import').click();
  await button(sheet,'Done').click();
  await openSettings(page,'connections');
  await sheet.locator('[data-action=import-reader]').click();
  await sheet.locator('[name=reader]').selectOption('personal-anthropic');
  await sheet.getByLabel('Anthropic API key').fill('fixture-only-camp-reader');
  await button(sheet,'Use this reader').click();
  if (await sheet.isVisible()) await button(sheet,'Close').click();
  await button(page,'Add to the schedule').click();
  await button(sheet,'Describe an event').click();
  await sheet.getByLabel('What’s happening?').fill(title + ' is already on the calendar. It is only for Robin. Please update it.');
  await button(sheet,'Fill in details').click();
  await expect(sheet.getByLabel('Existing event')).toHaveValue('camp');
  await expect(sheet.getByText('Everyone → Robin')).toBeVisible();
  await button(sheet,'Apply to this event').click();
  await expect(sheet.locator('.toolbar .person')).toHaveText('Robin');
  await expect(sheet.getByRole('button',{name:'Going',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(sheet).toContainText('Birch Hall');
  await button(sheet,'Change people').click();
  await sheet.getByLabel('Robin',{exact:true}).uncheck();
  await sheet.getByLabel('Alex',{exact:true}).check();
  await button(sheet,'Save people').click();
  await expect(sheet.locator('.toolbar .person')).toHaveText('Alex');
  await page.goto('/?event=camp');
  await expect(sheet.locator('.toolbar .person')).toHaveText('Alex');
  await page.goto('/?event=other');
  await expect(sheet.getByRole('heading',{name:other,exact:true})).toBeVisible();
  await expect(sheet.locator('.toolbar .person')).toHaveText('Alex');
  await page.goto('/?calendar=day&date=2027-02-25');
  await expect(page.locator('.planner-agenda [data-action=event][data-id=camp]')).toHaveCount(1);
});

test('a parent repairs daily camp hours on an existing event and opens its Thursday session', async ({page}) => {
  const records = {
    people:{robin:{name:'Robin',kind:'child'}},
    events:{camp:{title:'Birch day camp',personIds:['robin'],attendBy:{robin:'going'},start:'2027-02-22T09:00',end:'2027-02-25T15:00',rsvpBy:'2026-12-11T12:00'},
      other:{title:'Other invitation',start:'2027-02-25',optional:true}}
  };
  await page.goto('/');
  await button(page,'Create a private household').click();
  const sheet = dialog(page);
  await sheet.getByLabel('Household name').fill('Camp fixture family');
  await button(sheet,'Create household').click();
  await expect(sheet).toBeHidden();
  await openSettings(page,'files');
  await sheet.locator('[data-action=schedule-import]').click();
  await sheet.getByLabel('Schedule or logo file').setInputFiles({name:'fixture.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({format:'family-team-sheet',version:1,records}))});
  await button(sheet,'Preview import').click();
  await button(sheet,'Import').click();
  await button(sheet,'Done').click();
  await page.goto('/?event=camp');
  await button(sheet,'Use these hours each day').click();
  await sheet.getByLabel(/Change “Reply by/).check();
  await button(sheet,'Save daily hours').click();
  await expect(sheet.getByText('Registration opens',{exact:true})).toBeVisible();
  await expect(sheet.getByText('Reply by',{exact:true})).toHaveCount(0);
  await expect(sheet.locator('.toolbar .person')).toHaveText('Robin');
  await expect(button(sheet,'Going')).toHaveAttribute('aria-pressed','true');
  await page.goto('/?calendar=day&date=2027-02-25');
  const thursday = page.locator('.planner-agenda [data-action=event][data-id="d:camp:2027-02-25"]');
  await expect(thursday).toHaveCount(1);
  await thursday.click();
  await expect(sheet.getByText('Daily sessions',{exact:true})).toBeVisible();
  await expect(sheet).toContainText('Thu, Feb 25');
  await expect(sheet).toContainText('9:00 AM–3:00 PM');
  await page.goto('/?event=d%3Acamp%3A2027-02-25');
  await expect(sheet).toContainText('Thu, Feb 25');
  await page.goto('/?event=other');
  await expect(sheet.getByText('All day',{exact:true})).toBeVisible();
});

test('two swim series end together from one description on the phone', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-12-11T09:00:00Z'));
  const records = {
    people:{robin:{name:'Robin',kind:'child'},alex:{name:'Alex',kind:'child'}},
    routine:{crawl:{label:'Crawl 1',kid:'robin',day:1,start:'19:30',end:'20:15'},
      lessons:{label:'Simträning · Sjöstjärnor',kid:'alex',day:7,start:'11:15',end:'12:00'},
      volley:{label:'Volleyball',kid:'robin',day:1,start:'16:45',end:'18:00'}},
    events:Object.fromEntries(Array.from({length:70},(_,i)=>['art'+i,{title:'Art meeting '+i,start:'2026-12-18'}]))
  };
  let calls = 0;
  await page.route('https://api.anthropic.com/v1/messages',route=>{
    calls++;
    const req = route.request().postDataJSON(), input = JSON.parse(req.messages[0].content[0].text);
    expect(req.tools[0].name).toBe('end_weekly_series');
    expect(input.householdToday).toBe('2026-12-11');
    expect(input.weeklySeries.map(r=>r.activity).sort()).toEqual(['Crawl 1','Simträning · Sjöstjärnor']);
    return route.fulfill({json:{stop_reason:'tool_use',content:[{type:'tool_use',name:'end_weekly_series',input:{
      changes:input.weeklySeries.map(r=>({series:r.series,through:r.people[0] === 'Robin' ? '2026-12-11' : '2026-12-13',certain:true}))}}]}});
  });
  await page.goto('/');
  await button(page,'Create a private household').click();
  const sheet = dialog(page);
  await sheet.getByLabel('Household name').fill('Swim fixture family');
  await button(sheet,'Create household').click();
  await expect(sheet).toBeHidden();
  await openSettings(page,'files');
  await sheet.locator('[data-action=schedule-import]').click();
  await sheet.getByLabel('Schedule or logo file').setInputFiles({name:'fixture.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({format:'family-team-sheet',version:1,records}))});
  await button(sheet,'Preview import').click();
  await button(sheet,'Import').click();
  await button(sheet,'Done').click();
  await openSettings(page,'connections');
  await sheet.locator('[data-action=import-reader]').click();
  await sheet.locator('[name=reader]').selectOption('personal-anthropic');
  await sheet.getByLabel('Anthropic API key').fill('fixture-only-series');
  await button(sheet,'Use this reader').click();
  if (await sheet.isVisible()) await button(sheet,'Close').click();
  await button(page,'Add to the schedule').click();
  await button(sheet,'Describe an event').click();
  await sheet.getByLabel('What’s happening?').fill('The swimming events for Robin ended this week and for Alex this Sunday is the last one. Update the schedule.');
  await button(sheet,'Fill in details').click();
  await expect(sheet.getByRole('heading',{name:'End weekly activities'})).toBeVisible();
  await expect(sheet.getByRole('checkbox')).toHaveCount(2);
  await expect(sheet.getByRole('combobox')).toHaveCount(0);
  await expect(sheet.getByLabel('Last session').first()).toHaveValue('2026-12-07');
  await expect(sheet.getByLabel('Last session').last()).toHaveValue('2026-12-13');
  await expect(sheet.getByRole('checkbox').first()).toBeChecked();
  await expect(sheet.getByRole('checkbox').last()).toBeChecked();
  await button(sheet,'Save last sessions').click();
  await expect(sheet).toBeHidden();
  expect(calls).toBe(1);
  for (const [date,want,absent] of [
    ['2026-12-07','Crawl 1','Simträning · Sjöstjärnor'], ['2026-12-13','Simträning · Sjöstjärnor','Crawl 1'], ['2026-12-14','Volleyball','Crawl 1'],
  ]) {
    await page.goto('/?calendar=day&date='+date);
    await expect(page.locator('.planner-agenda')).toContainText(want);
    await expect(page.locator('.planner-agenda')).not.toContainText(absent);
  }
  await page.goto('/?calendar=day&date=2026-12-20');
  await expect(page.getByRole('heading',{name:'Calendar',exact:true})).toBeVisible();
  await expect(page.locator('[data-id="r:lessons:2026-12-20"]')).toHaveCount(0);
});

test('a family can link two board entries from the calendar and see both stated finish times', async ({page}) => {
  const day = '2026-12-14', start = day+'T18:00', notice = 'Utbildningsmötet för Birch HC-föräldrar';
  const records = {
    people:{robin:{name:'Robin',kind:'child'},alex:{name:'Alex',kind:'adult'}},
    clubs:{birch:{name:'Birch HC',sport:'Handball'}},
    events:{meeting:{title:'Birch HC volunteer training',start,end:day+'T20:30',optional:true,club:'birch',personIds:['robin']},
      letter:{title:notice,start,end:day+'T19:30',club:'birch',personIds:['alex']},
      keepers:{title:'Goalkeeper practice',start,club:'birch',personIds:['robin']}}
  };
  await page.goto('/');
  await button(page,'Create a private household').click();
  const sheet = dialog(page);
  await sheet.getByLabel('Household name').fill('Club fixture family');
  await button(sheet,'Create household').click();
  await expect(sheet).toBeHidden();
  await openSettings(page);
  const index = sheet.getByRole('navigation',{name:'Settings categories'});
  await expect(index.getByRole('button')).toHaveCount(4);
  await expect(index).toBeInViewport();
  await index.getByRole('button',{name:/Schedule files/}).click();
  await sheet.locator('[data-action=schedule-import]').click();
  await sheet.getByLabel('Schedule or logo file').setInputFiles({name:'fixture.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({format:'family-team-sheet',version:1,records}))});
  await button(sheet,'Preview import').click();
  await button(sheet,'Import').click();
  await button(sheet,'Done').click();
  await page.goto('/?event=meeting');
  await sheet.getByRole('button',{name:/Matched invitations/}).click();
  await expect(sheet).toContainText(notice);
  await button(sheet,'Keep one calendar entry').click();
  await expect(button(sheet,'Show as separate event')).toBeVisible();
  await page.goto('/?calendar=day&date='+day);
  await expect(page.locator('.planner-agenda')).not.toContainText(notice);
  await expect(page.locator('.planner-agenda')).toContainText('Goalkeeper practice');
  await page.goto('/?event=letter');
  await expect(sheet.getByRole('heading',{name:'Birch HC volunteer training'})).toBeVisible();
  await expect(sheet).toContainText('Invitation ends');
  await sheet.getByRole('button',{name:/Matched invitations/}).click();
  await button(sheet,'Show as separate event').click();
  await expect(sheet).toContainText('Kept as a separate event');
  await page.goto('/?calendar=day&date='+day);
  await expect(page.locator('.planner-agenda')).toContainText(notice);
});

for (const reader of ['device','Claude','Claude omission','Claude access recovery']) test('a school bulletin to undisclosed recipients adds one celebration with ' + reader, async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-12-11T07:00:00Z'));
  const sender = 'office@notice.school.example', inbox = 'class.fixture@gmail.com';
  const text = 'Reply by copying the email address as the recipient instead: teacher@reply.example )\nSkickat till: 5A, 5B, 5C\nTomorrow we celebrate Lucia at school. We start the day at 8.30. ' +
    'At 9.30 we watch the procession. No sports for anyone this day. Students need their Chromebook. On Friday the 18th we play padel instead of the usual sports.';
  await page.route('https://accounts.google.com/gsi/client',route => route.fulfill({contentType:'text/javascript',
    body:"window.google={accounts:{oauth2:{hasGrantedAllScopes:()=>true,initTokenClient:({callback})=>({requestAccessToken:()=>callback({access_token:'fixture',expires_in:3600})})}}};"}));
  await page.route('https://gmail.googleapis.com/**',route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/profile')) return route.fulfill({json:{emailAddress:inbox}});
    if (url.pathname.endsWith('/messages')) {
      expect(url.searchParams.get('q')).toContain('from:' + sender);
      return route.fulfill({json:{messages:[{id:'letter'}]}});
    }
    return route.fulfill({json:{id:'letter',internalDate:String(Date.parse('2026-12-10T12:00Z')),labelIds:['INBOX'],payload:{
      headers:[{name:'To',value:'undisclosed-recipients:;'},{name:'From',value:'"Teacher, A" <'+sender+'>'},
        {name:'Subject',value:'Class letter'},{name:'Authentication-Results',value:'mx.google.com; dmarc=pass header.from=notice.school.example'}],
      mimeType:'text/plain',body:{data:Buffer.from(text).toString('base64url')}}}});
  });
  const withClaude = reader !== 'device';
  const repair = reader === 'Claude access recovery';
  let reads = 0, requests = 0, reject = reader === 'Claude' || repair;
  if (withClaude) await page.route('https://api.anthropic.com/v1/messages',route => {
    const body = route.request().postDataJSON();
    requests++;
    if (repair && route.request().headers()['x-api-key'] !== 'replacement-fixture-key')
      return route.fulfill({status:401,json:{error:{type:'authentication_error',message:'invalid x-api-key'}}});
    if (body.tools[0].name === 'check_connection') {
      expect(body.messages[0].content[0].text).toBe('Connection test.');
      return route.fulfill({json:{stop_reason:'tool_use',content:[{type:'tool_use',name:'check_connection',input:{ok:true}}]}});
    }
    const input = JSON.parse(body.messages[0].content[0].text);
    expect(input.mailSender).toContain(sender);
    expect(input.notice).toContain('Chromebook');
    expect(input.context.schoolRecipients).toHaveLength(1);
    if (reject && !repair) return route.fulfill({status:429,json:{}});
    reads++;
    const candidates = reader === 'Claude' && input.context.checkSchoolStarts?.includes('2026-12-11T08:30') ? [{collection:'events',certain:true,intent:'add',fields:{
      title:'Lucia celebration at school',kind:'school',start:'2026-12-11T08:30',personIds:input.context.schoolRecipients}}] :
      [{collection:'events',certain:false,intent:'add',reviewIssue:'date',fields:{title:'End of term',kind:'school'}}];
    return route.fulfill({json:{stop_reason:'tool_use',content:[{type:'tool_use',name:body.tools[0].name,input:{candidates}}]}});
  });
  await page.goto('/');
  await button(page,'Create a private household').click();
  const sheet = dialog(page);
  await sheet.getByLabel('Household name').fill('Class fixture family');
  await button(sheet,'Create household').click();
  await expect(page.locator('.household-name')).toHaveText('Class fixture family');
  await openSettings(page,'files');
  await sheet.locator('[data-action=schedule-import]').click();
  const records = {people:{ava:{name:'Ava',kind:'child'},max:{name:'Max',kind:'child'}},
    clubs:{school:{name:'Birch School',short:'School',sport:'School',team:'Ava 5C · Max 3B'}},
    timetable:{lesson:{person:'ava',kind:'school',day:5,label:'PE',start:'08:10',end:'09:10'}}};
  await sheet.getByLabel('Schedule or logo file').setInputFiles({name:'classes.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({format:'family-team-sheet',version:1,records}))});
  await button(sheet,'Preview import').click(); await button(sheet,'Import').click(); await button(sheet,'Done').click();
  await openSettings(page,'connections');
  if (withClaude) {
    await sheet.locator('[data-action=import-reader]').click();
    await sheet.locator('[name=reader]').selectOption('personal-anthropic');
    await sheet.getByLabel('Anthropic API key').fill('fixture-only');
    await sheet.getByLabel(/Use Claude for Gmail checks/).check();
    await button(sheet,'Save and open email checks').click();
  } else await sheet.getByRole('button',{name:/^Gmail inbox/}).click();
  await button(sheet,'Connect family Gmail').click();
  await sheet.getByLabel('Club or school email address or domain').fill(sender); await button(sheet,'Add sender').click();
  const scan = () => sheet.getByRole('button',{name:/^Scan last 7 days/}).click();
  await scan();
  if (repair) {
    await expect(sheet.getByRole('heading',{name:'Scan interrupted'})).toBeVisible();
    await expect(sheet.getByRole('alert')).toContainText('HTTP 401');
    await expect(sheet).toContainText('0 of 1 email processed');
    const before = requests;
    await button(sheet,'Use on-device rules for this scan').click();
    await expect(sheet.getByRole('heading',{name:'Added 1 calendar item',exact:true})).toBeVisible();
    expect(requests).toBe(before);
  } else if (reject) {
    await expect(sheet.getByRole('alert')).toContainText('usage limit');
    reject = false;
    await button(sheet,'Retry scan').click();
  }
  await expect(sheet.getByRole('heading',{name:'Added 1 calendar item',exact:true})).toBeVisible();
  await expect(sheet.getByText('School activity on the calendar · review the remaining details')).toBeVisible();
  await button(sheet,'Back').click(); await scan();
  if (repair) {
    await expect(sheet.getByRole('alert')).toContainText('HTTP 401');
    await button(sheet,'Open Import reader').click();
    await expect(sheet.getByLabel(/Use Claude for Gmail checks/)).toBeChecked();
    await button(sheet,'Test Claude access').click();
    await expect(sheet.getByRole('status')).toContainText('HTTP 401');
    await sheet.getByLabel('Anthropic API key').fill('replacement-fixture-key');
    await button(sheet,'Test Claude access').click();
    await expect(sheet.getByRole('status')).toContainText('completed a test');
    await button(sheet,'Use this reader').click();
    await button(sheet,'Retry scan').click();
  }
  await expect(sheet).toContainText('1 item already on the schedule');
  if (withClaude) expect(reads).toBeGreaterThanOrEqual(2);
  await page.goto('/?notifications=1');
  await expect(sheet).toContainText('Lucia celebration at school');
  await expect(sheet).toContainText(withClaude ? 'Read with Claude' : 'Read with On-device rules');
  if (reader === 'Claude') await expect(sheet).toContainText('usage limit');
  if (repair) await expect(sheet).toContainText('Read with On-device rules');
  await page.goto('/');
  await expect(page.getByRole('main')).toContainText('Lucia celebration at school');
  await page.goto('/?calendar=day&date=2026-12-11');
  const entry = page.locator('.planner-agenda button').filter({hasText:'Lucia celebration at school'});
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText('8:30'); await expect(entry).toContainText('Ava');
  await entry.click();
  await expect(sheet).toContainText('Procession at 09:30');
  await expect(sheet).toContainText('Bring a Chromebook.');
  await expect(sheet).toContainText('End time unconfirmed');
  await button(sheet,'Close').click();
  await button(page,'Calendar settings').click();
  await button(sheet,'Sports').click(); await button(sheet,'Close').click();
  await expect(entry).toHaveCount(0);
  const notice = title => '/?schoolNotice=1#' + new URLSearchParams({title,student:'Ava',start:'2026-12-' +
    (title.startsWith('Lucia') ? '11' : '14') + 'T08:30',notes:'Bring a Chromebook.'});
  for (const title of ['Lucia celebration at school','Class assembly','Class assembly']) {
    await page.goto(notice(title));
    await expect(sheet.getByRole('heading',{name:'Review school notice'})).toBeVisible();
    await expect(sheet.getByLabel('Student')).toHaveValue('ava');
    expect(page.url()).not.toContain('Chromebook');
    await button(sheet,'Open or add to calendar').click();
    await expect(sheet.getByRole('heading',{name:title,exact:true})).toBeVisible();
    await button(sheet,'Close').click();
    await expect(page.locator('.planner-agenda button').filter({hasText:title})).toHaveCount(1);
  }
});
