-- NAC — THE WORKSPACE: INTERNAL TASKS AND COMPANY MEMORY.
--
-- Nick, 29 November 2026: one company workspace. Open it, see today's jobs and
-- what needs attention, ask about a job, save an internal task, and keep a
-- searchable company memory.
--
-- Three tables, all ADDITIVE: nothing existing is touched. The workspace works
-- without them. It says "tasks are not set up yet" rather than pretending a
-- save landed, and every other part of the application is unaffected.
--
-- Row level security is ON with no policies: only the server (service role)
-- can read or write. The browser never talks to these tables directly; it goes
-- through /api/workspace, which requires an NAC staff sign-in.
--
-- To undo: the DROP statements at the foot of this file.

-- ── INTERNAL TASKS AND ACTION DRAFTS ────────────────────────────────────────
--
-- A task is something for NAC to do. A draft is a message or action written
-- down for Nick to send himself — it is NEVER sent from here. Nothing in this
-- table triggers a send, a purchase, a booking change or an accounting write.
create table if not exists public.nac_tasks (
  id           text primary key,
  kind         text not null default 'task',     -- task | draft
  title        text not null,
  detail       text,                             -- notes, or the draft's body
  channel      text,                             -- for a draft: email | sms | call | note
  status       text not null default 'open',     -- open | done | archived (draft: draft | done | archived)
  due_date     date,
  job_uuid     text,                             -- ServiceM8 job it belongs to, if any
  job_ref      text,                             -- the job number as NAC reads it
  source       text,                             -- where it came from: manual | assistant answer | job view
  created_by   text not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists nac_tasks_status_idx on public.nac_tasks (status, created_at desc);
create index if not exists nac_tasks_job_idx on public.nac_tasks (job_uuid);

-- ── COMPANY MEMORY ──────────────────────────────────────────────────────────
--
-- Every entry carries where it came from, the date of that source, and whether
-- Nick has approved it. A DRAFT is something somebody wrote down; an APPROVED
-- entry is company knowledge. The assistant may use both, and must say when it
-- is relying on one that is not approved. Nothing becomes approved by itself:
-- approval is a separate act, recorded with who and when.
create table if not exists public.nac_knowledge (
  id           text primary key,
  title        text not null,
  body         text not null,
  tags         text,                             -- comma separated
  source       text not null,                    -- e.g. "Nick, phone call with MMEM"
  source_date  date not null,
  status       text not null default 'draft',    -- draft | approved
  created_by   text not null,
  approved_by  text,
  approved_at  timestamptz,
  archived_at  timestamptz,                      -- archived entries stay, out of search and answers
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists nac_knowledge_status_idx on public.nac_knowledge (status, updated_at desc);

-- ── ONBOARDING PROGRESS ──────────────────────────────────────────────────────
--
-- One row per person per onboarding item they have finished. The documents
-- themselves are not stored here: they are NAC's own files and company memory.
create table if not exists public.nac_onboarding_progress (
  id           text primary key,                 -- <staff>|<item_id>
  staff        text not null,                    -- the signed-in email
  item_id      text not null,                    -- e.g. doc:ground-rules, kb:<entry id>
  completed_at timestamptz not null default now()
);
create index if not exists nac_onboarding_staff_idx on public.nac_onboarding_progress (staff);

-- ── Row level security ──────────────────────────────────────────────────────
alter table public.nac_tasks enable row level security;
alter table public.nac_knowledge enable row level security;
alter table public.nac_onboarding_progress enable row level security;

-- To undo:
--   drop table if exists public.nac_tasks;
--   drop table if exists public.nac_knowledge;
--   drop table if exists public.nac_onboarding_progress;
