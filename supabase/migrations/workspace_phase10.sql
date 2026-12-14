-- ClipForge Phase 10: collaboration and agency workspaces.
--
-- ADDITIVE migration. It does not modify or drop any existing owner policy,
-- table, or column. Existing personal projects are mapped to a per-user
-- personal workspace. Apply with a Supabase operator credential (SQL editor
-- or psql) after taking a backup. Until applied, Phase 10 APIs report
-- WORKSPACE_MIGRATION_PENDING and the app keeps owner-only behavior.

begin;

-- ---------------------------------------------------------------------------
-- Helper functions
-- ---------------------------------------------------------------------------

create or replace function public.role_rank(p_role text)
returns integer
language sql
immutable
as $$
  select case p_role
    when 'owner' then 5
    when 'admin' then 4
    when 'editor' then 3
    when 'reviewer' then 2
    when 'viewer' then 1
    else 0
  end;
$$;

create or replace function public.workspace_role(p_workspace_id uuid, p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.workspace_members
  where workspace_id = p_workspace_id and user_id = p_user_id;
$$;

create or replace function public.can_access_project(p_project_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.projects p
    where p.id = p_project_id
      and (
        p.user_id = p_user_id
        or (
          p.workspace_id is not null
          and exists (
            select 1
            from public.workspace_members m
            where m.workspace_id = p.workspace_id
              and m.user_id = p_user_id
              and (
                -- External (client) members only see their own client's
                -- projects; and restricted projects need owner/admin role
                -- or an explicit collaborator row.
                (not m.is_external or (p.client_id is not null and p.client_id = m.client_id))
                and (
                  not p.access_restricted
                  or m.role in ('owner', 'admin')
                  or exists (
                    select 1 from public.project_collaborators c
                    where c.project_id = p.id and c.user_id = p_user_id
                  )
                )
              )
          )
        )
      )
  );
$$;

-- Exception-safe workspace id extraction from a storage object name such as
-- workspaces/<uuid>/brand-kit/<file>.
create or replace function public.storage_workspace_id(p_name text)
returns uuid
language plpgsql
immutable
as $$
declare
  parts text[];
begin
  parts := string_to_array(p_name, '/');
  if coalesce(parts[1], '') <> 'workspaces' then
    return null;
  end if;
  return parts[2]::uuid;
exception when others then
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  kind text not null default 'team' check (kind in ('personal', 'team', 'agency', 'client')),
  owner_id uuid not null references auth.users(id) on delete cascade,
  archived_at timestamptz,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workspace_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'editor', 'reviewer', 'viewer')),
  is_external boolean not null default false,
  client_id uuid,
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);

create table if not exists public.workspace_invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null check (email = lower(email) and char_length(email) between 3 and 254),
  role text not null check (role in ('admin', 'editor', 'reviewer', 'viewer')),
  is_external boolean not null default false,
  client_id uuid,
  token_hash text not null unique,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'revoked', 'expired')),
  invited_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_by uuid references auth.users(id) on delete set null,
  accepted_at timestamptz,
  resend_count integer not null default 0 check (resend_count >= 0),
  last_sent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  contact_email text,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, name)
);

alter table public.workspace_members
  add constraint workspace_members_client_fk
  foreign key (client_id) references public.clients(id) on delete set null;

alter table public.workspace_invites
  add constraint workspace_invites_client_fk
  foreign key (client_id) references public.clients(id) on delete set null;

create table if not exists public.project_collaborators (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text check (role in ('admin', 'editor', 'reviewer', 'viewer')),
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

create table if not exists public.project_activity (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  summary text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.studio_comments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  job_id uuid references public.jobs(id) on delete set null,
  clip_name text,
  timestamp_seconds numeric check (timestamp_seconds is null or timestamp_seconds >= 0),
  author_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  resolved boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.review_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  job_id uuid references public.jobs(id) on delete set null,
  clip_name text,
  deliverable_kind text not null default 'clip'
    check (deliverable_kind in ('clip', 'edit', 'export', 'publish_prep')),
  deliverable_ref text,
  version integer not null default 1 check (version >= 1),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'changes_requested', 'cancelled')),
  requested_by uuid not null references auth.users(id) on delete cascade,
  assignee_id uuid references auth.users(id) on delete set null,
  decision_by uuid references auth.users(id) on delete set null,
  decision_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- At most one pending review per deliverable prevents duplicate requests.
