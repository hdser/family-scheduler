import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { _android as android, expect } from '@playwright/test';
import { button, dialog, inviteCaregiver, newHousehold, openSettings, submitAccount, verifyEmail } from '../../tests/connected-household.js';

const serial = process.env.ANDROID_SERIAL;
if (!/^emulator-\d+$/.test(serial || '')) throw Error('Set ANDROID_SERIAL to a disposable Android 15 AOSP emulator.');
const apk = fileURLToPath(new URL('../../build/artifacts/family-team-sheet-local.apk', import.meta.url));
const pkg = 'app.family.teamsheet.local';
const browser = 'org.chromium.webview_shell';
const origin = 'http://localhost:15000';
const devices = await android.devices({ omitDriverInstall: true });
try {
  const device = devices.find(d => d.serial() === serial);
  if (!device) throw Error('Test emulator is unavailable: ' + serial);

  // The AOSP image routes the real app's browser intent to its built-in, debuggable browser.
  // Stop both processes between links so this exercises Android launch and Firebase persistence.
  async function launch(url) {
    await device.shell('am force-stop ' + browser);
    await device.shell('am force-stop ' + pkg);
    await expect.poll(() => device.webViews().some(v => v.pkg() === browser)).toBe(false);
    let intent = '-a android.intent.action.MAIN';
    if (url) {
      expect(new URL(url).origin).toBe(origin);
      if (url.includes("'")) throw Error('Unexpected quote in test link.');
      intent = "-a android.intent.action.VIEW -d '" + url + "'";
    }
    await device.shell('am start -W -n ' + pkg + '/app.family.teamsheet.BoardActivity ' + intent);
    const view = await device.webView({ pkg: browser }, { timeout: 30_000 });
    const page = await view.page();
    page.setDefaultTimeout(15_000);
    await expect(page).toHaveURL(url || origin + '/');
    return page;
  }

  await device.installApk(apk);
  await device.shell('input keyevent KEYCODE_WAKEUP');
  await device.shell('wm dismiss-keyguard');
  let page = await launch();
  const run = randomUUID();
  const household = 'Android test family ' + run.slice(0, 8);
  const eventTitle = 'Family library afternoon';
  const recipient = 'android-guest-' + run + '@example.com';

  await button(page, 'Continue with email').click();
  await submitAccount(page, 'android-owner-' + run + '@example.com', 'create');
  const householdId = await newHousehold(page, household);
  await page.locator('#content button[data-action=add]').click();
  let sheet = dialog(page);
  await button(sheet, 'Enter details').click();
  await sheet.getByLabel('Event name').fill(eventTitle);
  await sheet.getByLabel('Robin', { exact: true }).check();
  await button(sheet, 'Add event').click();
  await expect(sheet.getByRole('heading', { name: eventTitle, exact: true })).toBeVisible();
  const eventURL = new URL(page.url());
  expect(eventURL.searchParams.get('event')).toBeTruthy();
  expect(eventURL.searchParams.get('household')).toBe(householdId);
  const invitation = await inviteCaregiver(page, recipient);

  page = await launch(invitation);
  await button(dialog(page), 'Use a different account').click();
  await button(page, 'Continue with email').click();
  await submitAccount(page, recipient, 'create');
  await expect(page.locator('main')).toContainText(recipient);
  await verifyEmail(recipient);
  await button(page, 'I verified my email').click();
  await button(page, 'Accept invitation').click();
  await expect(page.locator('.household-name')).toHaveText(household);

  page = await launch(eventURL.href);
  sheet = dialog(page);
  await expect(sheet.getByRole('heading', { name: eventTitle, exact: true })).toBeVisible();
  await button(sheet, 'Going').click();
  await expect(button(sheet, 'Going')).toHaveAttribute('aria-pressed', 'true');
  page = await launch(eventURL.href);
  await expect(button(dialog(page), 'Going')).toHaveAttribute('aria-pressed', 'true');
  await openSettings(page);
  await dialog(page).locator('[data-action=signout]').click();
  await expect(button(page, 'Continue with email')).toBeVisible();
  console.log('Connected Android passed: household creation, event save, copied invitation, caregiver switch and verification, and a cold event link with saved attendance.');
} finally {
  await Promise.all(devices.map(d => d.close()));
}
