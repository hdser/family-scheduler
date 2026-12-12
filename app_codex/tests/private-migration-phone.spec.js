import { randomUUID } from 'node:crypto';
import { devices, expect, test } from '@playwright/test';
import { button, dialog, openSettings, submitAccount, verifyEmail } from './connected-household.js';
import { authOrigin, origin, projectId } from './spark-emulators.js';
import artwork from '../web/icons/fictional-clubs.json' with { type: 'json' };

const localLogo = ['Handball', ['Unused Fictional Falcons'], artwork.l[0][2]];

const records = {
  people: { 'juno-fixture': { name: 'Juno Fixture', kind: 'child' } },
  clubs: { 'orchard-fixture': { name: 'Orchard Fixture', sport: 'Handball' } },
  events: { 'juno-cup-fixture': { title: 'Orchard Cup Fixture', start: '2031-02-04T09:00', meet: '08:15',
    personIds: ['juno-fixture'], club: 'orchard-fixture', attendBy: { 'juno-fixture': 'going' } } },
  routine: { 'practice-fixture': { label: 'Weekly practice', day: 2, start: '16:00', end: '17:00',
    personIds: ['juno-fixture'], club: 'orchard-fixture' } },
  timetable: { 'class-fixture': { label: 'Reading', day: 1, start: '11:00', end: '12:00', kind: 'school', person: 'juno-fixture' } },
  breaks: { 'break-fixture': { label: 'Midwinter break', from: '2031-02-10', to: '2031-02-16', who: ['juno-fixture'] } },
  todos: { 'reply-fixture': { title: 'Reply to the club', eventId: 'juno-cup-fixture', due: '2031-01-30', done: true } },
};

async function loadFictionalSchedule(page) {
  await openSettings(page, 'files');
  const sheet = dialog(page);
  await sheet.locator('[data-action=schedule-import]').click();
  await sheet.getByLabel('Schedule or logo file').setInputFiles({
    name: 'fictional-agenda.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'family-team-sheet', version: 1, records, logos: { v: 2, l: [localLogo] } })),
  });
  await button(sheet, 'Preview import').click();
  await button(sheet, 'Import').click();
  await expect(sheet).toContainText('7 schedule items added');
}

async function exportSchedule(page) {
  await openSettings(page, 'files');
  const [download] = await Promise.all([page.waitForEvent('download'), dialog(page).locator('[data-action=schedule-export]').click()]);
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  expect(result.records.events['juno-cup-fixture']).toMatchObject({ meet: '08:15', attendBy: { 'juno-fixture': 'going' } });
  expect(result.records.todos['reply-fixture']).toMatchObject({ done: true, eventId: 'juno-cup-fixture' });
  return result;
}

test('copying a legacy schedule to this phone preserves every collection and keeps the original account and household', async ({ page, browser }) => {
  const email = 'copy-' + randomUUID() + '@example.com', home = 'Fictional Larch Household';
  await page.goto('/');
  await button(page, 'Continue with email').click();
  await submitAccount(page, email, 'create');
  await expect(page.getByRole('heading', { name: 'Set up your household.' })).toBeVisible();
  await verifyEmail(email, authOrigin, projectId);
  const setup = page.locator('form[data-form=household]');
  await setup.getByLabel('Household name').fill(home);
  await setup.getByLabel('Time zone').fill('Europe/Stockholm');
  await button(setup, 'Create household').click();
  await expect(page.locator('.household-name')).toHaveText(home);
  await loadFictionalSchedule(page);
  const before = await exportSchedule(page);
  expect(before.logos.l).toContainEqual(localLogo);
  const sheet = dialog(page);
  await openSettings(page, 'family');
  await sheet.getByRole('button', { name: /^Copy to a private household/ }).click();
  await expect(sheet).toContainText('Your original Firebase household and sign-in account will still exist');
  await button(sheet, 'Create private copy').click();
  await expect(sheet).toBeHidden();
  expect(await exportSchedule(page)).toEqual(before);
  await openSettings(page, 'family');
  await sheet.locator('[data-action=private-access]').click();
  await expect(button(sheet, 'Share across phones')).toBeVisible();

  const independent = await browser.newContext({ ...devices['Pixel 7'], baseURL: origin });
  try {
    const original = await independent.newPage();
    await original.goto('/');
    await button(original, 'Continue with email').click();
    await submitAccount(original, email, 'signin');
    await expect(original.locator('.household-name')).toHaveText(home);
    const snapshot = await exportSchedule(original);
    expect(snapshot.records).toEqual(before.records);
    expect(snapshot.family).toEqual(before.family);
    expect(snapshot.logos?.l || []).not.toContainEqual(localLogo);
    await openSettings(original, 'family');
    await expect(dialog(original).getByRole('button', { name: /^Copy to a private household/ })).toBeVisible();
  } finally { await independent.close(); }
});

test('enabling encrypted sharing preserves the local schedule and a fresh phone restores it from the owner recovery code', async ({ page, browser }) => {
  const home = 'Fictional Cedar Household';
  await page.goto('/');
  await button(page, 'Create a private household').click();
  const sheet = dialog(page);
  await sheet.getByLabel('Household name').fill(home);
  await sheet.getByLabel('Time zone').fill('Europe/Stockholm');
  await expect(sheet.getByLabel('On this device')).toBeChecked();
  await button(sheet, 'Create household').click();
  await expect(page.locator('.household-name')).toHaveText(home);
  await loadFictionalSchedule(page);
  const before = await exportSchedule(page);
  expect(before.logos.l).toContainEqual(localLogo);
  await openSettings(page, 'family');
  await sheet.locator('[data-action=private-access]').click();
  await button(sheet, 'Share across phones').click();
  await button(sheet, 'Create shared copy').click();
  await expect(sheet.getByRole('heading', { name: 'Save your recovery link' })).toBeVisible();
  await button(sheet, 'Show recovery link').click();
  const link = await sheet.getByLabel('Private link', { exact: true }).inputValue();
  await sheet.getByText('Use an access code instead', { exact: true }).click();
  const code = await sheet.getByLabel('Access code', { exact: true }).inputValue();
  expect(new URL(link).hash).toBe('#family=' + code);
  expect(await exportSchedule(page)).toEqual(before);

  const fresh = await browser.newContext({ ...devices['Pixel 7'], baseURL: origin });
  try {
    const restored = await fresh.newPage(), requests = [];
    restored.on('request', request => requests.push(request.url()));
    await restored.goto('/');
    await button(restored, 'Open a private household').click();
    await dialog(restored).getByLabel('Private link or access code').fill(code);
    await button(dialog(restored), 'Open household').click();
    await expect(restored.locator('.household-name')).toHaveText(home);
    const snapshot = await exportSchedule(restored);
    expect(snapshot.records).toEqual(before.records);
    expect(snapshot.family).toEqual(before.family);
    expect(snapshot.logos?.l || []).not.toContainEqual(localLogo);
    await openSettings(restored, 'family');
    await dialog(restored).locator('[data-action=private-access]').click();
    await expect(button(dialog(restored), 'Show recovery link')).toBeVisible();
    expect(requests.some(url => url.includes(code) || url.includes('juno-cup-fixture'))).toBe(false);
  } finally { await fresh.close(); }
});
