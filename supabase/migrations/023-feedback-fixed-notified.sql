-- 023 — "Your fix is live" emails (4 Dec 2026).
--
-- Adam: marking done, the bell and the email, all automated once it's fixed. feedback-alert's sweep
-- emails the person who filed each report once it is marked done, then stamps fixed_notified_at so
-- nobody is told twice. Rows already done before this shipped are stamped now, so the first sweep
-- doesn't email people about fixes they were told about weeks ago. A row marked done again after
-- "Still broken" is cleared by the trigger below, so the second fix is announced too.
--
-- ROLLBACK: select cron.unschedule('feedback-fixed-sweep'); alter table public.feedback drop column fixed_notified_at;
-- and restore feedback_reset_answer from 022.
alter table public.feedback add column if not exists fixed_notified_at timestamptz;
update public.feedback set fixed_notified_at = coalesce(resolved_at, now()) where status = 'done' and fixed_notified_at is null;

create or replace function public.feedback_reset_answer()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if new.status = 'done' and old.status is distinct from 'done' then
    new.confirmation := null; new.confirmed_at := null; new.fixed_notified_at := null;
    if new.resolved_at is null then new.resolved_at := now(); end if;
  end if;
  return new;
end $$;
-- The schedule (every 10 minutes, calling feedback-alert with the cron secret) is created with the
-- same secret the other sweeps use; it is not written here.
