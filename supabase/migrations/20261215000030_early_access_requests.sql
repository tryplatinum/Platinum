-- Early access requests from the landing page's form. Add only.
--
--   early_access_requests   one row a request: the name, work email, practice
--                           name and number of counselors the visitor typed,
--                           when it came in, and when the notice of it was
--                           emailed to the founders' inbox (null until then,
--                           and for good when the email did not go out).
--
-- Who reads and writes: nobody but the server. POST /api/student early_access
-- inserts a row with the service role and marks it emailed. No browser role
-- (anon or authenticated) has a policy or a privilege on it: a signed-out
-- visitor, a member of a firm, a student and the student link read nothing,
-- write nothing and cannot tell whether a row exists. The founders read the
-- rows in the Supabase dashboard.
--
-- These are real people's details (the first the product keeps). Deletion:
-- on request, by hand (write to the founders; the privacy page says so). Not
-- part of any firm, so no firm export or firm deletion touches it.
-- scripts/retention-report.ts counts it by created_at.
--
-- Numbered 030 on Dec 12, 2026: the remote holds 001 to 026, 028 and 029,
-- and 027 stays unused. This file names nothing any other migration made, so
-- it applies with or without any of them.
--
-- Not pushed.

create table public.early_access_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  email text not null check (char_length(email) between 3 and 254 and email like '%_@_%'),
  practice text not null check (char_length(practice) between 1 and 160),
  counselors text not null check (counselors in ('Just me', '2 to 5', '6 to 10', 'More than 10')),
  created_at timestamptz not null default now(),
  -- When the notice went to the founders' inbox. Null: it did not (no sender
  -- or recipient set, the recipient off SEND_ALLOWLIST, or Gmail failed).
  emailed_at timestamptz
);

comment on table public.early_access_requests is 'Early access requests from the landing page. Service role only: no browser role reads or writes it.';

-- The founders read them newest first; the retention report counts by age.
create index early_access_requests_created_idx on public.early_access_requests (created_at);

alter table public.early_access_requests enable row level security;

-- No policy for any role. The server writes with the service role.
revoke all on table public.early_access_requests from public, anon, authenticated;
grant select, insert, update, delete on table public.early_access_requests to service_role;
