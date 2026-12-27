-- Add Emergency Voice Intelligence Agent ('voice') to allowed agent execution names.
alter table public.agent_executions drop constraint agent_executions_agent_check;
alter table public.agent_executions add constraint agent_executions_agent_check
  check (agent in ('escape','triage','risk','offline','advisory','vision','voice'));
