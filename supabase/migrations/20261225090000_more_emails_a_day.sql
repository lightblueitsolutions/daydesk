-- Zoho has reviewed the account, so its limit of 100 emails a day is over. This is DayDesk's own limit, under which codes keep their
-- share (04-architecture.md section 6.1). It is low on purpose: a fault in one day can't use up the emails that are paid for.
alter table public.platform_settings alter column daily_emails set default 1000;
update public.platform_settings set daily_emails = 1000;
