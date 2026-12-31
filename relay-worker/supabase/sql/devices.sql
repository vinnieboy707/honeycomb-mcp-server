-- PURPOSE: Relay_devices: which device owns which workspace.
-- relay_devices: which device owns which workspace.
-- relay_report_queue: reports that must be emailed, and their state.
--
-- Run in the Chronos project (cgahfflzotplqsanetbb), SQL editor, as owner.
-- Safe to run twice.

create table if not exists public.relay_devices (
  id          text primary key,
  kind        text not null,
  workspace   text not null,
  last_seen   timestamptz,
  notes       text not null default '',
  active      boolean not null default true,
  updated_at  timestamptz not null default now()
);

comment on table public.relay_devices is
  'One row per device. id is the name the device sends in X-Relay-Device.';

alter table public.relay_devices enable row level security;
revoke all on public.relay_devices from anon, authenticated;

insert into public.relay_devices (id, kind, workspace, notes) values
  ('phone-a', 'phone',  '~/hb-relay (Termux)',   'reader and writer of notes'),
  ('phone-b', 'phone',  '~/hb-relay (Termux)',   'reader and writer of notes'),
  ('laptop',  'laptop', '~/hb-relay',            'only device that deploys the Worker'),
  ('cloud',   'cloud',  '/workspace/chats/<id>', 'buffy workspace; pushes with the GitHub app')
on conflict (id) do update
  set kind = excluded.kind,
      workspace = excluded.workspace,
      notes = excluded.notes,
      updated_at = now();

-- A report waits here until it is emailed. sent_at is the proof it left.
create table if not exists public.relay_report_queue (
  id        bigserial primary key,
  kind      text not null,
  subject   text not null,
  body      text not null,
  device    text not null default 'cloud',
  due_at    timestamptz not null default now(),
  sent_at   timestamptz,
  error     text
);

comment on table public.relay_report_queue is
  'Reports to email. A row with sent_at null and due_at in the past is late.';

alter table public.relay_report_queue enable row level security;
revoke all on public.relay_report_queue from anon, authenticated;

-- Late reports. An empty result is the goal.
create or replace view public.relay_reports_late as
select id, kind, subject, device, due_at
from public.relay_report_queue
where sent_at is null and due_at < now() - interval '15 minutes';

-- Devices that have not written in a day. Empty means every device checked in.
create or replace view public.relay_devices_quiet as
select id, kind, last_seen
from public.relay_devices
where active and (last_seen is null or last_seen < now() - interval '1 day');
