-- Password resets go by email now, so the written-down code is gone.
alter table accounts drop column recovery;
create table password_resets (
  token_hash text primary key,
  account_id uuid not null references accounts on delete cascade,
  expires_at timestamptz not null
);
create index on password_resets (account_id);