create unique index if not exists review_requests_one_pending_idx
  on public.review_requests (project_id, clip_name, deliverable_kind, deliverable_ref)
  where status = 'pending';

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid references public.workspaces(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  event_type text not null,
  title text not null,
  body text not null default '',
  dedupe_key text,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);

create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  channels jsonb not null default '{"in_app": true}'::jsonb,
  event_prefs jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.workspace_brand_profiles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  settings jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, name)
);

create index if not exists workspaces_owner_idx on public.workspaces (owner_id);
create index if not exists workspace_members_user_idx on public.workspace_members (user_id);
create index if not exists workspace_invites_workspace_idx on public.workspace_invites (workspace_id, created_at desc);
create index if not exists clients_workspace_idx on public.clients (workspace_id);
create index if not exists project_activity_workspace_idx on public.project_activity (workspace_id, created_at desc);
create index if not exists project_activity_project_idx on public.project_activity (project_id, created_at desc);
create index if not exists studio_comments_project_idx on public.studio_comments (project_id, created_at);
create index if not exists review_requests_assignee_idx on public.review_requests (assignee_id, status);
create index if not exists notifications_user_unread_idx on public.notifications (user_id, is_read, created_at desc);

-- ---------------------------------------------------------------------------
-- Additive columns on existing tables
-- ---------------------------------------------------------------------------

alter table public.projects
  add column if not exists workspace_id uuid references public.workspaces(id) on delete set null,
  add column if not exists client_id uuid references public.clients(id) on delete set null,
  add column if not exists access_restricted boolean not null default false;

alter table public.jobs
  add column if not exists created_by uuid references auth.users(id) on delete set null;

create index if not exists projects_workspace_idx on public.projects (workspace_id, created_at desc);
create index if not exists jobs_created_by_idx on public.jobs (created_by);

-- Attribute existing jobs to their project owner.
update public.jobs j
set created_by = p.user_id
from public.projects p
where p.id = j.project_id and j.created_by is null;

create or replace function public.set_job_created_by()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.created_by is null then
    new.created_by := coalesce(
      auth.uid(),
      (select user_id from public.projects where id = new.project_id)
    );
  end if;
  return new;
end;
$$;

drop trigger if exists jobs_set_created_by on public.jobs;
create trigger jobs_set_created_by
before insert on public.jobs
for each row execute function public.set_job_created_by();

-- Never demote/remove the last owner of a workspace.
create or replace function public.guard_last_workspace_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_count integer;
begin
  if old.role <> 'owner' then
    return old;
  end if;
  select count(*) into owner_count
  from public.workspace_members
  where workspace_id = old.workspace_id and role = 'owner';
  if owner_count <= 1 then
    raise exception 'A workspace must always have at least one owner';
  end if;
  return old;
end;
$$;

drop trigger if exists workspace_members_guard_last_owner on public.workspace_members;
create trigger workspace_members_guard_last_owner
before update of role on public.workspace_members
for each row when (old.role = 'owner' and new.role <> 'owner')
execute function public.guard_last_workspace_owner();

drop trigger if exists workspace_members_guard_last_owner_delete on public.workspace_members;
create trigger workspace_members_guard_last_owner_delete
before delete on public.workspace_members
for each row when (old.role = 'owner')
execute function public.guard_last_workspace_owner();

-- ---------------------------------------------------------------------------
-- Backfill: one personal workspace per existing user, projects mapped in.
-- ---------------------------------------------------------------------------

