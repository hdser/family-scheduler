import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { devices, expect, test } from '@playwright/test';
import { origin } from './spark-emulators.js';

test.use({ ...devices['Desktop Chrome'] });

test('an installed email-only desktop welcome upgrades while another app window stays open', async ({ context, page }) => {
  const oldWorker = await readFile(new URL('./fixtures/legacy-welcome-worker.js', import.meta.url));
  const oldWelcome = `<!doctype html><meta charset="utf-8"><h1>Your family’s team sheet.</h1>
    <button id="email">Continue with email</button><button>Explore the demo</button>
    <script type="module">
      navigator.serviceWorker.register('/sw.js', { type: 'module' });
      document.querySelector('#email').onclick = async () => {
        const { label } = await import('/chunks/login-ABCDEF23.js');
        document.querySelector('#email').textContent = label;
      };
    </script>`;
  const oldAssets = new Map([
    ['/sw.js', ['text/javascript', oldWorker]],
    ['/index.html', ['text/html', oldWelcome]],
    ['/', ['text/html', oldWelcome]],
    ['/chunks/login-ABCDEF23.js', ['text/javascript', 'export const label = "Sign in with email";']],
  ]);
  let published = false;
  const server = createServer(async (req, res) => {
    try {
      const target = new URL(req.url, origin);
      if (target.origin !== origin || req.method !== 'GET') {
        res.writeHead(400).end();
        return;
      }
      if (published) {
        const upstream = await fetch(target, { redirect: 'error' });
        res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type'), 'Cache-Control': 'no-store' });
        res.end(Buffer.from(await upstream.arrayBuffer()));
        return;
      }
      const asset = oldAssets.get(target.pathname);
      res.writeHead(asset ? 200 : 404, { 'Content-Type': asset?.[0] || 'text/plain', 'Cache-Control': 'no-store' });
      res.end(asset?.[1]);
    } catch (error) {
      res.writeHead(502);
      res.end(error.message);
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const launch = 'http://127.0.0.1:' + server.address().port + '/';
  try {
    await page.goto(launch);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    const parked = await context.newPage();
    await parked.goto(launch);
    await expect(parked.getByRole('button', { name: 'Continue with email' })).toBeVisible();
    await expect(parked.getByRole('button', { name: 'Continue with Google' })).toHaveCount(0);

    published = true;
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      const claimed = new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }));
      // Run the browser’s update check now instead of waiting for its periodic timer.
      await registration.update();
      await claimed;
    });
    await page.reload();
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();

    // The parked client keeps working with its original lazy-loaded asset.
    await parked.getByRole('button', { name: 'Continue with email' }).click();
    await expect(parked.getByRole('button', { name: 'Sign in with email' })).toBeVisible();
    await page.close();
    const relaunched = await context.newPage();
    await relaunched.goto(launch);
    await expect(relaunched.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
