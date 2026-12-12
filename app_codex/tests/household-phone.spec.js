import { createHmac, randomUUID } from 'node:crypto';
import { devices, expect, test } from '@playwright/test';
import { button, dialog, inviteCaregiver, newHousehold, openSettings, submitAccount, verifyEmail } from './connected-household.js';

test.use({ actionTimeout: 12_000 });
const origin = process.env.TS_TEST_URL;
async function signUp(page, email, inviteURL) {
  await page.goto(inviteURL || '/');
  await button(page, 'Continue with email').click();
  await submitAccount(page, email, 'create');
  await expect(page.getByRole('heading', { name: inviteURL ? 'Join a household.' : 'Set up your household.' })).toBeVisible();
  await verifyEmail(email);
}

async function useOnDeviceReader(sheet) {
  await sheet.locator('button[data-action="import-reader"]').click();
  await sheet.getByLabel('Read emails, descriptions and images with').selectOption('rules');
  await button(sheet, 'Use this reader').click();
}

async function editVenue(page, venue) {
  const sheet = dialog(page);
  await sheet.locator('button[data-action="edit"][data-value="events"]').click();
  await sheet.getByLabel('Place', { exact: true }).fill(venue);
  await button(sheet, 'Save changes').click();
}

test('a parent creates a personal forwarding address and checks Gmail confirmation on the phone', async ({ page }) => {
  expect(origin).toBe('http://localhost:15000');
  await signUp(page, 'forwarding-' + randomUUID() + '@example.com');
  await newHousehold(page, 'Fictional mail family');
  await openSettings(page, 'connections');
  const sheet = dialog(page);
  await sheet.getByRole('button', { name: /^Email forwarding\b/ }).click();
  await button(sheet, 'Create forwarding address').click();
  const address = sheet.getByLabel('Your forwarding address');
  await expect(address).toHaveValue(/@mail\.example\.invalid$/);
  const to = await address.inputValue();
  await sheet.getByRole('button', { name: /Set up a Gmail filter/ }).click();
  await button(sheet, 'Check for confirmation').click();
  await expect(page.getByRole('status')).toContainText('No confirmation yet');

  const data = JSON.stringify({ to, from: 'forwarding-noreply@google.com', authenticated: true,
    messageId: randomUUID(), text: 'Confirmation code: 12345678' });
  const timestamp = String(Date.now());
  const signature = createHmac('sha256', 'local-demo-mail-only').update(timestamp + '.' + data).digest('hex');
  const response = await page.request.post(origin + '/api/inbound', { data, headers: {
    'Content-Type': 'application/json', 'X-Mail-Timestamp': timestamp, 'X-Mail-Signature': signature,
  } });
  expect(response.ok(), await response.text()).toBeTruthy();
  await button(sheet, 'Check for confirmation').click();
  await expect(sheet.getByLabel('Gmail confirmation code')).toHaveValue('12345678');
  await expect(sheet.getByRole('link', { name: 'Open Gmail filters' })).toBeVisible();
  const sender = 'coach&school+junior@club.example';
  await sheet.getByLabel('Sender email', { exact: true }).fill(sender);
  const [file] = await Promise.all([page.waitForEvent('download'), button(sheet, 'Download Gmail filter').click()]);
  expect(file.suggestedFilename()).toBe('samdag-gmail-filter.xml');
  const chunks = [];
  for await (const chunk of await file.createReadStream()) chunks.push(chunk);
  const properties = await page.evaluate(xml => {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.querySelector('parsererror') || doc.getElementsByTagNameNS('http://www.w3.org/2005/Atom', 'entry').length !== 1)
      throw Error('Expected one valid Gmail filter');
    return [...doc.getElementsByTagNameNS('http://schemas.google.com/apps/2006', 'property')]
      .map(row => [row.getAttribute('name'), row.getAttribute('value')]);
  }, Buffer.concat(chunks).toString('utf8'));
  expect(properties).toEqual([['from', sender], ['forwardTo', to]]);
});

