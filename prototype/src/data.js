/* DayDesk prototype · fake data for "Demo Exports Private Limited".
   Every person, phone, address, PC and task here is invented. */
{
const rnd = (seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; })(20261222);
const pick = a => a[Math.floor(rnd() * a.length)];

const D = window.D = {};

D.org = { name: 'Demo Exports Private Limited', short: 'Demo Exports', orgId: '4820193756', plan: 'Monitoring + Work', pcSeats: 26, sharedSeats: 3, workSeats: 30, gstin: '32ABCDE1234F1Z5 (sample)', since: '02 Nov 2026', site: 'monitor.daydesk.in', work: 'work.daydesk.in' };

/* Demo clock: Tuesday 22 Dec 2026, Asia/Kolkata. "Yesterday" = Monday 21 Dec. */
D.days = [
  { k: 'd15', label: 'Tue 15 Dec', short: '15 Dec', dow: 'Tue', work: 1 },
  { k: 'd16', label: 'Wed 16 Dec', short: '16 Dec', dow: 'Wed', work: 1 },
  { k: 'd17', label: 'Thu 17 Dec', short: '17 Dec', dow: 'Thu', work: 1 },
  { k: 'd18', label: 'Fri 18 Dec', short: '18 Dec', dow: 'Fri', work: 1 },
  { k: 'd19', label: 'Sat 19 Dec', short: '19 Dec', dow: 'Sat', work: .5 },
  { k: 'd20', label: 'Sun 20 Dec', short: '20 Dec', dow: 'Sun', work: 0 },
  { k: 'd21', label: 'Mon 21 Dec', short: '21 Dec', dow: 'Mon', work: 1 },
  { k: 'd22', label: 'Tue 22 Dec (today)', short: '22 Dec', dow: 'Tue', work: 1, today: 1 }
];
D.yesterday = 'd21'; D.today = 'd22';

D.locs = [
  { id: 'ho', short: 'HO', name: 'Head Office', city: 'Kochi', addr: '4th Floor, Seaview Chambers, MG Road, Kochi 682011 (sample)', tz: 'Asia/Kolkata', phone: '+91 484 400 1100',
    areas: [{ id: 'ho-mgmt', name: 'Management' }, { id: 'ho-sales', name: 'Sales' }, { id: 'ho-pur', name: 'Purchase' }, { id: 'ho-acc', name: 'Accounts' }, { id: 'ho-mkt', name: 'Marketing' }, { id: 'ho-fd', name: 'Front Desk' }] },
  { id: 'port', short: 'Port', name: 'Port Office', city: 'Kochi port', addr: 'Unit 12, Harbour Trade Centre, Willingdon Island, Kochi 682003 (sample)', tz: 'Asia/Kolkata', phone: '+91 484 400 2200',
    areas: [{ id: 'port-doc', name: 'Documentation' }, { id: 'port-dis', name: 'Dispatch' }] },
  { id: 'wh', short: 'WH', name: 'Warehouse', city: 'Aluva', addr: 'Plot 7, Riverside Industrial Estate, Aluva 683101 (sample)', tz: 'Asia/Kolkata', phone: '+91 484 400 3300',
    areas: [{ id: 'wh-sto', name: 'Stores' }, { id: 'wh-dis', name: 'Dispatch' }, { id: 'wh-qc', name: 'Quality' }] },
  { id: 'mum', short: 'MUM', name: 'Mumbai Branch', city: 'Mumbai', addr: 'Office 506, Lakeview Business Park, Andheri East, Mumbai 400069 (sample)', tz: 'Asia/Kolkata', phone: '+91 22 4000 4400',
    areas: [{ id: 'mum-sales', name: 'Sales' }, { id: 'mum-acc', name: 'Accounts' }, { id: 'mum-fd', name: 'Front Desk' }] }
];

/* Roles (Role Master defaults, editable). Sensitive rights marked in core.js. */
D.roles = [
  { id: 'sa', name: 'Super Admin', base: 'sa', mode: 'Background', twofa: true, approver: 'Any Super Admin', sys: 1 },
  { id: 'admin', name: 'Admin', base: 'admin', mode: 'Interactive', twofa: true, approver: 'Any Super Admin', sys: 1 },
  { id: 'manager', name: 'Manager', base: 'manager', mode: 'Interactive', twofa: true, approver: 'Reporting manager', sys: 1 },
  { id: 'branchmgr', name: 'Branch Manager', base: 'manager', mode: 'Interactive', twofa: true, approver: 'Reporting manager', sys: 0, note: 'Copy of Manager with Live view switched on' },
  { id: 'employee', name: 'Employee', base: 'employee', mode: 'Interactive', twofa: false, approver: 'Reporting manager', sys: 1 },
  { id: 'viewonly', name: 'View Only', base: 'viewonly', mode: 'Background', twofa: false, approver: '—', sys: 1 }
];

/* People. u = username (product-wide, editable). id = 8-digit User ID (fixed). */
const P = [
  // id,        name,               title,                    role,        loc,   area,        teams,                 mode override, work, mon, email?
  ['40128301', 'Arjun Menon',       'Managing Director',      'sa',        'ho',  'ho-mgmt',  ['leadership'],         null,          1, 0],
  ['40128338', 'Divya Nair',        'Office Admin',           'admin',     'ho',  'ho-fd',    ['leadership'],         null,          1, 1],
  ['40128375', 'Rahul Varma',       'Sales Manager',          'manager',   'ho',  'ho-sales', ['sales', 'creative', 'leadership'], null, 1, 1],
  ['40128412', 'Sneha Kurian',      'Purchase Manager',       'manager',   'ho',  'ho-pur',   ['purchase', 'leadership'], null,      1, 1],
  ['40128449', 'Thomas Mathew',     'Accounts Manager',       'manager',   'ho',  'ho-acc',   ['accounts', 'leadership'], null,      1, 1],
  ['40128486', 'Faizal Rahman',     'Logistics Manager',      'manager',   'port','port-doc', ['logistics', 'leadership'], null,     1, 1],
  ['40128523', 'Priya Deshpande',   'Branch Manager, Mumbai', 'branchmgr', 'mum', 'mum-sales',['mumbai', 'leadership'], null,        1, 1],
  ['40128560', 'Anil Joseph',       'Internal Auditor',       'viewonly',  'ho',  'ho-acc',   [],                     null,          1, 0],
  ['40128597', 'Meera Pillai',      'Senior Sales Executive', 'employee',  'ho',  'ho-sales', ['sales'],              null,          1, 1],
  ['40128634', 'Karthik Iyer',      'Sales Executive',        'employee',  'ho',  'ho-sales', ['sales'],              null,          1, 1],
  ['40128671', 'Nikhil Das',        'Sales Executive',        'employee',  'ho',  'ho-sales', ['sales'],              'Background',  1, 1],
  ['40128708', 'Fathima Noor',      'Sales Executive',        'employee',  'ho',  'ho-sales', ['sales'],              null,          1, 1],
  ['40128745', 'Ayesha Siddiqui',   'Sales Executive',        'employee',  'mum', 'mum-sales',['mumbai'],             null,          1, 1],
  ['40128782', 'Rohan Kulkarni',    'Sales Executive',        'employee',  'mum', 'mum-sales',['mumbai'],             'Background',  1, 1],
  ['40128819', 'Vishnu Prasad',     'Purchase Executive',     'employee',  'ho',  'ho-pur',   ['purchase'],           null,          1, 1],
  ['40128856', 'Lakshmi Menon',     'Purchase Executive',     'employee',  'ho',  'ho-pur',   ['purchase'],           'Background',  1, 1],
  ['40128893', 'Sameer Khan',       'Purchase Executive',     'employee',  'wh',  'wh-sto',   ['purchase'],           null,          1, 1],
  ['40128930', 'Joseph Antony',     'Accounts Executive',     'employee',  'ho',  'ho-acc',   ['accounts'],           'Background',  1, 1],
  ['40128967', 'Reshma Krishnan',   'Accounts Executive',     'employee',  'ho',  'ho-acc',   ['accounts'],           null,          1, 1],
  ['40129004', 'Sanjay Patil',      'Accounts Executive',     'employee',  'mum', 'mum-acc',  ['mumbai', 'accounts'], null,          1, 1],
  ['40129041', 'Anjali Thomas',     'Documentation Executive','employee',  'port','port-doc', ['logistics'],          null,          1, 1],
  ['40129078', 'Ravi Shankar',      'Documentation Executive','employee',  'port','port-doc', ['logistics'],          'Background',  1, 1],
  ['40129115', 'Suresh Babu',       'Dispatch Supervisor',    'employee',  'wh',  'wh-dis',   ['logistics'],          'Background',  1, 1],
  ['40129152', 'Manoj Kumar',       'Stores Assistant',       'employee',  'wh',  'wh-sto',   ['logistics'],          'Background',  0, 1],
  ['40129189', 'Biju George',       'Quality Inspector',      'employee',  'wh',  'wh-qc',    ['logistics'],          'Background',  1, 1],
  ['40129226', 'Shalini Raj',       'Front Desk Executive',   'employee',  'ho',  'ho-fd',    ['sales'],              null,          1, 1],
  ['40129263', 'Aditya Rao',        'Graphic Designer',       'employee',  'ho',  'ho-mkt',   ['creative'],           null,          1, 1],
  ['40129300', 'Neha Bhat',         'Content Executive',      'employee',  'ho',  'ho-mkt',   ['creative'],           null,          1, 1],
  ['40129337', 'Pooja Shetty',      'Front Desk Executive',   'employee',  'mum', 'mum-fd',   ['mumbai'],             'Background',  1, 1],
  ['40129374', 'Deepak Nambiar',    'Dispatch Executive',     'employee',  'port','port-dis', ['logistics'],          null,          1, 1],
  ['40129411', 'Gopika Suresh',     'Office Assistant',       'employee',  'ho',  'ho-fd',    [],                     null,          0, 0]
];
const roleMode = r => D.roles.find(x => x.id === r).mode;
D.people = P.map(([id, name, title, role, loc, area, teams, mo, work, mon], i) => {
  const first = name.split(' ')[0].toLowerCase(), last = name.split(' ')[1].toLowerCase();
  const hasMail = work || ['40129152'].indexOf(id) < 0;
  return {
    id, name, title, role, loc, area, teams, work: !!work, mon: !!mon,
    modeOver: mo, mode: mo || roleMode(role),
    u: first + '.' + last[0], email: work ? first + '.' + last + '@demoexports.example' : '', phone: '+91 9' + (845000000 + i * 1371).toString().slice(0, 9),
    empId: 'DEX-' + String(101 + i).padStart(4, '0'), recon: true, privateOk: true, active: true,
    joined: pick(['04 Jan 2021', '12 Jun 2022', '01 Aug 2023', '15 Mar 2024', '02 Sep 2025', '10 Feb 2026']),
    scope: { locs: [], areas: [], extra: [], excluded: [] }, twofa: ['sa', 'admin', 'manager', 'branchmgr'].includes(role)
  };
});
const byName = n => D.people.find(p => p.name.startsWith(n)).id;
// viewing scopes (A9): managers get places beyond their teams
const sc = (n, s) => Object.assign(D.people.find(p => p.name.startsWith(n)).scope, s);
sc('Faizal', { locs: ['wh'], areas: ['port-dis'] });
sc('Priya', { locs: ['mum'] });
sc('Rahul', { areas: ['ho-fd'], extra: [byName('Ayesha'), byName('Rohan')], excluded: [byName('Shalini')] });
sc('Thomas', { extra: [byName('Sanjay')] });
sc('Anil', { locs: ['ho', 'port', 'wh', 'mum'] });
D.people.find(p => p.name.startsWith('Biju')).recon = false;
D.people.find(p => p.name.startsWith('Lakshmi')).privateOk = false;

