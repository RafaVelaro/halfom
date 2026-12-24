-- Halfom: run this once in Supabase > SQL Editor.
-- The app talks to these tables only from its server functions, with the service role key.
-- Row Level Security is on with no policies, so the public (anon) key can read or write nothing.

create table if not exists families (
  id text primary key,
  name text not null,
  created_at timestamptz not null default now()
);

-- One row per parent. role is the app's own name for them: 'rafa' or 'elo'.
create table if not exists members (
  email text primary key,
  family_id text not null references families(id) on delete cascade,
  role text not null check (role in ('rafa', 'elo')),
  name text not null,
  -- Google tokens, encrypted by the app (AES-GCM) before they are stored.
  refresh_token_enc text,
  access_token_enc text,
  access_expires_at timestamptz,
  created_at timestamptz not null default now(),
  unique (family_id, role)
);

-- The app's shared data: requests/<id> and settings/<role>, as JSON.
create table if not exists docs (
  family_id text not null references families(id) on delete cascade,
  path text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (family_id, path)
);

alter table families enable row level security;
alter table members enable row level security;
alter table docs enable row level security;

-- Your family. Change the emails if they ever change.
insert into families (id, name) values ('lizi', 'Kayo & Denver')
  on conflict (id) do nothing;
insert into members (email, family_id, role, name) values
  ('rafalizi.77@gmail.com', 'lizi', 'rafa', 'Rafa'),
  ('degraafelodie@gmail.com', 'lizi', 'elo', 'Elo')
  on conflict (email) do nothing;

-- Phones that turned on notifications (one row per phone).
create table if not exists push_subs (
  endpoint text primary key,
  email text not null references members(email) on delete cascade,
  family_id text not null references families(id) on delete cascade,
  sub jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subs_email on push_subs(email);
alter table push_subs enable row level security;
