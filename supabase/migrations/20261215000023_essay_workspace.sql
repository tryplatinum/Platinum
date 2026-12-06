-- The essay workspace. Add only.
--
--   * An essay can be a Google Doc: which connection made it, the revision
--     Platinum last read, and when it last looked. The doc's id, link and
--     modified time use the Drive columns documents already has.
--   * A version can come from a Google Doc, carry the editor's document with
--     its marks, and have a name.
--   * Stories, the plan page and what the assistant built from it, the points
--     tracked against the draft, saved comments, links between documents, and
--     reviews (comments and suggested edits held until they are sent once).
--   * The next step of an essay is a task that names the essay.
--
-- Who writes what:
--   * A member reads everything here for their firm. The plan, its points,
--     stories, links and reviews are written by the server only, which checks
--     who is asking; so a member cannot set the assistant's marks, the built
--     summary or a Google column by hand.
--   * A member reads and writes only their own saved comments.
--   * A student reaches nothing here directly. The server hands a student the
--     plan page, summary, goal, points and step of their own shared essays,
--     the stories they may see and the review items sent to them.

-- ── documents ────────────────────────────────────────────────────────────────

alter table public.documents
  add column google_doc_owner uuid references auth.users (id) on delete set null,
  add column google_doc_revision text check (google_doc_revision is null or char_length(google_doc_revision) <= 400),
  add column google_doc_checked_at timestamptz,
  -- The address the doc was last shared with through Platinum, so that stopping takes that same address's access away.
  add column google_doc_shared_with text check (google_doc_shared_with is null or char_length(google_doc_shared_with) <= 320),
  add column essay_prompt_kind text check (essay_prompt_kind is null or essay_prompt_kind in ('personal_statement', 'why_college', 'why_major', 'community', 'activity', 'challenge', 'intellectual_interest', 'background', 'short_answer', 'other')),
  add column essay_limit_unit text check (essay_limit_unit is null or essay_limit_unit in ('words', 'characters')),
  add column essay_deadline date;

create index documents_google_doc_idx on public.documents (firm_id, google_doc_checked_at) where google_doc_owner is not null;

-- The Google columns change only on the server, like the Drive columns beside
-- them. So do the prompt kind, the limit's unit and the essay's own deadline:
-- the store saves a document as a whole row and does not know these columns,
-- so a signed-in person's update keeps whatever was there.
create function public.documents_keep_google_doc_columns_()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.google_doc_owner := null;
      new.google_doc_revision := null;
      new.google_doc_checked_at := null;
      new.google_doc_shared_with := null;
    else
      new.google_doc_owner := old.google_doc_owner;
      new.google_doc_revision := old.google_doc_revision;
      new.google_doc_checked_at := old.google_doc_checked_at;
      new.google_doc_shared_with := old.google_doc_shared_with;
      new.essay_prompt_kind := old.essay_prompt_kind;
      new.essay_limit_unit := old.essay_limit_unit;
      new.essay_deadline := old.essay_deadline;
    end if;
  end if;
  return new;
end
$$;

revoke all on function public.documents_keep_google_doc_columns_() from public, anon, authenticated;

create trigger documents_keep_google_doc_columns before insert or update on public.documents
  for each row execute function public.documents_keep_google_doc_columns_();

-- ── essay_versions ───────────────────────────────────────────────────────────

alter table public.essay_versions drop constraint if exists essay_versions_source_check;
alter table public.essay_versions add constraint essay_versions_source_check
  check (source in ('counselor', 'import', 'student', 'google'));

alter table public.essay_versions
  add column body_rich jsonb check (body_rich is null or (jsonb_typeof(body_rich) = 'object' and octet_length(body_rich::text) <= 400000)),
  add column name text check (name is null or char_length(btrim(name)) between 1 and 80);

