-- ClipForge Phase 14: marketplace and creator ecosystem.
--
-- ADDITIVE migration. Apply in order after workspace_phase10.sql,
-- developer_platform_phase12.sql and billing_phase13.sql, after taking a
-- backup. Existing Studio/agent/billing flows are untouched.
--
-- Resource payloads (validated JSON data, NEVER executable code) live in
-- marketplace_resource_payloads with RLS enabled and NO grants for
-- anon/authenticated: paid payloads are only readable through the
-- server-side entitlement-checked services. RLS below is owner-scoped for
-- installations/purchases/reviews; all writes go through server services
-- using the service role. Rollback: stop using marketplace routes; tables
-- are additive and seeded payloads duplicate in-code catalogues.

begin;

create table if not exists public.marketplace_creators (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z][a-z0-9-]{1,60}$'),
  display_name text not null check (char_length(display_name) between 1 and 80),
  bio text check (bio is null or char_length(bio) <= 500),
  kind text not null default 'user' check (kind in ('official', 'user')),
  is_verified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind = 'official' or user_id is not null)
);

create table if not exists public.marketplace_resources (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z][a-z0-9-]{1,80}$'),
  name text not null check (char_length(name) between 1 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  category text not null check (category in (
    'editing_preset','caption_style','brand_kit','export_config','agent_workflow',
    'ai_clipping_profile','broll_package','motion_graphics','intro_outro',
    'remotion_template','automation_integration')),
  tags text[] not null default array[]::text[],
  creator_id uuid not null references public.marketplace_creators(id) on delete restrict,
  status text not null default 'draft' check (status in ('draft','pending_review','published','withdrawn','rejected')),
  pricing_model text not null default 'free' check (pricing_model in ('free','one_time','subscription_included')),
  price_minor integer check (price_minor is null or price_minor >= 0),
  currency text not null default 'NGN' check (char_length(currency) = 3),
  schema_version integer not null default 1 check (schema_version >= 1),
  required_capabilities text[] not null default array[]::text[],
  license text not null default '' check (char_length(license) <= 300),
  featured boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (pricing_model <> 'one_time' or (price_minor is not null and price_minor > 0))
);
create index if not exists marketplace_resources_category_idx
  on public.marketplace_resources (category, status, published_at desc);

