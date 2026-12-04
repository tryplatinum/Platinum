-- Tightens who can read and write some rows. Drops no table, no column and no
-- row; changes no stored value. Each policy that is replaced is dropped and
-- made again in the same file, which is applied as one transaction, so there
-- is no moment without it.
--
-- Safe to push alone: it needs only the tables earlier migrations made.

-- ── 1. An assistant conversation is read only by the member who had it ──────
--
-- The server reads a thread with the caller's own client and filters by the
-- caller; the browser reads no thread directly. Proposals stay readable by the
-- firm, because they are drafts in the Inbox.

drop policy if exists agent_threads_select on public.agent_threads;
create policy agent_threads_select on public.agent_threads
  for select to authenticated
  using (public.is_firm_member(firm_id) and counselor_id = (select auth.uid()));

drop policy if exists agent_messages_select on public.agent_messages;
create policy agent_messages_select on public.agent_messages
  for select to authenticated
  using (
    public.is_firm_member(firm_id)
    and exists (
      select 1 from public.agent_threads t
      where t.id = agent_messages.thread_id and t.counselor_id = (select auth.uid())
    )
  );

-- ── 2. A row may only point at rows of its own firm ─────────────────────────
--
-- Most references carry the firm in the key (firm_id, student_id). These do
-- not, so a member could store the id of another firm's meeting, parent, task,
-- college, link or file in their own row. The trigger refuses that, for every
-- writer. It reads the referenced row as its owner, so the answer does not
-- depend on what the caller may see.
--
-- Rows already stored are checked first: if any already points into another
-- firm, nothing in this file is applied, and the pre-check in the release
-- notes shows which.

do $$
declare
  found_rows integer;
begin
  select
      (select count(*) from public.tasks x join public.meetings y on y.id = x.meeting_id where y.firm_id <> x.firm_id)
    + (select count(*) from public.tasks x join public.parents y on y.id = x.owner_parent_id where y.firm_id <> x.firm_id)
    + (select count(*) from public.documents x join public.colleges y on y.id = x.college_id where y.firm_id <> x.firm_id)
    + (select count(*) from public.documents x join public.student_links y on y.id = x.student_link_id where y.firm_id <> x.firm_id)
    + (select count(*) from public.documents x join public.tasks y on y.id = x.task_id where y.firm_id <> x.firm_id)
    + (select count(*) from public.reports x join public.meetings y on y.id = x.meeting_id where y.firm_id <> x.firm_id)
    + (select count(*) from public.reports x join public.parents y on y.id = x.parent_id where y.firm_id <> x.firm_id)
    + (select count(*) from public.personal_notes x join public.meetings y on y.id = x.meeting_id where y.firm_id <> x.firm_id)
    + (select count(*) from public.message_drafts x join public.parents y on y.id = x.parent_id where y.firm_id <> x.firm_id)
    + (select count(*) from public.outbox x join public.parents y on y.id = x.parent_id where y.firm_id <> x.firm_id)
    + (select count(*) from public.outbox x join public.tasks y on y.id = x.task_id where y.firm_id <> x.firm_id)
    + (select count(*) from public.document_events x join public.documents y on y.id = x.document_id where y.firm_id <> x.firm_id)
  into found_rows;
  if found_rows > 0 then
    raise exception 'Stored rows point at rows of another firm (%). Nothing was applied.', found_rows;
  end if;
end
$$;

create or replace function public.refs_stay_in_firm()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pair text;
  col text;
  target text;
  val uuid;
  ok boolean;
begin
  foreach pair in array tg_argv loop
    col := split_part(pair, ':', 1);
    target := split_part(pair, ':', 2);
    execute format('select ($1).%I::uuid', col) into val using new;
    continue when val is null;
    execute format('select exists (select 1 from public.%I x where x.id = $1 and x.firm_id = $2)', target)
      into ok using val, new.firm_id;
    if not ok then
      raise exception 'A row can only point at rows of its own firm.' using errcode = '42501';
    end if;
  end loop;
  return new;
end
$$;

revoke all on function public.refs_stay_in_firm() from public, anon, authenticated;

drop trigger if exists refs_stay_in_firm on public.tasks;
create trigger refs_stay_in_firm before insert or update of firm_id, meeting_id, owner_parent_id on public.tasks
  for each row execute function public.refs_stay_in_firm('meeting_id:meetings', 'owner_parent_id:parents');

drop trigger if exists refs_stay_in_firm on public.documents;
create trigger refs_stay_in_firm before insert or update of firm_id, college_id, student_link_id, task_id on public.documents
  for each row execute function public.refs_stay_in_firm('college_id:colleges', 'student_link_id:student_links', 'task_id:tasks');

drop trigger if exists refs_stay_in_firm on public.reports;
create trigger refs_stay_in_firm before insert or update of firm_id, meeting_id, parent_id on public.reports
  for each row execute function public.refs_stay_in_firm('meeting_id:meetings', 'parent_id:parents');

drop trigger if exists refs_stay_in_firm on public.personal_notes;
create trigger refs_stay_in_firm before insert or update of firm_id, meeting_id on public.personal_notes
  for each row execute function public.refs_stay_in_firm('meeting_id:meetings');

drop trigger if exists refs_stay_in_firm on public.message_drafts;
create trigger refs_stay_in_firm before insert or update of firm_id, parent_id on public.message_drafts
  for each row execute function public.refs_stay_in_firm('parent_id:parents');

drop trigger if exists refs_stay_in_firm on public.outbox;
create trigger refs_stay_in_firm before insert or update of firm_id, parent_id, task_id on public.outbox
  for each row execute function public.refs_stay_in_firm('parent_id:parents', 'task_id:tasks');

drop trigger if exists refs_stay_in_firm on public.document_events;
create trigger refs_stay_in_firm before insert or update of firm_id, document_id on public.document_events
  for each row execute function public.refs_stay_in_firm('document_id:documents');

-- ── 3. Two file helpers answer only about the caller's own firm ─────────────
--
-- Both are used inside policies next to is_firm_member, so for a member their
-- answer is unchanged. Called directly by a signed-in person of another firm,
-- they now say "not readable" and "not open" instead of describing that
-- firm's file or folder. With no signed-in person (the server) the answer is
-- as before.

create or replace function public.document_type_is_open(type uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case when (select auth.uid()) is null or public.is_firm_member(t.firm_id)
                then t.sensitivity = 'standard' else false end
    from public.document_types t where t.id = type), true)
$$;

create or replace function public.document_is_readable(document uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case when (select auth.uid()) is null or public.is_firm_member(d.firm_id)
                then public.is_firm_owner(d.firm_id)
                  or not public.document_is_owner_only(d.file_status, d.storage_path, d.kind, d.type_id)
                else false end
    from public.documents d where d.id = document), true)
$$;

-- ── 4. Signed-in people cannot create objects in public ────────────────────
--
-- The app never creates a table or function as a signed-in person. Postgres 15
-- no longer grants this by default; this makes sure, whatever the project's
-- history. If the grant was made by another role, Postgres leaves it and says
-- so as a warning; the pre-check in the release notes shows the state.

revoke create on schema public from anon, authenticated;
