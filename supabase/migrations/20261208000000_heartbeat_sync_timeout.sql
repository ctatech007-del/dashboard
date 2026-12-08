-- The Heartbeat sync now takes longer than pg_net's default 5 seconds (160+ students), so the call was
-- cut off before it saved anything: no new logins, new students never linked. Give it 2 minutes.
do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('cta-heartbeat-sync', '15 */3 * * *', $job$
      select net.http_post(
        url := 'https://fzvtqacafnauibjgyocc.supabase.co/functions/v1/heartbeat-sync',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-function-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'function_secret')),
        body := '{}'::jsonb,
        timeout_milliseconds := 120000);
    $job$);
  end if;
end $$;
