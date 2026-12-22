/* DayDesk prototype · extra: demo tools, PC pop-up simulator, sign-in, lock screen, Product Admin Console, coverage map. */
{
/* ================= Demo area ================= */
AREAS.demo = () => ({ title: 'Prototype', sub: 'Demo tools · not part of DayDesk', sections: [
  { label: 'Try it', items: [nItem('demo-viewas', 'View as anyone', 'swap'), nItem('demo-pc', 'On the PC (pop-ups)', 'window'), nItem('demo-phone', 'Phone view', 'expand'), nItem('demo-lock', 'Non-payment lock', 'lock'), nItem('demo-signin', 'Sign-in and invitations', 'key')] },
  { label: 'About', items: [nItem('demo-coverage', 'PRD coverage map', 'checkbox', D.stories.length), nItem('demo-about', 'About this prototype', 'document')] }
] });

route('demo-viewas', { area: 'demo', title: 'View as anyone', states: false, f: () => {
  const groups = D.roles.map(r => [r, D.people.filter(p => p.role === r.id)]).filter(g => g[1].length);
  return pageHead({ over: 'Prototype', title: 'View as anyone', desc: 'Pick a person to see DayDesk exactly as their role, viewing scope and mode allow. The "View as" button at the top right does the same from any page.' }) +
  `<div class="stack">${panel('Screen state for every page', `<p class="small muted" style="margin-bottom:10px">Every screen has four states. Switch here, then open any page.</p><div class="seg">${['normal', 'loading', 'empty', 'error'].map(s => `<button type="button" class="${S.screen === s ? 'on' : ''}" data-act="state" data-v="${s}">${s[0].toUpperCase() + s.slice(1)}</button>`).join('')}</div>`)}
  <p class="note" style="margin:0 0 12px">The Product Admin Console is a separate site (product.admin.console.daydesk.in) with its own sign-in. It is not part of this prototype, which covers tenant logins only.</p>
  <div class="hgrid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:16px">${groups.map(([r, ppl]) => panel(`${esc(r.name)} <span class="ts">${ppl.length}</span>`, ppl.map(p => `<div class="li" data-act="view-as" data-id="${p.id}" style="cursor:pointer">${av(p)}<div class="bd"><b>${esc(p.name)}</b><p>${esc(p.title)} · ${esc(loc(p.loc).name)}</p><p>${p.mon ? p.mode + ' mode' : 'Not monitored'}${p.work ? '' : ' · no Work login'}</p></div>${S.user === p.id ? badge('success', 'Current') : ''}</div>`).join(''), { flush: 1 })).join('')}</div>
  <div>${btn('Reset all demo data', 'reset-demo', { cls: 'danger sm', icn: 'refresh' })}</div></div>`;
} });

/* ================= PC pop-up simulator (B5, B7, C13, E6) ================= */
const PCP = ['40128597', '40128671']; // Meera (Interactive), Nikhil (Background)
const pcWho = () => person(ui('pc.who', PCP[0]));
const PRIV = { used: 15, on: 0, at: 0 };
const popHtml = (p, sc) => {
  const bg = p.mode === 'Background';
  const nothing = msg => `<div class="pop center" style="width:min(380px,calc(100% - 24px))"><div class="ph">${ic('eye-off', 14)} Background mode</div><div class="pb2"><p><b>Nothing appears on this PC.</b></p><p class="small muted" style="margin-top:6px">${msg}</p></div><div class="pf">${btn('Show the manager side', '#mon-alerts', { cls: 'sm' })}</div></div>`;
  if (sc === 'uninstall') return uninstallPop(p);
  if (bg) return nothing({ rule: 'No warning, no icon, no taskbar item. The rule still raises an alert for the manager.', idle: 'No idle question. Idle time is recorded as idle.', dispute: 'Background-mode people never see alerts and get no monitoring emails, so there is nothing to dispute.', private: 'Private time exists only in Interactive mode. The person cannot pause capture.', tray: 'There is no tray icon. In the Windows Apps list the program is hidden if Stage 3 proves it safe, otherwise listed only as "DayDesk Agent".' }[sc]);
  const t = tmr(p.id);
  if (sc === 'rule') return `<div class="pop"><div class="ph">${BRAND.replace(/28/g, '16')} DayDesk · Heads up</div><div class="pb2"><p><b>youtube.com isn't on the expected list</b> for your running task <span class="mono">${esc(t ? t.task : 'P001-TSK-004')}</span>.</p><p class="small muted" style="margin-top:6px">It isn't on any allowed list, so after <span class="mono">${S.cfg.shortLimit}</span> minutes this becomes an off-task alert for your manager.</p></div><div class="pf">${btn('This is for work', 'pc-forwork', { cls: 'sm' })}${btn('OK, closing it', 'pc-dismiss', { cls: 'pri sm' })}</div></div>`;
  if (sc === 'idle') return `<div class="pop center"><div class="ph">${ic('clock', 14)} Welcome back</div><div class="pb2"><p>You were away <b class="mono">14m</b> (<span class="mono">10:52–11:06</span>). What were you doing?</p><div class="row" style="margin-top:10px">${['Meeting', 'Phone call', 'Break', 'Away from desk for work'].map(o => `<button type="button" class="chip ${ui('pc.idle') === o ? 'on' : ''}" data-act="ui" data-k="pc.idle" data-v="${o}">${o}</button>`).join('')}</div><input class="inp" id="pc-idle-note" placeholder="Add a note (optional)" style="margin-top:10px"></div><div class="pf">${btn('Skip', 'pc-dismiss', { cls: 'sm' })}${btn('Save', 'pc-idle-save', { cls: 'pri sm' })}</div></div>`;
  if (sc === 'dispute') return `<div class="pop center"><div class="ph">${ic('bell', 14)} Alert on your account</div><div class="pb2"><p><b>Late start</b> · first activity <span class="mono">09:58</span>, shift starts <span class="mono">09:30</span>.</p><p class="small muted" style="margin:6px 0 10px">If this is wrong, tell your manager why. They accept or reject it.</p><textarea class="inp" id="pc-disp" rows="3" placeholder="For example: I was at the bank for the company deposit."></textarea><span class="hint" id="pc-disp-h"></span></div><div class="pf">${btn('Close', 'pc-dismiss', { cls: 'sm' })}${btn('Send dispute', 'pc-disp-send', { cls: 'pri sm' })}</div></div>`;
  if (sc === 'private') {
    if (!p.privateOk) return `<div class="pop"><div class="ph">${ic('eye-off', 14)} Private time</div><div class="pb2"><p>Private time is not available for your account.</p><p class="small muted" style="margin-top:6px">Your company switched it off for you, so the button is hidden from the menu.</p></div><div class="pf">${btn('OK', 'pc-dismiss', { cls: 'pri sm' })}</div></div>`;
    const used = PRIV.used + (PRIV.on ? Math.floor((Date.now() - PRIV.at) / 60000) : 0), over = used >= S.cfg.privLimit;
    return `<div class="pop"><div class="ph">${ic('eye-off', 14)} Private time</div><div class="pb2">${PRIV.on ? `<p><b>Private time is on.</b> Nothing is captured: no screenshots, apps, typing or live view.</p><p class="small muted" style="margin-top:6px">Capture never restarts on its own. Click End when you're back.</p>` : `<p>Pause all capture for personal things. Shown in reports as Private time, not idle.</p>`}<p class="small" style="margin-top:8px">Used today <b class="mono">${used}m</b> of <span class="mono">${S.cfg.privLimit}m</span>${over ? ' · <span style="color:var(--danger)">over the daily limit, your manager gets an alert</span>' : ''}</p></div><div class="pf">${btn('Use 50 more minutes (demo)', 'pc-priv-skip', { cls: 'sm ghost' })}${PRIV.on ? btn('End private time', 'pc-priv', { cls: 'pri sm' }) : btn('Start private time', 'pc-priv', { cls: 'pri sm' })}</div></div>`;
  }
  if (sc === 'tray') return `<div class="pop" style="width:280px"><div class="ph">${BRAND.replace(/28/g, '16')} DayDesk</div><div class="cb flush">
    <div class="li">${ic(t && !t.paused ? 'play' : 'pause', 14)}<div class="bd"><b>${t ? esc(t.task) : 'No running task'}</b><p>${t ? esc((task(t.task) || {}).title || '') : 'Start one from Work'}</p></div>${t ? `<span class="mono small" data-tick="${p.id}">${hms(elapsed(t))}</span>` : ''}</div>
    ${t ? `<div class="li" data-act="pc-tray-pause" style="cursor:pointer">${ic(t.paused ? 'play' : 'pause', 14)}<div class="bd"><b>${t.paused ? 'Resume task timer' : 'Pause task timer'}</b><p>Worked time still follows monitoring</p></div></div>` : ''}
    <div class="li" data-go="work-my" style="cursor:pointer">${ic('board', 14)}<div class="bd"><b>Open My Work</b><p>${esc(D.org.work)}</p></div></div>
    <div class="li" data-go="me-day" style="cursor:pointer">${ic('clock', 14)}<div class="bd"><b>Open My Day</b><p>Today and the last 7 days</p></div></div>
    ${p.privateOk ? `<div class="li" data-act="ui" data-k="pc.sc" data-v="private" style="cursor:pointer">${ic('eye-off', 14)}<div class="bd"><b>Private time</b><p>Pause all capture</p></div></div>` : ''}
  </div></div>`;
  return '';
};
const uninstallPop = p => {
  const st = ui('un.step', 'id'), tries = ui('un.tries', 0);
  const head = `<div class="ph">${ic('shield', 14)} Uninstall ${p.mode === 'Background' ? 'DayDesk Agent' : 'DayDesk'}</div>`;
  if (tries >= 5) return `<div class="pop center">${head}<div class="pb2"><p><b>Uninstall not approved.</b></p><p class="small muted" style="margin-top:6px">Too many tries from this PC. Try again in an hour. Every attempt has been reported to the company.</p></div><div class="pf">${btn('Start over (demo)', 'un-reset', { cls: 'sm' })}</div></div>`;
  if (st === 'done') return `<div class="pop center">${head}<div class="pb2"><p><b>Approved by Divya Nair.</b> Uninstall is running.</p><p class="small muted" style="margin-top:6px">The PC frees its seat. The attempt and the approval are in the audit trail.</p></div><div class="pf">${btn('Start over (demo)', 'un-reset', { cls: 'pri sm' })}</div></div>`;
  if (st === 'code') return `<div class="pop center">${head}<div class="pb2"><p>We emailed a 6-digit code to the approver. Ask them for it.</p>${fld('Code from the approver', `<input class="inp mono" id="un-code" inputmode="numeric" maxlength="6" placeholder="000000">`, `Demo code: <span class="mono">271604</span>`)}<p class="small" id="un-err" style="color:var(--danger)"></p></div><div class="pf">${btn('Cancel', 'un-reset', { cls: 'sm' })}${btn('Approve and uninstall', 'un-code', { cls: 'pri sm' })}</div></div>`;
  return `<div class="pop center">${head}<div class="pb2"><p>Uninstalling needs approval from someone at your company.</p>${fld("Approver's User ID", `<input class="inp mono" id="un-id" inputmode="numeric" maxlength="8" placeholder="8 digits">`, `Try <span class="mono">40128338</span> (Divya Nair, can approve) or any other number`)}<p class="small" id="un-err" style="color:var(--danger)">${tries ? `Uninstall not approved. ${5 - tries} tries left this hour.` : ''}</p></div><div class="pf">${btn('Cancel', 'pc-dismiss', { cls: 'sm' })}${btn('Send code to approver', 'un-id', { cls: 'pri sm' })}</div></div>`;
};
route('demo-pc', { area: 'demo', title: 'On the PC', states: false, f: () => {
  const p = pcWho(), sc = ui('pc.sc', 'rule'), bg = p.mode === 'Background', pc = pcsOf(p.id)[0], t = tmr(p.id);
  const scs = [['rule', 'Rule warning'], ['idle', 'Idle question'], ['dispute', 'Dispute an alert'], ['private', 'Private time'], ['tray', 'Tray menu'], ['uninstall', 'Uninstall']];
  return pageHead({ over: 'Prototype · what the employee sees on Windows', title: 'On the PC', desc: 'A pretend Windows desktop. Interactive mode shows DayDesk to the person; Background mode shows nothing at all. Live view never shows any sign to the person, in either mode.' }) +
  `<div class="stack"><div class="card"><div class="cb"><div class="row" style="gap:16px;flex-wrap:wrap"><div><div class="overline" style="margin-bottom:6px">Person at the PC</div>${seg('pc.who', PCP.map(id => [id, `${person(id).name.split(' ')[0]} · ${person(id).mode}`]), PCP[0])}</div><div><div class="overline" style="margin-bottom:6px">What happens</div>${seg('pc.sc', scs, 'rule')}</div>
  ${!bg ? `<div><div class="overline" style="margin-bottom:6px">Private time for ${esc(p.name.split(' ')[0])}</div>${sw(p.privateOk, 'pc-privok', '', 'Private time allowed')}</div>` : ''}</div></div></div>
  <div class="desk" aria-label="Pretend Windows desktop">
    <div class="win">${shot(sc === 'rule' ? 'YouTube' : 'Price list Jan 2027.xlsx', sc === 'rule' ? 'Google Chrome' : 'Microsoft Excel')}</div>
    ${popHtml(p, sc)}
    <div class="taskbar">${ic('grid', 14)}<span>${esc(pc ? pc.host : 'PC')}</span><span class="sp"></span>${!bg ? `<button type="button" class="tray" data-act="ui" data-k="pc.sc" data-v="tray" title="DayDesk" aria-label="DayDesk tray icon">${BRAND.replace(/28/g, '16')}</button>${t ? `<span data-tick="${p.id}">${hms(elapsed(t))}</span>` : ''}` : ''}${PRIV.on && !bg ? `<span class="tag" style="color:var(--shell-ink)">${ic('eye-off', 12)} Private</span>` : ''}<span>${ic('globe', 14)}</span><span>11:40</span></div>
  </div>
  <div class="row">${tag(bg ? 'Background: no icon, no pop-up, no tray item, no taskbar entry' : 'Interactive: tray icon, pop-ups, idle question, disputes, Private time')}${bg ? s3('Hidden from the Apps list depends on Stage 3') : ''}</div>
  <p class="note">What the manager sees for the same moments: ${btn('Alerts', '#mon-alerts', { cls: 'sm ghost' })} ${btn('Disputes', '#mon-alerts', { cls: 'sm ghost' })} ${btn('Uninstall requests', '#mon-uninstall', { cls: 'sm ghost' })} ${btn(`${esc(p.name.split(' ')[0])}'s timeline`, '#person-' + p.id, { cls: 'sm ghost' })}</p></div>`;
} });
Object.assign(ACT, {
  'pc-dismiss': () => { U['pc.sc'] = 'none'; rerender(); toast('Closed'); },
  'pc-forwork': () => modal({ title: 'Why is this for work?', body: fld('Reason', inp('why', '', 'For example: watching the buyer\'s product video'), 'Your manager sees this beside the time. Once accepted, it can be added to the expected list.'), ok: () => { if (!fval('why')) return ferr('why', 'Write a short reason.'); U['pc.sc'] = 'none'; toast('Sent. The warning is paused for this site today.'); }, okLabel: 'Send' }),
  'pc-idle-save': () => { if (!ui('pc.idle')) { toast('Pick what you were doing'); return; } U['pc.sc'] = 'none'; toast(`Saved as "${U['pc.idle']}". Your manager sees it beside the idle time.`); rerender(); },
  'pc-disp-send': () => { const v = (document.getElementById('pc-disp') || {}).value || ''; if (v.trim().length < 5) { const h = document.getElementById('pc-disp-h'); h.textContent = 'Write at least a few words.'; h.style.color = 'var(--danger)'; return; } D.disputes.unshift({ id: 'DS-' + (40 + D.disputes.length), alert: 'A-5521', who: pcWho().id, text: v.trim(), at: stamp(), state: 'Waiting', reply: '' }); commit(); U['pc.sc'] = 'none'; rerender(); toast('Dispute sent to your manager'); },
  'pc-priv': () => { if (PRIV.on) { PRIV.used += Math.floor((Date.now() - PRIV.at) / 60000); PRIV.on = 0; toast('Private time ended. Capture is back on.'); } else { PRIV.on = 1; PRIV.at = Date.now(); toast('Private time on. Nothing is captured.'); } rerender(); },
  'pc-priv-skip': () => { PRIV.used += 50; if (PRIV.used >= S.cfg.privLimit) toast('Over the daily limit: an alert goes to the manager. Capture stays paused until the person ends it.'); rerender(); },
  'pc-privok': a => { const p = pcWho(); p.privateOk = a.checked; commit(); rerender(); toast(a.checked ? 'Private time allowed for ' + p.name : 'Private time switched off for ' + p.name); },
  'pc-tray-pause': () => { pauseTimer(pcWho().id); rerender(); },
  'un-id': () => { const v = (document.getElementById('un-id').value || '').trim(); const tries = ui('un.tries', 0);
    const ap = person(v); const okAp = ap && ap.active && (role(ap.role).base === 'sa' || can('uninstall_approve', role(ap.role)));
    D.alerts.unshift({ id: 'A-' + (5600 + D.alerts.length), type: 'Uninstall attempt', sev: 'danger', who: pcWho().id, pc: (pcsOf(pcWho().id)[0] || {}).id, at: stamp().slice(7), detail: `Approver User ID entered: ${v || '(blank)'}`, del: 'In-app + email', state: 'New', notes: [] });
    if (!/^\d{8}$/.test(v) || !okAp) { U['un.tries'] = tries + 1; commit(); rerender(); return; }
    U['un.step'] = 'code'; commit(); rerender(); toast(`Code emailed to the approver`); },
  'un-code': () => { const v = (document.getElementById('un-code').value || '').trim(); if (v !== '271604') { U['un.tries'] = ui('un.tries', 0) + 1; document.getElementById('un-err').textContent = `Uninstall not approved. ${Math.max(0, 5 - U['un.tries'])} tries left this hour.`; if (U['un.tries'] >= 5) rerender(); return; } U['un.step'] = 'done'; audit('Uninstall approved', `${(pcsOf(pcWho().id)[0] || {}).id} · approver Divya Nair`); rerender(); },
  'un-reset': () => { U['un.step'] = 'id'; U['un.tries'] = 0; rerender(); }
});

/* ================= Phone view (J9) ================= */
route('demo-phone', { area: 'demo', title: 'Phone view', states: false, f: () => {
  const pg = ui('ph.pg', 'work-my');
  return pageHead({ over: 'Prototype', title: 'Phone view', desc: 'DayDesk at 360 px wide, as on a phone browser. Every screen works here; live view, screenshots and recordings stack as one list.' }) +
  `<div class="stack"><div class="row">${seg('ph.pg', [['work-my', 'My Work'], ['mon-alerts', 'Alerts'], ['rep-list', 'Reports'], ['mon-live', 'Live view'], ['mon-shots', 'Screenshots']], 'work-my')}</div>
  <iframe class="phone" title="DayDesk on a phone" src="index.html#${pg}"></iframe>
  <p class="note">The phone frame shares this browser's demo data and the person you are viewing as. If the frame stays blank, narrow your browser window to about 360 px to see the same layout.</p></div>`;
} });
/* J9 (owner 22 Dec): every screen works on a phone; live view, screenshots and recordings stack as one list. */

/* ================= Non-payment lock (J7) ================= */
route('demo-lock', { area: 'demo', title: 'Non-payment lock', states: false, f: () => {
  const c = D.customers[0];
  const steps = [['Day 0', 'Invoice due', 'Reminder email to the Super Admin'], ['Days 1–7', 'Grace period', 'A banner on every page and a reminder email every 2 days. Everything works.'], ['Day 8', 'Dashboard locks', 'Everyone sees the lock screen. PCs keep capturing.'], ['Day 23', 'Capture stops', '15 days after the lock, PCs stop capturing. Data already stored stays for its retention period.'], ['Paid', 'Unlocks', 'Product Admin marks paid → unlocked within 1 minute.']];
  return pageHead({ over: 'Prototype', title: 'Non-payment lock', desc: 'How an unpaid account is handled. Open the lock screen as two kinds of user.' }) +
  `<div class="stack">${panel('Timeline', table(['When', 'What happens', 'Detail'], steps.map(s => [`<span class="mono">${s[0]}</span>`, `<b>${s[1]}</b>`, s[2]])), { flush: 1 })}
  ${panel('Try it', `<div class="row">${btn('Lock screen as Super Admin', 'lock-as', { cls: 'pri sm', data: 'data-v="sa"' })}${btn('Lock screen as Employee', 'lock-as', { cls: 'sm', data: 'data-v="emp"' })}${btn('Grace banner (day 4)', 'lock-grace', { cls: 'sm' })}</div><p class="small muted" style="margin-top:10px">Product Admin side: ${c.paid}. Lock and unlock from ${btn('Customers', '#pa-customers', { cls: 'sm ghost' })} after switching to Asha Varghese.</p>`)}</div>`;
} });
ACT['lock-as'] = a => { U.lockAs = a.dataset.v; location.hash = 'locked'; };
ACT['lock-grace'] = () => { if (!D.banners.find(b => b.id === 'BN-G')) D.banners.unshift({ id: 'BN-G', text: 'Your DayDesk invoice is 4 days overdue. Pay within 3 days to avoid a lock. Everything works until then.', to: 'Demo Exports', from: '22 Dec', till: '25 Dec', on: 1 }); S.closedB = (S.closedB || []).filter(x => x !== 'BN-G'); commit(); rerender(); toast('Grace banner shown at the top of every page'); };
route('locked', { bare: true, title: 'Account locked', f: () => { const sa = U.lockAs !== 'emp';
  return `<div class="auth"><div class="brandside"><div class="row">${BRAND}<b style="font-size:18px">DayDesk</b></div><div><h1 class="title" style="color:var(--shell-ink)">Your account is locked for non-payment.</h1><p>${sa ? 'Pay the overdue invoice to unlock at once. PCs keep capturing until 6 Jan 2027, then stop.' : 'Ask your company\'s DayDesk administrator to contact DayDesk.'}</p></div><span class="small mono">${esc(D.org.site)}</span></div>
  <div class="formside"><div class="card"><div class="ch"><h2 class="card-title">${ic('lock', 14)} Account locked</h2></div><div class="cb stack">${sa ? `<p>Invoice <span class="mono">DD-INV-2026-118</span> · <span class="mono">${inr(27 * 750 + 30 * 150)}</span> · due 1 Dec 2026</p><p class="small muted">Contact DayDesk to pay. Data export stays available to the Super Admin.</p><div class="row">${btn('Contact DayDesk', 'lock-contact', { cls: 'pri' })}${btn('Export all data', 'lock-export')}</div>` : `<p>DayDesk is paused for Demo Exports Private Limited. Your tasks and data are safe.</p>`}
  <div class="row" style="border-top:1px solid var(--line);padding-top:12px">${btn('Back to the prototype', '#demo-lock', { cls: 'sm' })}${btn('', 'theme', { cls: 'sm ghost icon', icn: document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon', title: 'Light or dark' })}</div></div></div></div></div>`; } });
ACT['lock-contact'] = () => toast('Opens an email to DayDesk billing (prototype)');
ACT['lock-export'] = () => toast('Export started. The download link is emailed to the Super Admin (prototype).');

/* ================= Sign-in, two-factor, invitations (J1, J2, J3) ================= */
const SI = { step: 'pw', tries: 0, codeTries: 0, user: null, at: 'monitor' };
route('demo-signin', { area: 'demo', title: 'Sign-in and invitations', states: false, f: () => pageHead({ over: 'Prototype', title: 'Sign-in and invitations', desc: 'One sign-in works on both addresses. Two-factor is set per role. Opening these signs you out of the demo; sign back in from the page.' }) +
  `<div class="stack">${panel('Pages', `<div class="row">${btn('Sign-in page', 'si-open', { cls: 'pri sm', data: 'data-v="sign-in"' })}${btn('Accept an invitation (new Super Admin)', 'si-open', { cls: 'sm', data: 'data-v="invite"' })}${btn('Expired invitation', 'si-open', { cls: 'sm', data: 'data-v="invite-expired"' })}</div>`)}
  ${panel('What to try', `<ol class="small" style="padding-left:18px;line-height:1.8"><li>Username <span class="mono">arjun.m</span> (Super Admin), <span class="mono">meera.p</span> (Employee) or <span class="mono">anil.j</span> (View Only). Any password works except <span class="mono">wrong</span>.</li><li>Type <span class="mono">wrong</span> three times: the account owner gets an email and the page asks you to wait 15 minutes.</li><li>Roles with two-factor ask for a 6-digit code. The demo code is <span class="mono">482913</span>; anything else shows the tries left.</li><li>A Work-only person never sees the Monitoring link.</li></ol>`)}</div>` });
ACT['si-open'] = a => { S.signedIn = 0; save(); Object.assign(SI, { step: 'pw', tries: 0, codeTries: 0, user: null }); location.hash = a.dataset.v; };
const authPage = inner => `<div class="auth"><div class="brandside"><div class="row">${BRAND}<b style="font-size:18px">DayDesk</b></div><div><h1 class="title" style="color:var(--shell-ink)">Know how the workday went.</h1><p>One sign-in for both DayDesk sites: Monitoring at <span class="mono">${esc(D.org.site)}</span> and Work at <span class="mono">${esc(D.org.work)}</span>.</p></div><span class="small">Prototype · demo data only</span></div><div class="formside"><div class="card">${inner}</div></div></div>`;
route('sign-in', { bare: true, title: 'Sign in', f: () => {
  const foot = `<div class="row" style="border-top:1px solid var(--line);padding:10px 16px">${btn('Back to the prototype', 'si-back', { cls: 'sm ghost' })}<span class="sp"></span>${btn('', 'theme', { cls: 'sm ghost icon', icn: document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon', title: 'Light or dark' })}</div>`;
  if (SI.step === '2fa') return authPage(`<div class="ch"><h2 class="card-title">Two-factor code</h2></div><form class="cb stack" id="siform" novalidate><p class="small">Enter the 6-digit code from your authenticator app for <b>${esc(SI.user.u)}</b>.</p>${fld('Code', `<input class="inp mono" id="si-code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="000000">`, 'Demo code: <span class="mono">482913</span>')}<p class="small" id="si-err" style="color:var(--danger)">${SI.codeTries ? (SI.codeTries >= 3 ? 'Too many tries. Try again in 15 minutes.' : `Code incorrect. ${3 - SI.codeTries} ${3 - SI.codeTries === 1 ? 'try' : 'tries'} left.`) : ''}</p><button type="button" class="btn pri" data-act="si-code" ${SI.codeTries >= 3 ? 'disabled' : ''}>Verify</button>${btn('Use a backup code', 'si-backup', { cls: 'ghost sm' })}</form>${foot}`);
  const locked = SI.tries >= 3;
  return authPage(`<div class="ch"><h2 class="card-title">Sign in to DayDesk</h2><span class="sp"></span>${seg('si.at', [['monitor', 'Monitoring'], ['work', 'Work']], 'monitor')}</div><form class="cb stack" id="siform" novalidate>
    ${fld('Username or email', `<input class="inp" id="si-u" autocomplete="username" value="${esc(U['si.u'] ?? 'arjun.m')}">`)}
    ${fld('Password', `<input class="inp" id="si-p" type="password" autocomplete="current-password" placeholder="Any password except &quot;wrong&quot;">`)}
    <p class="small" id="si-err" style="color:var(--danger)">${locked ? 'Too many tries. Try again in 15 minutes. We\'ve emailed the account owner.' : SI.tries ? `Username or password is incorrect. ${3 - SI.tries} ${3 - SI.tries === 1 ? 'try' : 'tries'} left before a 15-minute wait.` : ''}</p>
    <button type="button" class="btn pri" data-act="si-pw" ${locked ? 'disabled' : ''}>Sign in</button>
    <div class="row">${btn('Forgot password?', 'si-forgot', { cls: 'ghost sm' })}${locked ? btn('Reset tries (demo)', 'si-reset', { cls: 'ghost sm' }) : ''}</div></form>${foot}`);
} });
Object.assign(ACT, {
  'si-pw': () => { const u = document.getElementById('si-u').value.trim().toLowerCase(), pw = document.getElementById('si-p').value; U['si.u'] = u;
    const p = D.people.find(x => x.active && (x.u === u || (x.email && x.email === u)) && (x.work || ['sa', 'admin', 'manager', 'branchmgr', 'viewonly'].includes(x.role)));
    if (!p || pw === 'wrong' || !pw) { SI.tries++; render(); if (SI.tries >= 3) toast('Prototype: an email went to the account owner about 3 wrong passwords'); return; }
    SI.user = p; if (p.twofa) { SI.step = '2fa'; render(); } else finishSignIn(); },
  'si-code': () => { const v = document.getElementById('si-code').value.trim(); if (v === '482913') return finishSignIn(); SI.codeTries++; render(); },
  'si-backup': () => toast('Backup codes are set up on first sign-in (prototype)'),
  'si-forgot': () => toast('If that username exists, a reset link has been emailed.'),
  'si-reset': () => { SI.tries = 0; render(); },
  'si-back': () => { S.signedIn = 1; save(); location.hash = 'demo-signin'; }
});
const finishSignIn = () => { const p = SI.user; S.user = p.id; S.signedIn = 1; S.notesRead = 0; save(); Object.assign(SI, { step: 'pw', tries: 0, codeTries: 0 });
  const wantMon = ui('si.at', 'monitor') === 'monitor'; location.hash = wantMon && can('mon') ? 'mon-home' : home(); toast(`Signed in as ${p.name}${wantMon && !can('mon') ? ' · Monitoring is not part of this role, so Work opened' : ''}`); };
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.closest('#siform') && e.target.tagName === 'INPUT') { e.preventDefault(); const b = document.querySelector('#siform .btn.pri'); b && b.click(); } });

