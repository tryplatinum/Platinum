-- The firm's Activity log is a record members add to and never rewrite, and the
-- lines about who can reach the firm's data are written by the database from
-- who is signed in.
--
-- Tightened:
--   * Activity is append-only for members. Nobody signed in can delete a line
--     (the member delete policy and grant go), and an update that would change
--     a line is refused. An unchanged row sent again in a batch of edits is let
--     through as before, so saving still works. Deleting a student or a firm
--     still removes that student's lines: the cascade is the database's own.
--   * A new column, activity.kind, names a line the database wrote about who can
--     reach the firm's data. Members cannot set it: their own lines are always
--     'counselor' lines written as themselves (as before) and carry no kind.
--   * The database writes one line, from who is signed in, when:
--       a counselor or a student is invited                     (invitations)
--       students are deleted                                    (students)
--       a member's Google is connected or disconnected          (google_connections)
--       a phone is paired or disconnected                       (phone_devices)
--       reminder rules start or stop sending automatically      (reminder_rules)
--       a student link is made, replaced or revoked             (student_links)
--     and through record_export() when someone downloads the firm's data.
--   Already written by the database before this file, unchanged: a member's role
--   changed, a member joined, left or was removed, a student made a sign-in, a
--   member turned a student's sign-in on or off, a student deleted their sign-in.
--
-- Loosened: nothing. No existing row changes; existing lines get no kind.
-- Safe to apply alone and again in order: it adds a column, functions and
-- triggers, and replaces two policies.

-- ── Who may change a line ───────────────────────────────────────────────────

alter table public.activity
  add column if not exists kind text check (kind is null or kind in (
    'member_invited', 'student_invited', 'students_deleted', 'data_exported',
    'google_connected', 'google_disconnected', 'phone_paired', 'phone_disconnected',
    'reminders_automatic', 'reminders_waiting', 'student_link_made', 'student_link_revoked'
  ));

-- Members never delete a line. The firm's own cascades (a student or the firm
-- deleted) are the database's and are not refused.
drop policy if exists activity_delete on public.activity;
revoke delete on table public.activity from authenticated;

-- A member's insert: a counselor line, written as themselves, with no kind.
drop policy if exists activity_insert on public.activity;
create policy activity_insert on public.activity for insert to authenticated
  with check (public.is_firm_member(firm_id) and actor = 'counselor' and actor_user = (select auth.uid()) and kind is null);

-- Update stays granted and the policy stays, because apply_changes saves a batch
-- with "insert … on conflict do update", which sends a line the browser already
-- saved back unchanged. This refuses any change to a line by someone signed in.
create function public.activity_is_append_only_()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  -- The browser holds times to the millisecond, so a line it sends back is
  -- compared at that precision; the stored row is kept exactly as it was.
  if (new.firm_id, new.student_id, date_trunc('milliseconds', new.at), new.actor, new.text, new.actor_user, new.kind)
     is distinct from (old.firm_id, old.student_id, date_trunc('milliseconds', old.at), old.actor, old.text, old.actor_user, old.kind) then
    raise exception 'An Activity line cannot be changed once it is written.' using errcode = '42501';
  end if;
  return old;
end
$$;

revoke execute on function public.activity_is_append_only_() from public, anon, authenticated;

drop trigger if exists activity_is_append_only on public.activity;
create trigger activity_is_append_only before update on public.activity
  for each row execute function public.activity_is_append_only_();

-- ── Writing a line ──────────────────────────────────────────────────────────

-- A member's name as the firm knows it, for a sentence. Not callable by anyone.
create function public.member_name_(firm uuid, person uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select nullif(btrim(m.display_name), '') from public.firm_members m where m.firm_id = firm and m.user_id = person),
    'A member')
$$;

revoke execute on function public.member_name_(uuid, uuid) from public, anon, authenticated;

-- Writes one database line. Nothing when the firm is being deleted (the line
-- would go with it), and the person is left out when their sign-in is being
-- deleted. Not callable by anyone: the triggers and record_export call it.
create function public.write_line_(firm uuid, student uuid, person uuid, line_kind text, line text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.firms f where f.id = firm) then
    return;
  end if;
  if student is not null and not exists (select 1 from public.students s where s.firm_id = firm and s.id = student) then
    student := null;
  end if;
  insert into public.activity (firm_id, student_id, actor, actor_user, kind, text)
  values (
    firm, student, 'system',
    case when person is not null and exists (select 1 from auth.users u where u.id = person) then person end,
    line_kind, line);
