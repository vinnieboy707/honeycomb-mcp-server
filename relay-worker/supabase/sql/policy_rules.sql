-- PURPOSE: Relay_policy_rules: the policy record for the relay, kept in Chronos.
-- relay_policy_rules: the policy record for the relay, kept in Chronos.
--
-- The rule ids are the same ids that test/regression.test.mjs prints and that
-- contract.json holds. One name works in GitHub, in Supabase and in the terminal.
--
-- Run in the Chronos project (cgahfflzotplqsanetbb), SQL editor, as owner.
-- Safe to run twice: every statement is guarded.

create table if not exists public.relay_policy_rules (
  id          text primary key,
  area        text not null,
  rule        text not null,
  enforced_by text not null default '',
  doc         text not null default '',
  active      boolean not null default true,
  updated_at  timestamptz not null default now()
);

comment on table public.relay_policy_rules is
  'One row per relay rule. enforced_by names the check or the code that holds it.';

-- Only the service role reads or writes this table. No policy means no access
-- for the anon and authenticated roles.
alter table public.relay_policy_rules enable row level security;
revoke all on public.relay_policy_rules from anon, authenticated;

-- The relay rules. R1 to R12 come from relay-worker/POLICY.md.
insert into public.relay_policy_rules (id, area, rule, enforced_by, doc) values
  ('R1', 'routes',   'No route disappears from src/index.js or README.md.',        'test/regression.test.mjs endpoint:*, docs:*', 'https://github.com/vinnieboy707/honeycomb-mcp-server/blob/main/relay-worker/POLICY.md'),
  ('R2', 'constants','No frozen constant drifts (pool, topic, models, keys, windows).','test/regression.test.mjs const:*',          'https://github.com/vinnieboy707/honeycomb-mcp-server/blob/main/relay-worker/contract.json'),
  ('R3', 'safety',   'No wallet key, no transaction signing, no send; one device key signs loop copies only.', 'test/regression.test.mjs forbid:*',           'https://github.com/vinnieboy707/honeycomb-mcp-server/blob/main/relay-worker/POLICY.md'),
  ('R4', 'secrets',  'RELAY_TOKEN and RELAY_DEVICE_KEY stay secrets, never in a file, a log or KV.', 'review; hideToken in src/index.js; test/relay-loop.test.mjs',           'https://github.com/vinnieboy707/honeycomb-mcp-server/blob/main/relay-worker/README.md'),
  ('R5', 'writes',   'Every Supabase write uses the relay-agent allowlist.',        'supabase/functions/relay-agent/index.ts',     'https://github.com/vinnieboy707/honeycomb-mcp-server/blob/main/relay-worker/supabase/README.md'),
  ('R6', 'change',   'A frozen fact changes only with a reason in the commit.',     'POLICY.md R6; commit message',                'https://github.com/vinnieboy707/honeycomb-mcp-server/blob/main/relay-worker/POLICY.md'),
  ('R7', 'release',  'All six checks pass before a deploy.',                        'sh scripts/gate.sh: node test/fake-kv.test.mjs; node test/regression.test.mjs; node test/components.test.mjs; node test/trading.test.mjs; node skills/check.mjs; node test/relay-agent.test.mjs', 'https://github.com/vinnieboy707/honeycomb-mcp-server/blob/main/relay-worker/README.md'),
  ('R8', 'docs',     'A route with no README line is not allowed.',                 'test/regression.test.mjs docs:*',             'https://github.com/vinnieboy707/honeycomb-mcp-server/blob/main/relay-worker/README.md'),
  ('R9', 'money',    'No USD number without an oracle and token decimals.',         'review of src/index.js',                      'https://github.com/vinnieboy707/honeycomb-mcp-server/blob/main/relay-worker/README.md'),
  ('R10','resilience','Mailbox fails open, money path fails closed.',                'env.AI and RPC guards in src/index.js',       'https://github.com/vinnieboy707/honeycomb-mcp-server/blob/main/relay-worker/POLICY.md'),
  ('R11','claims',   'A claim has a check or a label; rules, checks and rows share one name.','test/regression.test.mjs rule:*',            'https://github.com/vinnieboy707/honeycomb-mcp-server/blob/main/relay-worker/POLICY.md'),
  ('R12','boundary', 'Recording is not moving money; the relay holds no key and the signer is not built.','test/trading.test.mjs trading:*; test/regression.test.mjs trading:*', 'https://github.com/vinnieboy707/honeycomb-mcp-server/blob/main/relay-worker/TRADING.md')
on conflict (id) do update
  set area = excluded.area,
      rule = excluded.rule,
      enforced_by = excluded.enforced_by,
      doc = excluded.doc,
      updated_at = now();

-- A rule with no enforcement is a wish, not a policy.
create or replace view public.relay_policy_gaps as
select id, area, rule
from public.relay_policy_rules
where active and (enforced_by = '' or enforced_by is null);

-- Read it as owner: select * from relay_policy_gaps;  Empty = good.

-- Optional, after relay-agent has written some rows: the newest findings that
-- are still open, so a review can start from the database, not from memory.
create or replace view public.relay_open_ai_findings as
select rule, table_name, severity, message, proposal_key, proposal_value, at
from public.ai_findings
where coalesce(status, 'open') = 'open'
order by at desc
limit 50;
