-- One document system: the essays folder, moving anything, the state of a
-- Drive file, and documents that belong to no student (My files, Firm files).
--
-- Additive in effect. New columns, indexes and functions, and only these
-- replacements, each of which widens what is allowed or adds a condition the
-- design names:
--
--   * constraint document_events_action_check   the same nine actions plus moved,
--                                                 filed_link, copy_updated, drive_checked
--   * constraint documents_student_unless_waiting  a row with no student is also allowed
--                                                 when it is in a library (My files, Firm files)
--   * constraint document_types_firm_id_name_key   unique (firm_id, name) becomes unique
--                                                 (firm_id, scope, name): a library folder may
--                                                 share a name with a student folder ("Other")
--   * policies documents_select, documents_update, documents_delete   the same rule, plus: a
--                                                 'mine' row is readable only by its uploader
--   * functions document_is_readable, stored_file_is_readable   the same rule plus the 'mine' case
--   * function documents_keep_server_columns     its body, plus drive_state and drive_checked_at
--   * function seed_document_types               the same rows, the essays and billing folders
--                                                 marked, and the four library folders
--   * function file_document                     dropped and made again with one more argument,
--                                                 library (default null), same grants: a function
--                                                 cannot gain an argument with create or replace,
--                                                 and two overloads would make every call ambiguous
--   * constraint billing_settings_idle_minutes_check   one more choice, 150 minutes (2½ hours),
--                                                 now the default; firms on the old default
--                                                 (30 minutes) move to it (section 6)
--
-- No table or column is dropped or renamed. No existing row's type_id,
-- student_id, shared_with_student, storage_path, drive_file_id or file_status
-- is changed. Folders are marked and added; documents are not touched.

-- ── 1. Folders: which ones Platinum relies on, and which are for libraries ──

alter table public.document_types
  add column system_key text check (system_key is null or system_key in ('essays', 'billing')),
  add column scope text not null default 'student' check (scope in ('student', 'library'));

create unique index document_types_system_key_idx on public.document_types (firm_id, system_key) where system_key is not null;

alter table public.document_types drop constraint document_types_firm_id_name_key;
alter table public.document_types add constraint document_types_firm_scope_name_key unique (firm_id, scope, name);

-- The essays folder, per firm: the one named "Essays and writing" (archived or
-- not: nothing is un-archived), else the lowest open standard folder whose
-- name says essay, else a new one at the end. An archived match is skipped for
-- the second rule; if the only candidate is archived, a fresh folder is made.
do $$
declare
  f record;
  chosen uuid;
begin
  for f in select id from public.firms loop
    select t.id into chosen from public.document_types t
      where t.firm_id = f.id and t.scope = 'student' and t.name = 'Essays and writing' and t.archived_at is null and t.sensitivity = 'standard'
      limit 1;
    if chosen is null then
      select t.id into chosen from public.document_types t
        where t.firm_id = f.id and t.scope = 'student' and t.archived_at is null and t.sensitivity = 'standard' and t.name ilike '%essay%'
        order by t.position, t.name limit 1;
    end if;
    if chosen is null then
      insert into public.document_types (firm_id, name, description, sensitivity, position, scope)
      values (
        f.id,
        case when exists (select 1 from public.document_types t where t.firm_id = f.id and t.scope = 'student' and t.name = 'Essays and writing')
             then 'Essays and stories' else 'Essays and writing' end,
        'Essays, stories and writing kept as files.', 'standard',
        coalesce((select max(t.position) from public.document_types t where t.firm_id = f.id), 0) + 1, 'student')
      returning id into chosen;
    end if;
    update public.document_types set system_key = 'essays' where id = chosen;

    -- The billing folder: "Firm paperwork", when it is owner-only (firm_only). A firm that opened it up keeps it as it is, unmarked.
    update public.document_types t set system_key = 'billing'
      where t.id = (select x.id from public.document_types x
                    where x.firm_id = f.id and x.scope = 'student' and x.name = 'Firm paperwork' and x.sensitivity = 'firm_only' and x.archived_at is null
                    limit 1);

    -- The library folders.
    insert into public.document_types (firm_id, name, description, sensitivity, position, scope)
    values
      (f.id, 'Handouts and guides', 'Guides, timelines and handouts for families.', 'standard', 1, 'library'),
      (f.id, 'Templates', 'Blank forms, letters and worksheets to copy.', 'standard', 2, 'library'),
      (f.id, 'Contracts and forms', 'The firm’s contracts and its own forms.', 'firm_only', 3, 'library'),
      (f.id, 'Other', 'Anything that fits no other folder.', 'standard', 4, 'library')
    on conflict (firm_id, scope, name) do nothing;
  end loop;
