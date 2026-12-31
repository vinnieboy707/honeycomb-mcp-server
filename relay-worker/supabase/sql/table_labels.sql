-- PURPOSE: Table_labels: one chain label per table, so nobody mixes Arbitrum One with Base.
-- table_labels: one chain label per table, so nobody mixes Arbitrum One with Base.
--
-- Why this file exists: a comment on a table lives in the database. A fresh
-- database would lose every label. This file puts them back.
--
-- Every label has the same three parts, in the same order:
--   chain: <chain> | writer: <what writes the rows> | <what the table holds>
--
-- The list below is used twice in one run: once as the comment on the table, and
-- once as a row in relay_label_expected. That is why the file and the database
-- cannot drift apart without a row appearing in label_drift.
--
-- Run in the Chronos project (cgahfflzotplqsanetbb), SQL editor, as owner.
-- Safe to run twice: every statement is guarded or replaces itself.
--
-- To change a label: change it here, run this file, then run
--   select * from label_drift;   -- must return 0 rows
--   select * from label_health;  -- must say ok

-- 1. The labels, and the copy the drift check compares against.
create table if not exists public.relay_label_expected (
  t          text primary key,
  label      text not null,
  updated_at timestamptz not null default now()
);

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
      ('relay_report_queue',    'chain: none | writer: relay-agent | reports to email; sent_at null with due_at past means late'),
      ('relay_label_expected',  'chain: none | writer: owner | the expected label list; label_drift compares each row here with the live comment')
    ) v(t, label)
  loop
    -- Only touch a table that exists. A table removed on purpose must not stop the run.
    if to_regclass('public.' || quote_ident(r.t)) is not null then
      execute format('comment on table public.%I is %L', r.t, r.label);
    else
      raise notice 'no table named %, label skipped', r.t;
    end if;

    -- The expected copy. This is what label_drift compares the comment against.
    insert into public.relay_label_expected (t, label)
    values (r.t, r.label)
    on conflict (t) do update
      set label = excluded.label,
          updated_at = now();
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

-- 3. The drift check. One row per disagreement, so a disagreement is a result,
--    not a thing you have to remember. An empty view is the goal.
create or replace view public.label_drift as
select
  'label differs'::text as problem,
  e.t as table_name,
  e.label as expected,
  coalesce(l.label, '') as actual
from public.relay_label_expected e
left join public.table_labels l on l.table_name = e.t
where l.table_name is null
   or l.label is distinct from e.label
union all
select
  'table not in table_labels.sql'::text as problem,
  l.table_name,
  ''::text as expected,
  l.label as actual
from public.table_labels l
left join public.relay_label_expected e on e.t = l.table_name
where e.t is null;

comment on view public.label_drift is
  'One row per disagreement between table_labels.sql and the live comments. Zero rows means no drift.';

-- 4. One row for the daily report. This is the line the report should print.
create or replace view public.label_health as
select
  (select count(*) from public.table_labels) as tables_total,
  (select count(*) from public.table_labels where chain = 'UNLABELLED') as unlabelled,
  (select count(*) from public.label_drift) as drift_rows,
  (select count(*) from public.relay_label_expected) as expected_rows,
  case
    when (select count(*) from public.table_labels where chain = 'UNLABELLED') = 0
     and (select count(*) from public.label_drift) = 0
    then 'ok'
    else 'drift'
  end as status;

comment on view public.label_health is
  'One row: tables_total, unlabelled, drift_rows, expected_rows and status. Daily report prints this row.';

-- 5. What a good run looks like, as a query, not a claim:
--      select * from label_health;
--    Expected today: 41 tables, 0 unlabelled, 0 drift, 41 expected, status ok.
