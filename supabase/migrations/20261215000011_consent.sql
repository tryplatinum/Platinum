-- Consent to be texted, a firm's stop list, the firm's time zone, and what
-- leaving a firm removes. Adds two tables, one column and one trigger; drops
-- nothing and changes no stored value.
--
-- Safe to push alone: it needs only the tables earlier migrations made and
-- refs_stay_in_firm() from 20261215000001. Until it is pushed, the app hides
-- the consent and stop controls, the dispatcher treats every firm as being in
-- Pacific time, and (only when TEXT_CONSENT=required is set on the server)
-- refuses every text, since no consent can be found.

-- ── 1. Consent to be texted ────────────────────────────────────────────────
--
-- One row each time a person agreed to texts from the firm. A student's own
-- agreement and a parent or guardian's agreement for a student are separate
-- rows (`agreed_by`). A row is never deleted or rewritten: withdrawing stamps
-- `withdrawn_at`, and a new agreement is a new row.

create table public.contact_consents (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  student_id uuid not null,
  -- Whose number the texts go to: the student, or one of their parents.
  contact_kind text not null check (contact_kind in ('student', 'parent')),
  parent_id uuid references public.parents (id) on delete cascade,
  channel text not null default 'text' check (channel in ('text')),
  -- Who agreed: the person texted, or for a student a parent or guardian on their behalf.
  agreed_by text not null check (agreed_by in ('self', 'guardian')),
  agreed_on date not null,
  -- The version of the sentence they agreed to (shared/consent.ts holds the words).
  wording_version text not null check (char_length(wording_version) between 1 and 80),
  note text check (note is null or char_length(note) <= 500),
  recorded_by uuid references auth.users (id) on delete set null,
  recorded_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  withdrawn_by uuid references auth.users (id) on delete set null,
  check ((contact_kind = 'parent') = (parent_id is not null)),
  -- A parent agrees for themselves; only a student's texts can be agreed to by a guardian.
  check (contact_kind = 'student' or agreed_by = 'self'),
  foreign key (firm_id, student_id) references public.students (firm_id, id) on delete cascade
);

create index contact_consents_student_idx on public.contact_consents (firm_id, student_id);
create index contact_consents_parent_idx on public.contact_consents (parent_id) where parent_id is not null;

alter table public.contact_consents enable row level security;
revoke all on public.contact_consents from public, anon;
grant select, insert, update on public.contact_consents to authenticated;
grant all on public.contact_consents to service_role;

create policy contact_consents_select on public.contact_consents
  for select to authenticated using (public.is_firm_member(firm_id));
create policy contact_consents_insert on public.contact_consents
  for insert to authenticated with check (public.is_firm_member(firm_id));
create policy contact_consents_update on public.contact_consents
  for update to authenticated using (public.is_firm_member(firm_id)) with check (public.is_firm_member(firm_id));
-- No delete policy: a consent is withdrawn, never erased. It goes with its student or parent.

drop trigger if exists refs_stay_in_firm on public.contact_consents;
create trigger refs_stay_in_firm before insert or update of firm_id, parent_id on public.contact_consents
  for each row execute function public.refs_stay_in_firm('parent_id:parents');

-- Who recorded or withdrew it is the signed-in person, whatever the row says.
-- Once written, only the withdrawal may change, and only once.
create or replace function public.consent_written_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    if caller is not null then
      new.recorded_by := caller;
      new.recorded_at := now();
    end if;
    new.withdrawn_at := null;
    new.withdrawn_by := null;
    if new.contact_kind = 'parent' and not exists (
      select 1 from public.parents p where p.id = new.parent_id and p.firm_id = new.firm_id and p.student_id = new.student_id
    ) then
      raise exception 'That parent is not one of this student''s.' using errcode = '23514';
    end if;
    return new;
  end if;

  if (new.firm_id, new.student_id, new.contact_kind, new.parent_id, new.channel, new.agreed_by, new.agreed_on, new.wording_version, new.note, new.recorded_by, new.recorded_at)
     is distinct from
     (old.firm_id, old.student_id, old.contact_kind, old.parent_id, old.channel, old.agreed_by, old.agreed_on, old.wording_version, old.note, old.recorded_by, old.recorded_at) then
    raise exception 'A recorded consent cannot be changed. Withdraw it and record a new one.' using errcode = '42501';
  end if;
  if old.withdrawn_at is not null then
    if new.withdrawn_at is distinct from old.withdrawn_at or new.withdrawn_by is distinct from old.withdrawn_by then
      raise exception 'This consent was already withdrawn.' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.withdrawn_at is not null then
    new.withdrawn_at := now();
    new.withdrawn_by := coalesce(caller, new.withdrawn_by);
  else
    new.withdrawn_by := null;
  end if;
  return new;
