import { randomUUID } from 'node:crypto';
import { devices, expect, test } from '@playwright/test';

test.use({ actionTimeout: 12_000 });
const origin = process.env.TS_TEST_URL;
const authOrigin = 'http://127.0.0.1:19099';
const password = 'Phone-test-password-2026';
const dialog = (page) => page.getByRole('dialog');
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function signUp(page, email, invitePath) {
  await page.goto(invitePath || '/');
  await button(page, 'Continue with email').click();
  const sheet = dialog(page);
  await sheet.getByLabel('Email', { exact: true }).fill(email);
  await sheet.getByLabel('Password').fill(password);
  await sheet.getByLabel('Account').selectOption('create');
  await button(sheet, 'Continue').click();
  await expect(page.getByRole('heading', { name: invitePath ? 'Join a household.' : 'Set up your household.' })).toBeVisible();

  // Consume the verification message emitted by the local Auth emulator.
  const codesURL = authOrigin + '/emulator/v1/projects/demo-team-sheet/oobCodes';
  let code;
  await expect.poll(async () => {
    const response = await page.request.get(codesURL);
    expect(response.ok()).toBeTruthy();
    const messages = (await response.json()).oobCodes || [];
    code = messages.find((m) => m.email === email && m.requestType === 'VERIFY_EMAIL')?.oobCode;
    return Boolean(code);
  }).toBe(true);
  const verified = await page.request.post(authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:update?key=demo', {
    data: { oobCode: code },
  });
  expect(verified.ok(), await verified.text()).toBeTruthy();
}

async function newHousehold(page, name) {
  const signup = page.locator('form[data-form="household"]');
  await signup.getByLabel('Household name').fill(name);
  await signup.locator('[name=children]').fill('Robin');
  await signup.getByLabel('Time zone').fill('UTC');
  const response = page.waitForResponse((r) => r.url().endsWith('/api/households') && r.request().method() === 'POST');
  await button(signup, 'Create household').click();
  const created = await response;
  expect(created.ok(), await created.text()).toBeTruthy();
  await expect(page.locator('.household-name')).toHaveText(name);
  return (await created.json()).householdId;
}