route('invite', { bare: true, title: 'Accept invitation', f: () => authPage(`<div class="ch"><h2 class="card-title">Welcome to DayDesk</h2></div><form class="cb stack" id="siform" novalidate><p class="small">You've been invited as <b>Super Admin</b> of <b>Demo Exports Private Limited</b>. Your User ID is <span class="mono">40128301</span>; it never changes.</p>
  ${fld('Username', `<input class="inp" id="iv-u" value="arjun.m">`, 'Unique across all of DayDesk. You can change it later.')}${fld('New password', `<input class="inp" id="iv-p" type="password" placeholder="At least 12 characters">`)}<p class="small" id="iv-err" style="color:var(--danger)"></p>
  <button type="button" class="btn pri" data-act="iv-go">Set password and continue</button><p class="small muted">Next you'll set up two-factor (required for Super Admin), then the first-login checklist opens.</p></form><div class="row" style="border-top:1px solid var(--line);padding:10px 16px">${btn('Back to the prototype', 'si-back', { cls: 'sm ghost' })}</div>`) });
ACT['iv-go'] = () => { const u = document.getElementById('iv-u').value.trim(), p = document.getElementById('iv-p').value, e = document.getElementById('iv-err');
  if (D.people.some(x => x.u === u && x.id !== '40128301')) { e.textContent = 'That username is taken. Try another.'; return; }
  if (p.length < 12) { e.textContent = 'Use at least 12 characters.'; return; }
  SI.user = person('40128301'); SI.step = '2fa'; location.hash = 'sign-in'; toast('Password set. Now the two-factor code.'); };