D.teams = [
  { id: 'leadership', name: 'Leadership', mgr: byName('Arjun'), shifts: ['General 09:30–18:30'], desc: 'Managers who report to the Managing Director' },
  { id: 'sales', name: 'Sales', mgr: byName('Rahul'), shifts: ['General 09:30–18:30'], desc: 'Kochi sales desk and front desk' },
  { id: 'purchase', name: 'Purchase', mgr: byName('Sneha'), shifts: ['General 09:30–18:30'], desc: 'Supplier sourcing and purchase orders' },
  { id: 'accounts', name: 'Accounts', mgr: byName('Thomas'), shifts: ['General 09:30–18:30'], desc: 'Books, GST, export incentives' },
  { id: 'logistics', name: 'Logistics', mgr: byName('Faizal'), shifts: ['Early 08:00–17:00', 'Late 14:00–23:00'], desc: 'Documentation, dispatch and warehouse' },
  { id: 'mumbai', name: 'Mumbai', mgr: byName('Priya'), shifts: ['Mumbai 10:00–19:00'], desc: 'Mumbai branch staff' },
  { id: 'creative', name: 'Creative', mgr: byName('Rahul'), shifts: ['General 09:30–18:30'], desc: 'Catalogues, social posts and videos (YouTube allowed)' }
];
// Reporting manager (owner 22 Dec): set per person in User Master; seeded from their team's manager.
D.people.forEach(p => { p.pref = ''; if (p.id === '40128301') { p.reportsTo = null; return; } const t = D.teams.find(t => p.teams.includes(t.id) && t.mgr !== p.id && t.id !== 'leadership') || D.teams.find(t => p.teams.includes(t.id) && t.mgr !== p.id); p.reportsTo = t ? t.mgr : '40128301'; });
// Notification channels (§11.2) and message templates (§11.4, Template Master). Email and push on, SMS off by default.
D.channels = { push: 1, email: 1, sms: 0, smsProvider: '' };
D.msgTpl = {};
D.sends = [
  ['22 Dec 10:41', 'rule.RL-02', 'Push', 'Faizal Rahman', 'Delivered'], ['22 Dec 10:41', 'rule.RL-02', 'Email', 'Faizal Rahman', 'Delivered'],
  ['22 Dec 09:58', 'timesheet.decided', 'Push', 'Karthik Iyer', 'Delivered'], ['22 Dec 09:12', 'alert.raised', 'Email', 'Rahul Nair', 'Delivered'],
  ['21 Dec 18:40', 'digest.daily', 'Email', 'Arjun Menon', 'Delivered'], ['21 Dec 16:20', 'rule.RL-04', 'Push', 'Divya Nair', 'Not allowed in browser yet'],
  ['21 Dec 15:02', 'rule.RL-01', 'Email', 'Rahul Nair', 'Delivered'], ['21 Dec 11:05', 'user.invited', 'Email', 'new joiner', 'Bounced']
];

