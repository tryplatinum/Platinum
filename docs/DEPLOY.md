# Deploying Platinum

What production needs that the code cannot set by itself. Each step here is done by hand by a founder, in the Vercel or Supabase dashboard. Nothing in this file is a secret: values live only in those dashboards.

Work through it in this order:

1. **Set** the Supabase Auth settings ("Authentication settings") and the production settings in Vercel ("Production settings").
2. **Push** the migrations, one at a time, after each one's read-only pre-check ("Pushing the migrations").
3. **Deploy**, then **check**: `/api/health` and the logs ("After deploying"), and `docs/CLICK_THROUGH.md` on the live site, including "After tonight's changes".
4. **Before families are texted**, everything in "Before lifting the allowlist".

A second Supabase project for trying changes first is described at the end ("Staging"). Backups, restoring and what to do if a key leaks are in `docs/RECOVERY.md`.

## Authentication settings

Supabase Auth's settings live in the Supabase dashboard (there is no `supabase/config.toml` in this repository), so they are written down here and set by hand. Each one says what to set, where, and why. Check every one before the first real family's data goes in, and again after any change to sign-in in the code.

**Authentication → Sign In / Providers → Email**

| Setting | Set to | Why |
| --- | --- | --- |
| Enable email provider | On | The only way counselors and students sign in. |
| Confirm email | On | An invitation is accepted only by the invited, confirmed address (`claim_invitation_` refuses an unconfirmed one), and the reset link must reach the person who owns the address. With it off, anyone could sign up as an address they do not hold. |
| Secure email change | On | Changing a sign-in's address needs a confirmation from the old address and the new one, so a borrowed session cannot move an account to another inbox. |
| Secure password change | On | Supabase then asks for a recent sign-in before a password changes. The app asks for the current password as well (Settings, You). |
| Minimum password length | 8 | The same as the app's own rule (`MIN_PASSWORD` in `shared/account.ts`), so the screen's hint and Supabase agree. If this is raised, raise `MIN_PASSWORD` with it. |
| Password requirements | None beyond the length | Length and the leaked-password check below protect more than character rules, and they match what the screen says. |
| Prevent use of leaked passwords | On | Refuses a password found in a known breach. **Needs the Pro plan.** On the free plan this cannot be turned on; say so in the release notes. |
| Allow new users to sign up | On | A firm's owner signs up alone. Counselors and students join through invitations, which still need a sign-up. |

**Authentication → Sign In / Providers → other providers**

| Setting | Set to | Why |
| --- | --- | --- |
| Anonymous sign-ins | Off | The app has no use for them, and an anonymous session is a signed-in role to the database. |
| Manual linking | Off | Nothing in the app links identities. |
| Phone, OAuth and SSO providers | Off | Google is connected by the app's own server for Drive, Calendar and Gmail, not as a way to sign in. |

**Authentication → URL Configuration**

| Setting | Set to | Why |
| --- | --- | --- |
| Site URL | The production address, `https://<the production domain>` | Where Supabase sends a link that names no page. |
| Redirect URLs | `https://<the production domain>/signin` and `https://<the production domain>/reset-password` | The only two addresses the app asks Supabase to send people back to: sign-up confirmation (`emailRedirectTo` in `src/store/session.ts`) and password reset (`redirectTo`). Nothing else. No wildcard on the production project: a wildcard lets a forged link carry a sign-in to any page on any matching host. A staging project lists its own preview addresses instead. |

**Authentication → Sessions** (and Project Settings → JWT Keys)

| Setting | Set to | Why |
| --- | --- | --- |
| Access token (JWT) expiry | 3600 seconds (the default) | A signed-in page renews it on its own. Access is not decided by the token alone: every request reads the person's membership again (`identify()` in `server/supabase.ts`, `is_firm_member` in every policy), so a removed member is refused on their next request whatever their token says. |
| Detect and revoke compromised refresh tokens (refresh token rotation) | On | Each renewal gives a new refresh token; reusing an old one ends the session. "Sign out of all devices" (Settings, You) relies on refresh tokens being revoked. |
| Refresh token reuse interval | 10 seconds (the default) | Two tabs renewing at once are not mistaken for a stolen token. |
| Time-box user sessions | 7 days. **Pro plan and up.** | The server's backstop to the browser's automatic sign-out (`src/services/idle.ts`), which asks for the password again after the firm's longest session: 12 hours, 24 hours or 7 days (Firm, Signing out). It is project-wide, so it is the largest the firm can choose; a shorter one would cut a firm that chose 7 days. When it ends, the page and what was typed stay; the person signs in again over it. |
| Inactivity timeout | 7 days. **Pro plan and up.** | The server's backstop to the browser's idle sign-out. A member's idle limit goes up to 4 hours, but a student's own sign-in stays signed in for 7 days idle, so the project-wide value must be at least 7 days. A browser left signed in on a shared computer stops working after a week unused even if its page never ran the sign-out. |
| Single session per user | Off | Counselors use a laptop and a phone. |

