-- Julian's last changes, 16 Dec 2026 (docs/feedback-2026-12-16.md):
-- Needs attention by his rules document, no Renewals any more, and deleting a student for good.

-- ───────────────────────── rules (Settings → Needs attention) ─────────────────────────
-- Four limits now. red_days, strong_red_days, schedule_days, renewal_days and pipeline_days are no longer used.
alter table settings
  alter column checkin_heartbeat_days set default 30,
  alter column checkin_post_days      set default 30,
  alter column contract_red_days      set default 30,
  alter column relapse_days           set default 180;
update settings set checkin_heartbeat_days = 30, checkin_post_days = 30, contract_red_days = 30, relapse_days = 180
where id = 1;

-- A fresh start: every check-in nobody has worked on was opened by the old rules, and so was every renewal.
delete from task_events e where not exists
  (select 1 from task_events x where x.task_id = e.task_id and x.author <> 'system');
delete from tasks t where not exists (select 1 from task_events e where e.task_id = t.id);

-- A step knows where it came from and went to, and what to put back on Undo
alter table task_events add column from_key text, add column to_key text, add column prev jsonb;
-- The contact written by itself when someone moves to Waiting / In conversation: counts as "Last contact",
-- but isn't a note
alter table student_notes add column automatic boolean not null default false;

-- ───────────────────────── health ─────────────────────────
-- Days since the last Heartbeat login and the last post (any feed post we know, also from before they
-- joined), and whether each limit is hit. Never logged in / never posted is a hit from the join date on.
-- Not counted as a hit: no Heartbeat account linked, or a profile we couldn't read in the last scrape.
drop function student_health();
create function student_health() returns table (
  student_id uuid, health text, hb_days int, post_days int, hb_linked boolean, post_known boolean,
  hb_hit date, post_hit date,          -- the day the limit was hit; null when it isn't
  last_login_day date, last_post_day date
) language sql stable set search_path = public as $$
  with d as (
    select s.id, s.start_date, (now() at time zone 'Asia/Kolkata')::date as today,
           s.heartbeat_user_id is not null as linked,
           coalesce(m.last_outcome = 'ok', false) as known,
           (s.heartbeat_last_login at time zone 'Asia/Kolkata')::date as login_day,
           p.day as post_day
    from students s
    left join student_metrics m on m.student_id = s.id
    left join (select cp.student_id, max((cp.posted_at at time zone 'Asia/Kolkata')::date) as day
               from counted_posts cp group by 1) p on p.student_id = s.id
    where s.status = 'active'
  ),
  h as (
    select d.*,
           case when linked then coalesce(login_day + cfg.checkin_heartbeat_days, start_date) end as hb,
           case when known  then coalesce(post_day  + cfg.checkin_post_days,      start_date) end as post
    from d, settings cfg where cfg.id = 1
  )
  select id, case when hb <= today and post <= today then 'red' when hb <= today or post <= today then 'yellow' else 'green' end,
         -- never stays null (greatest() alone would turn it into 0)
         case when login_day is not null then greatest(today - login_day, 0) end,
         case when post_day is not null then greatest(today - post_day, 0) end, linked, known,
         case when hb <= today then hb end, case when post <= today then post end, login_day, post_day
  from h;
$$;

-- ───────────────────────── one status per student ─────────────────────────
-- The latest check-in decides. "Active again" is worked out, not stored: green while in progress or scheduled.
create function attention_cases() returns table (
  student_id uuid, task_id bigint, status text, tab text, due_on date, since timestamptz, reason text
) language sql stable set search_path = public as $$
  select distinct on (t.student_id) t.student_id, t.id,
         case t.status when 'lost' then 'lost' when 'back_on_track' then 'back' when 'open' then t.label
           else case when h.health = 'green' then 'active' when t.status = 'scheduled' then 'scheduled' else t.label end end,
         case t.status when 'open' then 'today' when 'in_progress' then 'progress' when 'back_on_track' then 'back' else t.status end,
         t.due_on, t.since, t.reason
  from tasks t join student_health() h on h.student_id = t.student_id
  where t.kind = 'checkin'
  order by t.student_id, t.id desc;
$$;

-- What the rules do by themselves: every hour, and whenever the page opens
create or replace function sync_tasks() returns void
language plpgsql security definer set search_path = public as $$
declare
  cfg settings;
  today date := (now() at time zone 'Asia/Kolkata')::date;
  gone bigint[];