for (const hasHousehold of [false, true]) {
  test('an invitation survives switching from a different account ' + (hasHousehold ? 'with' : 'without') + ' a household', async ({ browser, page }) => {
    test.setTimeout(60_000);
    expect(origin).toBe('http://localhost:15000');
    const run = randomUUID();
    const invitedEmail = 'invited-' + run + '@example.com';
    const otherEmail = 'other-' + run + '@example.com';
    const name = 'Shared family ' + run.slice(0, 6);
    const phone = await browser.newContext({ ...devices['Pixel 7'], baseURL: origin });
    try {
      await signUp(page, 'host-' + run + '@example.com');
      await newHousehold(page, name);
      const invitation = await inviteCaregiver(page, invitedEmail);
      const guest = await phone.newPage();
      await signUp(guest, otherEmail);
      if (hasHousehold) await newHousehold(guest, 'Other family ' + run.slice(0, 6));
      await guest.goto(invitation);
      const invitationView = hasHousehold ? dialog(guest) : guest.locator('main');
      await expect(invitationView).toContainText(otherEmail);
      await button(invitationView, 'Accept invitation').click();
      await expect(guest.getByText(/invitation is invalid|invitation is unavailable/i)).toBeVisible();
      await button(invitationView, 'Use a different account').click();
      await expect(guest).toHaveURL(invitation);
      await expect(guest.getByRole('heading', { name: 'Join a household.' })).toBeVisible();
      await button(guest, 'Continue with email').click();
      await expect(dialog(guest).getByLabel('Password')).toBeVisible();
      await guest.goBack();
      await expect(guest).toHaveURL(invitation);
      await button(guest, 'Continue with email').click();
      // The invited address initially has no account. A failed sign-in must allow creating it here.
      await submitAccount(guest, invitedEmail, 'signin');
      await expect(dialog(guest).locator('.error-line')).not.toBeEmpty();
      await submitAccount(guest, invitedEmail, 'create');
      await expect(guest.locator('main')).toContainText(invitedEmail);
      await verifyEmail(invitedEmail);
      await button(guest, 'I verified my email').click();
      await button(guest, 'Accept invitation').click();
      await expect(guest.locator('.household-name')).toHaveText(name);
      await expect(guest).not.toHaveURL(/invite=/);
      await guest.reload();
      await expect(guest.locator('.household-name')).toHaveText(name);
    } finally {
      await phone.close();
    }
  });
}

test('an invited adult imports a notice on a new phone using Samdag’s reader', async ({ browser, page }) => {
  test.setTimeout(75_000);
  const run = randomUUID();
  await signUp(page, 'owner-' + run + '@example.com');
  const household = 'Funded family ' + run.slice(0, 6);
  await newHousehold(page, household);
  const email = 'adult-' + run + '@example.com';
  const invitation = await inviteCaregiver(page, email);
  const phone = await browser.newContext({ ...devices['Pixel 7'], baseURL:origin });
  try {
    const adult = await phone.newPage();
    await signUp(adult, email, invitation);
    await button(adult, 'I verified my email').click();
    await button(adult, 'Accept invitation').click();
    await expect(adult.locator('.household-name')).toHaveText(household);
    await adult.locator('#content button[data-action=add]').click();
    const sheet = dialog(adult);
    await button(sheet, 'Describe an event').click();
    await expect(sheet).toContainText('Claude · paid by Samdag');
    await sheet.getByLabel('What’s happening?').fill('Fixture: Winter Cup, 2026-12-17 at 09:00 at North Arena.');
    await button(sheet, 'Review with Samdag').click();
    await expect(sheet.locator('.review-item')).toContainText('Winter Cup', { timeout:45_000 });
  } finally {
    await phone.close();
  }
});

