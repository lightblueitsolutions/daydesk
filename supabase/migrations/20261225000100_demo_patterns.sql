-- Demo Exports Private Limited: the flags from the prototype, and two more, so that every word beside a score is seen.
insert into public.anomaly_flags (entity_id, person_id, pc_id, kind, day, mark, started_at, ended_at, app, detail)
  select u.entity_id, u.id, p.id, a.kind, a.day::date, a.mark, a.since::timestamptz, a.until::timestamptz, a.app, a.detail::jsonb
  from (values
    ('40128671', 'PC-009', 'other_user', '2026-12-21', '', '2026-12-21 21:01+05:30', null, null,
      '{"typing": 71, "usual_typing": 34, "minutes": 190, "from": "2026-12-21T13:30:00+00:00", "to": "2026-12-21T16:40:00+00:00", "usual_from": "09:30", "usual_to": "18:30"}'),
    ('40128671', null, 'productivity', '2026-12-21', '', '2026-12-21 09:09+05:30', null, null, '{"points": 16, "usual": 66}'),
    ('40129189', 'PC-022', 'steady_input', '2026-12-21', 'b0a7c1de-22aa-4c1b-9d7e-5f0c2f1a7e01', '2026-12-21 14:05+05:30', '2026-12-21 16:15+05:30', 'Notepad',
      '{"gap": 30.0, "minutes": 130, "input": "moves", "app": "Notepad"}'),
    ('40129189', 'PC-022', 'other_user', '2026-12-19', '', '2026-12-19 11:40+05:30', null, null, '{"clicks": 3, "usual_clicks": 11}'),
    ('40128634', null, 'productivity', '2026-12-21', '', '2026-12-21 09:52+05:30', null, null, '{"points": 18, "usual": 71}'),
    ('Joseph', 'PC-016', 'off_hours', '2026-12-20', '', '2026-12-20 22:31+05:30', null, null, '{"at": "2026-12-20T17:01:00+00:00", "minutes": 48}'),
    ('Sameer', null, 'new_app', '2026-12-19', 'movies.example', '2026-12-19 09:40+05:30', null, 'movies.example', '{"app": "movies.example"}')
  ) as a (who, pc, kind, day, mark, since, until, app, detail)
  join public.entities e on e.org_id = '4820193756'
  join public.users u on u.entity_id = e.id and (u.user_number = a.who or u.first_name = a.who)
  left join public.pcs p on p.entity_id = e.id and p.number = a.pc;
