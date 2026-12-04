# Deploying Platinum

What production needs that the code cannot set by itself. Each step here is done by hand by a founder, in the Vercel or Supabase dashboard. Nothing in this file is a secret: values live only in those dashboards.

## Authentication settings

(see 3.2)

## Monitoring

### Health

`GET /api/health` needs no sign-in. It answers:

```json
{ "ok": true, "database": true, "settings": { "database": true, "ai": true, "google": true, "email": true, "text": false }, "commit": "abc1234" }
```

- `database` is whether the server reached the database just now, read with the public key under row level security, so it sees no row. Two seconds at most.
- `settings` says, by group, whether each part is configured. It never names a setting and never shows a value.
- `commit` is the deployed commit's first seven characters, or `null`.
- The status is 200 when the database answered and 503 when it did not. One address may ask 60 times in five minutes.

To watch it, point any uptime checker (Better Stack, UptimeRobot, a Vercel cron that alerts, or a simple scheduled `curl -f`) at `https://<your domain>/api/health` once a minute, and alert on anything but a 200. `curl -f` fails on a 503, so a plain shell check is enough:

```sh
curl -fsS https://<your domain>/api/health > /dev/null || echo "Platinum is not answering"
```

### Logs and errors

Platinum sends no data to an error-tracking service. Every server function writes one line per failure to the platform's own logs, with the route, and the request id (sent back to the browser as `x-request-id`). To keep logs longer than Vercel's default or to be alerted on errors, choose one, by hand:

- **Vercel Log Drains** (Project → Settings → Log Drains, on a plan that has them): send function logs to a log service you already use. Choose "Functions" as the source. Check the service's own data terms first, and what the lines hold at the time you turn it on.
- **An error tracker** (Sentry or similar) would need its SDK in the server and the browser, which is a new dependency. That is a decision for the founders, not done here.

Either way, the request id ties a failed request to the server's line.

## Staging: a second Supabase project

Production is the only linked project today. A second project lets a change be tried against a real database before it reaches families.

1. Make the project and point a local `.env.local` at it as `docs/TEST_PROJECT.md` says (same organization, a name that cannot be mistaken for production, its own keys).
2. Push the whole migration chain to it: `npx supabase link --project-ref <staging ref>`, then `npx supabase migration list --remote` and `npm run db:push`. Link back to production afterwards, and check with `npx supabase migration list --remote` which project you are on before every push.
3. In Vercel, Project → Settings → Environment Variables, give the **Preview** environment the staging project's `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` (and its own `GOOGLE_*` if Google is being tested there). Leave **Production** on the production project. A pull request's preview deployment then runs against staging.
4. Keep `TRANSPORT_EMAIL` and `TRANSPORT_TEXT` unset on Preview unless a send is being tested, and keep `SEND_ALLOWLIST` to the founders' own addresses on every environment.

## Pushing the migrations

The migrations from 4 December are written and **not pushed**. Push them in name order, one at a time, after running each one's read-only pre-check (given to William with the release notes, not in this repository). Each is safe to push alone and in order, changes no stored value, and fails whole rather than half-apply if existing rows would break it. The app keeps working before each is pushed.

1. `20261215000001_tighten_access.sql`
2. `20261215000002_rate_limits.sql`
3. `20261215000003_outbox_once.sql`
4. `20261215000004_reminder_owner.sql`
5. `20261215000005_reminder_edits.sql`
6. `20261215000008_student_links.sql`

Plus any later `20261215` files, in name order (the numbers in between belong to work on other branches; push only what is on `main`).

The order for one push:

```sh
npx supabase migration list --remote     # confirm the project and what is already there
# run the file's pre-check in the SQL editor; it must return what its notes say
npm run db:push                          # asks to confirm; read the list it shows
npx supabase migration list --remote     # the file now shows on both sides
npm run db:types                         # then commit src/lib/database.types.ts if it changed
```

Never pass `--yes` or any flag that skips the confirmation.

## Safe defaults

- **Sending.** With no `TRANSPORT`, `TRANSPORT_EMAIL` or `TRANSPORT_TEXT`, every message goes to the log transport: one line is written, nothing leaves, and the message is still marked sent. Only `TRANSPORT_EMAIL=gmail` and `TRANSPORT_TEXT=phone` send, and only to `SEND_ALLOWLIST`. So Production must have `TRANSPORT_EMAIL=gmail` and `TRANSPORT_TEXT=phone` set, or families hear nothing while Messages says Sent; check both after every change to Production's settings (and `/api/health` shows them as `email` and `text`).
- **`ALLOW_LOG_TRANSPORT`** is for local work and staging: it lets the assistant treat email and text as channels it can send on when they would only reach the log. On the production deployment (`VERCEL_ENV=production`) it is ignored, so the assistant never offers to send on a channel that would only be logged. Do not set it on Production.
- **`GOOGLE_FAKE` and `PHONE_WAKE_FAKE`** work only under `npm run dev`. On any deployment the server refuses to run with either set.
- **`VITE_AGENT_MOCK`** has no effect in a production build: the canned assistant is not even in the files Vercel serves.
- **The preview** (`preview.html` and its `?empty=1`, `&profile=` and other switches) is served only by `npm run dev`; nothing of it is in the production build (`npm run check:bundle` fails if it is).
- **Scripts that write to the linked project** (`test:isolation`, `test:ai`, `test:agent`, `test:phone:db`, `import:colleges`, `build:programs`) stop unless `ALLOW_LINKED_WRITES=1` is set for that run, and say which project they would touch:

  ```sh
  ALLOW_LINKED_WRITES=1 npm run test:isolation
  ```

  Run them against staging. Against production only when the task says so.