/* PCs: every combination of PC use × ownership (PRD §5). */
const hw = (make, model, cpu, ram, disk, gpu, disp, win) => ({ make, model, cpu, ram, disk, gpu, disp, win });
const H1 = hw('Dell', 'OptiPlex 7010', 'Intel Core i5-13500', '16 GB', '512 GB SSD', 'Intel UHD 770', '2 × 24" 1920×1080', 'Windows 11 Pro 23H2');
const H2 = hw('Lenovo', 'ThinkPad E14 Gen 5', 'Intel Core i5-1335U', '16 GB', '512 GB SSD', 'Intel Iris Xe', '1 × 14" 1920×1200', 'Windows 11 Pro 23H2');
const H3 = hw('HP', 'ProDesk 400 G9', 'Intel Core i3-12100', '8 GB', '256 GB SSD', 'Intel UHD 730', '1 × 22" 1920×1080', 'Windows 10 Pro 22H2');
const H4 = hw('Assembled', '—', 'AMD Ryzen 7 5700G', '32 GB', '1 TB SSD', 'NVIDIA RTX 3060', '2 × 27" 2560×1440', 'Windows 11 Home 23H2');
const pc = (id, host, use, own, loc, area, o) => Object.assign({ id, host, use, own, loc, area, person: null, accounts: [], workAccts: [], status: 'online', last: '11:39', ver: '1.4.2', clock: 0, seat: 'ok', assigned: true, hw: H1, screens: 1, signed: '', net: [] }, o);
D.pcs = [
  pc('PC-001', 'DEX-HO-MGT-01', 'Personal', 'Company-owned', 'ho', 'ho-mgmt', { person: byName('Divya'), signed: 'DEMOEXP\\divya.n', hw: H2 }),
  pc('PC-002', 'DEX-HO-SAL-01', 'Personal', 'Company-owned', 'ho', 'ho-sales', { person: byName('Rahul'), signed: 'DEMOEXP\\rahul.v', screens: 2 }),
  pc('PC-003', 'DEX-HO-PUR-01', 'Personal', 'Company-owned', 'ho', 'ho-pur', { person: byName('Sneha'), signed: 'DEMOEXP\\sneha.k' }),
  pc('PC-004', 'DEX-HO-ACC-01', 'Personal', 'Company-owned', 'ho', 'ho-acc', { person: byName('Thomas'), signed: 'DEMOEXP\\thomas.m', screens: 2 }),
  pc('PC-005', 'DEX-PO-DOC-01', 'Personal', 'Company-owned', 'port', 'port-doc', { person: byName('Faizal'), signed: 'DEMOEXP\\faizal.r', hw: H2 }),
  pc('PC-006', 'DEX-MU-SAL-01', 'Personal', 'Company-owned', 'mum', 'mum-sales', { person: byName('Priya'), signed: 'DEMOEXP\\priya.d', hw: H2 }),
  pc('PC-007', 'DEX-HO-SAL-02', 'Personal', 'Company-owned', 'ho', 'ho-sales', { person: byName('Meera'), signed: 'DEMOEXP\\meera.p', screens: 2 }),
  pc('PC-008', 'DEX-HO-SAL-03', 'Personal', 'Company-owned', 'ho', 'ho-sales', { person: byName('Karthik'), signed: 'DEMOEXP\\karthik.i', status: 'idle' }),
  pc('PC-009', 'DEX-HO-SAL-04', 'Personal', 'Company-owned', 'ho', 'ho-sales', { person: byName('Nikhil'), signed: 'DEMOEXP\\nikhil.d' }),
  pc('PC-010', 'DEX-HO-SAL-05', 'Personal', 'Company-owned', 'ho', 'ho-sales', { person: byName('Fathima'), signed: 'DEMOEXP\\fathima.n', clock: 12, hw: H3 }),
  pc('PC-011', 'AYESHA-HOME-PC', 'Personal', 'Employee-owned', 'mum', 'mum-sales', { person: byName('Ayesha'), workAccts: ['ayesha.work'], signed: 'ayesha.work', hw: H4 }),
  pc('PC-012', 'DEX-MU-SAL-02', 'Personal', 'Company-owned', 'mum', 'mum-sales', { person: byName('Rohan'), status: 'offline', last: '19 Dec 18:52', signed: 'DEMOEXP\\rohan.k', hw: H2, offlineDays: 3 }),
  pc('PC-013', 'DEX-HO-PUR-02', 'Personal', 'Company-owned', 'ho', 'ho-pur', { person: byName('Vishnu'), signed: 'DEMOEXP\\vishnu.p' }),
  pc('PC-014', 'DEX-HO-PUR-03', 'Personal', 'Company-owned', 'ho', 'ho-pur', { person: byName('Lakshmi'), signed: 'DEMOEXP\\lakshmi.m', hw: H3 }),
  pc('PC-015', 'DEX-WH-STO-01', 'Personal', 'Company-owned', 'wh', 'wh-sto', { person: byName('Sameer'), signed: 'DEMOEXP\\sameer.k', hw: H3 }),
  pc('PC-016', 'DEX-HO-ACC-02', 'Personal', 'Company-owned', 'ho', 'ho-acc', { person: byName('Joseph'), signed: 'DEMOEXP\\joseph.a' }),
  pc('PC-017', 'DEX-HO-ACC-03', 'Personal', 'Company-owned', 'ho', 'ho-acc', { person: byName('Reshma'), signed: 'DEMOEXP\\reshma.k', screens: 2 }),
  pc('PC-018', 'SANJAY-OWN-PC', 'Multi-user', 'Employee-owned', 'mum', 'mum-acc', { workAccts: ['sanjay.work', 'pooja.work'], accounts: [{ acct: 'sanjay.work', person: byName('Sanjay') }, { acct: 'pooja.work', person: byName('Pooja') }], signed: 'sanjay.work', hw: H4 }),
  pc('PC-019', 'DEX-PO-DOC-02', 'Multi-user', 'Company-owned', 'port', 'port-doc', { accounts: [{ acct: 'anjali.t', person: byName('Anjali') }, { acct: 'ravi.s', person: byName('Ravi') }, { acct: 'deepak.n', person: byName('Deepak') }, { acct: 'temp.user', person: null }], signed: 'DEMOEXP\\anjali.t', screens: 2 }),
  pc('PC-020', 'DEX-WH-DIS-01', 'Personal', 'Company-owned', 'wh', 'wh-dis', { person: byName('Suresh'), signed: 'DEMOEXP\\suresh.b', hw: H3 }),
  pc('PC-021', 'DEX-WH-STO-02', 'Personal', 'Company-owned', 'wh', 'wh-sto', { person: byName('Manoj'), signed: 'DEMOEXP\\manoj.k', hw: H3 }),
  pc('PC-022', 'DEX-WH-QC-01', 'Personal', 'Company-owned', 'wh', 'wh-qc', { person: byName('Biju'), signed: 'DEMOEXP\\biju.g', hw: H3 }),
  pc('PC-023', 'DEX-HO-FD-01', 'Shared', 'Company-owned', 'ho', 'ho-fd', { signed: 'DEMOEXP\\reception', hw: H3 }),
  pc('PC-024', 'DEX-HO-MKT-01', 'Personal', 'Company-owned', 'ho', 'ho-mkt', { person: byName('Aditya'), signed: 'DEMOEXP\\aditya.r', hw: H4, screens: 2 }),
  pc('PC-025', 'NEHA-LAPTOP', 'Personal', 'Employee-owned', 'ho', 'ho-mkt', { person: byName('Neha'), workAccts: ['neha.work'], status: 'notwork', signed: '', hw: H2 }),
  pc('PC-026', 'DEEPAK-OWN-PC', 'Shared', 'Employee-owned', 'port', 'port-dis', { workAccts: ['dex.shared'], signed: 'dex.shared', hw: H2 }),
  pc('PC-027', 'DEX-WH-DIS-02', 'Shared', 'Company-owned', 'wh', 'wh-dis', { signed: 'DEMOEXP\\dispatch', hw: H3, status: 'idle' }),
  pc('PC-028', 'DEX-MU-FD-01', 'Personal', 'Company-owned', 'mum', 'mum-fd', { person: byName('Shalini') === 0 ? null : null, assigned: false, status: 'online', signed: 'DEMOEXP\\frontdesk', hw: H3, unassigned: 1, person: null }),
  pc('PC-029', 'DEX-WH-NEW-07', 'Shared', 'Company-owned', 'wh', 'wh-dis', { seat: 'waiting', status: 'waiting', last: '10:58', signed: '', hw: H3 }),
  pc('PC-030', 'DEX-HO-FD-02', 'Personal', 'Company-owned', 'ho', 'ho-fd', { person: byName('Shalini'), signed: 'DEMOEXP\\shalini.r', hw: H3 })
];
D.pcs.find(p => p.id === 'PC-028').assigned = false;
D.pcs.forEach(p => { p.net = [
  { t: '09:02', kind: p.hw === H2 ? 'Wi-Fi' : 'Cable', name: p.loc === 'mum' ? 'DEX-MUM-5G' : p.loc === 'wh' ? 'DEX-WH' : 'DEX-OFFICE', end: '—' },
  { t: '07:58', kind: 'Internet drop', name: '2m 10s', end: '08:00' }] });

/* Productivity profiles (for the whole company and for teams). */
D.apps = {
  'Microsoft Excel': { cat: 'Office', g: 'p' }, 'Microsoft Word': { cat: 'Office', g: 'p' }, 'Microsoft Outlook': { cat: 'Email', g: 'p' },
  'Tally Prime': { cat: 'Accounting', g: 'p' }, 'Adobe Acrobat': { cat: 'Documents', g: 'p' }, 'Google Chrome': { cat: 'Browser', g: 'n' },
  'Microsoft Teams': { cat: 'Meetings', g: 'n' }, 'File Explorer': { cat: 'System', g: 'n' }, 'Adobe Photoshop': { cat: 'Design', g: 'n' },
  'Adobe Illustrator': { cat: 'Design', g: 'n' }, 'AnyCalc': { cat: 'Utility', g: 'n' }, 'Notepad': { cat: 'Utility', g: 'n' }
};
D.sites = {
  'icegate.gov.in': 'p', 'dgft.gov.in': 'p', 'gst.gov.in': 'p', 'incometax.gov.in': 'p', 'mail.demoexports.example': 'p', 'docs.google.com': 'p',
  'web.whatsapp.com': 'n', 'linkedin.com': 'n', 'canva.com': 'n', 'google.com': 'n', 'tradeindia.example': 'n',
  'youtube.com': 'u', 'instagram.com': 'u', 'cricscore.example': 'u', 'shopping.example': 'u', 'movies.example': 'u'
};
D.profiles = [
  { id: 'company', name: 'Whole company', scope: 'Whole company', updated: '18 Dec 2026', by: byName('Divya'), over: {} },
  { id: 'creative', name: 'Creative team list', scope: 'Team · Creative', updated: '18 Dec 2026', by: byName('Divya'), over: { 'youtube.com': 'p', 'canva.com': 'p', 'Adobe Photoshop': 'p', 'Adobe Illustrator': 'p', 'instagram.com': 'p' } },
  { id: 'accounts', name: 'Accounts team list', scope: 'Team · Accounts', updated: '19 Dec 2026', by: byName('Thomas'), over: { 'web.whatsapp.com': 'u' } }
];

/* App mix per kind of work. [name, isSite, weight, window title] */
const MIX = {
  sales: [['Microsoft Outlook', 0, 18, 'Inbox · Enquiry from Gulf Harbour Foods'], ['Microsoft Excel', 0, 20, 'Price list Jan 2027.xlsx'], ['mail.demoexports.example', 1, 8, 'Webmail'], ['web.whatsapp.com', 1, 10, 'WhatsApp'], ['Microsoft Word', 0, 10, 'Proforma invoice PI-2291.docx'], ['linkedin.com', 1, 5, 'LinkedIn'], ['Microsoft Teams', 0, 6, 'Call · Rotterdam buyer'], ['youtube.com', 1, 3, 'YouTube'], ['cricscore.example', 1, 2, 'Live score']],
  purchase: [['Microsoft Excel', 0, 25, 'Supplier comparison Dec.xlsx'], ['Tally Prime', 0, 18, 'Purchase vouchers'], ['tradeindia.example', 1, 9, 'Supplier search'], ['Microsoft Outlook', 0, 14, 'PO-4471 confirmation'], ['web.whatsapp.com', 1, 8, 'WhatsApp'], ['shopping.example', 1, 2, 'Shopping']],
  accounts: [['Tally Prime', 0, 30, 'Day book'], ['Microsoft Excel', 0, 22, 'GSTR-1 working Dec.xlsx'], ['gst.gov.in', 1, 10, 'GST portal'], ['incometax.gov.in', 1, 4, 'Income tax portal'], ['Microsoft Outlook', 0, 8, 'Bank statement'], ['Google Chrome', 1, 4, 'Bank portal'], ['youtube.com', 1, 2, 'YouTube']],
  docs: [['icegate.gov.in', 1, 22, 'ICEGATE · Shipping bill'], ['dgft.gov.in', 1, 10, 'DGFT · e-BRC'], ['Microsoft Word', 0, 14, 'Packing list PL-0912.docx'], ['Adobe Acrobat', 0, 12, 'Bill of lading draft.pdf'], ['Microsoft Excel', 0, 12, 'Container plan.xlsx'], ['Microsoft Outlook', 0, 8, 'CHA update'], ['instagram.com', 1, 2, 'Instagram']],
  ware: [['Microsoft Excel', 0, 26, 'Stock register.xlsx'], ['Tally Prime', 0, 12, 'Stock journal'], ['File Explorer', 0, 6, 'Dispatch photos'], ['web.whatsapp.com', 1, 10, 'WhatsApp'], ['movies.example', 1, 3, 'Movies']],
  creative: [['Adobe Photoshop', 0, 24, 'Catalogue cover v3.psd'], ['Adobe Illustrator', 0, 16, 'Booth banner.ai'], ['canva.com', 1, 10, 'Canva · Social post'], ['youtube.com', 1, 10, 'YouTube · Product reel reference'], ['instagram.com', 1, 6, 'Instagram · Brand page'], ['Microsoft Outlook', 0, 6, 'Printer quote']],
  front: [['Microsoft Outlook', 0, 16, 'Visitor log'], ['Microsoft Excel', 0, 14, 'Courier register.xlsx'], ['web.whatsapp.com', 1, 14, 'WhatsApp'], ['Google Chrome', 1, 10, 'Courier tracking'], ['youtube.com', 1, 4, 'YouTube']],
  mgmt: [['Microsoft Outlook', 0, 22, 'Inbox'], ['Microsoft Excel', 0, 18, 'MIS Dec.xlsx'], ['Microsoft Teams', 0, 14, 'Weekly review'], ['docs.google.com', 1, 8, 'Docs'], ['linkedin.com', 1, 4, 'LinkedIn']]
};
D.kind = p => ({ 'ho-sales': 'sales', 'mum-sales': 'sales', 'ho-pur': 'purchase', 'wh-sto': 'ware', 'ho-acc': 'accounts', 'mum-acc': 'accounts', 'port-doc': 'docs', 'port-dis': 'docs', 'wh-dis': 'ware', 'wh-qc': 'ware', 'ho-mkt': 'creative', 'ho-fd': 'front', 'mum-fd': 'front', 'ho-mgmt': 'mgmt' })[p.area] || 'mgmt';

