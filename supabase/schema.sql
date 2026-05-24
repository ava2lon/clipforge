create type public.plan as enum ('Free', 'Creator', 'Pro', 'Agency');
create type public.project_status as enum (
  'queued',
  'processing',
  'transcribing',
  'detecting_highlights',
  'rendering',
  'completed',
  'failed'
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  plan public.plan not null default 'Free',
  created_at timestamptz not null default now()
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'editor', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  team_id uuid references public.teams(id) on delete set null,
  title text not null,
  source_url text,
  status public.project_status not null default 'queued',
  duration integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.clips (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null,
  start_time numeric not null,
  end_time numeric not null,
  viral_score integer not null default 0,
  hook_score integer not null default 0,
  emotion_score integer not null default 0,
  retention_score integer not null default 0,
  subtitle_density integer not null default 0,
  video_url text,
  subtitle_url text,
  created_at timestamptz not null default now()
);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  status public.project_status not null default 'queued',
  progress integer not null default 0,
  stage text not null default 'Queued',
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.projects enable row level security;
alter table public.clips enable row level security;
alter table public.jobs enable row level security;

create policy "profiles are self readable" on public.profiles for select using (auth.uid() = id);
create policy "projects are owned" on public.projects for all using (auth.uid() = user_id);
create policy "clips follow owned projects" on public.clips for all using (
  exists (
    select 1 from public.projects
    where projects.id = clips.project_id
    and projects.user_id = auth.uid()
  )
);
create policy "jobs follow owned projects" on public.jobs for all using (
  exists (
    select 1 from public.projects
    where projects.id = jobs.project_id
    and projects.user_id = auth.uid()
  )
);
