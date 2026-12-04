-- A meeting notice: the message to a student or a parent that a meeting was
-- scheduled, moved or cancelled, approved by pressing Schedule in the same
-- dialog. It is queued like every other message, and names its meeting.
--
-- 1. outbox.meeting_id: the meeting a notice is about. Nullable; every other
--    kind leaves it empty. It points only at a meeting of the row's own firm,
--    by the composite key (firm_id, meeting_id), as student rows do, and the
--    cross-firm trigger checks it too. A deleted meeting leaves its notices in
--    the log with no meeting: a cancellation notice is queued while the
--    meeting exists, and the meeting is deleted inside the notice's hold.
-- 2. 'meeting_notice' is an outbox kind.
-- 3. queue_message is the version from 20261205000001 with two changes only:
--    'meeting_notice' is an allowed kind, and a last parameter p_meeting_id
--    names the meeting. It must be a meeting of the same firm and the same
--    student; it is required for a meeting notice and refused for every other
--    kind. The old one-parameter function is dropped, so there is one. The
--    grants, the search path, the recorded approver and the 10-second hold are
--    as they were.
--
-- No stored row is read or changed.

-- ── 1. The column ───────────────────────────────────────────────────────────

-- Target of the composite key below. A meeting's id is already unique, so this holds for every row.
alter table public.meetings drop constraint if exists meetings_firm_id_id_key;
alter table public.meetings add constraint meetings_firm_id_id_key unique (firm_id, id);

alter table public.outbox add column if not exists meeting_id uuid;

alter table public.outbox drop constraint if exists outbox_meeting_in_firm;
alter table public.outbox add constraint outbox_meeting_in_firm
  foreign key (firm_id, meeting_id) references public.meetings (firm_id, id) on delete set null (meeting_id);

create index if not exists outbox_meeting_idx on public.outbox (meeting_id) where meeting_id is not null;

drop trigger if exists refs_stay_in_firm on public.outbox;
create trigger refs_stay_in_firm before insert or update of firm_id, parent_id, task_id, meeting_id on public.outbox
  for each row execute function public.refs_stay_in_firm('parent_id:parents', 'task_id:tasks', 'meeting_id:meetings');

-- ── 2. The kind ─────────────────────────────────────────────────────────────

alter table public.outbox drop constraint outbox_kind_check;
alter table public.outbox add constraint outbox_kind_check
  check (kind in ('parent_report', 'reminder_upcoming', 'reminder_late', 'meeting_recap', 'essay_feedback', 'weekly_text', 'meeting_notice'));

-- ── 3. queue_message ────────────────────────────────────────────────────────

drop function if exists public.queue_message(jsonb);

create function public.queue_message(payload jsonb, p_meeting_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  student uuid;
  firm uuid;
  parent uuid;
  task uuid;
  message public.outbox;
  entry public.activity;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  if payload is null or jsonb_typeof(payload) <> 'object' then
    raise exception 'The message is missing.' using errcode = '22023';
  end if;

  begin
    student := (payload ->> 'studentId')::uuid;
  exception when others then
    raise exception 'The message needs a student.' using errcode = '22023';
  end;

  select s.firm_id into firm from public.students s where s.id = student;
  if firm is null or not public.is_firm_member(firm) then
    raise exception 'You are not a member of this firm.' using errcode = '42501';
  end if;

  if payload ->> 'toKind' not in ('student', 'parent') or nullif(btrim(payload ->> 'toName'), '') is null then
    raise exception 'The message needs a recipient.' using errcode = '22023';
  end if;
  if payload ->> 'channel' not in ('email', 'wechat', 'line', 'text') then
    raise exception 'The message needs a channel.' using errcode = '22023';
  end if;
  if payload ->> 'language' not in ('en', 'zh-Hans', 'zh-Hant') then
    raise exception 'The message needs a language.' using errcode = '22023';
  end if;
  if payload ->> 'kind' not in ('parent_report', 'reminder_upcoming', 'reminder_late', 'meeting_recap', 'essay_feedback', 'weekly_text', 'meeting_notice') then
    raise exception 'The message needs a kind.' using errcode = '22023';
  end if;
  if nullif(btrim(payload ->> 'body'), '') is null then
    raise exception 'The message needs a body.' using errcode = '22023';
  end if;

  -- A meeting notice names a meeting of this firm and this student. No other kind names one.
  if payload ->> 'kind' = 'meeting_notice' then
    if p_meeting_id is null or not exists (
      select 1 from public.meetings m where m.id = p_meeting_id and m.student_id = student and m.firm_id = firm
    ) then
      raise exception 'The meeting notice needs a meeting of this student.' using errcode = '22023';
    end if;
  elsif p_meeting_id is not null then
    raise exception 'Only a meeting notice names a meeting.' using errcode = '22023';
  end if;

  if payload ->> 'toKind' = 'parent' then
    begin
      parent := (payload ->> 'parentId')::uuid;
    exception when others then
      parent := null;
    end;
    if parent is null or not exists (
      select 1 from public.parents p where p.id = parent and p.student_id = student and p.firm_id = firm
    ) then
      raise exception 'The message needs the parent it is addressed to.' using errcode = '22023';
    end if;
  end if;

  if nullif(payload ->> 'taskId', '') is not null then
    begin
      task := (payload ->> 'taskId')::uuid;
    exception when others then
      task := null;
    end;
    if task is null or not exists (
      select 1 from public.tasks t where t.id = task and t.student_id = student and t.firm_id = firm
    ) then
      task := null;
    end if;
  end if;

  insert into public.outbox (
    id, firm_id, student_id, to_kind, to_name, parent_id, channel, language, kind,
    body, body_en, trigger, task_id, note, dedupe_key,
    status, send_after, approved_by, approved_at, approval, meeting_id
  ) values (
    coalesce(
      case when payload ->> 'id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then (payload ->> 'id')::uuid end,
      gen_random_uuid()
    ),
    firm,
    student,
    payload ->> 'toKind',
    btrim(payload ->> 'toName'),
    parent,
    payload ->> 'channel',
    payload ->> 'language',
    payload ->> 'kind',
    payload ->> 'body',
    nullif(payload ->> 'bodyEn', ''),
    case when payload ->> 'trigger' = 'automatic' then 'automatic' else 'approved' end,
    task,
    nullif(payload ->> 'note', ''),
    nullif(payload ->> 'dedupeKey', ''),
    'queued',
    now() + interval '10 seconds',
    caller,
    now(),
    jsonb_build_object(
      'by', coalesce(nullif(btrim(payload ->> 'approvedBy'), ''), 'Counselor'),
      'byId', caller,
      'at', now()
    ),
    p_meeting_id
  ) returning * into message;

  insert into public.activity (firm_id, student_id, actor, text)
  values (
    firm,
    student,
    'counselor',
    'Approved a ' || replace(message.kind, '_', ' ') || ' to ' || message.to_name || '.'
  ) returning * into entry;

  return jsonb_build_object('message', to_jsonb(message), 'activity', to_jsonb(entry));
end
$$;

revoke execute on function public.queue_message(jsonb, uuid) from public, anon;
grant execute on function public.queue_message(jsonb, uuid) to authenticated;
