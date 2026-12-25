-- Zoho has reviewed the account, so its limit of 100 emails a day is over. This is DayDesk's own limit, under which codes keep their
-- share (04-architecture.md section 6.1). It is low on purpose: a day of faulty alerts can't use up the emails that are paid for.
alter table public.platform_settings alter column daily_emails set default 1000;
update public.platform_settings set daily_emails = 1000;
comment on column public.platform_settings.daily_emails is 'DayDesk''s own daily limit, never above one set at the email service. Alerts, digests and reports stop at 80% of it.';