route('invite-expired', { bare: true, title: 'Invitation expired', f: () => authPage(`<div class="ch"><h2 class="card-title">${ic('clock', 14)} This invitation has expired</h2></div><div class="cb stack"><p>Invitations last 7 days. Ask your company's Super Admin or Admin to send a new one.</p><div class="row">${btn('Go to sign-in', 'si-open', { cls: 'pri sm', data: 'data-v="sign-in"' })}${btn('Back to the prototype', 'si-back', { cls: 'sm ghost' })}</div></div>`) });

/* ================= Coverage map ================= */
const SEC = { A: 'Getting a customer set up', B: 'PCs and the program', C: 'What is captured', D: 'Seeing what happened', E: 'Rules and alerts', F: 'Work', G: 'Task timer and check', H: 'Billing', I: 'Reports', J: 'Security, sign-in, settings' };
route('demo-coverage', { area: 'demo', title: 'PRD coverage map', states: false, f: () => {
  const f = ui('cov.f', 'all'); const rows = D.stories.filter(s => f === 'all' || s[0][0] === f).sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }));
  return pageHead({ over: 'Prototype', title: 'PRD coverage map', desc: 'Every version 1 user story in the PRD and the screen that shows it. Click a row to open the screen.' }) +
  `<div class="stack">${kpis([{ l: 'Version 1 stories', v: D.stories.length, n: 'PRD v5 §6' }, { l: 'Mapped to a screen', v: D.stories.length, n: 'All of them' }, { l: 'Version 2 stories', v: 11, n: 'Not shown, by design' }, { l: 'Stage 3 tests', v: '7 / 7', n: 'All passed · nothing held back' }])}
  ${chips('cov.f', [['all', 'All'], ...Object.keys(SEC).map(k => [k, `${k} · ${SEC[k]}`])], 'all')}
  ${panel(`Stories <span class="ts">${rows.length}</span>`, table([{ h: 'ID' }, { h: 'Story', w: 1 }, { h: 'Section' }, { h: 'Screen' }], rows.map(s => [`<span class="mono">${s[0]}</span>`, esc(s[1]), esc(SEC[s[0][0]]), /^(pa-|customer-)/.test(s[2]) ? '<span class="small muted">Product Admin Console (separate site, not in this prototype)</span>' : `<a href="#${s[2]}">${esc((R[s[2].replace(/^(person|pc|loc|area|task|project|report|customer|team)-.*/, '$1')] || {}).title || s[2])}</a>`]), { href: rows.map(s => /^(pa-|customer-)/.test(s[2]) ? '' : s[2]) }), { flush: 1 })}
  ${panel('Version 2: not in this prototype', `<p class="small">Remote lock or control (D7), office vs remote compare (D9), focus/meeting/AI-tool reports (D16), leaderboard (D20), focus mode (E4), nudge (E7), workflow and SLA (F9), planning and capacity (F10), invoices, quotes, expenses, collections (H4), AI digest (I4), office-address sign-in limit (J4).</p>`)}</div>`;
} });