-- A version saved with the editor's document beside its clean text.
create function public.add_essay_version_rich(p_id uuid, p_document uuid, p_body text, p_body_rich jsonb, p_word_count integer, p_source text, p_expected uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved jsonb;
begin
  saved := public.add_essay_version(p_id, p_document, p_body, p_word_count, p_source, p_expected);
  if p_body_rich is not null then
    update public.essay_versions v set body_rich = p_body_rich where v.id = (saved ->> 'id')::uuid;
  end if;
  return saved;
end
$$;

revoke all on function public.add_essay_version_rich(uuid, uuid, text, jsonb, integer, text, uuid) from public, anon;
grant execute on function public.add_essay_version_rich(uuid, uuid, text, jsonb, integer, text, uuid) to authenticated, service_role;

-- "Sent to Ms. Alvarez": a name on one version. Empty takes it off.
create function public.name_essay_version(p_version uuid, p_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  cleaned text := nullif(btrim(coalesce(p_name, '')), '');
begin
  select x.id, x.firm_id, x.document_id into v from public.essay_versions x where x.id = p_version for update;
  if v.id is null or (select auth.uid()) is null or not public.is_firm_member(v.firm_id) or not public.document_is_readable(v.document_id) then
    raise exception 'That version is not in your firm.' using errcode = '42501';
  end if;
  update public.essay_versions x set name = cleaned where x.id = v.id;
  return cleaned;
end
$$;

revoke all on function public.name_essay_version(uuid, text) from public, anon;
grant execute on function public.name_essay_version(uuid, text) to authenticated, service_role;

-- ── student_stories ──────────────────────────────────────────────────────────

create table public.student_stories (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  student_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null default '' check (char_length(body) <= 6000),
  body_rich jsonb check (body_rich is null or (jsonb_typeof(body_rich) = 'object' and octet_length(body_rich::text) <= 200000)),
  source text not null check (source in ('meeting', 'profile', 'counselor', 'student')),
  meeting_id uuid,
  status text not null default 'kept' check (status in ('suggested', 'kept')),
  kept_by uuid references auth.users (id) on delete set null,
  kept_at timestamptz,
  student_can_see boolean not null default false,
  author_user uuid references auth.users (id) on delete set null,
  author_student_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (firm_id, id),
  -- A story the student wrote is always theirs to see.
  check (source <> 'student' or student_can_see),
  check (author_student_id is null or author_student_id = student_id),
  check (meeting_id is null or source = 'meeting'),
  foreign key (firm_id, student_id) references public.students (firm_id, id) on delete cascade,
  foreign key (firm_id, meeting_id) references public.meetings (firm_id, id) on delete set null (meeting_id)
);

create index student_stories_student_idx on public.student_stories (firm_id, student_id, created_at);

create trigger set_updated_at before update on public.student_stories
  for each row execute function public.set_updated_at();

alter table public.student_stories enable row level security;
revoke all on table public.student_stories from public, anon, authenticated;
grant select on table public.student_stories to authenticated;
grant all on table public.student_stories to service_role;

create policy student_stories_select on public.student_stories
  for select to authenticated using (public.is_firm_member(firm_id));

-- ── essay_plans ──────────────────────────────────────────────────────────────

create table public.essay_plans (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  student_id uuid not null,
  document_id uuid not null,
  -- The page a person wrote: the editor's document, and its clean text.
  body_rich jsonb check (body_rich is null or (jsonb_typeof(body_rich) = 'object' and octet_length(body_rich::text) <= 400000)),
  body text not null default '' check (char_length(body) <= 12000),
  saved_by_user uuid references auth.users (id) on delete set null,
  saved_by_student_id uuid,
  saved_at timestamptz,
  -- What the assistant built from that page.
  summary text check (summary is null or char_length(summary) <= 400),
  goal text check (goal is null or char_length(goal) <= 240),
  built_at timestamptz,
  -- A mark of the saved page the build read, so a page that changed since is known.
  built_from text check (built_from is null or char_length(built_from) <= 80),
  build_problem text check (build_problem is null or build_problem in ('failed', 'allowance')),
  checked_at timestamptz,
  checked_version_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (firm_id, document_id),
  check (saved_by_student_id is null or saved_by_student_id = student_id),
  foreign key (firm_id, student_id) references public.students (firm_id, id) on delete cascade,
  foreign key (firm_id, document_id) references public.documents (firm_id, id) on delete cascade,
  foreign key (firm_id, checked_version_id) references public.essay_versions (firm_id, id) on delete set null (checked_version_id)
);

create index essay_plans_student_idx on public.essay_plans (firm_id, student_id);

create function public.essay_row_of_essay_()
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
    raise exception 'This belongs to an essay of the same student.' using errcode = '23514';
  end if;
  return new;
end
$$;

revoke all on function public.essay_row_of_essay_() from public, anon, authenticated;

create trigger essay_plan_of_essay before insert or update on public.essay_plans
  for each row execute function public.essay_row_of_essay_();
create trigger set_updated_at before update on public.essay_plans
  for each row execute function public.set_updated_at();

alter table public.essay_plans enable row level security;
revoke all on table public.essay_plans from public, anon, authenticated;
grant select on table public.essay_plans to authenticated;
grant all on table public.essay_plans to service_role;

create policy essay_plans_select on public.essay_plans
  for select to authenticated
  using (public.is_firm_member(firm_id) and public.document_is_readable(document_id));

-- ── essay_points ─────────────────────────────────────────────────────────────

create table public.essay_points (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  student_id uuid not null,
  document_id uuid not null,
  text text not null check (char_length(btrim(text)) between 1 and 120),
  story_id uuid,
  state text not null default 'tracked' check (state in ('tracked', 'set_aside')),
  made_by text not null check (made_by in ('assistant', 'counselor')),
  position integer not null default 0,
  in_draft boolean not null default false,
  marked_by text not null default 'assistant' check (marked_by in ('assistant', 'counselor')),
  checked_version_id uuid,
  -- The words of the plan page an assistant-made point came from.
  source_span text check (source_span is null or char_length(source_span) <= 600),
  -- A counselor took the line off. It stays, so a later build does not bring it back.
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (firm_id, student_id) references public.students (firm_id, id) on delete cascade,
  foreign key (firm_id, document_id) references public.documents (firm_id, id) on delete cascade,
  foreign key (firm_id, story_id) references public.student_stories (firm_id, id) on delete set null (story_id),
  foreign key (firm_id, checked_version_id) references public.essay_versions (firm_id, id) on delete set null (checked_version_id)
);

create index essay_points_document_idx on public.essay_points (firm_id, document_id, position);
create index essay_points_story_idx on public.essay_points (firm_id, story_id) where story_id is not null;

create function public.essay_point_written_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.story_id is not null and not exists (
    select 1 from public.student_stories s
    where s.id = new.story_id and s.firm_id = new.firm_id and s.student_id = new.student_id
  ) then
    raise exception 'A point comes from a story of the same student.' using errcode = '23514';
  end if;
  return new;
end
$$;

revoke all on function public.essay_point_written_() from public, anon, authenticated;

create trigger essay_point_of_essay before insert or update on public.essay_points
  for each row execute function public.essay_row_of_essay_();
create trigger essay_point_written before insert or update on public.essay_points
  for each row execute function public.essay_point_written_();
create trigger set_updated_at before update on public.essay_points
  for each row execute function public.set_updated_at();

alter table public.essay_points enable row level security;
revoke all on table public.essay_points from public, anon, authenticated;
grant select on table public.essay_points to authenticated;
grant all on table public.essay_points to service_role;

create policy essay_points_select on public.essay_points
  for select to authenticated
  using (public.is_firm_member(firm_id) and public.document_is_readable(document_id));

-- ── saved_comments ───────────────────────────────────────────────────────────

create table public.saved_comments (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  user_id uuid not null,
  text text not null check (char_length(btrim(text)) between 1 and 300),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  foreign key (firm_id, user_id) references public.firm_members (firm_id, user_id) on delete cascade
);

create index saved_comments_member_idx on public.saved_comments (firm_id, user_id, position);

alter table public.saved_comments enable row level security;
revoke all on table public.saved_comments from public, anon, authenticated;
grant select, insert, update, delete on table public.saved_comments to authenticated;
grant all on table public.saved_comments to service_role;

create policy saved_comments_select on public.saved_comments
  for select to authenticated using (user_id = (select auth.uid()) and public.is_firm_member(firm_id));
create policy saved_comments_insert on public.saved_comments
  for insert to authenticated with check (user_id = (select auth.uid()) and public.is_firm_member(firm_id));
create policy saved_comments_update on public.saved_comments
  for update to authenticated
  using (user_id = (select auth.uid()) and public.is_firm_member(firm_id))
  with check (user_id = (select auth.uid()) and public.is_firm_member(firm_id));
create policy saved_comments_delete on public.saved_comments
  for delete to authenticated using (user_id = (select auth.uid()) and public.is_firm_member(firm_id));

-- ── workspace_links ──────────────────────────────────────────────────────────

create table public.workspace_links (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  student_id uuid not null,
  from_kind text not null check (from_kind in ('essay', 'story')),
  from_id uuid not null,
  to_kind text not null check (to_kind in ('essay', 'story')),
  to_id uuid not null,
  relation text not null check (relation in ('uses', 'started_from', 'related')),
  made_by_user uuid references auth.users (id) on delete set null,
  made_by_student_id uuid,
  created_at timestamptz not null default now(),
  unique (from_kind, from_id, to_kind, to_id, relation),
  check (not (from_kind = to_kind and from_id = to_id)),
  -- A related pair is one row, whichever end it was made from: the ends are kept in order.
  check (relation <> 'related' or (from_kind, from_id::text) < (to_kind, to_id::text)),
  -- An essay uses a story; an essay is started from an essay.
  check (relation <> 'uses' or (from_kind = 'essay' and to_kind = 'story')),
  check (relation <> 'started_from' or (from_kind = 'essay' and to_kind = 'essay')),
  check (made_by_student_id is null or made_by_student_id = student_id),
  foreign key (firm_id, student_id) references public.students (firm_id, id) on delete cascade
);

create index workspace_links_from_idx on public.workspace_links (firm_id, from_kind, from_id);
create index workspace_links_to_idx on public.workspace_links (firm_id, to_kind, to_id);
create index workspace_links_student_idx on public.workspace_links (firm_id, student_id);

-- Both ends are documents of the same student in the same firm.
create function public.workspace_link_written_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  ends constant text[][] := array[[new.from_kind, new.from_id::text], [new.to_kind, new.to_id::text]];
  i integer;
  found_end boolean;
begin
  for i in 1..2 loop
    if ends[i][1] = 'essay' then
      select exists (
        select 1 from public.documents d
        where d.id = ends[i][2]::uuid and d.firm_id = new.firm_id and d.student_id = new.student_id and d.kind = 'essay'
      ) into found_end;
    else
      select exists (
        select 1 from public.student_stories s
        where s.id = ends[i][2]::uuid and s.firm_id = new.firm_id and s.student_id = new.student_id
      ) into found_end;
    end if;
    if not found_end then
      raise exception 'A link joins two documents of the same student.' using errcode = '23514';
    end if;
  end loop;
  return new;
end
$$;

revoke all on function public.workspace_link_written_() from public, anon, authenticated;

create trigger workspace_link_written before insert or update on public.workspace_links
  for each row execute function public.workspace_link_written_();

-- A link goes when either end does.
create function public.workspace_links_end_gone_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.workspace_links l
   where l.firm_id = old.firm_id
     and ((l.from_kind = tg_argv[0] and l.from_id = old.id) or (l.to_kind = tg_argv[0] and l.to_id = old.id));
  return old;
end
$$;

revoke all on function public.workspace_links_end_gone_() from public, anon, authenticated;

create trigger workspace_links_essay_gone after delete on public.documents
  for each row execute function public.workspace_links_end_gone_('essay');
create trigger workspace_links_story_gone after delete on public.student_stories
  for each row execute function public.workspace_links_end_gone_('story');

alter table public.workspace_links enable row level security;
revoke all on table public.workspace_links from public, anon, authenticated;
grant select on table public.workspace_links to authenticated;
grant all on table public.workspace_links to service_role;

create policy workspace_links_select on public.workspace_links
  for select to authenticated using (public.is_firm_member(firm_id));

-- ── essay_reviews and essay_review_items ─────────────────────────────────────

create table public.essay_reviews (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  student_id uuid not null,
  document_id uuid not null,
  sent_by uuid references auth.users (id) on delete set null,
  line text check (line is null or char_length(line) <= 300),
  sent_at timestamptz not null default now(),
  -- Set once, when every item has been handled: the counselor's chat line and the queue read it.
  finished_at timestamptz,
  unique (firm_id, id),
  foreign key (firm_id, student_id) references public.students (firm_id, id) on delete cascade,
  foreign key (firm_id, document_id) references public.documents (firm_id, id) on delete cascade
);

create index essay_reviews_document_idx on public.essay_reviews (firm_id, document_id, sent_at);

create trigger essay_review_of_essay before insert or update on public.essay_reviews
  for each row execute function public.essay_row_of_essay_();

alter table public.essay_reviews enable row level security;
revoke all on table public.essay_reviews from public, anon, authenticated;
grant select on table public.essay_reviews to authenticated;
grant all on table public.essay_reviews to service_role;

create policy essay_reviews_select on public.essay_reviews
  for select to authenticated
  using (public.is_firm_member(firm_id) and public.document_is_readable(document_id));

create table public.essay_review_items (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  student_id uuid not null,
  document_id uuid not null,
  -- The review it went out in. Empty: not sent yet, or made directly in Google Docs.
  review_id uuid,
  place text not null default 'held' check (place in ('held', 'doc')),
  kind text not null check (kind in ('comment', 'suggestion')),
  google_id text check (google_id is null or char_length(google_id) <= 200),
  author_user uuid references auth.users (id) on delete set null,
  author_student_id uuid,
  author_name text check (author_name is null or char_length(author_name) <= 120),
  -- The essay words it is about, and a few before them.
  quote text not null default '' check (char_length(quote) <= 2000),
  before_text text not null default '' check (char_length(before_text) <= 80),
  comment text check (comment is null or char_length(comment) <= 2000),
  replacement text check (replacement is null or char_length(replacement) <= 2000),
  replies jsonb not null default '[]' check (jsonb_typeof(replies) = 'array' and octet_length(replies::text) <= 40000),
  state text not null default 'open' check (state in ('open', 'replied', 'resolved', 'accepted', 'rejected', 'text_changed')),
  settled_by_user uuid references auth.users (id) on delete set null,
  settled_by_student_id uuid,
  settled_name text check (settled_name is null or char_length(settled_name) <= 120),
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'comment') = (comment is not null)),
  check (kind = 'suggestion' or replacement is null),
  -- What is in the doc has Google's id; what is held has none.
  check ((place = 'doc') = (google_id is not null)),
  check (author_student_id is null or author_student_id = student_id),
  check (settled_by_student_id is null or settled_by_student_id = student_id),
  foreign key (firm_id, student_id) references public.students (firm_id, id) on delete cascade,
  foreign key (firm_id, document_id) references public.documents (firm_id, id) on delete cascade,
  foreign key (firm_id, review_id) references public.essay_reviews (firm_id, id) on delete set null (review_id)
);

