-- Only an owner of the firm turns a reminder rule to "automatic", and only an
-- owner's run may queue a message marked automatic (the second part, below).
--
-- "Send reminders automatically" sends from the owner's account, so only an
-- owner may store mode = 'automatic'. Anyone in the firm may still turn a rule
-- off or back to 'needs_approval', and may change the days of a rule that is
-- already automatic: what is refused is a write by someone who is not an owner
-- that makes a rule automatic.
--
-- An upsert (apply_changes writes rules on conflict (firm_id, rule)) runs the
-- insert check before it finds the conflict, so an insert of a rule that is
-- already stored as automatic is let through to the update, where it is
-- judged.
--
-- The server's own writes (no signed-in person) are not affected. Existing
-- rows are not read or changed: the trigger only judges new writes.

create or replace function public.reminder_rule_owner_only()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
begin
  if new.mode is distinct from 'automatic' or caller is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.mode = 'automatic' then
    return new;
  end if;
  if tg_op = 'INSERT' and exists (
    select 1 from public.reminder_rules r
    where r.firm_id = new.firm_id and r.rule = new.rule and r.mode = 'automatic'
  ) then
    return new;
  end if;
  if public.is_firm_owner(new.firm_id) then
    return new;
  end if;
  raise exception 'Only the firm’s owner can change this.' using errcode = '42501';
end
$$;

revoke execute on function public.reminder_rule_owner_only() from public, anon, authenticated;

create trigger reminder_rules_owner_only
  before insert or update on public.reminder_rules
  for each row execute function public.reminder_rule_owner_only();

-- Only an owner's run may queue a message as automatic.
--
-- queue_message stores trigger = 'automatic' when the payload says so, from
-- any member. Only the owner's browser runs "Send reminders automatically",
-- so a row marked automatic from anyone else is refused here. queue_message
-- itself is unchanged: this trigger judges the row it inserts. Rows written
-- with no signed-in person (the server's own) are not affected, and nothing
-- already stored is read or changed.

create or replace function public.outbox_automatic_owner_only()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
begin
  if new.trigger is distinct from 'automatic' or caller is null then
    return new;
  end if;
  if public.is_firm_owner(new.firm_id) then
    return new;
  end if;
  raise exception 'Only the firm’s owner can send reminders automatically.' using errcode = '42501';
end
$$;

revoke execute on function public.outbox_automatic_owner_only() from public, anon, authenticated;

create trigger outbox_automatic_owner_only
  before insert on public.outbox
  for each row execute function public.outbox_automatic_owner_only();
