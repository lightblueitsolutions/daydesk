/* DayDesk prototype · core: state, permissions, helpers, shell, router, overlays. */
{
/* ---------- tiny helpers ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (n, s) => icon(n, s || 16);
const hm = m => { if (m == null || isNaN(m)) return '—'; m = Math.round(m); const h = Math.floor(m / 60), r = m % 60; return h ? `${h}h ${String(r).padStart(2, '0')}m` : `${r}m`; };
const clock = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;
const hms = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(v => String(v).padStart(2, '0')).join(':'); };
const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const seeded = s => { let a = hash(s); return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
Object.assign(window, { esc, ic, hm, clock, hms, inr, seeded });

/* ---------- persisted state ---------- */
const LS = 'daydesk-proto-v1', LSDB = 'daydesk-proto-db-v1';
const DBKEYS = ['people', 'pcs', 'tasks', 'projects', 'alerts', 'disputes', 'rules', 'alertRules', 'recon', 'untagged', 'timesheets', 'roles', 'teams', 'locs', 'retention', 'audit', 'seatReq', 'uninstall', 'templates', 'clients', 'rates', 'schedules', 'customers', 'banners', 'profiles', 'captures', 'recordings', 'org', 'rollout', 'channels', 'msgTpl', 'sends'];
const fresh = () => ({ user: '40128301', theme: null, accent: null, screen: 'normal', timers: null, open: {}, sens: { admin: { shots: 1, live: 1, recordings: 1, screentext: 1, uninstall_approve: 1, export_media: 0, retention: 0 }, manager: { shots: 1 }, branchmgr: { shots: 1, live: 1 } },
  terms: { Location: '', Area: '', Team: '', Project: '', Task: '' }, cfg: { chain: 'whole', idleMin: 5, idlePause: 1, safety: 10, privLimit: 60, longLimit: 10, shortLimit: 2, clipboard: 0, location: 0, sound: 0, discardIdle: 0, rounding: 'Off', support: 0, supportUntil: '', recon: 1, eod: 1, selfReport: 1, browserNotes: 1, wrongPw: 1, mcp: { sa: 1, admin: 1, manager: 1, branchmgr: 1, employee: 0, viewonly: 0 } },
  silenced: {}, checklist: { locations: 1, areas: 1, teams: 1, users: 1, profile: 0, program: 1 }, notesRead: 0, signedIn: 1 });
let S; try { S = JSON.parse(localStorage.getItem(LS)) || fresh(); } catch (e) { S = fresh(); }
S = Object.assign(fresh(), S);
try { const db = JSON.parse(localStorage.getItem(LSDB)); if (db && db.v === 2) DBKEYS.forEach(k => { if (db[k]) D[k] = db[k]; }); } catch (e) { }
const T0 = Date.now();
if (!S.timers) { S.timers = {}; Object.entries(D.timers).forEach(([u, t]) => S.timers[u] = { task: t.task, at: T0 + t.start * 1000, acc: t.paused ? -t.start * 1000 : 0, paused: !!t.paused }); }
const save = () => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) { } };
const commit = () => { save(); try { const o = { v: 2 }; DBKEYS.forEach(k => o[k] = D[k]); localStorage.setItem(LSDB, JSON.stringify(o)); } catch (e) { } };
const resetDemo = () => { try { localStorage.removeItem(LS); localStorage.removeItem(LSDB); } catch (e) { } location.hash = ''; location.reload(); };
Object.assign(window, { S, save, commit, resetDemo });
const U = window.U = {}; // per-session view choices (tabs, filters)

/* ---------- lookups ---------- */
const person = id => D.people.find(p => p.id === id);
const pcById = id => D.pcs.find(p => p.id === id);
const loc = id => D.locs.find(l => l.id === id);
const area = id => { for (const l of D.locs) { const a = l.areas.find(a => a.id === id); if (a) return Object.assign({ loc: l.id }, a); } return null; };
const role = id => D.roles.find(r => r.id === id);
const team = id => D.teams.find(t => t.id === id);
const task = id => D.tasks.find(t => t.id.toLowerCase() === String(id).toLowerCase());
const proj = id => D.projects.find(p => p.id.toLowerCase() === String(id).toLowerCase());
const term = w => (S.terms[w] || w);
const terms = w => { const t = term(w); return /y$/.test(t) ? t.slice(0, -1) + 'ies' : t + 's'; };
const pcsOf = pid => D.pcs.filter(pc => pc.seat === 'ok' && (pc.person === pid || pc.accounts.some(a => a.person === pid)));
if (typeof S !== 'undefined' && S.user === 'PA') S.user = '40128301';
const me = () => S.user === 'PA' ? null : person(S.user);
const myRole = () => S.user === 'PA' ? { id: 'pa', name: 'Product Admin', base: 'pa' } : role(me().role);
const nm = id => (person(id) || {}).name || '—';
const chOn = c => !!(D.channels || {})[c];
const mgrOf = p => p && p.reportsTo ? person(p.reportsTo) : null;
const dn = p => p ? ((p.pref || p.name.split(' ')[0]) + (p.empId ? ' · ' + p.empId : '')) : ''; // §7.4 display name
const placeOf = pc => `${loc(pc.loc).name} › ${area(pc.area).name}`;
Object.assign(window, { person, pcById, loc, area, role, team, task, proj, term, terms, pcsOf, me, myRole, nm, dn, placeOf, chOn, mgrOf });

/* ---------- permissions (PRD §3.2) ---------- */
const SENS = { shots: 'Screenshots, day replay, timeline', live: 'Live view, on-demand screenshot, record button', recordings: 'Recordings', screentext: 'Screen text (OCR), printed-page images, scans, clipboard log', export_media: 'Export screenshots, recordings and other media', retention: 'Retention per data type', uninstall_approve: 'Approve an uninstall (email code)' };
const SENS_FOR = { admin: Object.keys(SENS), manager: ['shots', 'live', 'recordings', 'screentext', 'export_media'] };
const BASE = {
  sa: { mon: 1, alerts: 'A', recon: 'E', reconSwitch: 1, pcs: 'E', rules: 'E', capture: 'E', work: 'all', templates: 'E', tsApprove: 1, billing: 'E', budgets: 'all', masters: 'E', roles: 1, subs: 1, handover: 1, audit: 1, reports: 1, exportAll: 1, support: 1, installer: 1 },
  admin: { mon: 1, alerts: 'A', recon: 'E', reconSwitch: 1, pcs: 'E', rules: 'E', capture: 'E', work: 'all', templates: 'E', tsApprove: 1, billing: 'E', budgets: 'all', masters: 'E', roles: 1, audit: 1, reports: 1, installer: 1 },
  manager: { mon: 1, alerts: 'A', recon: 'E', pcs: 'V', rules: 'V', capture: 'V', work: 'team', templates: 'CE', tsApprove: 1, budgets: 'team', masters: 'V', reports: 1 },
  employee: { work: 'own', templates: 'V' },
  viewonly: { mon: 1, alerts: 'V', recon: 'V', pcs: 'V', rules: 'V', work: 'view', templates: 'V', billing: 'V', budgets: 'all', masters: 'V', reports: 1 }
};
const can = (k, r) => {
  r = r || myRole(); if (r.base === 'pa') return 0;
  if (SENS[k]) { if (r.base === 'sa') return 1; return (SENS_FOR[r.base] || []).includes(k) && S.sens[r.id] && S.sens[r.id][k] ? 1 : 0; }
  return BASE[r.base][k] || 0;
};
const isEmp = () => myRole().base === 'employee';
const interactive = () => me() && me().mode === 'Interactive' && me().mon;
/* An employee whose Work screens carry no monitoring content: Background mode, or not monitored at all. */
const quiet = () => !!me() && isEmp() && !interactive();
Object.assign(window, { SENS, SENS_FOR, BASE, can, isEmp, interactive, quiet });

