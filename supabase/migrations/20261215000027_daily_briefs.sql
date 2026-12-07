-- The morning summary at the top of Today's briefing (docs/daily-brief/PLAN.md
-- section 6). Add only.
--
--   daily_briefs   one row a member a day: the few short lines the assistant
--                  wrote for that member's own Today, where each links to (a
--                  path inside /app), the model that wrote them, how many
--                  writes that day took (at most 3: the first and two "Write
--                  again"), and the state of the day's summary (writing,
--                  ready, no_facts, allowance, failed). Never the facts it was
--                  written from, and never a student's or parent's text.
--
-- Who reads and writes: a member reads only their own rows, in a firm they
-- belong to; nobody else in the firm, the owner included, reads them. No
-- signed-in person writes, changes or removes a row: only the server (the
-- service role) does. A student, the student link and anyone not signed in
-- read nothing.
--
-- Deletion: a row goes with its member (leaving the firm or being removed:
-- the firm_members row) and with its firm. Rows of a day more than 14 days
-- back are removed by the server (on write, and in the dispatcher's sweep);
-- daily_briefs_day_idx serves that. Not in the data export: the lines are
-- made from records that are exported, and can be written again.
--
-- Counselor-only: never read by a student page, /me, the student link, a
-- parent message or the assistant's context.
--
-- Numbered 027 after `npx supabase migration list --remote` (read only, Dec
-- 7, 2026) showed 20261215000025 and 20261215000026 on the remote; another
-- branch holds a different 026. This file names nothing either 025 or 026
-- made (only firms, firm_members, is_firm_member and set_updated_at, all
-- older), so it applies with or without either of them.
--
-- Not pushed.

create table public.daily_briefs (
  firm_id uuid not null,
  user_id uuid not null,
  -- The firm's day the summary is for.
  day date not null,
  state text not null default 'writing' check (state in ('writing', 'ready', 'no_facts', 'allowance', 'failed')),
  -- At most 5 lines, each { text, to, ref, href }.
  lines jsonb not null default '[]'::jsonb check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) <= 5 and pg_column_size(lines) <= 8192),
  model text not null default '' check (char_length(model) <= 80),
  -- Writes that took a unit of the AI allowance today: the first and up to two more.
  writes smallint not null default 0 check (writes between 0 and 3),
  -- When the lines were last written ("Written this morning at 8:02"); created_at is when the day's row was claimed.
  written_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (firm_id, user_id, day),
  -- A summary with lines was written.
  check (state <> 'ready' or written_at is not null),
  -- Leaving the firm, being removed, or the firm being deleted removes the rows.
  foreign key (firm_id, user_id) references public.firm_members (firm_id, user_id) on delete cascade
);

-- The 14-day cleanup, firm-wide in the sweep.
create index daily_briefs_day_idx on public.daily_briefs (day);

create trigger set_updated_at before update on public.daily_briefs
  for each row execute function public.set_updated_at();

alter table public.daily_briefs enable row level security;

-- A member reads their own rows only. No insert, update or delete policy: the
-- server writes with the service role.
create policy daily_briefs_select on public.daily_briefs
  for select to authenticated
  using (user_id = (select auth.uid()) and public.is_firm_member(firm_id));

revoke all on table public.daily_briefs from public, anon, authenticated;
grant select on table public.daily_briefs to authenticated;
grant all on table public.daily_briefs to service_role;