create table if not exists public.marketplace_resource_versions (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references public.marketplace_resources(id) on delete cascade,
  version text not null check (version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  payload_sha256 text not null check (char_length(payload_sha256) = 64),
  changelog text check (changelog is null or char_length(changelog) <= 2000),
  compatibility jsonb not null default '{}'::jsonb,
  status text not null default 'pending_review' check (status in ('pending_review','published','withdrawn')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (resource_id, version)
);

create table if not exists public.marketplace_resource_payloads (
  version_id uuid primary key references public.marketplace_resource_versions(id) on delete cascade,
  payload jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.marketplace_installations (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references public.marketplace_resources(id) on delete cascade,
  version_id uuid not null references public.marketplace_resource_versions(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid,
  status text not null default 'active' check (status in ('active','uninstalled','revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists marketplace_inst_one_personal_idx
  on public.marketplace_installations (user_id, resource_id) where workspace_id is null and status = 'active';
create unique index if not exists marketplace_inst_one_workspace_idx
  on public.marketplace_installations (workspace_id, resource_id) where workspace_id is not null and status = 'active';

create table if not exists public.marketplace_purchases (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references public.marketplace_resources(id) on delete restrict,
  version_id uuid not null references public.marketplace_resource_versions(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid,
  payment_transaction_id uuid references public.payment_transactions(id) on delete set null,
  provider text check (provider is null or provider in ('paystack','flutterwave')),
  provider_reference text,
  amount_minor integer not null default 0 check (amount_minor >= 0),
  currency text not null default 'NGN' check (char_length(currency) = 3),
  commission_bps integer not null default 0 check (commission_bps between 0 and 10000),
  creator_revenue_minor integer not null default 0 check (creator_revenue_minor >= 0),
  platform_revenue_minor integer not null default 0 check (platform_revenue_minor >= 0),
  status text not null default 'pending' check (status in ('pending','completed','failed','refunded')),
  provider_status text,
  dedupe_key text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists marketplace_purchases_provider_ref_idx
  on public.marketplace_purchases (provider, provider_reference) where provider_reference is not null;
create index if not exists marketplace_purchases_user_idx
  on public.marketplace_purchases (user_id, created_at desc);

create table if not exists public.marketplace_reviews (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references public.marketplace_resources(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  purchase_id uuid references public.marketplace_purchases(id) on delete set null,
  rating integer not null check (rating between 1 and 5),
  body text check (body is null or char_length(body) <= 1000),
  status text not null default 'published' check (status in ('published','hidden','reported')),
  creator_response text check (creator_response is null or char_length(creator_response) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, resource_id)
);

create table if not exists public.marketplace_moderation_records (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid references public.marketplace_resources(id) on delete cascade,
  version_id uuid references public.marketplace_resource_versions(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (char_length(action) between 1 and 40),
  reason text check (reason is null or char_length(reason) <= 500),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Seed: official resources derived from the existing in-code catalogues
-- (7 editing presets + 4 agent workflow templates). No ratings/downloads.
-- ---------------------------------------------------------------------------
insert into public.marketplace_creators (id, user_id, slug, display_name, bio, kind, is_verified)
values ('fdea73b7-9ed1-5ed7-9438-3eae92018a81', null, 'clipforge', 'ClipForge Official', 'Official ClipForge resources maintained by the ClipForge team.', 'official', true)
on conflict (slug) do nothing;
insert into public.marketplace_resources (id, slug, name, description, category, tags, creator_id, status, pricing_model, currency, schema_version, required_capabilities, license, featured, published_at)
values ('313b25f2-e02a-5d5d-88a5-d6c99b381882', 'official-podcast', 'Podcast editing preset', 'Official ClipForge podcast editing preset: karaoke captions (bottom), fade transitions, loudness -16 LUFS target, zoom intensity 0.15.', 'editing_preset', array['official','podcast']::text[], 'fdea73b7-9ed1-5ed7-9438-3eae92018a81', 'published', 'free', 'NGN', 1, array['studio']::text[], 'ClipForge official resource', true, now())
on conflict (slug) do nothing;
insert into public.marketplace_resource_versions (id, resource_id, version, payload_sha256, changelog, compatibility, status, published_at)
values ('c2581f76-ac11-598c-9563-0b0489781009', '313b25f2-e02a-5d5d-88a5-d6c99b381882', '1.0.0', '1617ded49de2bba1f34625c11abc2d7a49098ce24fa131786650504308d00ea4', 'Initial official release.', '{"min_client_version": "1.0.0", "capabilities": ["studio"]}'::jsonb, 'published', now())
on conflict (resource_id, version) do nothing;
insert into public.marketplace_resource_payloads (version_id, payload)
values ('c2581f76-ac11-598c-9563-0b0489781009', '{"presetId": "podcast", "captionStyle": "karaoke", "captionPosition": "bottom", "transition": "fade", "transitionDuration": 0.4, "audioCleanup": true, "audioLoudnessTarget": -16, "audioNoiseReduction": true, "zoomIntensity": 0.15, "calloutsEnabled": false, "removePauses": true}'::jsonb)
on conflict (version_id) do nothing;
insert into public.marketplace_resources (id, slug, name, description, category, tags, creator_id, status, pricing_model, currency, schema_version, required_capabilities, license, featured, published_at)
values ('334964e7-f722-51c3-899f-6f5840bc6ccb', 'official-interview', 'Interview editing preset', 'Official ClipForge interview editing preset: bold captions (bottom), none transitions, loudness -16 LUFS target, zoom intensity 0.1.', 'editing_preset', array['official','interview']::text[], 'fdea73b7-9ed1-5ed7-9438-3eae92018a81', 'published', 'free', 'NGN', 1, array['studio']::text[], 'ClipForge official resource', true, now())
on conflict (slug) do nothing;
insert into public.marketplace_resource_versions (id, resource_id, version, payload_sha256, changelog, compatibility, status, published_at)
values ('386b2b03-ff8c-5ff0-b06f-fbd4734eb82d', '334964e7-f722-51c3-899f-6f5840bc6ccb', '1.0.0', '01ef125364b74f9371897d45fb98969ac452bdd17c25ebdfe9ee1511eeed31a1', 'Initial official release.', '{"min_client_version": "1.0.0", "capabilities": ["studio"]}'::jsonb, 'published', now())
on conflict (resource_id, version) do nothing;
insert into public.marketplace_resource_payloads (version_id, payload)
values ('386b2b03-ff8c-5ff0-b06f-fbd4734eb82d', '{"presetId": "interview", "captionStyle": "bold", "captionPosition": "bottom", "transition": "none", "transitionDuration": 0, "audioCleanup": true, "audioLoudnessTarget": -16, "audioNoiseReduction": true, "zoomIntensity": 0.1, "calloutsEnabled": true, "removePauses": false}'::jsonb)
on conflict (version_id) do nothing;
insert into public.marketplace_resources (id, slug, name, description, category, tags, creator_id, status, pricing_model, currency, schema_version, required_capabilities, license, featured, published_at)
values ('dfd1a8d8-ad90-57aa-abb7-cc050f2e6bcb', 'official-educational', 'Educational editing preset', 'Official ClipForge educational editing preset: karaoke captions (bottom), fade transitions, loudness -16 LUFS target, zoom intensity 0.25.', 'editing_preset', array['official','educational']::text[], 'fdea73b7-9ed1-5ed7-9438-3eae92018a81', 'published', 'free', 'NGN', 1, array['studio']::text[], 'ClipForge official resource', true, now())
on conflict (slug) do nothing;
insert into public.marketplace_resource_versions (id, resource_id, version, payload_sha256, changelog, compatibility, status, published_at)
values ('32b0bb42-e9cb-5803-b329-a156f7275806', 'dfd1a8d8-ad90-57aa-abb7-cc050f2e6bcb', '1.0.0', '0a398ac030239d9a46eb19dd751561f6ae3efabfd0283180655cda14f34cb174', 'Initial official release.', '{"min_client_version": "1.0.0", "capabilities": ["studio"]}'::jsonb, 'published', now())
on conflict (resource_id, version) do nothing;
insert into public.marketplace_resource_payloads (version_id, payload)
values ('32b0bb42-e9cb-5803-b329-a156f7275806', '{"presetId": "educational", "captionStyle": "karaoke", "captionPosition": "bottom", "transition": "fade", "transitionDuration": 0.3, "audioCleanup": true, "audioLoudnessTarget": -16, "audioNoiseReduction": true, "zoomIntensity": 0.25, "calloutsEnabled": true, "removePauses": true}'::jsonb)
on conflict (version_id) do nothing;
insert into public.marketplace_resources (id, slug, name, description, category, tags, creator_id, status, pricing_model, currency, schema_version, required_capabilities, license, featured, published_at)
values ('bacb65ea-68c8-52ae-8124-553bb9bdaa9f', 'official-documentary', 'Documentary editing preset', 'Official ClipForge documentary editing preset: minimal captions (bottom), fade transitions, loudness -18 LUFS target, zoom intensity 0.2.', 'editing_preset', array['official','documentary']::text[], 'fdea73b7-9ed1-5ed7-9438-3eae92018a81', 'published', 'free', 'NGN', 1, array['studio']::text[], 'ClipForge official resource', true, now())
on conflict (slug) do nothing;
insert into public.marketplace_resource_versions (id, resource_id, version, payload_sha256, changelog, compatibility, status, published_at)
values ('d1202060-8185-556b-8d1e-83f100179b3e', 'bacb65ea-68c8-52ae-8124-553bb9bdaa9f', '1.0.0', '789d9a570fc4386b5980d6b8e132dbbbcd631ae2235c0ee9e712a19f508f82af', 'Initial official release.', '{"min_client_version": "1.0.0", "capabilities": ["studio"]}'::jsonb, 'published', now())
on conflict (resource_id, version) do nothing;
insert into public.marketplace_resource_payloads (version_id, payload)
values ('d1202060-8185-556b-8d1e-83f100179b3e', '{"presetId": "documentary", "captionStyle": "minimal", "captionPosition": "bottom", "transition": "fade", "transitionDuration": 0.8, "audioCleanup": true, "audioLoudnessTarget": -18, "audioNoiseReduction": true, "zoomIntensity": 0.2, "calloutsEnabled": true, "removePauses": false}'::jsonb)
on conflict (version_id) do nothing;
insert into public.marketplace_resources (id, slug, name, description, category, tags, creator_id, status, pricing_model, currency, schema_version, required_capabilities, license, featured, published_at)
values ('f868b009-a855-50b0-9588-6c28d4ff6047', 'official-business', 'Business editing preset', 'Official ClipForge business editing preset: bold captions (bottom), fade transitions, loudness -16 LUFS target, zoom intensity 0.35.', 'editing_preset', array['official','business']::text[], 'fdea73b7-9ed1-5ed7-9438-3eae92018a81', 'published', 'free', 'NGN', 1, array['studio']::text[], 'ClipForge official resource', true, now())
on conflict (slug) do nothing;
insert into public.marketplace_resource_versions (id, resource_id, version, payload_sha256, changelog, compatibility, status, published_at)
values ('ef6188ce-8fa1-5b08-97c0-35973ed205b7', 'f868b009-a855-50b0-9588-6c28d4ff6047', '1.0.0', 'b9a243c573300952a1d11e89ceb6b16a286d84e5f9fb51b483a03127e0d8447c', 'Initial official release.', '{"min_client_version": "1.0.0", "capabilities": ["studio"]}'::jsonb, 'published', now())
on conflict (resource_id, version) do nothing;
insert into public.marketplace_resource_payloads (version_id, payload)
values ('ef6188ce-8fa1-5b08-97c0-35973ed205b7', '{"presetId": "business", "captionStyle": "bold", "captionPosition": "bottom", "transition": "fade", "transitionDuration": 0.3, "audioCleanup": true, "audioLoudnessTarget": -16, "audioNoiseReduction": true, "zoomIntensity": 0.35, "calloutsEnabled": true, "removePauses": true}'::jsonb)
on conflict (version_id) do nothing;
insert into public.marketplace_resources (id, slug, name, description, category, tags, creator_id, status, pricing_model, currency, schema_version, required_capabilities, license, featured, published_at)
values ('a5a530d5-e025-56b3-90a5-a32aea673616', 'official-entertainment', 'Entertainment editing preset', 'Official ClipForge entertainment editing preset: karaoke captions (bottom), fade transitions, loudness -14 LUFS target, zoom intensity 0.55.', 'editing_preset', array['official','entertainment']::text[], 'fdea73b7-9ed1-5ed7-9438-3eae92018a81', 'published', 'free', 'NGN', 1, array['studio']::text[], 'ClipForge official resource', true, now())
on conflict (slug) do nothing;
insert into public.marketplace_resource_versions (id, resource_id, version, payload_sha256, changelog, compatibility, status, published_at)
values ('de7ee3a2-3d4f-530c-9f11-d064d91157df', 'a5a530d5-e025-56b3-90a5-a32aea673616', '1.0.0', 'b5aed7cb2777c9b82f75d48c85034a163ffc9016ff275742eec2559d9ccde3bd', 'Initial official release.', '{"min_client_version": "1.0.0", "capabilities": ["studio"]}'::jsonb, 'published', now())
on conflict (resource_id, version) do nothing;
insert into public.marketplace_resource_payloads (version_id, payload)
values ('de7ee3a2-3d4f-530c-9f11-d064d91157df', '{"presetId": "entertainment", "captionStyle": "karaoke", "captionPosition": "bottom", "transition": "fade", "transitionDuration": 0.25, "audioCleanup": true, "audioLoudnessTarget": -14, "audioNoiseReduction": true, "zoomIntensity": 0.55, "calloutsEnabled": true, "removePauses": true}'::jsonb)
on conflict (version_id) do nothing;
insert into public.marketplace_resources (id, slug, name, description, category, tags, creator_id, status, pricing_model, currency, schema_version, required_capabilities, license, featured, published_at)
values ('fa4d5be2-99d7-5c18-9a46-5cf0e7c32367', 'official-fast-paced', 'Fast-paced social editing preset', 'Official ClipForge fast-paced social editing preset: bold captions (bottom), fade transitions, loudness -14 LUFS target, zoom intensity 0.7.', 'editing_preset', array['official','fast-paced']::text[], 'fdea73b7-9ed1-5ed7-9438-3eae92018a81', 'published', 'free', 'NGN', 1, array['studio']::text[], 'ClipForge official resource', true, now())
on conflict (slug) do nothing;
insert into public.marketplace_resource_versions (id, resource_id, version, payload_sha256, changelog, compatibility, status, published_at)
values ('aeca81a9-1712-5aff-92a8-94004c930b16', 'fa4d5be2-99d7-5c18-9a46-5cf0e7c32367', '1.0.0', '6a62dd634b1e200a94621606e582ee523f73e3e08514f00ad6eec7c08f00db14', 'Initial official release.', '{"min_client_version": "1.0.0", "capabilities": ["studio"]}'::jsonb, 'published', now())
on conflict (resource_id, version) do nothing;
insert into public.marketplace_resource_payloads (version_id, payload)
values ('aeca81a9-1712-5aff-92a8-94004c930b16', '{"presetId": "fast-paced", "captionStyle": "bold", "captionPosition": "bottom", "transition": "fade", "transitionDuration": 0.15, "audioCleanup": true, "audioLoudnessTarget": -14, "audioNoiseReduction": true, "zoomIntensity": 0.7, "calloutsEnabled": true, "removePauses": true}'::jsonb)
on conflict (version_id) do nothing;
insert into public.marketplace_resources (id, slug, name, description, category, tags, creator_id, status, pricing_model, currency, schema_version, required_capabilities, license, featured, published_at)
values ('00ac8a8c-4f6f-5309-97ec-1d0dcb2f7dc9', 'official-clip_batch_manual', 'Clip batch — manual approval', 'Official ClipForge agent workflow template with manual approval policy.', 'agent_workflow', array['official','agent']::text[], 'fdea73b7-9ed1-5ed7-9438-3eae92018a81', 'published', 'free', 'NGN', 1, array['agent.workflows']::text[], 'ClipForge official resource', true, now())
on conflict (slug) do nothing;
insert into public.marketplace_resource_versions (id, resource_id, version, payload_sha256, changelog, compatibility, status, published_at)
values ('06c64980-e859-5a85-a064-42b5990701eb', '00ac8a8c-4f6f-5309-97ec-1d0dcb2f7dc9', '1.0.0', 'ffba4d603e4c729bb52972fa0e7ab8bd0732c280abd08a05b89caf4e344188e8', 'Initial official release.', '{"min_client_version": "1.0.0", "capabilities": ["agent.workflows"]}'::jsonb, 'published', now())
on conflict (resource_id, version) do nothing;
insert into public.marketplace_resource_payloads (version_id, payload)
values ('06c64980-e859-5a85-a064-42b5990701eb', '{"approval_policy": "manual", "generate_metadata": true, "render": true}'::jsonb)
on conflict (version_id) do nothing;
insert into public.marketplace_resources (id, slug, name, description, category, tags, creator_id, status, pricing_model, currency, schema_version, required_capabilities, license, featured, published_at)
values ('229ab281-366f-5ee6-bcb6-07b91d18a17e', 'official-clip_batch_pre_render', 'Clip batch — approve before render', 'Official ClipForge agent workflow template with pre_render approval policy.', 'agent_workflow', array['official','agent']::text[], 'fdea73b7-9ed1-5ed7-9438-3eae92018a81', 'published', 'free', 'NGN', 1, array['agent.workflows']::text[], 'ClipForge official resource', true, now())
on conflict (slug) do nothing;
insert into public.marketplace_resource_versions (id, resource_id, version, payload_sha256, changelog, compatibility, status, published_at)
values ('001198ba-bf7a-5294-941e-813acb5ddb1e', '229ab281-366f-5ee6-bcb6-07b91d18a17e', '1.0.0', 'bf2cd610e9492ffcc62ad742246bc90af51f2e77bc0d37cce55f5c0c0681ce45', 'Initial official release.', '{"min_client_version": "1.0.0", "capabilities": ["agent.workflows"]}'::jsonb, 'published', now())
on conflict (resource_id, version) do nothing;
insert into public.marketplace_resource_payloads (version_id, payload)
values ('001198ba-bf7a-5294-941e-813acb5ddb1e', '{"approval_policy": "pre_render", "generate_metadata": true, "render": true}'::jsonb)
on conflict (version_id) do nothing;
insert into public.marketplace_resources (id, slug, name, description, category, tags, creator_id, status, pricing_model, currency, schema_version, required_capabilities, license, featured, published_at)
values ('83148e28-4bda-59b9-8f54-d15d35c30d5f', 'official-clip_batch_pre_publish', 'Clip batch — approve before publishing prep', 'Official ClipForge agent workflow template with pre_publish approval policy.', 'agent_workflow', array['official','agent']::text[], 'fdea73b7-9ed1-5ed7-9438-3eae92018a81', 'published', 'free', 'NGN', 1, array['agent.workflows']::text[], 'ClipForge official resource', true, now())
on conflict (slug) do nothing;
insert into public.marketplace_resource_versions (id, resource_id, version, payload_sha256, changelog, compatibility, status, published_at)
values ('b9e0b083-136e-5987-8425-7c9b7b4f3ee9', '83148e28-4bda-59b9-8f54-d15d35c30d5f', '1.0.0', 'cffa13cea90a8c62340485883a8b05f72fe1aa612cbc627359fa6221a50c83df', 'Initial official release.', '{"min_client_version": "1.0.0", "capabilities": ["agent.workflows"]}'::jsonb, 'published', now())
on conflict (resource_id, version) do nothing;
insert into public.marketplace_resource_payloads (version_id, payload)
values ('b9e0b083-136e-5987-8425-7c9b7b4f3ee9', '{"approval_policy": "pre_publish", "generate_metadata": true, "render": true}'::jsonb)
on conflict (version_id) do nothing;
insert into public.marketplace_resources (id, slug, name, description, category, tags, creator_id, status, pricing_model, currency, schema_version, required_capabilities, license, featured, published_at)
values ('2f85d23f-ce81-5b6d-b2b2-04336b4f5bd0', 'official-metadata_refresh', 'Metadata refresh only', 'Official ClipForge agent workflow template with pre_publish approval policy.', 'agent_workflow', array['official','agent']::text[], 'fdea73b7-9ed1-5ed7-9438-3eae92018a81', 'published', 'free', 'NGN', 1, array['agent.workflows']::text[], 'ClipForge official resource', true, now())
on conflict (slug) do nothing;
insert into public.marketplace_resource_versions (id, resource_id, version, payload_sha256, changelog, compatibility, status, published_at)
values ('944ed20e-cfaf-50f0-90a5-2dd78047aceb', '2f85d23f-ce81-5b6d-b2b2-04336b4f5bd0', '1.0.0', 'bfaa53f2e30a36e13c1fd593461f62b2cd9fc2b5234cd4d3bb3a4f4caeb92605', 'Initial official release.', '{"min_client_version": "1.0.0", "capabilities": ["agent.workflows"]}'::jsonb, 'published', now())
on conflict (resource_id, version) do nothing;
insert into public.marketplace_resource_payloads (version_id, payload)
values ('944ed20e-cfaf-50f0-90a5-2dd78047aceb', '{"approval_policy": "pre_publish", "generate_metadata": true, "render": false}'::jsonb)
on conflict (version_id) do nothing;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.marketplace_creators enable row level security;
alter table public.marketplace_resources enable row level security;
alter table public.marketplace_resource_versions enable row level security;
alter table public.marketplace_resource_payloads enable row level security;
alter table public.marketplace_installations enable row level security;
alter table public.marketplace_purchases enable row level security;
alter table public.marketplace_reviews enable row level security;
alter table public.marketplace_moderation_records enable row level security;

revoke all on public.marketplace_resource_payloads, public.marketplace_moderation_records from anon, authenticated;
revoke all on public.marketplace_creators, public.marketplace_resources, public.marketplace_resource_versions,
  public.marketplace_installations, public.marketplace_purchases, public.marketplace_reviews from anon;

grant select on public.marketplace_creators, public.marketplace_resources, public.marketplace_resource_versions to authenticated;
grant select, insert, update, delete on public.marketplace_installations, public.marketplace_purchases, public.marketplace_reviews to authenticated;

create policy marketplace_creators_public_read on public.marketplace_creators
  for select to authenticated using (true);
create policy marketplace_resources_public_read on public.marketplace_resources
  for select to authenticated using (status = 'published' or exists (
    select 1 from public.marketplace_creators c where c.id = marketplace_resources.creator_id and c.user_id = auth.uid()));
create policy marketplace_versions_public_read on public.marketplace_resource_versions
  for select to authenticated using (status = 'published' or exists (
    select 1 from public.marketplace_resources r join public.marketplace_creators c on c.id = r.creator_id
    where r.id = marketplace_resource_versions.resource_id and c.user_id = auth.uid()));
create policy marketplace_installations_owner on public.marketplace_installations
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy marketplace_purchases_owner on public.marketplace_purchases
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy marketplace_reviews_owner on public.marketplace_reviews
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

commit;
