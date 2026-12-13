-- Promo codes for the online booking page (/api/promo, /api/book).
-- kind: 'percent' (value = % off the total), 'amount' (value = euros off), 'total' (value = new total in euros)
-- max_uses: how many paid bookings may use it (null = unlimited). An unpaid booking keeps its use for 35 minutes.
-- Codes are stored in UPPER CASE. Add codes from the Supabase SQL editor, never in this public repo.
create table if not exists promo_codes (
  code        text primary key check (code = upper(code)),
  kind        text not null check (kind in ('percent', 'amount', 'total')),
  value       numeric not null check (value >= 0),
  max_uses    int,
  active      boolean not null default true,
  expires_at  timestamptz,
  note        text,
  created_at  timestamptz not null default now()
);
alter table promo_codes enable row level security;

alter table bookings add column if not exists promo_code text;
alter table bookings add column if not exists discount numeric not null default 0;
create index if not exists bookings_promo_idx on bookings (promo_code) where promo_code is not null;