test('a described weekly series survives a connected save and opens its last occurrence', async ({ page }) => {
  test.skip(process.env.RUN_HOUSEHOLD_PHONE !== '1', 'Uses the local Firebase emulator suite.');
  expect(origin).toBe('http://localhost:15000');
  await signUp(page, 'weekly-' + randomUUID() + '@example.com');
  await newHousehold(page, 'Fictional practice household');
  await page.locator('#content button[data-action=add]').click();
  const sheet = dialog(page);
  await button(sheet, 'Describe an event').click();
  await useOnDeviceReader(sheet);
  await sheet.getByLabel('What’s happening?').fill(
    'Handball training for Robin every Monday from 2031-02-03 until 2031-02-28, 16:00–18:30, club Fjord HC',
  );
  await button(sheet, 'Fill in details').click();
  await expect(sheet.getByRole('heading', { name: 'Review weekly event' })).toBeVisible();
  const write = page.waitForResponse(r => r.url().includes('/records/routine/') && r.request().method() === 'POST');
  await button(sheet, 'Save series').click();
  const reply = await write;
  expect(reply.ok(), await reply.text()).toBeTruthy();
  const recordId = (await reply.json()).id;
  await expect(sheet.getByRole('heading', { name: 'Handball training' })).toBeVisible();
  for (const [date, count] of [['2031-02-24', 1], ['2031-03-03', 0]]) {
    await page.goto('/?calendar=day&date=' + date);
    await expect(page.locator('.planner-day-column[data-date="' + date + '"]')).toBeVisible();
    const occurrence = page.locator('.planner-block[data-id="r:' + recordId + ':' + date + '"]');
    await expect(occurrence).toHaveCount(count);
    if (count) {
      await occurrence.click();
      await expect(sheet).toContainText('Fjord HC');
    }
  }
});