create index essay_review_items_document_idx on public.essay_review_items (firm_id, document_id, created_at);
create index essay_review_items_review_idx on public.essay_review_items (firm_id, review_id) where review_id is not null;
create unique index essay_review_items_google_key on public.essay_review_items (document_id, kind, google_id) where google_id is not null;

create trigger essay_review_item_of_essay before insert or update on public.essay_review_items
  for each row execute function public.essay_row_of_essay_();
create trigger set_updated_at before update on public.essay_review_items
  for each row execute function public.set_updated_at();

alter table public.essay_review_items enable row level security;
revoke all on table public.essay_review_items from public, anon, authenticated;
grant select on table public.essay_review_items to authenticated;
grant all on table public.essay_review_items to service_role;

create policy essay_review_items_select on public.essay_review_items
  for select to authenticated
  using (public.is_firm_member(firm_id) and public.document_is_readable(document_id));

-- A chat message can point at a review: the one card a sent review is.
alter table public.essay_comments add column review_id uuid;
alter table public.essay_comments add constraint essay_comments_review_fkey
  foreign key (firm_id, review_id) references public.essay_reviews (firm_id, id) on delete set null (review_id);
create unique index essay_comments_review_key on public.essay_comments (review_id) where review_id is not null;

-- A review's card and a review's items belong to the review's own essay, and
-- only the server says which review a chat message is the card of.
create function public.essay_review_of_same_essay_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.review_id is not null and not exists (
    select 1 from public.essay_reviews r
    where r.id = new.review_id and r.firm_id = new.firm_id and r.document_id = new.document_id
  ) then
    raise exception 'A review belongs to one essay.' using errcode = '23514';
  end if;
  return new;
