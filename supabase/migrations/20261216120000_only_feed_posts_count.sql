-- Only posts on the feed count (16 Dec 2026). The Reel views check returned Trial Reels that aren't on
-- the feed and they were saved as posts: 284 Reels, 66 students, with wrong rewards, stamps and ranks.
-- From now on only the feed adds posts; views are read per live Reel, by its own link (scrape-ingest).
-- This also corrects what was saved. Nothing is deleted from posts: the Trial Reels are marked as not
-- counted, and scrape-ingest counts one again from the day it goes on the feed.

-- The Reels whose views are read today: counted, since joining, not final yet. A Reel shared late is
-- read however long ago it was made; its count turns final 7 days after it went live (record_views).
create or replace function live_reels(ids uuid[] default null)
returns table (student_id uuid, shortcode text, url text)
language sql stable security definer set search_path = public as $$
  select p.student_id, p.shortcode, p.url
  from counted_posts p join students st on st.id = p.student_id
  where st.status = 'active' and (ids is null or st.id = any (ids))
    and p.post_type in ('reel', 'video') and p.final_views is null
    and (p.posted_at at time zone 'Asia/Kolkata')::date >= st.start_date
  order by p.posted_at desc;
$$;
revoke execute on function live_reels(uuid[]) from public, anon, authenticated;
grant execute on function live_reels(uuid[]) to service_role;

-- A copy of everything this changes, outside the API's reach.
create schema if not exists backup_20261216;
create table backup_20261216.posts as
  select id, student_id, shortcode, posted_at, excluded, excluded_reason, views, final_views, views_final_at from posts;
create table backup_20261216.rewards as select * from rewards;
create table backup_20261216.stamps as select * from stamps;
create table backup_20261216.milestones_hit as select * from milestones_hit;
create table backup_20261216.ranking_snapshots as select * from ranking_snapshots where day >= '2026-12-14';
create table backup_20261216.student_metrics as select * from student_metrics;

-- 1. Trial Reels: the 284 of the 06:00 run, and 5 from 5 to 14 Dec that never were on the feed either.
update posts set excluded = true, excluded_reason = 'Trial Reel, not on the feed'
where not excluded and raw ? 'inputUrl'
  and (created_at between '2026-12-16 00:00+00' and '2026-12-16 02:00+00'
    or shortcode in ('DgkPnlZM3qH', 'DgwNyIHodfN', 'Dgy4gN_O8VM', 'Dg4Iaj3Mpim', 'Dg2FMYpoRRe'));

-- 2. Old posts that moved up after a delete and were dated as new on 14 and 15 Dec: their own date again.
update posts set posted_at = (raw->>'timestamp')::timestamptz
where shortcode in ('DfhPtGgjdYa', 'Dfk8sBpjSvL', 'DfonAv5tsMF', 'Dfpn05_y8gP',   -- ravi_tejag
                    'DejN_h_RJW6', 'DeLmdIuREJ4', 'DerpYBWmOtJ')
  and raw ? 'timestamp';

--    And Trial Reels made in the 12 hours before a check that didn't show them were dated by when they were
--    made; they went live after that check (all 32 were videos, so it wasn't Instagram being slow).
with late as (
  select p.id, p.created_at,
         (select max(r.created_at) from scrape_results r
           where r.student_id = p.student_id and r.outcome = 'ok'
             and r.created_at < p.created_at - interval '1 hour') as prev_ok
  from posts p join students st on st.id = p.student_id
  where st.status = 'active' and p.source = 'scrape' and not (p.raw ? 'inputUrl')
    and coalesce((p.raw->>'isPinned')::boolean, false) = false
    and not exists (
      select 1 from audit_log a
      where a.student_id = p.student_id and a.action = 'students.update' and a.detail ? 'ig_user_id'
        and a.at between p.created_at - interval '2 hours' and p.created_at + interval '2 hours')
)
update posts p set posted_at = late.prev_ok + (late.created_at - late.prev_ok) / 2
from late
where late.id = p.id
  and p.posted_at between late.prev_ok - interval '12 hours' and late.prev_ok - interval '1 hour';

-- 3. Rewards and milestones. One that isn't reached goes, sent or not: it is recorded afresh, and its
--    message goes out, when the student really gets there. One that is reached gets the right date.
create temp table _n on commit drop as
  select p.student_id, p.posted_at, row_number() over (partition by p.student_id order by p.posted_at, p.id) as n
  from counted_posts p join students st on st.id = p.student_id
  where (p.posted_at at time zone 'Asia/Kolkata')::date >= st.start_date;
create temp table _touched on commit drop as
  select distinct b.student_id from backup_20261216.posts b join posts p on p.id = b.id
    join students st on st.id = b.student_id
  where st.status = 'active' and (p.excluded <> b.excluded or p.posted_at <> b.posted_at);

delete from rewards r using _touched t where t.student_id = r.student_id
  and not exists (select 1 from _n where _n.student_id = r.student_id and _n.n = r.step);
update rewards r set reached_at = _n.posted_at from _n, _touched t
where t.student_id = r.student_id and _n.student_id = r.student_id and _n.n = r.step and r.reached_at <> _n.posted_at;
delete from milestones_hit h using _touched t where t.student_id = h.student_id
  and not exists (select 1 from _n where _n.student_id = h.student_id and _n.n = h.milestone);
update milestones_hit h set reached_at = _n.posted_at from _n, _touched t
where t.student_id = h.student_id and _n.student_id = h.student_id and _n.n = h.milestone and h.reached_at <> _n.posted_at;

-- 4. Stamps that posts can earn: the touched students' are worked out again from the corrected posts.
--    A views stamp stays when a Reel that counts did reach the mark.
delete from stamps s using _touched t where t.student_id = s.student_id
  and (s.stamp in ('boarding_pass', 'co_pilot', 'around_the_world', 'jet_setter', 'frequent_flyer')
    or (s.stamp in ('captain', 'first_captain') and s.awarded_at >= '2026-12-16 00:00+00')
    or (s.stamp in ('hidden_gem', 'landmark', 'wonder_of_the_world') and s.awarded_at >= '2026-12-16 00:00+00' and not exists (
      select 1 from counted_posts p join students st on st.id = p.student_id
      where p.student_id = s.student_id and (p.posted_at at time zone 'Asia/Kolkata')::date >= st.start_date
        and greatest(p.views, p.final_views) >=
          case s.stamp when 'hidden_gem' then 10000 when 'landmark' then 100000 else 1000000 end)));

select recompute_metrics();
select daily_rollup();

-- A stamp that came back isn't a new one: keep when it was first given.
update stamps s set awarded_at = b.awarded_at
from backup_20261216.stamps b where b.student_id = s.student_id and b.stamp = s.stamp and s.awarded_at <> b.awarded_at;

-- 5. Reels shared late whose views turned final before they had been live for 7 days: read them once more.
update posts p set final_views = null, views_final_at = null
from students st
where st.id = p.student_id and st.status = 'active' and not p.excluded and p.final_views is not null
  and p.raw ? 'timestamp' and p.posted_at > (p.raw->>'timestamp')::timestamptz + interval '1 minute'
  and (p.posted_at at time zone 'Asia/Kolkata')::date + 7
      > (select max(v.day) from post_views v where v.post_id = p.id);
