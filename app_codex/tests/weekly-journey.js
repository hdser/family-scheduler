import { expect } from '@playwright/test';

const description = 'Every Monday starting next week and till end of February, there is Handball training between 16 and 18:30 for Alva, club Fjord HC';

// This same journey runs against source modules, a packaged preview and an offline Android WebView.
export async function verifyWeeklyTraining(page, captureReview) {
  await page.getByRole('button', { name: 'Add to the schedule' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Describe an event', exact: true }).click();
  const input = sheet.getByLabel('What’s happening?');
  const fill = sheet.getByRole('button', { name: 'Fill in details' });
  await input.fill(description);
  await fill.click();
  await expect(sheet.getByRole('heading', { name: 'Review weekly event' })).toBeVisible();
  const recap = sheet.locator('[data-series-recap]');
  await expect(recap.getByRole('heading', { name: 'Handball training' })).toBeVisible();
  for (const value of ['Every Monday', /(?:16:00|4:00\s*PM)/i, /(?:18:30|6:30\s*PM)/i,
    'Alva', 'Fjord HC', '19 occurrences', '2026', '2027', /(?:Feb\s+28|28\s+Feb)/,
    /(?:Feb\s+22|22\s+Feb)/]) await expect(recap).toContainText(value);
  const edit = sheet.getByText('Edit details', { exact: true });
  const place = sheet.getByLabel('Place', { exact: true });
  await expect(place).toBeHidden();
  const save = sheet.getByRole('button', { name: 'Save series', exact: true });
  const footer = await save.boundingBox();
  expect(footer.y + footer.height).toBeLessThanOrEqual(await page.evaluate(() => innerHeight + 1));
  if (captureReview) await captureReview();
  await edit.click();
  await expect(sheet.getByLabel('Event name')).toHaveValue('Handball training');
  await expect(sheet.getByLabel('Repeats every')).toHaveValue('1');
  await expect(sheet.getByLabel('Starts on')).toHaveValue('2026-10-19');
  await expect(sheet.getByLabel('Through')).toHaveValue('2027-02-28');
  await expect(sheet.getByLabel('Start time')).toHaveValue('16:00');
  await expect(sheet.getByLabel('End time', { exact: true })).toHaveValue('18:30');
  await expect(sheet.getByLabel('Club', { exact: true })).toHaveValue('Fjord HC');
  await expect(sheet.getByLabel('Alva', { exact: true })).toBeChecked();
  await place.fill('Cedar Hall');
  await sheet.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(input).toHaveValue(description);
  await fill.click();
  await expect(place).toHaveValue('Cedar Hall');
  await expect(recap).toContainText('Cedar Hall');
  await save.click();
  await expect(page).toHaveURL(url => /^r:.+:2026-10-19$/.test(url.searchParams.get('event') || ''));
  await expect(sheet.getByRole('heading', { name: 'Handball training', exact: true })).toBeVisible();
  const occurrence = new URL(page.url()).searchParams.get('event');
  expect(occurrence).toMatch(/^r:.+:2026-10-19$/);
  const recordId = occurrence.split(':')[1];
  await page.reload();
  await expect(sheet.getByRole('heading', { name: 'Handball training', exact: true })).toBeVisible();
  await expect(sheet).toContainText('Cedar Hall');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('teamsheet-demo-v1')));
  const series = saved.routine.filter(row => row.label === 'Handball training');
  expect(series).toHaveLength(1);
  expect(series[0]).toMatchObject({ id: recordId, from: '2026-10-19', to: '2027-02-28',
    club: 'Fjord HC', start: '16:00', end: '18:30', personIds: ['alva'] });
  expect(saved.events.filter(row => row.title === 'Handball training')).toHaveLength(0);
  for (const [date, exists] of [['2026-10-12', false], ['2026-10-19', true], ['2026-10-26', true],
    ['2027-02-22', true], ['2027-02-23', false], ['2027-03-01', false]]) {
    await page.goto(new URL('/?calendar=day&date=' + date, page.url()).href);
    await expect(page.locator('.planner-day-column[data-date="' + date + '"]')).toBeAttached();
    const block = page.locator('.planner-block[data-id="r:' + recordId + ':' + date + '"]');
    await expect(block, 'Occurrence on ' + date).toHaveCount(exists ? 1 : 0);
    if (date === '2027-02-22') {
      await block.click();
      await expect(sheet.getByRole('heading', { name: 'Handball training', exact: true })).toBeVisible();
      expect(new URL(page.url()).searchParams.get('event')).toBe('r:' + recordId + ':' + date);
    }
  }
}
