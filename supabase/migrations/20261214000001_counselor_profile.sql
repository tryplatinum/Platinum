-- How one counselor works, kept for that counselor alone.
--
-- The assistant keeps a picture of how each member of a firm works, so it can
-- bring up the right student at the right moment. Three tables, each private
-- to the member it is about: nobody else in the firm, the owner included, can
-- read or write another member's rows.
--
--   * counselor_profiles   one row a member. `stated` is what they told it,
--                          `learned` is what the app's own code counted from
--                          the firm's records. No model writes either.
--   * counselor_touches    a count, by day, of how often this member worked on
--                          a student: opened, met, messaged, task, file. Those
--                          five words and a number; no page text, and nothing
--                          finer than a day.
--   * observations         something worth saying to this member, with the
--                          numbers and record ids it rests on, and what they
--                          did about it.
--
-- Nothing here sends anything, changes how approval works, or changes what an
-- existing table means. The app works the same before this file is applied: a
-- missing table is read as "no profile".

-- ── The profile ─────────────────────────────────────────────────────────────

create table public.counselor_profiles (
  firm_id uuid not null,
  user_id uuid not null,
  stated jsonb not null default '{}'::jsonb check (jsonb_typeof(stated) = 'object' and pg_column_size(stated) <= 32768),
  learned jsonb not null default '{}'::jsonb check (jsonb_typeof(learned) = 'object' and pg_column_size(learned) <= 262144),
  learned_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (firm_id, user_id),
  -- Leaving the firm, or the firm being deleted, removes the row.
  foreign key (firm_id, user_id) references public.firm_members (firm_id, user_id) on delete cascade
);

create trigger set_updated_at before update on public.counselor_profiles
  for each row execute function public.set_updated_at();

-- ── Touches ─────────────────────────────────────────────────────────────────

create table public.counselor_touches (
  firm_id uuid not null,
  user_id uuid not null,
  student_id uuid not null,
  day date not null,
  kind text not null check (kind in ('opened', 'met', 'messaged', 'task', 'file')),
  count integer not null default 1 check (count > 0),
  primary key (firm_id, user_id, student_id, day, kind),
  foreign key (firm_id, user_id) references public.firm_members (firm_id, user_id) on delete cascade,
  -- Deleting a student deletes what was counted about them.
  foreign key (firm_id, student_id) references public.students (firm_id, id) on delete cascade
);

create index counselor_touches_student_idx on public.counselor_touches (firm_id, student_id);
create index counselor_touches_member_day_idx on public.counselor_touches (firm_id, user_id, day);

-- ── Observations ────────────────────────────────────────────────────────────

create table public.observations (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null,
  user_id uuid not null,
  -- Null when it is about the caseload or a day, not one student.
  student_id uuid,
  kind text not null check (char_length(kind) between 1 and 40),
  -- The numbers and record ids it rests on.
  fact jsonb not null default '{}'::jsonb check (jsonb_typeof(fact) = 'object' and pg_column_size(fact) <= 8192),
  -- The same observation is never made twice for one member.
  key text not null check (char_length(key) between 1 and 200),
  status text not null default 'new' check (status in ('new', 'shown', 'acted', 'later', 'dismissed')),
  snooze_until timestamptz,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (firm_id, user_id, key),
  foreign key (firm_id, user_id) references public.firm_members (firm_id, user_id) on delete cascade,
  foreign key (firm_id, student_id) references public.students (firm_id, id) on delete cascade
);

create index observations_member_status_idx on public.observations (firm_id, user_id, status);
create index observations_student_idx on public.observations (firm_id, student_id);

-- ── Who may read and write ──────────────────────────────────────────────────
-- One rule for all three: the row is the caller's own, in a firm the caller is
-- a member of. There is no policy for anyone else, so another member and the
-- owner get nothing.

alter table public.counselor_profiles enable row level security;
alter table public.counselor_touches enable row level security;
alter table public.observations enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array['counselor_profiles', 'counselor_touches', 'observations'] loop
    execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()) and public.is_firm_member(firm_id))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()) and public.is_firm_member(firm_id))', t || '_insert', t);
    execute format(
      'create policy %I on public.%I for update to authenticated using (user_id = (select auth.uid()) and public.is_firm_member(firm_id)) with check (user_id = (select auth.uid()) and public.is_firm_member(firm_id))',
      t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = (select auth.uid()) and public.is_firm_member(firm_id))', t || '_delete', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
  end loop;
end
$$;

-- ── Counting a touch up ─────────────────────────────────────────────────────
-- A list of { student_id, day, kind, count }. Each is added to the caller's own
-- row for that student, day and kind. It runs as the caller (security invoker),
-- so the policies above apply to every row it writes, and it never takes a
-- firm or a user id from the caller: both come from who is signed in. A day
-- more than two days from today, a student of another firm, or an unknown kind
-- is passed over.

create function public.record_touches(touches jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  my_firm uuid;
  written integer := 0;
begin
  if me is null or touches is null or jsonb_typeof(touches) <> 'array' or jsonb_array_length(touches) > 200 then
    return 0;
  end if;
  select m.firm_id into my_firm from public.firm_members m where m.user_id = me;
  if my_firm is null then
    return 0;
  end if;

  with wanted as (
    select
      (t ->> 'student_id')::uuid as student_id,
      (t ->> 'day')::date as day,
      t ->> 'kind' as kind,
      least(greatest(coalesce((t ->> 'count')::integer, 1), 1), 1000) as count
    from jsonb_array_elements(touches) as t
    where t ->> 'student_id' ~ '^[0-9a-fA-F-]{36}$'
      and t ->> 'day' ~ '^\d{4}-\d{2}-\d{2}$'
      and t ->> 'kind' in ('opened', 'met', 'messaged', 'task', 'file')
      and coalesce(t ->> 'count', '1') ~ '^\d{1,6}$'
  ),
  summed as (
    select w.student_id, w.day, w.kind, sum(w.count)::integer as count
    from wanted w
    join public.students s on s.id = w.student_id and s.firm_id = my_firm
    where w.day between current_date - 2 and current_date + 2
    group by w.student_id, w.day, w.kind
  ),
  done as (
    insert into public.counselor_touches as c (firm_id, user_id, student_id, day, kind, count)
    select my_firm, me, s.student_id, s.day, s.kind, case when s.kind = 'opened' then 1 else s.count end from summed s
    on conflict (firm_id, user_id, student_id, day, kind)
    -- "opened" is once a student a day, however many devices say so.
    do update set count = case when c.kind = 'opened' then 1 else least(c.count + excluded.count, 100000) end
    returning 1
  )
  select count(*)::integer into written from done;
  return written;
end
$$;

revoke execute on function public.record_touches(jsonb) from public, anon;
grant execute on function public.record_touches(jsonb) to authenticated;
