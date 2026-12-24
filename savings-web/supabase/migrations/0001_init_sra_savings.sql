-- โครงสร้างฐานข้อมูล SRA Savings (ใช้กับโปรเจกต์ Supabase "sra-savings" แล้ว)
-- ไม่มีรายชื่อหรือข้อมูลการเงินในไฟล์นี้ เพราะที่เก็บโค้ดเป็นสาธารณะ
create table public.app_settings (key text primary key, value text);
create table public.career_groups (
  id text primary key, name text not null, icon text, location text, description text,
  monthly_share numeric, savings_goal numeric, active boolean not null default true, sort_order int,
  created_at timestamptz default now(), updated_at timestamptz default now());
create table public.staff_users (
  id text primary key, username text not null, name text not null, role text not null check (role in ('admin','officer')),
  group_id text references public.career_groups(id) deferrable initially deferred,
  password_hash text, salt text, active boolean not null default true, last_login timestamptz, created_at timestamptz default now());
create unique index staff_users_username_key on public.staff_users (lower(username));
create index staff_users_group_idx on public.staff_users (group_id);
create table public.members (
  id text primary key, member_no text not null, name text not null, phone text,
  group_id text not null references public.career_groups(id) deferrable initially deferred,
  join_date date, occupation text, income numeric, expense numeric, savings_goal numeric, note text,
  pin_hash text, salt text, active boolean not null default true, last_login timestamptz,
  created_at timestamptz default now(), updated_at timestamptz default now());
create unique index members_member_no_key on public.members (lower(member_no));
create index members_group_idx on public.members (group_id);
create table public.savings (
  id text primary key, member_id text not null references public.members(id) deferrable initially deferred,
  group_id text references public.career_groups(id) deferrable initially deferred,
  date date not null, type text not null check (type in ('deposit','withdraw')), amount numeric not null check (amount > 0),
  note text, recorded_by text, created_at timestamptz default now(), updated_at timestamptz default now(),
  account text not null default 'savings' check (account in ('savings','hajj')), ref text);
create unique index savings_ref_key on public.savings (ref) where ref is not null;
create index savings_member_idx on public.savings (member_id, date);
create index savings_group_idx on public.savings (group_id);
create table public.ledger (
  id text primary key, group_id text not null references public.career_groups(id) deferrable initially deferred,
  date date not null, type text not null check (type in ('income','expense')), category text, amount numeric not null check (amount > 0),
  note text, recorded_by text, created_at timestamptz default now(), updated_at timestamptz default now());
create index ledger_group_idx on public.ledger (group_id, date);
create table public.debts (
  id text primary key, member_id text not null references public.members(id) deferrable initially deferred,
  group_id text references public.career_groups(id) deferrable initially deferred,
  creditor text not null, kind text, principal numeric not null check (principal > 0), rate numeric, monthly_payment numeric, start_date date,
  status text not null default 'active' check (status in ('active','closed')), note text, created_by text,
  created_at timestamptz default now(), updated_at timestamptz default now());
create index debts_member_idx on public.debts (member_id);
create index debts_group_idx on public.debts (group_id);
create table public.debt_payments (
  id text primary key, debt_id text not null references public.debts(id) deferrable initially deferred,
  member_id text not null references public.members(id) deferrable initially deferred,
  group_id text references public.career_groups(id) deferrable initially deferred,
  date date not null, amount numeric not null check (amount > 0), note text, recorded_by text, created_at timestamptz default now());
create index debt_payments_debt_idx on public.debt_payments (debt_id);
create index debt_payments_member_idx on public.debt_payments (member_id);
create index debt_payments_group_idx on public.debt_payments (group_id);
create table public.counsel (
  id text primary key, member_id text not null references public.members(id) deferrable initially deferred,
  group_id text references public.career_groups(id) deferrable initially deferred,
  date date, topic text, advice text, next_date date, counselor text, created_at timestamptz default now());
create index counsel_member_idx on public.counsel (member_id);
create index counsel_group_idx on public.counsel (group_id);
create table public.faq (id text primary key, keywords text, question text not null, answer text not null, sort_order int, active boolean not null default true);
create table public.chat_log (id text primary key, "time" timestamptz not null default now(), who text, role text, question text, source text);
create index chat_log_time_idx on public.chat_log ("time" desc);
create table public.survey_questions (
  id text primary key, section text, code text, text text not null, type text not null, options text, required boolean not null default false,
  stages text not null default 'both', sort_order int, active boolean not null default true, created_at timestamptz default now(), updated_at timestamptz default now());
create table public.survey_responses (
  id text primary key, member_id text not null references public.members(id) deferrable initially deferred,
  group_id text references public.career_groups(id) deferrable initially deferred,
  stage text not null check (stage in ('pre','post')), date date, answers jsonb not null default '{}'::jsonb, recorded_by text,
  created_at timestamptz default now(), updated_at timestamptz default now(), unique (member_id, stage));
create index survey_responses_group_idx on public.survey_responses (group_id);
create table public.app_cache (key text primary key, value text not null, expires_at timestamptz not null);
create index app_cache_expires_idx on public.app_cache (expires_at);
create table public.app_secrets (key text primary key, value text not null);

-- ปิดการเข้าถึงตรงจากอินเทอร์เน็ต: เปิดได้เฉพาะผ่าน Edge Function "api"
do $$ declare t text; begin
  foreach t in array array['app_settings','career_groups','staff_users','members','savings','ledger','debts','debt_payments','counsel','faq','chat_log','survey_questions','survey_responses','app_cache','app_secrets'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