begin
  select * into cfg from settings where id = 1;

  -- Lost, but posted after that day: Back on track. A login alone doesn't count.
  with x as (
    update tasks t set status = 'back_on_track', reason = 'after_lost', closed_at = now(), since = now()
    from student_health() h
    where h.student_id = t.student_id and t.kind = 'checkin' and t.status = 'lost'
      and h.last_post_day > (t.closed_at at time zone 'Asia/Kolkata')::date
    returning t.id, t.student_id)
  insert into task_events (task_id, student_id, status, from_key, to_key, note, author)
  select id, student_id, 'back_on_track', 'lost', 'back', 'after_lost', 'system' from x;

  -- The scheduled day came and they're still not active: Follow-up in Today
  with x as (
    update tasks t set status = 'open', label = 'follow_up', since = now()
    from student_health() h
    where h.student_id = t.student_id and h.health <> 'green'
      and t.kind = 'checkin' and t.status = 'scheduled' and t.due_on <= today
    returning t.id, t.student_id)
  insert into task_events (task_id, student_id, status, label, from_key, to_key, author)
  select id, student_id, 'open', 'follow_up', 'scheduled', 'follow_up', 'system' from x;

  -- A Follow-up who is active again waits in Scheduled until a coach confirms it
  with x as (
    update tasks t set status = 'scheduled', label = null, since = now()
    from student_health() h
    where h.student_id = t.student_id and h.health = 'green'
      and t.kind = 'checkin' and t.status = 'open' and t.label = 'follow_up'
    returning t.id, t.student_id)
  insert into task_events (task_id, student_id, status, from_key, to_key, author)
  select id, student_id, 'scheduled', 'follow_up', 'active', 'system' from x;

  -- New or Relapsed and active again before anyone reached out: no case after all
  select array_agg(t.id) into gone from tasks t join student_health() h on h.student_id = t.student_id
  where h.health = 'green' and t.kind = 'checkin' and t.status = 'open' and t.label in ('new', 'relapsed');
  delete from task_events where task_id = any(gone);
  delete from tasks where id = any(gone);

  -- A limit is hit and there's no open case: Relapsed within relapse_days of Back on track, else New.
  -- Due on the day the first limit was hit. Lost students get none. After "After lost" only a limit hit
  -- since then counts, because they may have come back on one signal only.
  with c as (
    select h.student_id, l.status, l.day,
           least(case when l.reason is distinct from 'after_lost' or h.hb_hit > l.day then h.hb_hit end,
                 case when l.reason is distinct from 'after_lost' or h.post_hit > l.day then h.post_hit end) as due
    from student_health() h
    left join lateral (
      select t.status, t.reason, (t.closed_at at time zone 'Asia/Kolkata')::date as day
      from tasks t where t.student_id = h.student_id and t.kind = 'checkin' order by t.id desc limit 1) l on true
  ),
  x as (
    insert into tasks (student_id, kind, status, label, due_on)
    select student_id, 'checkin', 'open', case when day >= today - cfg.relapse_days then 'relapsed' else 'new' end, due
    from c where due is not null and (status is null or status = 'back_on_track')
    on conflict do nothing
    returning id, student_id, label)
  insert into task_events (task_id, student_id, status, label, from_key, to_key, author)
  select id, student_id, 'open', label, case label when 'relapsed' then 'back' end, label, 'system' from x;
end $$;

-- ───────────────────────── moving a student along ─────────────────────────
-- The moves the rules document allows; everything else is refused. Returns the step, for Undo.
create function move_case(p_task bigint, p_to text, p_reason text default null, p_day date default null) returns bigint
language plpgsql set search_path = public as $$
declare
  t tasks;
  cur text;
  allowed boolean;
  today date := (now() at time zone 'Asia/Kolkata')::date;
  me text := coalesce(auth.jwt() ->> 'email', 'system');
  note bigint;
  step bigint;
