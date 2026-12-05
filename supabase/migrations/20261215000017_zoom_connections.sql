-- A counselor's own Zoom connection. One row per member. The only secret is
-- the refresh token, encrypted by the server. Nothing else about the Zoom
-- account is stored. Row level security is on with no policy and no grant for
-- signed-in people: only the service role (the server) reads or writes it.
--
-- Not pushed. Named one after 20261215000016, which is already on the linked
-- project (the assistant meeting-action kinds).

create table public.zoom_connections (
  firm_id uuid not null,
  user_id uuid not null,
  -- AES-256-GCM, made by the server with ZOOM_TOKEN_KEY. Never plain text.
  refresh_token_encrypted text not null,
  scopes text[] not null default '{}',
  connected_at timestamptz not null default now(),
  -- 'reconnect' when a refresh fails because Zoom has ended the grant.
  last_error text check (last_error is null or last_error = 'reconnect'),
  updated_at timestamptz not null default now(),
  primary key (firm_id, user_id),
  -- One connection per person. firm_members already allows one firm per person.
  unique (user_id),
  foreign key (firm_id, user_id) references public.firm_members (firm_id, user_id) on delete cascade
);

alter table public.zoom_connections enable row level security;
-- No policy on purpose. With row level security on and no policy, a signed-in
-- person can do nothing here even if a grant were added by mistake.
revoke all on table public.zoom_connections from public, anon, authenticated;
grant all on table public.zoom_connections to service_role;

create trigger set_updated_at before update on public.zoom_connections
  for each row execute function public.set_updated_at();
