/* DayDesk prototype · Template Master (standard §8.2, §11): message templates for push, email and SMS,
   with placeholders, live preview, reset to default and a delivery log. Owner 22 Dec: SMS off by default,
   email and push on; every rule that notifies someone shows up here by itself. */
(() => {
const isAdm = () => !!me() && ['sa', 'admin'].includes(myRole().base);
const PH = {
  employee_name: 'Karthik Iyer', display_name: 'Karthik · DEX-0110', employee_id: 'DEX-0110', manager_name: 'Rahul Nair',
  pc_name: 'PC-011', location_name: 'Head Office', area_name: 'Sales', rule_name: 'Shopping sites in work hours',
  what_happened: 'used Category: Shopping for 2 min', time: '15:02', date: '21 Dec 2026', link: 'https://monitor.daydesk.in/a/8K2Q',
  company_name: 'Demo Exports Private Limited', user_name: 'Meera Pillai', task_name: 'P001-TSK-004 Confirm shipping bill', week: '14–20 Dec',
  alert_name: 'Late start', code_expiry: '10 minutes', seats_used: '27 of 27', people_count: '28'
};
const COMMON = ['user_name', 'company_name', 'link', 'date', 'time'];
const RULE_PH = ['employee_name', 'display_name', 'employee_id', 'manager_name', 'pc_name', 'location_name', 'area_name', 'rule_name', 'what_happened', 'time', 'date', 'link', 'company_name'];
/* System events: [key, name, type, what it is, default channels, extra placeholders, email locked on] */
const EV = [
  ['security.2fa_required', 'Two-factor turned on for your role', 'Security', 'Sent when a role starts needing two-factor sign-in.', { email: 1, push: 0, sms: 0 }, [], 1],
  ['security.2fa_reset', 'Two-factor was reset', 'Security', 'Sent to the person whose two-factor was reset by an admin.', { email: 1, push: 0, sms: 0 }, [], 1],
  ['security.backup_code_used', 'A backup code was used', 'Security', 'Sent when someone signs in with a backup code.', { email: 1, push: 0, sms: 0 }, [], 1],
  ['signin.failed_web', 'Wrong password 3 times', 'Security', 'Sent to the account owner after 3 wrong passwords on the website.', { email: 1, push: 0, sms: 0 }, []],
  ['user.invited', 'Invitation to DayDesk', 'People', 'Sent when a user is added with a Work login.', { email: 1, push: 0, sms: 0 }, ['code_expiry']],
  ['password.reset_requested', 'Password reset code', 'People', 'Sent when someone asks to reset their password.', { email: 1, push: 0, sms: 0 }, ['code_expiry']],
  ['alert.raised', 'Alert raised', 'Monitoring', 'Sent to the reporting manager when an alert rule fires (late start, long idle and so on).', { email: 1, push: 1, sms: 0 }, ['employee_name', 'display_name', 'alert_name', 'pc_name', 'location_name']],
  ['uninstall.requested', 'Request to remove DayDesk from a PC', 'Monitoring', 'Sent to admins when someone asks to remove DayDesk from a PC.', { email: 1, push: 1, sms: 0 }, ['employee_name', 'pc_name']],
  ['digest.daily', 'Daily summary', 'Monitoring', 'Morning email with yesterday\'s worked time, alerts and late starts for the people you can see.', { email: 1, push: 0, sms: 0 }, ['people_count']],
  ['seat.limit_reached', 'All seats are used', 'People', 'Sent to the Super Admin when a new PC or Work login waits for a seat.', { email: 1, push: 1, sms: 0 }, ['seats_used']],
  ['task.assigned', 'Task assigned to you', 'Work', 'Sent when someone gives you a task.', { email: 0, push: 1, sms: 0 }, ['task_name']],
  ['task.due_soon', 'Task due tomorrow', 'Work', 'Sent the day before a task is due.', { email: 0, push: 1, sms: 0 }, ['task_name']],
  ['task.over_estimate', 'Task passed its estimate', 'Work', 'Sent to the manager when task time passes the estimate by 10%.', { email: 0, push: 1, sms: 0 }, ['task_name', 'employee_name']],
  ['timesheet.submitted', 'Timesheet waiting for approval', 'Work', 'Sent to the approver when a timesheet is submitted.', { email: 0, push: 1, sms: 0 }, ['employee_name', 'week']],
  ['timesheet.decided', 'Timesheet approved or rejected', 'Work', 'Sent to the employee when their timesheet is approved or rejected.', { email: 1, push: 1, sms: 0 }, ['week']]
];
const CH = { push: 'Push notification', email: 'Email', sms: 'SMS', push_emp: 'Push notification to the employee' };
const RULE_ROWS = [['push', 'push_mgr', 'Push to the reporting manager and chosen users'], ['email', 'em_mgr', 'Email to the reporting manager and chosen people or addresses'], ['sms', 'sms_mgr', 'SMS to the reporting manager'], ['push_emp', 'push_emp', 'Push to the employee (Interactive mode only)']];
const ruleUses = (r, row) => row === 'email' ? !!(r.acts.em_mgr || r.acts.em_to) : row === 'push' ? !!(r.acts.push_mgr || r.acts.push_users) : row === 'sms' ? !!r.acts.sms_mgr : !!r.acts.push_emp;
const noteRules = () => (window.rulesList ? window.rulesList() : D.rules).filter(r => r.acts && ['em_mgr', 'push_mgr', 'push_users', 'em_to', 'push_emp', 'sms_mgr'].some(k => r.acts[k]));
const events = () => [...EV.map(e => ({ key: e[0], name: e[1], type: e[2], desc: e[3], def: e[4], ph: [...COMMON, ...e[5]], locked: !!e[6] })),
  ...noteRules().map(r => ({ key: 'rule.' + r.id, name: 'Rule: ' + r.name, type: 'Rules', desc: `Sent when rule ${r.id} fires. Who gets it is set in the rule. Messages never contain screenshots, recordings or screen text; they link to DayDesk.`, rule: r, ph: RULE_PH }))];
const evByKey = k => events().find(e => e.key === k);
const defTpl = (e, row) => {
  if (e.rule) return {
    push: { title: '{{rule_name}}', body: '{{display_name}} {{what_happened}} on {{pc_name}} at {{time}}.' },
    email: { subject: 'Rule alert: {{rule_name}} · {{display_name}}', body: 'Hello {{manager_name}},\n\n{{employee_name}} ({{employee_id}}) {{what_happened}} on {{pc_name}} at {{location_name}}, {{date}} {{time}}.\n\nOpen it in DayDesk: {{link}}\n\n{{company_name}}' },
    sms: { body: '{{rule_name}}: {{display_name}} {{what_happened}} on {{pc_name}} at {{time}}.', dlt: '' },
    push_emp: { title: 'A reminder from {{company_name}}', body: 'Please keep to the work policy on this PC. Tap to see the rule.' }
  }[row];
  const nm = e.name;
  return { push: { title: nm, body: 'Open DayDesk to see the details. {{link}}' },
    email: { subject: nm + ' · {{company_name}}', body: 'Hello {{user_name}},\n\n' + e.desc + '\n\nOpen DayDesk: {{link}}\n\n{{company_name}}' },
    sms: { body: nm + '. Details: {{link}}', dlt: '' } }[row];
};
const rows = e => e.rule ? RULE_ROWS.map(x => x[0]) : ['push', 'email', 'sms'];
const stored = k => D.msgTpl[k] || {};
const getTpl = (e, row) => Object.assign({}, defTpl(e, row), (stored(e.key).t || {})[row] || {});
const isOn = (e, row) => e.rule ? ruleUses(e.rule, row) : (stored(e.key).sw || e.def)[row] ? 1 : 0;
const edited = e => !!stored(e.key).t;
let PHX = {};
const fill = s => String(s || '').replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, k) => PHX[k] ?? PH[k] ?? m);
const unknown = (e, s) => [...String(s || '').matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)].map(m => m[1]).filter(k => !e.ph.includes(k));
const smsInfo = s => { const n = fill(s).length; return `${n} characters · ${Math.max(1, Math.ceil(n / 160))} SMS`; };
window.tplSyncRule = r => { if (!['em_mgr', 'push_mgr', 'push_users', 'em_to', 'push_emp', 'sms_mgr'].some(k => r.acts[k])) return; const k = 'rule.' + r.id; if (!D.msgTpl[k]) D.msgTpl[k] = { isNew: 1 }; commit(); };

