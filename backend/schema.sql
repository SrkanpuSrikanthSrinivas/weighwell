-- WeighWell database. Run once in Neon → SQL Editor.

create table if not exists users (
  id          uuid        primary key default gen_random_uuid(),
  email       text        not null unique,
  google_sub  text        unique,
  name        text,
  created_at  timestamptz not null default now(),
  last_login  timestamptz not null default now()
);

-- Everything a user logs: profile, plan, foods, workouts, check-ins.
-- The API only ever reads or writes rows for the signed-in user.
create table if not exists records (
  user_id    uuid        not null references users (id) on delete cascade,
  kind       text        not null,   -- profile | plan | myfoods | food | workout | checkin
  id         text        not null,   -- record id ('me' for single records, day for check-ins)
  data       jsonb       not null default '{}'::jsonb,
  deleted    boolean     not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, id)
);

create index if not exists records_user_updated on records (user_id, updated_at);