end
$$;

revoke all on function public.essay_review_of_same_essay_() from public, anon, authenticated;

-- Which review a chat message is the card of is set on the server. This runs
-- as the caller (the check above does not), so it can tell a signed-in person
-- from the server; its trigger's name sorts before the check's, so the check
-- sees what is kept.
create function public.essay_comments_keep_review_()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.review_id := null;
    else
      new.review_id := old.review_id;
    end if;
  end if;
  return new;
end
$$;

revoke all on function public.essay_comments_keep_review_() from public, anon, authenticated;

create trigger essay_comment_keep_review before insert or update on public.essay_comments
  for each row execute function public.essay_comments_keep_review_();
create trigger essay_comment_review before insert or update on public.essay_comments
  for each row execute function public.essay_review_of_same_essay_();
create trigger essay_review_item_review before insert or update on public.essay_review_items
  for each row execute function public.essay_review_of_same_essay_();

-- The version a plan or a point was checked against is a version of that essay.
create function public.essay_checked_version_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.checked_version_id is not null and not exists (
    select 1 from public.essay_versions v
    where v.id = new.checked_version_id and v.firm_id = new.firm_id and v.document_id = new.document_id
  ) then
    raise exception 'A check is against a version of the same essay.' using errcode = '23514';
  end if;
  return new;
