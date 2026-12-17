-- What scrape-ingest needs to know per student before saving: the posts we have and the last post total.
-- One call for everyone in the run, as one value (a table would be cut off at 1000 rows by the API).
create or replace function saved_posts(ids uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(st.id, jsonb_build_object(
    'posts', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', p.id, 'shortcode', p.shortcode, 'posted_at', p.posted_at, 'excluded_reason', p.excluded_reason,
                -- only posts read from the feed itself say how far back a check could see
                'made', case when p.raw ? 'inputUrl' then null else p.raw->>'timestamp' end,
                'pinned', coalesce((p.raw->>'isPinned')::boolean, false))), '[]')
              from posts p where p.student_id = st.id),
    'posts_count', (select f.posts_count from follower_snapshots f where f.student_id = st.id
                    order by f.day desc limit 1))), '{}')
  from students st where st.id = any (ids);
$$;
revoke execute on function saved_posts(uuid[]) from public, anon, authenticated;
grant execute on function saved_posts(uuid[]) to service_role;