insert into public.workspaces (name, kind, owner_id)
select coalesce(nullif(p.email, ''), 'Personal workspace'), 'personal', p.id
from public.profiles p
where not exists (
  select 1 from public.workspaces w
  where w.owner_id = p.id and w.kind = 'personal'
);

insert into public.workspace_members (workspace_id, user_id, role)
select w.id, w.owner_id, 'owner'
from public.workspaces w
where not exists (
  select 1 from public.workspace_members m
  where m.workspace_id = w.id and m.user_id = w.owner_id
);

update public.projects p
set workspace_id = w.id
from public.workspaces w
where w.owner_id = p.user_id and w.kind = 'personal' and p.workspace_id is null;

-- ---------------------------------------------------------------------------
-- Row level security (additive permissive policies beside the owner ones)
-- ---------------------------------------------------------------------------

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_invites enable row level security;
alter table public.clients enable row level security;
alter table public.project_collaborators enable row level security;
alter table public.project_activity enable row level security;
alter table public.studio_comments enable row level security;
alter table public.review_requests enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.workspace_brand_profiles enable row level security;

revoke all on public.workspaces, public.workspace_members, public.workspace_invites,
  public.clients, public.project_collaborators, public.project_activity,
  public.studio_comments, public.review_requests, public.notifications,
  public.notification_preferences, public.workspace_brand_profiles
  from anon;
grant select, insert, update, delete on public.workspaces, public.workspace_members,
  public.workspace_invites, public.clients, public.project_collaborators,
  public.project_activity, public.studio_comments, public.review_requests,
  public.notification_preferences, public.workspace_brand_profiles
  to authenticated;
grant select, update on public.notifications to authenticated;
grant all on public.workspaces, public.workspace_members, public.workspace_invites,
  public.clients, public.project_collaborators, public.project_activity,
  public.studio_comments, public.review_requests, public.notifications,
  public.notification_preferences, public.workspace_brand_profiles
  to service_role;
grant execute on function public.role_rank(text), public.workspace_role(uuid, uuid),
  public.can_access_project(uuid, uuid), public.storage_workspace_id(text)
  to authenticated, service_role;

-- Workspaces
drop policy if exists "Workspace members read" on public.workspaces;
create policy "Workspace members read" on public.workspaces
  for select to authenticated
  using (public.workspace_role(id, auth.uid()) is not null);

drop policy if exists "Workspace owner insert" on public.workspaces;
create policy "Workspace owner insert" on public.workspaces
  for insert to authenticated
  with check (owner_id = auth.uid());

drop policy if exists "Workspace admins update" on public.workspaces;
create policy "Workspace admins update" on public.workspaces
  for update to authenticated
  using (public.role_rank(public.workspace_role(id, auth.uid())) >= public.role_rank('admin'))
  with check (public.role_rank(public.workspace_role(id, auth.uid())) >= public.role_rank('admin'));

-- Members
drop policy if exists "Workspace members read directory" on public.workspace_members;
create policy "Workspace members read directory" on public.workspace_members
  for select to authenticated
  using (
    user_id = auth.uid()
    or (
      public.workspace_role(workspace_id, auth.uid()) is not null
      and not coalesce((select is_external from public.workspace_members where workspace_id = workspace_members.workspace_id and user_id = auth.uid()), false)
    )
  );

drop policy if exists "Workspace admins manage members" on public.workspace_members;
create policy "Workspace admins manage members" on public.workspace_members
  for all to authenticated
  using (public.role_rank(public.workspace_role(workspace_id, auth.uid())) >= public.role_rank('admin'))
  with check (public.role_rank(public.workspace_role(workspace_id, auth.uid())) >= public.role_rank('admin'));

-- Invites (token hashes are only ever readable/writable by workspace admins
-- via RLS; acceptance goes through the server API after email matching)
drop policy if exists "Workspace admins manage invites" on public.workspace_invites;
create policy "Workspace admins manage invites" on public.workspace_invites
  for all to authenticated
  using (public.role_rank(public.workspace_role(workspace_id, auth.uid())) >= public.role_rank('admin'))
  with check (public.role_rank(public.workspace_role(workspace_id, auth.uid())) >= public.role_rank('admin'));

