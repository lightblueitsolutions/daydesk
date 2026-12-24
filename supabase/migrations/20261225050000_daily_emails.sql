-- Until Zoho has reviewed the account, it takes 100 emails a day. Codes keep their share only when DayDesk knows the real limit
-- (04-architecture.md section 6.1). A later change raises it once the review is passed.
alter table public.platform_settings alter column daily_emails set default 100;
update public.platform_settings set daily_emails = 100;
