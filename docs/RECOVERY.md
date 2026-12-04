# Backup and recovery

What is kept if something goes wrong, how to get it back, and what to do if a key leaks. Nothing here is automatic: each step is done by hand by a founder. Check the Supabase and Vercel dashboards for what your plan actually includes before relying on any of it.

## What is backed up, and what is not

Platinum keeps everything in one Supabase project:

| What | Where | In Supabase's database backups? |
| --- | --- | --- |
| Students, parents, tasks, meetings, notes, drafts, messages, activity, members, settings | Postgres, schema `public` | Yes |
| Sign-ins (email, password hash) | Postgres, schema `auth` | Yes |
| Uploaded files (transcripts, essays, photos, PDFs) | Storage, bucket `documents`, one folder per firm (`<firm id>/…`) | **No** |
| Google refresh tokens | Postgres, encrypted with `GOOGLE_TOKEN_KEY` | Yes, but unreadable without that key |
| Server settings and keys | Vercel environment variables | No (Vercel keeps them; copy them to a password manager) |

**Database backups.** Supabase's backups depend on the plan: the paid plans keep daily backups for a number of days (and offer point-in-time recovery as an add-on); the free plan does not give restorable backups. Open Supabase → Database → Backups to see what this project has. **Checking this setting is a manual step.** If it shows no backups, the only copy of the data is the live database.

**Stored files are not in those backups.** A database restore brings back the `documents` rows but not the files they point at. To keep a copy of the files, copy the bucket on a schedule, for example with the Supabase CLI from a machine that holds the service role key:

```sh
# every object in the bucket, into a local folder (repeat on a schedule; keep the copies somewhere private)
npx supabase storage cp -r ss:///documents ./documents-backup --experimental
```

or with any S3-compatible tool against Supabase's S3 endpoint (Storage → Settings → S3 access). The copies hold students' documents: keep them encrypted and private.

## Restoring

1. **Database.** Supabase → Database → Backups → Restore (or point-in-time recovery, if the add-on is on). A restore replaces the whole database: anything written after the backup is lost, including messages queued since. Put the app in a known state first: tell the counselors, wait for queued messages to go (they leave within 10 seconds of approval), then restore.
2. **Files.** Copy the saved bucket folder back with the same tool, into the same paths. A `documents` row whose file is missing shows as a file that cannot be opened; it does not break a page.
3. **After a restore,** sign in as a counselor and open Today, a student, Messages and Documents. Check `GET /api/health` answers 200.

## Exporting one firm by hand

- **From the app:** Settings → Data → **Download my data**. Any member can. It makes one zip in the browser with CSV files for students, parents, tasks, meetings (with notes and approved recaps), colleges and sent messages. It holds no ids and no files; `students.csv` imports back through Import students.
- **As an operator,** for everything including ids: in the Supabase SQL editor (or `psql` with the database connection string), for each table in `public` that has a `firm_id` column, export its rows for that firm, for example:

  ```sql
  -- the tables that hold a firm's rows
  select table_name from information_schema.columns
  where table_schema = 'public' and column_name = 'firm_id' order by 1;

  -- then, for each, as CSV from psql:
  \copy (select * from public.students where firm_id = '<firm id>') to 'students.csv' csv header
  ```

  Add the firm's own row (`select * from public.firms where id = '<firm id>'`) and its files: everything under `documents/<firm id>/` in Storage. Leave out `google_connections` (encrypted tokens are of no use outside this project) and keep the export as private as the database.

## If a key leaks

Rotate the leaked key first, then the ones that depend on it. After each change in Vercel, **redeploy** (Vercel reads environment variables at build and start). Where a step says "everyone", it means every counselor and student of every firm.

| Key (Vercel name) | Where it is rotated | What breaks, and for whom |
| --- | --- | --- |
| **Supabase service role key** (`SUPABASE_SERVICE_ROLE_KEY`) | Supabase → Settings → API keys: make a new secret key, put it in Vercel, redeploy, then revoke the old one. On a project still on the legacy JWT keys, rotating means rotating the JWT secret (next row). | With the new key in place, nothing for users. Between revoking the old key and the redeploy, every server function that uses it answers 503: sending, files, invitations, the student link, the assistant, Google. **Do this first** if it leaked: it bypasses every row level rule. |
| **Supabase anon / publishable key** (`VITE_SUPABASE_ANON_KEY`, `SUPABASE_ANON_KEY` if set) | Same page. It is public by design (it is in every browser); rotate it only if the project's rules were ever loosened. | It is built into the browser files, so a redeploy is needed. Open tabs keep the old one and fail until they reload. |
| **Supabase JWT secret** (legacy keys only) | Supabase → Settings → JWT. | Signs every session and both legacy keys: **everyone is signed out**, and the anon and service role keys both change. Update both in Vercel and redeploy at once. |
| **Anthropic key** (`ANTHROPIC_API_KEY`) | Anthropic console: make a new key, put it in Vercel, redeploy, revoke the old. | Until the redeploy, every AI feature (drafts after a meeting, the assistant, translation, file sorting, college lists) says it is not available. Nothing stored is affected. Check the console's usage for the leaked key's period. |
| **Google client secret** (`GOOGLE_CLIENT_SECRET`) | Google Cloud → APIs & Services → Credentials → the OAuth client → add a secret, put it in Vercel, redeploy, then delete the old secret. | Google keeps two secrets during the change, so no counselor has to reconnect. Between deleting the old secret and the redeploy, Gmail sending, Drive and Calendar fail. |
| **Google token key** (`GOOGLE_TOKEN_KEY`) | Make a new 32-byte value (`openssl rand -base64 32`), put it in Vercel, redeploy. | It encrypts every stored Google refresh token and signs the Google sign-in step. After a change **every counselor's Google connection becomes unreadable**: Settings → Google shows "Needs reconnecting" with **Reconnect**, Gmail sending stops, Drive and Calendar stop, and texts through the iPhone stop too (the phone is woken through Gmail). Each counselor reconnects Google once. A sign-in to Google that was half done at the moment of the change fails and is simply tried again. If it leaked, also revoke the stored tokens at Google: ask each counselor to remove Platinum at myaccount.google.com → Security → Third-party access, then reconnect. |
| **A phone's key** (on the counselor's iPhone, in the Shortcut) | In the app: Settings → Phone → **Revoke this phone**, then pair it again. | That counselor's texts go back to "Open in Messages" (sent by hand) until the phone is paired again. Keys are stored only as hashes; there is no server-wide phone secret. |
| **A student link** | In the app: the student's page → Student link → **New link** (replaces it) or **Revoke**. | Only that student's link. The old link stops working at once; links are stored only as hashes. |
| **`SEND_ALLOWLIST`** | Not a key, but it decides who may be written to. If it was changed by someone who should not have, set it back in Vercel and redeploy. | Nothing for users; sends to an address no longer on it are refused. |

After any rotation: check `GET /api/health`, sign in, open Settings → Google and Settings → Phone, and approve one message to a founder's own address.

## What is not covered

- There is no automatic copy of stored files. Until one is set up, losing the bucket loses the files.
- Vercel environment variables are not backed up by Platinum. Keep a copy of every value in a password manager the founders share.
- Restoring one firm without touching the others is not possible from a whole-database backup; it would be done by hand from an operator export like the one above.
