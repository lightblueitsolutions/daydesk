-- Demo Exports Private Limited: the two seat requests from the prototype. 28 of its PCs have a seat, so it pays for 28.
do $demo$
declare
  demo constant uuid := (select id from public.entities where org_id = '4820193756');
  owner constant uuid := (
    select u.id from public.users u join public.roles r on r.id = u.role_id
    where u.entity_id = demo and r.base = 'super_admin' order by u.created_at, u.id limit 1);
begin
  update public.subscriptions set pc_seats = 28 where entity_id = demo and pc_seats = 27;
  insert into public.seat_requests (id, entity_id, sequence, requested_by, pc_seats, work_seats, state, created_at, decided_at)
    values
      (gen_random_uuid(), demo, 6, owner, 5, 4, 'approved', '2026-12-02 10:00+05:30', '2026-12-02 12:00+05:30'),
      (gen_random_uuid(), demo, 7, owner, 3, 0, 'waiting', '2026-12-22 11:05+05:30', null);
  insert into app.counters (entity_id, kind, last) values (demo, 'seat_request', 7);
end $demo$;
