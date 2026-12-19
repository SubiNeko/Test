-- Run this once in Supabase: SQL Editor > New query > paste > Run.
create table if not exists users (
  id uuid primary key,
  name text not null,
  email text not null unique,
  password_hash text not null,
  role text not null default 'user' check (role in ('admin','user')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists detections (
  id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  user_name text,
  model_id text not null,
  source text not null check (source in ('upload','camera','batch')),
  filename text,
  threshold numeric not null,
  inference_ms numeric not null,
  object_count int not null,
  counts jsonb not null default '{}',
  avg_confidence numeric not null default 0,
  no_object boolean not null default false,
  boxes jsonb not null default '[]',
  thumb text,
  created_at timestamptz not null default now()
);
create index if not exists detections_user_idx on detections(user_id, created_at desc);

create table if not exists feedback (
  id uuid primary key,
  detection_id uuid not null references detections(id) on delete cascade,
  model_id text,
  user_id uuid not null references users(id) on delete cascade,
  user_name text,
  type text not null check (type in ('false_positive','missed_object','wrong_box','other')),
  comment text,
  created_at timestamptz not null default now()
);

-- Access rules: row level security is ON with no public policies, so the anon key can read nothing.
-- Only the server (Vercel function) can reach the tables, using the service role key kept in environment variables.
alter table users enable row level security;
alter table detections enable row level security;
alter table feedback enable row level security;