end
$$;

revoke all on function public.essay_checked_version_() from public, anon, authenticated;

create trigger essay_plan_checked_version before insert or update of checked_version_id on public.essay_plans
  for each row execute function public.essay_checked_version_();
create trigger essay_point_checked_version before insert or update of checked_version_id on public.essay_points
  for each row execute function public.essay_checked_version_();

-- An essay moved to another student takes its plan, points and reviews with
-- it. Its links go: a link joins two documents of one student. What says "the
-- student did this" named the student it came from, so it is cleared: the row
-- stays, without that name. An essay taken off every student keeps its rows as
-- they are until it is filed under a student again.
create function public.essay_moved_student_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'essay' and new.student_id is distinct from old.student_id then
    -- The doc's own sharing is Google's, which the database cannot change: it is stopped first, from the essay.
    if old.google_doc_shared_with is not null then
      raise exception 'Stop sharing this essay''s Google Doc before filing it under another student.' using errcode = 'P0001';
    end if;
    delete from public.workspace_links l
      where l.firm_id = new.firm_id and ((l.from_kind = 'essay' and l.from_id = new.id) or (l.to_kind = 'essay' and l.to_id = new.id));
    -- A step stays with its student: it is no longer this essay's.
    update public.tasks set essay_id = null where firm_id = new.firm_id and essay_id = new.id;
    if new.student_id is not null then
      update public.essay_plans set student_id = new.student_id, saved_by_student_id = null where firm_id = new.firm_id and document_id = new.id;
      update public.essay_points set student_id = new.student_id, story_id = null where firm_id = new.firm_id and document_id = new.id;
      update public.essay_reviews set student_id = new.student_id where firm_id = new.firm_id and document_id = new.id;
      update public.essay_review_items set student_id = new.student_id, author_student_id = null, settled_by_student_id = null where firm_id = new.firm_id and document_id = new.id;
    end if;
  end if;
  return new;
