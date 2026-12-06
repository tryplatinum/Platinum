-- Essays and the student platform: the tables both rest on.
--
--   essay_versions     every saved text of an essay (a documents row of kind
--                      'essay'). A version is never changed. A new text is a
--                      new row. documents.current_version_id names the latest.
--   essay_comments     a remark on a stretch of one version (offsets and the
--                      quoted words). Only resolved_at ever changes, through
--                      set_essay_comment_resolved().
--   student_messages   the conversation between a student and the firm inside
--                      Platinum. Nothing here leaves Platinum. Only the read
--                      marks change, through mark_student_messages_read() for
--                      members and the server for the student.
--   documents          current_version_id, shared_with_student, and
--                      unique (firm_id, id) as the target of the new keys.
--   agent_proposals    kind also accepts 'student_reply'.
--
-- A student has no grant that reaches a row here: a student account signs in
-- as `authenticated` but is no member of a firm, so every policy answers no.
-- What a student sees and writes goes through the server (service role).
--
-- Named one after the latest version in either list on Dec 5, 2026: remote
-- (`npx supabase migration list --remote`, project Platinum) and local files
-- both end at 20261215000018. feat/student-language and feat/zoom-meetings
-- may take nearby numbers; whichever merges later renames.
--
-- Not pushed.

-- ── documents: the target of the new keys ──────────────────────────────────

alter table public.documents drop constraint if exists documents_firm_id_id_key;
alter table public.documents add constraint documents_firm_id_id_key unique (firm_id, id);

-- ── essay_versions ─────────────────────────────────────────────────────────

create table public.essay_versions (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  student_id uuid not null,
  document_id uuid not null,
  body text not null check (char_length(body) <= 30000),
  word_count integer not null check (word_count between 0 and 30000),
  -- counselor: typed in the editor. import: pasted or read from a file. student: from the student's page (server only).
  source text not null check (source in ('counselor', 'import', 'student')),
  author_user uuid references auth.users (id) on delete set null,
  author_student_id uuid,
  created_at timestamptz not null default now(),
  unique (firm_id, id),
  check (author_student_id is null or author_student_id = student_id),
  check (source <> 'student' or author_student_id is not null),
  foreign key (firm_id, student_id) references public.students (firm_id, id) on delete cascade,
  foreign key (firm_id, document_id) references public.documents (firm_id, id) on delete cascade
);

create index essay_versions_document_idx on public.essay_versions (firm_id, document_id, created_at);
create index essay_versions_student_idx on public.essay_versions (firm_id, student_id);

-- The essay this version belongs to must be an essay, of the same student.
-- A member's version is written by the caller, now.
create function public.essay_version_written_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not public.is_firm_member(new.firm_id) then
    raise exception 'Only a member of the firm can write this.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.documents d
    where d.id = new.document_id and d.firm_id = new.firm_id and d.kind = 'essay' and d.student_id = new.student_id
  ) then
    raise exception 'A version belongs to an essay of the same student.' using errcode = '23514';
  end if;
  -- A signed-in person (the trigger runs as its owner, so the caller is told by auth.uid()).
  if (select auth.uid()) is not null then
    new.author_user := (select auth.uid());
    new.author_student_id := null;
    new.created_at := now();
  end if;
  return new;
end
$$;

revoke all on function public.essay_version_written_() from public, anon, authenticated;

create trigger essay_version_written before insert on public.essay_versions
  for each row execute function public.essay_version_written_();

alter table public.essay_versions enable row level security;
revoke all on table public.essay_versions from public, anon, authenticated;
grant select, insert on table public.essay_versions to authenticated;
grant all on table public.essay_versions to service_role;

create policy essay_versions_select on public.essay_versions
  for select to authenticated using (public.is_firm_member(firm_id));
create policy essay_versions_insert on public.essay_versions
  for insert to authenticated
  with check (public.is_firm_member(firm_id) and author_user = (select auth.uid()) and source in ('counselor', 'import'));
-- No update and no delete: a version goes only with its essay, student or firm.

-- ── documents: the current version and sharing ─────────────────────────────

alter table public.documents add column current_version_id uuid;
alter table public.documents add column shared_with_student boolean not null default false;
alter table public.documents add constraint documents_current_version_fkey
  foreign key (firm_id, current_version_id) references public.essay_versions (firm_id, id)
  on delete set null (current_version_id);

