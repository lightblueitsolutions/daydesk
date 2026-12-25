/* DayDesk prototype · rules: the shared scope picker (rules + viewing scope) and the Rules list and editor (PRD v5.1 E1). */
{
/* ================= Shared scope picker =================
   One component, used by rule scope and by each user's viewing scope (PRD E1, A9).
   State: { inc: [chip], exc: [chip] }. Chip kinds: all, loc, area, ax (same Area across chosen locations), team, p (person). */
const SCST = window.SCST = {};
const AX = () => { const m = {}; D.locs.forEach(l => l.areas.forEach(a => { (m[a.name] = m[a.name] || []).push([l.id, a.id]); })); return Object.entries(m).filter(([, v]) => v.length > 1); };
const chipLabel = c => ({ all: () => 'Whole company', loc: () => `${term('Location')}: ${loc(c.v).name}`, area: () => { const a = area(c.v); return `${term('Area')}: ${loc(a.loc).name} › ${a.name}`; }, ax: () => `${c.name} in ${c.locs.map(l => loc(l).name).join(', ')}`, team: () => `${term('Team')}: ${team(c.v).name}`, p: () => nm(c.v), pc: () => `PC: ${c.v}` })[c.k]();
const chipIcon = { all: 'globe', loc: 'building', area: 'layers', ax: 'layers', team: 'users', p: 'user', pc: 'screen' };
const hits = (c, p) => c.k === 'all' || (c.k === 'loc' && p.loc === c.v) || (c.k === 'area' && p.area === c.v) || (c.k === 'ax' && c.locs.includes(p.loc) && area(p.area).name === c.name) || (c.k === 'team' && p.teams.includes(c.v)) || (c.k === 'p' && p.id === c.v);
const pcHits = (c, pc) => c.k === 'all' || (c.k === 'loc' && pc.loc === c.v) || (c.k === 'area' && pc.area === c.v) || (c.k === 'ax' && c.locs.includes(pc.loc) && area(pc.area).name === c.name) || (c.k === 'pc' && pc.id === c.v);
const scopeResolve = (st, monOnly) => {
  const ppl = D.people.filter(p => p.active && (!monOnly || p.mon) && st.inc.some(c => hits(c, p)) && !st.exc.some(c => hits(c, p)));
  const ids = new Set(ppl.map(p => p.id));
  const pcs = D.pcs.filter(pc => pc.seat === 'ok' && ((pc.person && ids.has(pc.person)) || pc.accounts.some(a => ids.has(a.person)) || ((pc.use === 'Shared' || st.inc.some(c => c.k === 'pc' && c.v === pc.id)) && st.inc.some(c => pcHits(c, pc)) && !st.exc.some(c => pcHits(c, pc)))));
  return { ppl, pcs };
};
const scopeText = st => st.inc.length ? st.inc.map(chipLabel).join(' + ') + (st.exc.length ? ', except ' + st.exc.map(chipLabel).join(', ') : '') : 'nobody yet';
const TABS = { inc: [['all', 'Whole company'], ['loc', terms('Location')], ['area', terms('Area')], ['ax', `Same ${term('Area').toLowerCase()} in several`], ['team', terms('Team')], ['p', 'People']], exc: [['loc', terms('Location')], ['area', terms('Area')], ['team', terms('Team')], ['p', 'People']] };
const adder = (key, row) => {
  const st = SCST[key], kinds = [...TABS[row], ...(st.opt.pcs ? [['pc', 'PCs']] : [])], tab = st.tab || kinds[0][0], stg = st.stage || (st.stage = new Set());
  const cb = (tok, label, sub = '') => `<label><input type="checkbox" data-act="sc-stage" data-key="${key}" data-t="${esc(tok)}" ${stg.has(tok) ? 'checked' : ''}> ${esc(label)}${sub ? ` <span class="subtle">· ${esc(sub)}</span>` : ''}</label>`;
  const list = { all: () => `<p class="small">Everyone, now and in future, in every ${term('Location').toLowerCase()}.</p>${cb('all', 'Whole company')}`,
    loc: () => D.locs.map(l => cb('loc:' + l.id, l.name, l.city)).join(''),
    area: () => D.locs.map(l => `<div class="overline" style="margin:6px 0 2px">${esc(l.name)}</div>${l.areas.map(a => cb('area:' + a.id, a.name)).join('')}`).join(''),
    ax: () => AX().map(([name, v]) => `<div class="overline" style="margin:6px 0 2px">${esc(name)}</div>${v.map(([l]) => cb(`ax:${name}:${l}`, loc(l).name)).join('')}`).join('') + `<p class="small muted" style="margin-top:6px">Tick the ${terms('Location').toLowerCase()} where this ${term('Area').toLowerCase()} should count. One chip is made per ${term('Area').toLowerCase()}.</p>`,
    team: () => D.teams.map(t => cb('team:' + t.id, t.name, (D.people.filter(p => p.teams.includes(t.id)).map(p => loc(p.loc).name).filter((v, i, a) => a.indexOf(v) === i).join(', ')))).join(''),
    p: () => `<input class="inp sc-search" placeholder="Search name or User ID" style="margin-bottom:6px">` + D.people.filter(p => p.active).map(p => `<span class="sc-p" data-s="${esc((p.name + p.id).toLowerCase())}">${cb('p:' + p.id, p.name, `${loc(p.loc).name} › ${area(p.area).name}`)}</span>`).join(''),
    pc: () => D.pcs.filter(p => p.seat === 'ok').map(p => cb('pc:' + p.id, p.id, `${p.use} · ${loc(p.loc).name} › ${area(p.area).name}`)).join('') };
  return `<div class="sc-add"><div class="tabs">${kinds.map(([k, l]) => `<button type="button" class="${k === tab ? 'on' : ''}" data-act="sc-tab" data-key="${key}" data-v="${k}">${l}</button>`).join('')}</div><div class="scopebox" style="max-height:220px;border-top:0">${list[tab]()}</div><div class="row" style="margin-top:8px"><span class="small muted sp">${stg.size} picked</span><button type="button" class="btn sm" data-act="sc-cancel" data-key="${key}">Cancel</button><button type="button" class="btn pri sm" data-act="sc-commit" data-key="${key}">Add to ${row === 'inc' ? 'Include' : 'Exclude'}</button></div></div>`;
};
const scopeUI = window.scopeUI = (key, init, opt = {}) => {
  if (init && !SCST[key]) SCST[key] = Object.assign({ inc: [], exc: [] }, JSON.parse(JSON.stringify(init)), { opt });
  const st = SCST[key]; st.opt = Object.assign(st.opt || {}, opt);
  const r = scopeResolve(st, st.opt.monOnly), ro = st.opt.readonly;
  const rowHtml = row => `<div class="sc-row"><span class="sc-lab">${row === 'inc' ? 'Include' : 'Except'}</span><div class="sc-chips">${st[row].map((c, i) => `<span class="sc-chip ${row}">${ic(chipIcon[c.k], 12)}${esc(chipLabel(c))}${ro ? '' : `<button type="button" data-act="sc-del" data-key="${key}" data-row="${row}" data-i="${i}" aria-label="Remove">${ic('close', 12)}</button>`}</span>`).join('') || `<span class="small muted">${row === 'inc' ? 'Nobody yet' : 'No one'}</span>`}${ro ? '' : `<button type="button" class="btn sm ghost" data-act="sc-open" data-key="${key}" data-row="${row}">${ic('plus', 12)} Add</button>`}</div></div>${st.open === row ? adder(key, row) : ''}`;
  return `<div class="scope" id="sc-${key}">${rowHtml('inc')}${rowHtml('exc')}<div class="sc-res">${mk(r.ppl.length ? 'success' : 'offline')}<b>Applies to <span class="mono">${r.ppl.length}</span> ${r.ppl.length === 1 ? 'person' : 'people'} on <span class="mono">${r.pcs.length}</span> PCs</b>${st.opt.note ? `<span class="small muted">· ${esc(st.opt.note)}</span>` : ''}<span class="sp"></span><button type="button" class="btn sm ghost" data-act="sc-list" data-key="${key}">${st.list ? 'Hide list' : 'See list'}</button></div>${st.list ? `<div class="sc-list">${r.ppl.map(p => `<span>${av(p)} ${esc(p.name)} <small class="subtle">${esc(loc(p.loc).name)} · ${p.mon ? p.mode : 'Not monitored'}</small></span>`).join('') || '<span class="small muted">Nobody matches.</span>'}</div>` : ''}</div>`;
};
const scRefresh = key => { const el = document.getElementById('sc-' + key); if (el) el.outerHTML = scopeUI(key); const f = SCST[key].opt.onChange; f && f(); };
Object.assign(ACT, {
  'sc-open': a => { const st = SCST[a.dataset.key]; st.open = st.open === a.dataset.row ? null : a.dataset.row; st.tab = null; st.stage = new Set(); scRefresh(a.dataset.key); },
  'sc-tab': a => { SCST[a.dataset.key].tab = a.dataset.v; scRefresh(a.dataset.key); },
  'sc-stage': a => { const s = SCST[a.dataset.key].stage; a.checked ? s.add(a.dataset.t) : s.delete(a.dataset.t); const n = a.closest('.sc-add').querySelector('.sp'); if (n) n.textContent = s.size + ' picked'; },
  'sc-cancel': a => { SCST[a.dataset.key].open = null; scRefresh(a.dataset.key); },
  'sc-commit': a => { const st = SCST[a.dataset.key], row = st.open, out = st[row], ax = {};
    [...st.stage].forEach(t => { const [k, v, l] = t.split(':'); if (k === 'ax') (ax[v] = ax[v] || []).push(l); else if (k === 'all') { if (!out.some(c => c.k === 'all')) out.push({ k: 'all' }); } else if (!out.some(c => c.k === k && c.v === v)) out.push({ k, v }); });
    Object.entries(ax).forEach(([name, locs]) => out.push({ k: 'ax', name, locs }));
    if (!st.stage.size) { toast('Tick at least one'); return; } st.open = null; scRefresh(a.dataset.key); },
  'sc-del': a => { SCST[a.dataset.key][a.dataset.row].splice(+a.dataset.i, 1); scRefresh(a.dataset.key); },
  'sc-list': a => { const st = SCST[a.dataset.key]; st.list = !st.list; scRefresh(a.dataset.key); }
});
document.addEventListener('input', e => { if (!e.target.classList.contains('sc-search')) return; const q = e.target.value.toLowerCase(); e.target.parentElement.querySelectorAll('.sc-p').forEach(s => s.hidden = q && !s.dataset.s.includes(q)); });
/* Viewing scope ↔ picker (User Master). */
window.scopeFromUser = p => p.scope.chips ? p.scope.chips : { inc: [...p.scope.locs.map(v => ({ k: 'loc', v })), ...p.scope.areas.map(v => ({ k: 'area', v })), ...p.scope.extra.map(v => ({ k: 'p', v }))], exc: p.scope.excluded.map(v => ({ k: 'p', v })) };
window.scopeToUser = st => { const all = st.inc.some(c => c.k === 'all'); const r = scopeResolve(st);
  return { chips: { inc: st.inc, exc: st.exc }, locs: all ? D.locs.map(l => l.id) : st.inc.filter(c => c.k === 'loc').map(c => c.v), areas: st.inc.flatMap(c => c.k === 'area' ? [c.v] : c.k === 'ax' ? D.locs.filter(l => c.locs.includes(l.id)).flatMap(l => l.areas.filter(a => a.name === c.name).map(a => a.id)) : []), extra: r.ppl.filter(p => st.inc.some(c => (c.k === 'p' || c.k === 'team') && hits(c, p))).map(p => p.id), excluded: D.people.filter(p => st.exc.some(c => hits(c, p))).map(p => p.id) }; };
Object.assign(window, { scopeResolve, scopeText, chipLabel, ruleBlock: (...a) => block(...a) });

/* ================= Rules (PRD v5.1 E1) ================= */
const TYPES = [
  ['web', 'Website or app used', 'globe', 'A site, app or category is used for a set time'],
  ['profile', 'Used something outside the profile', 'layers', "Unproductive apps, anything that isn't on the productivity profile, or everything one profile lists"],
  ['word', 'Word seen on screen', 'search', 'A word or phrase appears on screen (read on the PC)'],
  ['idle', 'Idle too long', 'clock', 'No keyboard or mouse for longer than a limit'],
  ['late', 'Late start or early finish', 'calendar', 'First or last activity outside the shift, after grace'],
  ['hours', 'Activity outside working hours', 'moon', 'The PC is used before or after set hours'],
  ['usb', 'USB device or printing', 'upload', 'A USB drive, printer or scanner is used'],
  ['signin', 'Failed Windows sign-ins', 'key', 'Wrong passwords on the PC in a short time'],
  ['priv', 'Private time over the limit', 'eye-off', 'Private time passes the daily limit (Interactive only)'],
  ['offline', 'PC offline or silent', 'power', 'The PC stops reporting during working hours'],
  ['pattern', 'Someone else may be on this PC', 'users', 'Typing and mouse habits stop matching the usual person (Personal and Multi-user PCs)'],
  ['tamper', 'DayDesk stopped or removal tried', 'shield', 'The DayDesk program is stopped or blocked, or someone tries to remove it'],
  ['clip', 'Word copied to the clipboard', 'document', 'A chosen word or number is copied (needs clipboard logging on)']
];
const TY = Object.fromEntries(TYPES.map(t => [t[0], t]));
const CONDS = [['shift', 'during shift hours'], ['offshift', 'outside shift hours'], ['days', 'on chosen days'], ['pcuse', 'on chosen PC types'], ['own', 'on chosen PC ownership'], ['notimer', 'when no task timer is running'], ['app', 'when a chosen app is open']];
const ACTS = [
  ['loc', 'Capture location now', 'pin'], ['shot1', 'Take one screenshot', 'capture'], ['shots', 'Take a screenshot every minute', 'capture'], ['rec', 'Start a screen recording', 'record'],
  ['warn', 'Warn the employee on screen', 'warning'], ['block', 'Block the site or app', 'lock'], ['ask', 'Ask on screen whether it should be added', 'message'], ['lock', 'Lock the PC', 'lock'],
  ['em_mgr', 'Email their reporting manager', 'mail'], ['push_mgr', 'Push notification to their reporting manager', 'bell'], ['push_users', 'Push notification to chosen users', 'users'],
  ['em_to', 'Email to people or addresses you choose', 'mail'], ['push_emp', 'Push notification to the employee', 'message'], ['sms_mgr', 'SMS to their reporting manager', 'message']
];
const PC_ACTS = ['loc', 'shot1', 'shots', 'rec', 'warn', 'block', 'ask', 'lock'];
const NOTE_ACTS = ['em_mgr', 'push_mgr', 'push_users', 'em_to', 'push_emp', 'sms_mgr'];
/* Old notify actions (before 22 Dec) → the owner's new list. */
const normActs = a => { if (!a) return {}; if (a.mgr) { a.em_mgr = 1; a.push_mgr = 1; delete a.mgr; } if (a.people) { a.push_users = a.people; delete a.people; } if (a.emp) { a.push_emp = 1; delete a.emp; } return a; };
const ACTN = Object.fromEntries(ACTS.map(a => [a[0], a[1]]));
/* Old seed rules → new shape (also converts rules saved in this browser before the redesign). */
const migrate = r => { if (r.type) { normActs(r.acts); return r; }
  const m = { 'RL-01': ['web', { what: 'Category: Shopping', mins: 2 }, { inc: [{ k: 'team', v: 'sales' }, { k: 'team', v: 'purchase' }, { k: 'team', v: 'accounts' }], exc: [] }, { mode: 'while', conds: ['shift'] }, { warn: 1, block: 1, mgr: 1 }, '21 Dec 15:02 · Karthik Iyer'],
    'RL-02': ['word', { what: 'Submission failed', apps: 'icegate.gov.in' }, { inc: [{ k: 'area', v: 'port-doc' }], exc: [] }, { mode: 'until', until: '2027-03-31' }, { rec: 2, mgr: 1 }, '18 Dec 11:47 · Anjali Thomas'],
    'RL-03': ['hours', { from: '22:00', to: '06:00' }, { inc: [{ k: 'loc', v: 'wh' }], exc: [{ k: 'area', v: 'wh-dis' }] }, { mode: 'ever' }, { lock: 1, mgr: 1, shot1: 1 }, 'Never'],
    'RL-04': ['usb', { kinds: ['USB storage'] }, { inc: [{ k: 'all' }], exc: [] }, { mode: 'ever' }, { shot1: 1, people: ['40128338'], loc: 1 }, '20 Dec 16:20 · Suresh Babu'],
    'RL-05': ['web', { what: 'movies.example', mins: 1 }, { inc: [{ k: 'all' }], exc: [] }, { mode: 'ever' }, { warn: 1 }, '—'] }[r.id];
  if (!m) return Object.assign(r, { type: 'web', trig: { what: r.crit || '', mins: 2 }, scope: { inc: [{ k: 'all' }], exc: [] }, valid: { mode: 'ever' }, acts: { mgr: 1 }, last: '—' });
  return Object.assign(r, { type: m[0], trig: m[1], scope: m[2], valid: m[3], acts: normActs(m[4]), last: m[5] });
};
const trigText = (t, g) => !t ? '…' : ({ web: () => `uses ${g.what || 'a chosen site or app'} for ${g.mins || 1} min`, profile: () => `uses something that their productivity profile marks unproductive for ${g.mins || 5} min`, word: () => `has "${g.what || '…'}" on screen${g.apps ? ' in ' + g.apps : ''}`, idle: () => `is idle more than ${g.mins || 30} min`, late: () => `starts more than ${g.grace || 15} min late or leaves early`, hours: () => `uses the PC between ${g.from || '22:00'} and ${g.to || '06:00'}`, usb: () => `uses ${(g.kinds || ['a USB drive']).map(k => k === 'USB storage' ? 'a USB drive' : k.toLowerCase()).join(' or ')}`, signin: () => `has ${g.n || 3} failed Windows sign-ins in ${g.mins || 10} min`, priv: () => `goes over ${g.mins || S.cfg.privLimit} min of Private time`, offline: () => `has a PC silent for ${g.mins || 15} min in shift`, pattern: () => `seems not to be the usual person at their PC for ${g.mins || 10} min`, tamper: () => `has DayDesk ${(g.kinds || ['stopped']).map(k => k.toLowerCase()).join(' or ')} on their PC`, clip: () => `copies "${g.what || '…'}" to the clipboard` })[t]();
const actText = a => Object.keys(a).filter(k => a[k] || k === 'em_to').map(k => k === 'shots' ? `take a screenshot every minute for ${a.shots} min` : k === 'rec' ? `record the screen for ${a.rec} min` : k === 'push_users' ? `send a push notification to ${(a.push_users || []).map(nm).join(', ') || 'chosen users'}` : k === 'em_to' ? `email ${emList(a.em_to).map(e => (emUser(e) || { name: e }).name).join(', ') || 'the people you choose'}` : k === 'push_mgr' ? 'send a push notification to their reporting manager' : k === 'push_emp' ? 'send a push notification to the employee' : k === 'sms_mgr' ? 'send an SMS to their reporting manager' : ACTN[k][0].toLowerCase() + ACTN[k].slice(1)).join(', ');
const fmtD = s => { if (!s) return '…'; const [y, m, d] = s.split('-'); return `${+d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m - 1]} ${y}`; };
const validText = v => v.mode === 'until' ? `until ${fmtD(v.until)}` : v.mode === 'while' ? 'only ' + (v.conds || []).map(c => CONDS.find(x => x[0] === c)[1]).join(' and ') : 'with no end date';
const sentence = r => `When ${r.scope.inc.length ? (r.scope.inc.length === 1 && r.scope.inc[0].k === 'all' ? 'anyone in the company' + (r.scope.exc.length ? ', except ' + r.scope.exc.map(chipLabel).join(', ') : '') : (r.scope.inc.some(c => c.k === 'p') && r.scope.inc.length === 1 ? '' : 'anyone in ') + scopeText(r.scope)) : 'anyone in scope'} ${trigText(r.type, r.trig || {})}, ${actText(r.acts || {}) || '…'}. Valid ${validText(r.valid || { mode: 'ever' })}.`;
const expired = r => r.valid && r.valid.mode === 'until' && r.valid.until && r.valid.until < '2026-12-22';
const rulesList = () => (D.rules = D.rules.map(migrate));
window.rulesList = rulesList; window.getED = () => ED; window.setEDScope = s => { ED.scope = s; SCST.rule = JSON.parse(JSON.stringify(s)); };
const editR = () => can('rules') === 'E';

route('mon-rules', { area: 'mon', title: 'Rules', ok: () => can('mon') && can('rules'), right: 'Rules', empty: ['No rules yet. Rules warn, block, capture or notify when something happens on a PC.', ['New rule', 'rule-add']],
  f: () => { const rs = rulesList(), f = ui('rl.f', 'all');
    const st = r => expired(r) ? ['offline', 'Expired'] : r.on ? ['success', 'Active'] : ['offline', 'Off'];
    const shown = rs.filter(r => f === 'all' || (f === 'on' && r.on && !expired(r)) || (f === 'off' && !r.on) || (f === 'exp' && expired(r)));
    return { head: pageHead({ title: 'Rules', desc: 'Each rule watches for one thing on the PC and then captures, warns, blocks or notifies. Changes reach PCs within 1 minute.', actions: editR() ? btn('New rule', 'rule-add', { cls: 'pri', icn: 'plus' }) : '' }),
      body: `<div class="stack">${kpis([{ l: 'Active rules', v: rs.filter(r => r.on && !expired(r)).length, mk: 'success' }, { l: 'Fired yesterday', v: 14, n: '9 screenshots · 2 recordings · 3 notices' }, { l: 'Off or expired', v: rs.filter(r => !r.on || expired(r)).length }, { l: 'PCs waiting for an update', v: 1, n: 'PC-012 is offline' }])}
      ${chips('rl.f', [['all', 'All'], ['on', 'Active'], ['off', 'Off'], ['exp', 'Expired']], 'all')}
      ${panel('Rules', table([{ h: 'On' }, { h: 'Rule', w: 1 }, { h: 'Type' }, { h: 'Applies to' }, { h: 'Valid' }, { h: 'Last fired' }], shown.map(r => { const [k, t] = st(r), n = scopeResolve(r.scope, 1).ppl.length;
        return [editR() && !expired(r) ? sw(r.on, 'rule-toggle', `data-id="${r.id}"`, 'Rule on') : badge(k, t), `<b>${esc(r.name)}</b><br><span class="small muted">${esc(sentence(r))}</span>`, `<span class="row nw">${ic(TY[r.type][2], 14)} ${esc(TY[r.type][1])}</span>`, `${n} people`, esc(r.valid.mode === 'until' ? 'Until ' + fmtD(r.valid.until) : r.valid.mode === 'while' ? 'Conditional' : 'No end date'), `<span class="small">${esc(r.last || '—')}</span>`]; }), { href: shown.map(r => 'rule-' + r.id), empty: 'No rules match this filter.' }), { flush: 1 })}
      <p class="note">Background mode: "Warn" and "Notify the employee" are skipped silently. Employee-owned PCs: actions run only inside the work account.</p></div>` }; } });
ACT['rule-add'] = () => { location.hash = 'rule-new'; };
ACT['rule-toggle'] = a => { const r = D.rules.find(x => x.id === a.dataset.id); r.on = a.checked ? 1 : 0; audit('Rule changed', `${r.name} ${r.on ? 'on' : 'off'}`); commit(); toast(r.on ? 'Rule on · reaches PCs within 1 minute' : 'Rule off'); };

/* ---------- Rule editor: 5 numbered blocks + live summary ---------- */
let ED = null;
const blank = () => ({ id: '', name: '', type: '', trig: {}, scope: { inc: [], exc: [] }, valid: { mode: 'ever', conds: [] }, win: 'any', acts: {}, on: 1, last: '—' });
const field = (k, label, ph, type = 'text', w = '') => `<div class="fld" style="${w}"><label>${label}</label><input class="inp" data-ed="${k}" type="${type}" value="${esc(ED.trig[k] ?? '')}" placeholder="${esc(ph)}"></div>`;
const trigForm = () => { const t = ED.type; if (!t) return `<p class="small muted">Pick a type first.</p>`;
  return ({ web: () => `<div class="row" style="gap:12px;align-items:flex-end">${field('what', 'Site, app or category', 'youtube.com, or Category: Shopping', 'text', 'flex:1')}${field('mins', 'For at least (minutes)', '2', 'number', 'width:160px')}</div>`,
    profile: () => field('mins', 'For at least (minutes)', '5', 'number', 'width:160px'),
    word: () => `<div class="row" style="gap:12px;align-items:flex-end">${field('what', 'Word or phrase', 'Submission failed', 'text', 'flex:1')}${field('apps', 'Only in these apps (optional)', 'icegate.gov.in', 'text', 'flex:1')}</div><p class="small muted">Read on the PC from the front window every few seconds. A recording can include the 30 seconds before the word appeared.</p>`,
    idle: () => field('mins', 'Idle longer than (minutes)', '30', 'number', 'width:220px'),
    late: () => field('grace', 'Grace after shift start or before shift end (minutes)', '15', 'number', 'width:340px'),
    hours: () => `<div class="row" style="gap:12px">${field('from', 'From', '22:00', 'time', 'width:160px')}${field('to', 'To', '06:00', 'time', 'width:160px')}</div>`,
    usb: () => `<div class="row">${['USB storage', 'Printing', 'Scanning'].map(k => `<label class="chip ${(ED.trig.kinds || []).includes(k) ? 'on' : ''}"><input type="checkbox" hidden data-act="ed-kind" data-v="${k}" ${(ED.trig.kinds || []).includes(k) ? 'checked' : ''}>${k}</label>`).join('')}</div>`,
    signin: () => `<div class="row" style="gap:12px">${field('n', 'Failed sign-ins', '3', 'number', 'width:160px')}${field('mins', 'Within (minutes)', '10', 'number', 'width:160px')}</div>`,
    priv: () => field('mins', `Over (minutes a day) · company limit is ${S.cfg.privLimit}`, String(S.cfg.privLimit), 'number', 'width:300px'),
    offline: () => field('mins', 'Silent for (minutes, during shift)', '15', 'number', 'width:260px'),
    pattern: () => `${field('mins', 'Mismatch lasts at least (minutes)', '10', 'number', 'width:260px')}<p class="small muted">Compares typing speed, rhythm and mouse use with the usual person. Personal and Multi-user PCs only; Shared PCs are skipped.</p>`,
    tamper: () => `<div class="row">${['Stopped', 'Blocked by antivirus or firewall', 'Removal attempted'].map(k => `<label class="chip ${(ED.trig.kinds || []).includes(k) ? 'on' : ''}"><input type="checkbox" hidden data-act="ed-kind" data-v="${k}" ${(ED.trig.kinds || []).includes(k) ? 'checked' : ''}>${k}</label>`).join('')}</div><p class="small muted">Screenshots and recordings can't run while DayDesk is stopped; notify actions still send.</p>`,
    clip: () => `${field('what', 'Word or number', 'Price list', 'text', 'width:320px')}${S.cfg.clipboard ? '' : `<div class="ban" style="margin-top:8px">${mk('warning')}<span class="small">Clipboard logging is off for the company, so this rule won't fire until it is switched on (Settings › Company Defaults).</span></div>`}` })[t](); };
const block = (n, title, body, sub = '') => `<section class="card rblock"><div class="ch"><h2 class="card-title"><span class="rnum">${n}</span>${title}</h2>${sub ? `<span class="small muted">${sub}</span>` : ''}</div><div class="cb">${body}</div></section>`;
const canPush = p => p.active && (p.work || !!p.email);
const actOff = k => k === 'loc' && !S.cfg.location ? 'Location snapshots are switched off for the company (Settings › Company Defaults).'
  : k === 'block' && ED.type && ED.type !== 'web' && ED.type !== 'profile' ? 'Blocking works only with "Website or app used" and "Used something outside the profile".'
  : k === 'ask' && ED.type && ED.type !== 'profile' ? 'This works only with "Used something outside the profile".'
  : k.startsWith('push') && !chOn('push') ? 'Push notifications are off for the company (Template Master › Channels).'
  : k.startsWith('em') && !chOn('email') ? 'Email is off for the company (Template Master › Channels).'
  : k.startsWith('sms') && !chOn('sms') ? 'SMS is off for the company. Turn it on in Template Master › Channels.' : '';
const actRow = ([k, label, icn]) => { const on = k in ED.acts && ED.acts[k] !== 0 && ED.acts[k] !== false, bgSkip = ['warn', 'push_emp'].includes(k), off = actOff(k);
  const extra = on && k === 'shots' ? `<span class="row nw small">for <input class="inp mono" style="width:64px" type="number" min="1" max="30" data-eda="shots" value="${ED.acts.shots}"> min</span>`
    : on && k === 'rec' ? `<span class="row nw small">for <input class="inp mono" style="width:64px" type="number" min="1" max="10" data-eda="rec" value="${ED.acts.rec}"> min</span>`
    : on && k === 'em_to' ? emailPick('em_to', ED.acts.em_to, 'em_to')
    : on && k === 'push_users' ? `<select class="inp" style="width:auto" data-act="ed-person" aria-label="Add a user"><option value="">+ user</option>${D.people.filter(p => canPush(p) && !(ED.acts.push_users || []).includes(p.id)).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>${(ED.acts.push_users || []).map(id => `<span class="sc-chip inc">${esc(nm(id))}<button type="button" data-act="ed-unperson" data-v="${id}" aria-label="Remove">${ic('close', 12)}</button></span>`).join('')}` : '';
  const msg = on && NOTE_ACTS.includes(k) ? `<div class="small muted" style="flex-basis:100%;padding-left:28px">Wording: ${ED.id ? `<a href="#tpl-rule.${ED.id}">edit in Template Master</a>` : 'the default rule message, editable in Template Master once saved'}</div>` : '';
  return `<div class="ract ${on ? 'on' : ''} ${off ? 'dis' : ''}"><label class="row" style="gap:10px;flex:1;min-width:220px" ${off ? `title="${esc(off)}"` : ''}><input type="checkbox" data-act="ed-act" data-v="${k}" ${on ? 'checked' : ''} ${off ? 'disabled' : ''}>${ic(icn, 14)}<span><b>${label}</b>${bgSkip ? '<small class="subtle"> · Interactive mode only</small>' : ''}${k === 'ask' ? '<small class="subtle"> · not shown in Background mode</small>' : ''}${off ? `<br><small class="subtle">${esc(off)}</small>` : ''}</span></label>${extra}${msg}</div>`; };
const summary = () => { const r = scopeResolve(ED.scope, 1), bg = r.ppl.filter(p => p.mode === 'Background').length, off = r.pcs.filter(pc => pc.status === 'offline').length, byod = r.pcs.filter(pc => pc.own === 'Employee-owned').length;
  const warns = [bg && (ED.acts.warn || ED.acts.push_emp) ? `${bg} of ${r.ppl.length} people are in Background mode. They won't see the warning or notice.` : '', off ? `${off} PC${off > 1 ? 's are' : ' is'} offline and will get this rule when ${off > 1 ? 'they reconnect' : 'it reconnects'}.` : '', byod ? `${byod} Employee-owned PC${byod > 1 ? 's' : ''}: actions run only inside the work account.` : '', (ED.acts.em_mgr || ED.acts.push_mgr || ED.acts.sms_mgr) && r.ppl.some(p => !p.reportsTo) ? `${r.ppl.filter(p => !p.reportsTo).length} of ${r.ppl.length} people have no reporting manager. Those messages go to the Admins, in the app only.` : ''].filter(Boolean);
  return `<div class="card rsum"><div class="ch"><h2 class="card-title">This rule says</h2></div><div class="cb"><p class="rsent">${esc(sentence(ED))}</p>
  <dl class="kv small" style="margin-top:12px"><dt>People</dt><dd class="mono">${r.ppl.length}</dd><dt>PCs</dt><dd class="mono">${r.pcs.length}</dd><dt>Would have fired</dt><dd>${ED.type && r.ppl.length ? `<span class="mono">${(hashN(ED.type + r.ppl.length) % 9) + 1}</span> times yesterday` : '—'}</dd></dl>
  ${warns.map(w => `<div class="ban" style="margin-top:8px">${mk('warning')}<span class="small">${esc(w)}</span></div>`).join('')}</div>
  <div class="bf" style="display:flex;gap:8px;padding:12px 16px;border-top:1px solid var(--line)">${btn('Cancel', '#mon-rules')}${ED.id && editR() ? btn('Delete', 'ed-del', { cls: 'ghost' }) : ''}<span class="sp"></span>${editR() ? btn(ED.id ? 'Save rule' : 'Create rule', 'ed-save', { cls: 'pri' }) : ''}</div></div>`; };
const hashN = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const refreshSum = () => { const el = document.getElementById('rsum'); if (el) el.innerHTML = summary(); };
route('rule', { area: 'settings', title: 'Rule', key: () => 'mon-rules', crumb: ['Settings', 'Rule Settings', 'Rules'], ok: () => can('mon') && can('rules'), right: 'Rules', states: false,
  f: id => { rulesList();
    if (!ED || ED._for !== id) { const src = id === 'new' ? blank() : D.rules.find(r => r.id === id); if (!src) return pageHead({ title: 'Rule not found', back: ['mon-rules', 'Rules'] }); ED = JSON.parse(JSON.stringify(src)); ED._for = id; ED.valid.conds = ED.valid.conds || []; delete SCST.rule; }
    const ro = !editR();
    return pageHead({ back: ['mon-rules', 'Rules'], title: id === 'new' ? 'New rule' : esc(ED.name), desc: ro ? 'You can view this rule. Only roles with edit rights on Rules can change it.' : 'Fill the five blocks. The sentence on the right is exactly what the rule will do.' }) +
    `<div class="rgrid"><fieldset class="stack rform" ${ro ? 'disabled' : ''}>
      <div class="fld"><label for="ed-name">Rule name</label><input class="inp" id="ed-name" data-edn="1" value="${esc(ED.name)}" placeholder="For example: Screenshots when shopping sites open in Sales"></div>
      ${block(1, 'Type', `<div class="tgrid">${TYPES.map(([k, l, i, d]) => `<button type="button" class="tcard ${ED.type === k ? 'on' : ''}" data-act="ed-type" data-v="${k}" aria-pressed="${ED.type === k}">${ic(i, 16)}<b>${l}</b><small>${d}</small></button>`).join('')}</div>`)}
      ${block(2, 'What triggers it', `<div id="ed-trig">${trigForm()}</div>`)}
      ${block(3, 'Who it applies to', scopeUI('rule', ED.scope, { monOnly: 1, onChange: () => { ED.scope = { inc: SCST.rule.inc, exc: SCST.rule.exc }; refreshSum(); }, note: 'monitored people only' }), 'Same picker as viewing scope in User Master')}
      ${block(4, 'When it is valid', `<div class="seg" style="margin-bottom:12px">${[['ever', 'No end date'], ['until', 'Until a date'], ['while', 'Only while…']].map(([k, l]) => `<button type="button" class="${ED.valid.mode === k ? 'on' : ''}" data-act="ed-valid" data-v="${k}">${l}</button>`).join('')}</div>
        ${ED.valid.mode === 'until' ? `<div class="fld" style="width:260px"><label>Last day (shows as Expired after it)</label><input class="inp" type="date" data-edv="until" value="${esc(ED.valid.until || '')}"></div>` : ''}
        ${ED.valid.mode === 'while' ? `<p class="small muted" style="margin-bottom:6px">All ticked conditions must be true at the same time.</p><div class="row">${CONDS.map(([k, l]) => `<label class="chip ${ED.valid.conds.includes(k) ? 'on' : ''}"><input type="checkbox" hidden data-act="ed-cond" data-v="${k}" ${ED.valid.conds.includes(k) ? 'checked' : ''}>${l}</label>`).join('')}</div>` : ''}`)}
      ${block(5, 'What happens', `<div class="racts">${actsHtml()}</div>`, 'Tick any number, for example push and email to the manager plus a screenshot every minute for 5 minutes')}
    </fieldset><aside id="rsum">${summary()}</aside></div>`; } });
const reTrig = () => { const el = document.getElementById('ed-trig'); if (el) el.innerHTML = trigForm(); refreshSum(); };
const actsHtml = () => `<div class="overline" style="margin:0 0 6px">On the PC</div>${ACTS.filter(a => PC_ACTS.includes(a[0])).map(actRow).join('')}<div class="overline" style="margin:14px 0 6px">Tell someone</div>${ACTS.filter(a => NOTE_ACTS.includes(a[0])).map(actRow).join('')}`;
const reActs = () => { const el = document.querySelector('.racts'); if (el) el.innerHTML = actsHtml(); refreshSum(); };
document.addEventListener('input', e => { if (!ED) return; const t = e.target;
  if (t.dataset.ed) { ED.trig[t.dataset.ed] = t.value; refreshSum(); }
  else if (t.dataset.edn) { ED.name = t.value; }
  else if (t.dataset.edt) { ED.acts[t.dataset.edt] = t.value; refreshSum(); }
  else if (t.dataset.eda) { ED.acts[t.dataset.eda] = Math.max(1, +t.value || 1); refreshSum(); }
  else if (t.dataset.edv) { ED.valid[t.dataset.edv] = t.value; refreshSum(); } });
Object.assign(ACT, {
  'ed-type': a => { ED.type = a.dataset.v; ED.trig = {}; if (ED.type !== 'web') delete ED.acts.block; document.querySelectorAll('.tcard').forEach(b => { b.classList.toggle('on', b.dataset.v === ED.type); b.setAttribute('aria-pressed', b.dataset.v === ED.type); }); reTrig(); reActs(); },
  'ed-kind': a => { const k = ED.trig.kinds = ED.trig.kinds || []; a.checked ? k.push(a.dataset.v) : k.splice(k.indexOf(a.dataset.v), 1); a.parentElement.classList.toggle('on', a.checked); refreshSum(); },
  'ed-valid': a => { ED.valid.mode = a.dataset.v; rerender(); },
  'ed-cond': a => { const c = ED.valid.conds; a.checked ? c.push(a.dataset.v) : c.splice(c.indexOf(a.dataset.v), 1); a.parentElement.classList.toggle('on', a.checked); refreshSum(); },
  'ed-act': a => { const k = a.dataset.v; if (a.checked) ED.acts[k] = k === 'shots' ? 5 : k === 'rec' ? 2 : k === 'push_users' ? [] : k === 'em_to' ? '' : 1; else delete ED.acts[k]; reActs(); },
  'ed-person': a => { if (!a.value) return; ED.acts.push_users.push(a.value); reActs(); },
  'ed-unperson': a => { ED.acts.push_users = ED.acts.push_users.filter(x => x !== a.dataset.v); reActs(); },
  'ed-del': () => modal({ title: 'Delete this rule?', body: `<p>${esc(ED.name)} stops on every PC within 1 minute. Alerts it already raised stay.</p>`, danger: 1, okLabel: 'Delete', ok: () => { D.rules = D.rules.filter(r => r.id !== ED.id); audit('Rule deleted', ED.name); commit(); ED = null; setTimeout(() => { location.hash = 'mon-rules'; toast('Rule deleted'); }, 0); } }),
  'ed-save': () => { const errs = [], left = 'em_to' in ED.acts ? emLeft(document.querySelector('.racts')) : ''; if (left) errs.push(`"${left}" is not a person or a full email address (block 5).`);
    if (!ED.name.trim()) errs.push('Give the rule a name.'); if (!ED.type) errs.push('Pick a type (block 1).');
    if (ED.type && ['web', 'word'].includes(ED.type) && !(ED.trig.what || '').trim()) errs.push('Fill in what triggers it (block 2).');
    if (ED.type === 'usb' && !(ED.trig.kinds || []).length) errs.push('Tick at least one device kind (block 2).');
    if (!ED.scope.inc.length) errs.push('Add who it applies to (block 3).');
    if (ED.valid.mode === 'until' && !ED.valid.until) errs.push('Pick the last day (block 4).'); if (ED.valid.mode === 'while' && !ED.valid.conds.length) errs.push('Tick at least one condition (block 4).');
    if (!Object.keys(ED.acts).length) errs.push('Tick at least one action (block 5).'); if (ED.acts.push_users && !ED.acts.push_users.length) errs.push('Pick at least one user, or untick "Push notification to chosen users" (block 5).');
    if ('em_to' in ED.acts) { const bad = String(ED.acts.em_to || '').split(',').map(s => s.trim()).filter(Boolean); if (!bad.length) errs.push('Add at least one person or email address, or untick "Email to people or addresses you choose" (block 5).'); else if (bad.some(s => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s))) errs.push('One of the typed email addresses is not valid (block 5).'); }
    if (ED.type === 'tamper' && !(ED.trig.kinds || []).length) errs.push('Tick at least one thing to watch for (block 2).');
    if (ED.type === 'clip' && !ED.trig.what) errs.push('Type the word or number to watch for (block 2).');
    if (errs.length) { modal({ title: "Can't save yet", body: `<ul class="small" style="margin:0;padding-left:18px">${errs.map(e => `<li>${esc(e)}</li>`).join('')}</ul>`, foot: btn('OK', 'close', { cls: 'pri' }) }); return; }
    const out = JSON.parse(JSON.stringify(ED)); delete out._for; const isNew = !out.id;
    if (isNew) { out.id = 'RL-' + String(10 + D.rules.length).padStart(2, '0'); D.rules.unshift(out); } else D.rules[D.rules.findIndex(r => r.id === out.id)] = out;
    audit(isNew ? 'Rule created' : 'Rule changed', out.name); window.tplSyncRule && tplSyncRule(out); commit(); ED = null; const off = scopeResolve(out.scope, 1).pcs.filter(pc => pc.status === 'offline').length;
    location.hash = 'mon-rules'; setTimeout(() => toast(off ? `Rule saved, but ${off} PC${off > 1 ? 's are' : ' is'} offline and will get it when ${off > 1 ? 'they reconnect' : 'it reconnects'}.` : 'Rule saved · active on PCs within 1 minute'), 50); }
});
}
