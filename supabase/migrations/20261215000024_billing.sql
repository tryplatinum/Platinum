-- Billing: hours, plans, rates and invoices.
--
--   billing_settings     one row per firm: rounding, the low-hours level, what
--                        happens when a package runs out, payment terms, the
--                        pay text, who sees what, where hours come from, the
--                        sign-out limits, and the invoice counter.
--   billing_services     what time is logged as ("Meeting", "Essay review"…).
--   time_entries         minutes a counselor spent on a student. Never a rate.
--   student_plans        a student's plan: kind, name, minutes, payer.
--   billing_rates        cents an hour, by counselor or by service.
--   time_entry_amounts   the rate an entry was confirmed at.
--   plan_templates       the plans a firm sells.
--   student_plan_terms   a student plan's price, rate and payment dates.
--   invoices, invoice_lines, payments
--   invoice_links        the hash of the secret in a parent's invoice link.
--   meeting_counselors   who made each meeting, so its hours are theirs.
--
-- Who reads what. Row level security cannot hide a column, so money lives in
-- tables only an owner reads: billing_rates, time_entry_amounts,
-- plan_templates, student_plan_terms, invoices, invoice_lines, payments. A
-- counselor reads money only through billing_overview(), and only while the
-- firm's "Counselors see prices" is on. Every member reads the settings
-- (without the invoice counter and the pay text), the services, the time
-- entries and the plans. A student's own sign-in is no member of a firm, so
-- every policy here answers no; of billing, /api/student gets only minutes left, through student_hours_left(), while the firm shows students their hours.
--
-- Nothing is counted or billed twice: one entry per meeting, one per calendar
-- event per counselor, one invoice line per entry, one live invoice per plan
-- and due key, each held by a unique index. And hours worked under one plan
-- are never billed by another: a plan counts hours only from its kind_since.
--
-- Time entries and invoices are written only through the functions below,
-- each of which checks the caller's firm and role itself. An invoice goes out
-- only through approve_invoice(), which calls queue_message() like every
-- other message: the 10 second undo, the outbox, the dispatcher. Nothing here
-- sends anything.
--
-- The sums (rates, extra minutes, the lines of a due invoice, an invoice's
-- status) give the same answers as Part 2 of shared/billing.ts.
--
-- A member who leaves: their time entries stay with the firm (counselor_id is
-- a plain uuid with no foreign key, so removing an auth user can neither fail
-- nor delete billed hours, as with outbox.parent_id). Their hourly rate goes
-- with their membership; the rates already frozen on their entries stay.
--
-- Named one after 20261215000021, which another branch holds; it does not
-- depend on it. Remote ends at 20261215000020.
--
-- Not pushed.

-- ── Settings ────────────────────────────────────────────────────────────────

