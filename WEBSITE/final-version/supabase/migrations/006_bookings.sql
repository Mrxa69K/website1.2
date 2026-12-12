-- Online bookings (api/book.js, api/stripe.js). Private table: only the server (secret key) reads and writes it.
create table if not exists bookings (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending','paid','expired','cancelled')),
  type text not null,
  pack text not null,
  start_at timestamptz not null,
  end_at timestamptz not null,
  video boolean not null default false,
  pay_mode text not null default 'deposit' check (pay_mode in ('deposit','full')),
  amount_total numeric(10,2) not null,
  amount_paid numeric(10,2),
  name text not null,
  email text not null,
  phone text default '',
  notes text default '',
  lang text default 'fr',
  stripe_session text,
  stripe_payment text,
  gcal_event text,
  paid_at timestamptz
);
create index if not exists bookings_start on bookings (start_at);
create index if not exists bookings_status on bookings (status);
alter table bookings enable row level security;
