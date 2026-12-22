import { whenOf, type Pc } from "@/modules/pcs/pc";

/** The prototype's moment, and its 30 PCs as Demo Exports has them in the database. */
export const demoNow = whenOf("2026-12-22T11:40:00+05:30", "Asia/Kolkata");

type Listed = [string, string, Pc["use"], Pc["ownership"], string | null, string, string];
const listed: Listed[] = [
  ["PC-001", "DEX-HO-MGT-01", "personal", "company", "Divya Nair", "Head Office", "Management"],
  ["PC-002", "DEX-HO-SAL-01", "personal", "company", "Rahul Varma", "Head Office", "Sales"],
  ["PC-003", "DEX-HO-PUR-01", "personal", "company", "Sneha Kurian", "Head Office", "Purchase"],
  ["PC-004", "DEX-HO-ACC-01", "personal", "company", "Thomas Mathew", "Head Office", "Accounts"],
  ["PC-005", "DEX-PO-DOC-01", "personal", "company", "Faizal Rahman", "Port Office", "Documentation"],
  ["PC-006", "DEX-MU-SAL-01", "personal", "company", "Priya Deshpande", "Mumbai Branch", "Sales"],
  ["PC-007", "DEX-HO-SAL-02", "personal", "company", "Meera Pillai", "Head Office", "Sales"],
  ["PC-008", "DEX-HO-SAL-03", "personal", "company", "Karthik Iyer", "Head Office", "Sales"],
  ["PC-009", "DEX-HO-SAL-04", "personal", "company", "Nikhil Das", "Head Office", "Sales"],
  ["PC-010", "DEX-HO-SAL-05", "personal", "company", "Fathima Noor", "Head Office", "Sales"],
  ["PC-011", "AYESHA-HOME-PC", "personal", "employee", "Ayesha Siddiqui", "Mumbai Branch", "Sales"],
  ["PC-012", "DEX-MU-SAL-02", "personal", "company", "Rohan Kulkarni", "Mumbai Branch", "Sales"],
  ["PC-013", "DEX-HO-PUR-02", "personal", "company", "Vishnu Prasad", "Head Office", "Purchase"],
  ["PC-014", "DEX-HO-PUR-03", "personal", "company", "Lakshmi Menon", "Head Office", "Purchase"],
  ["PC-015", "DEX-WH-STO-01", "personal", "company", "Sameer Khan", "Warehouse", "Stores"],
  ["PC-016", "DEX-HO-ACC-02", "personal", "company", "Joseph Antony", "Head Office", "Accounts"],
  ["PC-017", "DEX-HO-ACC-03", "personal", "company", "Reshma Krishnan", "Head Office", "Accounts"],
  ["PC-018", "SANJAY-OWN-PC", "multi_user", "employee", null, "Mumbai Branch", "Accounts"],
  ["PC-019", "DEX-PO-DOC-02", "multi_user", "company", null, "Port Office", "Documentation"],
  ["PC-020", "DEX-WH-DIS-01", "personal", "company", "Suresh Babu", "Warehouse", "Dispatch"],
  ["PC-021", "DEX-WH-STO-02", "personal", "company", "Manoj Kumar", "Warehouse", "Stores"],
  ["PC-022", "DEX-WH-QC-01", "personal", "company", "Biju George", "Warehouse", "Quality"],
  ["PC-023", "DEX-HO-FD-01", "shared", "company", null, "Head Office", "Front Desk"],
  ["PC-024", "DEX-HO-MKT-01", "personal", "company", "Aditya Rao", "Head Office", "Marketing"],
  ["PC-025", "NEHA-LAPTOP", "personal", "employee", "Neha Bhat", "Head Office", "Marketing"],
  ["PC-026", "DEEPAK-OWN-PC", "shared", "employee", null, "Port Office", "Dispatch"],
  ["PC-027", "DEX-WH-DIS-02", "shared", "company", null, "Warehouse", "Dispatch"],
  ["PC-028", "DEX-MU-FD-01", null, null, null, "Mumbai Branch", "Front Desk"],
  ["PC-029", "DEX-WH-NEW-07", "shared", "company", null, "Warehouse", "Dispatch"],
  ["PC-030", "DEX-HO-FD-02", "personal", "company", "Shalini Raj", "Head Office", "Front Desk"],
];

const different: Record<string, Partial<Pc>> = {
  "PC-010": { clockOffsetSeconds: 720 },
  "PC-012": { lastSeenAt: "2026-12-19T18:52:00+05:30" },
  "PC-028": { seat: "unassigned" },
  "PC-029": { seat: "waiting", lastSeenAt: "2026-12-22T10:58:00+05:30" },
};

/** The prototype's order. */
const locations = ["Head Office", "Port Office", "Warehouse", "Mumbai Branch"];

export const demoPcs = listed
  .map(([number, windowsName, use, ownership, person, location, area]): Pc => ({
    number,
    windowsName,
    programVersion: "1.4.2",
    seat: "ok",
    use,
    ownership,
    person,
    location,
    area,
    lastSeenAt: "2026-12-22T11:39:00+05:30",
    clockOffsetSeconds: 0,
    ...different[number],
  }))
  .sort((a, b) => locations.indexOf(a.location!) - locations.indexOf(b.location!));

export const demoPc = (number: string) => demoPcs.find((pc) => pc.number === number)!;
