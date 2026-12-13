# Platinum

## Product

Platinum is a web workspace for a college-counseling firm. A counselor signs in on a laptop and keeps that firm's students, families, tasks, colleges, meetings, and essays in the firm's own database. An assistant drafts the follow-through (meeting notes, tasks, parent updates, briefs, reminders), and a person approves every outbound message before it can leave. Students and parents are reached by SMS, email, LINE, and WeChat, plus a thin page opened from a secret link. Approved messages wait 10 seconds, then the dispatcher sends them through a Transport and only to an allowlist of the founders' own numbers and accounts. The default Transport only logs. Email goes out through the approving counselor's Gmail when `TRANSPORT_EMAIL=gmail`. Text goes to the approving counselor's own iPhone when `TRANSPORT_TEXT=phone`: the dispatcher makes a job, the phone's Shortcut claims it from `/api/phone`, sends it with Messages, and reports back. With `TEXT_CONSENT=required` the dispatcher also refuses a text without recorded consent, refuses a stopped number or address, and holds texts outside 9 AM to 9 PM in the firm's time zone; it is off by default. The one send without a press is the owner's "Send reminders automatically" switch, for rule reminders only; apart from it, only the early access notice leaves without a press, and only to the founders' own inbox. A student also has their own pages in Platinum, under the secret link or a sign-in: their essays, files, tasks and a conversation with the counselor. A message a counselor types in a student's Platinum conversation or in an essay's chat posts at once, because it never leaves Platinum; anything that leaves still goes through approval and the outbox. The essay workspace is where a counselor and a student work on an essay: the essay is a Google Doc in the counselor's Drive when `ESSAY_DOCS=on` (otherwise the same editor saves in Platinum), with a plan page, a Plan tab the assistant builds from that page, the student's stories, comments and suggested edits sent as one review, a chat, and the counselor's queue under `Essays`. Until a privacy review, the only people in the product are invented, with one exception: the landing page's early access form saves what a visitor typed (name, work email, practice, number of counselors) in `early_access_requests`, which only the server writes and only the founders read, and emails a notice of it to the founders' own inbox.

## Stack and layout

React, Vite, TypeScript, Tailwind, Zustand, Zod, and Tiptap (the essay editor) in the browser. Supabase (Postgres, Auth, row level security) is the backend. Anthropic is called from the server only. `typescript` is TypeScript 6 (needed by ESLint’s type-aware rules); `@typescript/native` is TypeScript 7, and `npm run typecheck` uses that one.

- `src/` — the counselor and student screens, the Zustand store, and the browser Supabase client
- `api/` — the Vercel functions, `/api/ai`, `/api/student`, `/api/dispatch`, `/api/phone`, `/api/health`, and related. Every route goes through `server/http.ts`
- `server/` — the Claude call, prompts, transport, dispatcher, server Supabase clients, and the student-link read. Shared pieces every route uses:
  - `server/http.ts` — the front door: methods, size caps, Zod schemas, one error shape, request ids, rate limits
  - `server/env.ts` — the only reader of server settings
  - `server/log.ts` — the only log writer; it never writes a name, address, token, message text or prompt
  - `server/timeouts.ts` — the time limit for every call to the database, Google and the model
  - `server/anthropicClient.ts` — the one place a model client is made
  - `server/aiBudget.ts` — the firm's daily AI allowance, with a share per person
- `shared/` — Zod contracts used by the browser and the server
- `supabase/migrations/` — SQL migrations
- `src/data/seed.ts` and `src/data/fixtures.ts` — the invented sample caseload

## Commands