-- The store saves a whole documents row without these two columns, which
-- would empty the current version and turn sharing off. For a signed-in person
-- both keep their value on update: the current version moves only through
-- add_essay_version(), sharing only through set_document_shared(). Naming
-- another version, or turning sharing on, any other way is refused. The
-- server (service role) is not held.
create function public.documents_keep_essay_columns_()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    -- A new essay has no version yet.
    if current_user in ('authenticated', 'anon') and new.current_version_id is not null then
      raise exception 'The current version changes only when a version is saved.' using errcode = '42501';
    end if;
    return new;
  end if;
  if current_user in ('authenticated', 'anon') then
    if new.current_version_id is not null and new.current_version_id is distinct from old.current_version_id then
      raise exception 'The current version changes only when a version is saved.' using errcode = '42501';
    end if;
    if new.shared_with_student and not old.shared_with_student then
      raise exception 'Share a document with set_document_shared.' using errcode = '42501';
    end if;
    new.current_version_id := old.current_version_id;
    new.shared_with_student := old.shared_with_student;
  end if;
  return new;
end
$$;

revoke all on function public.documents_keep_essay_columns_() from public, anon, authenticated;

create trigger documents_keep_essay_columns before insert or update on public.documents
  for each row execute function public.documents_keep_essay_columns_();

-- A document in a folder that is not open to every member (restricted or
-- firm_only) is never shared with the student, by anyone.
create function public.documents_share_not_owner_only_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.shared_with_student and new.type_id is not null and exists (
    select 1 from public.document_types t where t.id = new.type_id and t.sensitivity <> 'standard'
  ) then
    raise exception 'A file in an owner-only folder cannot be shared with the student.' using errcode = '42501';
  end if;
  return new;
end
$$;

revoke all on function public.documents_share_not_owner_only_() from public, anon, authenticated;

create trigger documents_share_not_owner_only before insert or update of shared_with_student, type_id on public.documents
  for each row execute function public.documents_share_not_owner_only_();

-- A folder that becomes owner-only stops sharing what is in it.
create function public.document_type_unshares_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.sensitivity <> 'standard' then
    update public.documents d set shared_with_student = false
     where d.type_id = new.id and d.firm_id = new.firm_id and d.shared_with_student;
  end if;
  return new;
end
$$;

revoke all on function public.document_type_unshares_() from public, anon, authenticated;

create trigger document_type_unshares after update of sensitivity on public.document_types
  for each row execute function public.document_type_unshares_();