-- Clients
drop policy if exists "Workspace members read clients" on public.clients;
create policy "Workspace members read clients" on public.clients
  for select to authenticated
  using (
    public.workspace_role(workspace_id, auth.uid()) is not null
    and (not coalesce((select is_external from public.workspace_members where workspace_id = clients.workspace_id and user_id = auth.uid()), false)
         or id = (select client_id from public.workspace_members where workspace_id = clients.workspace_id and user_id = auth.uid()))
  );

drop policy if exists "Workspace admins manage clients" on public.clients;
create policy "Workspace admins manage clients" on public.clients
  for all to authenticated
  using (public.role_rank(public.workspace_role(workspace_id, auth.uid())) >= public.role_rank('admin') and not coalesce((select is_external from public.workspace_members where workspace_id = clients.workspace_id and user_id = auth.uid()), false))
  with check (public.role_rank(public.workspace_role(workspace_id, auth.uid())) >= public.role_rank('admin') and not coalesce((select is_external from public.workspace_members where workspace_id = clients.workspace_id and user_id = auth.uid()), false));

-- Existing tables: shared access beside the owner policies
drop policy if exists "Workspace shared project select" on public.projects;
create policy "Workspace shared project select" on public.projects
  for select to authenticated
  using (public.can_access_project(id, auth.uid()));

drop policy if exists "Workspace project insert" on public.projects;
create policy "Workspace project insert" on public.projects
  for insert to authenticated
  with check (
    workspace_id is not null
    and public.role_rank(public.workspace_role(workspace_id, auth.uid())) >= public.role_rank('editor')
    and not coalesce((select is_external from public.workspace_members where workspace_id = projects.workspace_id and user_id = auth.uid()), false)
  );

drop policy if exists "Workspace shared project update" on public.projects;
create policy "Workspace shared project update" on public.projects
  for update to authenticated
  using (
    public.can_access_project(id, auth.uid())
    and public.role_rank(public.workspace_role(workspace_id, auth.uid())) >= public.role_rank('editor')
  )
  with check (
    public.can_access_project(id, auth.uid())
    and public.role_rank(public.workspace_role(workspace_id, auth.uid())) >= public.role_rank('editor')
  );

drop policy if exists "Workspace clip select" on public.clips;
create policy "Workspace clip select" on public.clips
  for select to authenticated
  using (public.can_access_project(project_id, auth.uid()));

drop policy if exists "Workspace job select" on public.jobs;
create policy "Workspace job select" on public.jobs
  for select to authenticated
  using (public.can_access_project(project_id, auth.uid()));

drop policy if exists "Workspace job insert" on public.jobs;
create policy "Workspace job insert" on public.jobs
  for insert to authenticated
  with check (
    public.can_access_project(project_id, auth.uid())
    and (
      (select user_id from public.projects where id = project_id) = auth.uid()
      or public.role_rank(public.workspace_role((select workspace_id from public.projects where id = project_id), auth.uid())) >= public.role_rank('editor')
    )
  );

drop policy if exists "Workspace job update" on public.jobs;
create policy "Workspace job update" on public.jobs
  for update to authenticated
  using (
    public.can_access_project(project_id, auth.uid())
    and public.role_rank(public.workspace_role((select workspace_id from public.projects where id = project_id), auth.uid())) >= public.role_rank('editor')
  )
  with check (public.can_access_project(project_id, auth.uid()));

drop policy if exists "Workspace edit select" on public.studio_clip_edits;
create policy "Workspace edit select" on public.studio_clip_edits
  for select to authenticated
  using (public.can_access_project(project_id, auth.uid()));

