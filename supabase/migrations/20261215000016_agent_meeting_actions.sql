-- Two more kinds of assistant proposal, about a meeting that already exists.
--
-- The assistant still only proposes: each of these is a pending row a counselor
-- approves or discards on the same card as every other draft, and approving
-- one runs in the counselor's own browser, through the same path the Meetings
-- screen uses (the calendar follows, and a message still on its way holds a
-- cancel). Nothing here lets the assistant change or delete a meeting.
--
--   change_meeting   a new day, time, length or title for one meeting, with
--                    what the meeting held when it was proposed
--   cancel_meeting   one meeting to cancel
--
-- The check on agent_proposals.kind is restated with the two kinds added.
-- Nothing else changes: no column, policy, grant or function.

alter table public.agent_proposals drop constraint if exists agent_proposals_kind_check;
alter table public.agent_proposals add constraint agent_proposals_kind_check
  check (kind in ('message', 'parent_update', 'task', 'profile_change', 'meeting_times', 'schedule_meeting', 'apply_template', 'task_change', 'add_college', 'change_meeting', 'cancel_meeting'));
