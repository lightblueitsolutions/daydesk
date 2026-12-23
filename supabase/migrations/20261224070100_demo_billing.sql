-- Demo Exports Private Limited: the made-up rates, exchange rates and budgets from the prototype.
do $demo$
declare
  demo constant uuid := (select id from public.entities where org_id = '4820193756');
  boss constant uuid := (select u.id from public.users u where u.entity_id = demo and u.user_number = '40128301');
begin
  insert into public.exchange_rates (entity_id, currency, per_unit, starts_on, created_by)
    values (demo, 'USD', 84.95, '2026-12-01', boss), (demo, 'EUR', 89.40, '2026-12-01', boss), (demo, 'AED', 23.13, '2026-12-01', boss);
  insert into public.rates (entity_id, level, client_id, amount, currency, starts_on, created_by)
    select demo, 'client', c.id, 180, 'AED', '2026-12-01', boss from public.clients c where c.entity_id = demo and c.code = 'CL-01';
  insert into public.rates (entity_id, level, project_id, amount, currency, starts_on, created_by)
    select demo, 'project', p.id, 55, 'EUR', '2026-12-08', boss from public.projects p where p.entity_id = demo and p.code = 'P005';
  insert into public.rates (entity_id, level, job_title, amount, currency, starts_on, created_by)
    values (demo, 'role', 'Documentation Executive', 1200, 'INR', '2026-04-01', boss);
  insert into public.rates (entity_id, level, person_id, amount, currency, starts_on, created_by)
    select demo, 'person', u.id, 2500, 'INR', '2026-04-01', boss from public.users u where u.entity_id = demo and u.user_number = '40128486';
  insert into public.budgets (entity_id, project_id, place, minutes, amount, created_by)
    select demo, p.id, 1, b.hours * 60, b.amount, boss from (values
      ('P001', 120, 240000), ('P002', 80, null), ('P003', 36, null), ('P004', 160, 180000), ('P005', 60, 150000),
      ('P006', 70, 120000), ('P007', 50, null), ('P008', 30, null), ('P009', 40, 60000)) as b (code, hours, amount)
    join public.projects p on p.entity_id = demo and p.code = b.code;
end $demo$;