/* Per-person character so the week looks real. */
D.traits = {};
D.people.forEach((p, i) => D.traits[p.id] = { focus: .55 + rnd() * .35, late: rnd() < .22, start: 9 * 60 + 5 + Math.floor(rnd() * 35), stay: 18 * 60 + 15 + Math.floor(rnd() * 75), wpm: 24 + Math.floor(rnd() * 32), cpm: 6 + Math.floor(rnd() * 10) });
D.traits[byName('Karthik')].focus = .45; D.traits[byName('Karthik')].late = true;
D.traits[byName('Meera')].focus = .86;
D.traits[byName('Suresh')].start = 8 * 60 + 2; D.traits[byName('Suresh')].stay = 17 * 60 + 10;
D.traits[byName('Manoj')].start = 14 * 60 + 5; D.traits[byName('Manoj')].stay = 23 * 60 - 10;

/* Work: clients, projects, boards, tasks. */
D.clients = [
  { id: 'CL-01', name: 'Gulf Harbour Foods LLC', country: 'United Arab Emirates', city: 'Dubai', cur: 'AED', terms: '30 days', tax: 'TRN 100-2345-6789 (sample)', contact: 'Omar Haddad', phone: '+971 4 000 1234', email: 'buying@gulfharbour.example', active: 1 },
  { id: 'CL-02', name: 'Van der Berg Imports BV', country: 'Netherlands', city: 'Rotterdam', cur: 'EUR', terms: '45 days', tax: 'VAT NL000000000B01 (sample)', contact: 'Sanne de Vries', phone: '+31 10 000 0000', email: 'orders@vdberg.example', active: 1 },
  { id: 'CL-03', name: 'Pacific Spice Traders Pte Ltd', country: 'Singapore', city: 'Singapore', cur: 'USD', terms: '30 days', tax: 'UEN 200000000K (sample)', contact: 'Lim Wei', phone: '+65 6000 0000', email: 'trade@pacificspice.example', active: 1 },
  { id: 'CL-04', name: 'Demo Exports (internal)', country: 'India', city: 'Kochi', cur: 'INR', terms: '—', tax: '—', contact: 'Arjun Menon', phone: '+91 484 400 1100', email: 'md@demoexports.example', active: 1 }
];
D.currencies = [{ c: 'INR', r: 1, d: '—' }, { c: 'USD', r: 84.95, d: '01 Dec 2026' }, { c: 'EUR', r: 89.40, d: '01 Dec 2026' }, { c: 'AED', r: 23.13, d: '01 Dec 2026' }];
D.projects = [
  { id: 'P001', name: 'Container booking — Dubai order', client: 'CL-01', owner: byName('Rahul'), team: 'sales', status: 'Active', start: '01 Dec', due: '05 Jan', billable: 1, budgetH: 120, budgetRs: 240000, boards: ['Booking', 'Payment'], expected: ['Microsoft Outlook', 'Microsoft Excel', 'Microsoft Word', 'mail.demoexports.example'], idle: 'company' },
  { id: 'P009', name: 'Dubai order — documents', parent: 'P001', client: 'CL-01', owner: byName('Faizal'), team: 'logistics', status: 'Active', start: '10 Dec', due: '02 Jan', billable: 1, budgetH: 40, budgetRs: 60000, boards: ['Documents'], expected: ['icegate.gov.in', 'dgft.gov.in', 'Adobe Acrobat', 'Microsoft Word'], idle: 'company' },
  { id: 'P002', name: 'Supplier onboarding — spice growers', client: 'CL-04', owner: byName('Sneha'), team: 'purchase', status: 'Active', start: '25 Nov', due: '31 Dec', billable: 0, budgetH: 80, budgetRs: 0, boards: ['Onboarding'], expected: ['Microsoft Excel', 'Microsoft Outlook', 'tradeindia.example'], idle: 'company' },
  { id: 'P003', name: 'Monthly GST filing — December', client: 'CL-04', owner: byName('Thomas'), team: 'accounts', status: 'Active', start: '01 Dec', due: '11 Jan', billable: 0, budgetH: 36, budgetRs: 0, boards: ['Filing'], expected: ['Tally Prime', 'Microsoft Excel', 'gst.gov.in'], idle: 'pause' },
  { id: 'P004', name: 'Trade fair catalogue 2027', client: 'CL-04', owner: byName('Rahul'), team: 'creative', status: 'Active', start: '20 Nov', due: '15 Jan', billable: 0, budgetH: 160, budgetRs: 180000, boards: ['Design', 'Print'], expected: ['Adobe Photoshop', 'Adobe Illustrator', 'canva.com'], idle: 'company' },
  { id: 'P005', name: 'Rotterdam shipment — cashew lot 14', client: 'CL-02', owner: byName('Faizal'), team: 'logistics', status: 'Active', start: '08 Dec', due: '28 Dec', billable: 1, budgetH: 60, budgetRs: 150000, boards: ['Shipment'], expected: ['icegate.gov.in', 'Microsoft Excel', 'Microsoft Outlook'], idle: 'nopause' },
  { id: 'P006', name: 'Mumbai key accounts — Q1 plan', client: 'CL-03', owner: byName('Priya'), team: 'mumbai', status: 'Active', start: '14 Dec', due: '31 Jan', billable: 1, budgetH: 70, budgetRs: 120000, boards: ['Accounts'], expected: ['Microsoft Excel', 'Microsoft Outlook', 'linkedin.com'], idle: 'company' },
  { id: 'P007', name: 'Warehouse stock audit — Q3', client: 'CL-04', owner: byName('Faizal'), team: 'logistics', status: 'Completed', start: '01 Oct', due: '30 Nov', billable: 0, budgetH: 50, budgetRs: 0, boards: ['Audit'], expected: ['Microsoft Excel', 'Tally Prime'], idle: 'company' },
  { id: 'P008', name: 'Export incentive claims (RoDTEP)', client: 'CL-04', owner: byName('Thomas'), team: 'accounts', status: 'On hold', start: '15 Dec', due: '20 Feb', billable: 0, budgetH: 30, budgetRs: 0, boards: ['Claims'], expected: ['dgft.gov.in', 'Microsoft Excel'], idle: 'company' }
];
const T = {
  P001: [['Confirm order quantity with buyer', 'Meera', 'Done', 'High', 3, -12], ['Get freight quotes from 3 forwarders', 'Karthik', 'Done', 'High', 4, -9], ['Book 2 × 40 ft reefer containers', 'Meera', 'In progress', 'Urgent', 5, 1], ['Prepare proforma invoice PI-2291', 'Karthik', 'In review', 'High', 3, 0], ['Collect 30% advance payment', 'Fathima', 'In progress', 'High', 2, 3], ['Arrange cargo insurance', 'Nikhil', 'To do', 'Normal', 2, 5], ['Confirm stuffing date with warehouse', 'Meera', 'To do', 'Normal', 1, 6], ['Send shipment schedule to buyer', 'Karthik', 'To do', 'Low', 1, 9], ['Follow up balance payment', 'Fathima', 'To do', 'Normal', 1, 14]],
  P009: [['File shipping bill on ICEGATE', 'Anjali', 'In progress', 'Urgent', 3, 2], ['Draft bill of lading', 'Ravi', 'To do', 'High', 2, 4], ['Certificate of origin', 'Anjali', 'In review', 'High', 2, 1], ['Phytosanitary certificate', 'Deepak', 'To do', 'High', 3, 5], ['Packing list and invoice set', 'Ravi', 'Done', 'Normal', 2, -2]],
  P002: [['Shortlist 12 pepper growers in Idukki', 'Vishnu', 'Done', 'High', 6, -15], ['Collect FSSAI and organic certificates', 'Lakshmi', 'In progress', 'High', 5, 2], ['Visit and grade samples', 'Sameer', 'In progress', 'Normal', 8, 4], ['Negotiate price for Jan lots', 'Vishnu', 'To do', 'High', 4, 7], ['Create supplier records in Tally', 'Lakshmi', 'To do', 'Normal', 2, 8], ['Sign supply agreements', 'Sneha', 'To do', 'High', 3, 9], ['Supplier payment terms memo', 'Vishnu', 'Blocked', 'Normal', 2, -1]],
  P003: [['Reconcile sales register with e-invoices', 'Reshma', 'In progress', 'High', 6, 3], ['GSTR-1 draft', 'Joseph', 'To do', 'High', 4, 10], ['Match purchase ITC with GSTR-2B', 'Reshma', 'To do', 'High', 5, 12], ['Mumbai branch invoices upload', 'Sanjay', 'In progress', 'Normal', 3, 2], ['Review and file GSTR-3B', 'Thomas', 'To do', 'Urgent', 2, 18], ['Bank reconciliation — December', 'Joseph', 'In review', 'Normal', 4, 1]],
  P004: [['Catalogue cover design', 'Aditya', 'In review', 'High', 10, 0], ['Product photo retouching (48 SKUs)', 'Aditya', 'In progress', 'High', 16, 6], ['Write product descriptions', 'Neha', 'In progress', 'Normal', 12, 5], ['Booth banner 3 m × 2 m', 'Aditya', 'To do', 'Normal', 6, 10], ['Short product reel for social', 'Neha', 'To do', 'Normal', 8, 12], ['Printer quotes (3 vendors)', 'Neha', 'Done', 'Low', 2, -6], ['Translate catalogue to Arabic', 'Neha', 'To do', 'Low', 6, 20], ['Final print proof approval', 'Rahul', 'To do', 'High', 1, 21], ['Price sheet insert', 'Meera', 'To do', 'Normal', 2, 14], ['Trade fair badge list', 'Shalini', 'Done', 'Low', 1, -3], ['Booth furniture order', 'Shalini', 'To do', 'Low', 1, 15], ['Social media teaser posts', 'Neha', 'In progress', 'Normal', 4, 3], ['Catalogue layout — inner pages', 'Aditya', 'In progress', 'High', 14, 7], ['Visitor feedback form', 'Neha', 'To do', 'Low', 1, 18], ['QR code landing page copy', 'Neha', 'To do', 'Low', 2, 16], ['Courier catalogues to Mumbai', 'Shalini', 'To do', 'Low', 1, 22], ['Brand colour check on proofs', 'Aditya', 'To do', 'Normal', 2, 19], ['Photo shoot schedule', 'Aditya', 'Done', 'Normal', 1, -10], ['Export of 3D booth render', 'Aditya', 'In progress', 'Normal', 9, 4]],
  P005: [['Fumigation booking', 'Suresh', 'Done', 'High', 2, -3], ['Container stuffing supervision', 'Suresh', 'In progress', 'Urgent', 6, 0], ['Quality check — cashew lot 14', 'Biju', 'In review', 'High', 4, 0], ['File shipping bill', 'Anjali', 'To do', 'High', 2, 2], ['Send pre-alert to buyer', 'Faizal', 'To do', 'Normal', 1, 3], ['Weighbridge slips upload', 'Deepak', 'In progress', 'Normal', 1, 1]],
  P006: [['List top 20 accounts by revenue', 'Ayesha', 'Done', 'High', 3, -5], ['Visit plan for January', 'Rohan', 'In progress', 'Normal', 4, 4], ['Quarterly price revision letters', 'Ayesha', 'To do', 'High', 3, 8], ['Collect pending C-forms', 'Sanjay', 'To do', 'Normal', 2, 10], ['Reception: courier tracker', 'Pooja', 'In progress', 'Low', 1, 2], ['Samples dispatch to Singapore', 'Rohan', 'To do', 'Normal', 2, 6]],
  P007: [['Count stores bin by bin', 'Manoj', 'Done', 'Normal', 10, -30], ['Variance report', 'Sameer', 'Done', 'Normal', 4, -25], ['Write-off approval', 'Faizal', 'Done', 'Low', 1, -24]],
  P008: [['List eligible shipping bills', 'Joseph', 'To do', 'Normal', 4, 25], ['Prepare claim on DGFT portal', 'Reshma', 'To do', 'Normal', 6, 40]]
};
D.tasks = []; let tn = 0;
const seq = {};
Object.entries(T).forEach(([pid, list]) => list.forEach(([title, who, status, pri, est, due], j) => {
  seq[pid] = (seq[pid] || 0) + 1; tn++;
  const proj = D.projects.find(p => p.id === pid);
  const logged = status === 'Done' ? est * (0.8 + rnd() * .5) : status === 'To do' ? 0 : est * (0.2 + rnd() * .8);
  D.tasks.push({ id: pid + '-TSK-' + String(seq[pid] + (pid === 'P004' && seq[pid] >= 1 ? 0 : 0)).padStart(3, '0'), pid, board: proj.boards[j % proj.boards.length], title, who: byName(who), status, pri, est, logged: Math.round(logged * 60), due, type: j === 0 && pid === 'P004' ? 'Milestone' : 'Task',
    labels: [pick(['export', 'urgent-buyer', 'docs', 'finance', 'q1', 'design', 'print'])], watchers: [proj.owner], billable: proj.billable, subtasks: [], comments: [], history: [], parent: null, recur: '', deps: [], fields: {}, expected: [] });
}));
// The PRD's own example ID: P004-TSK-019 stopped automatically after 10 hours.
const t19 = D.tasks.find(t => t.id === 'P004-TSK-019'); t19.title = 'Export of 3D booth render'; t19.autoStop = '21 Dec 19:42';
D.tasks.find(t => t.id === 'P001-TSK-004').comments = [
  { by: byName('Rahul'), at: '21 Dec 16:20', text: '@Karthik please use the new Jan price list and add the reefer surcharge line.' },
  { by: byName('Karthik'), at: '21 Dec 17:05', text: 'Done. Sent for review. @Meera can you check the HS codes?' },
  { by: byName('Meera'), at: '22 Dec 09:48', text: 'HS codes are fine. One typo in consignee address, fixing it.' }];