end
$$;

revoke all on function public.essay_moved_student_() from public, anon, authenticated;

create trigger essay_moved_student after update of student_id on public.documents
  for each row execute function public.essay_moved_student_();

-- ── The next step is a task that names its essay ─────────────────────────────

alter table public.tasks add column essay_id uuid;
alter table public.tasks add constraint tasks_essay_fkey
  foreign key (firm_id, essay_id) references public.documents (firm_id, id) on delete set null (essay_id);
create index tasks_essay_idx on public.tasks (firm_id, essay_id) where essay_id is not null;

create function public.task_step_of_essay_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.essay_id is not null and not exists (
    select 1 from public.documents d
    where d.id = new.essay_id and d.firm_id = new.firm_id and d.kind = 'essay' and d.student_id = new.student_id
  ) then
    raise exception 'A step belongs to an essay of the same student.' using errcode = '23514';
  end if;
  return new;
end
$$;

revoke all on function public.task_step_of_essay_() from public, anon, authenticated;


-- Which essay a task is the step of is set on the server. The store saves a
-- task as a whole row and does not know the column, so a signed-in person's
-- save keeps whatever was there.
create function public.tasks_keep_essay_()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.essay_id := null;
    else
      new.essay_id := old.essay_id;
    end if;
  end if;
  return new;
end
$$;

revoke all on function public.tasks_keep_essay_() from public, anon, authenticated;

-- Triggers run in the order of their names: the keep first, then the check,
-- so the check always sees the essay the row will really hold.
create trigger task_keep_essay before insert or update on public.tasks
  for each row execute function public.tasks_keep_essay_();
create trigger task_step_of_essay before insert or update on public.tasks
  for each row execute function public.task_step_of_essay_();

-- ── The assistant's proposals in essay mode ──────────────────────────────────

alter table public.agent_proposals drop constraint if exists agent_proposals_kind_check;
alter table public.agent_proposals add constraint agent_proposals_kind_check
  check (kind in ('message', 'parent_update', 'task', 'profile_change', 'meeting_times', 'schedule_meeting', 'apply_template', 'task_change', 'add_college', 'change_meeting', 'cancel_meeting', 'student_reply',
                  'plan_note', 'essay_chat', 'essay_step', 'story', 'follow_up'));

-- A message keeps the mode it was sent in: "In Personal statement".
alter table public.agent_messages add column essay_id uuid;
alter table public.agent_messages add constraint agent_messages_essay_fkey
  foreign key (firm_id, essay_id) references public.documents (firm_id, id) on delete set null (essay_id);
