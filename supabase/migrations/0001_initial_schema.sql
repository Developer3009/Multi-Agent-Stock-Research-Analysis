-- Stock Mind / Multi-Agent Stock Researcher
-- Initial Supabase Postgres schema + Row Level Security (RLS) policies
-- Matches Section 5 of the architecture specification.

create extension if not exists "pgcrypto";

create table if not exists public.research_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  ticker text not null,
  company_name text,
  market text not null default 'US',
  period_days integer not null check (period_days between 30 and 1825),
  status text not null check (status in ('queued', 'running', 'completed', 'partial', 'failed')),
  idempotency_key text,
  requested_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  error_code text,
  error_summary text,
  data_as_of timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_research_jobs_user_created
  on public.research_jobs(user_id, created_at desc);

create unique index if not exists idx_research_jobs_user_idem
  on public.research_jobs(user_id, idempotency_key)
  where idempotency_key is not null;

create table if not exists public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.research_jobs(id) on delete cascade,
  agent_name text not null,
  status text not null,
  input_summary jsonb not null default '{}'::jsonb,
  output_json jsonb not null default '{}'::jsonb,
  evidence_ids jsonb not null default '[]'::jsonb,
  warnings jsonb not null default '[]'::jsonb,
  started_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists idx_agent_runs_job on public.agent_runs(job_id);

create table if not exists public.source_documents (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.research_jobs(id) on delete cascade,
  provider text not null,
  source_type text not null,
  title text not null,
  source_url text not null,
  published_at timestamptz,
  retrieved_at timestamptz not null default now(),
  content_hash text not null,
  excerpt text,
  metadata jsonb not null default '{}'::jsonb,
  unique (job_id, source_url)
);

create index if not exists idx_source_documents_job on public.source_documents(job_id);

create table if not exists public.research_reports (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null unique references public.research_jobs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  report_json jsonb not null,
  markdown text not null,
  disclaimer text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_research_reports_user on public.research_reports(user_id, created_at desc);

create table if not exists public.saved_stocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  ticker text not null,
  created_at timestamptz not null default now(),
  unique (user_id, ticker)
);

create index if not exists idx_saved_stocks_user on public.saved_stocks(user_id);

create table if not exists public.market_cache (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  ticker text not null,
  range_key text not null,
  data_date date not null,
  payload jsonb not null,
  retrieved_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'valid',
  unique (provider, ticker, range_key, data_date)
);

-- Enable Row Level Security (RLS) on all user-owned tables
alter table public.research_jobs enable row level security;
alter table public.agent_runs enable row level security;
alter table public.source_documents enable row level security;
alter table public.research_reports enable row level security;
alter table public.saved_stocks enable row level security;

create policy "research_jobs_owner_all"
  on public.research_jobs
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "research_reports_owner_all"
  on public.research_reports
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "saved_stocks_owner_all"
  on public.saved_stocks
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "agent_runs_parent_job_owner_select"
  on public.agent_runs
  for select
  using (
    exists (
      select 1 from public.research_jobs j
      where j.id = agent_runs.job_id and j.user_id = auth.uid()
    )
  );

create policy "agent_runs_parent_job_owner_write"
  on public.agent_runs
  for insert
  with check (
    exists (
      select 1 from public.research_jobs j
      where j.id = agent_runs.job_id and j.user_id = auth.uid()
    )
  );

create policy "source_documents_parent_job_owner_select"
  on public.source_documents
  for select
  using (
    exists (
      select 1 from public.research_jobs j
      where j.id = source_documents.job_id and j.user_id = auth.uid()
    )
  );

create policy "source_documents_parent_job_owner_write"
  on public.source_documents
  for insert
  with check (
    exists (
      select 1 from public.research_jobs j
      where j.id = source_documents.job_id and j.user_id = auth.uid()
    )
  );
