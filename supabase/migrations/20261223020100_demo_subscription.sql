-- Demo Exports Private Limited: the plan, seats and prices from the prototype, paid to 31 December.
do $demo$
declare
  demo constant uuid := (select id from public.entities where org_id = '4820193756');
  term uuid;
begin
  insert into public.subscriptions (entity_id, plan, pc_seats, work_seats, price, pc_price, work_price, currency,
      term_start, term_end)
    values (demo, 'both', 27, 30, 'custom', 500, 100, 'INR', '2026-11-02', '2027-11-01')
    returning id into term;
  insert into public.payments (entity_id, subscription_id, invoice_number, amount, currency, due_on, covers_until,
      paid_on, reference, status)
    values
      (demo, term, 'DEMO-1', 16500, 'INR', '2026-11-09', '2026-11-30', '2026-11-05', 'NEFT (sample)', 'paid'),
      (demo, term, 'DEMO-2', 16500, 'INR', '2026-12-08', '2026-12-31', '2026-12-04', 'NEFT (sample)', 'paid');
end $demo$;
