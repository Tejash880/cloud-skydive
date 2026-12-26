-- ============================================================================
-- Cloud Skydive — Supabase Postgres Schema & Row-Level Security (RLS)
-- Region recommendation: Singapore (ap-southeast-1) co-located with E2B.
-- Security rule: auth_vault_entries stores ONLY AES-256-GCM ciphertext, IV,
-- and authentication tag. Plaintext passwords NEVER enter Postgres or LLM logs.
-- ============================================================================

create extension if not exists "pgcrypto";

create table if not exists public.skydive_sessions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    sandbox_id text,
    sandbox_region text not null default 'ap-southeast-1',
    sandbox_template text not null default 'personal-skydive-2vcpu-4gb',
    mode text not null check (mode in ('ptt_lean', 'gemini_live_1', 'gpt_live_1_2_audio', 'gpt_live_1_2_video', 'max_accuracy')),
    status text not null check (status in ('running', 'paused', 'rolling_over', 'terminated')) default 'running',
    active_seconds integer not null default 0,
    last_heartbeat_at timestamptz not null default now(),
    last_rollover_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table if not exists public.action_audit_logs (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    session_id uuid not null references public.skydive_sessions(id) on delete cascade,
    control_layer text not null check (control_layer in ('instant_grammar', 'layer1_cdp', 'layer2_atspi', 'layer3_vision')),
    action_type text not null,
    target_origin text,
    verification_step text check (verification_step in ('structural_delta', 'phash_diff', 'decisions_api', 'visual_reground')),
    model_used text,
    latency_ms numeric(10, 2),
    succeeded boolean not null,
    error_message text,
    created_at timestamptz not null default now()
);

create table if not exists public.safety_events (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    session_id uuid references public.skydive_sessions(id) on delete set null,
    tier text not null check (tier in ('tier0', 'tier1', 'tier2', 'tier3')),
    verdict text not null check (verdict in ('allow', 'sanitize', 'flag', 'block', 'reviewing', 'abort')),
    latency_ms numeric(10, 2) not null,
    rule_or_classifier text not null,
    summary text not null,
    removed_char_count integer not null default 0,
    created_at timestamptz not null default now()
);

create table if not exists public.reviewing_gate_requests (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    session_id uuid not null references public.skydive_sessions(id) on delete cascade,
    action_type text not null check (action_type in ('send_message', 'submit_payment', 'delete_file', 'shell_write', 'file_upload', 'auth_login')),
    target_origin text,
    summary text not null,
    risk_level text not null check (risk_level in ('high', 'critical')),
    status text not null check (status in ('REVIEWING', 'APPROVED', 'DENIED', 'EXPIRED', 'ABORTED')) default 'REVIEWING',
    clearance_source text check (clearance_source in ('physical_browser_click', 'auto_timeout_60s', 'wss_abort')),
    nonce_hash text not null,
    expires_at timestamptz not null,
    resolved_at timestamptz,
    created_at timestamptz not null default now()
);

create table if not exists public.cost_ledger (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    session_id uuid references public.skydive_sessions(id) on delete set null,
    provider text not null check (provider in ('e2b', 'openai', 'anthropic', 'google', 'railway', 'fly', 'lakera')),
    model_or_sku text not null,
    input_tokens integer not null default 0,
    cached_tokens integer not null default 0,
    output_tokens integer not null default 0,
    active_minutes numeric(10, 3) not null default 0,
    estimated_usd numeric(12, 6) not null,
    inr_rate numeric(8, 2) not null default 92.86,
    created_at timestamptz not null default now()
);

create table if not exists public.auth_vault_entries (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    alias text not null,
    allowed_origin text not null,
    ciphertext_b64 text not null,
    iv_b64 text not null,
    auth_tag_b64 text not null,
    key_version integer not null default 1,
    last_used_at timestamptz,
    created_at timestamptz not null default now(),
    unique (user_id, alias)
);

-- Indexes for low-latency dashboard reads and 15-minute orphan sweeper
create index if not exists idx_sessions_status_heartbeat on public.skydive_sessions(status, last_heartbeat_at);
create index if not exists idx_safety_events_session_created on public.safety_events(session_id, created_at desc);
create index if not exists idx_cost_ledger_user_created on public.cost_ledger(user_id, created_at desc);

-- Strict Row-Level Security (single-user isolation)
alter table public.skydive_sessions enable row level security;
alter table public.action_audit_logs enable row level security;
alter table public.safety_events enable row level security;
alter table public.reviewing_gate_requests enable row level security;
alter table public.cost_ledger enable row level security;
alter table public.auth_vault_entries enable row level security;

create policy "users_manage_own_sessions" on public.skydive_sessions
    for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "users_manage_own_audit_logs" on public.action_audit_logs
    for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "users_manage_own_safety_events" on public.safety_events
    for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "users_manage_own_gate_requests" on public.reviewing_gate_requests
    for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "users_manage_own_cost_ledger" on public.cost_ledger
    for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "users_manage_own_vault_entries" on public.auth_vault_entries
    for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
