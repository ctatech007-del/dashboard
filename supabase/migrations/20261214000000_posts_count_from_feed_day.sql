-- Posts count from the day they went on the feed. Instagram dates a post by when it was made, so a
-- Trial Reel made on 29 Nov and shared to the feed on 5 Dec came in as 29 Nov (before a 1 Dec join date,
-- so it didn't count). From now on scrape-ingest dates such posts by when they appeared (onFeedDate in
-- _shared/apify.ts). This moves the ones already saved, with the same rule: a post the profile grid
-- showed after a good check that didn't have it, dated more than 12 hours before that check, gets the
-- time halfway between that check and when it was found. Left alone: a student's first check (history),
-- pinned posts, posts older than 60 days, posts found by the Reel / post scrapers (old Reels turn up
-- there, not new posts) and posts found right when the Instagram account was switched (handle change).

with late as (
  select p.id, p.created_at,
         (select max(r.created_at) from scrape_results r
           where r.student_id = p.student_id and r.outcome = 'ok'
             and r.created_at < p.created_at - interval '1 hour') as prev_ok
  from posts p
  where p.source = 'scrape'
    and not (p.raw ? 'inputUrl')
    and coalesce((p.raw->>'isPinned')::boolean, false) = false
    and not exists (
      select 1 from audit_log a
      where a.student_id = p.student_id and a.action = 'students.update' and a.detail ? 'ig_user_id'
        and a.at between p.created_at - interval '2 hours' and p.created_at + interval '2 hours')
)
update posts p
set posted_at = late.prev_ok + (late.created_at - late.prev_ok) / 2
from late
where late.id = p.id and late.prev_ok is not null
  and p.posted_at < late.prev_ok - interval '12 hours'
  and p.posted_at >= late.created_at - interval '60 days';

select recompute_metrics();
select daily_rollup();
