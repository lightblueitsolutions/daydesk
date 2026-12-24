-- Supabase refuses a change without a WHERE when the website asks for it, so the console could never save its prices.
-- Only the last line of the change is new.
create or replace function public.prices_save(session_hash text, typed jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  was constant public.platform_settings := (select s from public.platform_settings s for update);
  field text;
begin
  foreach field in array array['pc_list_price', 'work_list_price', 'pc_lowest_price', 'work_lowest_price'] loop
    perform app.need(coalesce(typed ->> field, '0') ~ '^[0-9]{1,8}(\.[0-9]{1,2})?$', field);
  end loop;
  perform app.need(typed ->> 'yearly_discount_percent' ~ '^[0-9]{1,3}(\.[0-9]{1,2})?$'
    and (typed ->> 'yearly_discount_percent')::numeric <= 100, 'yearly_discount_percent');
  perform app.need(char_length(trim(typed ->> 'support_name')) between 2 and 120, 'support_name');
  perform app.need(trim(typed ->> 'support_email') ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$', 'support_email');
  update public.platform_settings set
    pc_list_price = (typed ->> 'pc_list_price')::numeric, work_list_price = (typed ->> 'work_list_price')::numeric,
    pc_lowest_price = (typed ->> 'pc_lowest_price')::numeric,
    work_lowest_price = (typed ->> 'work_lowest_price')::numeric,
    yearly_discount_percent = (typed ->> 'yearly_discount_percent')::numeric,
    support_name = trim(typed ->> 'support_name'), support_email = lower(trim(typed ->> 'support_email'))
  where only_row;
  perform app.write_platform_audit(session.admin_id, 'Prices and support contact changed', null, null,
    to_jsonb(was) - '{only_row,updated_at}'::text[],
    (select to_jsonb(s) - '{only_row,updated_at}'::text[] from public.platform_settings s), host(session.ip), session.device);
end $$;
