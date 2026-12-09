-- Stamps follow the join date. Stamps are given once and kept, but a join date can still be corrected
-- in the roster afterwards. Then the stamps that came from the old date are wrong: Takeoff (and so
-- "Member since") on the old day, and stamps from posts made before the real join day.
-- So when a join date changes: take off Takeoff, anything dated before the new join day, and what was
-- given at joining on the old join day; the usual rules then give back everything earned since
-- joining, with the right dates.

create or replace function stamps_follow_join_date() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from stamps
  where student_id = new.id
    and (stamp = 'takeoff'
         or earned_at < ist_day(new.start_date)
         or earned_at < ist_day(old.start_date) + interval '1 day');
  perform award_stamps();
  return new;
end $$;

create trigger students_stamps_join_date after update of start_date on students
  for each row when (new.start_date is distinct from old.start_date)
  execute function stamps_follow_join_date();

-- The December students were added on 28 Nov and their join date was corrected to 1 Dec afterwards:
-- their Takeoff, follower levels, Boarding Pass and Co-Pilot still came from 28–30 Nov.
delete from stamps t using students s
where s.id = t.student_id and s.status = 'active' and t.earned_at < ist_day(s.start_date);
select award_stamps();