D.tasks.find(t => t.id === 'P001-TSK-004').history = [['21 Dec 11:02', 'Karthik Iyer', 'changed status To do → In progress'], ['21 Dec 17:04', 'Karthik Iyer', 'changed status In progress → In review'], ['22 Dec 09:50', 'Meera Pillai', 'edited the description']];
D.tasks.find(t => t.id === 'P001-TSK-003').subtasks = [{ t: 'Check reefer availability with 2 lines', done: 1 }, { t: 'Lock booking number', done: 0 }, { t: 'Share booking copy with warehouse', done: 0 }];
D.tasks.find(t => t.id === 'P003-TSK-001').recur = 'Monthly, on day 1';
D.tasks.find(t => t.id === 'P003-TSK-006').recur = 'Monthly, on day 3';
D.tasks.find(t => t.id === 'P003-TSK-005').deps = ['P003-TSK-002', 'P003-TSK-003'];
D.tasks.find(t => t.id === 'P009-TSK-002').deps = ['P009-TSK-001'];
D.tasks.find(t => t.id === 'P001-TSK-004').expected = ['Adobe Acrobat'];
// Standalone tasks (no project): TSK-0019 style IDs.
[['TSK-0017', 'Renew office internet plan', 'Divya', 'To do', 'Normal', 1, 4], ['TSK-0018', 'Collect Diwali bonus vouchers list', 'Shalini', 'Done', 'Low', 1, -40], ['TSK-0019', 'Update company letterhead', 'Neha', 'In progress', 'Low', 2, 3], ['TSK-0020', 'Fire safety drill notice', 'Divya', 'To do', 'Normal', 1, 8]]
  .forEach(([id, title, who, status, pri, est, due]) => D.tasks.push({ id, pid: null, board: null, title, who: byName(who), status, pri, est, logged: status === 'Done' ? 55 : status === 'In progress' ? 40 : 0, due, type: 'Task', labels: ['admin'], watchers: [], billable: 0, subtasks: [], comments: [], history: [], parent: null, recur: '', deps: [], fields: {}, expected: [] }));
D.customFields = [{ name: 'Container no.', type: 'Text', on: 'P001, P005' }, { name: 'Buyer PO no.', type: 'Text', on: 'All projects' }, { name: 'Port of loading', type: 'Dropdown', on: 'P001, P005, P009' }];
D.taskTypes = [{ n: 'Task', sys: 1 }, { n: 'Subtask', sys: 1 }, { n: 'Milestone', sys: 1 }, { n: 'Shipment', sys: 0 }, { n: 'Document', sys: 0 }];
D.skills = ['Export documentation', 'Tally', 'GST', 'Photoshop', 'Negotiation', 'Arabic'];

/* Running and recent task timers. One running task per person. */
D.timers = {
  [byName('Meera')]: { task: 'P001-TSK-003', start: -48 * 60, paused: 0 },
  [byName('Karthik')]: { task: 'P001-TSK-004', start: -22 * 60, paused: 0 },
  [byName('Reshma')]: { task: 'P003-TSK-001', start: -71 * 60, paused: 0 },
  [byName('Aditya')]: { task: 'P004-TSK-002', start: -95 * 60, paused: 0 },
  [byName('Anjali')]: { task: 'P009-TSK-001', start: -35 * 60, paused: 0 },
  [byName('Suresh')]: { task: 'P005-TSK-002', start: -130 * 60, paused: 1 }
};

