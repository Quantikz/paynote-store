-- Paynote's own staff can pause a shop. Its records are kept and it carries on where it stopped when opened again.
alter table shops add column blocked_at timestamptz, add column blocked_why text;
-- An admin signs in with the account password and a code sent by email. A row without verified_at is still waiting for its code.
create table admin_sessions (
  token_hash text primary key,
  account_id uuid not null references accounts on delete cascade,
  code_hash text not null,
  tries int not null default 0,
  verified_at timestamptz,
  expires_at timestamptz not null
);
create index on admin_sessions (account_id);
create table admin_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  admin text not null,
  shop_id uuid references shops on delete set null,
  shop text not null,
  what text not null
);
