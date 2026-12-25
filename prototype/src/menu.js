/* The left menu that the owner chose on 25 Dec 2026, out of five: a bar with the groups, and beside it the pages of the open
   group, each with a line that explains it. What a person may open still comes from the menus of mon.js, work.js, org.js and
   extra.js; this file only puts it in order. It also puts the pages of Settings in six groups, and lists the places on a page of
   their own instead of in the menu. */
{
  const PLACES = 'mon-places';
  const reports = ['reports', 'Reports', 'chart', '', ['rep-list', 'rep-schedules', 'rep-scorecard']];
  const GROUPS = {
    mon: [
      ['overview', 'Overview', 'home', '', ['mon-home', 'mon-now', 'mon-live', 'mon-alerts']],
      ['people', 'People', 'users', '', ['mon-people', 'mon-insights', 'mon-targets', 'mon-input']],
      ['screens', 'Screens', 'capture', '', ['mon-shots', 'mon-recordings', 'mon-ocr']],
      ['devices', 'Devices', 'screen', '', ['mon-pcs', PLACES, 'mon-uninstall']],
      ['logs', 'Logs', 'list', '', ['mon-print', 'mon-devices', 'mon-network', 'mon-location', 'mon-signins']],
      reports
    ],
    work: [
      ['overview', 'Overview', 'home', '', ['work-home', 'work-my', 'work-org']],
      ['projects', 'Projects', 'folder', '', ['work-projects', 'work-tasks', 'work-recurring']],
      ['time', 'Time', 'clock', '', ['work-timesheets', 'work-eod', 'work-untagged', 'work-check', 'work-estimates']],
      ['clients', 'Clients', 'receipt', '', ['work-clients', 'work-budgets']],
      reports
    ],
    settings: [
      ['company', 'Company', 'building', 'Your organisation, plan, places and wording', ['set-org', 'set-subscription', 'set-locations', 'set-terms', 'set-company']],
      ['people', 'People', 'users', 'Who works here, what they may do and how they sign in', ['set-users', 'set-teams', 'set-roles', 'set-security', 'set-support']],
      ['monitoring', 'Monitoring', 'screen', 'What is captured, what raises an alert, working hours', ['mon-capture', 'mon-rules', 'mon-alertrules', 'mon-shifts', 'mon-profiles']],
      ['work', 'Work', 'board', 'Fields, skills and billing rates', ['work-fields', 'work-rates']],
      ['messages', 'Messages', 'mail', 'Wording, who is told what, and AI connections', ['set-templates', 'set-notifications', 'set-mcp']],
      ['data', 'Data', 'layers', 'Set-up, import, how long data is kept, who changed what', ['set-checklist', 'set-import', 'set-retention', 'set-audit']]
    ],
    me: [['me', 'Me', 'user', '', ['me-day', 'me-alerts', 'me-profile', 'me-support']]]
  };
  /* The line under each page. */
  const SAYS = {
    'mon-home': 'How the last day went', 'mon-now': 'Who is working at this moment', 'mon-live': 'Watch a screen as it happens', 'mon-alerts': 'What needs your decision',
    'mon-people': 'Everyone you can see, one by one', 'mon-insights': 'Unusual days and risk scores', 'mon-targets': 'Goals and who meets them', 'mon-input': 'How much was typed and clicked',
    'mon-shots': 'Pictures of screens through the day', 'mon-recordings': 'Clips of screens', 'mon-ocr': 'Search the words seen on screens',
    'mon-pcs': 'Every device and its state', [PLACES]: 'Devices by location and area', 'mon-uninstall': 'Asked to remove DayDesk',
    'mon-print': 'What was printed', 'mon-devices': 'Scanners, USB sticks, copy and paste', 'mon-network': 'Networks each device used', 'mon-location': 'Where a device was', 'mon-signins': 'Wrong Windows passwords',
    'rep-list': 'Ready-made reports', 'rep-schedules': 'Reports sent by themselves', 'rep-scorecard': 'The week for each person',
    'work-home': 'All projects at a glance', 'work-my': 'Tasks given to you', 'work-org': 'Who reports to whom, and what is archived',
    'work-projects': 'Every project and its state', 'work-tasks': 'Every task in one list', 'work-recurring': 'Tasks that come back',
    'work-timesheets': 'Weeks to send or approve', 'work-eod': 'What each person did today', 'work-untagged': 'Work time with no task', 'work-check': 'Does the activity match the task', 'work-estimates': 'Planned hours and real hours',
    'work-clients': 'Who you work for', 'work-budgets': 'Money and hours left',
    'me-day': 'Your own hours and activity', 'me-alerts': 'Alerts about you, and your answers', 'me-profile': 'Your details and password', 'me-support': 'Ask DayDesk for help',
    'set-home': 'Everything on one page',
    /* As the live site says it. */
    'set-org': 'Name, Organisation ID, GSTIN, sites and handover', 'set-locations': 'Locations and the areas inside them',
    'set-company': 'Idle, rounding, manager reach, task timers and check, capture switches', 'work-fields': 'Custom fields, neutral task types, skills',
    'mon-capture': 'How often screenshots are taken, at 4 levels', 'set-checklist': 'What is left to set up', 'set-import': 'Users, devices, tasks and app lists'
  };
  const TOTALS = ['work-projects', 'rep-schedules']; // Numbers that only count: nothing waits.
  const UNCOUNTED = ['mon-live']; // The live site has no number there.
  const START = { mon: 'mon-home', work: 'work-home' };
  const MODULES = { mon: ['Monitor', 'screen'], work: ['Work', 'board'] };

  const oldHub = R['set-home'].f;
  /* The pages this person may open: address -> { r, label, icn, count, say }. */
  const pages = () => {
    const all = {};
    const add = it => { if (it && it.r && !all[it.r]) all[it.r] = { r: it.r, label: it.label, icn: it.icn, count: UNCOUNTED.includes(it.r) ? 0 : +it.count || 0, say: SAYS[it.r] || '' }; };
    ['mon', 'work'].filter(k => modules().includes(k)).forEach(k => AREAS[k]().sections.forEach(s => {
      (s.items || []).forEach(add);
      if (s.groups && k === 'mon' && s.groups.length) add({ r: PLACES, label: s.label, icn: 'building' });
    }));
    AREAS.me().sections[0].items.forEach(add);
    if (window.hasSettings()) {
      const hub = document.createElement('template'); hub.innerHTML = oldHub(); const icons = {};
      AREAS.settings().sections.forEach(s => s.items.forEach(it => { icons[it.r] = it.icn; }));
      hub.content.querySelectorAll('.setitem').forEach(a => { const r = a.getAttribute('href').slice(1); delete all[r]; all[r] = { r, label: a.querySelector('b').textContent, icn: icons[r], count: 0, say: SAYS[r] || a.querySelector('p').textContent }; });
    }
    return all;
  };
  const modules = () => [can('mon') && 'mon', me().work && 'work'].filter(Boolean);
  const groupsOf = area => { const all = pages(); return GROUPS[area].map(([key, label, icn, about, list]) => ({ key, label, icn, about, list, items: list.filter(r => all[r]).map(r => all[r]) })).filter(g => g.items.length); };
  /* A page that isn't in the menu keeps its list lit. */
  const LISTS = { 'loc-': PLACES, 'area-': PLACES, 'person-': 'mon-people', 'report-': 'rep-list', 'project-': 'work-projects', 'work-templates': 'work-projects', 'set-export': 'set-org', 'set-handover': 'set-org' };
  const litFor = id => (Object.entries(LISTS).find(([start]) => id.startsWith(start)) || [, id])[1];
  const inSettings = lit => lit === 'set-home' || GROUPS.settings.some(g => g[4].includes(lit));

  const waiting = items => { const n = items.reduce((sum, it) => sum + (TOTALS.includes(it.r) ? 0 : it.count), 0); return n ? `<span class="m-count">${n}</span>` : ''; };
  const line = (it, lit, group) => `<a href="#${it.r}" class="m-page${it.r === lit ? ' on' : ''}" ${group ? `data-group="${group}"` : ''}>${ic(it.icn)}<b>${it.label}</b>${it.count ? `<span class="m-count${TOTALS.includes(it.r) ? ' total' : ''}">${it.count}</span>` : '<span></span>'}<small>${it.say}</small></a>`;

  window.groupMenu = id => {
    const lit = litFor(id), settings = inSettings(lit) && window.hasSettings(), mods = modules(), mod = mods.includes(S.mod) ? S.mod : mods[0];
    const groups = settings ? groupsOf('settings') : mod ? groupsOf(mod) : [], mine = groupsOf('me')[0], all = [...groups, mine];
    const open = all.find(g => g.key === U.group) || all.find(g => g.list.includes(lit)) || (settings ? null : groups[0] || mine);
    const button = g => `<a href="#${g.items[0].r}" class="m-group${open === g ? ' on' : ''}" data-group="${g.key}">${ic(g.icn, 19)}<span>${g.label}</span>${waiting(g.items)}</a>`;
    const plain = (href, icn, label, on) => `<a href="#${href}" class="m-group${on ? ' on' : ''}">${ic(icn, 19)}<span>${label}</span></a>`;
    const first = !settings && !mods.includes('mon'); // Without Monitor a person's own pages come first.
    const title = open ? (settings && open !== mine ? 'Settings · ' : '') + open.label : 'Settings';
    return `<nav class="m-bar" aria-label="Groups"><a class="brand" href="#${home()}" aria-label="DayDesk home">${BRAND}</a>
      ${settings ? `${mod ? plain(START[mod], 'chevron-left', MODULES[mod][0]) + '<hr>' : ''}${plain('set-home', 'grid', 'All', !open)}` : first ? `${button(mine)}<hr>` : ''}${groups.map(button).join('')}
      <span class="end"></span><hr>${!settings && window.hasSettings() ? plain('set-home', 'settings', 'Settings') : ''}${first ? '' : button(mine)}</nav>
      <aside class="m-pages">${!settings && mods.length > 1 ? `<nav class="m-modules" aria-label="Areas">${mods.map(k => `<a href="#${k === 'work' && !can('mon') ? 'work-my' : START[k]}" class="${k === mod ? 'on' : ''}">${ic(MODULES[k][1])}${MODULES[k][0]}</a>`).join('')}</nav>` : ''}
      <b class="m-head">${title}</b><nav class="m-list">${open ? open.items.map(it => line(it, lit)).join('') : line({ r: 'set-home', label: 'All settings', icn: 'grid', say: SAYS['set-home'] }, lit) + groups.map(g => line({ r: g.items[0].r, label: g.label, icn: g.icn, count: 0, say: g.about }, lit, g.key)).join('')}</nav>
      <div class="m-foot"><button type="button" data-act="theme">${ic(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon')}${document.documentElement.dataset.theme === 'dark' ? 'Light' : 'Dark'} view</button><button type="button" data-act="signout">${ic('sign-out')}Sign out</button></div></aside>`;
  };
  /* With a mouse a group opens with its first page. On a phone the menu stays, so that the right page can be chosen. */
  document.addEventListener('click', e => {
    const to = e.target.closest('[data-group]'); if (!to || innerWidth > 900) return;
    e.preventDefault(); U.group = to.dataset.group; rerender(); document.body.classList.add('navopen');
  });
  addEventListener('hashchange', () => { U.group = ''; }, true);

  GROUPS.settings.forEach(([, label, , , list]) => list.forEach(r => { if (R[r]) { R[r].area = 'settings'; R[r].crumb = ['Settings', label]; } }));
  ['set-export', 'set-handover'].forEach(r => { R[r].crumb = ['Settings', 'Company', 'Organisation Profile']; });
  R.rule.crumb = ['Settings', 'Monitoring', 'Rules']; R.tpl.crumb = ['Settings', 'Messages', 'Template Master'];

  R['set-home'].f = () => oldHub().replace(/<div class="setgrid">[\s\S]*<\/div>(?=<p class="empty" id="set-none")/, () =>
    `<div class="setgrid">${groupsOf('settings').map(g => `<section class="card setcard" data-g="${g.label}"><div class="ch"><h2 class="card-title">${ic(g.icn, 14)} ${g.label}</h2></div><p class="small muted setdesc">${g.about}</p><div class="cb flush">${g.items.map(it => `<a class="li setitem" href="#${it.r}" data-s="${esc(`${it.label} ${it.say}`.toLowerCase())}"><span class="ic">${ic(it.icn, 14)}</span><div class="bd"><b>${it.label}</b><p>${it.say}</p></div>${ic('chevron-right', 14)}</a>`).join('')}</div></section>`).join('')}</div>`);

  route(PLACES, { area: 'mon', title: 'By location', ok: () => can('mon') && can('pcs'), right: 'PC list', empty: ['No locations yet.', null], f: () => ({ head: pageHead({ title: 'By location', desc: 'Every location and the areas inside it. The number is how many devices are there.' }),
    body: `<div class="setgrid">${AREAS.mon().sections.find(s => s.groups).groups.map(g => `<section class="card setcard place"><div class="ch"><h2 class="card-title">${ic('building', 14)} ${esc(g.label)}</h2></div><div class="cb flush">${g.items.map(it => { const [, name, n] = /^(.*?)(?: \((\d+)\))?$/.exec(it.label); return `<a class="li" href="#${it.r}">${it.mk ? mk(it.mk) : ic(it.icn, 14)}<span>${esc(name)}</span><span class="n">${n ?? g.n}</span>${ic('chevron-right', 14)}</a>`; }).join('')}</div></section>`).join('')}</div>` }) });
}