/* Task-vs-activity check results (yesterday). tier: long = allowed but not expected (10 min), short = on no allowed list (2 min). */
D.recon = [
  { id: 'R-881', who: byName('Karthik'), task: 'P001-TSK-004', from: '14:05', to: '15:40', app: 'youtube.com', mins: 6, tier: 'short', state: 'open' },
  { id: 'R-882', who: byName('Karthik'), task: 'P001-TSK-004', from: '14:05', to: '15:40', app: 'web.whatsapp.com', mins: 14, tier: 'long', state: 'open' },
  { id: 'R-883', who: byName('Reshma'), task: 'P003-TSK-001', from: '10:10', to: '12:55', app: 'Google Chrome', mins: 18, tier: 'long', state: 'open' },
  { id: 'R-884', who: byName('Anjali'), task: 'P009-TSK-003', from: '15:00', to: '16:20', app: 'instagram.com', mins: 3, tier: 'short', state: 'open' },
  { id: 'R-885', who: byName('Aditya'), task: 'P004-TSK-002', from: '11:00', to: '13:00', app: 'youtube.com', mins: 22, tier: 'none', state: 'fine', note: 'Allowed for Creative team and on the expected list' },
  { id: 'R-886', who: byName('Meera'), task: 'P001-TSK-003', from: '09:40', to: '11:15', app: 'Microsoft Teams', mins: 12, tier: 'long', state: 'accepted', note: 'Accepted once by Rahul Varma' },
  { id: 'R-887', who: byName('Sanjay'), task: 'P003-TSK-004', from: '11:30', to: '13:10', app: 'shopping.example', mins: 4, tier: 'short', state: 'open', byod: 1 },
  { id: 'R-888', who: byName('Aditya'), task: 'P004-TSK-019', from: '09:42', to: '19:42', app: '—', mins: 600, tier: 'stop', state: 'open', note: 'Stopped automatically after 10 hours' }
];
D.untagged = [
  { who: byName('Karthik'), from: '12:10', to: '12:48', apps: 'Microsoft Excel · Price list Jan 2027.xlsx', guess: 'P001-TSK-004' },
  { who: byName('Meera'), from: '16:30', to: '17:05', apps: 'Microsoft Outlook · Enquiry from Gulf Harbour Foods', guess: 'P001-TSK-007' },
  { who: byName('Reshma'), from: '15:15', to: '15:40', apps: 'gst.gov.in', guess: 'P003-TSK-003' }
];

/* Timesheets (week 14–20 Dec). */
D.timesheets = D.people.filter(p => p.work && p.role !== 'viewonly' && p.role !== 'sa').map(p => {
  const h = [0, 1, 2, 3, 4].map(() => +(5 + rnd() * 3.5).toFixed(1)).concat([+(rnd() < .5 ? 0 : 3.5 + rnd()).toFixed(1), 0]);
  const st = pick(['Submitted', 'Submitted', 'Approved', 'Draft', 'Submitted', 'Approved']);
  return { who: p.id, week: '14–20 Dec', h, status: st, approver: D.teams.find(t => p.teams.includes(t.id))?.mgr || byName('Arjun') };
});
D.timesheets.find(t => t.who === byName('Karthik')).status = 'Submitted';
D.timesheets.find(t => t.who === byName('Meera')).status = 'Submitted';
D.timesheets.find(t => t.who === byName('Reshma')).status = 'Rejected';

/* Alerts. */
const AL = [
  ['A-5521', 'Late login', 'warning', byName('Karthik'), 'PC-008', '21 Dec 09:52', 'First activity 09:52, shift starts 09:30 (grace 15 min)', 'digest'],
  ['A-5522', 'Long idle', 'warning', byName('Lakshmi'), 'PC-014', '21 Dec 15:10', 'Idle for 38 minutes (limit 30)', 'digest'],
  ['A-5523', 'Failed PC sign-ins', 'danger', null, 'PC-022', '21 Dec 09:14', '3 failed sign-ins on PC-022 at 09:14', 'instant'],
  ['A-5524', 'Possible other user', 'danger', byName('Nikhil'), 'PC-009', '21 Dec 18:40', 'Typing 71 WPM vs usual 34 WPM; hours 19:00–22:10 vs usual 09:30–18:30', 'instant'],
  ['A-5525', 'Tampering', 'danger', byName('Joseph'), 'PC-016', '21 Dec 12:02', 'Program on PC-016 was stopped 3 times today', 'instant'],
  ['A-5526', 'PC silent 15 minutes', 'danger', byName('Rohan'), 'PC-012', '19 Dec 19:07', 'No contact from PC-012 since 18:52', 'instant'],
  ['A-5527', 'Unmatched Windows account', 'warning', null, 'PC-019', '21 Dec 13:31', 'Account "temp.user" signed in on DEX-PO-DOC-02 and is not matched to anyone', 'instant'],
  ['A-5528', 'Unproductive apps', 'warning', byName('Karthik'), 'PC-008', '21 Dec 14:31', 'youtube.com for 26 minutes today', 'digest'],
  ['A-5529', 'Over break', 'warning', byName('Fathima'), 'PC-010', '21 Dec 14:20', 'Lunch break 62 minutes (policy 45)', 'digest'],
  ['A-5530', 'Private time over limit', 'warning', byName('Meera'), 'PC-007', '21 Dec 17:55', 'Private time 74 minutes today (limit 60)', 'digest'],
  ['A-5531', 'Uninstall attempt', 'danger', byName('Suresh'), 'PC-020', '22 Dec 10:12', 'Uninstall started on DEX-WH-DIS-01 · approver User ID entered: 40128338', 'instant'],
  ['A-5532', 'Task over estimate', 'warning', byName('Aditya'), 'PC-024', '21 Dec 19:42', 'P004-TSK-019 tracked 10h 00m vs estimate 9h (+11%)', 'digest'],
  ['A-5533', 'Waiting for seat', 'warning', null, 'PC-029', '22 Dec 10:58', 'DEX-WH-NEW-07 installed beyond paid seats; capturing nothing', 'instant'],
  ['A-5534', 'Blocked site opened', 'warning', byName('Sameer'), 'PC-015', '21 Dec 16:44', 'movies.example opened; blocking not possible in this browser — alert sent instead', 'instant'],
  ['A-5535', 'Suspicious input', 'danger', byName('Biju'), 'PC-022', '21 Dec 11:00', 'Mouse moves every 30.0 s exactly for 2h 10m (possible jiggler); flagged for review, nothing deducted', 'digest'],
  ['A-5536', 'Late login', 'warning', byName('Pooja'), 'PC-018', '21 Dec 10:41', 'First activity 10:41, shift starts 10:00', 'digest']
];
D.alerts = AL.map(([id, type, sev, who, pc, at, detail, del]) => ({ id, type, sev, who, pc, at, detail, del, state: 'New', notes: [] }));
D.alerts.find(a => a.id === 'A-5521').state = 'Disputed';
D.disputes = [{ id: 'DS-104', alert: 'A-5521', who: byName('Karthik'), at: '21 Dec 10:05', text: 'I was at the buyer\'s office for a sample handover from 09:00. Visit note is in task P001-TSK-002.', state: 'Waiting', reply: '' }];

D.rules = [
  { id: 'RL-01', name: 'Block shopping sites in work hours', desc: 'Sales, Purchase and Accounts', crit: 'Website category is Shopping', to: 'Teams: Sales, Purchase, Accounts', win: 'Mon–Sat 09:30–18:30', act: ['Warn employee', 'Block'], exp: '—', on: 1 },
  { id: 'RL-02', name: 'Record when ICEGATE upload fails', desc: 'Keeps a clip for documentation review', crit: 'Screen text contains "Submission failed" on icegate.gov.in', to: 'Area: Port Office › Documentation', win: 'Any time', act: ['Record 2 min', 'Notify a role: Manager'], exp: '31 Mar 2027', on: 1, s3: 1 },
  { id: 'RL-03', name: 'Lock PC after 22:00 at warehouse', desc: 'Except the late shift Area', crit: 'Time after 22:00', to: 'Location: Warehouse (except Dispatch)', win: 'Every day 22:00–06:00', act: ['Lock PC', 'Email manager'], exp: '—', on: 1 },
  { id: 'RL-04', name: 'USB storage alert', desc: 'Any USB drive plugged in', crit: 'USB storage plugged in', to: 'Whole company', win: 'Any time', act: ['Notify', 'Email manager'], exp: '—', on: 1 },
  { id: 'RL-05', name: 'Warn on movie sites', desc: '', crit: 'Website is movies.example', to: 'Whole company', win: 'Any time', act: ['Warn employee'], exp: '—', on: 0 }
];
D.alertRules = [
  { type: 'Late login', on: 1, rule: 'Shift start + 15 min grace', to: 'Manager', del: 'Daily digest' },
  { type: 'Long idle', on: 1, rule: 'Idle more than 30 min', to: 'Manager', del: 'Daily digest' },
  { type: 'Unproductive apps', on: 1, rule: 'More than 20 min a day', to: 'Manager', del: 'Daily digest' },
  { type: 'Failed PC sign-ins', on: 1, rule: '3 in 10 min (Personal and Multi-user PCs)', to: 'Admin, Super Admin', del: 'Instant' },
  { type: 'Tampering', on: 1, rule: 'Program stopped (one alert per 10 min)', to: 'Admin, Super Admin', del: 'Instant' },
  { type: 'PC silent 15 minutes', on: 1, rule: 'No contact for 15 min in work hours', to: 'Admin', del: 'Instant' },
  { type: 'Unmatched Windows account', on: 1, rule: 'New account on a Company-owned Multi-user PC', to: 'Admin', del: 'Instant' },
  { type: 'Possible other user', on: 1, rule: 'Typing, clicks or hours far from last 30 days', to: 'Manager, Admin', del: 'Instant' },
  { type: 'Over break', on: 1, rule: 'Break longer than policy', to: 'Manager', del: 'Daily digest' },
  { type: 'Private time over limit', on: 1, rule: 'More than 60 min a day', to: 'Manager', del: 'Daily digest' },
  { type: 'Uninstall attempt', on: 1, rule: 'Every attempt', to: 'Super Admin, Admin', del: 'Instant' },
  { type: 'Task over estimate', on: 1, rule: 'Tracked time passes estimate by 10%', to: 'Manager', del: 'Daily digest' },
  { type: 'Over budget', on: 1, rule: 'Project budget used 100%', to: 'Manager, Admin', del: 'Instant' }
];

