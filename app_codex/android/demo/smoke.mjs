import { _android as android, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { verifyWeeklyTraining } from '../../tests/weekly-journey.js';

const pkg = 'app.family.teamsheet.demo';
const apk = fileURLToPath(new URL('../../build/artifacts/family-team-sheet-demo.apk', import.meta.url));
const serial = process.env.ANDROID_SERIAL;
const previousApk = process.env.ANDROID_PREVIOUS_DEMO_APK;
if (!serial?.startsWith('emulator-')) throw Error('Set ANDROID_SERIAL to a running test emulator.');
const devices = await android.devices({ omitDriverInstall: true });
const device = devices.find((candidate) => candidate.serial() === serial);
if (!device) throw Error('Test emulator is unavailable: ' + serial);
const shell = async (command) => (await device.shell(command)).toString().trim();
const airplane = await shell('settings get global airplane_mode_on');
const priorNightMode = (await shell('cmd uimode night')).match(/Night mode: (yes|no|auto|custom)\b/)?.[1];
const start = async () => {
  await shell('am start -n ' + pkg + '/.DemoActivity');
  const view = await device.webView({ pkg }, { timeout: 30000 });
  const page = await view.page();
  page.setDefaultTimeout(15000);
  await page.emulateMedia({ colorScheme: null });
  await expect(page.locator('.hero')).toContainText('Autumn Cup', { timeout: 25000 });
  await expect(page.locator('.sync-banner[role=alert]')).toHaveCount(0);
  return page;
};
const forceStop = async () => {
  await shell('am force-stop ' + pkg);
  await expect.poll(() => device.webViews().some((view) => view.pkg() === pkg)).toBe(false);
};

async function changeVenue(page, venue) {
  const dialog = page.getByRole('dialog');
  await dialog.locator('[data-action=edit][data-value=events]').click();
  const place = dialog.getByLabel('Place', { exact: true });
  const before = await place.inputValue();
  await place.fill(venue);
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(dialog).toContainText(venue);
  return before;
}

async function prepareUpgrade() {
  await device.installApk(resolve(previousApk));
  await forceStop();
  const page = await start();
  await page.locator('[data-action=person][data-id=alva]').click();
  await page.locator('.hero').getByRole('button', { name: 'Details', exact: true }).click();
  const maybe = page.getByRole('button', { name: 'Maybe', exact: true });
  await maybe.click();
  await expect(maybe).toHaveAttribute('aria-pressed', 'true');
  const originalVenue = await changeVenue(page, 'East gate on the test phone');
  await forceStop();
  return originalVenue;
}

async function capture(page, path) {
  await mkdir(dirname(path), { recursive: true });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  // Wait for WebView to paint before capturing Android's full display.
  await page.screenshot();
  await device.screenshot({ path });
}

try {
  await shell('input keyevent KEYCODE_WAKEUP');
  await shell('wm dismiss-keyguard');
  if (priorNightMode) await shell('cmd uimode night no');
  await shell('cmd connectivity airplane-mode enable');
  if (await shell('settings get global airplane_mode_on') !== '1') throw Error('Airplane mode was not enabled.');
  const previousVenue = previousApk ? await prepareUpgrade() : null;
  await device.installApk(apk);
  await forceStop();
  let page = await start();
  if (previousApk) {
    await expect(page.locator('[data-action=person][data-id=alva]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.hero')).toContainText('East gate on the test phone');
    await page.locator('.hero').getByRole('button', { name: 'Details', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Maybe', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await changeVenue(page, previousVenue);
    if (await page.getByRole('dialog').isVisible()) await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.locator('.bottom-nav [data-id="today"]').click();
    await page.locator('[data-action=person][data-id=all]').click();
    console.log('An in-place Android update retained the selected person, offline venue change and attendance.');
  }
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(247, 248, 250)');
  await expect(page.locator('.bottom-nav [data-action=nav]')).toHaveCount(3);
  const [add, navigation] = await Promise.all([
    page.locator('#content .add-main').boundingBox(),
    page.locator('.bottom-nav').boundingBox(),
  ]);
  expect(add.width).toBeGreaterThanOrEqual(48);
  expect(add.height).toBeGreaterThanOrEqual(48);
  expect(add.y + add.height).toBeLessThanOrEqual(navigation.y);
  await expect(page.locator('.hero-states [data-event-state=clash]')).toContainText('Clash');
  if (process.argv[2]) {
    const path = resolve(process.argv[2]);
    await capture(page, path);
  }
  await page.locator('.bottom-nav [data-id="calendar"]').click();
  await expect(page.getByRole('heading', { name: 'Calendar', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Day', exact: true }).click();
  const settingsButton = page.getByRole('button', { name: 'Calendar settings', exact: true });
  const settings = page.getByRole('dialog', { name: 'Calendar settings', exact: true });
  await settingsButton.click();
  const weekStart = settings.getByLabel('Week starts on', { exact: true });
  const hours = settings.getByLabel('Timeline hours', { exact: true });
  const possible = settings.getByLabel('Show possible events', { exact: true });
  const cancelled = settings.getByLabel('Show cancelled or skipped events', { exact: true });
  await expect(weekStart).toHaveValue('monday');
  await expect(hours).toHaveValue('fit');
  await expect(possible).toBeChecked();
  await expect(cancelled).toBeChecked();
  await weekStart.selectOption('sunday');
  await hours.selectOption('full');
  await possible.uncheck();
  await cancelled.uncheck();
  await settings.getByRole('button', { name: 'Calendar subscriptions', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Calendar subscriptions' })).toBeVisible();
  await shell('input keyevent KEYCODE_BACK');
  await expect(settings).toBeVisible();
  await shell('input keyevent KEYCODE_BACK');
  await expect(settings).toBeHidden();
  await expect(page.locator('.time-planner .hour-tick')).toHaveCount(24);
  await expect(page.locator('.week-strip button').first()).toHaveAttribute('data-id', '2026-10-11');
  await page.reload();
  await settingsButton.click();
  await expect(weekStart).toHaveValue('sunday');
  await expect(hours).toHaveValue('full');
  await expect(possible).not.toBeChecked();
  await expect(cancelled).not.toBeChecked();
  await weekStart.selectOption('monday');
  await hours.selectOption('fit');
  await possible.check();
  await cancelled.check();
  await settings.getByRole('button', { name: 'Close', exact: true }).click();
  async function chooseCategories(...names) {
    await settingsButton.click();
    const categories = settings.getByRole('group', { name: 'Calendar categories' });
    for (const name of names) await categories.getByRole('button', { name, exact: true }).click();
    await settings.getByRole('button', { name: 'Close', exact: true }).click();
  }
  await chooseCategories('All');
  const day = page.locator('.time-planner[data-period=day]');
  const saturday = '[data-date="2026-10-17"]';
  const cup = day.locator('.planner-day-column' + saturday + ' .planner-block[data-id="ev-20261017-northside-cup"]');
  await expect(cup).toContainText('Autumn Cup');
  await expect(day.locator('.planner-now')).toBeAttached();
  const week = page.locator('.time-planner[data-period=week]');
  const imageDir = process.argv[2] ? dirname(resolve(process.argv[2])) : null;
  if (imageDir) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await capture(page, join(imageDir, 'calendar.png'));
    await settingsButton.click();
    await expect(settings.getByRole('group', { name: 'Calendar categories' })).toBeVisible();
    await capture(page, join(imageDir, 'calendar-settings.png'));
    await settings.getByRole('button', { name: 'Close', exact: true }).click();
    await day.evaluate((grid) => grid.scrollIntoView({ block: 'start' }));
    await capture(page, join(imageDir, 'calendar-day-offline-apk.png'));
  }
  await cup.click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Autumn Cup' })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(week.locator('.planner-day-column')).toHaveCount(7);
  await expect(week.locator('.planner-state-key, .calendar-legend')).toHaveCount(0);
  await settingsButton.click();
  await settings.getByText('Calendar legend', { exact: true }).click();
  await expect(settings.locator('.calendar-legend .state-word', { hasText: 'Clash' })).toBeVisible();
  await settings.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(week.locator('[data-action=planner-day][data-id="2026-10-12"]')).toBeVisible();
  if (imageDir) {
    await week.evaluate((grid) => window.scrollTo(0, grid.getBoundingClientRect().top + scrollY - 54));
    await capture(page, join(imageDir, 'calendar-week-offline-apk.png'));
  }
  await chooseCategories('School');
  await expect(week.locator('.planner-block.kind-school').first()).toBeAttached();
  await chooseCategories('All', 'Work');
  await expect(week.locator('.planner-block.kind-work').first()).toBeAttached();
  await chooseCategories('All');
  await week.locator('[data-action=planner-day][data-id="2026-10-17"]').click();
  await expect(cup).toBeVisible();
  await page.locator('.bottom-nav [data-id="today"]').click();
  await page.locator('.hero').getByRole('button', { name: 'Details', exact: true }).click();
  const going = page.getByRole('button', { name: 'Going', exact: true });
  const answer = await going.getAttribute('aria-pressed') === 'true' ? 'Maybe' : 'Going';
  const chosen = page.getByRole('button', { name: answer, exact: true });
  await chosen.click();
  await expect(chosen, 'The edit is acknowledged on the first launch').toHaveAttribute('aria-pressed', 'true');
  await forceStop();
  page = await start();
  await page.locator('.hero').getByRole('button', { name: 'Details', exact: true }).click();
  await expect(page.getByRole('button', { name: answer, exact: true }), 'Acknowledged attendance survives process restart').toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Add to the schedule' }).click();
  const sheet = page.getByRole('dialog');
  const choices = page.getByRole('dialog', { name: 'Add to calendar', exact: true });
  await expect(choices.locator('.sheet-body button')).toHaveCount(3);
  await expect(choices.getByRole('textbox')).toHaveCount(0);
  for (const name of ['Describe an event', 'Enter details', 'Import an image']) {
    const option = choices.getByRole('button', { name, exact: true });
    await expect(option).toBeInViewport();
    expect((await option.boundingBox()).height).toBeGreaterThanOrEqual(48);
  }
  if (imageDir) {
    await choices.getByRole('heading', { name: 'Add to calendar' }).hover();
    await capture(page, join(imageDir, 'add-to-calendar.png'));
  }
  await choices.getByRole('button', { name: 'Enter details', exact: true }).click();
  await expect(sheet.getByLabel('Event name')).toBeVisible();
  await shell('input keyevent KEYCODE_BACK');
  await expect(choices).toBeVisible();
  await choices.getByRole('button', { name: 'Import an image', exact: true }).click();
  await expect(sheet.getByLabel('Photos or screenshots')).toBeVisible();
  await shell('input keyevent KEYCODE_BACK');
  await expect(choices).toBeVisible();
  await choices.getByRole('button', { name: 'Describe an event', exact: true }).click();
  await sheet.getByLabel('What’s happening?').fill('Tomorrow there is a party for Alva from 5pm to 8pm in Lönnvik');
  if (imageDir) {
    await sheet.getByLabel('What’s happening?').blur();
    await capture(page, join(imageDir, 'describe-event.png'));
  }
  await sheet.getByRole('button', { name: 'Fill in details' }).click();
  await expect(sheet.getByRole('heading', { name: 'Review event' })).toBeVisible();
  await expect(sheet.getByLabel('Event name')).toHaveValue('Party');
  await expect(sheet.getByLabel('Date', { exact: true })).toHaveValue('2026-10-18');
  await expect(sheet.getByLabel('Start time')).toHaveValue('17:00');
  await expect(sheet.getByLabel('End time', { exact: true })).toHaveValue('20:00');
  await expect(sheet.getByLabel('Place', { exact: true })).toHaveValue('Lönnvik');
  await expect(sheet.getByLabel('Alva', { exact: true })).toBeChecked();
  if (imageDir) await capture(page, join(imageDir, 'review-event.png'));
  await sheet.getByRole('button', { name: 'Add event' }).click();
  await expect(sheet.getByRole('heading', { name: 'Party', exact: true })).toBeVisible();
  await page.reload();
  await expect(sheet.getByRole('heading', { name: 'Party', exact: true })).toBeVisible();
  await expect(sheet).toContainText('Lönnvik');
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await verifyWeeklyTraining(page, imageDir && (() => capture(page, join(imageDir, 'review-series.png'))));
  if (priorNightMode) {
    await forceStop();
    await shell('cmd uimode night yes');
    page = await start();
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(14, 17, 23)');
  }
  console.log('Offline party and weekly training entry, February cutoff, durable RSVP, Day/Week slots, calendar categories and system themes passed on ' + serial + '.');
} finally {
  if (priorNightMode) await shell('cmd uimode night ' + priorNightMode);
  if (airplane !== '1') await shell('cmd connectivity airplane-mode disable');
  await Promise.all(devices.map((candidate) => candidate.close()));
}
