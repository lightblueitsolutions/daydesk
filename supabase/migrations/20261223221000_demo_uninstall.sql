-- Demo Exports Private Limited: the two uninstall attempts from the prototype.
do $demo$
declare
  demo constant uuid := (select id from public.entities where org_id = '4820193756');
begin
  insert into public.uninstall_requests (id, entity_id, sequence, pc_id, asked_at, typed_number, approver_id, tries, state, reason)
    select gen_random_uuid(), demo, a.sequence, p.id, a.at::timestamptz, a.typed, u.id, a.tries, a.state, a.reason
    from (values
      (11, 'PC-021', '2026-12-18 17:40+05:30', '40128999', 3, 'refused', 'unknown'),
      (12, 'PC-020', '2026-12-22 10:12+05:30', '40128338', 1, 'waiting', null)
    ) as a (sequence, pc, at, typed, tries, state, reason)
    join public.pcs p on p.entity_id = demo and p.number = a.pc
    left join public.users u on u.entity_id = demo and u.user_number = a.typed;
  insert into app.counters (entity_id, kind, last) values (demo, 'uninstall', 12);
end $demo$;
