-- Demo Exports Private Limited: the made-up clients, projects and tasks from the prototype.
--
-- The prototype's status "Blocked" doesn't exist in the product (04-architecture.md section 21), so that task is still to
-- be done. Its checklists, repeating tasks and dependencies come with M22, and logged time with the timer (M23).
do $demo$
declare
  demo constant uuid := (select id from public.entities where org_id = '4820193756');
begin
  insert into public.clients (entity_id, code, name, country, city, currency, payment_terms, tax_id, contact_name, phone, email)
    select demo, c.* from (values
    ('CL-01', 'Gulf Harbour Foods LLC', 'United Arab Emirates', 'Dubai', 'AED', '30 days', 'TRN 100-2345-6789 (sample)', 'Omar Haddad', '+971 4 000 1234', 'buying@gulfharbour.example'),
    ('CL-02', 'Van der Berg Imports BV', 'Netherlands', 'Rotterdam', 'EUR', '45 days', 'VAT NL000000000B01 (sample)', 'Sanne de Vries', '+31 10 000 0000', 'orders@vdberg.example'),
    ('CL-03', 'Pacific Spice Traders Pte Ltd', 'Singapore', 'Singapore', 'USD', '30 days', 'UEN 200000000K (sample)', 'Lim Wei', '+65 6000 0000', 'trade@pacificspice.example'),
    ('CL-04', 'Demo Exports (internal)', 'India', 'Kochi', 'INR', null, null, 'Arjun Menon', '+91 484 400 1100', 'md@demoexports.example')
    ) as c;
  insert into public.task_types (entity_id, name, place) values (demo, 'Shipment', 4), (demo, 'Document', 5);

  insert into public.projects (entity_id, code, name, client_id, owner_id, team_id, status, start_on, due_on, is_billable)
    select demo, p.code, p.name, c.id, u.id, t.id, p.status, p.start_on::date, p.due_on::date, p.is_billable
    from (values
    ('P001', 'Container booking — Dubai order', 'CL-01', '40128375', 'Sales', 'active', '2026-12-01', '2027-01-05', true),
    ('P002', 'Supplier onboarding — spice growers', 'CL-04', '40128412', 'Purchase', 'active', '2026-11-25', '2026-12-31', false),
    ('P003', 'Monthly GST filing — December', 'CL-04', '40128449', 'Accounts', 'active', '2026-12-01', '2027-01-11', false),
    ('P004', 'Trade fair catalogue 2027', 'CL-04', '40128375', 'Creative', 'active', '2026-11-20', '2027-01-15', false),
    ('P005', 'Rotterdam shipment — cashew lot 14', 'CL-02', '40128486', 'Logistics', 'active', '2026-12-08', '2026-12-28', true),
    ('P006', 'Mumbai key accounts — Q1 plan', 'CL-03', '40128523', 'Mumbai', 'active', '2026-12-14', '2027-01-31', true),
    ('P007', 'Warehouse stock audit — Q3', 'CL-04', '40128486', 'Logistics', 'completed', '2026-10-01', '2026-11-30', false),
    ('P008', 'Export incentive claims (RoDTEP)', 'CL-04', '40128449', 'Accounts', 'on_hold', '2026-12-15', '2027-02-20', false),
    ('P009', 'Dubai order — documents', 'CL-01', '40128486', 'Logistics', 'active', '2026-12-10', '2027-01-02', true)
    ) as p (code, name, client, owner, team, status, start_on, due_on, is_billable)
    join public.clients c on c.entity_id = demo and c.code = p.client
    join public.users u on u.entity_id = demo and u.user_number = p.owner
    join public.teams t on t.entity_id = demo and t.name = p.team;
  update public.projects p set parent_id = up.id from public.projects up
    where p.entity_id = demo and p.code = 'P009' and up.entity_id = demo and up.code = 'P001';
  insert into public.boards (entity_id, project_id, name, place)
    select demo, p.id, b.name, b.place from (values
    ('P001', 'Booking', 1),
    ('P001', 'Payment', 2),
    ('P002', 'Onboarding', 1),
    ('P003', 'Filing', 1),
    ('P004', 'Design', 1),
    ('P004', 'Print', 2),
    ('P005', 'Shipment', 1),
    ('P006', 'Accounts', 1),
    ('P007', 'Audit', 1),
    ('P008', 'Claims', 1),
    ('P009', 'Documents', 1)
    ) as b (project, name, place)
    join public.projects p on p.entity_id = demo and p.code = b.project;

  -- Each task was made by the owner of its project, who also watches it.
  insert into public.tasks (entity_id, project_id, board_id, sequence, code, type_id, title, assignee_id, created_by, status,
      priority, due_on, estimate_min, is_billable, completed_at)
    select demo, p.id, b.id, right(t.code, 3)::int, t.code, y.id, t.title, u.id, coalesce(p.owner_id, u.id), t.status, t.priority,
      t.due_on::date, t.estimate_min, coalesce(p.is_billable, false),
      case when t.status = 'done' then (t.due_on || ' 17:00+05:30')::timestamptz end
    from (values
    ('P001-TSK-001', 'P001', 'Booking', 'Confirm order quantity with buyer', '40128597', 'done', 'high', '2026-12-10', 180, 'Task'),
    ('P001-TSK-002', 'P001', 'Payment', 'Get freight quotes from 3 forwarders', '40128634', 'done', 'high', '2026-12-13', 240, 'Task'),
    ('P001-TSK-003', 'P001', 'Booking', 'Book 2 × 40 ft reefer containers', '40128597', 'in_progress', 'urgent', '2026-12-23', 300, 'Task'),
    ('P001-TSK-004', 'P001', 'Payment', 'Prepare proforma invoice PI-2291', '40128634', 'in_review', 'high', '2026-12-22', 180, 'Task'),
    ('P001-TSK-005', 'P001', 'Booking', 'Collect 30% advance payment', '40128708', 'in_progress', 'high', '2026-12-25', 120, 'Task'),
    ('P001-TSK-006', 'P001', 'Payment', 'Arrange cargo insurance', '40128671', 'todo', 'normal', '2026-12-27', 120, 'Task'),
    ('P001-TSK-007', 'P001', 'Booking', 'Confirm stuffing date with warehouse', '40128597', 'todo', 'normal', '2026-12-28', 60, 'Task'),
    ('P001-TSK-008', 'P001', 'Payment', 'Send shipment schedule to buyer', '40128634', 'todo', 'low', '2026-12-31', 60, 'Task'),
    ('P001-TSK-009', 'P001', 'Booking', 'Follow up balance payment', '40128708', 'todo', 'normal', '2027-01-05', 60, 'Task'),
    ('P009-TSK-001', 'P009', 'Documents', 'File shipping bill on ICEGATE', '40129041', 'in_progress', 'urgent', '2026-12-24', 180, 'Task'),
    ('P009-TSK-002', 'P009', 'Documents', 'Draft bill of lading', '40129078', 'todo', 'high', '2026-12-26', 120, 'Task'),
    ('P009-TSK-003', 'P009', 'Documents', 'Certificate of origin', '40129041', 'in_review', 'high', '2026-12-23', 120, 'Task'),
    ('P009-TSK-004', 'P009', 'Documents', 'Phytosanitary certificate', '40129374', 'todo', 'high', '2026-12-27', 180, 'Task'),
    ('P009-TSK-005', 'P009', 'Documents', 'Packing list and invoice set', '40129078', 'done', 'normal', '2026-12-20', 120, 'Task'),
    ('P002-TSK-001', 'P002', 'Onboarding', 'Shortlist 12 pepper growers in Idukki', '40128819', 'done', 'high', '2026-12-07', 360, 'Task'),
    ('P002-TSK-002', 'P002', 'Onboarding', 'Collect FSSAI and organic certificates', '40128856', 'in_progress', 'high', '2026-12-24', 300, 'Task'),
    ('P002-TSK-003', 'P002', 'Onboarding', 'Visit and grade samples', '40128893', 'in_progress', 'normal', '2026-12-26', 480, 'Task'),
    ('P002-TSK-004', 'P002', 'Onboarding', 'Negotiate price for Jan lots', '40128819', 'todo', 'high', '2026-12-29', 240, 'Task'),
    ('P002-TSK-005', 'P002', 'Onboarding', 'Create supplier records in Tally', '40128856', 'todo', 'normal', '2026-12-30', 120, 'Task'),
    ('P002-TSK-006', 'P002', 'Onboarding', 'Sign supply agreements', '40128412', 'todo', 'high', '2026-12-31', 180, 'Task'),
    ('P002-TSK-007', 'P002', 'Onboarding', 'Supplier payment terms memo', '40128819', 'todo', 'normal', '2026-12-21', 120, 'Task'),
    ('P003-TSK-001', 'P003', 'Filing', 'Reconcile sales register with e-invoices', '40128967', 'in_progress', 'high', '2026-12-25', 360, 'Task'),
    ('P003-TSK-002', 'P003', 'Filing', 'GSTR-1 draft', '40128930', 'todo', 'high', '2027-01-01', 240, 'Task'),
    ('P003-TSK-003', 'P003', 'Filing', 'Match purchase ITC with GSTR-2B', '40128967', 'todo', 'high', '2027-01-03', 300, 'Task'),
    ('P003-TSK-004', 'P003', 'Filing', 'Mumbai branch invoices upload', '40129004', 'in_progress', 'normal', '2026-12-24', 180, 'Task'),
    ('P003-TSK-005', 'P003', 'Filing', 'Review and file GSTR-3B', '40128449', 'todo', 'urgent', '2027-01-09', 120, 'Task'),
    ('P003-TSK-006', 'P003', 'Filing', 'Bank reconciliation — December', '40128930', 'in_review', 'normal', '2026-12-23', 240, 'Task'),
    ('P004-TSK-001', 'P004', 'Design', 'Catalogue cover design', '40129263', 'in_review', 'high', '2026-12-22', 600, 'Milestone'),
    ('P004-TSK-002', 'P004', 'Print', 'Product photo retouching (48 SKUs)', '40129263', 'in_progress', 'high', '2026-12-28', 960, 'Task'),
    ('P004-TSK-003', 'P004', 'Design', 'Write product descriptions', '40129300', 'in_progress', 'normal', '2026-12-27', 720, 'Task'),
    ('P004-TSK-004', 'P004', 'Print', 'Booth banner 3 m × 2 m', '40129263', 'todo', 'normal', '2027-01-01', 360, 'Task'),
    ('P004-TSK-005', 'P004', 'Design', 'Short product reel for social', '40129300', 'todo', 'normal', '2027-01-03', 480, 'Task'),
    ('P004-TSK-006', 'P004', 'Print', 'Printer quotes (3 vendors)', '40129300', 'done', 'low', '2026-12-16', 120, 'Task'),
    ('P004-TSK-007', 'P004', 'Design', 'Translate catalogue to Arabic', '40129300', 'todo', 'low', '2027-01-11', 360, 'Task'),
    ('P004-TSK-008', 'P004', 'Print', 'Final print proof approval', '40128375', 'todo', 'high', '2027-01-12', 60, 'Task'),
    ('P004-TSK-009', 'P004', 'Design', 'Price sheet insert', '40128597', 'todo', 'normal', '2027-01-05', 120, 'Task'),
    ('P004-TSK-010', 'P004', 'Print', 'Trade fair badge list', '40129226', 'done', 'low', '2026-12-19', 60, 'Task'),
    ('P004-TSK-011', 'P004', 'Design', 'Booth furniture order', '40129226', 'todo', 'low', '2027-01-06', 60, 'Task'),
    ('P004-TSK-012', 'P004', 'Print', 'Social media teaser posts', '40129300', 'in_progress', 'normal', '2026-12-25', 240, 'Task'),
    ('P004-TSK-013', 'P004', 'Design', 'Catalogue layout — inner pages', '40129263', 'in_progress', 'high', '2026-12-29', 840, 'Task'),
    ('P004-TSK-014', 'P004', 'Print', 'Visitor feedback form', '40129300', 'todo', 'low', '2027-01-09', 60, 'Task'),
    ('P004-TSK-015', 'P004', 'Design', 'QR code landing page copy', '40129300', 'todo', 'low', '2027-01-07', 120, 'Task'),
    ('P004-TSK-016', 'P004', 'Print', 'Courier catalogues to Mumbai', '40129226', 'todo', 'low', '2027-01-13', 60, 'Task'),
    ('P004-TSK-017', 'P004', 'Design', 'Brand colour check on proofs', '40129263', 'todo', 'normal', '2027-01-10', 120, 'Task'),
    ('P004-TSK-018', 'P004', 'Print', 'Photo shoot schedule', '40129263', 'done', 'normal', '2026-12-12', 60, 'Task'),
    ('P004-TSK-019', 'P004', 'Design', 'Export of 3D booth render', '40129263', 'in_progress', 'normal', '2026-12-26', 540, 'Task'),
    ('P005-TSK-001', 'P005', 'Shipment', 'Fumigation booking', '40129115', 'done', 'high', '2026-12-19', 120, 'Task'),
    ('P005-TSK-002', 'P005', 'Shipment', 'Container stuffing supervision', '40129115', 'in_progress', 'urgent', '2026-12-22', 360, 'Task'),
    ('P005-TSK-003', 'P005', 'Shipment', 'Quality check — cashew lot 14', '40129189', 'in_review', 'high', '2026-12-22', 240, 'Task'),
    ('P005-TSK-004', 'P005', 'Shipment', 'File shipping bill', '40129041', 'todo', 'high', '2026-12-24', 120, 'Task'),
    ('P005-TSK-005', 'P005', 'Shipment', 'Send pre-alert to buyer', '40128486', 'todo', 'normal', '2026-12-25', 60, 'Task'),
    ('P005-TSK-006', 'P005', 'Shipment', 'Weighbridge slips upload', '40129374', 'in_progress', 'normal', '2026-12-23', 60, 'Task'),
    ('P006-TSK-001', 'P006', 'Accounts', 'List top 20 accounts by revenue', '40128745', 'done', 'high', '2026-12-17', 180, 'Task'),
    ('P006-TSK-002', 'P006', 'Accounts', 'Visit plan for January', '40128782', 'in_progress', 'normal', '2026-12-26', 240, 'Task'),
    ('P006-TSK-003', 'P006', 'Accounts', 'Quarterly price revision letters', '40128745', 'todo', 'high', '2026-12-30', 180, 'Task'),
    ('P006-TSK-004', 'P006', 'Accounts', 'Collect pending C-forms', '40129004', 'todo', 'normal', '2027-01-01', 120, 'Task'),
    ('P006-TSK-005', 'P006', 'Accounts', 'Reception: courier tracker', '40129337', 'in_progress', 'low', '2026-12-24', 60, 'Task'),
    ('P006-TSK-006', 'P006', 'Accounts', 'Samples dispatch to Singapore', '40128782', 'todo', 'normal', '2026-12-28', 120, 'Task'),
    ('P007-TSK-001', 'P007', 'Audit', 'Count stores bin by bin', '40129152', 'done', 'normal', '2026-11-22', 600, 'Task'),
    ('P007-TSK-002', 'P007', 'Audit', 'Variance report', '40128893', 'done', 'normal', '2026-11-27', 240, 'Task'),
    ('P007-TSK-003', 'P007', 'Audit', 'Write-off approval', '40128486', 'done', 'low', '2026-11-28', 60, 'Task'),
    ('P008-TSK-001', 'P008', 'Claims', 'List eligible shipping bills', '40128930', 'todo', 'normal', '2027-01-16', 240, 'Task'),
    ('P008-TSK-002', 'P008', 'Claims', 'Prepare claim on DGFT portal', '40128967', 'todo', 'normal', '2027-01-31', 360, 'Task'),
    ('TSK-0017', null, null, 'Renew office internet plan', '40128338', 'todo', 'normal', '2026-12-26', 60, 'Task'),
    ('TSK-0018', null, null, 'Collect Diwali bonus vouchers list', '40129226', 'done', 'low', '2026-11-12', 60, 'Task'),
    ('TSK-0019', null, null, 'Update company letterhead', '40129300', 'in_progress', 'low', '2026-12-25', 120, 'Task'),
    ('TSK-0020', null, null, 'Fire safety drill notice', '40128338', 'todo', 'normal', '2026-12-30', 60, 'Task')
    ) as t (code, project, board, title, who, status, priority, due_on, estimate_min, type)
    join public.users u on u.entity_id = demo and u.user_number = t.who
    join public.task_types y on y.entity_id = demo and y.name = t.type
    left join public.projects p on p.entity_id = demo and p.code = t.project
    left join public.boards b on b.entity_id = demo and b.project_id = p.id and b.name = t.board
    order by t.code;
  update public.projects p set last_task = (
      select max(t.sequence) from public.tasks t where t.entity_id = demo and t.project_id = p.id)
    where p.entity_id = demo;
  insert into app.counters (entity_id, kind, last) values (demo, 'project', 9), (demo, 'task', 20);
  insert into public.task_watchers (entity_id, task_id, person_id)
    select demo, t.id, p.owner_id from public.tasks t join public.projects p on p.id = t.project_id where t.entity_id = demo;
  insert into public.task_labels (entity_id, task_id, label)
    select demo, t.id, l.label from (values
    ('admin', array['TSK-0017', 'TSK-0018', 'TSK-0019', 'TSK-0020']),
    ('design', array['P001-TSK-003', 'P009-TSK-002', 'P009-TSK-003', 'P002-TSK-006', 'P003-TSK-006', 'P004-TSK-004', 'P004-TSK-012', 'P004-TSK-013', 'P004-TSK-018', 'P005-TSK-001', 'P005-TSK-003', 'P007-TSK-001', 'P007-TSK-003']),
    ('docs', array['P001-TSK-001', 'P001-TSK-005', 'P002-TSK-001', 'P002-TSK-007', 'P004-TSK-003', 'P004-TSK-015', 'P005-TSK-002', 'P008-TSK-002']),
    ('export', array['P001-TSK-002', 'P009-TSK-001', 'P009-TSK-005', 'P003-TSK-002', 'P003-TSK-004', 'P003-TSK-005', 'P004-TSK-008', 'P004-TSK-014', 'P004-TSK-017', 'P006-TSK-004', 'P007-TSK-002', 'P008-TSK-001']),
    ('finance', array['P001-TSK-006', 'P001-TSK-009', 'P009-TSK-004', 'P003-TSK-001', 'P004-TSK-005', 'P004-TSK-009', 'P004-TSK-010']),
    ('print', array['P001-TSK-007', 'P004-TSK-016', 'P005-TSK-005', 'P006-TSK-001', 'P006-TSK-002']),
    ('q1', array['P002-TSK-002', 'P002-TSK-003', 'P002-TSK-004', 'P005-TSK-004', 'P005-TSK-006', 'P006-TSK-005']),
    ('urgent-buyer', array['P001-TSK-004', 'P001-TSK-008', 'P002-TSK-005', 'P003-TSK-003', 'P004-TSK-001', 'P004-TSK-002', 'P004-TSK-006', 'P004-TSK-007', 'P004-TSK-011', 'P004-TSK-019', 'P006-TSK-003', 'P006-TSK-006'])
    ) as l (label, codes)
    join public.tasks t on t.entity_id = demo and t.code = any (l.codes);

  insert into public.task_comments (entity_id, task_id, author_id, created_at, words, mentions)
    select demo, t.id, u.id, c.at::timestamptz, c.words,
      case when m.id is null then '[]' else jsonb_build_array(
        jsonb_build_object('id', m.id, 'name', app.full_name(m), 'said', c.said)) end
    from (values
    ('40128375', '2026-12-21 16:20+05:30', 'Karthik',
      '@Karthik please use the new Jan price list and add the reefer surcharge line.'),
    ('40128634', '2026-12-21 17:05+05:30', 'Meera',
      'Done. Sent for review. @Meera can you check the HS codes?'),
    ('40128597', '2026-12-22 09:48+05:30', null,
      'HS codes are fine. One typo in consignee address, fixing it.')
    ) as c (who, at, said, words)
    join public.tasks t on t.entity_id = demo and t.code = 'P001-TSK-004'
    join public.users u on u.entity_id = demo and u.user_number = c.who
    left join public.users m on m.entity_id = demo and m.first_name = c.said;
  insert into public.task_history (entity_id, task_id, actor_id, actor_name, created_at, field, was, now_is)
    select demo, t.id, u.id, app.full_name(u), h.at::timestamptz, h.field, h.was, h.now_is
    from (values
    ('40128634', '2026-12-21 11:02+05:30', 'status', 'todo', 'in_progress'),
    ('40128634', '2026-12-21 17:04+05:30', 'status', 'in_progress', 'in_review'),
    ('40128597', '2026-12-22 09:50+05:30', 'description', null, null)
    ) as h (who, at, field, was, now_is)
    join public.tasks t on t.entity_id = demo and t.code = 'P001-TSK-004'
    join public.users u on u.entity_id = demo and u.user_number = h.who;
end $demo$;