create table public.billing_settings (
  firm_id uuid primary key references public.firms (id) on delete cascade,
  round_step integer not null default 15 check (round_step in (1, 5, 15)),
  low_level text not null default '3h' check (low_level in ('2h', '3h', '20pct')),
  when_out text not null default 'bill' check (when_out in ('bill', 'hold')),
  terms_days integer not null default 14 check (terms_days in (0, 14, 30)),
  pay_text text not null default '' check (char_length(pay_text) <= 400),
  counselors_see_amounts boolean not null default false,
  parents_see_hours boolean not null default true,
  students_see_hours boolean not null default false,
  from_meetings boolean not null default true,
  from_calendar boolean not null default true,
  idle_minutes integer not null default 30 check (idle_minutes in (15, 30, 60, 240)),
  session_hours integer not null default 12 check (session_hours in (12, 24, 168)),
  warn_before_sign_out boolean not null default true,
  -- The last invoice number given. Only approve_invoice() moves it, under a row lock.
  invoice_counter integer not null default 0 check (invoice_counter >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ── Services ────────────────────────────────────────────────────────────────

create table public.billing_services (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  billable boolean not null default true,
  sort integer not null default 0,
  archived boolean not null default false,
  -- The two services the code itself names: a meeting's entry, a family call found on the calendar.
  key text check (key in ('meeting', 'family')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (firm_id, id)
);

create unique index billing_services_key_idx on public.billing_services (firm_id, key) where key is not null;

-- ── Plans ───────────────────────────────────────────────────────────────────

-- A template's payments: [{"on": "start" | "MM-DD", "cents": a whole number 0..100000000}].
create function public.billing_template_payments_ok_(payments jsonb)
returns boolean
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  item jsonb;
begin
  if jsonb_typeof(payments) is distinct from 'array' then
    return false;
  end if;
  for item in select value from jsonb_array_elements(payments) loop
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item -> 'cents') is distinct from 'number'
       or (item ->> 'cents')::numeric <> trunc((item ->> 'cents')::numeric) or (item ->> 'cents')::numeric not between 0 and 100000000
       or coalesce(item ->> 'on', '') !~ '^(start|[0-9]{2}-[0-9]{2})$' then
      return false;
    end if;
  end loop;
  return true;
end
$$;

-- A student plan's payments: [{"due": a real day "YYYY-MM-DD", "cents": a whole number 0..100000000}].
create function public.billing_plan_payments_ok_(payments jsonb)
returns boolean
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  item jsonb;
begin
  if jsonb_typeof(payments) is distinct from 'array' then
    return false;
  end if;
  for item in select value from jsonb_array_elements(payments) loop
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item -> 'cents') is distinct from 'number'
       or (item ->> 'cents')::numeric <> trunc((item ->> 'cents')::numeric) or (item ->> 'cents')::numeric not between 0 and 100000000
       or coalesce(item ->> 'due', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       or to_char(to_date(item ->> 'due', 'YYYY-MM-DD'), 'YYYY-MM-DD') <> item ->> 'due' then
      return false;
    end if;
  end loop;
  return true;
exception when others then
  return false;
end
$$;

create table public.plan_templates (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  kind text not null check (kind in ('hourly', 'hours_package', 'fixed', 'retainer')),
  price_cents integer check (price_cents between 0 and 100000000),
  included_minutes integer check (included_minutes >= 0),
  rate_cents integer check (rate_cents between 0 and 100000000),
  -- [{"on": "start" | "MM-DD", "cents": 300000}]
  payments jsonb not null default '[]' check (public.billing_template_payments_ok_(payments)),
  archived boolean not null default false,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (firm_id, id)
);

create table public.student_plans (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  student_id uuid not null,
  kind text not null check (kind in ('hourly', 'hours_package', 'fixed', 'retainer')),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  -- A package's minutes, or a retainer's minutes a month. Minutes left is never stored.
  included_minutes integer check (included_minutes >= 0),
  period_start date not null,
  -- The day this row became the student's plan with its kind, when that was
  -- after the student had a plan before: save_student_plan sets it to the
  -- firm's today when it replaces a plan or changes a plan's kind. Null for a
  -- student's first plan. Hours count for this plan (balance, hourly hours,
  -- extra hours) only from greatest(period_start, kind_since), so hours worked
  -- under one plan are never billed by another.
  kind_since date,
  expires_on date,
  payer_parent_id uuid references public.parents (id) on delete set null,
  template_id uuid,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (firm_id, id),
  foreign key (firm_id, student_id) references public.students (firm_id, id) on delete cascade,
  foreign key (firm_id, template_id) references public.plan_templates (firm_id, id) on delete set null (template_id)
);

create unique index student_plans_one_active_idx on public.student_plans (student_id) where active;
create index student_plans_firm_student_idx on public.student_plans (firm_id, student_id);

create trigger refs_stay_in_firm before insert or update of firm_id, payer_parent_id on public.student_plans
  for each row execute function public.refs_stay_in_firm('payer_parent_id:parents');

create table public.student_plan_terms (
  plan_id uuid primary key,
  firm_id uuid not null references public.firms (id) on delete cascade,
  price_cents integer check (price_cents between 0 and 100000000),
  -- An hourly plan's rate, or a package's or retainer's rate for extra hours.
  rate_cents integer check (rate_cents between 0 and 100000000),
  -- [{"due": "2026-12-15", "cents": 300000}], in the order they are paid.
  payments jsonb not null default '[]' check (public.billing_plan_payments_ok_(payments)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (firm_id, plan_id) references public.student_plans (firm_id, id) on delete cascade
);

-- ── Rates ───────────────────────────────────────────────────────────────────

create table public.billing_rates (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  -- A counselor's rate goes with their membership.
  counselor_id uuid,
  service_id uuid,
  rate_cents integer not null check (rate_cents between 0 and 100000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((counselor_id is null) <> (service_id is null)),
  foreign key (firm_id, counselor_id) references public.firm_members (firm_id, user_id) on delete cascade,
  foreign key (firm_id, service_id) references public.billing_services (firm_id, id) on delete cascade
);

create unique index billing_rates_counselor_idx on public.billing_rates (firm_id, counselor_id) where counselor_id is not null;
create unique index billing_rates_service_idx on public.billing_rates (firm_id, service_id) where service_id is not null;

-- ── Time entries ────────────────────────────────────────────────────────────

create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  student_id uuid not null,
  -- No foreign key: hours stay with the firm after their counselor leaves.
  counselor_id uuid not null,
  service_id uuid not null,
  date date not null,
  -- "16:00", for an entry made from a meeting or a calendar event.
  start_time text check (start_time is null or start_time ~ '^[0-2][0-9]:[0-5][0-9]$'),
  minutes integer not null check (minutes between 1 and 1440),
  -- Kept inside the firm: never on the parent's page, an email or an invoice.
  note text not null default '' check (char_length(note) <= 300),
  source text not null check (source in ('meeting', 'calendar', 'manual')),
  meeting_id uuid,
  calendar_event_id text check (calendar_event_id is null or char_length(calendar_event_id) between 1 and 1024),
  state text not null check (state in ('to_confirm', 'confirmed', 'skipped', 'invoiced')),
  billable boolean not null,
  flags jsonb not null default '[]' check (jsonb_typeof(flags) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (firm_id, id),
  foreign key (firm_id, student_id) references public.students (firm_id, id) on delete cascade,
  foreign key (firm_id, service_id) references public.billing_services (firm_id, id),
  foreign key (firm_id, meeting_id) references public.meetings (firm_id, id) on delete set null (meeting_id)
);

create unique index time_entries_meeting_idx on public.time_entries (meeting_id) where meeting_id is not null;
create unique index time_entries_calendar_idx on public.time_entries (counselor_id, calendar_event_id) where calendar_event_id is not null;
create index time_entries_firm_student_idx on public.time_entries (firm_id, student_id, date);
create index time_entries_firm_counselor_idx on public.time_entries (firm_id, counselor_id, date);
create index time_entries_service_idx on public.time_entries (firm_id, service_id);

create table public.time_entry_amounts (
  entry_id uuid primary key,
  firm_id uuid not null references public.firms (id) on delete cascade,
  rate_cents integer not null check (rate_cents between 0 and 100000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (firm_id, entry_id) references public.time_entries (firm_id, id) on delete cascade
);

-- ── Who made each meeting ───────────────────────────────────────────────────

create table public.meeting_counselors (
  meeting_id uuid primary key,
  firm_id uuid not null references public.firms (id) on delete cascade,
  counselor_id uuid not null,
  created_at timestamptz not null default now(),
  foreign key (firm_id, meeting_id) references public.meetings (firm_id, id) on delete cascade
);

-- ── Invoices ────────────────────────────────────────────────────────────────

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  -- "INV-0041", given when first approved. Never reused, even when its draft is deleted.
  number text check (number is null or number ~ '^INV-[0-9]{4,}$'),
  student_id uuid not null,
  plan_id uuid,
  payer_parent_id uuid references public.parents (id) on delete set null,
  payer_name text not null default '' check (char_length(payer_name) <= 200),
  about text not null default '' check (char_length(about) <= 120),
  due_key text check (due_key is null or char_length(due_key) between 1 and 120),
  issued_on date,
  due_on date,
  -- What is stored. What is shown (sending, sent, overdue, part paid, paid) is worked out.
  status text not null check (status in ('draft', 'approved', 'void')),
  outbox_id uuid references public.outbox (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (firm_id, id),
  foreign key (firm_id, student_id) references public.students (firm_id, id) on delete cascade,
  foreign key (firm_id, plan_id) references public.student_plans (firm_id, id) on delete set null (plan_id)
);

create unique index invoices_number_idx on public.invoices (firm_id, number) where number is not null;
create unique index invoices_plan_key_idx on public.invoices (plan_id, due_key) where plan_id is not null and due_key is not null and status <> 'void';
create index invoices_firm_student_idx on public.invoices (firm_id, student_id);
create index invoices_outbox_idx on public.invoices (outbox_id) where outbox_id is not null;

create trigger refs_stay_in_firm before insert or update of firm_id, payer_parent_id, outbox_id on public.invoices
  for each row execute function public.refs_stay_in_firm('payer_parent_id:parents', 'outbox_id:outbox');

create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  invoice_id uuid not null,
  sort integer not null default 0,
  label text not null check (char_length(btrim(label)) between 1 and 160),
  detail text check (detail is null or char_length(detail) <= 160),
  cents integer not null check (cents between 0 and 100000000),
  -- The entry this line bills, while it is locked to it.
  time_entry_id uuid,
  -- The entry a voided invoice billed. History only.
  released_entry_id uuid,
  created_at timestamptz not null default now(),
  foreign key (firm_id, invoice_id) references public.invoices (firm_id, id) on delete cascade,
  foreign key (firm_id, time_entry_id) references public.time_entries (firm_id, id) on delete set null (time_entry_id)
);

create unique index invoice_lines_entry_idx on public.invoice_lines (time_entry_id) where time_entry_id is not null;
create index invoice_lines_invoice_idx on public.invoice_lines (firm_id, invoice_id, sort);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  invoice_id uuid not null,
  cents integer not null check (cents between 1 and 100000000),
  paid_on date not null,
  method text not null check (method in ('zelle', 'check', 'card', 'cash', 'other')),
  recorded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (firm_id, invoice_id) references public.invoices (firm_id, id) on delete cascade
);

create index payments_invoice_idx on public.payments (firm_id, invoice_id);

-- The parent's private link: only the SHA-256 of its secret. Read only by the
-- server's own client (invoice_page), written only by invoice_link_for_send
-- (the dispatcher, as it sends) and revoked by the functions below. It stops
-- working at expires_at, 90 days after the send, as a revoked link does.
create table public.invoice_links (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  invoice_id uuid not null,
  secret_hash text not null unique check (secret_hash ~ '^[0-9a-f]{64}$'),
  revoked_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  foreign key (firm_id, invoice_id) references public.invoices (firm_id, id) on delete cascade
);

create index invoice_links_invoice_idx on public.invoice_links (firm_id, invoice_id);

-- ── Row level security, privileges and triggers ─────────────────────────────

do $$
declare
  t text;
begin
  foreach t in array array['billing_settings', 'billing_services', 'plan_templates', 'student_plans', 'student_plan_terms',
    'billing_rates', 'time_entries', 'time_entry_amounts', 'meeting_counselors', 'invoices', 'invoice_lines', 'payments', 'invoice_links']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
  end loop;

  foreach t in array array['billing_settings', 'billing_services', 'plan_templates', 'student_plans', 'student_plan_terms',
    'billing_rates', 'time_entries', 'time_entry_amounts', 'invoices']
  loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end
$$;

-- Settings: every member reads them, except the invoice counter and the pay
-- text (those only through the functions). The row is made by
-- billing_ensure_(); an owner changes it, never the counter.
grant select (firm_id, round_step, low_level, when_out, terms_days, counselors_see_amounts, parents_see_hours, students_see_hours,
  from_meetings, from_calendar, idle_minutes, session_hours, warn_before_sign_out, created_at, updated_at)
  on table public.billing_settings to authenticated;
grant update (round_step, low_level, when_out, terms_days, pay_text, counselors_see_amounts, parents_see_hours, students_see_hours,
  from_meetings, from_calendar, idle_minutes, session_hours, warn_before_sign_out)
  on table public.billing_settings to authenticated;
create policy billing_settings_select on public.billing_settings for select to authenticated using (public.is_firm_member(firm_id));
create policy billing_settings_update on public.billing_settings for update to authenticated
  using (public.is_firm_owner(firm_id)) with check (public.is_firm_owner(firm_id));

-- Services: every member reads them, an owner adds and changes them. None is
-- deleted (archived instead), since entries name them.
grant select, insert, update on table public.billing_services to authenticated;
create policy billing_services_select on public.billing_services for select to authenticated using (public.is_firm_member(firm_id));
create policy billing_services_insert on public.billing_services for insert to authenticated with check (public.is_firm_owner(firm_id));
create policy billing_services_update on public.billing_services for update to authenticated
  using (public.is_firm_owner(firm_id)) with check (public.is_firm_owner(firm_id));

-- A student's plan: every member reads it (kind, name, minutes, payer); an owner writes it.
grant select, insert, update, delete on table public.student_plans to authenticated;
create policy student_plans_select on public.student_plans for select to authenticated using (public.is_firm_member(firm_id));
create policy student_plans_insert on public.student_plans for insert to authenticated with check (public.is_firm_owner(firm_id));
create policy student_plans_update on public.student_plans for update to authenticated
  using (public.is_firm_owner(firm_id)) with check (public.is_firm_owner(firm_id));
create policy student_plans_delete on public.student_plans for delete to authenticated using (public.is_firm_owner(firm_id));

-- Time entries: every member reads them. Written only through the functions below.
grant select on table public.time_entries to authenticated;
create policy time_entries_select on public.time_entries for select to authenticated using (public.is_firm_member(firm_id));

-- Money: owners only.
grant select, insert, update, delete on table public.billing_rates to authenticated;
create policy billing_rates_select on public.billing_rates for select to authenticated using (public.is_firm_owner(firm_id));
create policy billing_rates_insert on public.billing_rates for insert to authenticated with check (public.is_firm_owner(firm_id));
create policy billing_rates_update on public.billing_rates for update to authenticated
  using (public.is_firm_owner(firm_id)) with check (public.is_firm_owner(firm_id));
create policy billing_rates_delete on public.billing_rates for delete to authenticated using (public.is_firm_owner(firm_id));

grant select, insert, update, delete on table public.student_plan_terms to authenticated;
create policy student_plan_terms_select on public.student_plan_terms for select to authenticated using (public.is_firm_owner(firm_id));
create policy student_plan_terms_insert on public.student_plan_terms for insert to authenticated with check (public.is_firm_owner(firm_id));
create policy student_plan_terms_update on public.student_plan_terms for update to authenticated
  using (public.is_firm_owner(firm_id)) with check (public.is_firm_owner(firm_id));
create policy student_plan_terms_delete on public.student_plan_terms for delete to authenticated using (public.is_firm_owner(firm_id));

-- Templates are archived, never deleted: a student's plan may name one.
grant select, insert, update on table public.plan_templates to authenticated;
create policy plan_templates_select on public.plan_templates for select to authenticated using (public.is_firm_owner(firm_id));
create policy plan_templates_insert on public.plan_templates for insert to authenticated with check (public.is_firm_owner(firm_id));
create policy plan_templates_update on public.plan_templates for update to authenticated
  using (public.is_firm_owner(firm_id)) with check (public.is_firm_owner(firm_id));

-- Read by an owner; written only by the functions below.
grant select on table public.time_entry_amounts, public.invoices, public.invoice_lines, public.payments to authenticated;
create policy time_entry_amounts_select on public.time_entry_amounts for select to authenticated using (public.is_firm_owner(firm_id));
create policy invoices_select on public.invoices for select to authenticated using (public.is_firm_owner(firm_id));
create policy invoice_lines_select on public.invoice_lines for select to authenticated using (public.is_firm_owner(firm_id));
create policy payments_select on public.payments for select to authenticated using (public.is_firm_owner(firm_id));

-- invoice_links and meeting_counselors: no grant and no policy. Read only
-- inside the definer functions below and by the server.

-- ── The outbox: billing messages ────────────────────────────────────────────
-- An invoice and a billing note are read only by an owner, or by a counselor
-- while "Counselors see prices" is on. A restrictive policy narrows the
-- existing outbox_select for those two kinds and leaves every other kind as it
-- was. queue_message, cancel_message and the dispatcher run as the table's
-- owner or the service role, which row level security does not hold.

alter table public.outbox drop constraint outbox_kind_check;
alter table public.outbox add constraint outbox_kind_check
  check (kind in ('parent_report', 'reminder_upcoming', 'reminder_late', 'meeting_recap', 'essay_feedback', 'weekly_text', 'meeting_notice', 'invoice', 'billing_note'));

create policy outbox_billing_select on public.outbox as restrictive for select to authenticated
  using (
    kind not in ('invoice', 'billing_note')
    or public.is_firm_owner(firm_id)
    or exists (select 1 from public.billing_settings b where b.firm_id = outbox.firm_id and b.counselors_see_amounts)
  );

-- A reply to an email is read only by someone who may read the email it
-- answers: a parent's answer to an invoice can quote the amount. The outbox
-- row is read under the caller's own policies, so this follows
-- outbox_billing_select, and every other reply is read as before.
create policy inbound_messages_follow_outbox on public.inbound_messages as restrictive for select to authenticated
  using (exists (select 1 from public.outbox o where o.id = inbound_messages.outbox_id));

-- Billing's two notes (hours running low, an invoice past due) are drafted for
-- an owner only, and an owner's Skip is kept in reminder_skips under a key
-- that starts "billing:" ("billing:low:<plan>:<period start>",
-- "billing:overdue:<invoice>"). Those rows are an owner's alone: a counselor
-- neither reads nor writes nor removes one. Every other key is as it was.
create policy reminder_skips_billing_select on public.reminder_skips as restrictive for select to authenticated
  using (dedupe_key not like 'billing:%' or public.is_firm_owner(firm_id));
create policy reminder_skips_billing_insert on public.reminder_skips as restrictive for insert to authenticated
  with check (dedupe_key not like 'billing:%' or public.is_firm_owner(firm_id));
create policy reminder_skips_billing_delete on public.reminder_skips as restrictive for delete to authenticated
  using (dedupe_key not like 'billing:%' or public.is_firm_owner(firm_id));

-- An owner's Edit of a billing note is kept in reminder_edits under the same
-- key, with the template's words beside it (the invoice number, the amount
-- owed). The same holds there: only an owner reads, adds, changes or removes one.
create policy reminder_edits_billing_select on public.reminder_edits as restrictive for select to authenticated
  using (reminder_key not like 'billing:%' or public.is_firm_owner(firm_id));
create policy reminder_edits_billing_insert on public.reminder_edits as restrictive for insert to authenticated
  with check (reminder_key not like 'billing:%' or public.is_firm_owner(firm_id));
create policy reminder_edits_billing_update on public.reminder_edits as restrictive for update to authenticated
  using (reminder_key not like 'billing:%' or public.is_firm_owner(firm_id))
  with check (reminder_key not like 'billing:%' or public.is_firm_owner(firm_id));
create policy reminder_edits_billing_delete on public.reminder_edits as restrictive for delete to authenticated
  using (reminder_key not like 'billing:%' or public.is_firm_owner(firm_id));

-- queue_message is the version from 20261215000015 with these changes only:
-- 'invoice' and 'billing_note' are kinds; both are queued only by an owner of
-- the firm and only to a parent; an invoice only from inside approve_invoice()
-- (which names the invoice in the transaction-local setting
-- platinum.invoice_send), so a browser cannot queue one by itself, and only
-- with the {{invoice_link}} placeholder in its body; a billing message only
-- with trigger 'approved'; a dedupe key starting "billing:" only on a billing
-- note; and no activity line for a billing message, since every member reads
-- Activity ('activity' is null in the answer).
create or replace function public.queue_message(payload jsonb, p_meeting_id uuid default null)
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
  if payload ->> 'kind' not in ('parent_report', 'reminder_upcoming', 'reminder_late', 'meeting_recap', 'essay_feedback', 'weekly_text', 'meeting_notice', 'invoice', 'billing_note') then
    raise exception 'The message needs a kind.' using errcode = '22023';
  end if;
  if nullif(btrim(payload ->> 'body'), '') is null then
    raise exception 'The message needs a body.' using errcode = '22023';
  end if;

  -- A billing message: an owner's, to a parent. An invoice only through approve_invoice().
  if payload ->> 'kind' in ('invoice', 'billing_note') then
    if not public.is_firm_owner(firm) then
      raise exception 'Only an owner can send a billing message.' using errcode = '42501';
    end if;
    if payload ->> 'toKind' <> 'parent' then
      raise exception 'A billing message goes to a parent.' using errcode = '22023';
    end if;
    -- Only rule reminders are ever queued without a press.
    if coalesce(payload ->> 'trigger', 'approved') <> 'approved' then
      raise exception 'A billing message is sent only when an owner approves it.' using errcode = '22023';
    end if;
    if payload ->> 'kind' = 'invoice' and not exists (
      select 1 from public.invoices i
      where i.id::text = nullif(current_setting('platinum.invoice_send', true), '')
        and i.firm_id = firm and i.student_id = student and i.status = 'approved'
    ) then
      raise exception 'An invoice is sent only by approving it.' using errcode = '42501';
    end if;
    -- An invoice email carries the link's placeholder, never a link: the dispatcher makes the link when it sends.
    if payload ->> 'kind' = 'invoice' and (
      position('{{invoice_link}}' in payload ->> 'body') = 0
      or (nullif(payload ->> 'bodyEn', '') is not null and position('{{invoice_link}}' in payload ->> 'bodyEn') = 0)
    ) then
      raise exception 'The invoice email needs its link.' using errcode = '22023';
    end if;
  end if;

  -- A key starting "billing:" is a billing note's: no other message may hold one and
  -- so keep the owner's note from being drafted.
  if payload ->> 'dedupeKey' like 'billing:%' and payload ->> 'kind' <> 'billing_note' then
    raise exception 'Only a billing note has a billing key.' using errcode = '22023';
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

  if message.kind not in ('invoice', 'billing_note') then
    insert into public.activity (firm_id, student_id, actor, text)
    values (
      firm,
      student,
      'counselor',
      'Approved a ' || replace(message.kind, '_', ' ') || ' to ' || message.to_name || '.'
    ) returning * into entry;
  end if;

  return jsonb_build_object('message', to_jsonb(message), 'activity', to_jsonb(entry));
end
$$;

revoke execute on function public.queue_message(jsonb, uuid) from public, anon;
grant execute on function public.queue_message(jsonb, uuid) to authenticated;

-- cancel_message is the version from 20261129000001 with these changes only: a
-- message of kind 'invoice' or 'billing_note' is cancelled only by an owner
-- of its firm, so a counselor who knows its id cannot undo an invoice; and
-- such a message gets no activity line, as in queue_message.
create or replace function public.cancel_message(id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  message public.outbox;
  entry public.activity;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;

  select * into message from public.outbox o where o.id = cancel_message.id;
  if not found or not public.is_firm_member(message.firm_id) then
    raise exception 'That message is not in your firm.' using errcode = '42501';
  end if;
  if message.kind in ('invoice', 'billing_note') and not public.is_firm_owner(message.firm_id) then
    raise exception 'Only an owner can undo a billing message.' using errcode = '42501';
  end if;
  if message.status <> 'queued' or now() >= message.send_after then
    raise exception 'That message can no longer be undone.' using errcode = '42501';
  end if;

  update public.outbox o set status = 'cancelled' where o.id = message.id returning * into message;

  if message.kind not in ('invoice', 'billing_note') then
    insert into public.activity (firm_id, student_id, actor, text)
    values (
      message.firm_id,
      message.student_id,
      'counselor',
      'Cancelled a ' || replace(message.kind, '_', ' ') || ' to ' || message.to_name || '.'
    ) returning * into entry;
  end if;

  return jsonb_build_object('message', to_jsonb(message), 'activity', to_jsonb(entry));
end
$$;

revoke execute on function public.cancel_message(uuid) from public, anon;
grant execute on function public.cancel_message(uuid) to authenticated;

-- ── Helpers (called only inside the database) ───────────────────────────────

-- Makes the firm's settings row and its default services when they are
-- missing: all six for a firm with none, and the two the code names
-- ("meeting", "family") whenever one of those is gone. Safe to call again.
create function public.billing_ensure_(firm uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  next_sort integer;
begin
  insert into public.billing_settings (firm_id) values (firm) on conflict (firm_id) do nothing;
  if exists (select 1 from public.billing_services s where s.firm_id = firm and s.key = 'meeting')
     and exists (select 1 from public.billing_services s where s.firm_id = firm and s.key = 'family') then
    return;
  end if;
  -- One session at a time from here, so two callers cannot both add the services.
  perform 1 from public.billing_settings b where b.firm_id = firm for update;
  if not exists (select 1 from public.billing_services s where s.firm_id = firm) then
    insert into public.billing_services (firm_id, name, billable, sort, key) values
      (firm, 'Meeting', true, 0, 'meeting'),
      (firm, 'Essay review', true, 1, null),
      (firm, 'College list research', true, 2, null),
      (firm, 'Application review', true, 3, null),
      (firm, 'Family call or email', true, 4, 'family'),
      (firm, 'Admin', false, 5, null);
    return;
  end if;
  select coalesce(max(s.sort), -1) + 1 into next_sort from public.billing_services s where s.firm_id = firm;
  insert into public.billing_services (firm_id, name, billable, sort, key)
  select firm, d.name, true, next_sort + d.n, d.key
  from (values (0, 'Meeting', 'meeting'), (1, 'Family call or email', 'family')) d (n, name, key)
  where not exists (select 1 from public.billing_services s where s.firm_id = firm and s.key = d.key);
end
$$;

-- The firm's own day, in its time zone.
create function public.billing_today_(firm uuid)
returns date
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select (now() at time zone f.time_zone)::date from public.firms f where f.id = firm
$$;

-- Whether the signed-in person may read money in this firm: an owner, or a
-- counselor while "Counselors see prices" is on.
create function public.billing_amounts_(firm uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_firm_owner(firm)
    or (public.is_firm_member(firm) and exists (select 1 from public.billing_settings b where b.firm_id = firm and b.counselors_see_amounts))
$$;

-- "$1,950", "$160.50" (money() in shared/billing.ts).
create function public.billing_money_(cents integer)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select '$' || case when cents % 100 = 0 then to_char(cents / 100, 'FM999,999,999,990')
                     else to_char(cents::numeric / 100, 'FM999,999,999,990.00') end
$$;

-- "1.0 h", "0.75 h": one decimal on the half hour, two otherwise (hours()).
create function public.billing_hours_(minutes integer)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case when minutes % 30 = 0 then to_char(round(minutes::numeric / 60, 1), 'FM999990.0')
              else to_char(round(minutes::numeric / 60, 2), 'FM999990.00') end || ' h'
$$;

-- "Nov 24" (shortDay()).
create function public.billing_short_day_(day date)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select to_char(day, 'Mon') || ' ' || extract(day from day)::integer
$$;

-- The rate an entry would be confirmed at now, in cents an hour: the first
-- found of the service's rate, the student's active plan's rate, the
-- counselor's rate; 0 when there is none. A rate of 0 counts as none, as
-- rateFor() reads it.
create function public.billing_rate_for_(p_entry uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(nullif(rs.rate_cents, 0), nullif(t.rate_cents, 0), nullif(rc.rate_cents, 0), 0)
  from public.time_entries e
  left join public.billing_rates rs on rs.firm_id = e.firm_id and rs.service_id = e.service_id
  left join public.student_plans p on p.firm_id = e.firm_id and p.student_id = e.student_id and p.active
  left join public.student_plan_terms t on t.plan_id = p.id
  left join public.billing_rates rc on rc.firm_id = e.firm_id and rc.counselor_id = e.counselor_id
  where e.id = p_entry
$$;

-- The rate an invoice line bills an entry at: its frozen rate, or (when
-- that is missing or 0) the rate it would be confirmed at now.
create function public.billing_line_rate_(p_entry uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(nullif((select a.rate_cents from public.time_entry_amounts a where a.entry_id = p_entry), 0), public.billing_rate_for_(p_entry))
$$;

-- Freezes the rate of a confirmed entry, or freezes it again after its service changed.
create function public.billing_freeze_rate_(p_entry uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  insert into public.time_entry_amounts (entry_id, firm_id, rate_cents)
  select e.id, e.firm_id, public.billing_rate_for_(e.id) from public.time_entries e where e.id = p_entry
  on conflict (entry_id) do update set rate_cents = excluded.rate_cents
$$;

-- The part of a confirmed or invoiced entry past its plan's minutes
-- (extraMinutes()): the period's counted entries are walked in order of date,
-- start time (none last), created_at, id. A package's period is its start
-- (never before its kind_since) to its expiry; a retainer's is the month that
-- holds the entry, from the same day at the earliest. 0 for an hourly
-- or fixed plan, or an entry that does not count.
create function public.billing_extra_minutes_(p_entry uuid, p_plan uuid)
returns integer
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  e public.time_entries;
  p public.student_plans;
  period_from date;
  period_to date;
  run integer;
begin
  select * into e from public.time_entries x where x.id = p_entry;
  select * into p from public.student_plans x where x.id = p_plan;
  if e.id is null or p.id is null or p.kind not in ('hours_package', 'retainer')
     or e.student_id <> p.student_id or not e.billable or e.state not in ('confirmed', 'invoiced') then
    return 0;
  end if;
  if p.kind = 'retainer' then
    period_from := greatest(date_trunc('month', e.date)::date, p.period_start, p.kind_since);
    period_to := (date_trunc('month', e.date) + interval '1 month - 1 day')::date;
  else
    period_from := greatest(p.period_start, p.kind_since);
    period_to := p.expires_on;
  end if;
  if e.date < period_from or (period_to is not null and e.date > period_to) then
    return 0;
  end if;
  select coalesce(sum(x.minutes), 0) into run
  from public.time_entries x
  where x.firm_id = e.firm_id and x.student_id = e.student_id and x.billable and x.state in ('confirmed', 'invoiced')
    and x.date >= period_from and (period_to is null or x.date <= period_to)
    and (x.date, coalesce(x.start_time, '99:99') collate "C", x.created_at, x.id::text collate "C")
        <= (e.date, coalesce(e.start_time, '99:99') collate "C", e.created_at, e.id::text collate "C");
  return least(e.minutes, greatest(0, run - coalesce(p.included_minutes, 0)));
end
$$;

-- One entry as the contract's TimeEntry, with its invoice's number once it has
-- one and its frozen rate, both only for someone who may read money.
create function public.billing_entry_json_(e public.time_entries, with_amounts boolean)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', e.id, 'studentId', e.student_id, 'counselorId', e.counselor_id, 'serviceId', e.service_id,
    'date', e.date, 'startTime', e.start_time, 'minutes', e.minutes, 'note', e.note, 'source', e.source,
    'meetingId', e.meeting_id, 'calendarEventId', e.calendar_event_id, 'state', e.state, 'billable', e.billable,
    'flags', e.flags,
    'invoiceNumber', case when with_amounts then (select i.number from public.invoice_lines l join public.invoices i on i.id = l.invoice_id where l.time_entry_id = e.id) end,
    'rateCents', case when with_amounts then (select a.rate_cents from public.time_entry_amounts a where a.entry_id = e.id) end,
    'createdAt', e.created_at, 'updatedAt', e.updated_at
  ))
$$;

-- What an invoice is shown as (invoiceStatus() in shared/billing.ts).
create function public.billing_invoice_status_(p_invoice uuid, today date)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when i.status = 'void' then 'void'
    when i.status = 'draft' then 'draft'
    when o.status = 'cancelled' then 'draft'
    -- Payments win over a failed send: paid in full is Paid, some paid is Part paid.
    when t.total > 0 and t.paid >= t.total then 'paid'
    when o.status = 'failed' and t.paid > 0 then 'part_paid'
    -- A send that failed or was cut off may still have reached the family: never a draft again.
    -- Nor Overdue: it may never have reached them.
    when o.status = 'failed' then 'failed'
    when o.status is null or o.status in ('queued', 'sending') then 'sending'
    when i.due_on is not null and i.due_on < today and t.total - t.paid > 0 then 'overdue'
    when t.paid > 0 then 'part_paid'
    else 'sent'
  end
  from public.invoices i
  left join public.outbox o on o.id = i.outbox_id
  cross join lateral (
    select (select coalesce(sum(l.cents), 0) from public.invoice_lines l where l.invoice_id = i.id) total,
           (select coalesce(sum(p.cents), 0) from public.payments p where p.invoice_id = i.id) paid
  ) t
  where i.id = p_invoice
$$;

-- One invoice as the contract's Invoice: its lines, payments and shown status.
create function public.billing_invoice_json_(p_invoice uuid, today date)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', i.id, 'number', i.number, 'studentId', i.student_id, 'planId', i.plan_id, 'payerParentId', i.payer_parent_id,
    'payerName', i.payer_name, 'about', i.about, 'dueKey', i.due_key, 'issuedOn', i.issued_on, 'dueOn', i.due_on,
    'status', public.billing_invoice_status_(i.id, today),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'label', l.label, 'detail', l.detail, 'cents', l.cents, 'entryId', l.time_entry_id) order by l.sort, l.created_at)
                       from public.invoice_lines l where l.invoice_id = i.id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'cents', p.cents, 'paidOn', p.paid_on, 'method', p.method) order by p.paid_on, p.created_at)
                          from public.payments p where p.invoice_id = i.id), '[]'::jsonb),
    'outboxId', i.outbox_id,
    'linkRevoked', case when exists (select 1 from public.invoice_links k where k.invoice_id = i.id)
                        then not exists (select 1 from public.invoice_links k where k.invoice_id = i.id and k.revoked_at is null and k.expires_at > now()) end,
    'createdAt', i.created_at, 'updatedAt', i.updated_at
  ))
  from public.invoices i where i.id = p_invoice
