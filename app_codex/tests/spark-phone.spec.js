import { randomUUID } from 'node:crypto';
import { devices, expect, test } from '@playwright/test';
import { button, dialog, inviteCaregiver, openSettings, password, submitAccount, verifyEmail } from './connected-household.js';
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
  await openSettings(page);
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

  await google.click();
  await addGoogleIdentity(page, guest);
  await expect(page).toHaveURL(invite);
  await expect(page.locator('main')).toContainText(guest);
  await button(page, 'Accept invitation').click();
  await expect(page.locator('.household-name')).toHaveText(home);
  await openSettings(page);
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
    await dialog(page).locator('[data-action=signout]').click();
    const google = button(page, 'Continue with Google');
    const [chooser] = await Promise.all([page.waitForEvent('popup'), google.click()]);
    const signin = page.waitForResponse(r => r.url().startsWith(authOrigin) && r.url().includes('accounts:signInWithIdp?'));
    await addGoogleIdentity(chooser, email);
    expect((await (await signin).json()).localId).toBe(localId);
    await expect(page.locator('.household-name')).toHaveText(home);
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
  await openSettings(page);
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
  await openSettings(page);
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
    const displayedLink = await inviteCaregiver(page, guestEmail);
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

    await openSettings(other);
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

    await openSettings(page);
    await first.locator('[data-action=people]').click();
    await button(first, 'Manage').click();
    await button(first, 'Set read-only access').click();
    await button(first, 'Change access').click();
    await expect(page.getByRole('status')).toContainText('Household access updated');
    await other.goto('/?household=' + initial.searchParams.get('household') + '&calendar=day');
    await expect(button(other, 'Calendar settings')).toBeVisible();
    await expect(button(other, 'Add to the schedule')).toHaveCount(0);
    await expect(other.locator('main')).toContainText(title);

    await openSettings(other);
    await second.locator('[data-action=signout]').click();
    await expect(button(other, 'Continue with email')).toBeVisible();
    await other.goto(eventLink);
    await button(other, 'Continue with email').click();
    await submitAccount(other, guestEmail, 'signin');
    await expect(second.getByRole('heading', { name: title })).toBeVisible();
    await expect(second).toContainText('East Arena');
    await openSettings(other);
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

test('a signed-out adult without a household can request deletion from the public page', async ({ page, request }) => {
  const email = 'deletion-' + randomUUID() + '@example.com';
  const signup = await request.post(authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo', {
    data: { email, password, returnSecureToken: true },
  });
  expect(signup.ok()).toBe(true);
  const account = await signup.json();
  await page.goto('/delete-account');
  await page.getByRole('link', { name: 'Open deletion request' }).click();
  await button(page, 'Continue with email').click();
  await submitAccount(page, email, 'signin');
  const sheet = dialog(page);
  await expect(sheet).toContainText(email);
  await button(sheet, 'Request account deletion').click();
  await button(sheet, 'Send request').click();
  const url = 'http://' + host + ':' + ports.firestore + '/v1/projects/' + projectId +
    '/databases/(default)/documents/deletionRequests/' + account.localId;
  await expect.poll(async () => (await request.get(url, { headers: { Authorization: 'Bearer owner' } })).status()).toBe(200);
  const saved = await (await request.get(url, { headers: { Authorization: 'Bearer owner' } })).json();
  expect(saved.fields.requestedAt.timestampValue).toBeTruthy();
  expect((await request.get(url, { headers: { Authorization: 'Bearer ' + account.idToken } })).status()).toBe(403);
});

test('a caregiver can return to their original household and clear its trusted offline copy on sign-out', async ({ page, browser }) => {
  const secondPhone = await browser.newContext({ ...devices['Pixel 7'], baseURL: origin });
  const run = randomUUID();
  const email = 'caregiver-' + run + '@example.com';
  const home = 'First family ' + run.slice(0, 6), otherHome = 'Second family ' + run.slice(0, 6);
  const savedHomes = () => page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('team-sheet-device-v1');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const read = db.transaction('records').objectStore('records').getAll();
      read.onsuccess = () => { db.close(); resolve(read.result.flatMap(row => row?.household?.name || [])); };
      read.onerror = () => { db.close(); reject(read.error); };
    };
  }));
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
    await openSettings(page);
    await expect(sheet.getByText('Switch household', { exact: true })).toBeVisible();
    await sheet.getByRole('button', { name: new RegExp(home) }).click();
    await expect(page.locator('.household-name')).toHaveText(home);
    await page.reload();
    await expect(page.locator('.household-name')).toHaveText(home);
    await openSettings(page);
    await expect(sheet.getByRole('button', { name: new RegExp(otherHome) })).toBeVisible();
    await sheet.locator('[data-action=devices]').click();
    await button(sheet, 'Trust this device').click();
    await expect.poll(savedHomes).toEqual([home]);
    await openSettings(page);
    await sheet.locator('[data-action=signout]').click();
    await expect(button(page, 'Continue with email')).toBeVisible();
    await expect.poll(savedHomes).toEqual([]);
    await page.reload();
    await expect(button(page, 'Continue with email')).toBeVisible();
    await expect(page.locator('body')).not.toContainText(home);
  } finally {
    await secondPhone.close();
  }
});
