/**
 * Demo Exports has 31 seats, so that a first real device gets one. In the prototype it has 28, DEV-029 waits for one, and the
 * request for 3 more isn't decided.
 */
export const demoAsInThePrototype = [
  "select set_config('app.settling_seats', 'on', true)",
  `update public.devices p set seat_state = 'waiting' from public.entities e
    where e.id = p.entity_id and e.is_demo and p.number = 'DEV-029'`,
  // Its alert is there already.
  "delete from public.alerts where type = 'seat_waiting' and fired_at = now()",
  "delete from app.outbox where event = 'seat_waiting' and created_at = now()",
  `update public.seat_requests r set state = 'waiting', decided_at = null from public.entities e
    where e.id = r.entity_id and e.is_demo and r.sequence = 7`,
  `update public.subscriptions s set device_seats = 28 from public.entities e
    where e.id = s.entity_id and e.is_demo`,
  "select set_config('app.settling_seats', '', true)",
];
