-- Demo Exports Private Limited: the made-up company from the prototype. It stays in production, marked demo and left out
-- of usage totals (04-architecture.md section 9). Every address ends in .example and nobody has a mobile number, so it
-- can't receive a real message. The office numbers start with 0 after the area code, which no real landline does.

do $demo$
declare
  demo uuid;
begin
  insert into public.entities (org_id, name, short_name, is_demo, region, support_name, support_email, support_phone)
    values ('4820193756', 'Demo Exports Private Limited', 'Demo Exports', true, 'Kerala', 'Divya Nair', 'help@demoexports.example', '+914840001100')
    returning id into demo;
  perform app.create_default_roles(demo);
  insert into public.roles (entity_id, name, base, default_mode, two_factor)
    values (demo, 'Branch Manager', 'manager', 'interactive', 'mandatory');
  insert into public.role_permissions (entity_id, role_id, permission)
    select demo, r.id, p.key from public.roles r join app.permissions p on 'manager' = any (p.starts_with)
    where r.entity_id = demo and r.name = 'Branch Manager';
  -- The sensitive rights this company has switched on.
  insert into public.role_permissions (entity_id, role_id, permission)
    select demo, r.id, given.permission
    from (values
      ('Admin', 'screenshots.view'), ('Admin', 'live.start'), ('Admin', 'recordings.view'), ('Admin', 'screen_text.view'),
      ('Admin', 'uninstall.approve'), ('Manager', 'screenshots.view'), ('Branch Manager', 'screenshots.view'),
      ('Branch Manager', 'live.start')
    ) as given (role, permission)
    join public.roles r on r.entity_id = demo and r.name = given.role;

  insert into public.locations (entity_id, name, short_name, city, address, phone, time_zone)
    select demo, place.* from (values
    ('Head Office', 'HO', 'Kochi', '4th Floor, Seaview Chambers, MG Road, Kochi 682011 (sample)', '+91 484 000 1100', 'Asia/Kolkata'),
    ('Port Office', 'Port', 'Kochi port', 'Unit 12, Harbour Trade Centre, Willingdon Island, Kochi 682003 (sample)', '+91 484 000 2200', 'Asia/Kolkata'),
    ('Warehouse', 'WH', 'Aluva', 'Plot 7, Riverside Industrial Estate, Aluva 683101 (sample)', '+91 484 000 3300', 'Asia/Kolkata'),
    ('Mumbai Branch', 'MUM', 'Mumbai', 'Office 506, Lakeview Business Park, Andheri East, Mumbai 400069 (sample)', '+91 22 0000 4400', 'Asia/Kolkata')
    ) as place;
  insert into public.areas (entity_id, location_id, name)
    select demo, l.id, place.area from (values
    ('Head Office', 'Management'),
    ('Head Office', 'Sales'),
    ('Head Office', 'Purchase'),
    ('Head Office', 'Accounts'),
    ('Head Office', 'Marketing'),
    ('Head Office', 'Front Desk'),
    ('Port Office', 'Documentation'),
    ('Port Office', 'Dispatch'),
    ('Warehouse', 'Stores'),
    ('Warehouse', 'Dispatch'),
    ('Warehouse', 'Quality'),
    ('Mumbai Branch', 'Sales'),
    ('Mumbai Branch', 'Accounts'),
    ('Mumbai Branch', 'Front Desk')
    ) as place (location, area)
    join public.locations l on l.entity_id = demo and l.name = place.location;

  insert into public.users
    (entity_id, user_number, first_name, last_name, employee_id, title, role_id, home_location_id, area_id, mode_override,
     has_work_login, is_monitored, task_check_on, private_time_allowed, status)
    select demo, p.number, p.first_name, p.last_name, p.employee_id, p.title, r.id, l.id, a.id, p.mode,
      p.has_login::boolean, p.monitored::boolean, p.checked::boolean, p.private::boolean, 'active'
    from (values
    ('40128301', 'Arjun', 'Menon', 'DEX-0101', 'Managing Director', 'Super Admin', 'Head Office', 'Management', null, 'yes', 'no', 'yes', 'yes'),
    ('40128338', 'Divya', 'Nair', 'DEX-0102', 'Office Admin', 'Admin', 'Head Office', 'Front Desk', null, 'yes', 'yes', 'yes', 'yes'),
    ('40128375', 'Rahul', 'Varma', 'DEX-0103', 'Sales Manager', 'Manager', 'Head Office', 'Sales', null, 'yes', 'yes', 'yes', 'yes'),
    ('40128412', 'Sneha', 'Kurian', 'DEX-0104', 'Purchase Manager', 'Manager', 'Head Office', 'Purchase', null, 'yes', 'yes', 'yes', 'yes'),
    ('40128449', 'Thomas', 'Mathew', 'DEX-0105', 'Accounts Manager', 'Manager', 'Head Office', 'Accounts', null, 'yes', 'yes', 'yes', 'yes'),
    ('40128486', 'Faizal', 'Rahman', 'DEX-0106', 'Logistics Manager', 'Manager', 'Port Office', 'Documentation', null, 'yes', 'yes', 'yes', 'yes'),
    ('40128523', 'Priya', 'Deshpande', 'DEX-0107', 'Branch Manager, Mumbai', 'Branch Manager', 'Mumbai Branch', 'Sales', null, 'yes', 'yes', 'yes', 'yes'),
    ('40128560', 'Anil', 'Joseph', 'DEX-0108', 'Internal Auditor', 'View Only', 'Head Office', 'Accounts', null, 'yes', 'no', 'yes', 'yes'),
    ('40128597', 'Meera', 'Pillai', 'DEX-0109', 'Senior Sales Executive', 'Employee', 'Head Office', 'Sales', null, 'yes', 'yes', 'yes', 'yes'),
    ('40128634', 'Karthik', 'Iyer', 'DEX-0110', 'Sales Executive', 'Employee', 'Head Office', 'Sales', null, 'yes', 'yes', 'yes', 'yes'),
    ('40128671', 'Nikhil', 'Das', 'DEX-0111', 'Sales Executive', 'Employee', 'Head Office', 'Sales', 'background', 'yes', 'yes', 'yes', 'yes'),
    ('40128708', 'Fathima', 'Noor', 'DEX-0112', 'Sales Executive', 'Employee', 'Head Office', 'Sales', null, 'yes', 'yes', 'yes', 'yes'),
    ('40128745', 'Ayesha', 'Siddiqui', 'DEX-0113', 'Sales Executive', 'Employee', 'Mumbai Branch', 'Sales', null, 'yes', 'yes', 'yes', 'yes'),
    ('40128782', 'Rohan', 'Kulkarni', 'DEX-0114', 'Sales Executive', 'Employee', 'Mumbai Branch', 'Sales', 'background', 'yes', 'yes', 'yes', 'yes'),
    ('40128819', 'Vishnu', 'Prasad', 'DEX-0115', 'Purchase Executive', 'Employee', 'Head Office', 'Purchase', null, 'yes', 'yes', 'yes', 'yes'),
    ('40128856', 'Lakshmi', 'Menon', 'DEX-0116', 'Purchase Executive', 'Employee', 'Head Office', 'Purchase', 'background', 'yes', 'yes', 'yes', 'no'),
    ('40128893', 'Sameer', 'Khan', 'DEX-0117', 'Purchase Executive', 'Employee', 'Warehouse', 'Stores', null, 'yes', 'yes', 'yes', 'yes'),
    ('40128930', 'Joseph', 'Antony', 'DEX-0118', 'Accounts Executive', 'Employee', 'Head Office', 'Accounts', 'background', 'yes', 'yes', 'yes', 'yes'),
    ('40128967', 'Reshma', 'Krishnan', 'DEX-0119', 'Accounts Executive', 'Employee', 'Head Office', 'Accounts', null, 'yes', 'yes', 'yes', 'yes'),
    ('40129004', 'Sanjay', 'Patil', 'DEX-0120', 'Accounts Executive', 'Employee', 'Mumbai Branch', 'Accounts', null, 'yes', 'yes', 'yes', 'yes'),
    ('40129041', 'Anjali', 'Thomas', 'DEX-0121', 'Documentation Executive', 'Employee', 'Port Office', 'Documentation', null, 'yes', 'yes', 'yes', 'yes'),
    ('40129078', 'Ravi', 'Shankar', 'DEX-0122', 'Documentation Executive', 'Employee', 'Port Office', 'Documentation', 'background', 'yes', 'yes', 'yes', 'yes'),
    ('40129115', 'Suresh', 'Babu', 'DEX-0123', 'Dispatch Supervisor', 'Employee', 'Warehouse', 'Dispatch', 'background', 'yes', 'yes', 'yes', 'yes'),
    ('40129152', 'Manoj', 'Kumar', 'DEX-0124', 'Stores Assistant', 'Employee', 'Warehouse', 'Stores', 'background', 'no', 'yes', 'yes', 'yes'),
    ('40129189', 'Biju', 'George', 'DEX-0125', 'Quality Inspector', 'Employee', 'Warehouse', 'Quality', 'background', 'yes', 'yes', 'no', 'yes'),
    ('40129226', 'Shalini', 'Raj', 'DEX-0126', 'Front Desk Executive', 'Employee', 'Head Office', 'Front Desk', null, 'yes', 'yes', 'yes', 'yes'),
    ('40129263', 'Aditya', 'Rao', 'DEX-0127', 'Graphic Designer', 'Employee', 'Head Office', 'Marketing', null, 'yes', 'yes', 'yes', 'yes'),
    ('40129300', 'Neha', 'Bhat', 'DEX-0128', 'Content Executive', 'Employee', 'Head Office', 'Marketing', null, 'yes', 'yes', 'yes', 'yes'),
    ('40129337', 'Pooja', 'Shetty', 'DEX-0129', 'Front Desk Executive', 'Employee', 'Mumbai Branch', 'Front Desk', 'background', 'yes', 'yes', 'yes', 'yes'),
    ('40129374', 'Deepak', 'Nambiar', 'DEX-0130', 'Dispatch Executive', 'Employee', 'Port Office', 'Dispatch', null, 'yes', 'yes', 'yes', 'yes'),
    ('40129411', 'Gopika', 'Suresh', 'DEX-0131', 'Office Assistant', 'Employee', 'Head Office', 'Front Desk', null, 'no', 'no', 'yes', 'yes')
    ) as p (number, first_name, last_name, employee_id, title, role, location, area, mode, has_login, monitored, checked, private)
    join public.roles r on r.entity_id = demo and r.name = p.role
    join public.locations l on l.entity_id = demo and l.name = p.location
    join public.areas a on a.entity_id = demo and a.location_id = l.id and a.name = p.area;
  update public.users u set reporting_manager_id = m.id
    from (values
    ('40128338', '40128301'),
    ('40128375', '40128301'),
    ('40128412', '40128301'),
    ('40128449', '40128301'),
    ('40128486', '40128301'),
    ('40128523', '40128301'),
    ('40128560', '40128301'),
    ('40128597', '40128375'),
    ('40128634', '40128375'),
    ('40128671', '40128375'),
    ('40128708', '40128375'),
    ('40128745', '40128523'),
    ('40128782', '40128523'),
    ('40128819', '40128412'),
    ('40128856', '40128412'),
    ('40128893', '40128412'),
    ('40128930', '40128449'),
    ('40128967', '40128449'),
    ('40129004', '40128449'),
    ('40129041', '40128486'),
    ('40129078', '40128486'),
    ('40129115', '40128486'),
    ('40129152', '40128486'),
    ('40129189', '40128486'),
    ('40129226', '40128375'),
    ('40129263', '40128375'),
    ('40129300', '40128375'),
    ('40129337', '40128523'),
    ('40129374', '40128486'),
    ('40129411', '40128301')
    ) as chain (person, manager)
    join public.users m on m.entity_id = demo and m.user_number = chain.manager
    where u.entity_id = demo and u.user_number = chain.person;
  insert into public.user_logins (entity_id, user_id, username, email)
    select demo, id, lower(first_name || '.' || left(last_name, 1)),
      lower(first_name || '.' || last_name) || '@demoexports.example'
    from public.users where entity_id = demo and has_work_login;

  insert into public.teams (entity_id, name, about, manager_id)
    select demo, t.name, t.about, m.id from (values
    ('Leadership', 'Managers who report to the Managing Director', '40128301'),
    ('Sales', 'Kochi sales desk and front desk', '40128375'),
    ('Purchase', 'Supplier sourcing and purchase orders', '40128412'),
    ('Accounts', 'Books, GST, export incentives', '40128449'),
    ('Logistics', 'Documentation, dispatch and warehouse', '40128486'),
    ('Mumbai', 'Mumbai branch staff', '40128523'),
    ('Creative', 'Catalogues, social posts and videos (YouTube allowed)', '40128375')
    ) as t (name, about, manager)
    join public.users m on m.entity_id = demo and m.user_number = t.manager;
  insert into public.team_members (entity_id, team_id, user_id)
    select demo, t.id, u.id from (values
    ('Leadership', '40128301'),
    ('Leadership', '40128338'),
    ('Sales', '40128375'),
    ('Creative', '40128375'),
    ('Leadership', '40128375'),
    ('Purchase', '40128412'),
    ('Leadership', '40128412'),
    ('Accounts', '40128449'),
    ('Leadership', '40128449'),
    ('Logistics', '40128486'),
    ('Leadership', '40128486'),
    ('Mumbai', '40128523'),
    ('Leadership', '40128523'),
    ('Sales', '40128597'),
    ('Sales', '40128634'),
    ('Sales', '40128671'),
    ('Sales', '40128708'),
    ('Mumbai', '40128745'),
    ('Mumbai', '40128782'),
    ('Purchase', '40128819'),
    ('Purchase', '40128856'),
    ('Purchase', '40128893'),
    ('Accounts', '40128930'),
    ('Accounts', '40128967'),
    ('Mumbai', '40129004'),
    ('Accounts', '40129004'),
    ('Logistics', '40129041'),
    ('Logistics', '40129078'),
    ('Logistics', '40129115'),
    ('Logistics', '40129152'),
    ('Logistics', '40129189'),
    ('Sales', '40129226'),
    ('Creative', '40129263'),
    ('Creative', '40129300'),
    ('Mumbai', '40129337'),
    ('Logistics', '40129374')
    ) as m (team, person)
    join public.teams t on t.entity_id = demo and t.name = m.team
    join public.users u on u.entity_id = demo and u.user_number = m.person;
  -- What some people may see beyond their teams. The third column is a location, the fourth an Area or a User ID.
  create temporary table demo_scope on commit drop as
    select u.id as owner, gen_random_uuid() as scope_set_id, s.* from (values
    ('40128375', 'include', 'area', 'Head Office', 'Front Desk'),
    ('40128375', 'include', 'person', null, '40128745'),
    ('40128375', 'include', 'person', null, '40128782'),
    ('40128375', 'exclude', 'person', null, '40129226'),
    ('40128449', 'include', 'person', null, '40129004'),
    ('40128486', 'include', 'location', 'Warehouse', null),
    ('40128486', 'include', 'area', 'Port Office', 'Dispatch'),
    ('40128523', 'include', 'location', 'Mumbai Branch', null),
    ('40128560', 'include', 'location', 'Head Office', null),
    ('40128560', 'include', 'location', 'Port Office', null),
    ('40128560', 'include', 'location', 'Warehouse', null),
    ('40128560', 'include', 'location', 'Mumbai Branch', null)
    ) as s (person, side, kind, location, name)
    join public.users u on u.entity_id = demo and u.user_number = s.person;
  update demo_scope d set scope_set_id = one.id
    from (select owner, min(scope_set_id::text)::uuid as id from demo_scope group by owner) one where one.owner = d.owner;
  insert into public.scope_sets (id, entity_id) select distinct scope_set_id, demo from demo_scope;
  update public.users u set scope_set_id = d.scope_set_id from demo_scope d where d.owner = u.id;
  insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id)
    select demo, d.scope_set_id, d.side, d.kind, coalesce(
      case d.kind when 'location' then l.id when 'area' then a.id end,
      (select id from public.users where entity_id = demo and user_number = d.name))
    from demo_scope d
    left join public.locations l on l.entity_id = demo and l.name = d.location
    left join public.areas a on a.entity_id = demo and a.location_id = l.id and a.name = d.name;
  drop table demo_scope;

  insert into public.audit_log (entity_id, created_at, actor_id, actor_name, action, target_kind, detail, via)
    select demo, a.at::timestamptz, u.id, a.actor, a.action, a.kind, a.detail, a.via from (values
    ('2026-12-22 10:05+05:30', 'Arjun Menon', 'Live view', 'pc', 'Watched PC-016 for 3m 12s; pressed Record (REC-303)', 'screen'),
    ('2026-12-22 09:40+05:30', 'Divya Nair', 'Setting changed', 'capture_settings', 'Capture settings: Warehouse screenshots 10 min → 15 min', 'screen'),
    ('2026-12-21 18:02+05:30', 'Thomas Mathew', 'Reconciliation switch', 'user', 'Switched check off for Biju George (reason: QC bench PC shared informally)', 'screen'),
    ('2026-12-21 17:30+05:30', 'Rahul Varma', 'Accept once', 'task', 'Accepted Microsoft Teams on P001-TSK-003 for Meera Pillai', 'screen'),
    ('2026-12-21 16:48+05:30', 'Divya Nair', 'Live view', 'pc', 'Watched PC-008 for 4m 30s; pressed Record (REC-302)', 'screen'),
    ('2026-12-21 12:10+05:30', 'Arjun Menon', 'Media export', 'screenshots', 'Exported 14 screenshots of PC-016 (21 Dec) as zip', 'screen'),
    ('2026-12-20 11:00+05:30', 'DayDesk support (Product Admin)', 'Support access', 'entity', 'Opened Monitoring settings (no media; support access off)', 'console'),
    ('2026-12-19 15:20+05:30', 'Arjun Menon', 'Blur', 'screenshot', 'Blurred one screenshot of PC-017 at 15:10 · reason: bank password visible', 'screen'),
    ('2026-12-18 10:00+05:30', 'Divya Nair', 'Role changed', 'role', 'Role Master: Manager · Screenshots switched on', 'screen')
    ) as a (at, actor, action, kind, detail, via)
    left join public.users u on u.entity_id = demo and u.first_name || ' ' || u.last_name = a.actor;
end $demo$;