-- Saves a new version of an essay and makes it the current one, unless
-- someone saved another since the caller read `expected` (null: there was
-- none). Then nothing is saved and the call is refused with PT409, naming the
-- version that is there now. Answers the version's id and time and the
-- essay's new updated_at, which the page's other saves expect.
create function public.add_essay_version(p_id uuid, p_document uuid, p_body text, p_word_count integer, p_source text, p_expected uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  doc record;
  made timestamptz;
  changed timestamptz;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if p_source is null or p_source not in ('counselor', 'import') then
    raise exception 'A version from a counselor is typed or imported.' using errcode = '22023';
  end if;
  select d.id, d.firm_id, d.student_id, d.kind, d.current_version_id into doc
    from public.documents d where d.id = p_document for update;
  if doc.id is null or not public.is_firm_member(doc.firm_id) then
    raise exception 'That essay is not in your firm.' using errcode = '42501';
  end if;
  if doc.kind <> 'essay' then
    raise exception 'Only an essay has versions.' using errcode = '22023';
  end if;
  if doc.current_version_id is distinct from p_expected then
    raise exception 'Someone saved a newer version.' using errcode = 'PT409', detail = coalesce(doc.current_version_id::text, '');
  end if;
  insert into public.essay_versions (id, firm_id, student_id, document_id, body, word_count, source, author_user)
  values (coalesce(p_id, gen_random_uuid()), doc.firm_id, doc.student_id, doc.id, coalesce(p_body, ''), coalesce(p_word_count, 0), p_source, caller)
  returning id, created_at into p_id, made;
  update public.documents d set current_version_id = p_id where d.id = doc.id returning d.updated_at into changed;
  return jsonb_build_object('id', p_id, 'created_at', made, 'updated_at', changed);
end
$$;

revoke all on function public.add_essay_version(uuid, uuid, text, integer, text, uuid) from public, anon;
grant execute on function public.add_essay_version(uuid, uuid, text, integer, text, uuid) to authenticated, service_role;

-- Shares a document with its student, or stops. A member of the document's
-- firm only, and never a document they cannot read (an owner-only file for a
-- counselor). The trigger above refuses an owner-only folder for everyone.
create function public.set_document_shared(p_document uuid, p_shared boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  doc record;
begin
  select d.id, d.firm_id, d.student_id into doc from public.documents d where d.id = p_document;
  if doc.id is null or (select auth.uid()) is null or not public.is_firm_member(doc.firm_id) or not public.document_is_readable(doc.id) then
    raise exception 'That document is not in your firm.' using errcode = '42501';
  end if;
  if doc.student_id is null then
    raise exception 'That file has no student yet.' using errcode = '22023';
  end if;
  update public.documents d set shared_with_student = coalesce(p_shared, false) where d.id = doc.id;
  return coalesce(p_shared, false);
end
$$;

revoke all on function public.set_document_shared(uuid, boolean) from public, anon;
grant execute on function public.set_document_shared(uuid, boolean) to authenticated, service_role;

-- ── essay_comments ─────────────────────────────────────────────────────────

create table public.essay_comments (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  student_id uuid not null,
  document_id uuid not null,
  version_id uuid not null,
  start_offset integer not null check (start_offset >= 0),
  end_offset integer not null,
  quote text not null check (char_length(quote) <= 200),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  kind text not null check (kind in ('counselor', 'ai', 'student')),
  author_user uuid references auth.users (id) on delete set null,
  author_student_id uuid,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  -- A counselor's note for the firm only (an angle saved from the AI tab):
  -- never sent to the student. Only a counselor's comment can be one.
  counselor_only boolean not null default false,
  check (end_offset >= start_offset and end_offset <= 30000),
  check (not counselor_only or kind = 'counselor'),
  check (author_student_id is null or author_student_id = student_id),
  check ((kind = 'student') = (author_student_id is not null)),
  foreign key (firm_id, student_id) references public.students (firm_id, id) on delete cascade,
  foreign key (firm_id, document_id) references public.documents (firm_id, id) on delete cascade,
  foreign key (firm_id, version_id) references public.essay_versions (firm_id, id) on delete cascade
);

create index essay_comments_document_idx on public.essay_comments (firm_id, document_id, created_at);
create index essay_comments_version_idx on public.essay_comments (firm_id, version_id);
create index essay_comments_student_idx on public.essay_comments (firm_id, student_id);

-- The version is one of this essay's, of this student, and the stretch lies
-- inside its text. A member's comment is theirs, open, and made now.
create function public.essay_comment_written_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  text_length integer;
begin
  if (select auth.uid()) is not null and not public.is_firm_member(new.firm_id) then
    raise exception 'Only a member of the firm can write this.' using errcode = '42501';
  end if;
  select char_length(v.body) into text_length from public.essay_versions v
   where v.id = new.version_id and v.firm_id = new.firm_id and v.document_id = new.document_id and v.student_id = new.student_id;
  if text_length is null then
    raise exception 'A comment belongs to a version of the same essay.' using errcode = '23514';
  end if;
  if new.end_offset > text_length then
    raise exception 'A comment lies inside the text it is about.' using errcode = '23514';
  end if;
  -- A signed-in person (the trigger runs as its owner, so the caller is told by auth.uid()).
  if (select auth.uid()) is not null then
    new.author_user := (select auth.uid());
    new.author_student_id := null;
    new.resolved_at := null;
    new.created_at := now();
  end if;
  return new;
end
$$;

revoke all on function public.essay_comment_written_() from public, anon, authenticated;

create trigger essay_comment_written before insert on public.essay_comments
  for each row execute function public.essay_comment_written_();

alter table public.essay_comments enable row level security;
revoke all on table public.essay_comments from public, anon, authenticated;
grant select, insert on table public.essay_comments to authenticated;
grant all on table public.essay_comments to service_role;

create policy essay_comments_select on public.essay_comments
  for select to authenticated using (public.is_firm_member(firm_id));
create policy essay_comments_insert on public.essay_comments
  for insert to authenticated
  with check (public.is_firm_member(firm_id) and kind = 'counselor' and author_user = (select auth.uid()));
-- No update and no delete policy. Resolving goes through the function below.

-- Resolves or reopens one comment. A comment a member wrote is resolved by
-- that member or an owner. One with no member as author (a student's, or one
-- whose author left) by any member of the firm.
create function public.set_essay_comment_resolved(p_comment uuid, p_resolved boolean)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  c record;
  stamp timestamptz := case when coalesce(p_resolved, false) then now() end;
begin
  select x.id, x.firm_id, x.author_user into c from public.essay_comments x where x.id = p_comment for update;
  if c.id is null or caller is null or not public.is_firm_member(c.firm_id) then
    raise exception 'That comment is not in your firm.' using errcode = '42501';
  end if;
  if c.author_user is not null and c.author_user <> caller and not public.is_firm_owner(c.firm_id) then
    raise exception 'Only the person who wrote it, or an owner, can resolve this comment.' using errcode = '42501';
  end if;
  update public.essay_comments x set resolved_at = stamp where x.id = c.id;
  return stamp;
end
$$;

revoke all on function public.set_essay_comment_resolved(uuid, boolean) from public, anon;
grant execute on function public.set_essay_comment_resolved(uuid, boolean) to authenticated, service_role;

-- ── student_messages ───────────────────────────────────────────────────────

create table public.student_messages (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  student_id uuid not null,
  author_kind text not null check (author_kind in ('student', 'counselor')),
  author_user uuid references auth.users (id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  read_by_student_at timestamptz,
  read_by_firm_at timestamptz,
  check (author_kind = 'counselor' or author_user is null),
  foreign key (firm_id, student_id) references public.students (firm_id, id) on delete cascade
);

create index student_messages_student_idx on public.student_messages (firm_id, student_id, created_at);
create index student_messages_unread_idx on public.student_messages (firm_id, student_id)
  where author_kind = 'student' and read_by_firm_at is null;

-- A member's message is theirs, made now, and unread by the student.
create function public.student_message_written_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not public.is_firm_member(new.firm_id) then
    raise exception 'Only a member of the firm can write this.' using errcode = '42501';
  end if;
  -- A signed-in person (the trigger runs as its owner, so the caller is told by auth.uid()).
  if (select auth.uid()) is not null then
    new.author_user := (select auth.uid());
    new.created_at := now();
    new.read_by_student_at := null;
    new.read_by_firm_at := null;
  end if;
  return new;
end
$$;

revoke all on function public.student_message_written_() from public, anon, authenticated;

create trigger student_message_written before insert on public.student_messages
  for each row execute function public.student_message_written_();

alter table public.student_messages enable row level security;
revoke all on table public.student_messages from public, anon, authenticated;
grant select, insert on table public.student_messages to authenticated;
grant all on table public.student_messages to service_role;

create policy student_messages_select on public.student_messages
  for select to authenticated using (public.is_firm_member(firm_id));
create policy student_messages_insert on public.student_messages
  for insert to authenticated
  with check (public.is_firm_member(firm_id) and author_kind = 'counselor' and author_user = (select auth.uid()));
-- No update and no delete policy. A message goes only with its student or firm.

-- Marks every message the student wrote to the firm as read by the firm.
-- Answers how many were marked. A student not in the caller's firm marks none.
create function public.mark_student_messages_read(p_student uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  marked integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  update public.student_messages m set read_by_firm_at = now()
   where m.student_id = p_student
     and public.is_firm_member(m.firm_id)
     and m.author_kind = 'student'
     and m.read_by_firm_at is null;
  get diagnostics marked = row_count;
  return marked;
end
$$;

revoke all on function public.mark_student_messages_read(uuid) from public, anon;
grant execute on function public.mark_student_messages_read(uuid) to authenticated, service_role;

-- ── agent_proposals: a reply to a student, drafted for a counselor ─────────

alter table public.agent_proposals drop constraint if exists agent_proposals_kind_check;
alter table public.agent_proposals add constraint agent_proposals_kind_check
  check (kind in ('message', 'parent_update', 'task', 'profile_change', 'meeting_times', 'schedule_meeting', 'apply_template', 'task_change', 'add_college', 'change_meeting', 'cancel_meeting', 'student_reply'));
