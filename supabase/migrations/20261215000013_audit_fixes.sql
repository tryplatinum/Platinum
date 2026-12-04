-- Fixes from an outside review of who can do what. Each part stands alone and
-- changes no stored row's meaning. Existing rows are not read or rewritten
-- except where a part says so.

-- ---------------------------------------------------------------------------
-- 1. A message goes to the address it was approved for.
--
-- When a message is queued, the address it will go to (the parent's or the
-- student's email or phone, for that channel) is fingerprinted onto the row.
-- The dispatcher compares the address it finds at send time with this
-- fingerprint and refuses to send if they differ: a change to the address
-- inside the ten seconds cannot redirect an approved message. queue_message is
-- unchanged; this is a trigger on the row it writes. Rows queued before this
-- migration have no fingerprint, and the dispatcher sends them as before.
-- ---------------------------------------------------------------------------

alter table public.outbox add column if not exists to_address_hash text;

comment on column public.outbox.to_address_hash is
  'A fingerprint (sha256 of the trimmed, lower-case address) of where this message was approved to go. Set by the database when the row is written; the dispatcher refuses to send when the address has changed since.';

create or replace function public.pin_outbox_address_()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  address text;
begin
  if new.channel not in ('email', 'text') then
    new.to_address_hash := null;
    return new;
  end if;
  if new.to_kind = 'parent' and new.parent_id is not null then
    select case when new.channel = 'text' then p.phone else p.email end into address
      from public.parents p where p.id = new.parent_id and p.firm_id = new.firm_id;
  else
    select case when new.channel = 'text' then s.phone else s.email end into address
      from public.students s where s.id = new.student_id and s.firm_id = new.firm_id;
  end if;
  address := lower(btrim(coalesce(address, '')));
  new.to_address_hash := case when address = '' then null else encode(pg_catalog.sha256(convert_to(address, 'UTF8')), 'hex') end;
  return new;
end;
$$;

revoke all on function public.pin_outbox_address_() from public, anon, authenticated;

drop trigger if exists outbox_pin_address on public.outbox;
create trigger outbox_pin_address
  before insert on public.outbox
  for each row execute function public.pin_outbox_address_();
