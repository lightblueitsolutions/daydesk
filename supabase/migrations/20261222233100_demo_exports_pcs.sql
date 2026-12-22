-- Demo Exports Private Limited: the 30 PCs from the prototype. No real PC stands behind them, so none has a key.
do $demo$
declare
  demo constant uuid := (select id from public.entities where org_id = '4820193756');
begin
  insert into public.pcs (entity_id, sequence, windows_name, windows_version, program_version, seat_state, pc_use,
      ownership, person_id, location_id, area_id, last_seen_at, clock_offset_seconds)
    select demo, pc.sequence, pc.windows_name, pc.windows_version, pc.program_version, pc.seat_state, pc.pc_use,
      pc.ownership, u.id, l.id, a.id, pc.last_seen_at::timestamptz, pc.clock_offset_seconds
    from (values
    (1, 'DEX-HO-MGT-01', '10.0.22631', '1.4.2', 'ok', 'personal', 'company', '40128338', 'Head Office', 'Management', '2026-12-22 11:39+05:30', 0),
    (2, 'DEX-HO-SAL-01', '10.0.22631', '1.4.2', 'ok', 'personal', 'company', '40128375', 'Head Office', 'Sales', '2026-12-22 11:39+05:30', 0),
    (3, 'DEX-HO-PUR-01', '10.0.22631', '1.4.2', 'ok', 'personal', 'company', '40128412', 'Head Office', 'Purchase', '2026-12-22 11:39+05:30', 0),
    (4, 'DEX-HO-ACC-01', '10.0.22631', '1.4.2', 'ok', 'personal', 'company', '40128449', 'Head Office', 'Accounts', '2026-12-22 11:39+05:30', 0),
    (5, 'DEX-PO-DOC-01', '10.0.22631', '1.4.2', 'ok', 'personal', 'company', '40128486', 'Port Office', 'Documentation', '2026-12-22 11:39+05:30', 0),
    (6, 'DEX-MU-SAL-01', '10.0.22631', '1.4.2', 'ok', 'personal', 'company', '40128523', 'Mumbai Branch', 'Sales', '2026-12-22 11:39+05:30', 0),
    (7, 'DEX-HO-SAL-02', '10.0.22631', '1.4.2', 'ok', 'personal', 'company', '40128597', 'Head Office', 'Sales', '2026-12-22 11:39+05:30', 0),
    (8, 'DEX-HO-SAL-03', '10.0.22631', '1.4.2', 'ok', 'personal', 'company', '40128634', 'Head Office', 'Sales', '2026-12-22 11:39+05:30', 0),
    (9, 'DEX-HO-SAL-04', '10.0.22631', '1.4.2', 'ok', 'personal', 'company', '40128671', 'Head Office', 'Sales', '2026-12-22 11:39+05:30', 0),
    (10, 'DEX-HO-SAL-05', '10.0.19045', '1.4.2', 'ok', 'personal', 'company', '40128708', 'Head Office', 'Sales', '2026-12-22 11:39+05:30', 720),
    (11, 'AYESHA-HOME-PC', '10.0.22631', '1.4.2', 'ok', 'personal', 'employee', '40128745', 'Mumbai Branch', 'Sales', '2026-12-22 11:39+05:30', 0),
    (12, 'DEX-MU-SAL-02', '10.0.22631', '1.4.2', 'ok', 'personal', 'company', '40128782', 'Mumbai Branch', 'Sales', '2026-12-19 18:52+05:30', 0),
    (13, 'DEX-HO-PUR-02', '10.0.22631', '1.4.2', 'ok', 'personal', 'company', '40128819', 'Head Office', 'Purchase', '2026-12-22 11:39+05:30', 0),
    (14, 'DEX-HO-PUR-03', '10.0.19045', '1.4.2', 'ok', 'personal', 'company', '40128856', 'Head Office', 'Purchase', '2026-12-22 11:39+05:30', 0),
    (15, 'DEX-WH-STO-01', '10.0.19045', '1.4.2', 'ok', 'personal', 'company', '40128893', 'Warehouse', 'Stores', '2026-12-22 11:39+05:30', 0),
    (16, 'DEX-HO-ACC-02', '10.0.22631', '1.4.2', 'ok', 'personal', 'company', '40128930', 'Head Office', 'Accounts', '2026-12-22 11:39+05:30', 0),
    (17, 'DEX-HO-ACC-03', '10.0.22631', '1.4.2', 'ok', 'personal', 'company', '40128967', 'Head Office', 'Accounts', '2026-12-22 11:39+05:30', 0),
    (18, 'SANJAY-OWN-PC', '10.0.22631', '1.4.2', 'ok', 'multi_user', 'employee', null, 'Mumbai Branch', 'Accounts', '2026-12-22 11:39+05:30', 0),
    (19, 'DEX-PO-DOC-02', '10.0.22631', '1.4.2', 'ok', 'multi_user', 'company', null, 'Port Office', 'Documentation', '2026-12-22 11:39+05:30', 0),
    (20, 'DEX-WH-DIS-01', '10.0.19045', '1.4.2', 'ok', 'personal', 'company', '40129115', 'Warehouse', 'Dispatch', '2026-12-22 11:39+05:30', 0),
    (21, 'DEX-WH-STO-02', '10.0.19045', '1.4.2', 'ok', 'personal', 'company', '40129152', 'Warehouse', 'Stores', '2026-12-22 11:39+05:30', 0),
    (22, 'DEX-WH-QC-01', '10.0.19045', '1.4.2', 'ok', 'personal', 'company', '40129189', 'Warehouse', 'Quality', '2026-12-22 11:39+05:30', 0),
    (23, 'DEX-HO-FD-01', '10.0.19045', '1.4.2', 'ok', 'shared', 'company', null, 'Head Office', 'Front Desk', '2026-12-22 11:39+05:30', 0),
    (24, 'DEX-HO-MKT-01', '10.0.22631', '1.4.2', 'ok', 'personal', 'company', '40129263', 'Head Office', 'Marketing', '2026-12-22 11:39+05:30', 0),
    (25, 'NEHA-LAPTOP', '10.0.22631', '1.4.2', 'ok', 'personal', 'employee', '40129300', 'Head Office', 'Marketing', '2026-12-22 11:39+05:30', 0),
    (26, 'DEEPAK-OWN-PC', '10.0.22631', '1.4.2', 'ok', 'shared', 'employee', null, 'Port Office', 'Dispatch', '2026-12-22 11:39+05:30', 0),
    (27, 'DEX-WH-DIS-02', '10.0.19045', '1.4.2', 'ok', 'shared', 'company', null, 'Warehouse', 'Dispatch', '2026-12-22 11:39+05:30', 0),
    (28, 'DEX-MU-FD-01', '10.0.19045', '1.4.2', 'unassigned', null, null, null, 'Mumbai Branch', 'Front Desk', '2026-12-22 11:39+05:30', 0),
    (29, 'DEX-WH-NEW-07', '10.0.19045', '1.4.2', 'waiting', 'shared', 'company', null, 'Warehouse', 'Dispatch', '2026-12-22 10:58+05:30', 0),
    (30, 'DEX-HO-FD-02', '10.0.19045', '1.4.2', 'ok', 'personal', 'company', '40129226', 'Head Office', 'Front Desk', '2026-12-22 11:39+05:30', 0)
    ) as pc (sequence, windows_name, windows_version, program_version, seat_state, pc_use, ownership, person, location,
      area, last_seen_at, clock_offset_seconds)
    join public.locations l on l.entity_id = demo and l.name = pc.location
    join public.areas a on a.entity_id = demo and a.location_id = l.id and a.name = pc.area
    left join public.users u on u.entity_id = demo and u.user_number = pc.person;

  -- The next PC to join is PC-031.
  insert into app.counters (entity_id, kind, last) values (demo, 'pc', 30);
end $demo$;
