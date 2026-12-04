-- Integrity: rules the app already holds, indexes for the reads it really
-- makes, and what is left behind when a student, a parent or a task goes.
--
-- Nothing here changes a stored row. Every new check is added `not valid`:
-- it holds for every row written from now on, and a row already stored is
-- not looked at. Validating is a separate, read-only-then-quick step for an
-- operator once the pre-check finds nothing (the statements are at the end
-- of this file, commented out). A failure anywhere fails the whole file.

-- ── Rules the screens and the database functions already keep ──────────────
-- A student, a parent, a task, a college and a meeting always have a name or
-- a title: every form refuses a blank one, and the import, the sample and the
-- assistant's proposals all fill it. A graduation year is a four-digit year.

alter table public.students
  add constraint students_names_present check (btrim(first_name) <> '' and btrim(last_name) <> '') not valid,
  add constraint students_grad_year_range check (grad_year between 2000 and 2100) not valid;

alter table public.parents
  add constraint parents_name_present check (btrim(name) <> '') not valid;

alter table public.tasks
  add constraint tasks_title_present check (btrim(title) <> '') not valid;

alter table public.colleges
  add constraint colleges_name_present check (btrim(name) <> '') not valid;

alter table public.meetings
  add constraint meetings_title_present check (btrim(title) <> '') not valid;

-- queue_message, the only way a message is written, already refuses each of
-- these. Said here as well, so an older row or another path cannot differ.
alter table public.outbox
  add constraint outbox_parent_matches_recipient check ((to_kind = 'parent') = (parent_id is not null)) not valid,
  add constraint outbox_body_present check (btrim(body) <> '') not valid,
  add constraint outbox_recipient_present check (btrim(to_name) <> '') not valid;

-- ── Indexes for the reads the app makes ────────────────────────────────────
-- The caseload is read a page at a time, in `seq` order, per firm
-- (shared/caseload.ts, all()). The existing (firm_id, student_id) indexes
-- cannot serve that order.
create index if not exists students_firm_seq_idx on public.students (firm_id, seq);
create index if not exists parents_firm_seq_idx on public.parents (firm_id, seq);
create index if not exists tasks_firm_seq_idx on public.tasks (firm_id, seq);
create index if not exists meetings_firm_seq_idx on public.meetings (firm_id, seq);
create index if not exists colleges_firm_seq_idx on public.colleges (firm_id, seq);
create index if not exists documents_firm_seq_idx on public.documents (firm_id, seq);
create index if not exists reports_firm_seq_idx on public.reports (firm_id, seq);
create index if not exists outbox_firm_seq_idx on public.outbox (firm_id, seq);
create index if not exists activity_firm_seq_idx on public.activity (firm_id, seq);
create index if not exists weekly_texts_firm_seq_idx on public.weekly_texts (firm_id, seq);
create index if not exists personal_notes_firm_seq_idx on public.personal_notes (firm_id, seq);
create index if not exists college_list_drafts_firm_seq_idx on public.college_list_drafts (firm_id, seq);

-- The dispatcher's due messages: queued, send_after passed, per firm (server/dispatch.ts).
create index if not exists outbox_due_idx on public.outbox (firm_id, send_after) where status = 'queued';
-- Which reminders already have a message (src/data/repo.ts, reminderKeysTaken).
create index if not exists outbox_dedupe_key_idx on public.outbox (firm_id, dedupe_key) where dedupe_key is not null;
-- A counselor's sent emails, for replies (server/google/replies.ts).
create index if not exists outbox_sent_email_idx on public.outbox (firm_id, approved_by, sent_at desc) where status = 'sent' and channel = 'email';
-- One student's messages, newest first (the assistant's list_recent_messages).
create index if not exists outbox_student_sent_idx on public.outbox (student_id, sent_at desc);

-- The assistant's tools and the student page read one student's rows by student_id alone.
create index if not exists tasks_student_idx on public.tasks (student_id);
create index if not exists meetings_student_date_idx on public.meetings (student_id, date);
create index if not exists activity_student_seq_idx on public.activity (student_id, seq desc);