/* Who the signed-in person can see: teams (whole chain by default) OR viewing scope (A9). */
const visible = (u = me()) => {
  if (!u) return [];
  const b = role(u.role).base, all = D.people.filter(p => p.active);
  if (b === 'sa' || b === 'admin') return all;
  if (b === 'employee') return [u];
  const ids = new Set([u.id]);
  const walk = mgr => D.teams.filter(t => t.mgr === mgr).forEach(t => all.filter(p => p.teams.includes(t.id)).forEach(p => { if (!ids.has(p.id)) { ids.add(p.id); if (S.cfg.chain === 'whole') walk(p.id); } }));
  walk(u.id);
  all.forEach(p => { if (u.scope.locs.includes(p.loc) || u.scope.areas.includes(p.area) || u.scope.extra.includes(p.id)) ids.add(p.id); });
  u.scope.excluded.forEach(x => { const p = person(x); if (p && p.loc === u.loc) ids.delete(x); });
  return all.filter(p => ids.has(p.id));
};
const visibleRaw = visible;
const monVisible = () => visible().filter(p => p.mon && (!S.locSel || p.loc === S.locSel));
const pcVisible0 = () => {
  const u = me(); if (!u) return D.pcs; const b = role(u.role).base;
  if (b === 'sa' || b === 'admin') return D.pcs;
  const ppl = new Set(visible().map(p => p.id));
  return D.pcs.filter(pc => u.scope.locs.includes(pc.loc) || u.scope.areas.includes(pc.area) || (pc.person && ppl.has(pc.person)) || pc.accounts.some(a => ppl.has(a.person)));
};
const myLocs = () => { const ids = new Set([...visibleRaw().map(p => p.loc), ...pcVisible0().map(pc => pc.loc)]); return D.locs.filter(l => ids.has(l.id)); };
window.myLocs = myLocs;
const pcVisible = () => pcVisible0().filter(pc => !S.locSel || pc.loc === S.locSel);
Object.assign(window, { visible, monVisible, pcVisible });

/* ---------- activity model (deterministic) ---------- */
const MIXK = D.kind;
const classify = (p, app) => {
  for (const pr of D.profiles) { if (pr.id !== 'company' && p && p.teams.includes(pr.id) && pr.over[app]) return pr.over[app]; }
  if (D.apps[app]) return D.apps[app].g; return D.sites[app] || 'n';
};
const MIXES = {
  sales: [['Microsoft Outlook', 18, 'Inbox · Enquiry from Gulf Harbour Foods'], ['Microsoft Excel', 20, 'Price list Jan 2027.xlsx'], ['mail.demoexports.example', 8, 'Webmail'], ['web.whatsapp.com', 10, 'WhatsApp'], ['Microsoft Word', 10, 'Proforma invoice PI-2291.docx'], ['linkedin.com', 5, 'LinkedIn'], ['Microsoft Teams', 6, 'Call · Rotterdam buyer'], ['youtube.com', 3, 'YouTube'], ['cricscore.example', 2, 'Live score']],
  purchase: [['Microsoft Excel', 25, 'Supplier comparison Dec.xlsx'], ['Tally Prime', 18, 'Purchase vouchers'], ['tradeindia.example', 9, 'Supplier search'], ['Microsoft Outlook', 14, 'PO-4471 confirmation'], ['web.whatsapp.com', 8, 'WhatsApp'], ['shopping.example', 2, 'Shopping']],
  accounts: [['Tally Prime', 30, 'Day book'], ['Microsoft Excel', 22, 'GSTR-1 working Dec.xlsx'], ['gst.gov.in', 10, 'GST portal'], ['incometax.gov.in', 4, 'Income tax portal'], ['Microsoft Outlook', 8, 'Bank statement'], ['Google Chrome', 4, 'Bank portal'], ['youtube.com', 2, 'YouTube']],
  docs: [['icegate.gov.in', 22, 'ICEGATE · Shipping bill'], ['dgft.gov.in', 10, 'DGFT · e-BRC'], ['Microsoft Word', 14, 'Packing list PL-0912.docx'], ['Adobe Acrobat', 12, 'Bill of lading draft.pdf'], ['Microsoft Excel', 12, 'Container plan.xlsx'], ['Microsoft Outlook', 8, 'CHA update'], ['instagram.com', 2, 'Instagram']],
  ware: [['Microsoft Excel', 26, 'Stock register.xlsx'], ['Tally Prime', 12, 'Stock journal'], ['File Explorer', 6, 'Dispatch photos'], ['web.whatsapp.com', 10, 'WhatsApp'], ['movies.example', 3, 'Movies']],
  creative: [['Adobe Photoshop', 24, 'Catalogue cover v3.psd'], ['Adobe Illustrator', 16, 'Booth banner.ai'], ['canva.com', 10, 'Canva · Social post'], ['youtube.com', 10, 'YouTube · Product reel reference'], ['instagram.com', 6, 'Instagram · Brand page'], ['Microsoft Outlook', 6, 'Printer quote']],
  front: [['Microsoft Outlook', 16, 'Visitor log'], ['Microsoft Excel', 14, 'Courier register.xlsx'], ['web.whatsapp.com', 14, 'WhatsApp'], ['Google Chrome', 10, 'Courier tracking'], ['youtube.com', 4, 'YouTube']],
  mgmt: [['Microsoft Outlook', 22, 'Inbox'], ['Microsoft Excel', 18, 'MIS Dec.xlsx'], ['Microsoft Teams', 14, 'Weekly review'], ['docs.google.com', 8, 'Docs'], ['linkedin.com', 4, 'LinkedIn']]
};
const NOW_MIN = 11 * 60 + 40;
const actCache = {};
const act = (pid, dk) => {
  const key = pid + dk; if (key in actCache) return actCache[key];
  const p = person(pid), day = D.days.find(d => d.k === dk);
  const pcs = p ? pcsOf(pid) : [];
  let res = null;
  if (p && p.mon && day.work && pcs.length) {
    const off = pcs.every(pc => pc.offlineDays) && ['d20', 'd21', 'd22'].includes(dk);
    const notwork = pcs.every(pc => pc.status === 'notwork') && dk === 'd22';
    if (!off && !notwork) {
      const r = seeded(key), tr = D.traits[pid];
      let start = tr.start + (tr.late && r() < .45 ? 18 + r() * 28 : r() * 14 - 7);
      let end = day.work < 1 ? start + 270 : tr.stay + r() * 30 - 15;
      if (day.today) end = Math.min(end, NOW_MIN);
      start = Math.round(start); end = Math.round(end);
      const segs = []; const lunch = tr.start > 12 * 60 ? 18 * 60 : 13 * 60;
      for (let t = start; t < end; t += 10) {
        let ty; const x = r();
        if (t >= lunch && t < lunch + 40 + (pid === '40128708' && dk === 'd21' ? 22 : 0)) ty = 'b';
        else if (x < .1) ty = 'i';
        else if (x < .12 && p.mode === 'Interactive' && p.privateOk) ty = 'x';
        else if (x < .12 + (1 - tr.focus) * .28) ty = 'u';
        else if (x < .12 + (1 - tr.focus) * .9) ty = 'n';
        else ty = 'p';
        segs.push({ t, ty, pc: pcs[segs.length % 7 === 3 && pcs.length > 1 ? 1 : 0].id });
      }
      const c = k => segs.filter(s => s.ty === k).length * 10;
      const mix = MIXES[MIXK(p)];
      const tot = mix.reduce((s, m) => s + m[1], 0), activeMin = c('p') + c('n') + c('u');
      const apps = mix.map(([n, w, title]) => ({ n, title, m: Math.round(activeMin * w / tot * (0.7 + r() * .6)), g: classify(p, n), site: n.includes('.') })).sort((a, b) => b.m - a.m);
      res = { start, end, worked: activeMin, idle: c('i') + c('b'), brk: c('b'), prod: c('p'), neu: c('n'), unprod: c('u'), priv: c('x'), segs, apps,
        wpm: Math.round(tr.wpm * (0.85 + r() * .3)), cpm: Math.round(tr.cpm * (0.8 + r() * .4)), mouse: Math.round(activeMin * (0.55 + r() * .25)), keys: Math.round(activeMin * tr.wpm * 3.1), clicks: Math.round(activeMin * tr.cpm), late: start > 9 * 60 + 45 && tr.start < 12 * 60, pcs };
      res.pct = res.worked ? Math.round(res.prod / res.worked * 100) : 0;
    }
  }
  return actCache[key] = res;
};
const actPC = (pcid, dk) => { // Shared PC: credited to the PC (F089)
  const key = pcid + dk; if (key in actCache) return actCache[key];
  const pc = pcById(pcid), day = D.days.find(d => d.k === dk); let res = null;
  if (pc && pc.seat === 'ok' && day.work && pc.use === 'Shared') {
    const r = seeded(key); const start = 9 * 60 + Math.round(r() * 20), end = day.today ? NOW_MIN : 18 * 60 + Math.round(r() * 40); const segs = [];
    for (let t = start; t < end; t += 10) { const x = r(); segs.push({ t, ty: x < .25 ? 'i' : x < .6 ? 'n' : x < .66 ? 'u' : 'p', pc: pcid }); }
    const c = k => segs.filter(s => s.ty === k).length * 10, mix = MIXES[pc.loc === 'wh' ? 'ware' : 'front'], activeMin = c('p') + c('n') + c('u');
    res = { start, end, worked: activeMin, idle: c('i'), prod: c('p'), neu: c('n'), unprod: c('u'), priv: 0, segs, apps: mix.map(([n, w, title]) => ({ n, title, m: Math.round(activeMin * w / 70), g: classify(null, n), site: n.includes('.') })), wpm: 28, cpm: 9, mouse: Math.round(activeMin * .5) };
    res.pct = activeMin ? Math.round(res.prod / activeMin * 100) : 0;
  }
  return actCache[key] = res;
};
const weekOf = pid => D.days.filter(d => !d.today).map(d => act(pid, d.k));
Object.assign(window, { act, actPC, classify, weekOf, NOW_MIN });

