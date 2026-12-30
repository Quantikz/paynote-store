-- One price a month for each shop. paid_until is empty until subscriptions are turned on, and then every shop gets its free days first.
alter table shops
  add column paid_until timestamptz,
  add column renew boolean not null default false,
  -- Paystack's own code for a card, not the card. It works only together with our secret key and the email it was made with.
  add column card_code text, add column card_email text, add column card_name text,
  add column renew_at timestamptz, add column renew_try int not null default 0,
  add column told_for timestamptz;
create table payments (
  reference text primary key,
  shop_id uuid references shops on delete set null,
  shop text not null,
  kind text not null check (kind in ('month', 'card', 'renewal')),
  amount int not null,
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  until timestamptz
);
create index on payments (shop_id, created_at desc);
create index on payments (created_at) where status = 'pending';