begin
  select * into t from tasks where id = p_task for update;
  select c.status into cur from attention_cases() c where c.task_id = p_task;
  if cur is null then raise exception 'This case has changed. Reload the page.'; end if;

  allowed := case
    when cur in ('new', 'follow_up', 'relapsed') then p_to in ('waiting', 'lost')
    when cur = 'waiting'         then p_to in ('in_conversation', 'scheduled', 'lost')
    when cur = 'in_conversation' then p_to in ('scheduled', 'lost')
    when cur = 'active'          then p_to in ('back', 'lost')
    when cur = 'scheduled'       then p_to in ('waiting', 'in_conversation', 'scheduled', 'lost')
    when cur = 'back'            then p_to in ('active', 'lost')
    when cur = 'lost'            then p_to in ('waiting', 'in_conversation', 'scheduled')
    else false end;
  if not allowed then raise exception 'That step isn’t possible from here. Reload the page.'; end if;
  if p_to = 'active' and not exists (select 1 from student_health() h where h.student_id = t.student_id and h.health = 'green') then
    raise exception 'They aren’t active on both yet.';
  end if;
  if p_to = 'scheduled' and (p_day is null or p_day <= today) then raise exception 'Pick a day after today.'; end if;
  if (p_to = 'lost' and coalesce(p_reason, '') not in ('no_reaction', 'paused', 'other'))
     or (p_to = 'back' and coalesce(p_reason, '') not in ('after_reply', 'own')) then raise exception 'Pick a reason.'; end if;

  -- Reaching out counts as a contact, so "Last contact" moves along
  if p_to in ('waiting', 'in_conversation') and cur in ('new', 'follow_up', 'relapsed', 'scheduled', 'lost') then
    insert into student_notes (student_id, body, contact_date, author, automatic)
    values (t.student_id, 'Contacted', today, me, true) returning id into note;
  end if;

  update tasks set
    status = case p_to when 'lost' then 'lost' when 'back' then 'back_on_track' when 'scheduled' then 'scheduled' else 'in_progress' end,
    label = case when p_to in ('waiting', 'in_conversation') then p_to when p_to = 'active' then 'waiting' end,
    due_on = case when p_to = 'scheduled' then p_day else t.due_on end,
    reason = case when p_to in ('lost', 'back') then p_reason end,
    closed_at = case when p_to in ('lost', 'back') then now() end,
    -- "since" keeps running while they stay in progress
    since = case when t.status = 'in_progress' and p_to = 'in_conversation' then t.since else now() end
  where id = t.id;

  insert into task_events (task_id, student_id, status, label, from_key, to_key, note, note_id, author, prev)
  select t.id, t.student_id, n.status, n.label, cur, p_to, coalesce(p_reason, case when p_to = 'scheduled' then p_day::text end), note, me,
         jsonb_build_object('status', t.status, 'label', t.label, 'due_on', t.due_on, 'reason', t.reason, 'closed_at', t.closed_at, 'since', t.since)
  from tasks n where n.id = t.id returning id into step;
  return step;
end $$;

-- Undo in the message after a move: only your own step, and only while it's the latest one
create function undo_move(p_step bigint) returns void
language plpgsql set search_path = public as $$
declare e task_events;
begin
  select * into e from task_events where id = p_step;
  if e.id is null or e.prev is null or e.author is distinct from coalesce(auth.jwt() ->> 'email', 'system')
     or exists (select 1 from task_events x where x.student_id = e.student_id and x.id > e.id) then
    raise exception 'This can’t be undone any more.';
  end if;
  update tasks set status = e.prev ->> 'status', label = e.prev ->> 'label', due_on = (e.prev ->> 'due_on')::date,
    reason = e.prev ->> 'reason', closed_at = (e.prev ->> 'closed_at')::timestamptz, since = (e.prev ->> 'since')::timestamptz
  where id = e.task_id;
  delete from task_events where id = e.id;
  if e.note_id is not null then delete from student_notes where id = e.note_id; end if;
end $$;

-- ───────────────────────── Roster: delete for good ─────────────────────────
-- Removes the student and everything stored about them. Can't be undone; the app asks first.
create index ranking_snapshots_post on ranking_snapshots (post_id) where post_id is not null;
create function delete_student(p_student uuid) returns void
language plpgsql security definer set search_path = public as $$
declare h text;
begin
  select ig_handle into h from students where id = p_student;
  if h is null then raise exception 'Student not found.'; end if;
  -- A running scrape would try to save posts for someone who's gone
  if exists (select 1 from scrape_runs where status in ('running', 'ingesting') and started_at > now() - interval '2 hours') then
    raise exception 'An update is running. Try again in a few minutes.';
  end if;
  delete from task_events where student_id = p_student;
  delete from tasks where student_id = p_student;
  delete from student_notes where student_id = p_student;
  delete from ranking_snapshots where student_id = p_student or post_id in (select id from posts where student_id = p_student);
  delete from post_views where post_id in (select id from posts where student_id = p_student);
  delete from posts where student_id = p_student;
  delete from follower_snapshots where student_id = p_student;
  delete from month_stats where student_id = p_student;
  delete from weekly_stats where student_id = p_student;
  delete from student_metrics where student_id = p_student;
  delete from milestones_hit where student_id = p_student;
  delete from heartbeat_logins where student_id = p_student;
  delete from rewards where student_id = p_student;
  delete from stamps where student_id = p_student;
  delete from rename_requests where student_id = p_student;
  delete from handle_history where student_id = p_student;
  delete from scrape_results where student_id = p_student;
  delete from audit_log where student_id = p_student;
  delete from students where id = p_student;
  insert into audit_log (actor, action, detail)
  values (coalesce(auth.jwt() ->> 'email', 'system'), 'students.delete', jsonb_build_object('ig_handle', h));
end $$;

revoke execute on function student_health(), attention_cases(), move_case(bigint, text, text, date), undo_move(bigint),
  delete_student(uuid) from public, anon;
grant execute on function student_health(), attention_cases(), move_case(bigint, text, text, date), undo_move(bigint),
  delete_student(uuid) to authenticated, service_role;