/* ---------- list ---------- */
const canEdit = () => isAdm();
route('set-templates', { area: 'org', title: 'Template Master', ok: () => isAdm() || can('masters') === 'E', right: 'Template Master',
  f: () => { const tab = ui('tm.tab', 'msg');
    const head = pageHead({ title: 'Template Master', desc: 'Every message DayDesk sends, by event. Each event has one template per channel, with placeholders, a preview and reset to default. Task and project templates are here too.' });
    const tb = tabs('tm.tab', [['msg', 'Messages', events().length], ['ch', 'Channels'], ['task', 'Task and project templates', D.templates.length], ['log', 'Delivery log']], 'msg');
    if (tab === 'ch') return { head, body: tb + channelsBody() };
    if (tab === 'task') { const w = R['work-templates'].f(); return { head, body: tb + (w.body || w) }; }
    if (tab === 'log') return { head, body: tb + panel('Last 7 days', table([{ h: 'When' }, { h: 'Event' }, { h: 'Channel' }, { h: 'To' }, { h: 'Result' }], D.sends.map(s => [`<span class="mono">${s[0]}</span>`, `<span class="mono small">${esc(s[1])}</span>`, esc(s[2]), esc(s[3]), s[4] === 'Delivered' ? badge('success', 'Delivered') : s[4] === 'Bounced' ? badge('danger', 'Bounced') : badge('warning', s[4])])), { flush: 1 }) + `<p class="note">Failed messages never stop the action that caused them. In-app notifications are kept for 90 days.</p>` };
    const f = ui('tm.f', 'all'); const q = (U.tmq || '').toLowerCase();
    const list = events().filter(e => (f === 'all' || e.type === f) && (!q || (e.name + e.key).toLowerCase().includes(q)));
    return { head, body: `${tb}<div class="stack"><div class="row" style="gap:12px">${chips('tm.f', [['all', 'All'], ['Rules', 'From rules'], ['Monitoring', 'Monitoring'], ['Work', 'Work'], ['People', 'People'], ['Security', 'Security']], 'all')}<span class="sp"></span><input class="inp" id="tm-q" style="width:240px" placeholder="Search events" value="${esc(U.tmq || '')}" aria-label="Search events"></div>
      ${panel(`Events <span class="ts">${list.length}</span>`, table([{ h: 'Event', w: 1 }, { h: 'Type' }, { h: 'Channels on' }, { h: 'Wording' }], list.map(e => [`<b>${esc(e.name)}</b>${stored(e.key).isNew ? ' ' + badge('warning', 'New') : ''}<br><span class="mono small muted">${esc(e.key)}</span>`, tag(e.type === 'Rules' ? 'From a rule' : e.type), rows(e).filter(r => isOn(e, r) && chOn(r === 'push_emp' ? 'push' : r)).map(r => tag(CH[r] === CH.push_emp ? 'Push to employee' : CH[r])).join(' ') || '<span class="small muted">None</span>', edited(e) ? badge('neutral', 'Edited') : '<span class="small muted">Default</span>']), { href: list.map(e => 'tpl-' + e.key), empty: 'No events match.' }), { flush: 1 })}
      <p class="note">In-app notifications always go out and can't be switched off. A rule that notifies someone appears here by itself as soon as it is saved, marked New until its wording is saved once.</p></div>` }; } });
