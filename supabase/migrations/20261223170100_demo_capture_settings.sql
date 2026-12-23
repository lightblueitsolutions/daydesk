-- Demo Exports Private Limited: the capture settings from the prototype.
do $demo$
declare
  demo constant uuid := (select id from public.entities where org_id = '4820193756');
begin
  insert into public.capture_settings (entity_id, level, role_id, shot_minutes)
    select demo, 'role', r.id, 20 from public.roles r where r.entity_id = demo and r.name = 'Manager';
  insert into public.capture_settings (entity_id, level, location_id, shot_minutes, blur)
    select demo, 'location', l.id, s.minutes, s.blur
    from (values ('Warehouse', 15, false), ('Mumbai Branch', 10, true)) as s (name, minutes, blur)
    join public.locations l on l.entity_id = demo and l.name = s.name;
  insert into public.capture_settings (entity_id, level, person_id, shot_minutes, blur, shots_off)
    select demo, 'person', u.id, 10, s.blur, s.off
    from (values ('40128449', false, true), ('Reshma Krishnan', true, false)) as s (who, blur, off)
    join public.users u on u.entity_id = demo and s.who in (u.user_number, u.first_name || ' ' || u.last_name);
  insert into public.capture_settings (entity_id, level, pc_id, shot_minutes)
    select demo, 'pc', p.id, 5 from public.pcs p where p.entity_id = demo and p.number = 'PC-023';
end $demo$;