/* ---------- status marks, badges, small parts ---------- */
const mk = k => `<i class="mk ${k}" aria-hidden="true"></i>`;
const badge = (k, t) => `<span class="badge ${k}">${['success', 'warning', 'danger', 'offline'].includes(k) ? mk(k) : ''}${esc(t)}</span>`;
const pcState = pc => ({ online: ['success', 'Online'], idle: ['warning', 'Idle'], offline: ['offline', pc.offlineDays ? `Offline ${pc.offlineDays} days` : 'Offline'], waiting: ['warning', 'Waiting for seat'], notwork: ['offline', 'Not in work account'] })[pc.status] || ['offline', pc.status];
const pcBadge = pc => { const [k, t] = pcState(pc); return badge(k, t); };
const pState = p => { // live state of a person right now
  const a = act(p.id, 'd22'); const pcs = pcsOf(p.id);
  if (!p.mon) return ['offline', 'Not monitored'];
  if (!pcs.length) return ['offline', 'No PC'];
  if (pcs.every(pc => pc.status === 'offline')) return ['offline', 'Offline'];
  if (pcs.every(pc => pc.status === 'notwork')) return ['offline', 'Not in work account'];
  if (!a) return ['offline', 'Not started'];
  const last = a.segs[a.segs.length - 1];
  if (last && (last.ty === 'i' || last.ty === 'b')) return ['warning', 'Idle'];
  if (last && last.ty === 'x') return ['offline', 'Private time'];
  if (pcs.some(pc => pc.status === 'idle')) return ['warning', 'Idle'];
  return ['success', 'Working'];
};
const initials = n => n.split(' ').map(w => w[0]).slice(0, 2).join('');
const av = (p, cls = '', state) => `<span class="av ${cls}">${esc(initials(p.name || p))}${state ? mk(state) : ''}</span>`;
const who = (p, sub, state) => p ? `<span class="who">${av(p, '', state)}<span><b>${esc(p.name)}</b>${sub !== false ? `<small>${esc(sub ?? p.title)}</small>` : ''}</span></span>` : '<span class="subtle">—</span>';
const tag = (t, cls = '') => `<span class="tag ${cls}">${esc(t)}</span>`;
const s3 = () => ''; const s3old = (t = 'Depends on Stage 3') => `<span class="tag s3" title="Shown as planned; Stage 3 (Technical Feasibility &amp; POC) decides if it is built">${ic('warning', 12)} ${esc(t)}</span>`;
const modeTag = p => p.mon ? `<span class="tag ${p.mode === 'Interactive' ? 'accent' : ''}" title="Monitoring mode">${p.mode}${p.modeOver ? ' · own' : ''}</span>` : tag('Not monitored');
const pageHead = ({ title, desc, over, back, actions = '' }) => `<div class="page-head"><div class="sp">${back ? `<a class="back" href="#${back[0]}">${ic('chevron-left', 14)} ${esc(back[1])}</a>` : ''}${over ? `<div class="overline">${over}</div>` : ''}<h1 class="title">${title}</h1>${desc ? `<p class="muted">${desc}</p>` : ''}</div><div class="row">${actions}</div></div>`;
const panel = (title, body, { act = '', flush = false, cls = '', id = '' } = {}) => `<section class="card ${cls}" ${id ? `id="${id}"` : ''}><div class="ch"><h2 class="card-title">${title}</h2>${act}</div><div class="cb ${flush ? 'flush' : ''}">${body}</div></section>`;
const kpis = list => `<div class="kpis" style="grid-template-columns:repeat(${Math.min(list.length, 4)},minmax(0,1fr))">${list.map(k => `<div class="kpi"><div class="label">${k.mk ? mk(k.mk) : k.ic ? ic(k.ic, 14) : ''}${k.l}</div><div class="metric">${k.v}</div><div class="small">${k.n || ''}</div></div>`).join('')}</div>`;
const table = (cols, rows, { href, empty = 'Nothing to show.', cls = '' } = {}) => rows.length ? `<div class="scroll"><table class="t ${cls}"><thead><tr>${cols.map(c => `<th class="${c.r ? 'r' : ''}">${c.h ?? c}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr ${href && href[i] ? `data-go="${href[i]}"` : ''}>${r.map((v, j) => `<td data-l="${esc(String(cols[j].h ?? cols[j]).replace(/<[^>]*>/g, '').trim())}" class="${cols[j].r ? 'r num' : ''} ${cols[j].w ? 'wrap' : ''}">${v ?? '—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : `<div class="empty">${empty}</div>`;
const btn = (label, a, { cls = '', icn = '', data = '', title = '' } = {}) => `<button type="button" class="btn ${cls}" ${a ? (a.startsWith('#') ? `data-go="${a.slice(1)}"` : `data-act="${a}"`) : ''} ${data} ${title ? `title="${esc(title)}" aria-label="${esc(title)}"` : ''}>${icn ? ic(icn) : ''}${label ? `<span>${label}</span>` : ''}</button>`;
const seg = (key, opts, def) => { const v = U[key] ?? def; return `<div class="seg" role="group">${opts.map(o => { const [val, lab] = Array.isArray(o) ? o : [o, o]; return `<button type="button" class="${val === v ? 'on' : ''}" data-act="ui" data-k="${key}" data-v="${esc(val)}">${lab}</button>`; }).join('')}</div>`; };
const tabs = (key, opts, def) => { const v = U[key] ?? def; return `<div class="tabs" role="tablist">${opts.map(o => { const [val, lab, cnt] = Array.isArray(o) ? o : [o, o]; return `<button type="button" role="tab" aria-selected="${val === v}" class="${val === v ? 'on' : ''}" data-act="ui" data-k="${key}" data-v="${esc(val)}">${lab}${cnt != null ? `<span class="cnt">${cnt}</span>` : ''}</button>`; }).join('')}</div>`; };
const chips = (key, opts, def) => { const v = U[key] ?? def; return `<div class="row">${opts.map(o => { const [val, lab] = Array.isArray(o) ? o : [o, o]; return `<button type="button" class="chip ${val === v ? 'on' : ''}" data-act="ui" data-k="${key}" data-v="${esc(val)}">${lab}</button>`; }).join('')}</div>`; };
const ui = (k, d) => U[k] ?? d;
const sw = (on, a, data = '', label = '') => `<label class="sw" ${label ? `title="${esc(label)}"` : ''}><input type="checkbox" ${on ? 'checked' : ''} data-act="${a}" ${data} aria-label="${esc(label || 'Switch')}"><i></i></label>`;
const setrow = (t, d, ctl) => `<div class="setrow"><div class="tx"><b>${t}</b><span>${d}</span></div>${ctl}</div>`;
const locked = (right, extra = '') => `<div class="card"><div class="empty">${ic('lock', 20)}<p style="margin:8px 0 4px"><b>Your role doesn't have this right</b></p><p class="small">${esc(right)} is a sensitive right. It starts off for every role except Super Admin. A Super Admin can switch it on for a role in Role Master.</p>${extra}<div style="margin-top:12px">${btn('Open Role Master', '#set-roles', { cls: 'sm' })}</div></div></div>`;
const sbar = (segs, start, end, { lg = 0, pins = [], now } = {}) => {
  const span = end - start || 1; const map = { p: 'ok', n: 'neu', u: 'neg', i: 'warn', b: 'warn', x: 'alt', g: 'gap' };
  return `<div class="sbar ${lg ? 'lg' : ''}">${segs.map(s => `<span class="${map[s.ty]}" style="width:${(10 / span * 100).toFixed(3)}%;margin-left:0" title="${clock(s.t)} ${({ p: 'Productive', n: 'Neutral', u: 'Unproductive', i: 'Idle', b: 'Break', x: 'Private time', g: 'Not captured' })[s.ty]}"></span>`).join('')}${pins.map(p => `<i class="pin" style="left:${((p - start) / span * 100).toFixed(2)}%"></i>`).join('')}${now ? `<i class="now" style="left:${((now - start) / span * 100).toFixed(2)}%"></i>` : ''}</div>`;
};
const dayBar = (a, opt = {}) => { // full-day bar 07:00–24:00 with gaps
  const S0 = 7 * 60, E0 = 23 * 60; const segs = [];
  if (!a) return `<div class="sbar ${opt.lg ? 'lg' : ''}"><span class="gap" style="width:100%"></span></div>`;
  for (let t = S0; t < E0; t += 10) { const s = a.segs.find(x => x.t <= t && x.t + 10 > t); segs.push({ t, ty: s ? s.ty : 'g' }); }
  return sbar(segs, S0, E0, opt);
};
const legend = (items = [['ok', 'Productive'], ['neu', 'Neutral'], ['neg', 'Unproductive'], ['warn', 'Idle or break'], ['alt', 'Private time'], ['gap', 'Not captured']]) => `<div class="legend">${items.map(([c, t]) => `<span><i class="lg-${c}"></i>${t}</span>`).join('')}</div>`;
const axis = (labels) => `<div class="axis">${labels.map(l => `<span>${l}</span>`).join('')}</div>`;
const shot = (title, app, { t = '', blur = 0, cls = '', locked: lk = 0, note = '' } = {}) => {
  const k = hash(title + app) % 4;
  return `<div class="shot ${cls} ${blur ? 'blur' : ''}" data-k="${k}"><div class="sh-bar"><i></i><i></i><i></i><span>${esc(app)} — ${esc(title)}</span></div><div class="sh-body">${lk ? `<div class="sh-msg">${esc(note || 'No screenshot')}</div>` : `<div class="sh-side"></div><div class="sh-main"><b></b><s></s><s></s><s class="w6"></s><s></s><s class="w4"></s></div>`}</div>${t ? `<span class="sh-t">${esc(t)}</span>` : ''}</div>`;
};
Object.assign(window, { mk, badge, pcBadge, pcState, pState, av, who, tag, s3, modeTag, pageHead, panel, kpis, table, btn, seg, tabs, chips, ui, sw, setrow, locked, sbar, dayBar, legend, axis, shot, initials });

/* ---------- toast, modal, drawer ---------- */
const toast = m => { const t = document.getElementById('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 2400); };
let MODAL = null;
const modal = ({ title, sub = '', body, foot, size = 'sm', ok, okLabel = 'Save', danger = 0, onOpen }) => {
  MODAL = { ok };
  const ov = document.getElementById('ov');
  ov.innerHTML = `<div class="box ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="bh"><b>${title}</b>${sub ? `<span class="muted small">${sub}</span>` : ''}<span class="sp"></span><button type="button" class="btn ghost sm icon" data-act="close" aria-label="Close" style="color:var(--shell-muted)">${ic('close')}</button></div><form class="bb" id="mform" novalidate>${body}</form><div class="bf">${foot ?? `<button type="button" class="btn" data-act="close">Cancel</button>${ok ? `<button type="button" class="btn ${danger ? 'danger' : 'pri'}" data-act="m-ok">${okLabel}</button>` : ''}`}</div></div>`;
  ov.classList.add('on'); setTimeout(() => { const f = ov.querySelector('input:not([type=hidden]),select,textarea,button.pri'); f && f.focus(); onOpen && onOpen(ov); }, 30);
};
const closeAll = () => { document.getElementById('ov').classList.remove('on'); document.getElementById('drawer').classList.remove('on'); MODAL = null; window.LIVE && LIVE.stop && LIVE.stop(); };
const drawer = (title, body, sub = '') => { const d = document.getElementById('drawer'); d.innerHTML = `<div class="dh"><b>${title}</b>${sub ? `<span class="small" style="color:var(--shell-muted)">${sub}</span>` : ''}<span class="sp"></span><button type="button" class="btn ghost sm icon" data-act="close" aria-label="Close" style="color:var(--shell-muted)">${ic('close')}</button></div><div class="db">${body}</div>`; d.classList.add('on'); };
const fval = n => { const f = document.getElementById('mform'); const e = f && f.elements[n]; return e ? (e.type === 'checkbox' ? e.checked : e.value.trim()) : ''; };
const ferr = (n, msg) => { const f = document.getElementById('mform'); const e = f && f.elements[n]; if (e) { e.setAttribute('aria-invalid', 'true'); const h = e.parentElement.querySelector('.hint'); if (h) { h.textContent = msg; h.style.color = 'var(--danger)'; } e.focus(); } return false; };
const fld = (label, inner, hint = '') => `<div class="fld"><label>${label}</label>${inner}<span class="hint">${hint}</span></div>`;
/* Email box (owner 22 Dec): every letter typed searches the company's users by name, username, email, employee ID or designation;
   an address that isn't a user can be typed in full. The value is kept as a comma-separated list. */
const EM_OK = s => /^[^@\s,]+@[^@\s,]+\.[^@\s,]+$/.test(s);
const emList = v => String(v === 1 ? '' : v || '').split(',').map(s => s.trim()).filter(Boolean);
const emUser = e => D.people.find(p => p.active && p.email && p.email.toLowerCase() === e.toLowerCase());
const emChips = l => l.map(e => { const p = emUser(e); return `<span class="sc-chip inc" title="${esc(e)}">${ic(p ? 'user' : 'mail', 12)}<span>${p ? esc(p.name) : esc(e)}</span>${p ? '' : '<small class="subtle">outside address</small>'}<button type="button" data-em-del="${esc(e)}" aria-label="Remove ${esc(p ? p.name : e)}">${ic('close', 12)}</button></span>`; }).join('');
const emailPick = (name, val = '', edt = '') => `<div class="empick" data-em><div class="emchips">${emChips(emList(val))}</div><input type="hidden" name="${name}" ${edt ? `data-edt="${edt}"` : ''} value="${esc(emList(val).join(', '))}"><input class="inp" data-em-q type="text" inputmode="email" autocomplete="off" role="combobox" aria-expanded="false" aria-label="Search people or type an email address" placeholder="Search people, or type an email address"><div class="emlist" role="listbox" hidden></div>${name === 'to' ? '<p class="small emwarn" hidden>This report will leave your company.</p>' : ''}<span class="hint"></span></div>`;
const emSearch = (q, have) => { const w = q.toLowerCase().split(/\s+/).filter(Boolean); if (!w.length) return [];
  return D.people.filter(p => p.active && p.email && !have.includes(p.email.toLowerCase()) && w.every(x => [p.name, p.pref, p.u, x.includes('@') ? p.email : p.email.split('@')[0], p.empId, p.title].join(' ').toLowerCase().includes(x)))
    .sort((a, b) => (b.name.toLowerCase().startsWith(w[0]) - a.name.toLowerCase().startsWith(w[0])) || a.name.localeCompare(b.name)); };
const hl = (t, q) => { const w = q.trim().split(/\s+/).filter(Boolean).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')); return w.length ? String(t).split(new RegExp('(' + w.join('|') + ')', 'ig')).map((s, i) => i % 2 ? `<mark>${esc(s)}</mark>` : esc(s)).join('') : esc(t); };
const emHid = box => box.querySelector('input[type=hidden]');
const emDraw = box => { const q = box.querySelector('[data-em-q]'), out = box.querySelector('.emlist'), v = q.value.trim(), have = emList(emHid(box).value).map(s => s.toLowerCase()); const all = emSearch(v, have), r = all.slice(0, 8);
  const own = EM_OK(v) && !have.includes(v.toLowerCase()) && !emUser(v);
  const rows = r.map(p => `<button type="button" role="option" class="emopt" data-em-add="${esc(p.email)}">${av(p)}<span class="bd"><b>${hl(p.name, v)}</b><small>${hl(p.email, v)} · ${hl(p.title, v)}</small></span></button>`).concat(own ? [`<button type="button" role="option" class="emopt" data-em-add="${esc(v)}">${ic('mail', 16)}<span class="bd"><b>Use ${esc(v)}</b><small>Not one of your users</small></span></button>`] : []);
  out.innerHTML = !v ? '' : rows.length ? rows.join('') + (all.length > 8 ? `<p class="small muted emnote">${all.length - 8} more. Keep typing to narrow it.</p>` : '') : have.includes(v.toLowerCase()) ? '<p class="small muted emnote">Already added.</p>' : '<p class="small muted emnote">No user matches. Type the full email address to use it.</p>';
  out.hidden = !v; q.setAttribute('aria-expanded', String(!!v)); const f = out.querySelector('.emopt'); if (f) f.classList.add('on'); };
const emSet = (box, list) => { const h = emHid(box); h.value = list.join(', '); h.dispatchEvent(new Event('input', { bubbles: true })); box.querySelector('.emchips').innerHTML = emChips(list); const w = box.querySelector('.emwarn'); if (w) w.hidden = !list.some(e => !emUser(e)); };
const emMsg = (box, m) => { const h = box.querySelector('.hint'); h.textContent = m; h.style.color = m ? 'var(--danger)' : ''; };
const emAdd = (box, e) => { const l = emList(emHid(box).value); if (!l.some(x => x.toLowerCase() === e.toLowerCase())) l.push(e); emSet(box, l); const q = box.querySelector('[data-em-q]'); q.value = ''; emMsg(box, ''); emDraw(box); q.focus(); };
document.addEventListener('input', e => { if (e.target.matches('[data-em-q]')) { const box = e.target.closest('[data-em]'); emMsg(box, '');
  if (/[,;]/.test(e.target.value)) { const parts = e.target.value.split(/[,;]/).map(s => s.trim()).filter(Boolean), ok = parts.filter(EM_OK), bad = parts.filter(s => !EM_OK(s)); ok.forEach(s => emAdd(box, s)); e.target.value = bad.join(' '); if (bad.length) emMsg(box, 'Type a full email address, for example name@company.com.'); }
  emDraw(box); } });
document.addEventListener('click', e => { const add = e.target.closest('[data-em-add]'), del = e.target.closest('[data-em-del]');
  if (add) emAdd(add.closest('[data-em]'), add.dataset.emAdd);
  else if (del) { const box = del.closest('[data-em]'); emSet(box, emList(emHid(box).value).filter(x => x !== del.dataset.emDel)); }
  document.querySelectorAll('.emlist').forEach(l => { if (!l.closest('[data-em]').contains(e.target)) l.hidden = true; }); });
document.addEventListener('keydown', e => { if (!e.target.matches || !e.target.matches('[data-em-q]')) return; const box = e.target.closest('[data-em]'), out = box.querySelector('.emlist'), o = [...out.querySelectorAll('.emopt')], i = o.findIndex(x => x.classList.contains('on'));
  if (['ArrowDown', 'ArrowUp'].includes(e.key) && o.length) { e.preventDefault(); if (i >= 0) o[i].classList.remove('on'); const n = o[(i + (e.key === 'ArrowDown' ? 1 : -1) + o.length) % o.length]; n.classList.add('on'); n.scrollIntoView({ block: 'nearest' }); }
  else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (i >= 0 && !out.hidden) emAdd(box, o[i].dataset.emAdd); else if (e.target.value.trim()) emMsg(box, 'Pick a person, or type a full email address.'); }
  else if (e.key === 'Escape' && !out.hidden) { e.preventDefault(); e.stopPropagation(); out.hidden = true; }
  else if (e.key === 'Backspace' && !e.target.value) emSet(box, emList(emHid(box).value).slice(0, -1)); }, true);
/* Text left in the box when the form is saved: a full address counts, half a name is an error. */
const emLeft = root => { const q = [...(root || document).querySelectorAll('[data-em-q]')].find(x => x.value.trim()); if (!q) return ''; const v = q.value.trim(), box = q.closest('[data-em]'); if (EM_OK(v)) { emAdd(box, v); return ''; } emMsg(box, 'Pick a person, or type a full email address.'); return v; };
Object.assign(window, { emailPick, emLeft, emList, emUser });
const inp = (name, val = '', ph = '', type = 'text') => `<input class="inp" name="${name}" id="f-${name}" type="${type}" value="${esc(val)}" placeholder="${esc(ph)}">`;
const sel = (name, opts, val) => `<select class="inp" name="${name}" id="f-${name}">${opts.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${v === val ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}</select>`;
const audit = (what, detail) => { D.audit.unshift([stamp(), me() ? me().name : 'DayDesk support (Product Admin)', what, detail]); commit(); };
const stamp = () => { const m = NOW_MIN + Math.floor((Date.now() - T0) / 60000); return `22 Dec ${clock(m)}`; };
Object.assign(window, { toast, modal, closeAll, drawer, fval, ferr, fld, inp, sel, audit, stamp });

/* ---------- theme and accent (Console §4.1) ---------- */
const hx = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const toH = a => '#' + a.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => toH(hx(a).map((v, i) => v + (hx(b)[i] - v) * t));
const lum = h => { const [r, g, b] = hx(h).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
const setAccent = hex => {
  let st = document.getElementById('acc'); if (!st) { st = document.createElement('style'); st.id = 'acc'; document.head.appendChild(st); }
  if (!hex) { st.textContent = ''; return; }
  const dk = mix(hex, '#ffffff', lum(hex) < .05 ? .45 : .32), on = lum(hex) > .35 ? '#1D1B19' : '#FFFFFF';
  st.textContent = `:root,[data-theme="light"]{--accent:${hex};--accent-hover:${mix(hex, '#000000', .16)};--accent-wash:${mix(hex, '#ffffff', .9)};--on-accent:${on};--focus-ring:${hex}}[data-theme="dark"]{--accent:${dk};--accent-hover:${mix(dk, '#ffffff', .15)};--accent-wash:${mix(hex, '#121110', .72)};--on-accent:#1D1B19;--focus-ring:${dk}}`;
};
const applyTheme = () => { const t = S.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); document.documentElement.dataset.theme = t; };
const PRESETS = [['Copper', '#B04F27'], ['Graphite', '#45403A'], ['Harbour blue', '#1F5F8B'], ['Forest', '#2E6B4C'], ['Plum', '#6E3F6B'], ['Teal', '#16707A']];
Object.assign(window, { setAccent, applyTheme, PRESETS });
applyTheme(); setAccent(S.accent);

/* ---------- timers (one running task per person, G1) ---------- */
const tmr = uid => S.timers[uid];
const elapsed = t => t ? t.acc + (t.paused ? 0 : Date.now() - t.at) : 0;
const startTimer = (uid, tid) => {
  const cur = S.timers[uid];
  if (cur && cur.task !== tid) { const t = task(cur.task); if (t) t.logged += Math.round(elapsed(cur) / 60000); toast(`Stopped ${cur.task} and started ${tid}`); }
  else if (cur && cur.task === tid && cur.paused) { cur.at = Date.now(); cur.paused = false; save(); toast(`Resumed ${tid}`); return; }
  else toast(`Timer started on ${tid}`);
  S.timers[uid] = { task: tid, at: Date.now(), acc: 0, paused: false };
  const t = task(tid); if (t && t.status === 'To do') t.status = 'In progress';
  commit();
};
const pauseTimer = uid => { const t = S.timers[uid]; if (!t) return; if (t.paused) { t.at = Date.now(); t.paused = false; toast('Timer resumed'); } else { t.acc = elapsed(t); t.paused = true; toast('Timer paused. Worked time and productivity still follow monitoring.'); } save(); };
const stopTimer = uid => { const t = S.timers[uid]; if (!t) return; const k = task(t.task); const m = Math.round(elapsed(t) / 60000); if (k) k.logged += m; delete S.timers[uid]; commit(); toast(`Timer stopped · ${hm(m)} added to ${t.task}`); };
Object.assign(window, { tmr, elapsed, startTimer, pauseTimer, stopTimer });

/* ---------- routes ---------- */
const R = window.R = {};   // id → { area, title, f, ok?, empty?, error?, crumb? }
const AREAS = window.AREAS = {};
const route = (id, o) => R[id] = o;
const PREFIX = ['person-', 'pc-', 'loc-', 'area-', 'task-', 'project-', 'report-', 'customer-', 'team-', 'rule-', 'tpl-', 'profile-'];
const parse = () => {
  let h = decodeURIComponent(location.hash.slice(1));
  if (!h) return { id: home(), arg: null };
  if (R[h]) return { id: h, arg: null };
  for (const p of PREFIX) if (h.startsWith(p)) return { id: p.slice(0, -1), arg: h.slice(p.length) };
  return { id: 'notfound', arg: h };
};
const home = () => {
  if (!S.signedIn) return 'sign-in';
  if (S.user === 'PA') return 'pa-customers';
  if (can('mon')) return 'mon-home';
  if (me().work) return 'work-my';
  return 'me-day';
};
Object.assign(window, { route, parse, home });

/* ---------- shell ---------- */
const BRAND = `<svg width="28" height="28" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="15" fill="#F6F4F0"/><rect x="14" y="14" width="16" height="16" rx="3.5" fill="#24211E"/><rect x="14" y="34" width="16" height="16" rx="3.5" fill="#24211E"/><rect x="34" y="34" width="16" height="16" rx="3.5" fill="#24211E"/><path d="M34 30 V14 A16 16 0 0 1 50 30 Z" fill="#B04F27"/></svg>`;
window.BRAND = BRAND;
const railAreas = () => { // only the two modules sit in the rail; Reports, Organisation and Me live inside each module
  if (S.user === 'PA') return [['pa', 'Console', 'shield', 'pa-customers']];
  const u = me(), a = [];
  if (can('mon')) a.push(['mon', 'Monitor', 'screen', 'mon-home']);
  if (u.work) a.push(['work', 'Work', 'board', can('mon') ? 'work-home' : 'work-my']);
  return a;
};
const modArea = r => {
  const ra = railAreas().map(x => x[0]); let a = r.area;
  if (ra.includes(a)) { if (a === 'mon' || a === 'work') { S.mod = a; } return a; }
  return ra.includes(S.mod) ? S.mod : (ra[0] || 'pa');
};
const nItem = (r, label, icn, count, extra = '') => ({ r, label, icn, count, extra });
const treeFor = area => (AREAS[area] ? AREAS[area]() : { title: area, sub: '', sections: [] });
const renderTree = (area, cur) => {
  const t = treeFor(area);
  return `<div class="tree-head"><b>${t.title}</b><small>${t.sub}</small></div>` + t.sections.map((s, i) => {
    const key = area + ':' + s.label; const here = (s.items || []).some(it => it && it.r === cur) || (s.groups || []).some(g => g.items.some(it => it.r === cur)); const open = here || (S.open[key] ?? !s.closed);
    if (s.groups) return `<details ${open ? 'open' : ''} data-k="${esc(key)}"><summary>${ic('chevron-right', 12)}${s.label}</summary><nav class="sub">${s.groups.map(g => { const gk = key + ':' + g.label; return `<details ${S.open[gk] || g.items.some(it => it.r === cur) ? 'open' : ''} data-k="${esc(gk)}"><summary>${ic('chevron-right', 12)}<span>${esc(g.label)}</span><span class="n">${g.n ?? g.items.length}</span></summary>${g.items.map(it => `<a href="#${it.r}" class="${it.r === cur ? 'on' : ''}">${it.mk ? mk(it.mk) : ic(it.icn || 'chevron-right', 14)}<span>${esc(it.label)}</span></a>`).join('')}</details>`; }).join('')}</nav></details>`;
    return `<details ${open ? 'open' : ''} data-k="${esc(key)}"><summary>${ic('chevron-right', 12)}${s.label}</summary><nav>${s.items.filter(Boolean).map(it => `<a href="#${it.r}" class="${it.r === cur ? 'on' : ''}">${ic(it.icn, 14)}<span>${it.label}</span>${it.count ? `<span class="count">${it.count}</span>` : ''}</a>`).join('')}</nav></details>`;
  }).join('');
};
const viewAsLabel = () => S.user === 'PA' ? 'Asha Varghese · Product Admin' : `${me().name} · ${myRole().name}${me().mon ? ' · ' + me().mode : ''}`;
const renderShell = (r, id, body) => {
  const areas = railAreas(); const area = modArea(r);
  const u = me(); const t = u ? tmr(u.id) : null;
  const crumbs = r.crumb || [];
  const ws = S.user === 'PA' ? 'DAYDESK CONSOLE' : String(D.org.short || D.org.name).toUpperCase();
  return `<div class="shell${S.iconsOnly ? ' icons' : ''}">
  <div class="side">
    ${S.user !== 'PA' && window.groupMenu ? groupMenu(id) : `<nav class="rail" aria-label="Areas"><a class="brand" href="#${home()}" aria-label="DayDesk home">${BRAND}</a>
      ${areas.map(([k, l, i, go]) => `<a href="#${go}" class="${k === area ? 'on' : ''}" title="${l}">${ic(i, 19)}<small>${l}</small></a>`).join('')}
      <span class="end"></span>
      <button type="button" data-act="accent" title="Accent colour" aria-label="Accent colour">${ic('palette', 19)}</button>
      <button type="button" data-act="theme" title="Light or dark" aria-label="Switch light or dark">${ic(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon', 19)}</button>
      <button type="button" data-act="signout" title="Sign out" aria-label="Sign out">${ic('sign-out', 19)}</button>
    </nav>
    <aside class="tree" aria-label="${esc(area)} pages">${renderTree(r.area === 'settings' && S.user !== 'PA' ? 'settings' : area, id)}</aside>`}
  </div>
  <div class="mainc">
    <header class="topbar">
      <button type="button" class="btn ghost icon menu-btn" data-act="menu" aria-label="Open menu">${ic('menu')}</button>
      <div class="crumb"><span class="env hide-sm">${ws}</span>${crumbs.map(c => `<span class="hide-sm">›</span><span class="hide-sm">${c}</span>`).join('')}<span class="hide-sm">›</span><b>${r.title}</b></div>
      <span class="sp"></span>
      <label class="hsearch"><span style="display:contents">${ic('search', 14)}</span><input id="q" placeholder="${S.user === 'PA' || can('mon') ? 'Search people, PCs, tasks' : 'Search tasks'}" aria-label="Search" value="${esc(U.q || '')}"><kbd>Ctrl K</kbd></label>
      ${u && myLocs().length > 1 ? `<label class="locsel hide-sm" title="${esc(term('Location'))}"><span class="sr">${esc(term('Location'))}</span><select data-act="loc-sel" aria-label="${esc(term('Location'))}"><option value="">All ${esc(terms('Location').toLowerCase())}</option>${myLocs().map(l => `<option value="${l.id}" ${S.locSel === l.id ? 'selected' : ''}>${esc(l.short || l.name)}</option>`).join('')}</select></label>` : ''}${u ? `<span class="tclock" title="Asia/Kolkata"><span data-clock>${clock(NOW_MIN + Math.floor((Date.now() - T0) / 60000))}</span><small>IST</small></span><button type="button" class="btn ghost icon" data-act="refresh" title="Refresh" aria-label="Refresh">${ic('refresh')}</button>` : ''}
      ${t ? `<button type="button" class="tmr ${t.paused ? '' : 'run'} hide-sm" data-act="timer-chip" title="Running task ${esc(t.task)}"><span data-tick="${u.id}">${hms(elapsed(t))}</span><span class="pb">${ic(t.paused ? 'play' : 'pause', 12)}</span></button>` : ''}
      ${window.hasSettings && hasSettings() ? `<button type="button" class="btn ghost icon" data-go="set-home" title="Settings" aria-label="Settings">${ic('settings')}</button>` : ''}<button type="button" class="btn ghost icon" data-act="bell" aria-label="Notifications" style="position:relative">${ic('bell')}${notesCount() ? `<span class="dotc">${notesCount()}</span>` : ''}</button>
      <button type="button" class="viewas" data-act="viewas" title="Profile menu">${av(u || { name: 'Asha Varghese' })}<span class="hide-sm"><small>${u ? esc(myRole().name) : 'Product Admin'}</small>${esc(u ? dn(u) : 'Asha')}</span>${ic('chevron-down', 12)}</button>
    </header>
    ${bannerHtml()}
    <main class="content" id="main">${body}</main>
  </div></div>`;
};
const bannerHtml = () => {
  const out = [];
  if (U.upd) out.push(`<div class="updbar" role="status"><span>New update available</span><button type="button" class="btn sm" data-act="upd-go">Update</button></div>`);
  if (S.user !== 'PA') D.banners.filter(b => b.on && !(S.closedB || []).includes(b.id)).forEach(b => out.push(`<div class="ban info topban">${ic('bell')}<span class="sp">${esc(b.text)}</span><button type="button" class="btn ghost sm icon" data-act="close-banner" data-id="${b.id}" aria-label="Close banner">${ic('close')}</button></div>`));
  if (S.screen !== 'normal') out.push(`<div class="ban topban">${ic('sliders')}<span class="sp">Prototype: this screen is showing its <b>${S.screen}</b> state.</span><button type="button" class="btn sm" data-act="state" data-v="normal">Back to normal</button></div>`);
  return out.join('');
};
const notesCount = () => { if (S.notesRead) return 0; return notes().length; };
const notes = () => {
  const u = me(); if (!u) return [['Seat request SR-07 from Demo Exports', '3 PCs · waiting for approval', 'pa-seats', 'accent']];
  const out = [];
  if (u.work) out.push(['Task assigned: P001-TSK-006', 'Arrange cargo insurance · due 27 Dec', 'task-P001-TSK-006', 'accent'], ['@mention on P001-TSK-004', 'Karthik Iyer: "@Meera can you check the HS codes?"', 'task-P001-TSK-004', 'accent']);
  if (can('tsApprove')) out.push(['Timesheets to approve', `${D.timesheets.filter(t => t.status === 'Submitted').length} waiting for week 14–20 Dec`, 'work-timesheets', 'warning']);
  if (can('mon') && can('alerts') === 'A') D.alerts.filter(a => a.state === 'New' && a.sev === 'danger').slice(0, 3).forEach(a => out.push([a.type, a.detail, 'mon-alerts', 'danger']));
  if (u.mode === 'Interactive' && u.mon && isEmp()) D.alerts.filter(a => a.who === u.id).slice(0, 2).forEach(a => out.push(['Your alert: ' + a.type, a.detail, 'me-alerts', 'warning']));
  if (myRole().base === 'sa') out.push(['3 PCs are waiting for a seat', 'Request more seats', 'set-subscription', 'warning']);
  return out;
};
Object.assign(window, { notes, renderShell, nItem });

/* ---------- four screen states ---------- */
const skeleton = () => `<div class="stack"><div class="kpis">${[1, 2, 3, 4].map(() => `<div class="kpi"><div class="sk" style="width:40%;height:10px;margin-bottom:12px"></div><div class="sk" style="width:60%;height:22px;margin-bottom:8px"></div><div class="sk" style="width:80%;height:10px"></div></div>`).join('')}</div><div class="card"><div class="ch"><div class="sk" style="width:140px;height:12px"></div></div><div class="cb">${[1, 2, 3, 4, 5, 6].map(i => `<div class="sk-row"><div class="sk" style="width:26px;height:26px"></div><div class="sk" style="flex:1;height:12px;max-width:${40 + (i * 13) % 50}%"></div><div class="sk" style="width:60px;height:12px"></div></div>`).join('')}</div></div></div><p class="note" style="margin-top:8px" aria-live="polite">Loading…</p>`;
const stateBody = (r) => {
  if (S.screen === 'loading') return skeleton();
  if (S.screen === 'empty') { const e = r.empty || ['Nothing here yet.', null]; return `<div class="card"><div class="empty">${ic('layers', 20)}<p style="margin:8px 0 12px">${esc(e[0])}</p>${e[1] ? btn(e[1][0], e[1][1], { cls: 'pri sm' }) : btn('Back to normal view', 'state', { cls: 'sm', data: 'data-v="normal"' })}</div></div>`; }
  if (S.screen === 'error') return `<div class="ban danger">${mk('danger')}<span class="sp"><b>${esc(r.error || "Couldn't load this page.")}</b> We've logged it for support.</span><button type="button" class="btn sm" data-act="retry">${ic('refresh')} Try again</button></div>`;
  return null;
};

/* ---------- render ---------- */
let CUR = null;
const render = (keepScroll) => {
  const y = scrollY; const { id, arg } = parse(); const r = R[id] || R.notfound;
  CUR = { id, arg, r };
  document.body.classList.remove('navopen');
  if (r.bare) { document.getElementById('app').innerHTML = r.f(arg); document.title = r.title + ' · DayDesk'; return; }
  if (!S.signedIn) { location.hash = 'sign-in'; return; }
  let body;
  /* §8.4: a closed page never says "no access" to an employee, or inside Settings; it opens the first page the person can see. */
  const barred = S.user !== 'PA' && ((r.ok && !r.ok(arg)) || (r.area === 'settings' && isEmp()));
  if (barred && (isEmp() || r.area === 'settings')) { const to = !isEmp() && id !== 'set-home' && window.hasSettings && hasSettings() ? 'set-home' : home(); if (to !== id) { history.replaceState(null, '', '#' + to); render(); return; } }
  if (S.user === 'PA' && !['pa', 'demo'].includes(r.area) && !['search', 'notfound'].includes(id)) body = `${pageHead({ title: typeof r.title === 'function' ? r.title(arg) : r.title })}<div class="card"><div class="empty">${ic('shield', 20)}<p style="margin:8px 0 4px"><b>Not available to the Product Admin</b></p><p class="small">DayDesk's own team works in the console only. Customer activity, settings and reports open from a customer's page, and each opening is in that customer's audit trail.</p><div style="margin-top:12px">${btn('Open the console', '#pa-customers', { cls: 'pri sm' })}</div></div></div>`;
  else if (r.ok && !r.ok(arg)) body = r.deny ? r.deny(arg) : `${pageHead({ title: r.title })}${locked(r.right || 'This page')}`;
  else {
    const out = r.f(arg); // returns {head, body} or string
    if (typeof out === 'string') body = out;
    else { const sb = r.states === false ? null : stateBody(r); body = out.head + (sb ?? out.body); }
  }
  const rid = r.key ? r.key(arg) : id;
  document.getElementById('app').innerHTML = renderShell(r, rid, body);
  document.title = (typeof r.title === 'function' ? r.title(arg) : r.title) + ' · DayDesk';
  if (r.after) r.after(arg);
  if (keepScroll) scrollTo(0, y); else scrollTo(0, 0);
};
const rerender = () => render(true);
Object.assign(window, { render, rerender, CUR: () => CUR });

/* ---------- events ---------- */
const ACT = window.ACT = {};
document.addEventListener('click', e => {
  const sm = e.target.closest('summary'); if (sm && sm.parentElement.dataset.k) { const d = sm.parentElement; setTimeout(() => { S.open[d.dataset.k] = d.open; save(); }, 0); }
  const go = e.target.closest('[data-go]'); if (go && !e.target.closest('[data-act]:not([data-go])')) { e.preventDefault(); const h = go.dataset.go; if (location.hash.slice(1) === h) rerender(); else location.hash = h; return; }
  const a = e.target.closest('[data-act]'); if (!a) return;
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(a.tagName)) return; // handled on change
  const f = ACT[a.dataset.act]; if (f) { e.preventDefault(); f(a, e); }
});
document.addEventListener('change', e => { const a = e.target.closest('[data-act]'); if (a && (a.type === 'checkbox' || a.tagName === 'SELECT' || a.type === 'radio' || a.type === 'color' || a.type === 'file')) { const f = ACT[a.dataset.act]; f && f(a, e); } });
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); const q = document.getElementById('q'); q && q.focus(); }
  if (e.key === 'Escape') closeAll();
  if (e.key === 'Enter' && e.target.id === 'q') { U.q = e.target.value; location.hash = 'search'; if (CUR && CUR.id === 'search') rerender(); }
  if (e.key === 'Enter' && e.target.closest('#mform') && e.target.tagName === 'INPUT') { e.preventDefault(); ACT['m-ok'](); }
});
document.addEventListener('click', e => { if (e.target.id === 'ov') closeAll(); });
addEventListener('hashchange', () => { closeAll(); render(); });
setInterval(() => { document.querySelectorAll('[data-clock]').forEach(el => el.textContent = clock(NOW_MIN + Math.floor((Date.now() - T0) / 60000))); document.querySelectorAll('[data-tick]').forEach(el => { const t = tmr(el.dataset.tick); if (t) el.textContent = hms(elapsed(t)); }); }, 1000);

Object.assign(ACT, {
  close: () => closeAll(),
  'm-ok': () => { if (MODAL && MODAL.ok) { const r = MODAL.ok(); if (r !== false) { closeAll(); rerender(); } } },
  menu: () => document.body.classList.toggle('navopen'),
  theme: () => { S.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; save(); applyTheme(); rerender(); toast(S.theme === 'dark' ? 'Dark view' : 'Light view'); },
  accent: () => modal({ title: 'Accent colour', sub: 'Saved for this browser', body: `<p class="small muted" style="margin-bottom:12px">One accent colour drives primary buttons, active markers, links and the focus ring. Status colours never change.</p><div class="row" style="margin-bottom:16px">${PRESETS.map(([n, h]) => `<button type="button" class="chip ${(S.accent || '#B04F27') === h ? 'on' : ''}" data-act="set-accent" data-v="${h}"><i class="swc" style="background:${h}"></i>${n}</button>`).join('')}</div>${fld('Custom colour', `<input type="color" class="inp" id="f-custom" value="${S.accent || '#B04F27'}" data-act="set-accent-custom" style="width:80px;padding:2px">`, 'Pick any colour; the light and dark values are worked out for you.')}`, foot: `<button type="button" class="btn" data-act="set-accent" data-v="#B04F27">Reset to Copper</button><button type="button" class="btn pri" data-act="close">Done</button>` }),
  'set-accent': a => { S.accent = a.dataset.v === '#B04F27' ? null : a.dataset.v; save(); setAccent(S.accent); document.querySelectorAll('[data-act=set-accent]').forEach(b => b.classList.toggle('on', b.dataset.v === a.dataset.v)); toast('Accent ' + a.dataset.v); },
  'set-accent-custom': a => { S.accent = a.value; save(); setAccent(S.accent); toast('Accent ' + a.value); },
  signout: () => { S.signedIn = 0; save(); location.hash = 'sign-in'; },
  ui: a => { U[a.dataset.k] = a.dataset.v; rerender(); },
  state: a => { S.screen = a.dataset.v; save(); closeAll(); rerender(); toast(`Showing the ${a.dataset.v} state`); },
  retry: () => { S.screen = 'normal'; save(); rerender(); toast('Loaded'); },
  'close-banner': a => { S.closedB = (S.closedB || []).concat(a.dataset.id); save(); rerender(); },
  bell: () => { const n = notes(); S.notesRead = 1; save(); drawer('Notifications', n.length ? n.map(([t, d, go, k]) => `<div class="li" data-go="${go}"><span class="ic ${k}">${ic(k === 'danger' ? 'warning' : 'bell', 14)}</span><div class="bd"><b>${esc(t)}</b><p>${esc(d)}</p></div><span class="ts">${stamp().slice(7)}</span></div>`).join('') + '' : '<div class="empty">No notifications.</div>'); document.querySelectorAll('.dotc').forEach(d => d.remove()); },
  'timer-chip': () => { const u = me(); const t = tmr(u.id); if (t) { pauseTimer(u.id); rerender(); } },
  viewas: () => openViewAs(),
  'loc-sel': a => { S.locSel = a.value || ''; save(); rerender(); toast(a.value ? `Showing ${loc(a.value).name} only` : 'Showing all locations'); },
  refresh: () => { rerender(); toast('Refreshed'); },
  'upd-go': () => { U.upd = 0; rerender(); toast('Updated to the latest version'); },
  'view-as': a => { const id = a.dataset.id; S.locSel = ''; if (id !== 'PA') { const p = person(id); if (!p.work && !['sa', 'admin', 'manager', 'branchmgr', 'viewonly'].includes(p.role)) { toast(`${p.name} is monitored only and has no login`); return; } } S.user = id; S.notesRead = 0; save(); closeAll(); location.hash = home(); render(); toast('Now viewing as ' + viewAsLabel()); },
  'go-search': () => { U.q = document.getElementById('q').value; location.hash = 'search'; }
});

/* ---------- prototype "view as" drawer ---------- */
const openViewAs = () => {
  const groups = D.roles.map(r => [r, D.people.filter(p => p.role === r.id)]).filter(g => g[1].length);
  drawer('View as', `<p class="small muted" style="margin-bottom:12px">Prototype control. Pick anyone to see DayDesk exactly as their role, scope and mode allow. Demo clock: Tue 22 Dec 2026, Asia/Kolkata.</p>
  <div class="overline" style="margin-bottom:6px">Screen state</div><div class="seg" style="margin-bottom:16px">${['normal', 'loading', 'empty', 'error'].map(s => `<button type="button" class="${S.screen === s ? 'on' : ''}" data-act="state" data-v="${s}">${s[0].toUpperCase() + s.slice(1)}</button>`).join('')}</div>
  <p class="note" style="margin:0 0 12px">The Product Admin Console is a separate site (product.admin.console.daydesk.in) with its own sign-in. It is not part of this prototype, which covers tenant logins only.</p>
  ${groups.map(([r, ppl]) => `<div class="card" style="margin-bottom:12px"><div class="ch"><h3 class="card-title">${esc(r.name)}</h3><span class="ts">${ppl.length}</span></div><div class="cb flush">${ppl.map(p => `<div class="li" data-act="view-as" data-id="${p.id}" style="cursor:pointer">${av(p)}<div class="bd"><b>${esc(p.name)}</b><p>${esc(p.title)} · ${esc(loc(p.loc).name)} · ${p.mon ? p.mode + ' mode' : 'Not monitored'}${p.work ? '' : ' · no Work login'}</p></div>${S.user === p.id ? badge('success', 'Current') : ''}</div>`).join('')}</div></div>`).join('')}
  <button type="button" class="btn danger sm" data-act="reset-demo">${ic('refresh')} Reset all demo data</button>`, 'Prototype only');
};
ACT['reset-demo'] = () => modal({ title: 'Reset demo data?', body: '<p>Every change you made in this prototype (tasks, settings, timers, alerts) goes back to the starting data. This only affects this browser.</p>', ok: resetDemo, okLabel: 'Reset', danger: 1 });
window.openViewAs = openViewAs;
}