end
$$;

-- A new firm's folders: the same rows as before, the two marked, and the library folders.
create or replace function public.seed_document_types(firm uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.document_types (firm_id, name, description, sensitivity, position, scope, system_key)
  values
    (firm, 'Transcripts and grades', 'School transcripts, report cards and grade reports.', 'standard', 1, 'student', null),
    (firm, 'Test scores', 'SAT, ACT, AP, IB, TOEFL and other score reports.', 'standard', 2, 'student', null),
    (firm, 'Activities and resume', 'Resumes, activity lists, certificates and portfolios.', 'standard', 3, 'student', null),
    (firm, 'Essays and writing', 'Essay drafts, writing samples and supplements kept as files.', 'standard', 4, 'student', 'essays'),
    (firm, 'Recommendations', 'Recommendation letters, brag sheets and requests to recommenders.', 'standard', 5, 'student', null),
    (firm, 'Applications', 'Application forms, confirmations and screenshots of submitted applications.', 'standard', 6, 'student', null),
    (firm, 'Decisions and awards', 'Admission decisions, scholarship and award letters.', 'restricted', 7, 'student', null),
    (firm, 'Financial aid', 'FAFSA, CSS Profile, tax forms, aid offers and other family finances.', 'restricted', 8, 'student', null),
    (firm, 'Identity and visa', 'Passports, IDs, visas, I-20s and birth certificates.', 'restricted', 9, 'student', null),
    (firm, 'Firm paperwork', 'Contracts, invoices and agreements between the family and the firm.', 'firm_only', 10, 'student', 'billing'),
    (firm, 'Other', 'Anything that fits no other folder.', 'standard', 11, 'student', null),
    (firm, 'Handouts and guides', 'Guides, timelines and handouts for families.', 'standard', 1, 'library', null),
    (firm, 'Templates', 'Blank forms, letters and worksheets to copy.', 'standard', 2, 'library', null),
    (firm, 'Contracts and forms', 'The firm’s contracts and its own forms.', 'firm_only', 3, 'library', null),
    (firm, 'Other', 'Anything that fits no other folder.', 'standard', 4, 'library', null)
  on conflict (firm_id, scope, name) do nothing
$$;

revoke execute on function public.seed_document_types(uuid) from public, anon, authenticated;

-- A folder Platinum relies on keeps what it relies on. Renaming and reordering stay allowed.
create function public.document_types_keep_system_()
returns trigger
language plpgsql
-- Not security definer: current_user must still be the caller for the check below.
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    -- A firm being deleted takes its folders with it (the cascade runs once the firm's row is gone).
    if old.system_key is not null and exists (select 1 from public.firms f where f.id = old.firm_id) then
      raise exception 'Platinum relies on this folder, so it cannot be deleted.' using errcode = '22023';
    end if;
    return old;
  end if;
  -- Which folder is which, and whether it is a student's or a library's, is the server's.
  if current_user in ('authenticated', 'anon') then
    new.system_key := old.system_key;
    new.scope := old.scope;
  end if;
  if new.system_key = 'essays' and (new.archived_at is not null or new.sensitivity <> 'standard') then
    raise exception 'Essays live here, so this folder cannot be archived or made owner-only.' using errcode = '22023';
  end if;
  if new.system_key = 'billing' and (new.archived_at is not null or new.sensitivity <> 'firm_only') then
    raise exception 'Invoices are listed here, so this folder stays owner-only and cannot be archived.' using errcode = '22023';
  end if;
  return new;
end
$$;

revoke all on function public.document_types_keep_system_() from public, anon, authenticated;

create trigger document_types_keep_system before update or delete on public.document_types
  for each row execute function public.document_types_keep_system_();

-- A new folder made by a signed-in person is never a system folder.
create function public.document_types_new_not_system_()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.system_key := null;
  end if;
  return new;
end
$$;

revoke all on function public.document_types_new_not_system_() from public, anon, authenticated;

create trigger document_types_new_not_system before insert on public.document_types
  for each row execute function public.document_types_new_not_system_();

-- ── 2. Documents: libraries and the state of a Drive file ──────────────────

alter table public.documents
  -- A document with no student: 'mine' (readable by its uploader only) or 'firm'.
  add column library text check (library is null or library in ('mine', 'firm')),
  -- What Platinum last saw of the Drive file. Written by the server only (drive_check).
  add column drive_state text check (drive_state is null or drive_state in ('current', 'newer', 'gone', 'no_access')),
  add column drive_checked_at timestamptz,
  add constraint documents_library_no_student check (library is null or student_id is null);

create index documents_library_idx on public.documents (firm_id, library) where library is not null;

alter table public.documents drop constraint documents_student_unless_waiting;
alter table public.documents add constraint documents_student_unless_waiting
  check (student_id is not null or file_status in ('uploading', 'sorting', 'suggested') or library is not null);

-- The server's columns: the same body as 20261130000001, plus the two Drive state columns.
create or replace function public.documents_keep_server_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.source := old.source;
    new.drive_file_id := old.drive_file_id;
    new.drive_url := old.drive_url;
    new.drive_modified_at := old.drive_modified_at;
    new.drive_state := old.drive_state;
    new.drive_checked_at := old.drive_checked_at;
    if old.storage_path is not null then
      new.storage_path := old.storage_path;
    end if;
  end if;
  return new;
end
$$;

-- A library is set when a row is made or filed, and changed only through
-- set_document_library. A 'mine' row a signed-in person makes is their own.
create function public.documents_library_rules_()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      if new.library = 'mine' then
        new.uploaded_by_user := (select auth.uid());
      end if;
    elsif new.library is distinct from old.library or (old.library = 'mine' and new.uploaded_by_user is distinct from old.uploaded_by_user) then
      new.library := old.library;
      new.uploaded_by_user := old.uploaded_by_user;
    end if;
  end if;
  return new;
end
$$;

revoke all on function public.documents_library_rules_() from public, anon, authenticated;

create trigger documents_library_rules before insert or update on public.documents
  for each row execute function public.documents_library_rules_();

-- ── 3. Who can read: the 'mine' case ───────────────────────────────────────

-- True for another member's 'mine' row: nobody but its uploader reads it, not
-- even the firm's owner. Asked with no signed-in person (the server, a
-- trigger), it is false, as document_is_readable has always answered.
create function public.document_is_others_mine(library text, uploaded_by_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(library = 'mine', false)
     and (select auth.uid()) is not null
     and uploaded_by_user is distinct from (select auth.uid())
$$;

revoke execute on function public.document_is_others_mine(text, uuid) from public, anon;
grant execute on function public.document_is_others_mine(text, uuid) to authenticated, service_role;

create or replace function public.document_is_readable(document uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case when (select auth.uid()) is null or public.is_firm_member(d.firm_id)
                then (public.is_firm_owner(d.firm_id)
                      or not public.document_is_owner_only(d.file_status, d.storage_path, d.kind, d.type_id))
                     and not public.document_is_others_mine(d.library, d.uploaded_by_user)
                else false end
    from public.documents d where d.id = document), true)
$$;

create or replace function public.stored_file_is_readable(firm uuid, document uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.is_firm_member(d.firm_id)
       and (public.is_firm_owner(d.firm_id) or not public.document_is_owner_only(d.file_status, d.storage_path, d.kind, d.type_id))
       and not public.document_is_others_mine(d.library, d.uploaded_by_user)
    from public.documents d
    where d.id = document and d.firm_id = firm), false)
