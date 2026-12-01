-- Julian, 1 Dec 2026: the 95-post reward is removed. No student had reached it.
delete from rewards where step = 95;
alter table rewards drop constraint rewards_step_check;
alter table rewards add constraint rewards_step_check
  check (step in (10, 15, 30, 35, 50, 55, 70, 75, 90, 100));
update settings set reward_links = reward_links - '95';

create or replace function record_rewards() returns void
language sql security definer set search_path = public as $$
  insert into rewards (student_id, step, reached_at)
  select q.student_id, q.n, q.posted_at
  from (
    select p.student_id, p.posted_at,
           row_number() over (partition by p.student_id order by p.posted_at, p.id) as n
    from counted_posts p join students st on st.id = p.student_id
    where st.status = 'active' and (p.posted_at at time zone 'Asia/Kolkata')::date >= st.start_date
  ) q
  where q.n in (10, 15, 30, 35, 50, 55, 70, 75, 90, 100)
  on conflict do nothing;
$$;
