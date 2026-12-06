-- The essay thread, and essays read as their folder allows.
--
--   1. essay_versions and essay_comments follow the essay's own read rule:
--      a member reads (and writes) them only when they can read the essay
--      itself (document_is_readable(), the rule documents_select uses). Before
--      this, any member could read the versions and comments of an essay that
--      only the owner may open. add_essay_version and
--      set_essay_comment_resolved ask the same.
--   2. essay_views: who has looked at an essay, and which version they saw
--      last. One row per member and essay, and one per student and essay. A
--      member's row is written only through mark_essay_seen(); a student's only
--      by the server (POST /api/student essay_seen). Members read the rows of
--      essays they can read.
--   3. A student's save does not make a counselor's open essay out of date.
--   4. student_messages.proposal_id: a reply posted from an approved "Reply in
--      Platinum" card names its card, at most once. Approving again (after the
--      decision failed to save) is refused by the unique index and taken as
--      already sent, so a reply never posts twice.
--
-- An unanchored comment (a chat message on the essay's thread) needs nothing
-- new: essay_comments already takes start_offset = end_offset = 0 and quote ''.
--
-- Named one after the latest version in either list on Dec 5, 2026: remote
-- (`npx supabase migration list --remote=<ref>`) ends at 20261215000018 and
-- local at 20261215000019 (not pushed either).
--
-- Not pushed.

-- ── 1. Versions and comments as the essay's folder allows ─────────────────

drop policy essay_versions_select on public.essay_versions;
drop policy essay_versions_insert on public.essay_versions;
create policy essay_versions_select on public.essay_versions
  for select to authenticated
  using (public.is_firm_member(firm_id) and public.document_is_readable(document_id));
create policy essay_versions_insert on public.essay_versions
  for insert to authenticated
  with check (
    public.is_firm_member(firm_id) and public.document_is_readable(document_id)
    and author_user = (select auth.uid()) and source in ('counselor', 'import')
  );

drop policy essay_comments_select on public.essay_comments;
drop policy essay_comments_insert on public.essay_comments;
create policy essay_comments_select on public.essay_comments
  for select to authenticated
  using (public.is_firm_member(firm_id) and public.document_is_readable(document_id));
create policy essay_comments_insert on public.essay_comments
  for insert to authenticated
  with check (
    public.is_firm_member(firm_id) and public.document_is_readable(document_id)
    and kind = 'counselor' and author_user = (select auth.uid())
  );

-- As in 20261215000019, and the essay must be one the caller can read.
create or replace function public.add_essay_version(p_id uuid, p_document uuid, p_body text, p_word_count integer, p_source text, p_expected uuid)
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
  if doc.id is null or not public.is_firm_member(doc.firm_id) or not public.document_is_readable(doc.id) then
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

-- As in 20261215000019, and the comment's essay must be one the caller can read.
create or replace function public.set_essay_comment_resolved(p_comment uuid, p_resolved boolean)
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
  select x.id, x.firm_id, x.author_user, x.document_id into c from public.essay_comments x where x.id = p_comment for update;
  if c.id is null or caller is null or not public.is_firm_member(c.firm_id) or not public.document_is_readable(c.document_id) then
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

-- ── 2. essay_views ─────────────────────────────────────────────────────────

create table public.essay_views (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  student_id uuid not null,
  document_id uuid not null,
  viewer_kind text not null check (viewer_kind in ('counselor', 'student')),
  -- A member who looked. Their row goes with their sign-in.
  viewer_user uuid references auth.users (id) on delete cascade,
  -- The student who looked (always the essay's own student).
  viewer_student_id uuid,
  last_seen_version_id uuid,
  last_seen_at timestamptz not null default now(),
  check ((viewer_kind = 'counselor') = (viewer_user is not null)),
  check ((viewer_kind = 'student') = (viewer_student_id is not null)),
  check (viewer_student_id is null or viewer_student_id = student_id),
  foreign key (firm_id, student_id) references public.students (firm_id, id) on delete cascade,
  foreign key (firm_id, document_id) references public.documents (firm_id, id) on delete cascade,
  foreign key (firm_id, last_seen_version_id) references public.essay_versions (firm_id, id) on delete set null (last_seen_version_id)
);

create unique index essay_views_member_key on public.essay_views (document_id, viewer_user) where viewer_user is not null;
create unique index essay_views_student_key on public.essay_views (document_id, viewer_student_id) where viewer_student_id is not null;
create index essay_views_firm_idx on public.essay_views (firm_id, student_id);

-- The essay is an essay of the same student; the version, when named, is one of its.
create function public.essay_view_written_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.documents d
    where d.id = new.document_id and d.firm_id = new.firm_id and d.kind = 'essay' and d.student_id = new.student_id
  ) then
    raise exception 'A view belongs to an essay of the same student.' using errcode = '23514';
  end if;
  if new.last_seen_version_id is not null and not exists (
    select 1 from public.essay_versions v
    where v.id = new.last_seen_version_id and v.firm_id = new.firm_id and v.document_id = new.document_id
  ) then
    raise exception 'A view names a version of the same essay.' using errcode = '23514';
  end if;
  return new;
end
$$;

revoke all on function public.essay_view_written_() from public, anon, authenticated;

create trigger essay_view_written before insert or update on public.essay_views
  for each row execute function public.essay_view_written_();

alter table public.essay_views enable row level security;
revoke all on table public.essay_views from public, anon, authenticated;
grant select on table public.essay_views to authenticated;
grant all on table public.essay_views to service_role;

create policy essay_views_select on public.essay_views
  for select to authenticated
  using (public.is_firm_member(firm_id) and public.document_is_readable(document_id));
-- No insert, update or delete policy: a member's own row is written by mark_essay_seen().

-- The caller has seen this essay, at this version (null: it has none yet).
-- Writes only the caller's own row. Answers the time it was marked.
create function public.mark_essay_seen(p_document uuid, p_version uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  doc record;
  stamp timestamptz := now();
begin
  select d.id, d.firm_id, d.student_id, d.kind into doc from public.documents d where d.id = p_document;
  if caller is null or doc.id is null or not public.is_firm_member(doc.firm_id) or not public.document_is_readable(doc.id) then
    raise exception 'That essay is not in your firm.' using errcode = '42501';
  end if;
  if doc.kind <> 'essay' then
    raise exception 'Only an essay is seen here.' using errcode = '22023';
  end if;
  update public.essay_views v set last_seen_version_id = p_version, last_seen_at = stamp
   where v.document_id = doc.id and v.viewer_user = caller;
  if not found then
    insert into public.essay_views (firm_id, student_id, document_id, viewer_kind, viewer_user, last_seen_version_id, last_seen_at)
    values (doc.firm_id, doc.student_id, doc.id, 'counselor', caller, p_version, stamp);
  end if;
  return stamp;
end
$$;

revoke all on function public.mark_essay_seen(uuid, uuid) from public, anon;
grant execute on function public.mark_essay_seen(uuid, uuid) to authenticated, service_role;

-- ── 3. A new current version is not an edit of the essay's row ─────────────
--
-- The store saves a documents row whole, and refuses a save over a row that
-- changed since the page read it (updated_at). A student's save (the server
-- moving current_version_id) used to bump updated_at, so a counselor with the
-- essay open had their next change to its status or limit refused as out of
-- date. Moving only the current version now keeps updated_at as it was. The
-- store never writes current_version_id (documents_keep_essay_columns holds
-- it), so nothing a counselor typed can be overwritten this way.
--
-- Triggers run in name order: this one runs after set_updated_at.

create function public.version_move_keeps_updated_at_()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.current_version_id is distinct from old.current_version_id
     and (to_jsonb(new) - 'current_version_id' - 'updated_at') = (to_jsonb(old) - 'current_version_id' - 'updated_at') then
    new.updated_at := old.updated_at;
  end if;
  return new;
end
$$;

revoke all on function public.version_move_keeps_updated_at_() from public, anon, authenticated;

create trigger version_move_keeps_updated_at before update on public.documents
  for each row execute function public.version_move_keeps_updated_at_();

-- ── 4. One post per approved reply card ────────────────────────────────────

alter table public.student_messages
  add column proposal_id uuid references public.agent_proposals (id) on delete set null;

create unique index student_messages_proposal_idx on public.student_messages (proposal_id)
  where proposal_id is not null;

-- A message that names a card is the counselor's reply to that student, from
-- a "Reply in Platinum" card of the same firm.
create function public.student_message_proposal_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.proposal_id is not null and (
    new.author_kind <> 'counselor'
    or not exists (
      select 1 from public.agent_proposals p
       where p.id = new.proposal_id and p.firm_id = new.firm_id and p.student_id = new.student_id and p.kind = 'student_reply'
    )
  ) then
    raise exception 'A reply names one of this student''s reply cards.' using errcode = '23514';
  end if;
  return new;
end
$$;

revoke all on function public.student_message_proposal_() from public, anon, authenticated;

create trigger student_message_proposal before insert on public.student_messages
  for each row execute function public.student_message_proposal_();