-- Replies, newest first, per firm (shared/caseload.ts, loadReplies).
create index if not exists inbound_messages_firm_received_idx on public.inbound_messages (firm_id, received_at desc);
-- A thread's proposals in order (server/agent/history.ts).
create index if not exists agent_proposals_thread_idx on public.agent_proposals (thread_id, created_at);
-- The phone sweep: claims past their lease, and waiting jobs past their expiry (server/phoneGateway/jobs.ts).
create index if not exists phone_send_jobs_lease_idx on public.phone_send_jobs (lease_expires_at) where status = 'claimed';
create index if not exists phone_send_jobs_expiry_idx on public.phone_send_jobs (expires_at) where status = 'pending';

-- ── What goes with a task or a parent ──────────────────────────────────────
-- A reminder reworded by a counselor is keyed "<rule>:<task>:<parent or
-- 'student'>" and holds the reworded text, which names the family. Its task
-- or its parent going (on its own, or with the student) leaves nothing to
-- send it to; the text goes with them instead of staying readable.

create or replace function public.reminder_edits_follow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'tasks' then
    delete from public.reminder_edits e
    where e.firm_id = old.firm_id and split_part(e.reminder_key, ':', 2) = old.id::text;
  else
    delete from public.reminder_edits e
    where e.firm_id = old.firm_id and split_part(e.reminder_key, ':', 3) = old.id::text;
  end if;
  return old;
end
$$;

revoke all on function public.reminder_edits_follow() from public, anon, authenticated;

-- reminder_edits arrives in 20261215000005. When it is not there yet, there is
-- nothing to clear and no trigger is made; this file still applies.
do $$
begin
  if to_regclass('public.reminder_edits') is not null then
    execute 'create trigger tasks_take_reminder_edits after delete on public.tasks for each row execute function public.reminder_edits_follow()';
    execute 'create trigger parents_take_reminder_edits after delete on public.parents for each row execute function public.reminder_edits_follow()';
  end if;
end
$$;

-- ── What a deleted document leaves ─────────────────────────────────────────
-- document_events is the file history, written by the server and kept when a
-- file is deleted (its "deleted" line names the file). No screen reads it. A
-- member could still read the lines of a file that is gone, including every
-- file of a deleted student. From here a member reads only the lines of a
-- document that still exists; the server (service role) still reads all.

drop policy if exists document_events_select on public.document_events;
create policy document_events_select on public.document_events for select to authenticated
  using (
    public.is_firm_member(firm_id)
    and exists (select 1 from public.documents d where d.id = document_id and d.firm_id = document_events.firm_id)
    and public.document_is_readable(document_id)
  );

-- ── What a member who leaves leaves behind ─────────────────────────────────
-- Their profile, counts and observations go with their membership (cascade).
-- Their assistant conversations stay in the firm, and from 20261215000001
-- only they could read them, so once they have left nobody can: the text is
-- held for no one. The conversation's messages go when the membership ends.
-- The thread row stays, with its title cleared, because the drafts it
-- proposed (agent_proposals) hang from it and are the firm's to approve.

create or replace function public.member_leaves_threads()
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

revoke all on function public.member_leaves_threads() from public, anon, authenticated;

create trigger firm_members_leave_threads
  after delete on public.firm_members
  for each row execute function public.member_leaves_threads();

-- ── One press, one transaction ─────────────────────────────────────────────
-- A press that approves something saves its edits (apply_changes) and queues
-- its messages (queue_message). The browser made those separate calls, so a
-- failure between them could leave a message on its way with its approval
-- undone, or the reverse. save_changes makes them one: the edits first, so
-- every row a message names is there, then each message. Either all of it is
-- saved or none of it is. Neither function is changed; this only calls them.
--
-- A message the dedupe index refuses (the same reminder already on its way,
-- from another tab or a teammate) is not a failure: it is listed as
-- `already` and the rest goes on, as the browser did with separate calls.

