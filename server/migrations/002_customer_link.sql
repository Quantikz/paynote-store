alter table shops add column slug text unique, add column link_on boolean not null default false;
create table orders (
  shop_id uuid not null references shops on delete cascade, id text not null, rev bigint not null, deleted boolean not null default false, data jsonb not null,
  code text generated always as (data->>'code') stored, status text generated always as (data->>'status') stored, at_ms bigint generated always as ((data->>'at')::numeric::bigint) stored,
  primary key (shop_id, id));
create index on orders (shop_id, rev);
create unique index orders_open_code on orders (shop_id, code) where not deleted and status in ('new', 'ready');