end
$$;

revoke execute on function public.write_line_(uuid, uuid, uuid, text, text) from public, anon, authenticated;

-- ── Invitations ─────────────────────────────────────────────────────────────

create function public.log_invitation_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  doer uuid := coalesce((select auth.uid()), new.created_by);
  student_name text;
begin
  if new.kind = 'counselor' then
    perform public.write_line_(new.firm_id, null, doer, 'member_invited',
      public.member_name_(new.firm_id, doer) || ' invited a counselor to join the firm.');
  else
    select s.first_name into student_name from public.students s where s.firm_id = new.firm_id and s.id = new.student_id;
    perform public.write_line_(new.firm_id, new.student_id, doer, 'student_invited',
      public.member_name_(new.firm_id, doer) || ' invited ' || coalesce(student_name, 'a student') || ' to make a sign-in.');
  end if;
  return null;
end
$$;

revoke execute on function public.log_invitation_() from public, anon, authenticated;

drop trigger if exists log_invitation on public.invitations;
create trigger log_invitation after insert on public.invitations
  for each row execute function public.log_invitation_();

-- ── Students deleted ────────────────────────────────────────────────────────
-- One line for each statement, about the firm and not the student (the
-- student's own lines go with them), with a count and no names.

create function public.log_students_deleted_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  doer uuid := (select auth.uid());
  grp record;
begin
  for grp in select g.firm_id, count(*) as n from gone g group by g.firm_id loop
    perform public.write_line_(grp.firm_id, null, doer, 'students_deleted',
      case when doer is null then 'Platinum' else public.member_name_(grp.firm_id, doer) end
      || ' deleted ' || case when grp.n = 1 then 'a student' else grp.n || ' students' end || '.');
  end loop;
  return null;
end
$$;

revoke execute on function public.log_students_deleted_() from public, anon, authenticated;

drop trigger if exists log_students_deleted on public.students;
create trigger log_students_deleted after delete on public.students
  referencing old table as gone
  for each statement execute function public.log_students_deleted_();

-- ── Google ──────────────────────────────────────────────────────────────────
-- The server writes the row for the signed-in person; a removal by an owner
-- deletes the removed member's row as the owner.

create function public.log_google_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  whose uuid := coalesce(new.user_id, old.user_id);
  firm uuid := coalesce(new.firm_id, old.firm_id);
  doer uuid := coalesce((select auth.uid()), whose);
  subject text := public.member_name_(firm, doer);
begin
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.connected_at is distinct from old.connected_at) then
    perform public.write_line_(firm, null, doer, 'google_connected',
      subject || ' connected Google' || case when doer = whose then '' else ' for ' || public.member_name_(firm, whose) end || '.');
  elsif tg_op = 'DELETE' then
    perform public.write_line_(firm, null, doer, 'google_disconnected',
      subject || ' disconnected Google' || case when doer = whose then '' else ' for ' || public.member_name_(firm, whose) end || '.');
  end if;
  return null;
end
$$;

revoke execute on function public.log_google_() from public, anon, authenticated;

drop trigger if exists log_google on public.google_connections;
create trigger log_google after insert or update of connected_at or delete on public.google_connections
  for each row execute function public.log_google_();

-- ── Phones ──────────────────────────────────────────────────────────────────

create function public.log_phone_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  doer uuid := coalesce((select auth.uid()), new.counselor_id);
begin
  if tg_op = 'INSERT' then
    perform public.write_line_(new.firm_id, null, doer, 'phone_paired',
      public.member_name_(new.firm_id, doer) || ' paired a phone to send texts.');
  elsif old.revoked_at is null and new.revoked_at is not null then
    perform public.write_line_(new.firm_id, null, doer, 'phone_disconnected',
      public.member_name_(new.firm_id, doer) || ' disconnected '
      || case when doer = new.counselor_id then 'their phone' else public.member_name_(new.firm_id, new.counselor_id) || '’s phone' end || '.');
  end if;
  return null;
end
$$;

revoke execute on function public.log_phone_() from public, anon, authenticated;

drop trigger if exists log_phone on public.phone_devices;
create trigger log_phone after insert or update of revoked_at on public.phone_devices
  for each row execute function public.log_phone_();