**Authentication → Rate Limits**

| Setting | Set to | Why |
| --- | --- | --- |
| Emails sent per hour | As high as the custom SMTP sender allows (for example 100) | Confirmation, reset and invitation-acceptance emails all count. The default with Supabase's own sender is a handful an hour, and only to team addresses: production needs custom SMTP (below). |
| Token refreshes per 5 minutes per IP | 150 (the default) | Several tabs and the phone renew sessions. |
| Sign-ups and sign-ins per 5 minutes per IP | 30 (the default) | Slows password guessing. The app adds its own limits on invitations, student links and phone pairing (`server/rateLimit.ts`). |
| Token verifications (OTP and magic link) per 5 minutes per IP | 30 (the default) | Confirmation and reset links. |

**Authentication → Emails → SMTP Settings**

| Setting | Set to | Why |
| --- | --- | --- |
| Custom SMTP | On, with a sending service the firm controls, from an address on the production domain | Supabase's built-in sender is for testing: it sends to the project's team only and a few times an hour. Without custom SMTP a counselor who is not on the team never gets their confirmation or reset email. |

**Authentication → Emails → Templates**

| Template | Check |
| --- | --- |
| Confirm signup, Reset password | They use `{{ .ConfirmationURL }}` and say plainly what the link does. They do not repeat the person's password or name a student. |

**Authentication → Multi-Factor**

The app has no second-factor screens yet. Leave TOTP and phone factors off: turning them on would ask people for a factor the app cannot collect. Adding them is a separate piece of work.

### What the app does with these

- **Password reset** answers with the same sentence, and takes about the same time, whether or not the address has an account (`sendPasswordReset` in `src/store/session.ts`, checked in `scripts/test-signin.ts`).
- **Change password** (Settings, You) checks the current password first, then sets the new one with the same minimum as sign-up.
- **Sign out of all devices** (Settings, You) ends every session of that person. Other devices are asked to sign in again when they next renew, within the access token's hour at most.
- **A session that ends by itself** (it expired, or the person signed out everywhere from another device) keeps the page and what was typed on it. A sign-in for the same person covers the whole window until they are back; "Not you? Sign out" lets the page go.
- **A removed member** is refused by every route and every table at once, with a still-valid sign-in (`scripts/test-access.ts`).
- **Invitations** are kept as a hash only, expire after 7 days, work once, and are accepted only by the invited address once it is confirmed (`scripts/test-accounts-db.ts`).

## Production settings

The defaults are safe: with nothing set, nothing leaves. What production must set, and what it must not:

