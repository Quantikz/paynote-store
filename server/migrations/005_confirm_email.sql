alter table accounts add column confirmed_at timestamptz;
create table email_codes (
  account_id uuid primary key references accounts on delete cascade,
  code_hash text not null,
  tries int not null default 0,
  expires_at timestamptz not null
);