/* ================= About ================= */
route('demo-about', { area: 'demo', title: 'About this prototype', states: false, f: () => pageHead({ over: 'Prototype', title: 'About this prototype', desc: 'A clickable front end only. No server, no real data. Changes are saved in this browser; reset from View as.' }) +
  `<div class="stack">
  ${panel('Status', `<p><b>PRD v5.1 approved; Stage 3 (Technical Feasibility &amp; POC) gate ready: all 7 tests passed.</b></p><p class="small muted" style="margin-top:6px">This prototype is the screen reference for Stage 4 (Branding &amp; UI/UX Design). The built product should match it.</p>`)}
  ${panel('Design system', `<p class="small">Console design system used as-is (tokens.css, console.css, icons). Only the DayDesk mark comes from the older brand pack; its fonts and its credit line are not used, and its "no hidden mode" line is overridden by Background mode (PRD B5).</p>`)}
  ${panel('What I added to the design system', table(['#', 'Addition', 'Built from'], [
    ['A1', 'Shell glue: main column, "View as" button, bell count dot, page banners', 'Shell tokens, existing badge and banner styles'],
    ['A2', 'Loading skeleton blocks (respects reduced motion)', 'Sunken surface, line colour'],
    ['A3', 'Rules editor: numbered blocks, type cards, action rows, live summary', 'Card, chip, switch and line tokens'],
    ['A4', 'Legend swatches for productive, neutral, unproductive, idle, private, not captured', 'Status and chart tokens'],
    ['A5', 'Screenshot placeholder tiles and grid, blurred state, time stamp', 'Surface, line, mono font'],
    ['A6', 'Live view wall tiles, stage with cursor, fallback label', 'Shell colours, accent live dot'],
    ['A7', 'Hour scrubber grid for screenshots', 'Line, accent for selected hour'],
    ['A8', 'Permission matrix table', 'Existing table'],
    ['A9', 'Pretend Windows desktop and pop-ups', 'Shell colours, raised surface, pop-up shadow token'],
    ['A10', 'Sign-in layout (dark brand side, light form side)', 'Shell and canvas tokens'],
    ['A11', 'Small parts: colour swatch, pill list, running-task bar, calendar, phone frame, coverage list, org chart lines', 'Existing tokens only'], ['A12', 'Settings home: topic cards with search', 'Card and list tokens'], ['A13', 'Shared scope picker: Include and Except chip rows, picker tabs, live count', 'Chip, tab and line tokens']
  ].map(r => [`<span class="mono">${r[0]}</span>`, r[1], `<span class="small muted">${r[2]}</span>`])), { flush: 1 })}
  ${panel('Fake company', `<p class="small">Demo Exports Private Limited · 31 people, 4 locations (Head Office Kochi, Port Office, Warehouse Aluva, Mumbai Branch), 30 PCs covering every PC set-up, about 70 tasks across 9 projects. Every name, number and client is invented. Demo clock: Tue 22 Dec 2026, 11:40 IST.</p>`)}</div>` });

