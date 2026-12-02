# Email Worker

Each household gets a private address like `lindqvists-k7m2qa@in.example.com`. Mail sent or
forwarded there reaches this Cloudflare Email Worker, which posts it, signed, to the app's
intake (`functions/src/intake.js`). The worker keeps nothing.

## Set up (once)

1. A domain on Cloudflare. Use a subdomain for this, e.g. `in.example.com`.
2. Cloudflare dashboard → the domain → **Email** → **Email Routing**: enable it for the subdomain
   (Cloudflare adds the MX and SPF records).
3. Choose a long random secret and give it to both sides:

   ```bash
   npx firebase functions:secrets:set INTAKE_SECRET
   ```

   ```bash
   cd email-worker && npx wrangler@4 secret put INTAKE_SECRET
   ```

4. Set `INTAKE_URL` in `wrangler.toml` to `https://<your-project-id>.web.app/api/intake`, then deploy:

   ```bash
   cd email-worker && npm run deploy
   ```

5. Email Routing → **Routing rules** → **Catch-all address** → action **Send to a Worker** →
   `teamsheet-email`.
6. In `functions/.env`, set `INBOUND_DOMAIN=in.example.com` and deploy the functions. Households
   then get their address in Settings → Email.

## Test

```bash
npm test
```