end
$$;

revoke all on function public.consent_written_() from public, anon, authenticated;

create trigger consent_written before insert or update on public.contact_consents
  for each row execute function public.consent_written_();

-- ── 2. The firm's stop list ────────────────────────────────────────────────
--
-- A number or an address that asked not to be contacted. Kept as the
-- dispatcher compares it: a phone number as digits with a leading +, an email
-- address in lower case. Any member may add or remove one.

create table public.contact_stops (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  channel text not null check (channel in ('text', 'email')),
  value text not null check (
    (channel = 'text' and value ~ '^\+[0-9]{8,15}$')
    or (channel = 'email' and value = lower(btrim(value)) and char_length(value) between 3 and 320 and value ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')
  ),
  note text check (note is null or char_length(note) <= 500),
  added_by uuid references auth.users (id) on delete set null,
  added_at timestamptz not null default now(),
  unique (firm_id, channel, value)
);

alter table public.contact_stops enable row level security;
revoke all on public.contact_stops from public, anon;
grant select, insert, delete on public.contact_stops to authenticated;
grant all on public.contact_stops to service_role;

create policy contact_stops_select on public.contact_stops
  for select to authenticated using (public.is_firm_member(firm_id));
create policy contact_stops_insert on public.contact_stops
  for insert to authenticated with check (public.is_firm_member(firm_id));
create policy contact_stops_delete on public.contact_stops
  for delete to authenticated using (public.is_firm_member(firm_id));

create or replace function public.stop_added_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    new.added_by := (select auth.uid());
    new.added_at := now();
  end if;
  return new;
end
$$;

revoke all on function public.stop_added_() from public, anon, authenticated;

create trigger stop_added before insert on public.contact_stops
  for each row execute function public.stop_added_();

-- ── 3. The firm's time zone ────────────────────────────────────────────────
--
-- For quiet hours: no text is handed over before 9 AM or after 9 PM where the
-- firm is. US zones only. Every firm starts in Pacific time; an owner changes
-- it in Settings.

alter table public.firms
  add column if not exists time_zone text not null default 'America/Los_Angeles'
  check (time_zone in (
    'America/New_York', 'America/Detroit', 'America/Chicago', 'America/Denver', 'America/Phoenix',
    'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu', 'America/Puerto_Rico'
  ));

-- ── 4. Leaving a firm takes the member's assistant conversations with it ───
--
-- The conversation is the member's own. Its messages are removed when they
-- leave or are removed; the thread row stays, empty and untitled, because the
-- firm's pending drafts (proposals) hang from it.

create or replace function public.membership_ended_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.agent_messages m
  using public.agent_threads t
  where m.thread_id = t.id and t.firm_id = old.firm_id and t.counselor_id = old.user_id;
  update public.agent_threads t set title = null
  where t.firm_id = old.firm_id and t.counselor_id = old.user_id and t.title is not null;
  return old;
end
$$;

revoke all on function public.membership_ended_() from public, anon, authenticated;

drop trigger if exists membership_ended on public.firm_members;
create trigger membership_ended after delete on public.firm_members
  for each row execute function public.membership_ended_();

-- ── 5. Deleting a firm ─────────────────────────────────────────────────────
--
-- Only an owner who is the firm's last member, after typing the firm's name.
-- Everything the firm holds goes with it in one statement (every table refers
-- to the firm with on delete cascade). Stored files and Google grants are
-- removed by the server before this runs, since only it can reach them.

create or replace function public.delete_firm(confirm_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  firm uuid;
  firm_name text;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  select m.firm_id into firm from public.firm_members m where m.user_id = caller and m.role = 'owner';
  if firm is null then
    raise exception 'Only the firm''s owner can delete the firm.' using errcode = '42501';
  end if;
  select f.name into firm_name from public.firms f where f.id = firm for update;
  if (select count(*) from public.firm_members m where m.firm_id = firm) > 1 then
    raise exception 'Remove the other members first. Then the firm can be deleted.' using errcode = 'PI011';
  end if;
  if confirm_name is null or btrim(confirm_name) <> btrim(firm_name) then
    raise exception 'Type the firm''s name exactly to delete it.' using errcode = '22023';
  end if;
  delete from public.firms f where f.id = firm;
end
$$;

revoke execute on function public.delete_firm(text) from public, anon;
grant execute on function public.delete_firm(text) to authenticated;
