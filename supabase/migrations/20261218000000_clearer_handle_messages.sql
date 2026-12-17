-- Handle changes on the Hub: clearer answers for students (Julian, 17 Dec 2026).
-- 1. Asking for a change that's already done is no longer an error: it says so.
-- 2. The result page can name the handle we looked for, so a typo is easy to spot.

create or replace function hub_request_rename(old_h text, new_h text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  sid uuid;
  cur text;
  clean_new text := lower(trim(leading '@' from trim(new_h)));
  rid uuid;
begin
  if clean_new !~ '^[a-z0-9._]{1,30}$' then
    return jsonb_build_object('error', 'That doesn’t look like an Instagram handle.');
  end if;
  cur := hub_lookup(old_h);
  if cur is null then
    return jsonb_build_object('error', 'We couldn’t find that old handle. Check the spelling, or ask the team.');
  end if;
  if lower(cur) = clean_new then
    return jsonb_build_object('done', cur);      -- already changed: nothing left to do
  end if;
  select id into sid from students where lower(ig_handle) = lower(cur) and status = 'active';
  -- One check at a time per student
  select id into rid from rename_requests
  where student_id = sid and status = 'checking' and created_at > now() - interval '1 hour';
  if rid is not null then
    return jsonb_build_object('id', rid, 'status', 'checking');
  end if;
  insert into rename_requests (student_id, old_handle, new_handle)
  values (sid, cur, clean_new) returning id into rid;
  return jsonb_build_object('id', rid, 'status', 'checking');
end $$;

-- The result page: status, the handle asked for, and why it wasn't changed. Only for someone who has the
-- request's id (a random UUID in their link).
create function hub_rename_info(rid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('status', status, 'new_handle', new_handle, 'detail', detail)
  from rename_requests where id = rid;
$$;
revoke execute on function hub_rename_info(uuid) from public;
grant execute on function hub_rename_info(uuid) to anon, authenticated, service_role;
