-- Each record keeps its full JSON in "data", the same shape the till uses. The generated columns let you query and
-- index the parts that matter. "rev" is a per-shop counter that tells each device what is new since its last sync.
create table accounts (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  password text not null,
  created_at timestamptz not null default now()
);
create table shops (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts on delete cascade,
  data jsonb not null,
  name text generated always as (data->>'name') stored,
  rev bigint not null default 0,
  data_rev bigint not null default 0,
  next_till int not null default 1,
  created_at timestamptz not null default now()
);
create index on shops (account_id);
create table devices (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops on delete cascade,
  till int not null,
  name text not null,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (shop_id, till)
);
-- Every change a till sent, kept so nothing is applied twice and history can be checked.
create table operations (
  shop_id uuid not null references shops on delete cascade,
  id text not null,
  device_id uuid references devices on delete set null,
  type text not null,
  op jsonb not null,
  error text,
  received_at timestamptz not null default now(),
  primary key (shop_id, id)
);

create table staff (
  shop_id uuid not null references shops on delete cascade, id text not null, rev bigint not null, deleted boolean not null default false, data jsonb not null,
  name text generated always as (data->>'name') stored, role text generated always as (data->>'role') stored,
  primary key (shop_id, id));
create table products (
  shop_id uuid not null references shops on delete cascade, id text not null, rev bigint not null, deleted boolean not null default false, data jsonb not null,
  img text not null default '', img_rev bigint not null default 0,
  name text generated always as (data->>'name') stored, barcode text generated always as (nullif(data->>'barcode', '')) stored,
  price bigint generated always as ((data->>'price')::numeric::bigint) stored, stock numeric generated always as ((data->>'stock')::numeric) stored,
  primary key (shop_id, id));
create unique index products_barcode on products (shop_id, barcode) where not deleted and barcode is not null;
create table customers (
  shop_id uuid not null references shops on delete cascade, id text not null, rev bigint not null, deleted boolean not null default false, data jsonb not null,
  name text generated always as (data->>'name') stored, owe bigint generated always as ((data->>'owe')::numeric::bigint) stored,
  primary key (shop_id, id));
create table sales (
  shop_id uuid not null references shops on delete cascade, id text not null, rev bigint not null, deleted boolean not null default false, data jsonb not null,
  no text generated always as (data->>'no') stored, at_ms bigint generated always as ((data->>'at')::numeric::bigint) stored,
  total bigint generated always as ((data->>'total')::numeric::bigint) stored, staff text generated always as (data->>'staff') stored,
  shift_id text generated always as (data->>'shift') stored, refund_shift_id text generated always as (data->>'refundShift') stored,
  refunded boolean generated always as (data ? 'refundedAt') stored,
  primary key (shop_id, id));
create index on sales (shop_id, at_ms desc);
create index on sales (shop_id, shift_id);
create index on sales (shop_id, refund_shift_id) where refund_shift_id is not null;
create table held (
  shop_id uuid not null references shops on delete cascade, id text not null, rev bigint not null, deleted boolean not null default false, data jsonb not null,
  primary key (shop_id, id));
create table repayments (
  shop_id uuid not null references shops on delete cascade, id text not null, rev bigint not null, deleted boolean not null default false, data jsonb not null,
  shift_id text generated always as (data->>'shift') stored, amount bigint generated always as ((data->>'a')::numeric::bigint) stored,
  primary key (shop_id, id));
create index on repayments (shop_id, shift_id);
create table shifts (
  shop_id uuid not null references shops on delete cascade, id text not null, rev bigint not null, deleted boolean not null default false, data jsonb not null,
  till int generated always as ((data->>'till')::int) stored, open boolean generated always as (not (data ? 'closedAt')) stored,
  primary key (shop_id, id));
create unique index shifts_one_open on shifts (shop_id, till) where open and not deleted;
create table deliveries (
  shop_id uuid not null references shops on delete cascade, id text not null, rev bigint not null, deleted boolean not null default false, data jsonb not null,
  supplier text generated always as (data->>'supplier') stored, value bigint generated always as ((data->>'value')::numeric::bigint) stored,
  primary key (shop_id, id));
create table log (
  shop_id uuid not null references shops on delete cascade, id text not null, rev bigint not null, deleted boolean not null default false, data jsonb not null,
  primary key (shop_id, id));
create index on staff (shop_id, rev); create index on products (shop_id, rev); create index on customers (shop_id, rev);
create index on sales (shop_id, rev); create index on held (shop_id, rev); create index on repayments (shop_id, rev);
create index on shifts (shop_id, rev); create index on deliveries (shop_id, rev); create index on log (shop_id, rev);

-- Easy to read reports straight from the database.
create view sale_lines as
  select s.shop_id, s.id as sale_id, s.no, to_timestamp(s.at_ms / 1000.0) as sold_at, s.refunded, l->>'pid' as product_id, l->>'name' as product,
    (l->>'qty')::numeric as qty, (l->>'price')::numeric as price, (l->>'cost')::numeric as cost, (l->>'sum')::numeric as total
  from sales s cross join lateral jsonb_array_elements(s.data->'lines') l where not s.deleted;
create view sale_payments as
  select s.shop_id, s.id as sale_id, s.no, to_timestamp(s.at_ms / 1000.0) as sold_at, s.refunded, p->>'m' as method, (p->>'a')::numeric as amount
  from sales s cross join lateral jsonb_array_elements(s.data->'pays') p where not s.deleted;