$$;

drop policy documents_select on public.documents;
drop policy documents_update on public.documents;
drop policy documents_delete on public.documents;

create policy documents_select on public.documents for select to authenticated
  using (
    public.is_firm_member(firm_id)
    and (public.is_firm_owner(firm_id) or not public.document_is_owner_only(file_status, storage_path, kind, type_id))
    and not public.document_is_others_mine(library, uploaded_by_user)
  );

create policy documents_update on public.documents for update to authenticated
  using (
    public.is_firm_member(firm_id)
    and (public.is_firm_owner(firm_id) or not public.document_is_owner_only(file_status, storage_path, kind, type_id))
    and not public.document_is_others_mine(library, uploaded_by_user)
  )
  with check (public.is_firm_member(firm_id) and not public.document_is_others_mine(library, uploaded_by_user));

create policy documents_delete on public.documents for delete to authenticated
  using (
    public.is_firm_member(firm_id)
    and (public.is_firm_owner(firm_id) or not public.document_is_owner_only(file_status, storage_path, kind, type_id))
    and not public.document_is_others_mine(library, uploaded_by_user)
  );

-- A member who leaves the firm takes their own files with them: their 'mine'
-- rows go, and each stored object is queued for removal by the documents
-- delete trigger (stored_files_to_remove), as for any deleted file.
create function public.firm_members_take_mine_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.documents d where d.firm_id = old.firm_id and d.library = 'mine' and d.uploaded_by_user = old.user_id;
  return old;
