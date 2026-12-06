-- Removed students disappear everywhere: leave their posts out of the team's Top posts and Viral Reels.
-- (Students who left or got a refund keep their Reels on these lists.)
create or replace view academy_posts with (security_invoker = on) as
select p.* from counted_posts p join students st on st.id = p.student_id
where (p.posted_at at time zone 'Asia/Kolkata')::date >= st.start_date and st.status <> 'removed';
