-- table_labels: one chain label per table, so nobody mixes Arbitrum One with Base.
--
-- Why this file exists: a comment on a table lives in the database. A fresh
-- database would lose every label. This file puts them back.
--
-- Every label has the same three parts, in the same order:
--   chain: <chain> | writer: <what writes the rows> | <what the table holds>
--
-- Run in the Chronos project (cgahfflzotplqsanetbb), SQL editor, as owner.
-- Safe to run twice: every statement is guarded or replaces itself.
--
-- The label lives with the table. There is no second copy to drift: to change a
-- label, change the comment on the table, then change this file.

-- 1. The labels.
do $$
declare
  r record;
begin
  for r in
    select * from (values
      -- Arbitrum One: the trading engine writes these.
      ('heartbeats',            'chain: arbitrum-one | writer: chronos-engine | one row per heartbeat; the newest row decides online or offline'),
      ('agent_events',          'chain: arbitrum-one | writer: chronos-engine | engine events, one row per event'),
      ('reports',               'chain: arbitrum-one | writer: chronos-engine | one row per engine day report'),
      ('executions',            'chain: arbitrum-one | writer: chronos-engine | one row per executed trade; zero rows means no trade has ever been recorded'),
      ('opportunities',         'chain: arbitrum-one | writer: chronos-engine | scanned opportunities'),
      ('payouts',               'chain: arbitrum-one | writer: chronos-engine | payouts recorded by the engine'),
      ('pool_moves',            'chain: arbitrum-one | writer: chronos-engine | pool movements'),
      ('chain_trades',          'chain: arbitrum-one | writer: chronos-engine | trades seen on chain, one row per trade'),
      ('shadow_runs',           'chain: arbitrum-one | writer: chronos-engine | shadow runs; nothing is sent in shadow'),
      ('mode_events',           'chain: arbitrum-one | writer: chronos-engine | shadow or live mode changes'),
      ('route_stats',           'chain: arbitrum-one | writer: chronos-engine | route statistics'),
      ('revenue_entries',       'chain: arbitrum-one | writer: chronos-engine | revenue lines'),
      ('balances_verified',     'chain: arbitrum-one | writer: chronos-engine | verified wallet balances'),
      ('watchdog_state',        'chain: arbitrum-one | writer: chronos-engine | watchdog state'),

      -- The chain is per row, so the row decides, not the table.
      ('cell_log',              'chain: per row, read the chain column | writer: chronos cells | one row per log line, error, lint, build, syntax or test result; append only, never a secret value'),
      ('council_proposals',     'chain: per row, read target_chain | writer: chronos-engine | proposals put to the council'),

      -- Base: the relay worker reads Base and keeps its own device list.
      ('relay_devices',         'chain: base | writer: relay-worker | one row per relay device; id is the name sent in X-Relay-Device'),

      -- No chain: bookkeeping, access, secrets and records about records.
      ('council_cells',         'chain: per row, read the chain column | writer: chronos council | one cell per row; votable and can_sign live here, so this table is the authority record'),
      ('council_voters',        'chain: none | writer: chronos-engine | who may vote'),
      ('council_votes',         'chain: none | writer: chronos-engine | one row per vote'),
      ('queue_rows',            'chain: none | writer: chronos council | the work queue, one row per item, with its state and next action'),
      ('queue_events',          'chain: none | writer: chronos council | state changes of a queue row, one row per change'),
      ('instruments',           'chain: none | writer: owner | instrument names only (violin, viola, cello); not financial instruments'),
      ('releases',              'chain: none | writer: release function | release archive mirror rows'),
      ('email_log',             'chain: none | writer: public.chronos_email | one row per mail attempt; why names the refusal'),
      ('approvals',             'chain: none | writer: owner | approval records'),
      ('ai_findings',           'chain: none | writer: relay-agent | audit findings raised by the relay'),
      ('devices',               'chain: none | writer: chronos console | devices paired to the portal'),
      ('genie_messages',        'chain: none | writer: coding genie | chat messages'),
      ('genie_threads',         'chain: none | writer: coding genie | one row per chat thread'),
      ('cell_secret_cells',     'chain: none | writer: owner | which cell may read which secret'),
      ('cell_secret_history',   'chain: none | writer: owner | history of secret access changes'),
      ('cell_secrets',          'chain: none | writer: owner | secret registry; values are not stored here'),
      ('owner_device_sessions', 'chain: none | writer: portal | owner sessions per device'),
      ('owner_email_allowlist', 'chain: none | writer: owner | emails allowed to sign in'),
      ('owner_login_attempts',  'chain: none | writer: portal | login attempts'),
      ('schema_migrations',     'chain: none | writer: supabase | migration bookkeeping'),
      ('secret_audit',          'chain: none | writer: owner | audit of secret access'),
      ('relay_policy_rules',    'chain: none | writer: owner | one row per relay rule; enforced_by names the check or the code that holds it'),
      ('relay_report_queue',    'chain: none | writer: relay-agent | reports to email; sent_at null with due_at past means late')
    ) v(t, label)
  loop
    -- Only label a table that exists. A table removed on purpose must not stop the run.
    if to_regclass('public.' || quote_ident(r.t)) is not null then
      execute format('comment on table public.%I is %L', r.t, r.label);
    else
      raise notice 'no table named %, label skipped', r.t;
    end if;
  end loop;
end $$;

-- 2. The view that makes a missing label visible.
--    Read it as owner: select * from table_labels where chain = 'UNLABELLED';
create or replace view public.table_labels as
select
  c.relname as table_name,
  case
    when obj_description(c.oid, 'pg_class') is null then 'UNLABELLED'
    when btrim(split_part(split_part(obj_description(c.oid, 'pg_class'), '|', 1), ':', 2)) = ''
      then 'NO CHAIN FIELD'
    else btrim(split_part(split_part(obj_description(c.oid, 'pg_class'), '|', 1), ':', 2))
  end as chain,
  coalesce(obj_description(c.oid, 'pg_class'), '') as label
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r';

comment on view public.table_labels is
  'One row per table with its chain label. UNLABELLED means the table has no comment yet.';

-- 3. What a good run looks like, as a query, not a claim:
--      select chain, count(*) from table_labels group by chain order by chain;
--    Expected today: 40 tables, 14 arbitrum-one, 3 per row, 1 base, 22 none, 0 UNLABELLED.