drop policy if exists "Workspace edit insert" on public.studio_clip_edits;
create policy "Workspace edit insert" on public.studio_clip_edits
  for insert to authenticated
  with check (
    public.can_access_project(project_id, auth.uid())
    and public.role_rank(public.workspace_role((select workspace_id from public.projects where id = project_id), auth.uid())) >= public.role_rank('editor')
  );

drop policy if exists "Workspace edit update" on public.studio_clip_edits;
create policy "Workspace edit update" on public.studio_clip_edits
  for update to authenticated
  using (
    public.can_access_project(project_id, auth.uid())
    and public.role_rank(public.workspace_role((select workspace_id from public.projects where id = project_id), auth.uid())) >= public.role_rank('editor')
  )
  with check (public.can_access_project(project_id, auth.uid()));

-- Collaborators
drop policy if exists "Project collaborators read" on public.project_collaborators;
create policy "Project collaborators read" on public.project_collaborators
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.role_rank(public.workspace_role((select workspace_id from public.projects where id = project_id), auth.uid())) >= public.role_rank('admin')
    or (select user_id from public.projects where id = project_id) = auth.uid()
  );

drop policy if exists "Project collaborators manage" on public.project_collaborators;
create policy "Project collaborators manage" on public.project_collaborators
  for all to authenticated
  using (
    (select user_id from public.projects where id = project_id) = auth.uid()
    or public.role_rank(public.workspace_role((select workspace_id from public.projects where id = project_id), auth.uid())) >= public.role_rank('admin')
  )
  with check (
    (select user_id from public.projects where id = project_id) = auth.uid()
    or public.role_rank(public.workspace_role((select workspace_id from public.projects where id = project_id), auth.uid())) >= public.role_rank('admin')
  );

-- Activity
drop policy if exists "Workspace activity read" on public.project_activity;
create policy "Workspace activity read" on public.project_activity
  for select to authenticated
  using (
    (workspace_id is not null and public.workspace_role(workspace_id, auth.uid()) is not null
     and (project_id is null or public.can_access_project(project_id, auth.uid())))
    or (project_id is not null and public.can_access_project(project_id, auth.uid()))
  );

drop policy if exists "Workspace activity insert own" on public.project_activity;
create policy "Workspace activity insert own" on public.project_activity
  for insert to authenticated
  with check (actor_id = auth.uid());

-- Comments
drop policy if exists "Project comments read" on public.studio_comments;
create policy "Project comments read" on public.studio_comments
  for select to authenticated
  using (public.can_access_project(project_id, auth.uid()));

drop policy if exists "Project comments insert reviewers" on public.studio_comments;
create policy "Project comments insert reviewers" on public.studio_comments
  for insert to authenticated
  with check (
    author_id = auth.uid()
    and public.can_access_project(project_id, auth.uid())
    and public.role_rank(public.workspace_role((select workspace_id from public.projects where id = project_id), auth.uid())) >= public.role_rank('reviewer')
  );

drop policy if exists "Project comments moderate" on public.studio_comments;
create policy "Project comments moderate" on public.studio_comments
  for update to authenticated
  using (
    author_id = auth.uid()
    or public.role_rank(public.workspace_role((select workspace_id from public.projects where id = project_id), auth.uid())) >= public.role_rank('admin')
  )
  with check (public.can_access_project(project_id, auth.uid()));

drop policy if exists "Project comments delete own or admin" on public.studio_comments;
create policy "Project comments delete own or admin" on public.studio_comments
  for delete to authenticated
  using (
    author_id = auth.uid()
    or public.role_rank(public.workspace_role((select workspace_id from public.projects where id = project_id), auth.uid())) >= public.role_rank('admin')
  );

-- Reviews
drop policy if exists "Review requests read involved" on public.review_requests;
create policy "Review requests read involved" on public.review_requests
  for select to authenticated
  using (
    requested_by = auth.uid()
    or assignee_id = auth.uid()
    or (select user_id from public.projects where id = project_id) = auth.uid()
    or public.role_rank(public.workspace_role(workspace_id, auth.uid())) >= public.role_rank('admin')
  );