document.addEventListener('input', e => { if (e.target.id === 'tm-q') { U.tmq = e.target.value; const pos = e.target.selectionStart; rerender(); const el = document.getElementById('tm-q'); if (el) { el.focus(); el.setSelectionRange(pos, pos); } } });

const channelsBody = () => {
  const n = c => events().filter(e => rows(e).some(r => (r === 'push_emp' ? 'push' : r) === c && isOn(e, r))).length;
  const row = (c, name, desc, status) => `<div class="setrow" style="display:flex;gap:16px;align-items:center;padding:12px 16px;border-bottom:1px solid var(--line)"><div class="sp"><b>${name}</b><div class="small muted">${desc}</div><div class="small" style="margin-top:4px">${status}</div></div><span class="small muted mono">${c === 'inapp' ? events().length : n(c)} events</span>${c === 'inapp' ? badge('success', 'Always on') : canEdit() ? sw(chOn(c), 'ch-sw', `data-c="${c}"`, name) : badge(chOn(c) ? 'success' : 'offline', chOn(c) ? 'On' : 'Off')}</div>`;
  return `<div class="stack">${panel('Channels for the whole company', `${row('inapp', 'In-app', 'The bell in the top bar. Kept 90 days.', '')}${row('push', 'Browser push', 'Pops up on a computer or phone even when DayDesk is closed. Each person allows it once in their browser.', chOn('push') ? `${mk('success')} Ready` : `${mk('offline')} Off: no push notifications are sent`)}${row('email', 'Email', 'Sent from DayDesk\'s own mail domain. Security emails always go out.', chOn('email') ? `${mk('success')} Ready` : `${mk('offline')} Off: only security emails are sent`)}${row('sms', 'SMS', 'Text message to the mobile number in User Master. Off by default.', chOn('sms') ? `${mk('warning')} On · each template needs its approved DLT template ID before it sends` : `${mk('offline')} Off · needs an SMS provider and registered sender and templates (DLT in India)`)}`, { flush: 1 })}
    <p class="note">Off means nothing is sent on that channel, whatever each event says. Each event can also switch a channel off for itself.</p></div>`;
};
Object.assign(ACT, {
  'ch-sw': a => { const c = a.dataset.c;
    if (c === 'sms' && a.checked) { a.checked = false; modal({ title: 'Turn SMS on?', body: `<ul class="small" style="margin:0;padding-left:18px"><li>SMS goes to the mobile number saved in User Master.</li><li>In India every SMS template must be registered (DLT) before it can send. Paste each approved template ID in Template Master; until then that SMS waits.</li><li>SMS can cost extra per message.</li></ul>`, okLabel: 'Turn SMS on', ok: () => { D.channels.sms = 1; audit('Channel switched', 'SMS on'); commit(); toast('SMS is on · add approved DLT template IDs to start sending'); } }); return; }
    D.channels[c] = a.checked ? 1 : 0; audit('Channel switched', `${CH[c] || c} ${a.checked ? 'on' : 'off'}`); commit(); rerender(); toast(`${CH[c] || c} ${a.checked ? 'on' : 'off'} for the company`); }
});

