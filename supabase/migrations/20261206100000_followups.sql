-- Needs attention and Renewals as a follow-up workflow (Julian's demo, 6 Dec 2026).
-- sync_tasks() opens check-ins and renewal tasks from the rules in settings; the team moves them
-- along from the app. Every step is a task_events row, which is the History tab.

-- ───────────────────────── rules (Settings → Needs attention rules) ─────────────────────────
alter table settings
  add column checkin_heartbeat_days int not null default 14 check (checkin_heartbeat_days between 1 and 365),
  add column checkin_post_days      int not null default 14 check (checkin_post_days between 1 and 365),
  add column red_days               int not null default 30 check (red_days between 1 and 365),
  add column strong_red_days        int not null default 30 check (strong_red_days between 1 and 365),
  add column schedule_days          int not null default 14 check (schedule_days between 1 and 365),
  add column relapse_days           int not null default 120 check (relapse_days between 0 and 730),
  add column renewal_days           int not null default 30 check (renewal_days between 1 and 365),
  add column contract_red_days      int not null default 14 check (contract_red_days between 0 and 365),
  add column pipeline_days          int not null default 60 check (pipeline_days between 1 and 365);

-- Contacts logged from the panels go into the same contact log as notes, with channel and topic.
alter table student_notes add column channel text, add column topic text;
-- History → Edit: the person who wrote a note can correct it
create policy own_update on student_notes for update to authenticated
  using (author = auth.jwt() ->> 'email') with check (author = auth.jwt() ->> 'email');

-- ───────────────────────── tasks ─────────────────────────
create table tasks (
  id            bigserial primary key,
  student_id    uuid not null references students(id),
  kind          text not null check (kind in ('checkin', 'renewal')),
  -- check-in: open (Today) · in_progress · scheduled · back_on_track · lost
  -- renewal:  not_started · in_conversation · committed · renewed · not_renewing
  status        text not null,
  -- check-in open: new · follow_up · relapsed; in progress: waiting · in_conversation
  label         text,
  due_on        date,                 -- Today / To do from this day; a renewal may have none
  contract_end  date,                 -- renewal: the contract it's about
  lead_note     text,                 -- renewal: always shown on the card
  reason        text,                 -- why it was closed
  snoozed_until date,                 -- renewal: hidden from To do until this day
  since         timestamptz not null default now(),   -- entered its current status
  created_at    timestamptz not null default now(),
  closed_at     timestamptz,          -- null while open
  check ((kind = 'checkin' and status in ('open', 'in_progress', 'scheduled', 'back_on_track', 'lost') and due_on is not null)
      or (kind = 'renewal' and status in ('not_started', 'in_conversation', 'committed', 'renewed', 'not_renewing'))),
  check ((closed_at is null) = (status in ('open', 'in_progress', 'scheduled', 'not_started', 'in_conversation', 'committed')))
);
-- One open check-in per student; one renewal per contract
create unique index tasks_open_checkin on tasks (student_id) where kind = 'checkin' and closed_at is null;
create unique index tasks_renewal on tasks (student_id, contract_end) where kind = 'renewal';
create index tasks_student on tasks (student_id, created_at desc);

create table task_events (
  id          bigserial primary key,
  task_id     bigint not null references tasks(id),
  student_id  uuid not null references students(id),
  at          timestamptz not null default now(),
  author      text not null default coalesce(auth.jwt() ->> 'email', 'system'),
  status      text not null,          -- the task's status after this step
  label       text,
  note        text,
  note_id     bigint references student_notes(id) on delete set null
);
create index task_events_task on task_events (task_id, at desc);
create index task_events_at on task_events (at desc);

alter table tasks enable row level security;
alter table task_events enable row level security;
create policy team_read on tasks for select to authenticated using (true);
create policy team_write on tasks for all to authenticated using (true) with check (true);
create policy team_read on task_events for select to authenticated using (true);
create policy team_write on task_events for all to authenticated using (true) with check (true);

-- ───────────────────────── health ─────────────────────────
-- Days since the last Heartbeat login and the last counted post, both from the join date at the
-- earliest (null Heartbeat days when the student isn't linked to Heartbeat), and the colour:
-- red after red_days, or when both signals are over their check-in threshold; yellow when one is.
create or replace function student_health() returns table (
  student_id uuid, health text, hb_days int, post_days int, last_login_day date, last_post_day date
) language sql stable set search_path = public as $$
  with cfg as (select * from settings where id = 1),
  d as (
    select s.id, s.heartbeat_user_id is not null as linked, s.start_date,
           (s.heartbeat_last_login at time zone 'Asia/Kolkata')::date as login_day,
           (select max((cp.posted_at at time zone 'Asia/Kolkata')::date) from counted_posts cp
             where cp.student_id = s.id and (cp.posted_at at time zone 'Asia/Kolkata')::date >= s.start_date) as post_day,
           (now() at time zone 'Asia/Kolkata')::date as today
    from students s where s.status = 'active'
  ),
  n as (
    select id, login_day, post_day,
           case when linked then greatest(today - greatest(start_date, coalesce(login_day, start_date)), 0) end as hb,
           greatest(today - coalesce(post_day, start_date), 0) as post
    from d
  )
  select n.id,
         case when n.hb >= cfg.red_days or n.post >= cfg.red_days
                or (n.hb >= cfg.checkin_heartbeat_days and n.post >= cfg.checkin_post_days) then 'red'
              when n.hb >= cfg.checkin_heartbeat_days or n.post >= cfg.checkin_post_days then 'yellow'
              else 'green' end,
         n.hb, n.post, n.login_day, n.post_day
  from n, cfg;
$$;

-- ───────────────────────── opening and moving tasks by the rules ─────────────────────────
create or replace function sync_tasks() returns void
language plpgsql security definer set search_path = public as $$
declare
  cfg settings;
  today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select * into cfg from settings where id = 1;

  -- Students who aren't active any more: close whatever is still open
  with gone as (
    update tasks t set status = case when t.kind = 'checkin' then 'lost' else 'not_renewing' end,
           reason = 'Left the academy', closed_at = now(), since = now()
    from students s
    where s.id = t.student_id and s.status <> 'active' and t.closed_at is null
    returning t.id, t.student_id, t.status)
  insert into task_events (task_id, student_id, status, note, author)
  select id, student_id, status, 'Closed: no longer an active student', 'system' from gone;

  -- Scheduled check-ins come back to Today on their date, as a follow-up
  with due as (
    update tasks set status = 'open', label = 'follow_up', since = now()
    where kind = 'checkin' and status = 'scheduled' and due_on <= today
    returning id, student_id)
  insert into task_events (task_id, student_id, status, label, note, author)
  select id, student_id, 'open', 'follow_up', 'Back in Today: the scheduled date came', 'system' from due;

  -- A new check-in nobody has touched yet closes itself when the student is fine again
  with fine as (
    update tasks t set status = 'back_on_track', reason = 'Came back on their own', closed_at = now(), since = now()
    from student_health() h
    where h.student_id = t.student_id and h.health = 'green'
      and t.kind = 'checkin' and t.status = 'open' and t.label in ('new', 'relapsed')
      and not exists (select 1 from task_events e where e.task_id = t.id and e.author <> 'system')
    returning t.id, t.student_id)
  insert into task_events (task_id, student_id, status, note, author)
  select id, student_id, 'back_on_track', 'Active again on their own', 'system' from fine;

  -- New check-ins. Days count from the last activity, or from when they were last confirmed back on
  -- track, so a confirmation gives them a fresh start; slipping again within relapse_days of it is
  -- "Relapsed". A student marked Lost gets no new check-in until the team reopens it.
  with h as (
    select h.*, (select max((t.closed_at at time zone 'Asia/Kolkata')::date) from tasks t
                  where t.student_id = h.student_id and t.kind = 'checkin' and t.status = 'back_on_track') as bot_day
    from student_health() h
  ),
  eff as (
    select student_id, bot_day,
           case when hb_days is null then null when bot_day is null then hb_days else least(hb_days, today - bot_day) end as hb,
           case when bot_day is null then post_days else least(post_days, today - bot_day) end as post
    from h
  ),
  ins as (
    insert into tasks (student_id, kind, status, label, due_on)
    select e.student_id, 'checkin', 'open',
           case when e.bot_day >= today - cfg.relapse_days then 'relapsed' else 'new' end,
           -- due the day the first signal crossed its threshold
           today - greatest(coalesce(e.hb - cfg.checkin_heartbeat_days, 0), e.post - cfg.checkin_post_days, 0)
    from eff e
    where (e.hb >= cfg.checkin_heartbeat_days or e.post >= cfg.checkin_post_days)
      and not exists (select 1 from tasks t where t.student_id = e.student_id and t.kind = 'checkin'
                        and (t.closed_at is null or t.status = 'lost'))
    on conflict do nothing
    returning id, student_id, label)
  insert into task_events (task_id, student_id, status, label, note, author)
  select id, student_id, 'open', label,
         case when label = 'relapsed' then 'Slipped again: check-in created' else 'Check-in created' end, 'system'
  from ins;

  -- A contract moved to a later end date in the roster closes its renewal as renewed
  with moved as (
    update tasks t set status = 'renewed', reason = 'Contract end moved to ' || to_char(s.contract_end, 'DD.MM.YYYY'),
           closed_at = now(), since = now()
    from students s
    where s.id = t.student_id and t.kind = 'renewal' and t.closed_at is null and s.contract_end > t.contract_end
    returning t.id, t.student_id, t.reason)
  insert into task_events (task_id, student_id, status, note, author)
  select id, student_id, 'renewed', reason, 'system' from moved;

  -- "Renewal: Initiate" renewal_days before the contract ends (or right away when it's closer)
  with ins as (
    insert into tasks (student_id, kind, status, due_on, contract_end)
    select s.id, 'renewal', 'not_started', s.contract_end - cfg.renewal_days, s.contract_end
    from students s
    where s.status = 'active' and s.contract_end is not null
      and s.contract_end <= today + cfg.renewal_days and s.contract_end >= today - 30
      and not exists (select 1 from tasks t where t.student_id = s.id and t.kind = 'renewal' and t.contract_end = s.contract_end)
    on conflict do nothing
    returning id, student_id)
  insert into task_events (task_id, student_id, status, note, author)
  select id, student_id, 'not_started', 'Renewal task created', 'system' from ins;
end $$;

revoke execute on function sync_tasks() from public, anon;
grant execute on function sync_tasks() to authenticated, service_role;
revoke execute on function student_health() from public, anon;
grant execute on function student_health() to authenticated, service_role;

-- Every hour, so new Heartbeat logins and the morning scrape show up the same day
do $$
begin
  if to_regclass('cron.job') is not null then
    if not exists (select 1 from cron.job where jobname = 'cta-sync-tasks') then
      perform cron.schedule('cta-sync-tasks', '40 * * * *', 'select sync_tasks()');
    end if;
  end if;
end $$;