D.captures = {
  company: { Personal: { shots: '5 min', blur: 0, off: 0 }, 'Multi-user': { shots: '5 min', blur: 0, off: 0 }, Shared: { shots: '15 min', blur: 0, off: 0 } },
  role: [{ who: 'Manager', shots: '20 min', blur: 0, off: 0 }],
  loc: [{ who: 'Warehouse', shots: '15 min', blur: 0, off: 0 }, { who: 'Mumbai Branch', shots: '10 min', blur: 1, off: 0 }],
  person: [{ who: 'Thomas Mathew', shots: '—', blur: 0, off: 1 }, { who: 'PC-023 · DEX-HO-FD-01', shots: '5 min', blur: 0, off: 0 }, { who: 'Reshma Krishnan', shots: '10 min', blur: 1, off: 0 }]
};
D.shotSteps = ['1 min', '2 min', '5 min', '10 min', '15 min', '20 min', '30 min', '45 min', '1 hour', '1.5 hours', '2 hours', '2.5 hours', '3 hours', '3.5 hours', '4 hours'];

D.retention = [
  { k: 'Screenshots and their screen text (OCR)', v: '3 years', opts: ['1 year', '2 years', '3 years', '4 years', '5 years'] },
  { k: 'Recordings', v: '6 months', opts: ['6 months', '1 year'] },
  { k: 'Activity: time, apps, websites, typing and mouse counts', v: '5 years', opts: ['1 year', '2 years', '3 years', '4 years', '5 years'] },
  { k: 'Printed-page images and scans', v: '1 year', opts: ['1 year', '2 years', '3 years', '4 years', '5 years'] },
  { k: 'Clipboard log (if switched on)', v: '3 years', opts: ['1 year', '2 years', '3 years', '4 years', '5 years'] },
  { k: 'USB, network history, failed sign-ins, location snapshots, print and scan logs', v: '3 years', opts: ['1 year', '2 years', '3 years', '4 years', '5 years'] },
  { k: 'Audit trail', v: '5 years', opts: ['5 years'], fixed: 1 }
];

D.prints = [
  { at: '21 Dec 10:14', who: byName('Anjali'), pc: 'PC-019', doc: 'Shipping bill SB-77120.pdf', printer: 'Port-Laser-01', pages: 3, copies: 2, colour: 'B/W', app: 'Adobe Acrobat', img: 1 },
  { at: '21 Dec 11:40', who: byName('Karthik'), pc: 'PC-008', doc: 'Proforma invoice PI-2291.docx', printer: 'HO-Colour-MFP', pages: 2, copies: 1, colour: 'Colour', app: 'Microsoft Word', img: 1 },
  { at: '21 Dec 15:02', who: byName('Reshma'), pc: 'PC-017', doc: 'GSTR-1 working Dec.xlsx', printer: 'HO-Colour-MFP', pages: 6, copies: 1, colour: 'B/W', app: 'Microsoft Excel', img: 1 },
  { at: '21 Dec 16:30', who: null, pc: 'PC-023', doc: 'Visitor pass.pdf', printer: 'Reception-Inkjet', pages: 1, copies: 1, colour: 'Colour', app: 'Adobe Acrobat', img: 0 },
  { at: '22 Dec 09:21', who: byName('Suresh'), pc: 'PC-020', doc: 'Dispatch challan DC-3391.xlsx', printer: 'WH-Dot-Matrix', pages: 1, copies: 3, colour: 'B/W', app: 'Microsoft Excel', img: 0 }
];
D.scans = [{ at: '21 Dec 10:02', who: byName('Anjali'), pc: 'PC-019', scanner: 'Port-Laser-01', app: 'Windows Scan', file: 'Scan_BL_draft_0001.pdf' }, { at: '21 Dec 14:44', who: byName('Vishnu'), pc: 'PC-013', scanner: 'HO-Colour-MFP', app: 'Windows Scan', file: 'FSSAI_certificate_grower7.pdf' }];
D.usb = [{ at: '21 Dec 11:12', who: byName('Aditya'), pc: 'PC-024', dev: 'SanDisk Ultra 64 GB', ev: 'Plugged in' }, { at: '21 Dec 11:58', who: byName('Aditya'), pc: 'PC-024', dev: 'SanDisk Ultra 64 GB', ev: 'Removed' }, { at: '21 Dec 16:05', who: byName('Sameer'), pc: 'PC-015', dev: 'Generic USB drive 16 GB', ev: 'Plugged in' }];
D.clipboard = [
  { at: '21 Dec 11:31', who: byName('Karthik'), pc: 'PC-008', text: 'Consignee: Gulf Harbour Foods LLC, Warehouse 14, Jebel Ali Free Zone (sample)' },
  { at: '21 Dec 14:02', who: byName('Reshma'), pc: 'PC-017', text: 'Invoice DEX/2026/1187 taxable value 4,82,500.00' },
  { at: '21 Dec 15:47', who: byName('Vishnu'), pc: 'PC-013', text: '[image copied]' }
];
D.failedSignins = [{ at: '21 Dec 09:14', pc: 'PC-022', acct: 'DEMOEXP\\biju.g', n: 3 }, { at: '20 Dec 22:31', pc: 'PC-016', acct: 'DEMOEXP\\joseph.a', n: 1 }];
D.locSnaps = [{ at: '21 Dec 09:31', who: byName('Ayesha'), pc: 'PC-011', place: 'Thane, Maharashtra (network)' }, { at: '21 Dec 13:31', who: byName('Ayesha'), pc: 'PC-011', place: 'Thane, Maharashtra (network)' }, { at: '21 Dec 17:31', who: byName('Ayesha'), pc: 'PC-011', place: 'Unknown' }];
D.recordings = [
  { id: 'REC-301', at: '21 Dec 15:22', pc: 'PC-019', who: byName('Anjali'), len: '2m 00s', why: 'Rule: Record when ICEGATE upload fails', by: '—' },
  { id: 'REC-302', at: '21 Dec 16:48', pc: 'PC-008', who: byName('Karthik'), len: '0m 54s', why: 'Record button in live view', by: byName('Divya') },
  { id: 'REC-303', at: '22 Dec 10:05', pc: 'PC-016', who: byName('Joseph'), len: '1m 30s', why: 'Record button in live view', by: byName('Arjun') }
];
D.uninstall = [
  { id: 'UN-12', pc: 'PC-020', at: '22 Dec 10:12', approver: '40128338', state: 'Code sent to Divya Nair', tries: 1 },
  { id: 'UN-11', pc: 'PC-021', at: '18 Dec 17:40', approver: '40128999', state: 'Not approved (unknown User ID)', tries: 3 }
];
D.seatReq = [{ id: 'SR-07', at: '22 Dec 11:05', by: byName('Arjun'), pcs: 3, shared: 0, work: 0, state: 'Waiting for DayDesk' }, { id: 'SR-06', at: '02 Dec 10:00', by: byName('Arjun'), pcs: 5, shared: 0, work: 4, state: 'Approved' }];

D.templates = [
  { id: 'TP-01', name: 'Export order — sea freight', boards: 3, tasks: 14, by: 'Starter library', roles: 'Sales Executive, Documentation Executive' },
  { id: 'TP-02', name: 'Monthly GST filing', boards: 1, tasks: 6, by: 'Thomas Mathew', roles: 'Accounts Executive' },
  { id: 'TP-03', name: 'New supplier onboarding', boards: 1, tasks: 7, by: 'Sneha Kurian', roles: 'Purchase Executive' },
  { id: 'TP-04', name: 'Event or trade fair', boards: 2, tasks: 12, by: 'Starter library', roles: 'Content Executive, Graphic Designer' },
  { id: 'TP-05', name: 'Simple project (4 stages)', boards: 1, tasks: 4, by: 'Starter library', roles: '—' }
];
D.rates = [
  { lvl: 'Client', who: 'Gulf Harbour Foods LLC', rate: 'AED 180 / hour', from: '01 Dec 2026' },
  { lvl: 'Project', who: 'P005 Rotterdam shipment', rate: 'EUR 55 / hour', from: '08 Dec 2026' },
  { lvl: 'Role', who: 'Documentation Executive', rate: '₹1,200 / hour', from: '01 Apr 2026' },
  { lvl: 'Person', who: 'Faizal Rahman', rate: '₹2,500 / hour', from: '01 Apr 2026' }
];