- `npm run dev` — local app, including `/api/ai` and `/api/student`
- `npm run typecheck` — TypeScript only
- `npm run lint` — ESLint
- `npm run test:notes` — offline checks, no keys and no network (it includes the offline isolation sweep, the access table check and the security header check)
- `npm run test:outbox` — offline checks of sending, the phone gateway and the outbox rules
- `npm run build` — typecheck and production build
- `npm run check:bundle` — after a build, fails if a server setting, a key or the preview reached the browser files
- `npm run docs:access` — writes `docs/ACCESS.md` from `docs/access.json`
- `npm run test:import` — the spreadsheet import checks only
- `npm run serve:dist` — serves `dist/` locally with the headers from `vercel.json`
- `npm run eval:profile` — calls Anthropic with invented data to compare drafts with and without a counselor profile; reads only `ANTHROPIC_API_KEY` from `.env.local`; never part of `test:notes`
- `npm run retention:report -- --linked` — counts, read only, what is older than a stated age in the linked project
- `npm run db:push` — apply migrations to the linked Supabase project
- `npm run db:types` — regenerate `src/lib/database.types.ts` from that project

`npm run test:ai` and `npm run test:agent` call Anthropic. `npm run test:isolation`, `test:phone:db`, `import:colleges` and `build:programs` write to the linked Supabase project. Each of these stops unless `ALLOW_LINKED_WRITES=1` is set for that run, and says which project it would touch. Do not run any of them unless the task says so.

## Hard rules

- This repository is public. Never commit secrets, keys, tokens, real people's names, interview notes, student data, or security findings.
- No secrets in client code. Only `VITE_` variables reach the browser.
- LLM calls happen only on the server.
- Every outbound message goes through approval and the outbox, and is never sent directly.
- Only invented people, schools, hospitals, and organizations in seed data.
- Schema changes are new migration files, never edits to old ones.
- Before writing a migration, run `npx supabase migration list` and name the file after the latest remote version.
- Never edit a migration that has been applied remotely.
- Only one person or agent pushes migrations at a time.
- No new state libraries, UI kits, or ORMs without approval.
- Don't touch files outside the current task's scope.
- Nothing calls a transport except the dispatcher. Nothing bypasses the allowlist. There are two exceptions. The first is the fixed wake email in `server/phoneGateway/wake.ts`, which goes only to the counselor's own allowlisted Gmail address and says only "Wake." The second is the early access notice in `server/earlyAccess.ts`, which goes only to the founders' own allowlisted inbox (`EARLY_ACCESS_TO`, and only while it is on `SEND_ALLOWLIST`; never an address from the request), from a founder's own Gmail (`EARLY_ACCESS_SENDER_USER_ID`), with the fixed subject "Early access request" and a plain-text body of only what the visitor typed into the form and the time.
- An essay is a Google Doc. Platinum's editor writes into it only what the signed-in person just did, through that person's own Google connection, changing only what they changed. Never anything the assistant produced, and never through another person's connection.
- Google never sends a share notice: sharing a doc passes `sendNotificationEmail=false`, and no new Google scope is added (`drive.file` only).
- The assistant never writes essay text, a comment or a suggested edit. There is one assistant; inside an essay it works in essay mode (`server/agent/essayMode.ts`) with its own tools and job, and what it proposes there waits for the counselor in the essay's Assistant tab.
- No student action in the essay workspace starts a model call (saving an essay, a plan page or a story, a chat message, a review, a step). The one student action that does, from before this rule, is an uploaded file being sorted when the firm sorts files automatically.
- The Plan tab is built by the assistant only from the plan page a person saved, and a counselor's own lines and marks are never changed by a build.
- Links between documents (an essay, a story, a plan page) are rows in the database (`workspace_links`), never text parsed at read time.
- Never pass `--yes` or any confirmation-skipping flag to a command that targets the production database. If the CLI asks for confirmation, stop and report.

## Workflow

One agent per branch. Run `npm run typecheck`, `npm run lint`, `npm run test:notes`, `npm run test:outbox` and `npm run build` before reporting done; CI (`.github/workflows/ci.yml`) runs the same on every pull request. A new table, public function or route action must be added to `docs/access.json`, or `test:notes` fails. Report the files changed and how to verify.

At the start of every session, read docs/BUILD_LOG.md. Before ending a session, or when stopping mid-task, update it so a different agent can continue without context.

## Copy and i18n

The UI is English. A parent message is in `en`, `zh-Hans`, or `zh-Hant`, following `Parent.language`. Chinese must read naturally, not like a literal translation.