async function openSettings(page) {
  if (await dialog(page).isVisible()) await button(dialog(page), 'Close').click();
  await button(page, 'Household settings').click();
  await expect(dialog(page).getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
}

async function editVenue(page, venue) {
  const sheet = dialog(page);
  await sheet.locator('button[data-action="edit"][data-value="events"]').click();
  await sheet.getByLabel('Place', { exact: true }).fill(venue);
  await button(sheet, 'Save changes').click();
}

test('a described weekly series survives a connected save and opens its last occurrence', async ({ page }) => {
  test.skip(process.env.RUN_HOUSEHOLD_PHONE !== '1', 'Uses the local Firebase emulator suite.');
  expect(origin).toBe('http://127.0.0.1:15000');
  await signUp(page, 'weekly-' + randomUUID() + '@example.com');
  await newHousehold(page, 'Fictional practice household');
  await page.locator('#content button[data-action=add]').click();
  const sheet = dialog(page);
  await button(sheet, 'Describe an event').click();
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
  expect(origin).toBe('http://127.0.0.1:15000');
  const run = randomUUID();
  await signUp(page, 'import-' + run + '@example.com');
  await newHousehold(page, 'Screenshot family ' + run.slice(0, 6));
  const sheet = dialog(page);
  await page.locator('.bottom-nav [data-id="calendar"]').click();
  await button(page, 'Add to the schedule').click();
  await button(sheet, 'Import an image').click();
  await expect(sheet.getByLabel('Content', { exact: true })).toHaveCount(0);
  const notice = 'Fixture: Winter Cup, 2026-12-17 at 09:00 at North Arena.';
  await sheet.getByText('Paste a message', { exact: true }).click();
  await sheet.getByLabel('Message', { exact: true }).fill(notice);
  const image = await sheet.getByLabel('Message', { exact: true }).screenshot();
  await sheet.getByLabel('Photos or screenshots').setInputFiles({
    name: 'notice.png', mimeType: 'image/png', buffer: image,
  });
  await context.setOffline(true);
  await button(sheet, 'Save draft on this device').click();
  const draftURL = await sheet.getByRole('link', { name: 'Open saved draft' }).getAttribute('href');
  await context.setOffline(false);
  await page.goto(draftURL);
  await expect(sheet.getByLabel('Message', { exact: true })).toHaveValue(notice);
  const source = sheet.getByRole('img', { name: 'notice.png' });
  await expect.poll(() => source.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  await button(sheet, 'Read and review').click();
  await expect(sheet.locator('.review-item')).toContainText('Winter Cup', { timeout: 45_000 });
  await button(sheet, 'Apply reviewed changes').click();
  await expect(page.getByRole('status')).toContainText('Review saved');
  await page.goto('/?calendar=day&date=2026-12-17');
  await expect(page.locator('.planner-agenda')).toContainText('Winter Cup');
});

test('two phones share edits and keep an offline conflict until the caregiver resolves it before switching households', async ({ browser, page }) => {
  test.skip(process.env.RUN_HOUSEHOLD_PHONE !== '1', 'Uses the local Firebase emulator suite.');
  test.setTimeout(150_000);
  expect(origin).toBe('http://127.0.0.1:15000');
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
    await openSettings(page);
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
    const invite = new URL(await link.inputValue());
    const invitePath = invite.pathname + invite.search;
    await signUp(caregiver, email, invitePath);
    // Both destinations must be legitimate memberships for the blocked switch to exercise the edit guard.
    await caregiver.goto('/');
    const secondHouseId = await newHousehold(caregiver, secondHouse);
    const secondHousePath = '/?household=' + secondHouseId;
    await caregiver.goto(invitePath);
    await button(dialog(caregiver), 'I verified my email').or(button(dialog(caregiver), 'Accept invitation')).waitFor();
    if (await button(dialog(caregiver), 'I verified my email').isVisible())
      await button(dialog(caregiver), 'I verified my email').click();
    await button(dialog(caregiver), 'Accept invitation').click();
    await expect(caregiver.locator('.household-name')).toHaveText(household);
    await expect(caregiver.locator('.filter').filter({ hasText: 'Robin’s grandparent' })).toBeVisible();
    for (const [type, name] of [['possible', 'Possible events'], ['matches', 'Matches']]) {
      await openSettings(caregiver);
      await dialog(caregiver).locator('[data-action=feeds]').click();
      const subscription = dialog(caregiver).locator('form[data-form=feed]');
      await subscription.getByLabel('Calendar', { exact: true }).selectOption(type);
      await expect(subscription.getByLabel('Club', { exact: true })).toBeVisible();
      await expect(subscription.getByLabel('Team', { exact: true })).toBeVisible();
      await expect(subscription.getByLabel('Whose shifts')).toBeHidden();
      await button(subscription, 'Create private link').click();
      const cal = new URL(await dialog(caregiver).getByLabel('Link or address').inputValue());
      const feedBody = await caregiver.request.get(cal.pathname);
      expect(await feedBody.text()).toContain('X-WR-CALNAME:' + name);
      await button(dialog(caregiver), 'Close').click();
    }

    await button(dialog(page), 'Close').click();
    await page.locator('#content button[data-action=add]').click();
    await button(dialog(page), 'Describe an event').click();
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

    await openSettings(caregiver);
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
    await openSettings(caregiver);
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
    await secondSheet.locator('[data-action=signout]').click();
    await expect(secondSheet.locator('.error-line')).toContainText(/conflict/i);
    await secondSheet.locator('[data-action=devices]').click();
    await button(secondSheet, 'Remove saved household data').click();
    await expect(secondSheet.locator('.error-line')).toContainText(/conflict/i);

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

    await openSettings(page);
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
    await openSettings(caregiver);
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
