-- While a till is taking payment, what is in its basket is kept for it, so two tills cannot sell the last one at the same moment.
create table reservations (
  shop_id uuid not null references shops on delete cascade,
  device_id uuid not null references devices on delete cascade,
  product_id text not null,
  qty numeric not null,
  expires_at timestamptz not null,
  primary key (device_id, product_id)
);
create index on reservations (shop_id, product_id);
