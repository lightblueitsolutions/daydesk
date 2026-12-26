/* The left menu that the owner chose on 26 Dec 2026, out of five: a bar with the areas, and beside it a plain list of every page
   in the open one. Nothing folds. A button leaves only the icons. What a person may open still comes from the menus of mon.js,
   work.js, org.js and extra.js; this file only puts it in order. It also puts the pages of Settings in six groups, and lists the
   places on a page of their own instead of in the menu. */
{
  const PLACES = 'mon-places';
  const reports = ['Reports', ['rep-list', 'rep-schedules', 'rep-scorecard']];
  const GROUPS = {
    mon: [
      ['Overview', ['mon-home', 'mon-now', 'mon-live', 'mon-alerts']],
      ['People', ['mon-people', 'mon-insights', 'mon-targets', 'mon-input']],
      ['Screens', ['mon-shots', 'mon-recordings', 'mon-ocr']],
      ['Devices', ['mon-pcs', PLACES, 'mon-uninstall']],
      ['Logs', ['mon-print', 'mon-devices', 'mon-network', 'mon-location', 'mon-signins']],
      reports
    ],
    work: [
      ['Overview', ['work-home', 'work-my', 'work-org']],
      ['Projects', ['work-projects', 'work-tasks', 'work-recurring']],
      ['Time', ['work-timesheets', 'work-eod', 'work-untagged', 'work-check', 'work-estimates']],
      ['Clients', ['work-clients', 'work-budgets']],
      reports
    ],
    settings: [
      ['Company', ['set-org', 'set-subscription', 'set-locations', 'set-terms', 'set-company'], 'building', 'Your organisation, plan, places and wording'],
      ['People', ['set-users', 'set-teams', 'set-roles', 'set-security', 'set-support'], 'users', 'Who works here, what they may do and how they sign in'],
      ['Monitoring', ['mon-capture', 'mon-rules', 'mon-alertrules', 'mon-shifts', 'mon-profiles'], 'screen', 'What is captured, what raises an alert, working hours'],
      ['Work', ['work-fields', 'work-rates'], 'board', 'Fields, skills and billing rates'],
      ['Messages', ['set-templates', 'set-notifications', 'set-mcp'], 'mail', 'Wording, who is told what, and AI connections'],
      ['Data', ['set-checklist', 'set-import', 'set-retention', 'set-audit'], 'layers', 'Set-up, import, how long data is kept, who changed what']
    ],
    me: [['Me', ['me-day', 'me-alerts', 'me-profile', 'me-support']]]
  };
  /* What the live site says about a setting, where the old page says something else. */
  const SAYS = {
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
  const groupsOf = area => { const all = pages(); return GROUPS[area].map(([label, list, icn, about]) => ({ label, icn, about, list, items: list.filter(r => all[r]).map(r => all[r]) })).filter(g => g.items.length); };
  /* A page that isn't in the menu keeps its list lit. */
  const LISTS = { 'loc-': PLACES, 'area-': PLACES, 'person-': 'mon-people', 'report-': 'rep-list', 'project-': 'work-projects', 'work-templates': 'work-projects', 'set-export': 'set-org', 'set-handover': 'set-org' };
  const litFor = id => (Object.entries(LISTS).find(([start]) => id.startsWith(start)) || [, id])[1];
  const inSettings = lit => lit === 'set-home' || GROUPS.settings.some(g => g[1].includes(lit));

  const waiting = items => { const n = items.reduce((sum, it) => sum + (TOTALS.includes(it.r) ? 0 : it.count), 0); return n ? `<span class="m-count">${n}</span>` : ''; };
  const line = (it, lit) => `<a href="#${it.r}" class="m-page${it.r === lit ? ' on' : ''}">${ic(it.icn, 14)}<span class="m-name">${it.label}</span>${it.count ? `<span class="m-count${TOTALS.includes(it.r) ? ' total' : ''}">${it.count}</span>` : ''}</a>`;

  window.groupMenu = id => {
    const lit = litFor(id), mods = modules(), mod = mods.includes(S.mod) ? S.mod : mods[0], mine = groupsOf('me')[0];
    const area = inSettings(lit) && window.hasSettings() ? 'settings' : mine.list.includes(lit) || !mod ? 'me' : mod;
    const [title, note] = { mon: ['Monitor', 'monitor.daydesk.in'], work: ['Work', 'work.daydesk.in'], settings: ['Settings', D.org.name], me: ['Me', me().name] }[area];
    const link = (key, href, icn, label, more = '') => `<a href="#${href}" class="m-part${key === area ? ' on' : ''}" ${key === 'settings' ? '' : 'data-area'}>${ic(icn, 19)}<span class="m-name">${label}</span>${more}</a>`;
    const swap = S.iconsOnly ? 'Show names' : 'Show icons only', hint = name => S.iconsOnly ? '' : `title="${name}"`, dark = document.documentElement.dataset.theme === 'dark';
    return `<nav class="m-bar" aria-label="Areas"><a class="brand" href="#${home()}" aria-label="DayDesk home">${BRAND}</a>
      ${mods.map(k => link(k, k === 'work' && !can('mon') ? 'work-my' : START[k], MODULES[k][1], MODULES[k][0])).join('')}<span class="end"></span><hr>
      ${window.hasSettings() ? link('settings', 'set-home', 'settings', 'Settings') : ''}${link('me', mine.items[0].r, 'user', 'Me', waiting(mine.items))}
      <button type="button" class="m-part" data-act="theme" ${hint('Light or dark')}>${ic(dark ? 'sun' : 'moon', 19)}<span class="sr m-name">Switch light or dark</span></button>
      <button type="button" class="m-part" data-act="signout" ${hint('Sign out')}>${ic('sign-out', 19)}<span class="sr m-name">Sign out</span></button></nav>
      <aside class="m-pages" aria-label="${title} pages"><div class="m-head"><b>${title}</b><small>${esc(note)}</small><button type="button" data-act="menu-icons" ${hint(swap)}>${ic('panel')}<span class="sr m-name">${swap}</span></button></div>
      <nav class="m-list" aria-label="${title}">${area === 'settings' ? `<div>${line({ r: 'set-home', label: 'All settings', icn: 'grid' }, lit)}</div>` : ''}${groupsOf(area).map(g => `<div role="group" aria-label="${g.label}"><span class="m-title">${g.label}</span>${g.items.map(it => line(it, lit)).join('')}</div>`).join('')}</nav></aside>`;
  };
  ACT['menu-icons'] = () => { S.iconsOnly = !S.iconsOnly; save(); rerender(); };
  /* With icons only, the name of a link hangs beside it (menu.css). This says at which height, also while the list moves. */
  ['mouseover', 'focusin', 'scroll'].forEach(on => document.addEventListener(on, () => document.querySelectorAll('.side :is(a,button):is(:hover,:focus-visible)').forEach(a => { const { top, height } = a.getBoundingClientRect(); a.style.setProperty('--middle', `${top + height / 2}px`); }), true));
  /* On a phone the menu closes when a page is chosen. An area only brings its list, so the menu stays. */
  document.addEventListener('click', e => { if (innerWidth <= 900 && e.target.closest('[data-area]')) setTimeout(() => document.body.classList.add('navopen'), 50); });

  GROUPS.settings.forEach(([label, list]) => list.forEach(r => { if (R[r]) { R[r].area = 'settings'; R[r].crumb = ['Settings', label]; } }));
  ['set-export', 'set-handover'].forEach(r => { R[r].crumb = ['Settings', 'Company', 'Organisation Profile']; });
  R.rule.crumb = ['Settings', 'Monitoring', 'Rules']; R.tpl.crumb = ['Settings', 'Messages', 'Template Master'];

  R['set-home'].f = () => oldHub().replace(/<div class="setgrid">[\s\S]*<\/div>(?=<p class="empty" id="set-none")/, () =>
    `<div class="setgrid">${groupsOf('settings').map(g => `<section class="card setcard" data-g="${g.label}"><div class="ch"><h2 class="card-title">${ic(g.icn, 14)} ${g.label}</h2></div><p class="small muted setdesc">${g.about}</p><div class="cb flush">${g.items.map(it => `<a class="li setitem" href="#${it.r}" data-s="${esc(`${it.label} ${it.say}`.toLowerCase())}"><span class="ic">${ic(it.icn, 14)}</span><div class="bd"><b>${it.label}</b><p>${it.say}</p></div>${ic('chevron-right', 14)}</a>`).join('')}</div></section>`).join('')}</div>`);

  route(PLACES, { area: 'mon', title: 'By location', ok: () => can('mon') && can('pcs'), right: 'PC list', empty: ['No locations yet.', null], f: () => ({ head: pageHead({ title: 'By location', desc: 'Every location and the areas inside it. The number is how many devices are there.' }),
    body: `<div class="setgrid">${AREAS.mon().sections.find(s => s.groups).groups.map(g => `<section class="card setcard place"><div class="ch"><h2 class="card-title">${ic('building', 14)} ${esc(g.label)}</h2></div><div class="cb flush">${g.items.map(it => { const [, name, n] = /^(.*?)(?: \((\d+)\))?$/.exec(it.label); return `<a class="li" href="#${it.r}">${it.mk ? mk(it.mk) : ic(it.icn, 14)}<span>${esc(name)}</span><span class="n">${n ?? g.n}</span>${ic('chevron-right', 14)}</a>`; }).join('')}</div></section>`).join('')}</div>` }) });
}
