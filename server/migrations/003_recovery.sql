-- A one-time code the owner writes down, used to set a new password without email.
alter table accounts add column recovery text;
