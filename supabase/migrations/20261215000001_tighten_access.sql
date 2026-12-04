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