- **Sending.** With no `TRANSPORT`, `TRANSPORT_EMAIL` or `TRANSPORT_TEXT`, every message goes to the log transport: one line is written, nothing leaves, and the message is still marked sent. Only `TRANSPORT_EMAIL=gmail` and `TRANSPORT_TEXT=phone` send, and only to `SEND_ALLOWLIST`. So Production must have `TRANSPORT_EMAIL=gmail` and `TRANSPORT_TEXT=phone` set, or families hear nothing while Messages says Sent; check both after every change to Production's settings (and `/api/health` shows them as `email` and `text`).
- **`ALLOW_LOG_TRANSPORT`** is for local work and staging: it lets the assistant treat email and text as channels it can send on when they would only reach the log. On the production deployment (`VERCEL_ENV=production`) it is ignored, so the assistant never offers to send on a channel that would only be logged. Do not set it on Production.
- **The early access form** saves every request in `early_access_requests` (migration `…030`; until it is pushed the form says it is not open). For the notice email, set `EARLY_ACCESS_SENDER_USER_ID` (the user id of the founder whose Gmail is connected in Platinum with sending allowed) and `EARLY_ACCESS_TO` (the founders' inbox), and put that inbox on `SEND_ALLOWLIST`. Without all three, requests are still saved and no email goes out; check the table in the Supabase dashboard.
- **`GOOGLE_FAKE` and `PHONE_WAKE_FAKE`** work only under `npm run dev`. On any deployment the server refuses to run with either set.
- **`VITE_AGENT_MOCK`** has no effect in a production build: the canned assistant is not even in the files Vercel serves.
- **The preview** (`preview.html` and its `?empty=1`, `&profile=` and other switches) is served only by `npm run dev`; nothing of it is in the production build (`npm run check:bundle` fails if it is).
- **Scripts that write to the linked project** (`test:isolation`, `test:ai`, `test:agent`, `test:phone:db`, `import:colleges`, `build:programs`) stop unless `ALLOW_LINKED_WRITES=1` is set for that run, and say which project they would touch:

  ```sh
  ALLOW_LINKED_WRITES=1 npm run test:isolation
  ```

  Run them against staging. Against production only when the task says so.

## Pushing the migrations

The migrations from 4 December are written and **not pushed**. Push them in name order, one at a time, after running each one's read-only pre-check (given to William with the release notes, not in this repository). Each is safe to push alone and in order, changes no stored value, and fails whole rather than half-apply if existing rows would break it (`20261215000010_integrity` adds its new rules unchecked against old rows instead, and leaves checking them to the `validate` step below). The app keeps working before each is pushed.

1. `20261215000001_tighten_access.sql`
2. `20261215000002_rate_limits.sql`
3. `20261215000003_outbox_once.sql`
4. `20261215000004_reminder_owner.sql`
5. `20261215000005_reminder_edits.sql`
6. `20261215000007_file_paths.sql` (there is no `…000006`)
7. `20261215000008_student_links.sql`
8. `20261215000009_audit_trail.sql`
9. `20261215000010_integrity.sql`: after it, run the `validate constraint` statements from its notes once the pre-check shows no rows that break them
10. `20261215000011_consent.sql`
11. `20261215000012_ai_budget.sql`

Each file's pre-check is in the release notes for that night. A later `20261215` or later file goes after these, in name order.

The order for one push:

```sh
npx supabase migration list --remote     # confirm the project and what is already there
# run the file's pre-check in the SQL editor; it must return what its notes say
npm run db:push                          # asks to confirm; read the list it shows
npx supabase migration list --remote     # the file now shows on both sides
npm run db:types                         # then commit src/lib/database.types.ts if it changed
```

Never pass `--yes` or any flag that skips the confirmation.

## After deploying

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

Platinum sends no data to an error-tracking service. Every request writes one JSON line to the platform's own logs (`server/log.ts`): the route, the action, the request id (sent back to the browser as `x-request-id`, and shown to the person as "(ref …)" after a server failure), the duration, the outcome, and the firm and user ids. A line never holds a name, an address, a phone number, a token, a message's text, notes or a prompt. To keep logs longer than Vercel's default or to be alerted on errors, choose one, by hand:

- **Vercel Log Drains** (Project → Settings → Log Drains, on a plan that has them): send function logs to a log service you already use. Choose "Functions" as the source. Check the service's own data terms first, and what the lines hold at the time you turn it on.
- **An error tracker** (Sentry or similar) would need its SDK in the server and the browser, which is a new dependency. That is a decision for the founders, not done here.

Either way, the request id ties a failed request to the server's line.

## Before lifting the allowlist

Today every send goes only to the addresses and numbers in `SEND_ALLOWLIST`, which are the founders' own. Before that list is ever widened to real families, all of these must be true:

1. **Migration `20261215000011_consent` is pushed.** It adds consent to texts (`contact_consents`), the firm's stop list (`contact_stops`) and the firm's time zone (`firms.time_zone`). Read-only check: `select to_regclass('public.contact_consents'), to_regclass('public.contact_stops');` returns two nulls before the push and the two table names after.
2. **`TEXT_CONSENT=required` is set** in the production environment, then redeploy. With it set, the dispatcher:
   - refuses a text to anyone with no recorded consent, and for a student still in high school also with no parent or guardian's consent, with the reason shown in Messages;
   - refuses a text or an email to a number or address on the firm's stop list;
   - leaves a text queued between 9 PM and 9 AM in the firm's time zone, so the first run after 9 AM sends it;
   - refuses rather than sends when it cannot read the consent records or the stop list.

   Without it none of this applies and sending is exactly as it was. It is off by default only so that the tested sending path did not change in the same release as these rules.
3. **Each firm's owner has set the firm's time zone** in Settings, You. Every firm starts in Pacific time.
4. **Consent has been recorded** for every family the firm texts: the student's Profile, Texts and stop list, and each parent's form. The wording they agreed to is `TEXT_CONSENT` in `shared/consent.ts`; change its version whenever the words change.
5. **`/privacy` and `/terms` are reviewed by a lawyer.** Both pages say "Draft". The marked blanks (the operating company's legal name and postal address, the AI provider's training and retention terms, the database backup period) are filled in.

Check it on the live site with the click-through: with `TEXT_CONSENT=required`, a text to a parent with no consent shows "No consent to texts is recorded for this parent." in Messages; recording consent and approving again sends it; putting the number on the stop list refuses the next one.

## Staging: a second Supabase project

Production is the only linked project today. A second project lets a change be tried against a real database before it reaches families.

1. Make the project and point a local `.env.local` at it as `docs/TEST_PROJECT.md` says (same organization, a name that cannot be mistaken for production, its own keys).
2. Push the whole migration chain to it: `npx supabase link --project-ref <staging ref>`, then `npx supabase migration list --remote` and `npm run db:push`. Link back to production afterwards, and check with `npx supabase migration list --remote` which project you are on before every push.
3. In Vercel, Project → Settings → Environment Variables, give the **Preview** environment the staging project's `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` (and its own `GOOGLE_*` if Google is being tested there). Leave **Production** on the production project. A pull request's preview deployment then runs against staging.
4. Keep `TRANSPORT_EMAIL` and `TRANSPORT_TEXT` unset on Preview unless a send is being tested, and keep `SEND_ALLOWLIST` to the founders' own addresses on every environment.
