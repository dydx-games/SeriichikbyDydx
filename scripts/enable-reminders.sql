-- Optional. In the Supabase Dashboard enable Cron (pg_cron) and pg_net,
-- then put two values in Vault under names iskrik_url and iskrik_reminder.
-- iskrik_url = https://PROJECT.supabase.co (no slash)
-- iskrik_reminder = exact REMINDER_SECRET from .env.local
-- No service_role key and no bot token in cron text. Jobs are opt-in per user.
do $$
begin
  if not exists(select 1 from vault.decrypted_secrets where name='iskrik_url')
     or not exists(select 1 from vault.decrypted_secrets where name='iskrik_reminder') then
    raise exception 'Set iskrik_url and iskrik_reminder in Supabase Vault first';
  end if;
end $$;
select cron.schedule('iskrik-reminders','*/10 * * * *', $cron$
  select net.http_post(
    url:=rtrim((select decrypted_secret from vault.decrypted_secrets where name='iskrik_url'),'/') || '/functions/v1/reminders',
    headers:=jsonb_build_object('Content-Type','application/json','x-reminder-secret',(select decrypted_secret from vault.decrypted_secrets where name='iskrik_reminder')),
    body:='{}'::jsonb,timeout_milliseconds:=45000
  );
$cron$);
-- Disable: select cron.unschedule('iskrik-reminders');