-- ── Sending reminders automatically ─────────────────────────────────────────
-- One line for each save: how many rules started sending without asking, or
-- went back to waiting for approval. Rows of one save share now(), which is how
-- the second rule of a save finds the line the first one wrote.

create function public.log_reminder_mode_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  doer uuid := (select auth.uid());
  was_automatic boolean := tg_op = 'UPDATE' and old.mode = 'automatic';
  line_kind text;
  found_line public.activity;
  n integer;
begin
  if new.mode = 'automatic' and not was_automatic then
    line_kind := 'reminders_automatic';
  elsif was_automatic and new.mode = 'needs_approval' then
    line_kind := 'reminders_waiting';
  else
    return null;
  end if;

  select * into found_line from public.activity a
  where a.firm_id = new.firm_id and a.kind = line_kind and a.at = now() and a.actor_user is not distinct from doer
  order by a.seq desc limit 1;

  if found_line.id is null then
    perform public.write_line_(new.firm_id, null, doer, line_kind,
      case when doer is null then 'Platinum' else public.member_name_(new.firm_id, doer) end
      || ' set 1 reminder rule to ' || case when line_kind = 'reminders_automatic' then 'send automatically' else 'wait for approval' end || '.');
  else
    n := coalesce(substring(found_line.text from ' set ([0-9]+) reminder rule')::integer, 1) + 1;
    update public.activity a
    set text = regexp_replace(found_line.text, ' set [0-9]+ reminder rules? to ', ' set ' || n || ' reminder rules to ')
    where a.id = found_line.id;
  end if;
  return null;
end
$$;

revoke execute on function public.log_reminder_mode_() from public, anon, authenticated;

drop trigger if exists log_reminder_mode on public.reminder_rules;
create trigger log_reminder_mode after insert or update of mode on public.reminder_rules
  for each row execute function public.log_reminder_mode_();

-- ── Student links ───────────────────────────────────────────────────────────

create function public.log_student_link_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  doer uuid := coalesce((select auth.uid()), new.created_by);
  student_name text;
begin
  select s.first_name into student_name from public.students s where s.firm_id = new.firm_id and s.id = new.student_id;
  student_name := coalesce(student_name, 'a student');
  if tg_op = 'INSERT' then
    perform public.write_line_(new.firm_id, new.student_id, doer, 'student_link_made',
      public.member_name_(new.firm_id, doer) || ' made a student link for ' || student_name || '.');
  elsif old.revoked_at is null and new.revoked_at is not null then
    perform public.write_line_(new.firm_id, new.student_id, doer, 'student_link_revoked',
      public.member_name_(new.firm_id, doer) || ' revoked ' || student_name || '’s student link.');
  elsif new.token_hash is distinct from old.token_hash then
    perform public.write_line_(new.firm_id, new.student_id, doer, 'student_link_made',
      public.member_name_(new.firm_id, doer) || ' made a new student link for ' || student_name || '. The old link no longer works.');
  end if;
  return null;
end
$$;

revoke execute on function public.log_student_link_() from public, anon, authenticated;

drop trigger if exists log_student_link on public.student_links;
create trigger log_student_link after insert or update of revoked_at, token_hash on public.student_links
  for each row execute function public.log_student_link_();

-- ── Data downloaded ─────────────────────────────────────────────────────────
-- The zip is made in the browser from what the page already loaded; this is
-- the one call it makes, and the download does not wait for it.

create function public.record_export(student uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  firm uuid;
  student_name text;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  select m.firm_id into firm from public.firm_members m where m.user_id = caller;
  if firm is null then
    raise exception 'You are not a member of a firm.' using errcode = '42501';
  end if;
  if student is not null then
    select s.first_name into student_name from public.students s where s.firm_id = firm and s.id = student;
    if student_name is null then
      raise exception 'That student was not found.' using errcode = '42501';
    end if;
    perform public.write_line_(firm, student, caller, 'data_exported',
      public.member_name_(firm, caller) || ' downloaded ' || student_name || '’s data.');
  else
    perform public.write_line_(firm, null, caller, 'data_exported',
      public.member_name_(firm, caller) || ' downloaded the firm’s data.');
  end if;
end
$$;

revoke execute on function public.record_export(uuid) from public, anon;
grant execute on function public.record_export(uuid) to authenticated;

create index if not exists activity_firm_kind_idx on public.activity (firm_id, kind) where kind is not null;
