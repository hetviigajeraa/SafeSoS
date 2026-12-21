-- Agent lifecycle and tool trace, richer approvals, isolation intelligence, advisory scope.
-- Additive only: no existing rows are rewritten except to keep old statuses valid.

-- Lifecycle: requested -> running -> succeeded (completed) | failed | requires_approval
alter table public.agent_executions drop constraint agent_executions_status_check;
alter table public.agent_executions add constraint agent_executions_status_check
  check (status in ('requested','running','succeeded','failed','requires_approval'));
alter table public.agent_executions
  add column tools jsonb not null default '[]',          -- every permitted tool the run called, in order
  add column approval_ids jsonb not null default '[]',   -- approval requests this run opened
  add column started_at timestamptz;

-- Approvals: preparedness actions from the risk agent, a third decision ("needs more review"),
-- and the context an operator needs to judge consequences.
alter table public.approval_requests drop constraint approval_requests_kind_check;
alter table public.approval_requests add constraint approval_requests_kind_check
  check (kind in ('responder_assignment','critical_escalation','public_advisory','preparedness_action'));
alter table public.approval_requests
  add column execution_id uuid references public.agent_executions(id) on delete set null,
  add column affected_area text,
  add column consequences jsonb not null default '[]',
  add column review_requested_by uuid references auth.users(id) on delete set null,
  add column review_requested_at timestamptz,
  add column review_note text;

-- Community isolation, stored with each assessment so history can be compared.
alter table public.risk_assessments add column isolation jsonb;

-- Advisory scope chosen by the authority.
alter table public.advisory_records
  add column audience text not null default 'residents',
  add column languages jsonb not null default '["en","hi","mr"]',
  add column hazard_kind text;
