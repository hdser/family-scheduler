import { _android as android, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const pkg = 'app.family.teamsheet.localonly';
const serial = process.env.ANDROID_SERIAL;
if (!/^emulator-\d+$/.test(serial || '')) throw Error('Choose a disposable Android emulator with ANDROID_SERIAL.');
const devices = await android.devices({ omitDriverInstall:true });
const device = devices.find(item => item.serial() === serial);
if (!device) throw Error('The selected emulator is unavailable.');
const shell = async command => (await device.shell(command)).toString().trim();
const apk = fileURLToPath(new URL('../../build/artifacts/family-team-sheet-local-only.apk',import.meta.url));
const priorAirplaneMode = await shell('settings get global airplane_mode_on');
async function open() {
  await shell('am start -n ' + pkg + '/app.family.teamsheet.demo.DemoActivity');
  const view = await device.webView({pkg}, {timeout:30000});
  const page = await view.page();
  page.setDefaultTimeout(20000);
  return page;
}

try {
  await expect.poll(() => shell('getprop sys.boot_completed'), {timeout:120000}).toBe('1');
  await shell('input keyevent KEYCODE_WAKEUP');
  await shell('wm dismiss-keyguard');
  await shell('cmd connectivity airplane-mode enable');
  await expect.poll(() => shell('settings get global airplane_mode_on')).toBe('1');
  await device.installApk(apk);
  let page = await open();
  await expect(page.getByRole('button',{name:'Create a private household'})).toBeVisible({timeout:30000});
  await expect(page.getByRole('button',{name:/Continue with Google|Explore the demo/})).toHaveCount(0);
  await page.getByRole('button',{name:'Create a private household'}).click();
  let panel = page.getByRole('dialog');
  await panel.getByLabel('Household name').fill('Oak fixture family');
  await panel.getByLabel('Children’s names').fill('Alva');
  await panel.getByRole('button',{name:'Create household'}).click();
  await expect(page.locator('.household-name')).toHaveText('Oak fixture family');
  await page.getByRole('button',{name:'Add to the schedule',exact:true}).click();
  await panel.getByRole('button',{name:'Enter details'}).click();
  await panel.getByLabel('Event name').fill('Fictional library visit');
  await panel.getByRole('button',{name:'Add event'}).click();
  await expect(panel.getByRole('heading',{name:'Fictional library visit'})).toBeVisible();
  await shell('am force-stop ' + pkg);
  await expect.poll(() => device.webViews().some(view => view.pkg() === pkg)).toBe(false);
  page = await open();
  await expect(page.locator('.household-name')).toHaveText('Oak fixture family');
  await page.locator('.bottom-nav [data-id=calendar]').click();
  await expect(page.getByText('Fictional library visit',{exact:true}).first()).toBeVisible();
  console.log('The local-only APK created a household and event in airplane mode, then reopened the saved calendar after a process restart.');
} finally {
  if (priorAirplaneMode !== '1') await shell('cmd connectivity airplane-mode disable');
  await Promise.all(devices.map(item => item.close()));
}
