import { _android as android, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';

// Exercise the WebView and the real Android document provider on a disposable phone.
const serial = process.env.ANDROID_SERIAL;
if (!serial?.startsWith('emulator-')) throw Error('Set ANDROID_SERIAL to a dedicated test emulator.');
const devices = await android.devices({ omitDriverInstall: true });
const device = devices.find((candidate) => candidate.serial() === serial);
if (!device) throw Error('Test emulator is unavailable: ' + serial);
const pkg = 'app.family.teamsheet.demo';
const apk = fileURLToPath(new URL('../../build/artifacts/family-team-sheet-demo.apk', import.meta.url));
const shell = async (command) => (await device.shell(command)).toString().trim();
const stem = 'ts-check-' + Date.now();
const airplane = await shell('settings get global airplane_mode_on');

async function nativeControl(predicate, tap = true) {
  const deadline = Date.now() + 20000;
  let xml;
  while (Date.now() < deadline) {
    xml = await shell('uiautomator dump /data/local/tmp/teamsheet-export-ui.xml && cat /data/local/tmp/teamsheet-export-ui.xml');
    const node = (xml.match(/<node\b[^>]+>/g) || []).find(predicate);
    if (!node) continue;
    if (tap) {
      const [, left, top, right, bottom] = node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).map(Number);
      await shell('input tap ' + Math.floor((left + right) / 2) + ' ' + Math.floor((top + bottom) / 2));
    }
    return;
  }
  throw Error('Android file control unavailable. ' + (xml?.match(/text="[^"]+"/g) || []).slice(0, 14).join(' '));
}
const saveButton = (node) => /resource-id="[^"]*:id\/button_save"|text="SAVE"/i.test(node);

async function acceptSave(ext, prefix = stem) {
  const filename = prefix + '.' + ext;
  await nativeControl((node) => node.includes('class="android.widget.EditText"'));
  await shell('input keycombination KEYCODE_CTRL_LEFT KEYCODE_A');
  await shell('input text ' + filename);
  await nativeControl(saveButton);
  const path = '/sdcard/Download/' + filename;
  await expect.poll(() => shell('test -s ' + path + ' && echo saved'), { timeout: 20000 }).toBe('saved');
  return Buffer.from(await shell('base64 ' + path), 'base64');
}

try {
  await shell('input keyevent KEYCODE_WAKEUP');
  await shell('wm dismiss-keyguard');
  await shell('cmd connectivity airplane-mode enable');
  await device.installApk(apk);
  await shell('am force-stop ' + pkg);
  await shell('am start -n ' + pkg + '/.DemoActivity');
  const page = await (await device.webView({ pkg }, { timeout: 30000 })).page();
  page.setDefaultTimeout(20000);
  await page.locator('.hero').getByRole('button', { name: 'Details', exact: true }).click();
  const exportEvent = page.getByRole('button', { name: 'Save .ics file' });
  await exportEvent.click();
  await nativeControl(saveButton, false);
  await shell('input keyevent KEYCODE_BACK');
  await exportEvent.click();
  const ics = await acceptSave('ics');
  expect(ics.toString()).toContain('BEGIN:VCALENDAR\r\n');
  expect(ics.toString()).toContain('Autumn Cup');
  await expect(page.getByRole('status')).toContainText('Calendar file ready');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('.bottom-nav [data-id="calendar"]').click();
  const sheet = page.getByRole('dialog');
  const screenshot = stem + '-agenda.png';
  await device.push(await page.screenshot(), '/sdcard/Download/' + screenshot);
  await shell('am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/' + screenshot);
  await page.getByRole('button', { name: 'Add to the schedule', exact: true }).click();
  await sheet.getByRole('button', { name: 'Import an image', exact: true }).click();
  await sheet.getByLabel('Photos or screenshots').click();
  await nativeControl(node => node.includes(screenshot));
  const reference = sheet.getByRole('img', { name: screenshot, exact: true });
  await expect(reference).toBeVisible();
  await expect.poll(() => reference.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  await sheet.getByRole('button', { name: /^Enter details/ }).click();
  const photoTitle = await sheet.getByLabel('Event name').inputValue();
  expect(photoTitle.trim()).not.toBe('');
  await sheet.getByRole('button', { name: 'Add event' }).click();
  await expect(sheet.getByRole('heading', { name: photoTitle, exact: true })).toBeVisible();
  await page.reload();
  await expect(sheet.getByRole('heading', { name: photoTitle, exact: true })).toBeVisible();
  await expect(reference).toBeVisible();
  await expect.poll(() => reference.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('.bottom-nav [data-id="calendar"]').click();
  await page.getByRole('button', { name: 'Add to the schedule' }).click();
  await sheet.getByRole('button', { name: 'Enter details', exact: true }).click();
  await sheet.getByLabel('Event name').fill('Class museum visit');
  await sheet.getByText('More details', { exact: true }).click();
  await sheet.getByLabel('Category', { exact: true }).selectOption('school');
  await sheet.getByLabel('Date', { exact: true }).fill('2026-10-25');
  await sheet.getByLabel('Status', { exact: true }).selectOption('tentative');
  await sheet.getByRole('button', { name: 'Add event' }).click();
  await expect(sheet.getByRole('heading', { name: 'Class museum visit' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Calendar settings', exact: true }).click();
  await sheet.getByRole('button', { name: 'Calendar subscriptions', exact: true }).click();
  await sheet.getByRole('button', { name: 'Export possible events', exact: true }).click();
  await page.getByRole('button', { name: 'Export selected (.ics)' }).click();
  const possible = (await acceptSave('ics', stem + '-possible')).toString();
  expect(possible).toContain('SUMMARY:Class museum visit\r\n');
  expect(possible).toContain('DTSTART;VALUE=DATE:20261025\r\n');
  expect(possible).toContain('STATUS:TENTATIVE\r\n');
  expect(possible).toContain('TRANSP:TRANSPARENT\r\n');
  await expect(page.getByRole('status')).toContainText('Possible events calendar ready');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('.settings-mobile').click();
  await page.getByRole('button', { name: /Club directory/ }).click();
  await page.getByRole('button', { name: 'Symbol library' }).click();
  await page.getByRole('button', { name: 'Export all icons (.zip)' }).click();
  const archive = await acceptSave('zip');
  expect(archive.readUInt32LE(0)).toBe(0x04034b50);
  expect(archive.includes(Buffer.from('logos.json'))).toBe(true);
  expect(archive.includes(Buffer.from('icons/'))).toBe(true);
  await expect(page.getByRole('status')).toContainText('Club icon export saved');
  await page.getByRole('button', { name: 'Export logos.json' }).click();
  const pack = JSON.parse((await acceptSave('json')).toString());
  expect(pack.v).toBe(2);
  expect(pack.l.length).toBeGreaterThan(0);
  async function importPack(name, count) {
    await page.getByRole('button', { name: 'Import logos.json' }).click();
    await page.locator('input[name=pack]').click();
    await nativeControl((node) => node.includes('text="' + name + '"'));
    await expect(page.locator('input[name=pack]')).toHaveValue(new RegExp(name.replace('.', '\\.')));
    await page.getByRole('button', { name: 'Import library' }).click();
    await expect(page.getByRole('status')).toContainText(count + ' icons imported');
  }
  await importPack(stem + '.json', pack.l.length);
  const tile = page.locator('.symbol-tile').first();
  const data = await tile.locator('img').getAttribute('src');
  await tile.click();
  await page.getByRole('button', { name: 'Save image' }).click();
  const ext = data.match(/^data:image\/(png|jpeg|webp);/)[1];
  const raster = await acceptSave(ext);
  expect(raster).toEqual(Buffer.from(data.split(',')[1], 'base64'));
  await page.getByRole('button', { name: 'Back', exact: true }).click();

  // A larger fixture exercises the native streaming protocol across several port messages.
  const [sport, , image] = pack.l[0];
  const count = Math.ceil(130000 / image.length);
  const large = Buffer.from(JSON.stringify({ v: 2, l: Array.from({ length: count }, (_, i) =>
    [sport, ['Example club ' + i], image]) }));
  const importName = stem + '-large.json';
  await device.push(large, '/sdcard/Download/' + importName);
  await shell('am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/' + importName);
  await importPack(importName, count);
  await page.getByRole('button', { name: 'Export logos.json' }).click();
  expect(await acceptSave('json', stem + '-roundtrip')).toEqual(large);
  await importPack(stem + '.json', pack.l.length);
  console.log('Android offline screenshot entry, Files save and cancel, calendar, ZIP, raster and JSON import/export passed, including a ' + large.length + '-byte round trip.');
} finally {
  if (airplane !== '1') await shell('cmd connectivity airplane-mode disable');
  await Promise.all(devices.map((candidate) => candidate.close()));
}