end
$$;

revoke all on function public.firm_members_take_mine_() from public, anon, authenticated;

create trigger firm_members_take_mine after delete on public.firm_members
  for each row execute function public.firm_members_take_mine_();

-- ── 4. The log's actions ───────────────────────────────────────────────────

alter table public.document_events drop constraint document_events_action_check;
alter table public.document_events add constraint document_events_action_check
  check (action in ('uploaded', 'auto_sorted', 'suggested', 'approved', 'typed', 'renamed', 'viewed', 'downloaded', 'deleted', 'moved', 'filed_link', 'copy_updated', 'drive_checked'));

-- ── 5. Filing and moving ───────────────────────────────────────────────────

-- Whether a folder fits a row: a student's row goes in a student folder, a library row in a library folder.
create function public.document_folder_fits_(p_type uuid, p_firm uuid, p_library text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.document_types t
    where t.id = p_type and t.firm_id = p_firm
      and t.scope = case when p_library is null then 'student' else 'library' end
  )
$$;

revoke all on function public.document_folder_fits_(uuid, uuid, text) from public, anon, authenticated;

drop function public.file_document(uuid, uuid, text, uuid, text, text);

-- 20261126000001's file_document, with one more argument: library. Filed into
-- a library ('mine' or 'firm'), a row keeps no student.
create function public.file_document(
  document uuid,
  type uuid,
  title text,
  student uuid default null,
  school_year text default null,
  action text default 'approved',
  library text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  d public.documents%rowtype;
  lib text := nullif(btrim(coalesce(file_document.library, '')), '');
begin
  select * into d from public.documents x where x.id = file_document.document for update;
  if not found or not public.is_firm_member(d.firm_id) or not public.document_is_readable(d.id) then
    raise exception 'That document was not found.' using errcode = '42501';
  end if;
  if d.storage_path is null then
    raise exception 'Only a stored file can be filed.' using errcode = '22023';
  end if;
  if file_document.action not in ('approved', 'typed') then
    raise exception 'Unknown action.' using errcode = '22023';
  end if;
  if lib is not null and lib not in ('mine', 'firm') then
    raise exception 'Unknown library.' using errcode = '22023';
  end if;
  if lib is not null and (file_document.student is not null or d.student_id is not null) then
    raise exception 'A file for a student stays with the student.' using errcode = '22023';
  end if;
  lib := coalesce(lib, case when d.student_id is null and file_document.student is null then d.library end);
  if not exists (select 1 from public.document_types t where t.id = file_document.type and t.firm_id = d.firm_id) then
    raise exception 'That folder was not found.' using errcode = '22023';
  end if;
  if not public.document_folder_fits_(file_document.type, d.firm_id, lib) then
    raise exception 'That folder is not for this kind of file.' using errcode = '22023';
  end if;
  if lib is null and coalesce(file_document.student, d.student_id) is null then
    raise exception 'Choose a student first.' using errcode = '22023';
  end if;
  if file_document.student is not null
     and not exists (select 1 from public.students s where s.id = file_document.student and s.firm_id = d.firm_id) then
    raise exception 'That student was not found.' using errcode = '22023';
  end if;
  -- Only its uploader keeps a file as their own.
  if lib = 'mine' and d.uploaded_by_user is distinct from caller then
    raise exception 'Only the person who added it can keep it in My files.' using errcode = '42501';
  end if;

  update public.documents x
  set type_id = file_document.type,
      title = btrim(file_document.title),
      name = btrim(file_document.title),
      student_id = coalesce(file_document.student, x.student_id),
      library = lib,
      school_year = coalesce(nullif(btrim(file_document.school_year), ''), x.school_year),
      file_status = 'filed',
      sorted_by = 'person',
      needs_check = false
  where x.id = d.id;

  insert into public.document_events (firm_id, document_id, actor_kind, actor_user, action, detail)
  values (d.firm_id, d.id, 'counselor', caller, file_document.action,
          jsonb_build_object('typeId', file_document.type, 'fromTypeId', d.type_id, 'wasStatus', d.file_status) || case when lib is null then '{}'::jsonb else jsonb_build_object('library', lib) end);
end
$$;

revoke execute on function public.file_document(uuid, uuid, text, uuid, text, text, text) from public, anon;
grant execute on function public.file_document(uuid, uuid, text, uuid, text, text, text) to authenticated;

-- Moves any document that has a student (an essay, a link, a live Google file,
-- a stored file already filed) or a library row to another folder. Sets type_id
-- only and logs it. A stored file not yet filed is filed through file_document.
create function public.move_document(p_document uuid, p_type uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  d public.documents%rowtype;
  folder public.document_types%rowtype;
begin
  select * into d from public.documents x where x.id = p_document for update;
  if not found or caller is null or not public.is_firm_member(d.firm_id) or not public.document_is_readable(d.id) then
    raise exception 'That document was not found.' using errcode = '42501';
  end if;
  if d.storage_path is not null and d.file_status is distinct from 'filed' then
    raise exception 'File it first.' using errcode = '22023';
  end if;
  if d.student_id is null and d.library is null then
    raise exception 'File it first.' using errcode = '22023';
  end if;
  select * into folder from public.document_types t where t.id = p_type and t.firm_id = d.firm_id;
  if not found then
    raise exception 'That folder was not found.' using errcode = '22023';
  end if;
  if folder.archived_at is not null and folder.id is distinct from d.type_id then
    raise exception 'That folder is archived and takes nothing new.' using errcode = '22023';
  end if;
  if not public.document_folder_fits_(p_type, d.firm_id, d.library) then
    raise exception 'That folder is not for this kind of document.' using errcode = '22023';
  end if;
  if d.type_id is not distinct from p_type then
    return;
  end if;

  update public.documents x set type_id = p_type where x.id = d.id;

  insert into public.document_events (firm_id, document_id, actor_kind, actor_user, action, detail)
  values (d.firm_id, d.id, 'counselor', caller, 'moved', jsonb_build_object('typeId', p_type, 'fromTypeId', d.type_id));
end
$$;

revoke execute on function public.move_document(uuid, uuid) from public, anon;
grant execute on function public.move_document(uuid, uuid) to authenticated;

-- Files a live Google file (a Google Doc, Sheet or Slides file kept as a link
-- to Drive: no stored copy) the way file_document files a stored one: the same
-- checks, the same log line, and a counselor may file into a folder only an
-- owner can open.
create function public.file_link(
  p_document uuid,
  p_type uuid,
  p_title text,
  p_student uuid default null,
  p_library text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  d public.documents%rowtype;
  lib text := nullif(btrim(coalesce(p_library, '')), '');
begin
  select * into d from public.documents x where x.id = p_document for update;
  if not found or caller is null or not public.is_firm_member(d.firm_id) or not public.document_is_readable(d.id) then
    raise exception 'That document was not found.' using errcode = '42501';
  end if;
  if d.storage_path is not null or d.kind = 'essay' or d.source is distinct from 'google_drive' or d.drive_file_id is null then
    raise exception 'Only a Google file kept in Drive is filed this way.' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 200 then
    raise exception 'Give it a title of up to 200 characters.' using errcode = '22023';
  end if;
  if lib is not null and lib not in ('mine', 'firm') then
    raise exception 'Unknown library.' using errcode = '22023';
  end if;
  if lib is not null and (p_student is not null or d.student_id is not null) then
    raise exception 'A file for a student stays with the student.' using errcode = '22023';
  end if;
  lib := coalesce(lib, case when d.student_id is null and p_student is null then d.library end);
  if not exists (select 1 from public.document_types t where t.id = p_type and t.firm_id = d.firm_id and (t.archived_at is null or t.id = d.type_id)) then
    raise exception 'That folder was not found.' using errcode = '22023';
  end if;
  if not public.document_folder_fits_(p_type, d.firm_id, lib) then
    raise exception 'That folder is not for this kind of file.' using errcode = '22023';
  end if;
  if lib is null and coalesce(p_student, d.student_id) is null then
    raise exception 'Choose a student first.' using errcode = '22023';
  end if;
  if p_student is not null and not exists (select 1 from public.students s where s.id = p_student and s.firm_id = d.firm_id) then
    raise exception 'That student was not found.' using errcode = '22023';
  end if;
  if lib = 'mine' and d.uploaded_by_user is distinct from caller then
    raise exception 'Only the person who added it can keep it in My files.' using errcode = '42501';
  end if;

  update public.documents x
  set type_id = p_type,
      title = btrim(p_title),
      name = btrim(p_title),
      student_id = coalesce(p_student, x.student_id),
      library = lib,
      file_status = 'filed',
      sorted_by = 'person',
      needs_check = false
  where x.id = d.id;

  insert into public.document_events (firm_id, document_id, actor_kind, actor_user, action, detail)
  values (d.firm_id, d.id, 'counselor', caller, 'filed_link', jsonb_build_object('typeId', p_type, 'fromTypeId', d.type_id, 'wasStatus', d.file_status));
end
$$;

revoke execute on function public.file_link(uuid, uuid, text, uuid, text) from public, anon;
grant execute on function public.file_link(uuid, uuid, text, uuid, text) to authenticated;

-- My files and Firm files: shares one of my own files with the firm, or makes a
-- firm file only mine again. Only its uploader may; and a firm file becomes
-- theirs alone only while no other member has opened it.
create function public.set_document_library(p_document uuid, p_library text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  d public.documents%rowtype;
begin
  select * into d from public.documents x where x.id = p_document for update;
  if not found or caller is null or not public.is_firm_member(d.firm_id) or not public.document_is_readable(d.id) then
    raise exception 'That document was not found.' using errcode = '42501';
  end if;
  if d.library is null or p_library not in ('mine', 'firm') then
    raise exception 'Only a file in My files or Firm files can be moved between them.' using errcode = '22023';
  end if;
  if d.uploaded_by_user is distinct from caller then
    raise exception 'Only the person who added it can do that.' using errcode = '42501';
  end if;
  if p_library = 'mine' and d.library = 'firm' and exists (
    select 1 from public.document_events e
    where e.firm_id = d.firm_id and e.document_id = d.id and e.action in ('viewed', 'downloaded') and e.actor_user is distinct from caller
  ) then
    raise exception 'Someone else has opened it, so it stays in Firm files.' using errcode = '22023';
  end if;
  update public.documents x set library = p_library where x.id = d.id;
end
$$;

revoke execute on function public.set_document_library(uuid, text) from public, anon;
grant execute on function public.set_document_library(uuid, text) to authenticated;

-- ── 6. Signing out after no activity: 2½ hours ──────────────────────────────

-- One more choice, 150 minutes, and the default for a firm that has not
-- chosen. A firm still on the old default (30 minutes) moves to 2½ hours;
-- a firm that chose 15, 60 or 4 hours keeps its choice.
alter table public.billing_settings drop constraint billing_settings_idle_minutes_check;
alter table public.billing_settings add constraint billing_settings_idle_minutes_check check (idle_minutes in (15, 30, 60, 150, 240));
alter table public.billing_settings alter column idle_minutes set default 150;
update public.billing_settings set idle_minutes = 150 where idle_minutes = 30;
