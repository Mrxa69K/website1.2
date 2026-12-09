-- Business assistant of the Telegram bot: payments, invoices, sessions, knowledge notes, chat.
-- Only the server (secret key) reads and writes these tables: RLS is on with no policy,
-- so the public (anon) key of the website cannot see anything.

create table if not exists bot_settings (
  key text primary key,
  value text not null default ''
);

create table if not exists bot_payments (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  paid_on date,                      -- day the money arrived (null while pending)
  due_on date,                       -- for pending payments
  client text not null,
  amount numeric(10,2) not null,
  channel text default '',           -- paypal, virement, airbnb, especes, artydrop...
  kind text not null default 'photo' check (kind in ('photo','it','chomage','autre')),
  status text not null default 'paid' check (status in ('paid','pending')),
  invoice_no text,
  note text default ''
);
create index if not exists bot_payments_paid_on on bot_payments (paid_on);

create table if not exists bot_clients (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null unique,         -- name used on the invoice
  aliases text[] default '{}',       -- other names Melissa uses (Lucas, Cultur'all...)
  address text default '',
  siret text default '',
  email text default '',
  phone text default '',
  notes text default ''
);

create table if not exists bot_invoices (
  no text primary key,               -- 2026-004
  created_at timestamptz not null default now(),
  issued_on date not null default current_date,
  client text not null,
  client_block text not null default '',
  items jsonb not null default '[]', -- [{"desc":"...","detail":"...","qty":1,"unit":50}]
  total numeric(10,2) not null default 0,
  status text not null default 'draft' check (status in ('draft','sent','paid','cancelled')),
  tg_file_id text
);

create table if not exists bot_sessions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  starts_at timestamptz not null,
  client text not null,
  kind text default '',              -- demande en mariage, mariage civil, couple...
  place text default '',
  price numeric(10,2),
  deposit numeric(10,2),
  contact text default '',
  notes text default '',
  status text not null default 'planned' check (status in ('planned','done','cancelled')),
  reminded_at timestamptz
);
create index if not exists bot_sessions_starts_at on bot_sessions (starts_at);

create table if not exists bot_notes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  topic text not null default 'general',
  content text not null
);

create table if not exists bot_chat (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  role text not null check (role in ('user','assistant')),
  content text not null
);

alter table bot_settings enable row level security;
alter table bot_payments enable row level security;
alter table bot_clients enable row level security;
alter table bot_invoices enable row level security;
alter table bot_sessions enable row level security;
alter table bot_notes enable row level security;
alter table bot_chat enable row level security;