/* ---------- one event: every channel and its template on one screen (§11.5 "by event") ---------- */
let TE = null, lastF = null;
const prevHtml = (e, row) => { const t = TE.t[row]; return row === 'email' ? `<div class="small muted">Subject</div><div><b>${esc(fill(t.subject))}</b></div><div class="small" style="white-space:pre-wrap;margin-top:6px">${esc(fill(t.body))}</div>`
  : row === 'sms' ? `<div class="small" style="white-space:pre-wrap">${esc(fill(t.body))}</div><div class="small muted mono" style="margin-top:4px">${smsInfo(t.body)}</div>`
  : `<div class="row nw" style="gap:8px;align-items:flex-start"><span class="ic accent">${ic('bell', 14)}</span><div><b class="small">${esc(fill(t.title))}</b><div class="small">${esc(fill(t.body))}</div></div></div>`; };
const prevAll = e => rows(e).filter(r => TE.on[r]).map(r => `<div style="padding:10px 0;border-bottom:1px solid var(--line)"><div class="overline" style="margin-bottom:4px">${esc(CH[r])}</div>${prevHtml(e, r)}</div>`).join('') || '<p class="small muted">No channel is on for this event.</p>';
const fieldRow = (row, f, label, multi, max) => { const v = TE.t[row][f] || ''; return `<div class="fld"><label>${label}${max ? ` <span class="small muted mono" data-cnt="${row}.${f}">${v.length} / ${max}</span>` : ''}</label>${multi ? `<textarea class="inp" rows="${row === 'email' ? 6 : 3}" data-te="${row}.${f}" ${canEdit() ? '' : 'disabled'}>${esc(v)}</textarea>` : `<input class="inp" data-te="${row}.${f}" value="${esc(v)}" ${max ? `maxlength="${max}"` : ''} ${canEdit() ? '' : 'disabled'}>`}</div>`; };
route('tpl', { area: 'settings', title: 'Template', key: () => 'set-templates', crumb: ['Settings', 'Template Master'], ok: () => isAdm() || can('masters') === 'E', right: 'Template Master', states: false,
  f: key => { const e = evByKey(key); if (!e) return pageHead({ title: 'Event not found', back: ['set-templates', 'Template Master'] }); PHX = e.rule ? { rule_name: e.rule.name } : {};
    if (!TE || TE.key !== key) TE = { key, t: Object.fromEntries(rows(e).map(r => [r, getTpl(e, r)])), on: Object.fromEntries(rows(e).map(r => [r, isOn(e, r)])) };
    const chRow = r => { const master = chOn(r === 'push_emp' ? 'push' : r), locked = e.locked && r === 'email';
      const right = e.rule ? (TE.on[r] ? badge('success', 'Used by this rule') : `<span class="small muted">Not used by this rule</span>`) : locked ? badge('success', 'Always on (security)') : sw(TE.on[r], 'te-sw', `data-r="${r}"`, CH[r]);
      const lab = e.rule ? RULE_ROWS.find(x => x[0] === r)[2] : CH[r];
      const body = r === 'email' ? fieldRow(r, 'subject', 'Subject', 0) + fieldRow(r, 'body', 'Message', 1) : r === 'sms' ? fieldRow(r, 'body', 'Message', 1) + `<div class="small muted mono" data-sms="1">${smsInfo(TE.t.sms.body)}</div><div class="row" style="gap:12px;align-items:flex-end;margin-top:8px">${fieldRow(r, 'dlt', 'Approved DLT template ID', 0)}${TE.t.sms.dlt ? badge('success', 'Approved') : badge('warning', 'Not registered yet')}</div>` : fieldRow(r, 'title', 'Title', 0, 50) + fieldRow(r, 'body', 'Message', 1, 160);
      return `<section class="card ${TE.on[r] ? '' : 'dimmed'}"><div class="ch"><h2 class="card-title">${ic(r.startsWith('push') ? 'bell' : r === 'email' ? 'mail' : 'message', 14)} ${esc(lab)}</h2>${right}</div><div class="cb">${master ? '' : `<div class="ban" style="margin-bottom:10px">${mk('offline')}<span class="small">${esc(CH[r === 'push_emp' ? 'push' : r])} is off for the company, so this won't send. <a href="#set-templates" data-act="ui" data-k="tm.tab" data-v="ch">Channels</a></span></div>`}${body}</div></section>`; };
    return pageHead({ back: ['set-templates', 'Template Master'], over: esc(e.type === 'Rules' ? 'From a rule' : e.type), title: esc(e.name), desc: esc(e.desc) + (e.rule ? ` <a href="#rule-${e.rule.id}">Open the rule</a>` : '') }) +
      `<div class="rgrid"><div class="stack">${rows(e).map(chRow).join('')}</div><aside id="tsum" style="position:sticky;top:64px"><div class="card"><div class="ch"><h2 class="card-title">Placeholders</h2></div><div class="cb"><p class="small muted" style="margin-bottom:8px">Click one to put it where your cursor is.</p><div class="row" style="gap:6px">${e.ph.map(p => `<button type="button" class="chip" data-act="te-ph" data-p="${p}" title="Example: ${esc(PH[p])}">{{${p}}}</button>`).join('')}</div></div></div>
      <div class="card" style="margin-top:12px"><div class="ch"><h2 class="card-title">Preview with sample values</h2></div><div class="cb" id="te-prev">${prevAll(e)}</div>
      <div class="bf" style="display:flex;gap:8px;padding:12px 16px;border-top:1px solid var(--line)">${canEdit() ? btn('Reset to default', 'te-reset') : ''}<span class="sp"></span>${canEdit() ? btn('Save', 'te-save', { cls: 'pri' }) : ''}</div></div></aside></div>`; } });
document.addEventListener('focusin', e => { if (e.target.dataset && e.target.dataset.te) lastF = e.target; });
document.addEventListener('input', ev => { const t = ev.target; if (!TE || !t.dataset || !t.dataset.te) return; const [r, f] = t.dataset.te.split('.'); TE.t[r][f] = t.value;
  const c = document.querySelector(`[data-cnt="${r}.${f}"]`); if (c) c.textContent = c.textContent.replace(/^\d+/, t.value.length);
  if (r === 'sms') { const s = document.querySelector('[data-sms]'); if (s) s.textContent = smsInfo(TE.t.sms.body); }
  const p = document.getElementById('te-prev'); if (p) p.innerHTML = prevAll(evByKey(TE.key)); });
Object.assign(ACT, {
  'te-sw': a => { TE.on[a.dataset.r] = a.checked ? 1 : 0; a.closest('.card').classList.toggle('dimmed', !a.checked); const p = document.getElementById('te-prev'); if (p) p.innerHTML = prevAll(evByKey(TE.key)); },
  'te-ph': a => { const el = lastF && document.body.contains(lastF) ? lastF : document.querySelector('[data-te]'); if (!el) return; const ins = `{{${a.dataset.p}}}`, s = el.selectionStart ?? el.value.length;
    el.value = el.value.slice(0, s) + ins + el.value.slice(el.selectionEnd ?? s); el.focus(); el.setSelectionRange(s + ins.length, s + ins.length); el.dispatchEvent(new Event('input', { bubbles: true })); },
  'te-reset': () => { const e = evByKey(TE.key); TE.t = Object.fromEntries(rows(e).map(r => [r, Object.assign({}, defTpl(e, r))])); if (D.msgTpl[e.key]) delete D.msgTpl[e.key].t; commit(); rerender(); toast('Back to the default wording'); },
  'te-save': () => { const e = evByKey(TE.key); const bad = [...new Set(rows(e).flatMap(r => Object.values(TE.t[r]).flatMap(v => unknown(e, v))))];
    const empty = rows(e).filter(r => TE.on[r] && !(TE.t[r].body || '').trim());
    if (bad.length || empty.length) { modal({ title: "Can't save yet", body: `<ul class="small" style="margin:0;padding-left:18px">${bad.map(b => `<li>{{${esc(b)}}} is not a placeholder for this event. Use one from the list.</li>`).join('')}${empty.map(r => `<li>${esc(CH[r])}: the message is empty.</li>`).join('')}</ul>`, foot: btn('OK', 'close', { cls: 'pri' }) }); return; }
    const s = D.msgTpl[e.key] = D.msgTpl[e.key] || {}; s.t = JSON.parse(JSON.stringify(TE.t)); if (!e.rule) s.sw = Object.assign({}, TE.on); delete s.isNew;
    audit('Template changed', e.name); commit(); rerender(); toast(e.rule ? 'Saved · the rule uses this wording from now on' : 'Saved'); }
});
})();
