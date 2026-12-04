-- Team tool redesign (Julian's Loom and demo, 4 Dec 2026): Roster, Rewards and Settings.

-- 1. Refunded students: kept like "left" (history stays), never scraped, ranked or messaged.
--    Every rule already counts only status = 'active', so nothing else changes.
alter type student_status add value if not exists 'refunded';

-- 2. Intake is the batch. Each intake month has one batch; when the team sets or changes a
--    student's intake on the roster, the student moves to that month's batch (created if new).
alter table batches add column if not exists intake_month date unique
  check (intake_month = date_trunc('month', intake_month)::date);

-- Existing batches take the intake month most of their students share.
update batches b set intake_month = x.m
from (
  select distinct on (m) batch_id, m
  from (select batch_id, intake_month m, count(*) n from students group by 1, 2) q
  order by m, n desc
) x
where x.batch_id = b.id and b.intake_month is null;

create or replace function intake_batch(m date) returns uuid
language plpgsql security definer set search_path = public as $$
declare b uuid;
begin
  select id into b from batches where intake_month = m;
  if b is null then
    insert into batches (name, start_date, intake_month) values (to_char(m, 'Mon YYYY'), m, m)
    on conflict (name) do update set intake_month = coalesce(batches.intake_month, excluded.intake_month)
    returning id into b;
  end if;
  return b;
end $$;

-- Runs after students_defaults (triggers fire by name), so a default intake month is already set.
-- An insert that names a batch keeps it; an insert without one, or a changed intake, follows the intake.
create or replace function student_batch_from_intake() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.intake_month is not null and (
       (tg_op = 'INSERT' and new.batch_id is null)
    or (tg_op = 'UPDATE' and new.intake_month is distinct from old.intake_month)) then
    new.batch_id := intake_batch(new.intake_month);
  end if;
  return new;
end $$;

drop trigger if exists students_intake_batch on students;
create trigger students_intake_batch before insert or update on students
  for each row execute function student_batch_from_intake();

-- 3. Reward messages per milestone: its own prize, link and (optionally) its own text.
--    message null = the default message in settings.reward_message.
create table if not exists reward_messages (
  step       int primary key check (step in (10, 15, 30, 35, 50, 55, 70, 75, 90, 100)),
  enabled    boolean not null default true,
  prize      text,
  link       text check (link is null or link ~ '^https?://\S+$'),
  message    text,
  updated_at timestamptz not null default now()
);
alter table reward_messages enable row level security;
drop policy if exists team_all on reward_messages;
create policy team_all on reward_messages for all to authenticated using (true) with check (true);

-- The prize links set so far become messages that use the default text.
insert into reward_messages (step, link)
select k::int, v from settings, jsonb_each_text(coalesce(reward_links, '{}'::jsonb)) as e(k, v)
where id = 1 and k ~ '^\d+$' and k::int in (10, 15, 30, 35, 50, 55, 70, 75, 90, 100) and v ~ '^https?://\S+$'
on conflict (step) do nothing;
-- settings.reward_links is no longer read; it stays until the new code is live everywhere.

-- 4. Why a reward was not sent automatically. Kept after it is marked as sent, so the Sent list
--    shows what happened; null on a reward sent automatically means it worked the first time.
alter table rewards
  add column if not exists held_reason text
    check (held_reason in ('auto_off', 'no_message', 'no_heartbeat', 'failed')),
  add column if not exists send_error text;