--
-- Two people editing one record. The browser sends, under changes.expect, the
-- updated_at it read for each row it changes that someone else may also be
-- editing: a student's profile, a parent, a task, a meeting (its notes), a
-- template, an essay. When any of those rows has changed since, or is gone,
-- nothing is saved and the press is refused with code PT409 (an HTTP 409),
-- naming the rows in the detail. The rows are locked until the press is
-- saved, so a change cannot slip in between the check and the save. What the
-- press saved is answered with each such row's new updated_at, so the next
-- press from the same page expects its own change. A press with no `expect`
-- is saved as before.

create or replace function public.save_changes(firm uuid, changes jsonb, messages jsonb default '[]'::jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  guarded constant text[] := array['students', 'parents', 'tasks', 'meetings', 'templates', 'documents'];
  m jsonb;
  t text;
  pair record;
  current_version timestamptz;
  conflicts jsonb := '[]'::jsonb;
  versions jsonb := '{}'::jsonb;
  written jsonb;
  queued jsonb := '[]'::jsonb;
  already jsonb := '[]'::jsonb;
  refused text;
begin
  if not public.is_firm_member(firm) then
    raise exception 'You are not a member of this firm.' using errcode = '42501';
  end if;
  if messages is not null and jsonb_typeof(messages) <> 'array' then
    raise exception 'The messages are missing.' using errcode = '22023';
  end if;

  -- Has anything this press changes been changed by someone else since it was read?
  if changes is not null and jsonb_typeof(changes -> 'expect') = 'object' then
    foreach t in array guarded loop
      continue when jsonb_typeof(changes -> 'expect' -> t) is distinct from 'object';
      for pair in select key, value from jsonb_each_text(changes -> 'expect' -> t) loop
        execute format('select updated_at from public.%I where firm_id = $1 and id = $2 for update', t)
          into current_version using firm, pair.key::uuid;
        if current_version is null or current_version <> pair.value::timestamptz then
          conflicts := conflicts || jsonb_build_array(jsonb_build_object('table', t, 'id', pair.key));
        end if;
      end loop;
    end loop;
    if jsonb_array_length(conflicts) > 0 then
      raise exception 'Someone else changed this just before you.' using errcode = 'PT409', detail = conflicts::text;
    end if;
  end if;

  if changes is not null and jsonb_typeof(changes) = 'object' then
    perform public.apply_changes(firm, changes);

    -- The new updated_at of each guarded row this press wrote.
    foreach t in array guarded loop
      continue when jsonb_typeof(changes -> 'upsert' -> t) is distinct from 'array';
      execute format(
        'select coalesce(jsonb_object_agg(r.id, r.updated_at), ''{}''::jsonb) from public.%I r
          where r.firm_id = $1 and r.id in (select (e ->> ''id'')::uuid from jsonb_array_elements($2) e where e ? ''id'')', t)
        into written using firm, changes -> 'upsert' -> t;
      if written <> '{}'::jsonb then
        versions := versions || jsonb_build_object(t, written);
      end if;
    end loop;
  end if;

  for m in select value from jsonb_array_elements(coalesce(messages, '[]'::jsonb)) loop
    begin
      queued := queued || jsonb_build_array(public.queue_message(m));
    exception when unique_violation then
      get stacked diagnostics refused = constraint_name;
      if refused is distinct from 'outbox_dedupe_in_flight' then
        raise;
      end if;
      already := already || jsonb_build_array(m ->> 'id');
    end;
  end loop;

  return jsonb_build_object('queued', queued, 'already', already, 'versions', versions);
end
$$;

revoke all on function public.save_changes(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_changes(uuid, jsonb, jsonb) to authenticated;

-- ── For an operator, after the pre-check in the release notes finds no row ──
-- alter table public.students validate constraint students_names_present;
-- alter table public.students validate constraint students_grad_year_range;
-- alter table public.parents validate constraint parents_name_present;
-- alter table public.tasks validate constraint tasks_title_present;
-- alter table public.colleges validate constraint colleges_name_present;
-- alter table public.meetings validate constraint meetings_title_present;
-- alter table public.outbox validate constraint outbox_parent_matches_recipient;
-- alter table public.outbox validate constraint outbox_body_present;
-- alter table public.outbox validate constraint outbox_recipient_present;
