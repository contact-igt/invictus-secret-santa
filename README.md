# Invictus Secret Santa

To put the site online, follow [DEPLOY.md](DEPLOY.md).

- `npm run local` starts a private local Redis and the site on http://localhost:3000 (needs `redis-server`).
- `npm run test:draw` runs the draw 1,000 times. `npm run test:e2e` tests the whole site with dummy names.

## Settings

The server needs only `KV_REST_API_URL` and `KV_REST_API_TOKEN`, which the Upstash integration on Vercel adds.

There is no password or encryption key in the settings. The organiser's password unlocks the draw, and
`lib/organiser-lock.ts` holds only a one-way check for it. The password cannot be recovered. If it is lost,
make a new one, deploy again, and run a new draw:

    node scripts/make-lock.mjs <file for the new password>
