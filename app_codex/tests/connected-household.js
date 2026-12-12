import { expect } from '@playwright/test';

export const password = 'Phone-test-password-2026';
export const dialog = (page) => page.getByRole('dialog');
export const button = (page, name) => page.getByRole('button', { name, exact: true });

export async function verifyEmail(email, authOrigin = 'http://127.0.0.1:19099', project = 'demo-team-sheet') {
  // Consume the verification message emitted by the local Auth emulator.
  const codesURL = authOrigin + '/emulator/v1/projects/' + project + '/oobCodes';
  let code;
  await expect.poll(async () => {
    const response = await fetch(codesURL);
    expect(response.ok).toBeTruthy();
    const messages = (await response.json()).oobCodes || [];
    code = messages.find((m) => m.email === email && m.requestType === 'VERIFY_EMAIL')?.oobCode;
    return Boolean(code);
  }).toBe(true);
  const verified = await fetch(authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:update?key=demo', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ oobCode: code }),
  });
  expect(verified.ok, await verified.text()).toBeTruthy();
}

export async function submitAccount(page, email, mode) {
  const sheet = dialog(page);
  await sheet.getByLabel('Email', { exact: true }).fill(email);
  await sheet.getByLabel('Password').fill(password);
  await sheet.getByLabel('Account').selectOption(mode);
  await button(sheet, 'Continue').click();
}

export async function newHousehold(page, name) {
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

export async function openSettings(page, group) {
  if (await dialog(page).isVisible()) await button(dialog(page), 'Close').click();
  await page.locator('[data-action=settings]:visible').first().click();
  await expect(dialog(page).getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  if (group) await dialog(page).locator('[data-action=settings-group][data-id=' + group + ']').click();
}

export async function inviteCaregiver(page, email) {
  await openSettings(page, 'family');
  const sheet = dialog(page);
  await sheet.locator('[data-action=people]').click();
  await sheet.getByRole('button', { name: /Invite an adult/ }).click();
  return fillInvitation(page, email);
}

export async function fillInvitation(page, email) {
  const sheet = dialog(page);
  const form = sheet.locator('form[data-form=invite]');
  await form.getByLabel('Email address').fill(email);
  await button(form, 'Create invitation').click();
  const link = sheet.getByRole('textbox', { name: 'Link or address' });
  await expect(link).toBeVisible();
  const invitation = new URL(await link.inputValue());
  expect(invitation.origin).toBe(new URL(page.url()).origin);
  return invitation.href;
}
