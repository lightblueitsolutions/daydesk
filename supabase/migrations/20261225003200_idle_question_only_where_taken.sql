-- M16: a PC doesn't ask what someone was doing while the site would refuse the answer.
-- As before. idleAfterMinutes is empty on someone's own company PC while a second Windows account is in use there
-- (app.shown_to): nothing is shown there then, and no answer is taken.
create or replace function app.pc_settings(pc public.pcs) returns jsonb
language sql stable set search_path = '' as $$
  select case when not app.may_record(pc) then jsonb_build_object('record', false)
    else jsonb_build_object(
      'record', true,
      'idleAfterMinutes', case when not (pc.pc_use = 'personal' and pc.ownership = 'company' and (
          select count(*) from public.pc_accounts o where o.pc_id = pc.id and o.last_used_at > now() - interval '7 days') > 1)
        then e.idle_after_minutes end,
      'company', e.name,
      'noticeVersion', 1,
      'wholePcSignals', pc.ownership = 'company',
      'clipboard', e.clipboard_since is not null,
      'privateMinutes', e.private_limit_minutes,
      'accounts', coalesce((
        select jsonb_agg(jsonb_build_object('name', a.name, 'fingerprint', a.fingerprint)
            || case when pc.pc_use = 'multi_user' and a.person_id is null then '{"record": false}'
              else app.account_settings(pc, coalesce(pc.person_id, a.person_id)) end
          order by app.account_name(a.name), a.id)
        from public.pc_accounts a
        where a.pc_id = pc.id and (a.is_work_account or (pc.pc_use = 'multi_user' and a.person_id is not null))), '[]'),
      'otherAccounts', case when pc.ownership = 'employee' then jsonb_build_object('record', false)
        else app.account_settings(pc, pc.person_id) end) end
  from public.entities e where e.id = pc.entity_id;
$$;
