import { expect, test } from '@playwright/test';
const cup = 'ev-20261017-northside-cup';
test('select a possible match, export it and confirm the same household event', async ({ page }) => {
  const match = 'ev-20261024-northside-t1';
  const sheet = page.getByRole('dialog');
  await page.goto('/?calendar=week');
  await page.getByRole('button', { name: 'Possible matches', exact: true }).click();
  await sheet.getByLabel('Club', { exact: true }).selectOption('northside');
  await sheet.getByLabel('Team', { exact: true }).selectOption('Northside HF 1');
  const choice = sheet.getByRole('checkbox', { name: /Northside HF 1/ });
  const save = sheet.getByRole('button', { name: 'Export selected (.ics)' });
  await choice.uncheck();
  await expect(save).toBeDisabled();
  await choice.check();
  const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
  expect(download.suggestedFilename()).toBe('possible-matches.ics');
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  const ics = Buffer.concat(chunks).toString('utf8');
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  expect(ics).toContain('STATUS:TENTATIVE');
  expect(ics).toContain('ev%3A' + match);
  await sheet.getByRole('button', { name: 'Details', exact: true }).click();
  const google = new URL(await sheet.getByRole('link', { name: 'Google Calendar' }).getAttribute('href'));
  expect(google.searchParams.get('dates')).toBe('20261024T080000Z/20261024T094000Z');
  expect(google.searchParams.get('location')).toBe('West Hall');
  await sheet.getByRole('button', { name: 'Going', exact: true }).click();
  await expect(sheet.locator('.state-label')).toHaveText('Possible · Going');
  await sheet.getByRole('button', { name: 'Confirm in household schedule' }).click();
  await sheet.getByRole('button', { name: 'Confirm match', exact: true }).click();
  await expect(sheet.locator('.state-label')).toHaveText('Confirmed · Going');
  await expect(sheet.getByRole('button', { name: 'Going', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(sheet.locator('.state-label')).toHaveText('Confirmed · Going');
  await page.goto('/?calendar=day');
  await page.getByRole('button', { name: 'Possible matches', exact: true }).click();
  await expect(sheet).toContainText('No upcoming possible matches');
});
test('a parent can add and edit child and adult profiles in the offline demo', async ({ page }) => {
  await page.goto('/');
  await page.locator('#content button[data-action="add"]').click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: /Family member/ }).click();
  await expect(sheet.getByRole('button', { name: /Invite an adult/ })).toHaveCount(0);
  for (const [name, kind] of [['Kit', 'Child'], ['Lee', 'Adult']]) {
    await sheet.getByRole('button', { name: 'Add family member', exact: true }).click();
    await sheet.getByLabel('Name', { exact: true }).fill(name);
    await sheet.getByLabel('Profile', { exact: true }).selectOption({ label: kind });
    await sheet.getByRole('button', { name: 'Add family member', exact: true }).click();
    await expect(sheet.getByRole('button', { name: name + ' ' + kind })).toBeVisible();
  }
  await sheet.getByRole('button', { name: 'Kit Child' }).click();
  await sheet.getByLabel('Name', { exact: true }).fill('Kit Rowan');
  await sheet.getByRole('button', { name: 'Save changes' }).click();
  await expect(sheet.getByRole('button', { name: 'Kit Rowan Child' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await page.reload();
  await expect(page.locator('.filter').filter({ hasText: 'Kit Rowan' })).toBeVisible();
  await expect(page.locator('.filter').filter({ hasText: 'Lee' })).toBeVisible();
});
test('the morning agenda and attendance survive reopening the exact event', async ({ page }) => {
  await page.goto('/');
  const hero = page.locator('.hero');
  await expect(hero).toContainText('Autumn Cup');
  const expectedMeet = await page.evaluate(() =>
    new Intl.DateTimeFormat(undefined, {
      timeStyle: 'short',
      timeZone: 'UTC',
    }).format(new Date('2000-01-01T08:30:00Z')),
  );
  await expect(hero).toContainText(expectedMeet);
  await expect(hero.getByRole('link', { name: 'Directions' })).toHaveAttribute(
    'href',
    /destination=North%20Arena/,
  );
  await hero.getByRole('button', { name: 'Details', exact: true }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Going', exact: true }).click();
  await expect(sheet.getByRole('button', { name: 'Going', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // An immediate Android force-stop can discard WebView's buffered localStorage write.
  await page.evaluate(() => localStorage.removeItem('teamsheet-demo-v1'));
  await page.goto('/?event=' + cup + '&household=example');
  await expect(sheet.getByRole('heading', { name: 'Autumn Cup' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Going', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

for (const clock of [
  { locale: 'en-US', zone: 'America/Los_Angeles', meet: '8:30 AM', finish: '3:00 PM' },
  { locale: 'en-GB', zone: 'Europe/Stockholm', meet: '08:30', finish: '15:00' },
]) {
  test.describe(clock.locale + ' household clock', () => {
    test.use({ locale: clock.locale, timezoneId: clock.zone });
    test('localizes displayed times and preserves the editable household wall time', async ({ page }) => {
      await page.goto('/');
      const hero = page.locator('.hero');
      await expect(hero.locator('.hero-time')).toContainText(clock.meet);
      await expect(hero).toContainText('Finishes ' + clock.finish);
      if (clock.zone !== 'Europe/Stockholm')
        await expect(page.locator('.zone-note')).toContainText('Europe/Stockholm');
      else await expect(page.locator('.zone-note')).toHaveCount(0);
      await hero.getByRole('button', { name: 'Details', exact: true }).click();
      const sheet = page.getByRole('dialog');
      await expect(sheet).toContainText(clock.finish);
      await sheet.getByRole('button', { name: 'Edit details', exact: true }).click();
      await expect(sheet.locator('input[name="meet"]')).toHaveValue('08:30');
      await expect(sheet.locator('input[name="endTime"]')).toHaveValue('15:00');
    });
  });
}
test('a calendar day and task details are reachable on a narrow phone', async ({ page }) => {
  await page.goto('/');
  await page.locator('.bottom-nav [data-id="calendar"]').click();
  await expect(page.getByRole('heading', { name: 'Calendar', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  await expect(page.locator('.month-cell').first()).toBeVisible();
  await page.goto('/?task=t-northside-cup-rsvp&household=example');
  await expect(page.getByRole('dialog')).toContainText('Answer the Autumn Cup call-up');
  await expect(page.getByRole('dialog')).toContainText('Autumn Cup');
});

test('day slots show duration, meeting time and overlapping commitments side by side', async ({ page }) => {
  await page.goto('/?calendar=day');
  const grid = page.locator('.time-planner[data-period="day"]');
  const cupSlot = grid.locator('.planner-block[data-id="' + cup + '"]');
  const practice = grid.locator('.planner-block[data-id="r:r-northside-sat:2026-10-17"]');
  await expect(cupSlot).toHaveAttribute('data-start-minute', '510');
  await expect(cupSlot).toHaveAttribute('data-activity-minute', '540');
  await expect(cupSlot).toHaveAttribute('data-end-minute', '900');
  const a = await cupSlot.boundingBox();
  const b = await practice.boundingBox();
  expect(a.height).toBeGreaterThan(b.height * 3);
  expect(a.y).toBeLessThan(b.y);
  expect(a.y + a.height).toBeGreaterThan(b.y + b.height);
  expect(a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1).toBeTruthy();
  await cupSlot.click();
  await expect(page.getByRole('dialog')).toContainText('North Arena');
  await page.goBack();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(cupSlot).toBeVisible();
});

test('week aligns seven days, toggles school and practice slots, and opens the chosen day', async ({ page }) => {
  await page.goto('/?calendar=week');
  const week = page.locator('.time-planner[data-period="week"]');
  await expect(week.locator('.planner-day-column')).toHaveCount(7);
  const monday = week.locator('.planner-day-column[data-date="2026-10-12"]');
  const sunday = week.locator('.planner-day-column[data-date="2026-10-18"]');
  expect((await monday.boundingBox()).y).toBe((await sunday.boundingBox()).y);
  expect((await monday.boundingBox()).x).toBeLessThan((await sunday.boundingBox()).x);
  await expect(page.locator('input[data-action="layers"]')).not.toBeChecked();
  await page.locator('input[data-action="layers"]').check();
  await expect(week.locator('.school-band').first()).toBeVisible();
  await page.locator('input[data-action="layers"]').uncheck();
  await expect(week.locator('.school-band')).toHaveCount(0);
  const saturdayPractice = week.locator('[data-id="r:r-northside-sat:2026-10-17"]');
  await expect(saturdayPractice).toBeVisible();
  await page.locator('input[data-action="routines"]').uncheck();
  await expect(saturdayPractice).toHaveCount(0);
  await week.locator('[data-action="planner-day"][data-id="2026-10-18"]').click();
  const day = page.locator('.time-planner[data-period="day"]');
  await expect(day.locator('[data-id="ev-20261018-hoops-match"]')).toBeVisible();
  await expect(page.locator('.time-planner[data-period="week"]')).toHaveCount(0);
});

test('all-day entries and midnight continuations stay on the correct dates', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('teamsheet-demo-v1', JSON.stringify({
      household: { id: 'example', name: 'Example family', timezone: 'Europe/Stockholm' },
      people: [{ id: 'sam', name: 'Sam', kind: 'adult', color: '#236e53' }],
      events: [{ id: 'break', title: 'Family weekend', start: '2026-10-16', end: '2026-10-17' }],
      timetable: [{ id: 'night', label: 'Night shift', kind: 'work', person: 'sam', day: 5, start: '22:30', end: '06:00' }],
      routine: [], todos: [], breaks: [], clubs: [], inbox: [], members: [], settings: {},
    }));
  });
  await page.goto('/?calendar=week');
  const allDay = page.locator('.planner-all-day [data-id="break"]');
  await expect(allDay).toHaveCount(2);
  await page.locator('input[data-action="layers"]').check();
  const saturday = page.locator('.planner-day-column[data-date="2026-10-17"]');
  await expect(saturday.locator('.work-band')).toHaveCount(1);
  await expect(page.locator('.planner-day-column[data-date="2026-10-18"] .work-band')).toHaveCount(0);
});

test('calendar uses the artifact canvas and panel colors in light and dark mode', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/?calendar=week');
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(247, 248, 250)');
  await expect(page.locator('.time-planner')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(14, 17, 23)');
  await expect(page.locator('.time-planner')).toHaveCSS('background-color', 'rgb(21, 26, 34)');
});
test('installed shell opens offline and Android shared text becomes a review draft', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(page.locator('.hero')).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((r) =>
        navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }),
      );
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.hero')).toContainText('Autumn Cup');
  await page.evaluate(() => {
    const form = document.createElement('form');
    form.method = 'POST';
    form.enctype = 'multipart/form-data';
    form.action = '/share-target';
    const input = document.createElement('input');
    input.name = 'text';
    input.value = 'Autumn Cup meet 08:15';
    form.append(input);
    document.body.append(form);
    form.submit();
  });
  await expect(page).toHaveURL(/share=/);
  await expect(page.getByRole('dialog').locator('textarea[name=text]')).toHaveValue('Autumn Cup meet 08:15');
});

test('browse, assign, upload and export a complete club symbol library on a phone', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const sheet = page.getByRole('dialog'),
    settings = page.getByRole('button', { name: 'Household settings' });
  const pack = await (await request.get('/icons/fictional-clubs.json')).json();
  const own = () => sheet.getByRole('button', { name: /Northside HK/ }).first();
  const directory = async () => {
    await settings.click();
    await sheet.getByRole('button', { name: /Club directory/ }).click();
  };
  await expect(page.locator('.hero .club-crest')).toBeVisible();
  await directory();
  await own().click();
  await sheet.getByRole('button', { name: 'Choose symbol' }).click();
  await sheet.getByLabel('Find a club').fill('Westbay');
  await expect(sheet.locator('.symbol-tile')).toHaveCount(1);
  await sheet.locator('.symbol-tile').click();
  await sheet.getByRole('button', { name: 'Use for Northside HK' }).click();
  await expect(sheet.locator('.profile-crest')).toHaveAttribute('src', pack.l[3][2]);
  await sheet.getByRole('button', { name: 'Upload image' }).click();
  await sheet
    .getByLabel('Club image')
    .setInputFiles({
      name: 'crest.png',
      mimeType: 'image/png',
      buffer: Buffer.from(pack.l[4][2].split(',')[1], 'base64'),
    });
  await sheet.getByRole('button', { name: 'Use image' }).click();
  const uploaded = await sheet.locator('.profile-crest').getAttribute('src');
  expect(uploaded).toMatch(/^data:image\/png/);
  expect(uploaded).not.toEqual(pack.l[3][2]);
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await page.reload();
  await expect(page.locator('.hero .club-crest')).toHaveAttribute('src', uploaded);
  await directory();
  await sheet.getByRole('button', { name: 'Symbol library' }).click();
  await sheet.getByRole('button', { name: 'Import logos.json' }).click();
  const rows = pack.l
    .slice(2)
    .map(([sport, names, image]) => [sport, ['Imported ' + names[0], ...names], image]);
  await sheet
    .locator('input[name=pack]')
    .setInputFiles({
      name: 'logos.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ v: 2, l: rows })),
    });
  await sheet.getByRole('button', { name: 'Import library' }).click();
  await expect(sheet.locator('.symbol-tile').filter({ hasText: 'Imported Eastside BK' })).toBeVisible();
  let download = page.waitForEvent('download');
  await sheet.getByRole('button', { name: 'Export logos.json' }).click();
  const json = await download;
  expect(json.suggestedFilename()).toBe('logos.json');
  let buffer = [];
  for await (const chunk of await json.createReadStream()) buffer.push(chunk);
  const exported = JSON.parse(Buffer.concat(buffer));
  for (const r of rows)
    expect(exported.l.some((x) => x[0] === r[0] && x[1].includes(r[1][0]) && x[2] === r[2])).toBeTruthy();
  download = page.waitForEvent('download');
  await sheet.getByRole('button', { name: 'Export all icons (.zip)' }).click();
  expect((await download).suggestedFilename()).toBe('club-icons.zip');
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await page.reload();
  await directory();
  await sheet.getByRole('button', { name: 'Symbol library' }).click();
  await expect(sheet.locator('.symbol-tile').filter({ hasText: 'Imported Eastside BK' })).toBeVisible();
});