/* ================= Product Admin Console (A1, A7, A8, A11, B8) ================= */
const isPA = () => S.user === 'PA';
const paDeny = t => pageHead({ title: t }) + `<div class="card"><div class="empty">${ic('shield', 20)}<p style="margin-top:8px">The Product Admin Console is for DayDesk's own team. Switch to Asha Varghese in View as.</p><div style="margin-top:12px">${btn('View as Asha Varghese', 'view-as', { cls: 'pri sm', data: 'data-id="PA"' })}</div></div></div>`;
AREAS.pa = () => ({ title: 'Product Admin Console', sub: 'product.admin.console.daydesk.in', sections: [
  { label: 'Customers', items: [nItem('pa-customers', 'All customers', 'building', D.customers.length), nItem('pa-seats', 'Seat requests', 'chip', D.seatReq.filter(s => s.state.startsWith('Waiting')).length || '')] },
  { label: 'Product', items: [nItem('pa-banners', 'Announcement banners', 'bell'), nItem('pa-rollout', 'Program updates', 'upload'), nItem('pa-support', 'Support access', 'shield')] }
] });
const paidBadge = c => c.locked ? badge('danger', 'Locked · ' + c.paid) : /Overdue/.test(c.paid) ? badge('danger', c.paid) : /Grace/.test(c.paid) ? badge('warning', c.paid) : badge('success', c.paid);
const supportOf = c => c.id === D.org.orgId ? (S.cfg.support ? 'On until ' + S.cfg.supportUntil : 'Off') : c.support;
route('pa-customers', { area: 'pa', title: 'Customers', ok: isPA, deny: () => paDeny('Customers'), error: "Couldn't load customers. Retry.", empty: ['No customers yet.', ['New customer', 'pa-new']],
  f: () => { const cs = D.customers; return { head: pageHead({ over: 'Product Admin Console', title: 'Customers', desc: 'Every customer account: plan, seats, paid status, PCs reporting, storage, live-view hours and program versions.', actions: btn('New customer', 'pa-new', { cls: 'pri', icn: 'plus' }) }),
    body: `<div class="stack">${kpis([{ l: 'Customers', v: cs.length }, { l: 'PCs reporting', v: cs.reduce((s, c) => s + c.reporting, 0), n: 'of ' + cs.reduce((s, c) => s + c.pcs[0], 0) + ' with seats' }, { l: 'Overdue or grace', v: cs.filter(c => !/^Paid/.test(c.paid)).length, mk: 'warning' }, { l: 'Locked', v: cs.filter(c => c.locked).length, mk: 'danger' }])}
    ${panel('All customers', table([{ h: 'Customer' }, { h: 'Customer ID' }, { h: 'Plan' }, { h: 'PC seats', r: 1 }, { h: 'Work seats', r: 1 }, { h: 'Paid' }, { h: 'Reporting', r: 1 }, { h: 'Storage', r: 1 }, { h: 'Live view this month', r: 1 }, { h: 'Program versions' }],
      cs.map(c => [`<b>${esc(c.name)}</b>`, `<span class="mono">${c.id}</span>`, esc(c.plan), `${c.pcs[0]} / ${c.pcs[1]}`, `${c.work[0]} / ${c.work[1]}`, paidBadge(c), c.reporting, c.storage, c.live, `<span class="mono small">${esc(c.vers)}</span>`]), { href: cs.map(c => 'customer-' + c.id) }), { flush: 1 })}
    <p class="note">Product Admin sees activity, settings and reports (each access is in the customer's audit trail). Live view never. Screenshots and recordings only while the customer's Super Admin has support access on.</p></div>` }; } });
