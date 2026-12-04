-- A rule reminder reworded before it is approved. The reminder itself is
-- written fresh from its rule each time it is read, so nothing else stores a
-- draft of it; until now the reworded words lived only in the browser where
-- they were typed. Kept here they are the same on every device of the firm, so
-- the text that is approved is the text every member sees.
--
-- One row a reminder (its dedupe key) in a firm. `body` holds the rule's
-- sentence the edit was made to (`base`), the reworded words (`body`) and the
-- English beside them (`bodyEn`) when the recipient reads another language.
-- `rule_text_hash` is a short fingerprint of `base`, so a reworded reminder
-- whose rule sentence has since changed can be told apart without reading the
-- text. Who edited it and when are set by the database from the caller.
--
-- Shared by the firm, as any draft is: every member reads and writes the rows
-- of their own firm and no other. The browser deletes a row once its reminder
-- has been sent or skipped. Nothing here is sent anywhere.

create table public.reminder_edits (
  firm_id uuid not null references public.firms (id) on delete cascade,
  reminder_key text not null check (char_length(reminder_key) between 1 and 300),
  body jsonb not null check (jsonb_typeof(body) = 'object' and octet_length(body::text) <= 20000),
  edited_by uuid references auth.users (id) on delete set null,
  edited_at timestamptz not null default now(),
  rule_text_hash text not null check (char_length(rule_text_hash) between 1 and 64),
  primary key (firm_id, reminder_key)
);

alter table public.reminder_edits enable row level security;

create policy reminder_edits_select on public.reminder_edits
  for select to authenticated using (public.is_firm_member(firm_id));

create policy reminder_edits_insert on public.reminder_edits
  for insert to authenticated with check (public.is_firm_member(firm_id));

create policy reminder_edits_update on public.reminder_edits
  for update to authenticated using (public.is_firm_member(firm_id)) with check (public.is_firm_member(firm_id));

create policy reminder_edits_delete on public.reminder_edits
  for delete to authenticated using (public.is_firm_member(firm_id));

-- Who and when come from the caller, never from the row the browser sends.
create or replace function public.reminder_edit_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    new.edited_by := (select auth.uid());
  end if;
  new.edited_at := now();
  return new;
end;
$$;

revoke all on function public.reminder_edit_stamp() from public, anon, authenticated;

create trigger reminder_edit_stamp before insert or update on public.reminder_edits
  for each row execute function public.reminder_edit_stamp();

revoke all on table public.reminder_edits from public, anon, authenticated;
grant select, insert, update, delete on table public.reminder_edits to authenticated;
grant all on table public.reminder_edits to service_role;