$$;

-- Makes the to_confirm entry of one meeting, if it has none: its student, its
-- counselor (who made it; else the firm's earliest owner), the "Meeting"
-- service, its booked minutes, day and time, its title as the note, and the
-- late_notes flag when notes were saved more than 10 minutes after the booked
-- end. Answers 1 when it made one. Two sessions at once make one (the unique
-- index and on conflict do nothing).
create function public.billing_meeting_entry_(p_meeting uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  m public.meetings;
  service public.billing_services;
  who uuid;
  starts timestamptz;
  flags jsonb := '[]'::jsonb;
  made integer;
begin
  select * into m from public.meetings x where x.id = p_meeting;
  if m.id is null or m.time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    return 0;
  end if;
  perform public.billing_ensure_(m.firm_id);
  select * into service from public.billing_services s where s.firm_id = m.firm_id and s.key = 'meeting';
  select c.counselor_id into who from public.meeting_counselors c where c.meeting_id = m.id;
  if who is null then
    select fm.user_id into who from public.firm_members fm where fm.firm_id = m.firm_id and fm.role = 'owner' order by fm.created_at, fm.id limit 1;
  end if;
  if who is null then
    return 0;
  end if;
  starts := (m.date + m.time::time) at time zone (select f.time_zone from public.firms f where f.id = m.firm_id);
  if m.status = 'completed' and nullif(btrim(coalesce(m.transcript, '')), '') is not null
     and m.updated_at > starts + make_interval(mins => m.duration_min + 10) then
    flags := jsonb_build_array(jsonb_build_object('kind', 'late_notes', 'bookedMin', m.duration_min,
      'afterStartMin', floor(extract(epoch from (m.updated_at - starts)) / 60)::integer));
  end if;
  insert into public.time_entries (firm_id, student_id, counselor_id, service_id, date, start_time, minutes, note, source, meeting_id, state, billable, flags)
  values (m.firm_id, m.student_id, who, service.id, m.date, m.time, least(m.duration_min, 1440), left(m.title, 300), 'meeting', m.id, 'to_confirm', service.billable, flags)
  on conflict (meeting_id) where meeting_id is not null do nothing;
  get diagnostics made = row_count;
  return made;
end
$$;

-- ── Triggers on meetings ────────────────────────────────────────────────────
-- The meetings table itself is not changed. Neither trigger can make a
-- meeting's save or delete fail: any error inside is swallowed.

-- Records who made a meeting: the signed-in member of its firm.
create function public.meeting_counselor_written_()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    if (select auth.uid()) is not null and public.is_firm_member(new.firm_id) then
      insert into public.meeting_counselors (meeting_id, firm_id, counselor_id)
      values (new.id, new.firm_id, (select auth.uid()))
      on conflict (meeting_id) do nothing;
    end if;
  exception when others then
    null;
  end;
  return null;
end
$$;

create trigger meeting_counselor_written after insert on public.meetings
  for each row execute function public.meeting_counselor_written_();

-- A deleted meeting: its to_confirm entry goes; a confirmed or invoiced one
-- stays, flagged "cancelled". A skipped one stays as it is.
create function public.meeting_entry_follows_delete_()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    delete from public.time_entries e where e.meeting_id = old.id and e.state = 'to_confirm';
    update public.time_entries e
       set flags = e.flags || '[{"kind": "meeting_changed", "what": "cancelled"}]'::jsonb
     where e.meeting_id = old.id and e.state in ('confirmed', 'invoiced')
       and not e.flags @> '[{"kind": "meeting_changed", "what": "cancelled"}]'::jsonb;
  exception when others then
    null;
  end;
  return old;
end
$$;

create trigger meeting_entry_follows_delete before delete on public.meetings
  for each row execute function public.meeting_entry_follows_delete_();

-- ── Hours ───────────────────────────────────────────────────────────────────

-- Makes a to_confirm entry for every meeting of the caller's firm whose end
-- has passed and that has none (while "from meetings" is on), from 14 days
-- before the firm's billing began (the day its settings row was made, where
-- the firm is) onward, so older meetings are never swept in. It keeps the
-- entries already made in step with their meetings. Any member; answers how
-- many entries it made. Safe to call any number of times, from two sessions at once.
create function public.sync_meeting_entries()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  firm uuid;
  tz text;
  made integer := 0;
  m record;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  select fm.firm_id into firm from public.firm_members fm where fm.user_id = caller;
  if firm is null then
    raise exception 'You are not a member of a firm.' using errcode = '42501';
  end if;
  perform public.billing_ensure_(firm);
  select f.time_zone into tz from public.firms f where f.id = firm;

  if (select b.from_meetings from public.billing_settings b where b.firm_id = firm) then
    for m in
      select x.id from public.meetings x
      where x.firm_id = firm
        and x.time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        and (x.date + x.time::time) + make_interval(mins => x.duration_min) <= (now() at time zone tz)
        and x.date >= ((select b.created_at from public.billing_settings b where b.firm_id = firm) at time zone tz)::date - 14
        and not exists (select 1 from public.time_entries e where e.meeting_id = x.id)
    loop
      made := made + public.billing_meeting_entry_(m.id);
    end loop;
  end if;

  -- A to_confirm entry follows its meeting's day and time.
  update public.time_entries e set date = x.date, start_time = x.time
    from public.meetings x
   where e.meeting_id = x.id and e.firm_id = firm and e.state = 'to_confirm'
     and (e.date <> x.date or e.start_time is distinct from x.time);
  -- A confirmed or invoiced one is flagged, once, when its meeting moved.
  update public.time_entries e set flags = e.flags || '[{"kind": "meeting_changed", "what": "moved"}]'::jsonb
    from public.meetings x
   where e.meeting_id = x.id and e.firm_id = firm and e.state in ('confirmed', 'invoiced')
     and (e.date <> x.date or e.start_time is distinct from x.time)
     and not e.flags @> '[{"kind": "meeting_changed", "what": "moved"}]'::jsonb;

  return made;
end
$$;

-- Suggestions from the caller's own Google Calendar (server/billingCalendar.ts
-- calls it with the caller's token): [{eventId, studentId, parent, date,
-- startTime, minutes}] become to_confirm entries of the caller, source
-- 'calendar', the "family" service when `parent` is true and "meeting"
-- otherwise, with an empty note. One entry per event per counselor (the unique
-- index): a repeat makes nothing, and one the counselor skipped stays skipped.
-- An event that is a meeting's own Google event is never suggested. Every
-- event is checked before any is made: a student of the caller's firm, a day
-- in the last 14 of the firm's calendar, 5 to 1440 minutes, at most 200.
-- While the firm's "Suggest from Google Calendar" is off it makes nothing.
-- Any member; answers how many entries it made.
create function public.suggest_calendar_entries(p_events jsonb)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  firm uuid;
  today date;
  item jsonb;
  day date;
  service public.billing_services;
  made integer := 0;
  one integer;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  select fm.firm_id into firm from public.firm_members fm where fm.user_id = caller;
  if firm is null then
    raise exception 'You are not a member of a firm.' using errcode = '42501';
  end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 200 then
    raise exception 'The events are missing.' using errcode = '22023';
  end if;
  perform public.billing_ensure_(firm);
  if not (select b.from_calendar from public.billing_settings b where b.firm_id = firm) then
    return 0;
  end if;
  today := public.billing_today_(firm);

  for item in select value from jsonb_array_elements(p_events) loop
    if jsonb_typeof(item) is distinct from 'object'
       or jsonb_typeof(item -> 'eventId') is distinct from 'string' or (item ->> 'eventId') !~ '^[A-Za-z0-9_-]{1,200}$'
       or jsonb_typeof(item -> 'studentId') is distinct from 'string' or (item ->> 'studentId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or jsonb_typeof(item -> 'parent') is distinct from 'boolean'
       or jsonb_typeof(item -> 'date') is distinct from 'string' or (item ->> 'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       or jsonb_typeof(item -> 'startTime') is distinct from 'string' or (item ->> 'startTime') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
       or jsonb_typeof(item -> 'minutes') is distinct from 'number' or (item ->> 'minutes') !~ '^[0-9]{1,4}$'
       or (item ->> 'minutes')::integer not between 5 and 1440 then
      raise exception 'An event is not one this can suggest.' using errcode = '22023';
    end if;
    begin
      day := to_date(item ->> 'date', 'YYYY-MM-DD');
    exception when others then
      raise exception 'An event is not one this can suggest.' using errcode = '22023';
    end;
    if to_char(day, 'YYYY-MM-DD') <> item ->> 'date' or day > today or day < today - 14 then
      raise exception 'An event is not one this can suggest.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.students s where s.id = (item ->> 'studentId')::uuid and s.firm_id = firm) then
      raise exception 'That student is not in your firm.' using errcode = '42501';
    end if;
  end loop;

  for item in select value from jsonb_array_elements(p_events) loop
    -- A Platinum meeting's own event: its hours come from the meeting.
    continue when exists (select 1 from public.meetings x where x.firm_id = firm and x.google_event_id = item ->> 'eventId');
    select * into service from public.billing_services s
     where s.firm_id = firm and s.key = case when (item ->> 'parent')::boolean then 'family' else 'meeting' end;
    insert into public.time_entries (firm_id, student_id, counselor_id, service_id, date, start_time, minutes, note, source, calendar_event_id, state, billable)
    values (firm, (item ->> 'studentId')::uuid, caller, service.id, (item ->> 'date')::date, item ->> 'startTime', (item ->> 'minutes')::integer, '', 'calendar', item ->> 'eventId', 'to_confirm', service.billable)
    on conflict (counselor_id, calendar_event_id) where calendar_event_id is not null do nothing;
    get diagnostics one = row_count;
    made := made + one;
  end loop;
  return made;
end
$$;

-- Confirms entries: [{id, minutes}]. Each must be to_confirm in the caller's
-- firm; a counselor confirms only their own, an owner anyone's. The rate is
-- frozen. One already confirmed (or invoiced) is left as it is. One whose day
-- has not come (a meeting moved later) is left out, neither confirmed nor
-- answered; when it is the only entry asked for, it is refused as log_time
-- refuses one. Answers the entries.
create function public.confirm_time_entries(p_entries jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  item jsonb;
  entry_id uuid;
  new_minutes integer;
  e public.time_entries;
  answer jsonb := '[]'::jsonb;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  if p_entries is null or jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) > 500 then
    raise exception 'The entries are missing.' using errcode = '22023';
  end if;
  for item in select value from jsonb_array_elements(p_entries) loop
    begin
      entry_id := (item ->> 'id')::uuid;
      new_minutes := (item ->> 'minutes')::integer;
    exception when others then
      raise exception 'An entry is not one this can confirm.' using errcode = '22023';
    end;
    select * into e from public.time_entries x where x.id = entry_id for update;
    if e.id is null or not public.is_firm_member(e.firm_id) then
      raise exception 'That entry is not in your firm.' using errcode = '42501';
    end if;
    if e.counselor_id <> caller and not public.is_firm_owner(e.firm_id) then
      raise exception 'Only the counselor it belongs to, or an owner, can confirm this entry.' using errcode = '42501';
    end if;
    if e.state = 'skipped' then
      raise exception 'That entry was skipped.' using errcode = '22023';
    end if;
    if e.state = 'to_confirm' and e.date > public.billing_today_(e.firm_id) then
      if jsonb_array_length(p_entries) = 1 then
        raise exception 'Time can’t be logged for a day that hasn’t come yet.' using errcode = '22023';
      end if;
      continue;
    end if;
    if e.state = 'to_confirm' then
      new_minutes := coalesce(new_minutes, e.minutes);
      if new_minutes < 5 or new_minutes > 1440 then
        raise exception 'An entry is between 5 minutes and 24 hours.' using errcode = '22023';
      end if;
      update public.time_entries x set minutes = new_minutes, state = 'confirmed' where x.id = e.id returning * into e;
      perform public.billing_freeze_rate_(e.id);
    end if;
    answer := answer || jsonb_build_array(public.billing_entry_json_(e, public.billing_amounts_(e.firm_id)));
  end loop;
  return answer;
end
$$;

-- "Log a meeting": makes the meeting's entry if it is not there yet (on its
-- day or after it, whatever the hour) and confirms it at the length shown.
-- A meeting whose day has not come is refused as log_time refuses one. While
-- the firm's "Meetings become hours" is off it makes nothing and answers null,
-- without an error; an entry made before the switch was turned off is still
-- confirmed. Any member of the meeting's firm may call it, but only the
-- entry's own counselor or an owner confirms: for anyone else the entry is
-- made and left to_confirm, and answered without an error, so the meeting's
-- save is not disturbed. An entry already confirmed, invoiced or skipped is
-- left alone.
create function public.confirm_meeting_entry(p_meeting uuid, p_minutes integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  firm uuid;
  on_day date;
  meetings_on boolean;
  e public.time_entries;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  select x.firm_id, x.date into firm, on_day from public.meetings x where x.id = p_meeting;
  if firm is null or not public.is_firm_member(firm) then
    raise exception 'That meeting is not in your firm.' using errcode = '42501';
  end if;
  if p_minutes is null or p_minutes < 5 or p_minutes > 1440 then
    raise exception 'An entry is between 5 minutes and 24 hours.' using errcode = '22023';
  end if;
  if on_day > public.billing_today_(firm) then
    raise exception 'Time can’t be logged for a day that hasn’t come yet.' using errcode = '22023';
  end if;
  perform public.billing_ensure_(firm);
  select b.from_meetings into meetings_on from public.billing_settings b where b.firm_id = firm;
  if meetings_on then
    perform public.billing_meeting_entry_(p_meeting);
  end if;
  select * into e from public.time_entries x where x.meeting_id = p_meeting for update;
  if e.id is null then
    -- "Meetings become hours" is off and the meeting has no entry from before: nothing is made.
    if not meetings_on then
      return null;
    end if;
    raise exception 'That meeting has no time to log.' using errcode = '22023';
  end if;
  if e.state = 'to_confirm' and (e.counselor_id = caller or public.is_firm_owner(firm)) then
    update public.time_entries x set minutes = p_minutes, state = 'confirmed' where x.id = e.id returning * into e;
    perform public.billing_freeze_rate_(e.id);
  end if;
  return public.billing_entry_json_(e, public.billing_amounts_(firm));
end
$$;

-- "Skip": a to_confirm entry is kept as skipped, never shown again and never
-- billed. A counselor only their own, an owner anyone's.
create function public.skip_time_entry(p_entry uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  e public.time_entries;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  select * into e from public.time_entries x where x.id = p_entry for update;
  if e.id is null or not public.is_firm_member(e.firm_id) then
    raise exception 'That entry is not in your firm.' using errcode = '42501';
  end if;
  if e.counselor_id <> caller and not public.is_firm_owner(e.firm_id) then
    raise exception 'Only the counselor it belongs to, or an owner, can skip this entry.' using errcode = '42501';
  end if;
  if e.state = 'to_confirm' then
    update public.time_entries x set state = 'skipped' where x.id = e.id returning * into e;
  elsif e.state <> 'skipped' then
    raise exception 'Only an entry waiting to be confirmed can be skipped.' using errcode = '22023';
  end if;
  return public.billing_entry_json_(e, public.billing_amounts_(e.firm_id));
end
$$;

-- "Log time": {id?, studentId, serviceId, date, minutes, note} saves a
-- confirmed entry of the caller, with its rate frozen. Any member, for a
-- student of their firm, a service that is not archived, and a day that has
-- come. Safe to repeat: with the same id, the entry already saved is answered
-- (to its counselor or an owner) and nothing is added.
create function public.log_time(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  firm uuid;
  student uuid;
  svc public.billing_services;
  on_day date;
  length_min integer;
  note_text text;
  given uuid;
  e public.time_entries;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' or (p ? 'id' and coalesce(p ->> 'id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    raise exception 'The entry is missing.' using errcode = '22023';
  end if;
  given := (p ->> 'id')::uuid;
  -- A repeat of an entry already saved (a double press, a retry) answers it.
  if given is not null then
    select * into e from public.time_entries x where x.id = given;
    if e.id is not null then
      if not public.is_firm_member(e.firm_id) or (e.counselor_id <> caller and not public.is_firm_owner(e.firm_id)) then
        raise exception 'That entry is not yours.' using errcode = '42501';
      end if;
      return public.billing_entry_json_(e, public.billing_amounts_(e.firm_id));
    end if;
  end if;
  begin
    student := (p ->> 'studentId')::uuid;
    svc.id := (p ->> 'serviceId')::uuid;
    on_day := (p ->> 'date')::date;
    length_min := (p ->> 'minutes')::integer;
  exception when others then
    raise exception 'The entry needs a student, a service, a day and a length.' using errcode = '22023';
  end;
  select s.firm_id into firm from public.students s where s.id = student;
  if firm is null or not public.is_firm_member(firm) then
    raise exception 'That student is not in your firm.' using errcode = '42501';
  end if;
  select * into svc from public.billing_services s where s.id = svc.id and s.firm_id = firm;
  if svc.firm_id is null or svc.archived then
    raise exception 'Choose a service the firm still offers.' using errcode = '22023';
  end if;
  if on_day is null or length_min is null or length_min < 5 or length_min > 1440 then
    raise exception 'An entry is between 5 minutes and 24 hours, on a day.' using errcode = '22023';
  end if;
  if on_day > public.billing_today_(firm) then
    raise exception 'Time can’t be logged for a day that hasn’t come yet.' using errcode = '22023';
  end if;
  note_text := coalesce(p ->> 'note', '');
  if char_length(note_text) > 300 then
    raise exception 'A note is at most 300 characters.' using errcode = '22023';
  end if;
  insert into public.time_entries (id, firm_id, student_id, counselor_id, service_id, date, minutes, note, source, state, billable)
  values (coalesce(given, gen_random_uuid()), firm, student, caller, svc.id, on_day, length_min, note_text, 'manual', 'confirmed', svc.billable)
  on conflict (id) do nothing
  returning * into e;
  -- The same id saved by another session a moment ago: answer that one.
  if e.id is null then
    select * into e from public.time_entries x where x.id = given;
    if e.firm_id is distinct from firm or e.counselor_id <> caller then
      raise exception 'That entry is not yours.' using errcode = '42501';
    end if;
    return public.billing_entry_json_(e, public.billing_amounts_(firm));
  end if;
  perform public.billing_freeze_rate_(e.id);
  return public.billing_entry_json_(e, public.billing_amounts_(firm));
end
$$;

-- Changes an entry: {serviceId, date, minutes, note} or {delete: true}. A
-- counselor only their own, an owner anyone's; never once invoiced. Refused
-- with PT409 when the entry changed after p_updated_at. A new service copies
-- its billable and, on a confirmed entry, freezes the rate again. Deleting an
-- entry made from a meeting or a calendar event keeps it as skipped, so it is
-- not made again; logged time is deleted. Answers the entry (null once deleted).
create function public.edit_time_entry(p_entry uuid, p_patch jsonb, p_updated_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  e public.time_entries;
  svc public.billing_services;
  on_day date := null;
  length_min integer := null;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_updated_at is null then
    raise exception 'The change is missing.' using errcode = '22023';
  end if;
  select * into e from public.time_entries x where x.id = p_entry for update;
  if e.id is null or not public.is_firm_member(e.firm_id) then
    raise exception 'That entry is not in your firm.' using errcode = '42501';
  end if;
  if e.counselor_id <> caller and not public.is_firm_owner(e.firm_id) then
    raise exception 'Only the counselor it belongs to, or an owner, can change this entry.' using errcode = '42501';
  end if;
  if e.state = 'invoiced' then
    raise exception 'This entry is on an invoice. Void the invoice to change it.' using errcode = '42501';
  end if;
  -- Compared to the millisecond, since a browser's clock keeps no finer time.
  if date_trunc('milliseconds', e.updated_at) > p_updated_at then
    raise exception 'Someone else changed this entry just before you.' using errcode = 'PT409';
  end if;

  if (p_patch ->> 'delete')::boolean is true then
    if e.source = 'manual' then
      delete from public.time_entries x where x.id = e.id;
      return null;
    end if;
    update public.time_entries x set state = 'skipped' where x.id = e.id returning * into e;
    return public.billing_entry_json_(e, public.billing_amounts_(e.firm_id));
  end if;

  begin
    on_day := (p_patch ->> 'date')::date;
    length_min := (p_patch ->> 'minutes')::integer;
  exception when others then
    raise exception 'That change is not one an entry can take.' using errcode = '22023';
  end;
  if length_min is not null and (length_min < 5 or length_min > 1440) then
    raise exception 'An entry is between 5 minutes and 24 hours.' using errcode = '22023';
  end if;
  if on_day is distinct from e.date and on_day > public.billing_today_(e.firm_id) then
    raise exception 'Time can’t be logged for a day that hasn’t come yet.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_patch ->> 'note', '')) > 300 then
    raise exception 'A note is at most 300 characters.' using errcode = '22023';
  end if;
  if p_patch ? 'serviceId' then
    begin
      select * into svc from public.billing_services s where s.id = (p_patch ->> 'serviceId')::uuid and s.firm_id = e.firm_id;
    exception when others then
      svc := null;
    end;
    if svc.id is null or (svc.archived and svc.id <> e.service_id) then
      raise exception 'Choose a service the firm still offers.' using errcode = '22023';
    end if;
  end if;

  update public.time_entries x set
    service_id = coalesce(svc.id, x.service_id),
    billable = coalesce(svc.billable, x.billable),
    date = coalesce(on_day, x.date),
    minutes = coalesce(length_min, x.minutes),
    note = coalesce(p_patch ->> 'note', x.note)
  where x.id = e.id
  returning * into e;
  if svc.id is not null and e.state = 'confirmed' then
    perform public.billing_freeze_rate_(e.id);
  end if;
  return public.billing_entry_json_(e, public.billing_amounts_(e.firm_id));
end
$$;

-- ── Plans (owner) ───────────────────────────────────────────────────────────

-- Saves a student's plan and its terms in one transaction (Choose a plan,
-- Edit). p is the contract's PlanInput with an optional id: {id?, studentId,
-- kind, name, includedMinutes?, periodStart, expiresOn?, payerParentId?,
-- templateId?, priceCents?, rateCents?, payments?}. With an id, that plan and
-- its terms change, refused with PT409 when the plan changed after
-- p_updated_at (then required). Without one, the student's other plans stop
-- being active and the new plan is the active one. A plan that replaces
-- another, and a plan whose kind changes, get kind_since: the firm's today
-- (never before an earlier plan's kind_since), so the hours before it stay
-- with the plan that was in force. The student, the payer
-- (a parent of that student) and the template must be of the caller's firm.
-- Owner only. Answers the plan's id. The direct owner policies on
-- student_plans and student_plan_terms stay as they are.
create function public.save_student_plan(p jsonb, p_updated_at timestamptz default null)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  firm uuid;
  v_plan uuid;
  student uuid;
  payer uuid;
  template uuid;
  plan_kind text := p ->> 'kind';
  plan_name text := btrim(coalesce(p ->> 'name', ''));
  included integer;
  starts date;
  expires date;
  price integer;
  rate integer;
  pays jsonb := coalesce(p -> 'payments', '[]'::jsonb);
  existing public.student_plans;
  since date;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'The plan is missing.' using errcode = '22023';
  end if;
  begin
    v_plan := case when p ? 'id' and jsonb_typeof(p -> 'id') <> 'null' then (p ->> 'id')::uuid end;
    student := (p ->> 'studentId')::uuid;
    payer := (p ->> 'payerParentId')::uuid;
    template := (p ->> 'templateId')::uuid;
    starts := (p ->> 'periodStart')::date;
    expires := (p ->> 'expiresOn')::date;
    included := (p ->> 'includedMinutes')::integer;
    price := (p ->> 'priceCents')::integer;
    rate := (p ->> 'rateCents')::integer;
  exception when others then
    raise exception 'That plan is not one this can save.' using errcode = '22023';
  end;

  select s.firm_id into firm from public.students s where s.id = student;
  if firm is null or not public.is_firm_owner(firm) then
    raise exception 'Only an owner can choose a student’s plan.' using errcode = '42501';
  end if;
  if plan_kind is null or plan_kind not in ('hourly', 'hours_package', 'fixed', 'retainer') then
    raise exception 'Choose what kind of plan this is.' using errcode = '22023';
  end if;
  if char_length(plan_name) not between 1 and 120 then
    raise exception 'A plan needs a name of up to 120 characters.' using errcode = '22023';
  end if;
  if starts is null then
    raise exception 'A plan needs the day it starts.' using errcode = '22023';
  end if;
  if (included is not null and included < 0) or (price is not null and price not between 0 and 100000000)
     or (rate is not null and rate not between 0 and 100000000) then
    raise exception 'Minutes and amounts are whole numbers, zero or more.' using errcode = '22023';
  end if;
  if not public.billing_plan_payments_ok_(pays) then
    raise exception 'Each payment needs a day and a whole number of cents.' using errcode = '22023';
  end if;
  if payer is not null and not exists (select 1 from public.parents x where x.id = payer and x.student_id = student and x.firm_id = firm) then
    raise exception 'The payer must be a parent of this student.' using errcode = '22023';
  end if;
  if template is not null and not exists (select 1 from public.plan_templates x where x.id = template and x.firm_id = firm) then
    raise exception 'That plan template is not in your firm.' using errcode = '22023';
  end if;

  if v_plan is not null then
    select * into existing from public.student_plans x where x.id = v_plan for update;
    if existing.id is null or existing.firm_id <> firm or existing.student_id <> student then
      raise exception 'That plan is not this student’s.' using errcode = '42501';
    end if;
    if p_updated_at is null then
      raise exception 'The plan’s last change is missing.' using errcode = '22023';
    end if;
    if date_trunc('milliseconds', existing.updated_at) > p_updated_at then
      raise exception 'Someone else changed this plan just before you.' using errcode = 'PT409';
    end if;
    -- A change of kind keeps the days before it with the plan as it was.
    update public.student_plans x set kind = plan_kind, name = plan_name, included_minutes = included, period_start = starts,
      expires_on = expires, payer_parent_id = payer, template_id = template,
      kind_since = case when existing.kind <> plan_kind then greatest(public.billing_today_(firm), existing.kind_since) else existing.kind_since end
    where x.id = v_plan;
  else
    -- A plan that follows another counts from today at the earliest: the days before stay with the earlier plan.
    since := case when exists (select 1 from public.student_plans x where x.student_id = student and x.firm_id = firm)
                  then greatest(public.billing_today_(firm), (select max(x.kind_since) from public.student_plans x where x.student_id = student and x.firm_id = firm)) end;
    update public.student_plans x set active = false where x.student_id = student and x.firm_id = firm and x.active;
    insert into public.student_plans (firm_id, student_id, kind, name, included_minutes, period_start, kind_since, expires_on, payer_parent_id, template_id, active)
    values (firm, student, plan_kind, plan_name, included, starts, since, expires, payer, template, true)
    returning id into v_plan;
  end if;

  insert into public.student_plan_terms (plan_id, firm_id, price_cents, rate_cents, payments)
  values (v_plan, firm, price, rate, pays)
  on conflict (plan_id) do update set price_cents = excluded.price_cents, rate_cents = excluded.rate_cents, payments = excluded.payments;
  return v_plan;
end
$$;

-- ── What a person sees ──────────────────────────────────────────────────────

-- Everything Billing shows, for the person asking, in the contract's
-- BillingOverview shape. Money (rates, frozen rates, prices, invoices) only
-- for an owner, or a counselor while "Counselors see prices" is on; the pay
-- text and the templates only for an owner. Any member.
create function public.billing_overview()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  firm uuid;
  my_role text;
  amounts boolean;
  is_owner boolean;
  today date;
  b public.billing_settings;
  answer jsonb;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  select fm.firm_id, fm.role into firm, my_role from public.firm_members fm where fm.user_id = caller;
  if firm is null then
    raise exception 'You are not a member of a firm.' using errcode = '42501';
  end if;
  perform public.billing_ensure_(firm);
  select * into b from public.billing_settings x where x.firm_id = firm;
  is_owner := my_role = 'owner';
  amounts := is_owner or b.counselors_see_amounts;
  today := public.billing_today_(firm);

  answer := jsonb_build_object(
    'role', my_role,
    'amounts', amounts,
    'today', today,
    'settings', jsonb_build_object(
      'roundStep', b.round_step, 'lowLevel', b.low_level, 'whenOut', b.when_out, 'termsDays', b.terms_days,
      'payText', case when is_owner then b.pay_text end,
      'counselorsSeeAmounts', b.counselors_see_amounts, 'parentsSeeHours', b.parents_see_hours, 'studentsSeeHours', b.students_see_hours,
      'fromMeetings', b.from_meetings, 'fromCalendar', b.from_calendar,
      'idleMinutes', b.idle_minutes, 'sessionHours', b.session_hours, 'warnBeforeSignOut', b.warn_before_sign_out,
      'updatedAt', b.updated_at),
    'services', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'billable', s.billable, 'order', s.sort, 'archived', s.archived, 'key', s.key) order by s.sort, s.name)
                          from public.billing_services s where s.firm_id = firm), '[]'::jsonb),
    'entries', coalesce((select jsonb_agg(public.billing_entry_json_(e, amounts) order by e.date desc, e.start_time desc nulls last, e.created_at desc)
                         from public.time_entries e where e.firm_id = firm and e.state <> 'skipped'), '[]'::jsonb),
    'plans', coalesce((select jsonb_agg(jsonb_build_object(
                         'id', p.id, 'studentId', p.student_id, 'kind', p.kind, 'name', p.name, 'includedMinutes', p.included_minutes,
                         'periodStart', p.period_start, 'kindSince', p.kind_since, 'expiresOn', p.expires_on, 'payerParentId', p.payer_parent_id, 'active', p.active,
                         'updatedAt', p.updated_at,
                         'priceCents', case when amounts then t.price_cents end,
                         'rateCents', case when amounts then t.rate_cents end,
                         'payments', case when amounts then t.payments end) order by p.active desc, p.period_start desc)
                       from public.student_plans p left join public.student_plan_terms t on t.plan_id = p.id
                       where p.firm_id = firm), '[]'::jsonb)
  );

  if amounts then
    answer := answer || jsonb_build_object(
      'rates', jsonb_build_object(
        'byCounselor', coalesce((select jsonb_object_agg(r.counselor_id::text, r.rate_cents) from public.billing_rates r where r.firm_id = firm and r.counselor_id is not null), '{}'::jsonb),
        'byService', coalesce((select jsonb_object_agg(r.service_id::text, r.rate_cents) from public.billing_rates r where r.firm_id = firm and r.service_id is not null), '{}'::jsonb)),
      'invoices', coalesce((select jsonb_agg(public.billing_invoice_json_(i.id, today) order by i.created_at desc)
                            from public.invoices i where i.firm_id = firm), '[]'::jsonb));
  end if;
  if is_owner then
    answer := answer || jsonb_build_object(
      'templates', coalesce((select jsonb_agg(jsonb_build_object(
                               'id', t.id, 'name', t.name, 'kind', t.kind, 'priceCents', t.price_cents, 'includedMinutes', t.included_minutes,
                               'rateCents', t.rate_cents, 'payments', t.payments, 'archived', t.archived, 'order', t.sort, 'updatedAt', t.updated_at)
                               order by t.sort, t.name)
                             from public.plan_templates t where t.firm_id = firm), '[]'::jsonb));
  end if;
  return jsonb_strip_nulls(answer);