drop policy if exists "Review requests create editors" on public.review_requests;
create policy "Review requests create editors" on public.review_requests
  for insert to authenticated
  with check (
    requested_by = auth.uid()
    and public.can_access_project(project_id, auth.uid())
    and public.role_rank(public.workspace_role((select workspace_id from public.projects where id = project_id), auth.uid())) >= public.role_rank('editor')
  );

drop policy if exists "Review requests decide assignee or admin" on public.review_requests;
create policy "Review requests decide assignee or admin" on public.review_requests
  for update to authenticated
  using (
    assignee_id = auth.uid()
    or public.role_rank(public.workspace_role(workspace_id, auth.uid())) >= public.role_rank('admin')
  )
  with check (
    assignee_id = auth.uid()
    or public.role_rank(public.workspace_role(workspace_id, auth.uid())) >= public.role_rank('admin')
  );

-- Notifications and preferences
drop policy if exists "Notifications own read" on public.notifications;
create policy "Notifications own read" on public.notifications
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Notifications own update" on public.notifications;
create policy "Notifications own update" on public.notifications
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Notification preferences own all" on public.notification_preferences;
create policy "Notification preferences own all" on public.notification_preferences
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Workspace brand profiles
drop policy if exists "Workspace brand profiles read" on public.workspace_brand_profiles;
create policy "Workspace brand profiles read" on public.workspace_brand_profiles
  for select to authenticated
  using (public.workspace_role(workspace_id, auth.uid()) is not null);

drop policy if exists "Workspace brand profiles manage editors" on public.workspace_brand_profiles;
create policy "Workspace brand profiles manage editors" on public.workspace_brand_profiles
  for all to authenticated
  using (
    public.role_rank(public.workspace_role(workspace_id, auth.uid())) >= public.role_rank('editor')
    and not coalesce((select is_external from public.workspace_members where workspace_id = workspace_brand_profiles.workspace_id and user_id = auth.uid()), false)
  )
  with check (
    public.role_rank(public.workspace_role(workspace_id, auth.uid())) >= public.role_rank('editor')
    and not coalesce((select is_external from public.workspace_members where workspace_id = workspace_brand_profiles.workspace_id and user_id = auth.uid()), false)
  );

-- Shared brand-asset storage: workspaces/<uuid>/brand-kit/<file>
drop policy if exists "ClipForge workspace brand assets select" on storage.objects;
create policy "ClipForge workspace brand assets select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'brand-assets'
    and public.storage_workspace_id(name) is not null
    and public.workspace_role(public.storage_workspace_id(name), auth.uid()) is not null
  );

drop policy if exists "ClipForge workspace brand assets insert" on storage.objects;
create policy "ClipForge workspace brand assets insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'brand-assets'
    and public.storage_workspace_id(name) is not null
    and public.role_rank(public.workspace_role(public.storage_workspace_id(name), auth.uid())) >= public.role_rank('editor')
    and not coalesce((select is_external from public.workspace_members where workspace_id = public.storage_workspace_id(name) and user_id = auth.uid()), false)
  );

drop policy if exists "ClipForge workspace brand assets update" on storage.objects;
create policy "ClipForge workspace brand assets update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'brand-assets'
    and public.storage_workspace_id(name) is not null
    and public.role_rank(public.workspace_role(public.storage_workspace_id(name), auth.uid())) >= public.role_rank('editor')
  )
  with check (
    bucket_id = 'brand-assets'
    and public.storage_workspace_id(name) is not null
    and public.role_rank(public.workspace_role(public.storage_workspace_id(name), auth.uid())) >= public.role_rank('editor')
  );

drop policy if exists "ClipForge workspace brand assets delete" on storage.objects;
create policy "ClipForge workspace brand assets delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'brand-assets'
    and public.storage_workspace_id(name) is not null
    and public.role_rank(public.workspace_role(public.storage_workspace_id(name), auth.uid())) >= public.role_rank('editor')
  );


commit;