D.audit = [
  ['22 Dec 10:05', 'Arjun Menon', 'Live view', 'Watched PC-016 for 3m 12s; pressed Record (REC-303)'],
  ['22 Dec 09:40', 'Divya Nair', 'Setting changed', 'Capture settings: Warehouse screenshots 10 min → 15 min'],
  ['21 Dec 18:02', 'Thomas Mathew', 'Reconciliation switch', 'Switched check off for Biju George (reason: QC bench PC shared informally)'],
  ['21 Dec 17:30', 'Rahul Varma', 'Accept once', 'Accepted Microsoft Teams on P001-TSK-003 for Meera Pillai'],
  ['21 Dec 16:48', 'Divya Nair', 'Live view', 'Watched PC-008 for 4m 30s; pressed Record (REC-302)'],
  ['21 Dec 12:10', 'Arjun Menon', 'Media export', 'Exported 14 screenshots of PC-016 (21 Dec) as zip'],
  ['20 Dec 11:00', 'DayDesk support (Product Admin)', 'Support access', 'Opened Monitoring settings (no media; support access off)'],
  ['19 Dec 15:20', 'Arjun Menon', 'Blur', 'Blurred one screenshot of PC-017 at 15:10 · reason: bank password visible'],
  ['18 Dec 10:00', 'Divya Nair', 'Role changed', 'Role Master: Manager · Screenshots switched on']
];

D.schedules = [{ name: 'Attendance — daily', freq: 'Daily 08:00', to: 'Rahul Varma, Sneha Kurian, Thomas Mathew', fmt: 'Excel' }, { name: 'Weekly scorecard', freq: 'Mondays 08:30', to: 'All managers', fmt: 'PDF' }, { name: 'Budget burn — projects', freq: 'Monthly, day 1', to: 'Arjun Menon', fmt: 'Excel' }];

/* Product Admin console (DayDesk's own team). Customer names are invented. */
D.pa = { me: { name: 'Asha Varghese', title: 'Product Admin', id: '30011842' } };
D.customers = [
  { id: '4820193756', name: 'Demo Exports Private Limited', plan: 'Monitoring + Work', pcs: [27, 27], work: [28, 30], paid: 'Paid', reporting: 27, storage: '182 GB', live: '3h 40m', vers: '1.4.2 (26), 1.4.1 (1)', locked: 0, support: 'Off' },
  { id: '4820204411', name: 'Harbourline Logistics Private Limited', plan: 'Monitoring', pcs: [140, 150], work: [0, 0], paid: 'Paid', reporting: 136, storage: '1.2 TB', live: '21h 05m', vers: '1.4.2 (140)', locked: 0, support: 'On until 22 Dec 18:00' },
  { id: '4820219090', name: 'Kaveri Agro Foods LLP', plan: 'Monitoring + Work', pcs: [44, 50], work: [41, 45], paid: 'Overdue 9 days', reporting: 40, storage: '310 GB', live: '6h 12m', vers: '1.4.1 (44)', locked: 1, support: 'Off' },
  { id: '4820230117', name: 'Northstar Design Studio', plan: 'Work', pcs: [0, 0], work: [18, 20], paid: 'Paid', reporting: 0, storage: '2 GB', live: '—', vers: '—', locked: 0, support: 'Off' },
  { id: '4820241862', name: 'Pinnacle Tutors Private Limited', plan: 'Monitoring', pcs: [12, 15], work: [0, 0], paid: 'Grace (day 4 of 7)', reporting: 12, storage: '41 GB', live: '0h 50m', vers: '1.4.2 (12)', locked: 0, support: 'Off' }
];
D.banners = [{ id: 'BN-3', text: 'Scheduled maintenance on Sun 27 Dec, 01:00–02:00 IST. DayDesk may be slow.', to: 'All customers', from: '22 Dec', till: '27 Dec', on: 1 }];
D.rollout = { ver: '1.4.3', share: '5%', pcs: 214, crash: '0.2%', state: 'Running on 5% · clean day ends 23 Dec 10:00' };

/* Coverage map: every version-1 story → screen in this prototype. */
D.stories = [
  ['A1', 'Product Admin creates a customer', 'pa-customers'], ['A2', 'First-login checklist', 'set-checklist'], ['A3', 'Masters and viewing scope picker', 'set-users'], ['A4', 'Import from spreadsheet', 'set-import'], ['A5', 'Terminology Master', 'set-terms'],
  ['A6', 'Request seats; Waiting for seat', 'set-subscription'], ['A7', 'Product Admin customer list', 'pa-customers'], ['A8', 'Announcement banners', 'pa-banners'], ['A9', 'Deactivate a person', 'set-users'], ['A10', 'Export all company data', 'set-export'], ['A11', '24-hour support access', 'set-support'],
  ['B1', 'Company installer; Unassigned PCs', 'mon-pcs'], ['B2', 'PC use and ownership', 'pc-PC-011'], ['B3', 'Multi-user PC accounts', 'pc-PC-019'], ['B4', 'Mode by role, changed per person', 'set-roles'], ['B5', 'Background mode: no pop-ups', 'demo-pc'], ['B6', 'Protected service, tamper log', 'mon-alerts'],
  ['B7', 'Uninstall with approver and email code', 'mon-uninstall'], ['B8', 'Staged program updates', 'pa-rollout'], ['B9', '7 days offline store', 'pc-PC-012'], ['B10', 'PC health and clock check', 'pc-PC-010'], ['B11', 'Hardware inventory', 'pc-PC-007'],
  ['C1', 'Worked, idle, attendance', 'mon-people'], ['C2', 'Apps and websites', 'person-40128634'], ['C3', 'Typing speed, click rate, mouse', 'mon-input'], ['C4', 'Screenshots at 4 levels', 'mon-capture'], ['C5', 'Blur or screenshots off', 'mon-capture'], ['C6', 'Recordings', 'mon-recordings'], ['C7', 'Screen text (OCR)', 'mon-ocr'],
  ['C8', 'Print jobs with page images', 'mon-print'], ['C9', 'Scans, USB, clipboard', 'mon-devices'], ['C10', 'Network history', 'mon-network'], ['C11', 'Location snapshots', 'mon-location'], ['C12', 'Failed Windows sign-ins', 'mon-signins'], ['C13', 'Private time', 'demo-pc'], ['C14', 'Live view sound', 'mon-live'],
  ['D1', 'Yesterday\'s team summary', 'mon-home'], ['D2', 'Person timeline', 'person-40128597'], ['D3', 'Screenshot timeline and day replay', 'mon-shots'], ['D4', 'Locations → Areas → PCs', 'loc-ho'], ['D5', 'Live view wall', 'mon-live'], ['D6', 'Screenshot or record from live view', 'mon-live'],
  ['D8', 'Employee My Day', 'me-day'], ['D10', 'Working now board', 'mon-now'], ['D11', 'Productivity profiles', 'mon-profiles'], ['D12', 'Targets', 'mon-targets'], ['D21', 'Managers monitored too', 'mon-people'], ['D22', 'Not monitored people hidden', 'set-users'], ['D13', 'Shifts', 'mon-shifts'], ['D14', 'Breaks', 'mon-shifts'], ['D15', 'Discard idle, rounding', 'set-company'],
  ['D17', 'Fake activity detection', 'mon-insights'], ['D18', 'Possible other user', 'mon-insights'], ['D19', 'Anomaly flags, risk score', 'mon-insights'],
  ['E1', 'Rules builder', 'mon-rules'], ['E9', 'Silence alerts for today', 'mon-alerts'], ['E2', 'Alert rules', 'mon-alertrules'], ['E3', 'Blocking with alert fallback', 'mon-rules'], ['E8', 'Approvers per role', 'set-roles'], ['E5', 'In-app and email, digest', 'set-notifications'], ['E6', 'Pop-ups, idle prompt, disputes', 'demo-pc'],
  ['F1', 'Projects, boards, tasks, subtasks', 'work-projects'], ['F2', 'Task details, comments, history', 'task-P001-TSK-004'], ['F3', 'My Work', 'work-my'], ['F4', 'Task IDs with project code', 'work-tasks'], ['F14', 'Work dashboard', 'work-home'], ['F15', 'Task header Start / Complete', 'task-P001-TSK-003'],
  ['F5', 'List, board, table, Gantt', 'work-tasks'], ['F6', 'Templates', 'work-templates'], ['F7', 'Recurring tasks, checklists', 'work-recurring'], ['F8', 'Custom fields, types, dependencies', 'work-fields'], ['F11', 'Timesheets', 'work-timesheets'], ['F12', 'Daily self-report', 'work-eod'], ['F13', 'Archive, feedback, org chart', 'work-org'],
  ['G1', 'Task timer and running-task bar', 'work-my'], ['G2', 'Expected apps per task', 'task-P001-TSK-004'], ['G3', 'Two-tier off-task check', 'work-check'], ['G4', 'Accept once or add to list', 'work-check'], ['G5', 'Estimated vs actual', 'work-estimates'], ['G6', 'Untagged time suggestions', 'work-untagged'], ['G8', 'Pause timer when idle', 'set-company'], ['G9', 'Safety stop after 10 hours', 'task-P004-TSK-019'], ['G7', 'Check off for a person', 'set-users'],
  ['H1', 'Clients, billable switch', 'work-clients'], ['H2', 'Rates and currencies', 'work-rates'], ['H3', 'Budgets and burn-down', 'work-budgets'],
  ['I1', 'Standard reports, Excel/PDF', 'rep-list'], ['I2', 'Scheduled report emails', 'rep-schedules'], ['I3', 'Weekly scorecard', 'rep-scorecard'],
  ['J1', 'One sign-in, two sites', 'sign-in'], ['J2', 'Two-factor per role', 'set-security'], ['J3', 'Wrong password email', 'sign-in'], ['J5', 'Retention per data type', 'set-retention'], ['J6', 'Audit trail', 'set-audit'], ['J7', 'Non-payment lock', 'demo-lock'], ['J8', 'AI connector (MCP)', 'set-mcp'], ['J9', 'Phone browsers', 'demo-phone'], ['J10', 'Blur one screenshot', 'mon-shots']
];
}
