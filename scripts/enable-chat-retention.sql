-- Optional: turn on Supabase Cron (pg_cron) in the dashboard first. Do not execute on another database.
-- A lightweight DB-only batch clears physically expired chat rows even for inactive pairs.
-- All reads already enforce seven days, all writes enforce 240 lines per pair, unpair deletes immediately.
select cron.schedule('iskrik-chat-retention','*/15 * * * *',$$select public.iskrik_chat_purge();$$);
-- Disable: select cron.unschedule('iskrik-chat-retention');
