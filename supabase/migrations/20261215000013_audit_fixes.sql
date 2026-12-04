-- Fixes from an outside review of who can do what. Each part stands alone and
-- changes no stored row's meaning. Existing rows are not read or rewritten
-- except where a part says so.

-- ---------------------------------------------------------------------------
-- 1. A message goes to the address it was approved for.
--
-- When a message is queued, the address it will go to (the parent's or the
-- student's email or phone, for that channel) is fingerprinted onto the row.
-- The dispatcher compares the address it finds at send time with this
-- fingerprint and refuses to send if they differ: a change to the address
-- inside the ten seconds cannot redirect an approved message. queue_message is
-- unchanged; this is a trigger on the row it writes. Rows queued before this
-- migration have no fingerprint, and the dispatcher sends them as before.
-- ---------------------------------------------------------------------------

alter table public.outbox add column if not exists to_address_hash text;

comment on column public.outbox.to_address_hash is
  'A fingerprint (sha256 of the trimmed, lower-case address) of where this message was approved to go. Set by the database when the row is written; the dispatcher refuses to send when the address has changed since.';

create or replace function public.pin_outbox_address_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  address text;
begin
  if new.channel not in ('email', 'text') then
    new.to_address_hash := null;
    return new;
  end if;
  if new.to_kind = 'parent' and new.parent_id is not null then
    select case when new.channel = 'text' then p.phone else p.email end into address
      from public.parents p where p.id = new.parent_id and p.firm_id = new.firm_id;
  else
    select case when new.channel = 'text' then s.phone else s.email end into address
      from public.students s where s.id = new.student_id and s.firm_id = new.firm_id;
  end if;
  address := lower(btrim(coalesce(address, '')));
  new.to_address_hash := case when address = '' then null else encode(pg_catalog.sha256(convert_to(address, 'UTF8')), 'hex') end;
  return new;
end;
$$;

revoke all on function public.pin_outbox_address_() from public, anon, authenticated;

drop trigger if exists outbox_pin_address on public.outbox;
create trigger outbox_pin_address
  before insert on public.outbox
  for each row execute function public.pin_outbox_address_();

-- ---------------------------------------------------------------------------
-- 2. What a member made for others to get in ends when they leave the firm.
--
-- When someone leaves a firm or is removed from it, the student links they
-- made are turned off, and the invitations they sent that nobody has accepted
-- yet (to a counselor or to a student) are withdrawn. Otherwise a person who
-- is no longer in the firm could still hand out, or use, a way into a
-- student's page. The remaining members can make new ones. A change of role
-- (an owner stepping down to counselor) does not count as leaving: what they
-- made stays, since it is the firm's.
--
-- Nothing is deleted: rows are only marked revoked, as the screens do.
-- ---------------------------------------------------------------------------

create or replace function public.member_left_close_access_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- When the whole firm is being deleted there is nothing left to close.
  if not exists (select 1 from public.firms f where f.id = old.firm_id) then
    return old;
  end if;
  update public.student_links l set revoked_at = now()
    where l.firm_id = old.firm_id and l.created_by = old.user_id and l.revoked_at is null;
  update public.invitations i set revoked_at = now()
    where i.firm_id = old.firm_id and i.created_by = old.user_id and i.accepted_at is null and i.revoked_at is null;
  return old;
end;
$$;

revoke all on function public.member_left_close_access_() from public, anon, authenticated;

drop trigger if exists firm_members_left_close_access on public.firm_members;
create trigger firm_members_left_close_access
  after delete on public.firm_members
  for each row execute function public.member_left_close_access_();

-- ---------------------------------------------------------------------------
-- 3. A new file record cannot take over a stored file left from a deleted one.
--
-- A stored file is readable by whoever may read the document whose id is the
-- third part of its path. When a document's row is deleted, its file is
-- removed a little later (stored_files_to_remove). Until then, a member could
-- write a new row with the old id, under any file name, and so reach the old
-- file, owner-only or not. A member's new documents row is refused while any
-- stored file still sits under its id, unless that row already exists (saving
-- it again). A row's id cannot be changed by a member either. The server's own
-- writes (it stores a Drive file before writing its row) are not affected.
-- ---------------------------------------------------------------------------

create or replace function public.documents_no_orphan_takeover_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id then
      raise exception 'A file keeps its id.' using errcode = '42501';
    end if;
    return new;
  end if;
  -- Saving a row that is already there (an upsert of an existing document).
  if exists (select 1 from public.documents d where d.id = new.id) then
    return new;
  end if;
  if exists (select 1 from storage.objects o where o.bucket_id = 'documents' and split_part(o.name, '/', 3) = new.id::text) then
    raise exception 'That file is not available.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.documents_no_orphan_takeover_() from public, anon, authenticated;

drop trigger if exists documents_no_orphan_takeover on public.documents;
create trigger documents_no_orphan_takeover
  before insert or update on public.documents
  for each row execute function public.documents_no_orphan_takeover_();

-- ---------------------------------------------------------------------------
-- 4. Who approved a draft list, and who skipped a reminder, is whoever did it.
--
-- These columns were taken as written. A member's write now records the
-- person signed in, whatever the row says. A row saved back unchanged keeps
-- what it had. The server's own writes are not affected.
-- ---------------------------------------------------------------------------

create or replace function public.pin_list_draft_approver_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null or new.approved_by is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.approved_by is not distinct from old.approved_by and new.approved_by_name is not distinct from old.approved_by_name then
    return new;
  end if;
  new.approved_by := caller;
  new.approved_by_name := coalesce(
    (select m.display_name from public.firm_members m where m.firm_id = new.firm_id and m.user_id = caller),
    new.approved_by_name
  );
  return new;
end;
$$;

revoke all on function public.pin_list_draft_approver_() from public, anon, authenticated;

drop trigger if exists college_list_drafts_pin_approver on public.college_list_drafts;
create trigger college_list_drafts_pin_approver
  before insert or update on public.college_list_drafts
  for each row execute function public.pin_list_draft_approver_();

create or replace function public.pin_skipper_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is not null then
    new.skipped_by := caller;
  end if;
  return new;
end;
$$;

revoke all on function public.pin_skipper_() from public, anon, authenticated;

drop trigger if exists reminder_skips_pin_skipper on public.reminder_skips;
create trigger reminder_skips_pin_skipper
  before insert on public.reminder_skips
  for each row execute function public.pin_skipper_();

-- ---------------------------------------------------------------------------
-- 5. A student link is turned off, never erased.
--
-- No screen deletes a student link: Revoke marks it off, and the record of who
-- made it and when stays. Members can no longer delete one directly, so a link
-- another member made cannot be wiped from the record. Deleting the student
-- still removes their links with them.
-- ---------------------------------------------------------------------------

drop policy if exists student_links_delete on public.student_links;
revoke delete on table public.student_links from authenticated;

-- ---------------------------------------------------------------------------
-- 6. A student's daily file limit and room hold when uploads start at once.
--
-- The server counts a student's uploads before it adds one, but two requests
-- at the same moment could both pass that count. The database now takes a
-- lock on the student while it counts, so the tenth file of a day is the last
-- and the student's total stays within their room, however many requests
-- arrive together. The numbers match shared/files.ts (STUDENT_FILES_PER_DAY,
-- STUDENT_TOTAL_BYTES); a check fails if they drift apart.
-- ---------------------------------------------------------------------------

create or replace function public.student_upload_limits_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  files_per_day constant integer := 10;
  total_bytes constant bigint := 200 * 1024 * 1024;
  today_count integer;
  stored bigint;
begin
  if new.uploaded_by_kind is distinct from 'student_link' then
    return new;
  end if;
  perform 1 from public.students s where s.id = new.student_id and s.firm_id = new.firm_id for update;
  select count(*) into today_count from public.documents d
    where d.firm_id = new.firm_id and d.student_id = new.student_id
      and d.uploaded_by_kind = 'student_link' and d.created_at > now() - interval '1 day';
  if today_count >= files_per_day then
    raise exception 'You have added % files today, which is the limit. Add the rest tomorrow, or send them to your counselor.', files_per_day using errcode = 'PL429';
  end if;
  select coalesce(sum(d.size_bytes), 0) into stored from public.documents d
    where d.firm_id = new.firm_id and d.student_id = new.student_id and d.storage_path is not null;
  if stored + coalesce(new.size_bytes, 0) > total_bytes then
    raise exception 'There is no room left for more files. Ask your counselor to make space.' using errcode = 'PL413';
  end if;
  return new;
end;
$$;

revoke all on function public.student_upload_limits_() from public, anon, authenticated;

drop trigger if exists documents_student_upload_limits on public.documents;
create trigger documents_student_upload_limits
  before insert on public.documents
  for each row execute function public.student_upload_limits_();

-- ---------------------------------------------------------------------------
-- 7. An assistant draft has a size limit.
--
-- A pending draft can be edited by any member of the firm. Its stored form now
-- has a ceiling, far above the largest real draft (a message of a few hundred
-- words in two languages, or a short list of tasks or meeting times). Existing
-- rows are not checked here: the constraint is added NOT VALID, and the
-- release notes give the statement that validates it once the read-only
-- pre-check finds no row over the limit.
-- ---------------------------------------------------------------------------

alter table public.agent_proposals drop constraint if exists agent_proposals_payload_size;
alter table public.agent_proposals add constraint agent_proposals_payload_size
  check (octet_length(payload::text) <= 40000) not valid;

-- ---------------------------------------------------------------------------
-- 8. Someone not signed in has no use of the database's sequences.
--
-- Rows are numbered by sequences used only through column defaults. Nobody
-- who is not signed in writes a row, so they need no right to a sequence;
-- this removes any such right, now and for sequences made later. Signed-in
-- members keep theirs, since their inserts take the next number by default.
-- ---------------------------------------------------------------------------

revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on sequences from anon;