test('a connected household can keep a screenshot offline and review its import after reconnecting', async ({ page, context }) => {
  test.skip(process.env.RUN_HOUSEHOLD_PHONE !== '1', 'Uses the local Firebase emulator suite.');
  test.setTimeout(75_000);
  expect(origin).toBe('http://localhost:15000');
  const run = randomUUID();
  await signUp(page, 'import-' + run + '@example.com');
  await newHousehold(page, 'Screenshot family ' + run.slice(0, 6));
  const sheet = dialog(page);
  await page.locator('.bottom-nav [data-id="calendar"]').click();
  await button(page, 'Add to the schedule').click();
  await button(sheet, 'Import an image').click();
  await expect(sheet.getByLabel('Content', { exact: true })).toHaveCount(0);
  const notice = 'Fixture: Winter Cup, 2026-12-17 at 09:00 at North Arena.';
  await sheet.getByLabel('Message', { exact: true }).fill(notice);
  const image = await sheet.getByLabel('Message', { exact: true }).screenshot();
  await sheet.getByLabel('Photos or screenshots').setInputFiles({
    name: 'notice.png', mimeType: 'image/png', buffer: image,
  });
  const guidance = sheet.getByLabel('What should the AI look for? (optional)');
  await guidance.fill('Use the cup invitation only.');
  await context.setOffline(true);
  await button(sheet, 'Save draft on this device').click();
  const draftURL = await sheet.getByRole('link', { name: 'Open saved draft' }).getAttribute('href');
  await context.setOffline(false);
  await page.goto(draftURL);
  await expect(sheet.locator('[data-source-caption]')).toHaveText(notice);
  await expect(sheet.locator('textarea:visible')).toHaveCount(1);
  const source = sheet.getByRole('img', { name: 'notice.png' });
  await expect.poll(() => source.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  await expect(guidance).toHaveValue('Use the cup invitation only.');
  await button(sheet, 'Send to Anthropic and review').click();
  await expect(sheet.locator('.review-item')).toContainText('Winter Cup', { timeout: 45_000 });
  await button(sheet, 'Apply reviewed changes').click();
  await expect(page.getByRole('status')).toContainText('Review saved');
  await page.goto('/?calendar=day&date=2026-12-17');
  await expect(page.locator('.planner-agenda')).toContainText('Winter Cup');
});

test('two phones share edits and keep an offline conflict until the caregiver resolves it before switching households', async ({ browser, page }) => {
  test.skip(process.env.RUN_HOUSEHOLD_PHONE !== '1', 'Uses the local Firebase emulator suite.');
  test.setTimeout(150_000);
  expect(origin).toBe('http://localhost:15000');
  const second = await browser.newContext({ ...devices['Pixel 7'], baseURL: origin });
  const caregiver = await second.newPage();
  const run = randomUUID();
  const email = 'caregiver-' + run + '@example.com';
  const household = 'Relay household ' + run.slice(0, 6);
  const secondHouse = 'Caregiver household ' + run.slice(0, 6);
  const title = 'Family relay practice';
  try {
    await signUp(page, 'owner-' + run + '@example.com');
    const houseId = await newHousehold(page, household);
    await openSettings(page, 'family');
    await dialog(page).locator('[data-action=people]').click();
    await button(dialog(page), 'Add family member').click();
    await dialog(page).getByLabel('Name', { exact: true }).fill('Robin’s grandparent');
    await dialog(page).getByLabel('Profile', { exact: true }).selectOption('adult');
    await button(dialog(page), 'Add family member').click();
    await expect(dialog(page).getByRole('button', { name: /Robin’s grandparent Adult/ })).toBeVisible();
    await dialog(page).getByRole('button', { name: /Invite an adult/ }).click();
    const inviteForm = dialog(page).locator('form[data-form=invite]');
    await inviteForm.getByLabel('Email address').fill(email);
    await inviteForm.getByLabel('Access').selectOption('adult');
    await button(inviteForm, 'Create invitation').click();
    const link = dialog(page).getByRole('textbox', { name: 'Link or address' });
    await expect(link).toBeVisible();
    const inviteURL = await link.inputValue();
    expect(new URL(inviteURL).origin).toBe(origin);
    await signUp(caregiver, email, inviteURL);
    // Both destinations must be legitimate memberships for the blocked switch to exercise the edit guard.
    await caregiver.goto('/');
    const secondHouseId = await newHousehold(caregiver, secondHouse);
    const secondHousePath = '/?household=' + secondHouseId;
    await caregiver.goto(inviteURL);
    await button(dialog(caregiver), 'I verified my email').or(button(dialog(caregiver), 'Accept invitation')).waitFor();
    if (await button(dialog(caregiver), 'I verified my email').isVisible())
      await button(dialog(caregiver), 'I verified my email').click();
    await button(dialog(caregiver), 'Accept invitation').click();
    await expect(caregiver.locator('.household-name')).toHaveText(household);
    await expect(caregiver.locator('.filter').filter({ hasText: 'Robin’s grandparent' })).toBeVisible();
    for (const [type, name] of [['possible', 'Possible events'], ['matches', 'Matches']]) {
      await openSettings(caregiver, 'connections');
      await dialog(caregiver).locator('[data-action=feeds]').click();
      const subscription = dialog(caregiver).locator('form[data-form=feed]');
      await subscription.getByLabel('Calendar', { exact: true }).selectOption(type);
      await expect(subscription.getByLabel('Club', { exact: true })).toBeVisible();
      await expect(subscription.getByLabel('Team', { exact: true })).toBeVisible();
      await expect(subscription.getByLabel('Whose shifts')).toBeHidden();
      await button(subscription, 'Create private link').click();
      const calendarURL = await dialog(caregiver).getByLabel('Link or address').inputValue();
      expect(new URL(calendarURL).origin).toBe(origin);
      const feedBody = await caregiver.request.get(calendarURL);
      expect(await feedBody.text()).toContain('X-WR-CALNAME:' + name);
      await button(dialog(caregiver), 'Close').click();
    }

    await button(dialog(page), 'Close').click();
    await page.locator('#content button[data-action=add]').click();
    await button(dialog(page), 'Describe an event').click();
    await useOnDeviceReader(dialog(page));
    await dialog(page).getByLabel('What’s happening?').fill('Today there is a party for Robin in South field');
    await button(dialog(page), 'Fill in details').click();
    const editor = dialog(page).locator('form[data-form=edit]');
    await expect(editor.getByLabel('Event name')).toHaveValue('Party');
    await expect(editor.getByLabel('Robin', { exact: true })).toBeChecked();
    await expect(editor.getByLabel('Place', { exact: true })).toHaveValue('South field');
    await expect(editor.getByLabel('Date', { exact: true })).toHaveValue(new Date().toISOString().slice(0, 10));
    await editor.getByLabel('Event name').fill(title);
    const write = page.waitForResponse((r) => /\/api\/households\/[^/]+\/records\/events\/[^/]+$/.test(r.url()) && r.request().method() === 'POST');
    await editor.locator('button[type=submit]').click();
    const eventResponse = await write;
    expect(eventResponse.ok(), await eventResponse.text()).toBeTruthy();
    const eventId = new URL(eventResponse.url()).pathname.split('/').pop();
    const eventPath = '/?household=' + houseId + '&event=' + eventId;
    await expect(caregiver.locator('main')).toContainText(title);
    await Promise.all([page.goto(eventPath), caregiver.goto(eventPath)]);
    const firstSheet = dialog(page), secondSheet = dialog(caregiver);
    await expect(firstSheet.getByRole('heading', { name: title })).toBeVisible();
    await expect(secondSheet.getByRole('heading', { name: title })).toBeVisible();

    // Leave the form open across the other adult’s edit. Saving one field must preserve the RSVP.
    await secondSheet.locator('[data-action=edit][data-value=events]').click();
    await secondSheet.getByLabel('Place', { exact: true }).fill('North field');
    await button(firstSheet, 'Going').click();
    await button(secondSheet, 'Save changes').click();
    await expect(firstSheet).toContainText('North field');
    await expect(button(firstSheet, 'Going')).toHaveAttribute('aria-pressed', 'true');
    await caregiver.goto(eventPath);
    await expect(button(secondSheet, 'Going')).toHaveAttribute('aria-pressed', 'true');

    await openSettings(caregiver, 'device');
    await secondSheet.locator('[data-action=devices]').click();
    await button(secondSheet, 'Trust this device').click();
    await expect(button(secondSheet, 'Remove saved household data')).toBeVisible();
    await caregiver.goto(eventPath);
    await expect(secondSheet).toContainText('North field');
    await caregiver.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    });
    await second.setOffline(true);
    await caregiver.reload();
    await expect(secondSheet).toContainText('North field');
    await expect(button(secondSheet, 'Going')).toHaveAttribute('aria-pressed', 'true');
    await openSettings(caregiver, 'device');
    await secondSheet.locator('[data-action=devices]').click();
    await expect(button(secondSheet, 'Remove saved household data')).toBeVisible();
    await caregiver.goto(eventPath);
    await expect(secondSheet).toContainText('North field');
    await button(secondSheet, 'Maybe').click();
    await editVenue(caregiver, 'East field');
    await editVenue(page, 'West field');
    // Wait for the online owner's venue change to commit before reconnecting the caregiver's phone.
    await page.goto(eventPath);
    await expect(firstSheet).toContainText('West field');
    await second.setOffline(false);
    await expect(button(firstSheet, 'Maybe')).toHaveAttribute('aria-pressed', 'true', { timeout: 25_000 });
    await openSettings(caregiver);
    await expect(secondSheet.locator('[data-action=conflicts]')).toBeVisible({ timeout: 25_000 });
    await openSettings(caregiver, 'family');
    await secondSheet.locator('[data-action=signout]').click();
    await expect(secondSheet.locator('.error-line')).toContainText(/conflict/i);
    await openSettings(caregiver, 'device');
    await secondSheet.locator('[data-action=devices]').click();
    await button(secondSheet, 'Remove saved household data').click();
    await expect(secondSheet.locator('.error-line')).toContainText(/conflict/i);

    await caregiver.goto(inviteURL);
    await button(secondSheet, 'Use a different account').click();
    await expect(secondSheet.locator('.error-line')).toContainText(/conflict/i);
    await expect(caregiver.locator('.household-name')).toHaveText(household);
    await expect(caregiver).toHaveURL(inviteURL);

    await caregiver.goto(secondHousePath);
    await expect(secondSheet).toContainText(/conflict/i);
    await expect(caregiver.locator('.household-name')).toHaveText(household);
    // Reopening the original household must restore the local draft alongside the server value.
    await caregiver.goto(eventPath);
    await expect(secondSheet).toContainText('West field');
    await button(secondSheet, 'Close').click();
    await caregiver.locator('main [data-action=conflicts]').click();
    await expect(secondSheet).toContainText('East field');
    await expect(secondSheet).toContainText('West field');
    // The conflict sheet compares against West even after a newer saved venue reaches the agenda.
    await editVenue(page, 'South stadium');
    await expect(caregiver.locator('main')).toContainText('South stadium');
    await expect(secondSheet.locator('.conflict-fields del')).toHaveText('West field');
    await button(secondSheet, 'Apply my edit').click();
    await expect(secondSheet.locator('.conflict-fields del')).toHaveText('South stadium');
    await expect(secondSheet.locator('.conflict-fields')).toContainText('East field');
    await page.goto(eventPath);
    await expect(firstSheet).toContainText('South stadium');
    await button(secondSheet, 'Keep latest').click();
    await expect(secondSheet).toContainText('No conflicts');
    await caregiver.goto(eventPath);
    await expect(secondSheet).toContainText('South stadium');
    await expect(button(secondSheet, 'Maybe')).toHaveAttribute('aria-pressed', 'true');

    await openSettings(page, 'family');
    await firstSheet.locator('[data-action=people]').click();
    await button(firstSheet, 'Manage').click();
    await button(firstSheet, 'Set read-only access').click();
    await button(firstSheet, 'Change access').click();
    await expect(page.getByRole('status')).toContainText('Household access updated');
    await caregiver.goto('/?household=' + houseId + '&calendar=day');
    await expect(caregiver.locator('.household-name')).toHaveText(household);
    await expect(button(caregiver, 'Calendar settings')).toBeVisible();
    await expect(button(caregiver, 'Add to the schedule')).toHaveCount(0);
    await button(caregiver, 'Calendar settings').click();
    await secondSheet.getByLabel('Week starts on').selectOption('sunday');
    await button(secondSheet, 'Close').click();

    await caregiver.goto(secondHousePath);
    await expect(caregiver.locator('.household-name')).toHaveText(secondHouse);
    await expect(caregiver.locator('body')).not.toContainText(title);
    await expect(caregiver.locator('main [data-action=conflicts]')).toHaveCount(0);
    await caregiver.locator('.bottom-nav [data-id=calendar]').click();
    await expect(button(caregiver, 'Add to the schedule')).toBeVisible();
    await button(caregiver, 'Calendar settings').click();
    await expect(secondSheet.getByLabel('Week starts on')).toHaveValue('monday');
    await openSettings(caregiver, 'family');
    await secondSheet.locator('[data-action=signout]').click();
    await expect(button(caregiver, 'Continue with email')).toBeVisible();
    await signUp(caregiver, 'outsider-' + run + '@example.com');
    const otherHouse = 'Other household ' + run.slice(0, 6);
    await newHousehold(caregiver, otherHouse);
    await caregiver.goto(eventPath);
    await expect(secondSheet).toContainText('does not have access');
    await expect(caregiver.locator('.household-name')).toHaveText(otherHouse);
    await expect(caregiver.locator('body')).not.toContainText(title);
    await expect(caregiver.locator('body')).not.toContainText('South stadium');
  } finally {
    await second.close();
  }
});