ACT['pa-new'] = () => modal({ title: 'New customer', sub: 'Sends an invitation to the Super Admin', size: 'md', body: `${fld('Company name', inp('cn', '', 'For example: Lakeview Traders Private Limited'))}${fld('Plan', sel('plan', ['Monitoring + Work', 'Monitoring', 'Work'], 'Monitoring + Work'))}
  <div class="row" style="gap:12px">${fld('PC seats', inp('pcs', '10', '', 'number'))}${fld('Work seats', inp('ws', '10', '', 'number'))}</div>${fld('Price', sel('price', [['list', 'List price · ₹750 per PC, ₹150 per Work user, per month'], ['custom', 'Custom price']], 'list'))}${fld('Custom price per PC per month (₹)', inp('cp', '', 'Only for a custom price', 'number'), 'Below ₹320 per PC we only warn; running cost is about that.')}${fld("Super Admin's email", inp('em', '', 'name@company.example', 'email'), 'Usernames and emails are unique across all of DayDesk.')}`,
  okLabel: 'Create and invite', ok: () => { const cn = fval('cn'), em = fval('em').toLowerCase();
    if (!cn) return ferr('cn', 'Enter the company name.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return ferr('em', 'Enter a valid email.');
    if (D.people.some(p => p.email === em) || em === 'owner@harbourline.example') return ferr('em', "Couldn't create the customer: this email is already used. Use another email.");
    if (fval('price') === 'custom' && +fval('cp') && +fval('cp') < 320) toast('Warning: custom price is below running cost. Saved anyway.');
    const id = String(4820250000 + Math.floor(Math.random() * 9999)); D.customers.push({ id, name: cn, plan: fval('plan'), pcs: [0, +fval('pcs') || 0], work: [0, +fval('ws') || 0], paid: 'Paid', reporting: 0, storage: '0 GB', live: '—', vers: '—', locked: 0, support: 'Off' }); commit(); setTimeout(() => toast(`Customer created. Invitation sent to ${em}`), 50); } });
route('customer', { area: 'pa', title: 'Customer', key: () => 'pa-customers', ok: isPA, deny: () => paDeny('Customer'), crumb: ['Customers'], f: id => {
  const c = D.customers.find(x => x.id === id); if (!c) return { head: pageHead({ title: 'Customer not found', back: ['pa-customers', 'Customers'] }), body: '' };
  const sup = supportOf(c), supOn = /^On/.test(sup);
  return { head: pageHead({ back: ['pa-customers', 'Customers'], over: `Customer <span class="mono">${c.id}</span>`, title: esc(c.name), desc: esc(c.plan), actions: `${/^Paid/.test(c.paid) ? '' : btn('Mark paid', 'pa-paid', { cls: 'pri', data: `data-id="${c.id}"` })}${c.locked ? btn('Unlock', 'pa-lock', { data: `data-id="${c.id}" data-v="0"` }) : btn('Lock', 'pa-lock', { cls: 'danger', data: `data-id="${c.id}" data-v="1"` })}` }),
    body: `<div class="stack">${kpis([{ l: 'PC seats used', v: `${c.pcs[0]} / ${c.pcs[1]}` }, { l: 'Work seats used', v: `${c.work[0]} / ${c.work[1]}` }, { l: 'PCs reporting', v: c.reporting }, { l: 'Storage used', v: c.storage }])}
    <div class="hgrid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px">
    ${panel('Account', `${setrow('Paid status', esc(c.paid), paidBadge(c))}${setrow('Monthly price', 'List price', `<span class="mono">${inr(c.pcs[1] * 750 + c.work[1] * 150)}</span>`)}${setrow('Live-view hours this month', 'Relay cost watch', `<span class="mono">${c.live}</span>`)}${setrow('Program versions', 'PCs per version', `<span class="mono small">${esc(c.vers)}</span>`)}`)}
    ${panel('Look inside (audit-logged)', `${setrow('Activity, settings and reports', 'Allowed. Each opening is written to the customer\'s audit trail.', btn('Open activity summary', 'pa-peek', { cls: 'sm', data: `data-id="${c.id}"` }))}${setrow('Screenshots and recordings', supOn ? `Support access ${esc(sup)}` : 'Media is locked. Ask the customer\'s Super Admin to switch on support access.', btn(supOn ? 'Open media' : 'Locked', 'pa-media', { cls: 'sm', icn: supOn ? 'capture' : 'lock', data: `data-id="${c.id}"` }))}${setrow('Live view', 'Never available to the Product Admin.', badge('offline', 'Not available'))}`)}</div></div>` };
} });
Object.assign(ACT, {
  'pa-paid': a => { const c = D.customers.find(x => x.id === a.dataset.id); c.paid = 'Paid'; c.locked = 0; commit(); rerender(); toast(`${c.name} marked paid and unlocked`); },
  'pa-lock': a => { const c = D.customers.find(x => x.id === a.dataset.id), v = +a.dataset.v; modal({ title: v ? 'Lock this customer?' : 'Unlock this customer?', body: `<p>${v ? `Everyone at <b>${esc(c.name)}</b> sees the lock screen. PCs keep capturing for 15 days, then stop.` : `<b>${esc(c.name)}</b> gets full access back within 1 minute.`}</p>`, danger: v, okLabel: v ? 'Lock' : 'Unlock', ok: () => { c.locked = v; commit(); setTimeout(() => toast(v ? 'Customer locked' : 'Customer unlocked'), 50); } }); },
  'pa-peek': a => { const c = D.customers.find(x => x.id === a.dataset.id); if (c.id === D.org.orgId) D.audit.unshift([stamp(), 'DayDesk support (Product Admin)', 'Support access', 'Opened activity summary (no media)']); commit(); drawer('Activity summary · ' + esc(c.name), `<div class="stack">${kpis([{ l: 'PCs reporting', v: c.reporting }, { l: 'Avg worked yesterday', v: hm(412) }, { l: 'Alerts this week', v: 37 }])}<p class="note">Recorded in ${esc(c.name)}'s audit trail.</p></div>`, 'Read only'); },
  'pa-media': a => { const c = D.customers.find(x => x.id === a.dataset.id); if (!/^On/.test(supportOf(c))) return modal({ title: 'Media is locked', body: `<p>Ask the customer's Super Admin to switch on support access. It lasts 24 hours and can be ended early.</p>`, foot: btn('OK', 'close', { cls: 'pri' }) });
    if (c.id === D.org.orgId) { D.audit.unshift([stamp(), 'DayDesk support (Product Admin)', 'Support access', 'Opened screenshots of PC-014 (support access on)']); commit(); }
    modal({ title: 'Screenshots · support access', sub: 'Every view is in the customer\'s audit trail', size: 'lg', body: `<div class="shots">${['Inbox', 'Price list Jan 2027.xlsx', 'Day book', 'Shipping bill'].map((t, i) => shot(t, ['Microsoft Outlook', 'Microsoft Excel', 'Tally Prime', 'ICEGATE'][i], { t: clock(600 + i * 10) })).join('')}</div>`, foot: btn('Close', 'close', { cls: 'pri' }) }); }
});
route('pa-seats', { area: 'pa', title: 'Seat requests', ok: isPA, deny: () => paDeny('Seat requests'), empty: ['No seat requests.', null], f: () => ({ head: pageHead({ over: 'Product Admin Console', title: 'Seat requests', desc: 'Customers ask for more PC or Work seats. Extra PCs wait with no capture until a seat is approved.' }),
  body: panel('Requests', table([{ h: 'Request' }, { h: 'Customer' }, { h: 'Asked by' }, { h: 'When' }, { h: 'PCs', r: 1 }, { h: 'Work users', r: 1 }, { h: 'State' }, { h: '' }], D.seatReq.map(s => [`<span class="mono">${s.id}</span>`, 'Demo Exports Private Limited', esc(nm(s.by)), `<span class="mono">${s.at}</span>`, s.pcs, s.work, s.state.startsWith('Waiting') ? badge('warning', s.state) : s.state === 'Declined' ? badge('offline', s.state) : badge('success', s.state), s.state.startsWith('Waiting') ? `<div class="row">${btn('Approve', 'pa-seat', { cls: 'pri sm', data: `data-id="${s.id}" data-v="1"` })}${btn('Decline', 'pa-seat', { cls: 'sm', data: `data-id="${s.id}" data-v="0"` })}</div>` : ''])), { flush: 1 }) }) });
ACT['pa-seat'] = a => { const s = D.seatReq.find(x => x.id === a.dataset.id); if (+a.dataset.v) { s.state = 'Approved'; D.org.pcSeats += s.pcs; D.org.workSeats += s.work; D.customers[0].pcs[1] += s.pcs; let n = s.pcs; D.pcs.filter(pc => pc.seat === 'waiting').forEach(pc => { if (n-- > 0) { pc.seat = 'ok'; pc.status = 'online'; } }); toast(`${s.id} approved · ${s.pcs} PC seats added. Waiting PCs start capturing.`); } else { s.state = 'Declined'; toast(`${s.id} declined. The customer's Super Admin is emailed.`); } commit(); rerender(); };
route('pa-banners', { area: 'pa', title: 'Announcement banners', ok: isPA, deny: () => paDeny('Banners'), error: "Couldn't publish the banner.", empty: ['No banners.', ['New banner', 'pa-banner-new']], f: () => ({ head: pageHead({ over: 'Product Admin Console', title: 'Announcement banners', desc: 'Shown at the top of every page for all or chosen customers until the end date or until the user closes it. Newest on top.', actions: btn('New banner', 'pa-banner-new', { cls: 'pri', icn: 'plus' }) }),
  body: panel('Banners', table([{ h: 'Message', w: 1 }, { h: 'Customers' }, { h: 'From' }, { h: 'Until' }, { h: 'Showing' }], D.banners.map(b => [esc(b.text), esc(b.to), `<span class="mono">${b.from}</span>`, `<span class="mono">${b.till}</span>`, sw(b.on, 'pa-banner-on', `data-id="${b.id}"`, 'Showing')])), { flush: 1 }) }) });
ACT['pa-banner-new'] = () => modal({ title: 'New banner', size: 'md', body: `${fld('Message', `<textarea class="inp" name="tx" rows="3" placeholder="For example: New in DayDesk: weekly scorecard emails."></textarea>`)}${fld('Show to', sel('to', ['All customers', ...D.customers.map(c => c.name)], 'All customers'))}<div class="row" style="gap:12px">${fld('From', inp('fr', '22 Dec'))}${fld('Until', inp('tl', '31 Dec'))}</div>`, okLabel: 'Publish', ok: () => { const tx = fval('tx'); if (tx.length < 5) return ferr('tx', 'Write the message.'); D.banners.unshift({ id: 'BN-' + (10 + D.banners.length), text: tx, to: fval('to'), from: fval('fr'), till: fval('tl'), on: 1 }); commit(); setTimeout(() => toast('Banner published'), 50); } });
ACT['pa-banner-on'] = a => { const b = D.banners.find(x => x.id === a.dataset.id); b.on = a.checked ? 1 : 0; commit(); toast(b.on ? 'Banner showing' : 'Banner ended'); };
route('pa-rollout', { area: 'pa', title: 'Program updates', ok: isPA, deny: () => paDeny('Program updates'), f: () => { const r = D.rollout, paused = /paused/i.test(r.state), all = r.share === '100%';
  return { head: pageHead({ over: 'Product Admin Console', title: 'Program updates', desc: 'Each new PC program version goes to 5% of PCs first, then to everyone after a clean day. A crash spike stops it automatically.' }),
    body: `<div class="stack">${paused ? `<div class="ban danger">${mk('danger')}<span class="sp"><b>Rollout paused: crash rate above limit.</b> Product Admin alerted.</span>${btn('Resume on 5%', 'ro-resume', { cls: 'sm' })}</div>` : ''}
    ${kpis([{ l: 'New version', v: `<span class="mono">${r.ver}</span>` }, { l: 'Share of PCs', v: r.share }, { l: 'PCs on it', v: r.pcs }, { l: 'Crash rate', v: r.crash, mk: paused ? 'danger' : 'success' }])}
    ${panel('Rollout', `${setrow('State', esc(r.state), paused ? badge('danger', 'Paused') : all ? badge('success', 'Everyone') : badge('warning', 'Staged'))}<div class="row" style="margin-top:12px">${!all && !paused ? btn('Send to all PCs now', 'ro-all', { cls: 'pri sm' }) : ''}${!paused && !all ? btn('Pause', 'ro-pause', { cls: 'sm' }) : ''}${!paused ? btn('Simulate a crash spike', 'ro-crash', { cls: 'sm ghost' }) : ''}</div>`)}
    ${panel('Versions by customer', table(['Customer', 'Versions (PCs)'], D.customers.filter(c => c.vers !== '—').map(c => [esc(c.name), `<span class="mono small">${esc(c.vers)}</span>`])), { flush: 1 })}</div>` }; } });
Object.assign(ACT, {
  'ro-all': () => modal({ title: 'Send 1.4.3 to all PCs?', body: '<p>The clean day ends 23 Dec 10:00. Sending early skips the safety wait.</p>', okLabel: 'Send to all', ok: () => { Object.assign(D.rollout, { share: '100%', pcs: 4310, state: 'Sent to all PCs · 22 Dec' }); commit(); } }),
  'ro-pause': () => { D.rollout.state = 'Paused by Product Admin'; commit(); rerender(); toast('Rollout paused'); },
  'ro-crash': () => { Object.assign(D.rollout, { crash: '3.8%', state: 'Rollout paused: crash rate above limit (3.8% > 1%)' }); commit(); rerender(); toast('Rollout stopped automatically'); },
  'ro-resume': () => { Object.assign(D.rollout, { crash: '0.2%', state: 'Running on 5% · clean day restarts' }); commit(); rerender(); toast('Rollout resumed on 5%'); }
});
route('pa-support', { area: 'pa', title: 'Support access', ok: isPA, deny: () => paDeny('Support access'), f: () => ({ head: pageHead({ over: 'Product Admin Console', title: 'Support access', desc: "A customer's Super Admin switches this on for 24 hours. Without it: activity, settings and reports only. Never live view." }),
  body: panel('Customers', table([{ h: 'Customer' }, { h: 'Support access' }, { h: '' }], D.customers.map(c => { const s = supportOf(c), on = /^On/.test(s); return [esc(c.name), on ? badge('success', s) : badge('offline', 'Off'), btn(on ? 'Open media' : 'Media locked', 'pa-media', { cls: 'sm', icn: on ? 'capture' : 'lock', data: `data-id="${c.id}"` })]; })), { flush: 1 }) + `<p class="note" style="margin-top:12px">To try it for Demo Exports: View as Arjun Menon, open Monitor or Work, then Organisation → Account → Support access, and switch it on, then come back here.</p>` }) });
}