end
$$;

-- ── Invoices (owner) ────────────────────────────────────────────────────────

-- Drafts the invoice for one thing due on a plan (dueFor() in
-- shared/billing.ts): hours:<last month>, package, payment:<n>,
-- retainer:<this month>, extra:<last month>. Each entry line locks its entry.
-- Hours count only from greatest(period_start, kind_since).
-- Refused for a plan that is not active, when a live invoice of the plan
-- already has that key, or when nothing is due for it. Owner only. Answers
-- the new invoice's id.
create function public.draft_invoice(p_plan uuid, p_key text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  p public.student_plans;
  t public.student_plan_terms;
  b public.billing_settings;
  today date;
  through date;
  last_month text;
  this_month text;
  lines jsonb := '[]'::jsonb;
  about_text text;
  due date;
  e record;
  extra integer;
  rate integer;
  n integer;
  pay jsonb;
  pay_count integer;
  pay_due date;
  months integer;
  new_invoice uuid;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  -- The plan's row lock makes two drafts of the same plan take turns.
  select * into p from public.student_plans x where x.id = p_plan for update;
  if p.id is null or not public.is_firm_owner(p.firm_id) then
    raise exception 'Only an owner can draft an invoice.' using errcode = '42501';
  end if;
  if not p.active then
    raise exception 'Only a student’s active plan is invoiced.' using errcode = '22023';
  end if;
  if p_key is null or exists (
    select 1 from public.invoices i where i.plan_id = p.id and i.due_key = p_key and i.status <> 'void'
  ) then
    raise exception 'That is already on an invoice.' using errcode = '22023';
  end if;
  perform public.billing_ensure_(p.firm_id);
  select * into b from public.billing_settings x where x.firm_id = p.firm_id;
  select * into t from public.student_plan_terms x where x.plan_id = p.id;
  today := public.billing_today_(p.firm_id);
  through := (date_trunc('month', today) - interval '1 day')::date;
  last_month := to_char(through, 'FMMonth');
  this_month := to_char(today, 'FMMonth');
  due := today + b.terms_days;

  if p_key = 'hours:' || to_char(through, 'YYYY-MM') and p.kind = 'hourly' then
    for e in
      select x.id, x.date, x.minutes, s.name service from public.time_entries x join public.billing_services s on s.id = x.service_id
      where x.firm_id = p.firm_id and x.student_id = p.student_id and x.state = 'confirmed' and x.billable
        and x.date >= greatest(p.period_start, p.kind_since) and x.date <= through
      order by x.date, coalesce(x.start_time, '99:99') collate "C", x.created_at, x.id::text collate "C"
      for update of x
    loop
      rate := public.billing_line_rate_(e.id);
      lines := lines || jsonb_build_array(jsonb_build_object(
        'label', e.service || ', ' || public.billing_short_day_(e.date),
        'detail', public.billing_hours_(e.minutes) || ' at ' || public.billing_money_(rate),
        'cents', round(rate::numeric * e.minutes / 60)::integer,
        'entryId', e.id));
    end loop;
    select count(distinct to_char(x.date, 'YYYY-MM')), min(to_char(x.date, 'FMMonth'))
      into months, about_text
      from public.time_entries x
     where x.id in (select (l ->> 'entryId')::uuid from jsonb_array_elements(lines) l);
    about_text := case when months = 1 then about_text || ' hours' else 'Hours through ' || last_month end;

  elsif p_key = 'package' and p.kind = 'hours_package' and t.price_cents is not null then
    lines := jsonb_build_array(jsonb_build_object('label', p.name, 'cents', t.price_cents));
    about_text := p.name;

  elsif p_key = 'extra:' || to_char(through, 'YYYY-MM') and p.kind in ('hours_package', 'retainer') and b.when_out = 'bill' then
    for e in
      select x.id, x.date, s.name service from public.time_entries x join public.billing_services s on s.id = x.service_id
      where x.firm_id = p.firm_id and x.student_id = p.student_id and x.state = 'confirmed' and x.billable
        and x.date >= greatest(p.period_start, p.kind_since) and x.date <= through
      order by x.date, coalesce(x.start_time, '99:99') collate "C", x.created_at, x.id::text collate "C"
      for update of x
    loop
      extra := public.billing_extra_minutes_(e.id, p.id);
      continue when extra <= 0;
      rate := public.billing_line_rate_(e.id);
      lines := lines || jsonb_build_array(jsonb_build_object(
        'label', e.service || ', ' || public.billing_short_day_(e.date),
        'detail', public.billing_hours_(extra) || ' extra at ' || public.billing_money_(rate),
        'cents', round(rate::numeric * extra / 60)::integer,
        'entryId', e.id));
    end loop;
    about_text := 'Extra hours, ' || last_month;

  elsif p_key ~ '^payment:[1-9][0-9]{0,3}$' and p.kind = 'fixed' and t.plan_id is not null then
    n := substr(p_key, 9)::integer;
    pay_count := jsonb_array_length(t.payments);
    pay := t.payments -> (n - 1);
    begin
      pay_due := (pay ->> 'due')::date;
    exception when others then
      pay_due := null;
    end;
    if pay is not null and pay_due is not null and pay_due <= today + 14 then
      lines := jsonb_build_array(jsonb_build_object('label', p.name, 'detail', 'Payment ' || n || ' of ' || pay_count, 'cents', (pay ->> 'cents')::integer));
      about_text := 'Payment ' || n || ' of ' || pay_count;
      due := greatest(due, pay_due);
    end if;

  elsif p_key = 'retainer:' || to_char(today, 'YYYY-MM') and p.kind = 'retainer' and t.price_cents is not null
        and greatest(p.period_start, p.kind_since) <= (date_trunc('month', today) + interval '1 month - 1 day')::date then
    lines := jsonb_build_array(jsonb_build_object(
      'label', p.name || ', ' || this_month,
      'detail', case when p.included_minutes is null then null
                     when p.included_minutes = 60 then '1 hour included'
                     else (p.included_minutes::float8 / 60)::text || ' hours included' end,
      'cents', t.price_cents));
    about_text := this_month || ' retainer';
  end if;

  if jsonb_array_length(lines) = 0 or (select sum((l ->> 'cents')::integer) from jsonb_array_elements(lines) l) <= 0 then
    raise exception 'Nothing is due for that.' using errcode = '22023';
  end if;

  insert into public.invoices (firm_id, student_id, plan_id, payer_parent_id, payer_name, about, due_key, due_on, status)
  values (p.firm_id, p.student_id, p.id, p.payer_parent_id,
          coalesce((select left(x.name, 200) from public.parents x where x.id = p.payer_parent_id), ''),
          left(about_text, 120), p_key, due, 'draft')
  returning id into new_invoice;

  insert into public.invoice_lines (firm_id, invoice_id, sort, label, detail, cents, time_entry_id)
  select p.firm_id, new_invoice, (l.n - 1)::integer, left(l.v ->> 'label', 160), left(l.v ->> 'detail', 160), (l.v ->> 'cents')::integer, (l.v ->> 'entryId')::uuid
  from jsonb_array_elements(lines) with ordinality l (v, n);

  update public.time_entries x set state = 'invoiced'
   where x.id in (select (l ->> 'entryId')::uuid from jsonb_array_elements(lines) l where l ? 'entryId');

  return new_invoice;
end
$$;

-- Whether an invoice may be changed as a draft: a draft, or an approved one
-- whose message was undone (it is shown as a draft again, with its number).
-- Never null: a missing invoice, or an approved one whose message is gone, is no draft.
create function public.billing_is_draft_(p_invoice uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select i.status = 'draft' or (i.status = 'approved' and coalesce(o.status, '') = 'cancelled')
    from public.invoices i left join public.outbox o on o.id = i.outbox_id
    where i.id = p_invoice
  ), false)