/* ================= Settings module + shared sections (owner requests 21 Dec) =================
   The rail holds only Monitor and Work. Each module's sidebar keeps Reports, My account and ONE Settings link.
   Settings opens its own neat area: a hub page grouped by topic, and its own sidebar while you are inside it. */
{
  const BASE = { mon: AREAS.mon, work: AREAS.work };
  const visIn = (t, r) => t.sections.some(s => (s.items || []).some(it => it && it.r === r));
  /* [route, label, icon, one-line description, where its permission check lives] */
  /* Settings menu per standard §8 (owner 22 Dec, Q9): Master Settings, Rule Settings, Audit Trail, with module sub-labels.
     Labels are fixed English. Set-up checklist and spreadsheet import live outside Settings (module Account section). */
  const SETTINGS = [
    ['Master Settings', 'layers', 'Your organisation, subscription, the five Masters and team lists.', [
      ['set-org', 'Organisation Profile', 'building', 'Name, Organisation ID, GSTIN, sites, export and handover', 'ok'],
      ['set-subscription', 'Subscription', 'receipt', 'Plan, seats used, request more seats', 'org'],
      ['set-locations', 'Location Master', 'building', 'Locations and the Areas inside them', 'org'],
      ['set-users', 'User Master', 'user', 'People, contact details, reporting manager, viewing scope', 'org'],
      ['set-roles', 'Role Master', 'shield', 'Add and change roles: rights, mode, two-factor', 'org'],
      ['set-templates', 'Template Master', 'mail', 'Push, email and SMS wording; task and project templates', 'ok'],
      ['set-terms', 'Terminology Master', 'tag', 'Rename Location, Area, Team, Project and Task on screens', 'org'],
      ['set-teams', 'Teams', 'users', 'Managers\' teams and the shift each team follows', 'org']]],
    ['Master Settings · Monitoring', 'screen', 'Lists used by monitoring.', [
      ['mon-profiles', 'Productivity Profiles', 'sliders', 'Which apps and sites count as productive, per company or team', 'mon']]],
    ['Master Settings · Work', 'board', 'Lists used by the Work module.', [
      ['work-fields', 'Fields, Task Types and Skills', 'sliders', 'Custom fields, neutral task types, dependencies', 'work'],
      ['work-rates', 'Rates and Currencies', 'receipt', 'Billing rates per person, role or project', 'work']]],
    ['Rule Settings · General', 'settings', 'Company-wide switches, limits and connections.', [
      ['set-company', 'Company Defaults', 'settings', 'Idle, timers, rounding, manager reach, capture switches', 'org'],
      ['set-security', 'Security and Sign-in', 'key', 'Two-factor per role, wrong-password emails', 'org'],
      ['set-retention', 'Data Retention', 'history', 'How long each kind of data is kept', 'org'],
      ['set-notifications', 'Notifications', 'bell', 'Which alerts go out instantly or in the daily summary', 'org'],
      ['set-mcp', 'AI Connector (MCP)', 'link', 'Let people connect their own AI assistant', 'org'],
      ['set-support', 'Support Access', 'shield', 'Let DayDesk support open media for 24 hours', 'org']]],
    ['Rule Settings · Monitoring', 'bolt', 'What is captured and what happens when something occurs on a PC.', [
      ['mon-capture', 'Capture Settings', 'capture', 'Screenshots, recordings and other captures at 4 levels', 'mon'],
      ['mon-rules', 'Rules', 'bolt', 'Watch for something on a PC, then capture, warn or notify', 'mon'],
      ['mon-alertrules', 'Alert Rules', 'bell', 'What raises an alert and who gets it', 'mon'],
      ['mon-shifts', 'Shifts and Breaks', 'clock', 'Working hours, grace time and break limits', 'mon']]],
    ['Audit Trail', 'document', 'Every setting change, view and export, kept 5 years.', [
      ['set-audit', 'Audit Trail', 'document', 'Who changed, viewed or exported what, and when', 'org']]]
  ];
  const allowed = it => { if (!me() || myRole().base === 'employee') return false; if (it[4] === 'ok') return !!(R[it[0]] && R[it[0]].ok()); const src = it[4] === 'org' ? AREAS.org() : BASE[it[4]](); return visIn(src, it[0]); };
  const groups = () => SETTINGS.map(([g, icn, d, items]) => [g, icn, d, items.filter(allowed)]).filter(g => g[3].length);
  const MOVED = new Set(SETTINGS.flatMap(g => g[3]).filter(it => it[4] !== 'org').map(it => it[0]).concat('work-templates'));
  const hasSettings = () => !!me() && groups().length > 0;
  window.hasSettings = hasSettings;
  const modName = () => (S.mod === 'work' ? 'Work' : 'Monitor');

  /* Settings pages live in the 'settings' area with a "Settings › group" crumb. */
  SETTINGS.forEach(([g, , , items]) => items.forEach(([r, label]) => { if (R[r]) { R[r].area = 'settings'; R[r].crumb = ['Settings', ...g.split(' · ')]; R[r].title = label; } }));
  ['set-export', 'set-handover'].forEach(r => { if (R[r]) { R[r].area = 'settings'; R[r].crumb = ['Settings', 'Master Settings', 'Organisation Profile']; } });

  const shared = () => {
    const out = [];
    if (can('reports')) out.push({ label: 'Reports', items: AREAS.rep().sections[0].items });
    const mine = AREAS.me().sections[0].items.filter(Boolean);
    const setup = can('masters') === 'E' ? [nItem('set-checklist', 'Set-up checklist', 'checkbox', Object.values(S.checklist).filter(v => !v).length || ''), nItem('set-import', 'Import from spreadsheet', 'upload')] : [];
    out.push({ label: 'Account', items: mine.concat(setup, hasSettings() ? [nItem('set-home', 'Settings', 'settings')] : []) });
    return out;
  };
  /* Sidebar order (owner 21 Dec): most-used first, rare logs folded away, Reports and Account last. */
  const LAYOUT = {
    mon: [['Overview', ['mon-home', 'mon-now', 'mon-alerts', 'mon-live']], ['People', ['mon-people', 'mon-insights', 'mon-targets', 'mon-input']], ['Screens', ['mon-shots', 'mon-recordings', 'mon-ocr']], ['PCs', ['mon-pcs', 'mon-uninstall']], ['By location', 'Places', 1], ['Other logs', ['mon-print', 'mon-devices', 'mon-network', 'mon-location', 'mon-signins'], 1], ['Reports'], ['Account']],
    work: [['Overview', ['work-home', 'work-my']], ['Projects and tasks', ['work-projects', 'work-tasks', 'work-recurring']], ['Project list', 'Projects'], ['Time', ['work-timesheets', 'work-eod', 'work-untagged', 'work-check', 'work-estimates']], ['Clients and billing', ['work-clients', 'work-budgets']], ['People', ['work-org']], ['Reports'], ['Account']]
  };
  const layout = (k, secs) => {
    const items = {}; secs.forEach(s => (s.items || []).forEach(it => { if (it && !(R[it.r] && R[it.r].ok && !R[it.r].ok())) items[it.r] = it; /* §9.1: no link to a page the role can't open */ }));
    const used = new Set(), out = [];
    LAYOUT[k].forEach(([label, what, closed]) => {
      if (what === undefined) { const s = secs.find(x => x.label === label); if (s) { out.push(s); (s.items || []).forEach(it => it && used.add(it.r)); } return; }
      if (typeof what === 'string') { const s = secs.find(x => x.label === what && x.groups); if (s) out.push(Object.assign({}, s, { label, closed: !!closed })); return; }
      const list = what.filter(r => items[r]).map(r => { used.add(r); return items[r]; }); if (list.length) out.push({ label, items: list, closed: !!closed });
    });
    const rest = Object.values(items).filter(it => !used.has(it.r)); if (rest.length) out.splice(out.length - 2, 0, { label: 'More', items: rest });
    return out;
  };
  ['mon', 'work'].forEach(k => { AREAS[k] = () => { const t = BASE[k]();
    const secs = t.sections.map(s => s.items ? Object.assign({}, s, { items: s.items.filter(it => !(it && MOVED.has(it.r))) }) : s).filter(s => !s.items || s.items.filter(Boolean).length);
    return Object.assign({}, t, { sections: layout(k, secs.concat(shared())) }); }; });

  AREAS.settings = () => ({ title: 'Settings', sub: D.org.name, sections: [
    { label: 'Settings', items: [nItem(S.mod === 'work' ? 'work-home' : 'mon-home', 'Back to ' + modName(), 'chevron-left'), nItem('set-home', 'All settings', 'grid')] },
    ...groups().map(([g, , , items]) => ({ label: g, items: items.map(it => nItem(it[0], it[1], it[2])) }))] });

  route('set-home', { area: 'settings', title: 'Settings', states: false, ok: hasSettings, right: 'Settings', f: () => pageHead({ title: 'Settings', desc: `Everything that sets up how DayDesk works for ${esc(D.org.name)}. You only see what your role allows.`, actions: `<label class="hsearch" style="background:var(--surface);border-color:var(--line-strong);width:280px;max-width:100%"><span style="display:contents">${ic('search', 14)}</span><input id="set-q" placeholder="Find a setting" aria-label="Find a setting" style="color:var(--ink)"></label>` }) +
    `<div class="setgrid">${groups().map(([g, icn, d, items]) => `<section class="card setcard" data-g="${esc(g)}"><div class="ch"><h2 class="card-title">${ic(icn, 14)} ${esc(g)}</h2></div><p class="small muted setdesc">${esc(d)}</p><div class="cb flush">${items.map(it => `<a class="li setitem" href="#${it[0]}" data-s="${esc((it[1] + ' ' + it[3]).toLowerCase())}"><span class="ic">${ic(it[2], 14)}</span><div class="bd"><b>${esc(it[1])}</b><p>${esc(it[3])}</p></div>${ic('chevron-right', 14)}</a>`).join('')}</div></section>`).join('')}</div><p class="empty" id="set-none" hidden>No setting matches.</p>` });
  document.addEventListener('input', e => { if (e.target.id !== 'set-q') return; const q = e.target.value.toLowerCase().trim(); let any = 0;
    document.querySelectorAll('.setcard').forEach(c => { let n = 0; c.querySelectorAll('.setitem').forEach(a => { const on = !q || a.dataset.s.includes(q) || c.dataset.g.toLowerCase().includes(q); a.hidden = !on; n += on; }); c.hidden = !n; any += n; });
    document.getElementById('set-none').hidden = !!any; });

  /* Prototype tools sit in the "View as" drawer. */
  const v0 = ACT.viewas;
  ACT['upd-show'] = () => { U.upd = 1; closeAll(); rerender(); };
  ACT.viewas = () => { v0(); const db = document.querySelector('#drawer .db'); if (!db) return;
    db.insertAdjacentHTML('afterbegin', `<div class="overline" style="margin-bottom:6px">Prototype tools</div><div class="card" style="margin-bottom:16px"><div class="cb flush"><div class="li" data-act="upd-show">${ic('refresh')}<span class="sp">Show the "New update available" bar</span></div>${[['demo-pc', 'On the PC (pop-ups)', 'window'], ['demo-phone', 'Phone view', 'expand'], ['demo-lock', 'Non-payment lock', 'lock'], ['demo-signin', 'Sign-in and invitations', 'key'], ['demo-coverage', 'PRD coverage map', 'checkbox'], ['demo-about', 'About this prototype', 'document']].map(([r, l, i]) => `<div class="li" data-go="${r}" style="cursor:pointer"><span class="ic">${ic(i, 14)}</span><div class="bd"><b>${l}</b></div>${ic('chevron-right', 14)}</div>`).join('')}</div></div>`);
    const u = me();
    db.insertAdjacentHTML('afterbegin', `<div class="overline" style="margin-bottom:6px">Profile</div><div class="card" style="margin-bottom:16px"><div class="cb"><div class="row nw">${av(u || { name: 'Asha Varghese' })}<div class="sp"><b>${esc(u ? dn(u) : 'Asha')}</b><div class="small muted">${u ? esc(myRole().name) : 'Product Admin'}</div></div></div></div><div class="cb flush">${u ? `<div class="li" data-go="me-profile">${ic('user')}<span class="sp">My profile</span></div>` : ''}<div class="li" data-act="signout">${ic('sign-out')}<span class="sp">Sign Out</span></div></div></div>`); };
}