$$;

-- Saves an edited draft: its lines ([{label, detail?, cents, entryId?}]) and
-- its due date. An entry line that was dropped gives its entry back
-- (confirmed again); an entryId may only be one this draft already held.
-- The total must be above $0. Owner only; refused with PT409 when the invoice changed after p_updated_at,
-- and for an invoice that has a payment on it. Answers the invoice.
create function public.save_invoice_draft(p_invoice uuid, p_lines jsonb, p_due_on date, p_updated_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  inv public.invoices;
  held uuid[];
  kept uuid[];
  item jsonb;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  select * into inv from public.invoices x where x.id = p_invoice for update;
  if inv.id is null or not public.is_firm_owner(inv.firm_id) then
    raise exception 'Only an owner can change an invoice.' using errcode = '42501';
  end if;
  if not public.billing_is_draft_(inv.id) then
    raise exception 'Only a draft can be changed. Void a sent invoice and draft it again.' using errcode = '42501';
  end if;
  if exists (select 1 from public.payments x where x.invoice_id = inv.id) then
    raise exception 'An invoice with a payment on it can’t be changed.' using errcode = '42501';
  end if;
  if p_updated_at is null or p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 200 then
    raise exception 'The lines are missing.' using errcode = '22023';
  end if;
  if date_trunc('milliseconds', inv.updated_at) > p_updated_at then
    raise exception 'Someone else changed this invoice just before you.' using errcode = 'PT409';
  end if;

  for item in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(item) <> 'object'
       or char_length(btrim(coalesce(item ->> 'label', ''))) not between 1 and 160
       or char_length(coalesce(item ->> 'detail', '')) > 160
       or coalesce(item ->> 'cents', '') !~ '^[0-9]{1,9}$' or (item ->> 'cents')::bigint > 100000000
       or (item ? 'entryId' and coalesce(item ->> 'entryId', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
      raise exception 'Each line needs a label and an amount.' using errcode = '22023';
    end if;
  end loop;
  if coalesce((select sum((l ->> 'cents')::bigint) from jsonb_array_elements(p_lines) l), 0) <= 0 then
    raise exception 'An invoice needs a total above $0.' using errcode = '22023';
  end if;

  select coalesce(array_agg(l.time_entry_id), '{}') into held from public.invoice_lines l where l.invoice_id = inv.id and l.time_entry_id is not null;
  select coalesce(array_agg((l ->> 'entryId')::uuid), '{}') into kept from jsonb_array_elements(p_lines) l where l ? 'entryId';
  if not kept <@ held then
    raise exception 'A line can only bill an entry this draft already holds.' using errcode = '22023';
  end if;
  if cardinality(kept) <> (select count(distinct k) from unnest(kept) k) then
    raise exception 'An entry is billed on one line only.' using errcode = '22023';
  end if;

  delete from public.invoice_lines l where l.invoice_id = inv.id;
  update public.time_entries x set state = 'confirmed' where x.id = any (held) and not x.id = any (kept) and x.state = 'invoiced';
  insert into public.invoice_lines (firm_id, invoice_id, sort, label, detail, cents, time_entry_id)
  select inv.firm_id, inv.id, (l.n - 1)::integer, btrim(l.v ->> 'label'), nullif(l.v ->> 'detail', ''), (l.v ->> 'cents')::integer, (l.v ->> 'entryId')::uuid
  from jsonb_array_elements(p_lines) with ordinality l (v, n);
  -- Also moves updated_at, so the next save expects this one.
  update public.invoices x set due_on = coalesce(p_due_on, x.due_on) where x.id = inv.id;

  return public.billing_invoice_json_(inv.id, public.billing_today_(inv.firm_id));
end
$$;

-- Deletes a draft and gives its entries back. Owner only; never one with a
-- payment on it (the payment would go with it). A draft that was
-- given a number keeps the counter where it is: numbers are never reused.
create function public.delete_invoice_draft(p_invoice uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  inv public.invoices;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  select * into inv from public.invoices x where x.id = p_invoice for update;
  if inv.id is null or not public.is_firm_owner(inv.firm_id) then
    raise exception 'Only an owner can delete an invoice.' using errcode = '42501';
  end if;
  if not public.billing_is_draft_(inv.id) then
    raise exception 'Only a draft can be deleted. Void a sent invoice instead.' using errcode = '42501';
  end if;
  if exists (select 1 from public.payments x where x.invoice_id = inv.id) then
    raise exception 'An invoice with a payment on it can’t be deleted.' using errcode = '42501';
  end if;
  update public.time_entries x set state = 'confirmed'
   where x.state = 'invoiced' and x.id in (select l.time_entry_id from public.invoice_lines l where l.invoice_id = inv.id);
  delete from public.invoices x where x.id = inv.id;
  return true;
end
$$;

-- "Approve and send": gives the draft the firm's next number if it has none
-- (INV-0001 onward, in order, under the settings row's lock), marks it
-- approved and issued today, revokes any earlier link to it, and queues its
-- email to the payer (by email only; a payer with no email address is refused
-- before a number is given) through queue_message(), all in one transaction.
-- "{number}" in the body is replaced by the number. The body carries the
-- placeholder {{invoice_link}}, never a link: the dispatcher makes the
-- parent's link when it sends (invoice_link_for_send). Nothing is sent here:
-- the outbox, its 10 second undo and the dispatcher do that. A total of $0
-- is refused. Owner only; PT409 on a newer row.
create function public.approve_invoice(p_invoice uuid, p_message jsonb, p_updated_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  inv public.invoices;
  counter integer;
  num text;
  payload jsonb;
  queued jsonb;
  message_id uuid;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  select * into inv from public.invoices x where x.id = p_invoice for update;
  if inv.id is null or not public.is_firm_owner(inv.firm_id) then
    raise exception 'Only an owner can approve an invoice.' using errcode = '42501';
  end if;
  if not public.billing_is_draft_(inv.id) then
    raise exception 'This invoice was already approved.' using errcode = '42501';
  end if;
  if p_updated_at is null or date_trunc('milliseconds', inv.updated_at) > p_updated_at then
    raise exception 'Someone else changed this invoice just before you.' using errcode = 'PT409';
  end if;
  if not exists (select 1 from public.invoice_lines l where l.invoice_id = inv.id) then
    raise exception 'An invoice needs at least one line.' using errcode = '22023';
  end if;
  if (select coalesce(sum(l.cents), 0) from public.invoice_lines l where l.invoice_id = inv.id) <= 0 then
    raise exception 'An invoice needs a total above $0.' using errcode = '22023';
  end if;
  if inv.payer_parent_id is null or not exists (select 1 from public.parents x where x.id = inv.payer_parent_id and x.student_id = inv.student_id) then
    raise exception 'Choose who pays on the student’s plan first.' using errcode = '22023';
  end if;
  -- An invoice goes by email only.
  if not exists (select 1 from public.parents x where x.id = inv.payer_parent_id and nullif(btrim(coalesce(x.email, '')), '') is not null) then
    raise exception 'Add an email address for the payer first. An invoice goes by email.' using errcode = '22023';
  end if;
  if p_message is null or jsonb_typeof(p_message) <> 'object' then
    raise exception 'The message is missing.' using errcode = '22023';
  end if;

  num := inv.number;
  if num is null then
    perform public.billing_ensure_(inv.firm_id);
    update public.billing_settings b set invoice_counter = b.invoice_counter + 1 where b.firm_id = inv.firm_id
      returning b.invoice_counter into counter;
    num := 'INV-' || case when counter < 10000 then lpad(counter::text, 4, '0') else counter::text end;
  end if;

  update public.invoices x set
    number = num,
    status = 'approved',
    issued_on = public.billing_today_(inv.firm_id),
    due_on = coalesce(x.due_on, public.billing_today_(inv.firm_id) + (select b.terms_days from public.billing_settings b where b.firm_id = inv.firm_id))
  where x.id = inv.id;

  -- An earlier link dies when the invoice is approved again; the new one is made when it is sent.
  update public.invoice_links k set revoked_at = now() where k.invoice_id = inv.id and k.revoked_at is null;

  payload := (p_message - 'trigger' - 'dedupeKey' - 'taskId') || jsonb_build_object(
    'kind', 'invoice',
    'channel', 'email',
    'studentId', inv.student_id,
    'parentId', inv.payer_parent_id,
    'toKind', 'parent',
    'toName', coalesce(nullif(btrim(p_message ->> 'toName'), ''), inv.payer_name),
    'body', replace(p_message ->> 'body', '{number}', num),
    'bodyEn', replace(p_message ->> 'bodyEn', '{number}', num));
  -- queue_message accepts kind 'invoice' only while this names the invoice.
  perform set_config('platinum.invoice_send', inv.id::text, true);
  queued := public.queue_message(payload, null);
  perform set_config('platinum.invoice_send', '', true);
  message_id := (queued -> 'message' ->> 'id')::uuid;

  update public.invoices x set outbox_id = message_id where x.id = inv.id;
  return jsonb_build_object('number', num, 'outboxId', message_id);
end
$$;

-- Voids an approved invoice (sending, not sent, sent or overdue) with no
-- payment on it. Its entries are given back (confirmed again; each line keeps
-- the entry in released_entry_id), its links are revoked, and its message is
-- cancelled if it is still waiting. A sent invoice is never edited: it is
-- voided and drafted again. One with any payment recorded is never voided, so
-- a reissue cannot bill again what was paid; the check is made under the
-- invoice's row lock, which record_payment takes too, so a payment and a void
-- cannot cross. Owner only.
create function public.void_invoice(p_invoice uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  inv public.invoices;
  shown text;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  select * into inv from public.invoices x where x.id = p_invoice for update;
  if inv.id is null or not public.is_firm_owner(inv.firm_id) then
    raise exception 'Only an owner can void an invoice.' using errcode = '42501';
  end if;
  if exists (select 1 from public.payments x where x.invoice_id = inv.id) then
    raise exception 'An invoice with a payment on it can’t be voided.' using errcode = '22023';
  end if;
  shown := public.billing_invoice_status_(inv.id, public.billing_today_(inv.firm_id));
  if shown not in ('sending', 'failed', 'sent', 'overdue') then
    raise exception 'Only a sent invoice can be voided.' using errcode = '42501';
  end if;

  update public.time_entries x set state = 'confirmed'
   where x.state = 'invoiced' and x.id in (select l.time_entry_id from public.invoice_lines l where l.invoice_id = inv.id);
  update public.invoice_lines l set released_entry_id = l.time_entry_id, time_entry_id = null
   where l.invoice_id = inv.id and l.time_entry_id is not null;
  update public.invoice_links k set revoked_at = now() where k.invoice_id = inv.id and k.revoked_at is null;
  update public.invoices x set status = 'void' where x.id = inv.id;

  -- Its message, if it has not gone yet, is cancelled as cancel_message() would,
  -- with no activity line: every member reads Activity.
  update public.outbox o set status = 'cancelled' where o.id = inv.outbox_id and o.status = 'queued';

  return public.billing_invoice_json_(inv.id, public.billing_today_(inv.firm_id));
end
$$;

-- Records a payment ({id?, cents, paidOn, method}) on a sent invoice (or one
-- whose send failed), never more than is still owed, and not while its email
-- is still on its way. Owner only. Safe to repeat: with the same id, the
-- payment already recorded is answered and nothing is added. Answers the payment.
create function public.record_payment(p_invoice uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  inv public.invoices;
  paid_cents integer;
  paid_day date;
  owed integer;
  shown text;
  given uuid;
  made public.payments;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  select * into inv from public.invoices x where x.id = p_invoice for update;
  if inv.id is null or not public.is_firm_owner(inv.firm_id) then
    raise exception 'Only an owner can record a payment.' using errcode = '42501';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' or (p ? 'id' and coalesce(p ->> 'id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    raise exception 'A payment needs an amount, a day and how it was paid.' using errcode = '22023';
  end if;
  given := (p ->> 'id')::uuid;
  -- A repeat of a payment already recorded (a double press, a retry) answers it.
  if given is not null then
    select * into made from public.payments x where x.id = given;
    if made.id is not null then
      if made.invoice_id <> inv.id then
        raise exception 'That payment belongs to another invoice.' using errcode = '22023';
      end if;
      return jsonb_build_object('id', made.id, 'cents', made.cents, 'paidOn', made.paid_on, 'method', made.method);
    end if;
  end if;
  shown := public.billing_invoice_status_(inv.id, public.billing_today_(inv.firm_id));
  if shown = 'sending' then
    raise exception 'A payment can be recorded once the email has gone.' using errcode = '42501';
  end if;
  if shown in ('draft', 'void') then
    raise exception 'A payment is recorded on a sent invoice.' using errcode = '42501';
  end if;
  begin
    paid_cents := (p ->> 'cents')::integer;
    paid_day := (p ->> 'paidOn')::date;
  exception when others then
    paid_cents := null;
  end;
  if paid_cents is null or paid_cents < 1 or paid_day is null or coalesce(p ->> 'method', '') not in ('zelle', 'check', 'card', 'cash', 'other') then
    raise exception 'A payment needs an amount, a day and how it was paid.' using errcode = '22023';
  end if;
  select (select coalesce(sum(l.cents), 0) from public.invoice_lines l where l.invoice_id = inv.id)
       - (select coalesce(sum(x.cents), 0) from public.payments x where x.invoice_id = inv.id)
    into owed;
  if paid_cents > owed then
    raise exception 'That is more than is owed on this invoice.' using errcode = '22023';
  end if;
  insert into public.payments (id, firm_id, invoice_id, cents, paid_on, method, recorded_by)
  values (coalesce(given, gen_random_uuid()), inv.firm_id, inv.id, paid_cents, paid_day, p ->> 'method', caller)
  returning * into made;
  return jsonb_build_object('id', made.id, 'cents', made.cents, 'paidOn', made.paid_on, 'method', made.method);
end
$$;

-- Turns off the parent's link to an invoice. Owner only. Answers how many links it revoked.
create function public.revoke_invoice_link(p_invoice uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := (select auth.uid());
  firm uuid;
  revoked integer;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  select x.firm_id into firm from public.invoices x where x.id = p_invoice;
  if firm is null or not public.is_firm_owner(firm) then
    raise exception 'Only an owner can turn off an invoice link.' using errcode = '42501';
  end if;
  update public.invoice_links k set revoked_at = now() where k.invoice_id = p_invoice and k.revoked_at is null;
  get diagnostics revoked = row_count;
  return revoked;
end
$$;

-- ── The parent's link (server only) ─────────────────────────────────────────

-- Called by the dispatcher as it sends an invoice's email, with the outbox
-- row it has claimed and the SHA-256 (hex) of the secret it just made. Only
-- for the invoice whose message that row is: approved, the row of kind
-- 'invoice' and being sent. Revokes the invoice's earlier links and keeps the
-- new hash, good for 90 days, in one statement's transaction. The secret itself is never here:
-- it goes only into the text handed to the transport. False, and nothing
-- written, when the row is not that invoice's message being sent.
create function public.invoice_link_for_send(p_outbox_id uuid, p_secret_hash text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  inv public.invoices;
begin
  if p_outbox_id is null or p_secret_hash is null or p_secret_hash !~ '^[0-9a-f]{64}$' then
    return false;
  end if;
  select i.* into inv from public.invoices i
    join public.outbox o on o.id = i.outbox_id and o.firm_id = i.firm_id
   where i.outbox_id = p_outbox_id and i.status = 'approved' and o.kind = 'invoice' and o.status = 'sending'
   for update of i;
  if inv.id is null then
    return false;
  end if;
  update public.invoice_links k set revoked_at = now() where k.invoice_id = inv.id and k.revoked_at is null;
  insert into public.invoice_links (firm_id, invoice_id, secret_hash, expires_at) values (inv.firm_id, inv.id, p_secret_hash, now() + interval '90 days');
  return true;
end
$$;

-- ── The parent's page (server only) ─────────────────────────────────────────

-- What POST /api/invoice answers for the hash of a secret, in the contract's
-- ParentInvoicePage shape, or null when there is no unrevoked, unexpired link
-- with that hash, its invoice is void or still a draft, or its student is
-- archived. Only the server's service
-- role calls it. It carries the firm's name, the student's first name, the
-- counselor's name, the hours of the student's active package or retainer
-- (with `low` as isLow() in shared/billing.ts reads it), the recent hours (only
-- while "Parents see the hours behind an invoice" is on: day, service and
-- minutes, never a note), the invoice's lines, total and what was paid on it
-- (whole cents), and the pay text.
-- Nothing of another family, no rate table.
create function public.invoice_page(p_secret_hash text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  inv public.invoices;
  s public.students;
  b public.billing_settings;
  p public.student_plans;
  today date;
  shown text;
  total integer;
  paid integer;
  who text;
  period_from date;
  period_to date;
  used integer;
  hours_part jsonb;
  recent jsonb;
begin
  if p_secret_hash is null or p_secret_hash !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  select i.* into inv from public.invoice_links k join public.invoices i on i.id = k.invoice_id
   where k.secret_hash = p_secret_hash and k.revoked_at is null and k.expires_at > now() and k.firm_id = i.firm_id;
  if inv.id is null or inv.number is null then
    return null;
  end if;
  today := public.billing_today_(inv.firm_id);
  shown := public.billing_invoice_status_(inv.id, today);
  if shown in ('void', 'draft') then
    return null;
  end if;
  select * into s from public.students x where x.id = inv.student_id and x.firm_id = inv.firm_id;
  -- An archived student's link opens nothing, as the student link (server/studentLink.ts) and a revoked link.
  if s.id is null or s.archived then
    return null;
  end if;
  select * into b from public.billing_settings x where x.firm_id = inv.firm_id;
  select coalesce(sum(l.cents), 0) into total from public.invoice_lines l where l.invoice_id = inv.id;
  select coalesce(sum(x.cents), 0) into paid from public.payments x where x.invoice_id = inv.id;

  select fm.display_name into who from public.outbox o join public.firm_members fm on fm.user_id = o.approved_by and fm.firm_id = o.firm_id
   where o.id = inv.outbox_id;
  if who is null then
    select fm.display_name into who from public.firm_members fm where fm.firm_id = inv.firm_id and fm.role = 'owner' order by fm.created_at, fm.id limit 1;
  end if;

  -- The student's plan as it is now, so an older invoice's link shows the hours left today, not those of a package since renewed.
  select * into p from public.student_plans x
   where x.firm_id = inv.firm_id and x.student_id = inv.student_id and x.active and x.kind in ('hours_package', 'retainer');
  if p.id is not null then
    if p.kind = 'retainer' then
      period_from := greatest(date_trunc('month', today)::date, p.period_start, p.kind_since);
      period_to := (date_trunc('month', today) + interval '1 month - 1 day')::date;
    else
      period_from := greatest(p.period_start, p.kind_since);
      period_to := p.expires_on;
    end if;
    select coalesce(sum(x.minutes), 0) into used from public.time_entries x
     where x.firm_id = inv.firm_id and x.student_id = inv.student_id and x.billable and x.state in ('confirmed', 'invoiced')
       and x.date >= period_from and (period_to is null or x.date <= period_to);
    hours_part := jsonb_build_object('leftMinutes', coalesce(p.included_minutes, 0) - used, 'includedMinutes', coalesce(p.included_minutes, 0),
      'usedMinutes', used, 'since', period_from, 'perMonth', p.kind = 'retainer',
      -- isLow(): a package only, never once over, at or under the firm's level.
      'low', p.kind = 'hours_package' and coalesce(p.included_minutes, 0) - used >= 0 and case b.low_level
        when '20pct' then (coalesce(p.included_minutes, 0) - used) * 5 <= coalesce(p.included_minutes, 0)
        when '2h' then coalesce(p.included_minutes, 0) - used <= 120
        else coalesce(p.included_minutes, 0) - used <= 180 end);
  end if;

  if b.parents_see_hours then
    select coalesce(jsonb_agg(jsonb_build_object('date', r.date, 'service', r.service, 'minutes', r.minutes) order by r.date desc, r.start_time desc nulls last, r.created_at desc), '[]'::jsonb)
      into recent
      from (
        select x.date, x.start_time, x.created_at, x.minutes, sv.name service
        from public.time_entries x join public.billing_services sv on sv.id = x.service_id
        where x.firm_id = inv.firm_id and x.student_id = inv.student_id and x.billable and x.state in ('confirmed', 'invoiced')
        order by x.date desc, x.start_time desc nulls last, x.created_at desc
        limit 20
      ) r;
  end if;

  return jsonb_strip_nulls(jsonb_build_object(
    'firmName', (select f.name from public.firms f where f.id = inv.firm_id),
    'studentFirstName', s.first_name,
    'counselorName', coalesce(who, ''),
    'hours', hours_part,
    'recent', recent,
    'invoice', jsonb_build_object(
      'number', inv.number, 'payerName', inv.payer_name,
      'issuedOn', inv.issued_on, 'dueOn', inv.due_on, 'paid', total > 0 and paid >= total,
      'lines', coalesce((select jsonb_agg(jsonb_build_object('label', l.label, 'detail', l.detail, 'cents', l.cents) order by l.sort, l.created_at)
                         from public.invoice_lines l where l.invoice_id = inv.id), '[]'::jsonb),
      'totalCents', total, 'paidCents', paid),
    'payText', coalesce(b.pay_text, '')
  ));
end
$$;

-- ── Who may call what ───────────────────────────────────────────────────────

-- The two payment-list checks run inside check constraints, as whoever
-- writes the row, so signed-in people and the server may call them. They
-- read no row: an answer about the value given, nothing else.
revoke all on function public.billing_template_payments_ok_(jsonb) from public, anon;
revoke all on function public.billing_plan_payments_ok_(jsonb) from public, anon;
grant execute on function public.billing_template_payments_ok_(jsonb) to authenticated, service_role;
grant execute on function public.billing_plan_payments_ok_(jsonb) to authenticated, service_role;

-- Inside the database only.
revoke all on function public.billing_ensure_(uuid) from public, anon, authenticated;

revoke all on function public.billing_today_(uuid) from public, anon, authenticated;
revoke all on function public.billing_amounts_(uuid) from public, anon, authenticated;
revoke all on function public.billing_money_(integer) from public, anon, authenticated;
revoke all on function public.billing_hours_(integer) from public, anon, authenticated;
revoke all on function public.billing_short_day_(date) from public, anon, authenticated;
revoke all on function public.billing_rate_for_(uuid) from public, anon, authenticated;
revoke all on function public.billing_line_rate_(uuid) from public, anon, authenticated;
revoke all on function public.billing_freeze_rate_(uuid) from public, anon, authenticated;
revoke all on function public.billing_extra_minutes_(uuid, uuid) from public, anon, authenticated;
revoke all on function public.billing_entry_json_(public.time_entries, boolean) from public, anon, authenticated;
revoke all on function public.billing_invoice_status_(uuid, date) from public, anon, authenticated;
revoke all on function public.billing_invoice_json_(uuid, date) from public, anon, authenticated;
revoke all on function public.billing_meeting_entry_(uuid) from public, anon, authenticated;
revoke all on function public.billing_is_draft_(uuid) from public, anon, authenticated;
revoke all on function public.meeting_counselor_written_() from public, anon, authenticated;
revoke all on function public.meeting_entry_follows_delete_() from public, anon, authenticated;

-- Every member; each checks the caller's firm and role itself.
revoke all on function public.sync_meeting_entries() from public, anon;
revoke all on function public.suggest_calendar_entries(jsonb) from public, anon;
revoke all on function public.confirm_time_entries(jsonb) from public, anon;
revoke all on function public.confirm_meeting_entry(uuid, integer) from public, anon;
revoke all on function public.skip_time_entry(uuid) from public, anon;
revoke all on function public.log_time(jsonb) from public, anon;
revoke all on function public.edit_time_entry(uuid, jsonb, timestamptz) from public, anon;
revoke all on function public.billing_overview() from public, anon;
grant execute on function public.sync_meeting_entries() to authenticated;
grant execute on function public.suggest_calendar_entries(jsonb) to authenticated;
grant execute on function public.confirm_time_entries(jsonb) to authenticated;
grant execute on function public.confirm_meeting_entry(uuid, integer) to authenticated;
grant execute on function public.skip_time_entry(uuid) to authenticated;
grant execute on function public.log_time(jsonb) to authenticated;
grant execute on function public.edit_time_entry(uuid, jsonb, timestamptz) to authenticated;
grant execute on function public.billing_overview() to authenticated;

-- Owners; each refuses anyone else itself.
revoke all on function public.save_student_plan(jsonb, timestamptz) from public, anon;
revoke all on function public.draft_invoice(uuid, text) from public, anon;
revoke all on function public.save_invoice_draft(uuid, jsonb, date, timestamptz) from public, anon;
revoke all on function public.delete_invoice_draft(uuid) from public, anon;
revoke all on function public.approve_invoice(uuid, jsonb, timestamptz) from public, anon;
revoke all on function public.void_invoice(uuid) from public, anon;
revoke all on function public.record_payment(uuid, jsonb) from public, anon;
revoke all on function public.revoke_invoice_link(uuid) from public, anon;
grant execute on function public.save_student_plan(jsonb, timestamptz) to authenticated;
grant execute on function public.draft_invoice(uuid, text) to authenticated;
grant execute on function public.save_invoice_draft(uuid, jsonb, date, timestamptz) to authenticated;
grant execute on function public.delete_invoice_draft(uuid) to authenticated;
grant execute on function public.approve_invoice(uuid, jsonb, timestamptz) to authenticated;
grant execute on function public.void_invoice(uuid) to authenticated;
grant execute on function public.record_payment(uuid, jsonb) to authenticated;
grant execute on function public.revoke_invoice_link(uuid) to authenticated;

-- The server only.
revoke all on function public.invoice_page(text) from public, anon, authenticated;
grant execute on function public.invoice_page(text) to service_role;
revoke all on function public.invoice_link_for_send(uuid, text) from public, anon, authenticated;
grant execute on function public.invoice_link_for_send(uuid, text) to service_role;

-- ── A student's own hours left (server only) ────────────────────────────────

-- What GET /api/student adds to a student's page, by either way in (a student
-- link or a student's own sign-in; both reach the page through the server's
-- service role with the firm and student already worked out). Null unless the
-- firm has "Students see hours left" on and the student has an active package
-- or retainer. Then only the minutes left (below zero when over) and whether
-- they are this month's: no included minutes, no price, no plan name, no
-- entry. The same sum as invoice_page and minutesLeft() in shared/billing.ts.
create function public.student_hours_left(p_firm uuid, p_student uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  p public.student_plans;
  today date;
  period_from date;
  period_to date;
  used integer;
begin
  if not exists (select 1 from public.billing_settings b where b.firm_id = p_firm and b.students_see_hours) then
    return null;
  end if;
  select * into p from public.student_plans x
   where x.firm_id = p_firm and x.student_id = p_student and x.active and x.kind in ('hours_package', 'retainer');
  if p.id is null then
    return null;
  end if;
  today := public.billing_today_(p_firm);
  if p.kind = 'retainer' then
    period_from := greatest(date_trunc('month', today)::date, p.period_start, p.kind_since);
    period_to := (date_trunc('month', today) + interval '1 month - 1 day')::date;
  else
    period_from := greatest(p.period_start, p.kind_since);
    period_to := p.expires_on;
  end if;
  select coalesce(sum(x.minutes), 0) into used from public.time_entries x
   where x.firm_id = p_firm and x.student_id = p_student and x.billable and x.state in ('confirmed', 'invoiced')
     and x.date >= period_from and (period_to is null or x.date <= period_to);
  return jsonb_build_object('leftMinutes', coalesce(p.included_minutes, 0) - used, 'perMonth', p.kind = 'retainer');
end
$$;

revoke all on function public.student_hours_left(uuid, uuid) from public, anon, authenticated;
grant execute on function public.student_hours_left(uuid, uuid) to service_role;
