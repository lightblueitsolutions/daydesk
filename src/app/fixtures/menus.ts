import type { Menu } from "@/frame/types";

/** The prototype's own menus for Arjun Menon, Super Admin of Demo Exports Private Limited, for the picture tests. */
export const menus = {
  mon: {
    key: "mon",
    title: "Monitoring",
    note: "monitor.daydesk.in",
    sections: [
      {
        label: "Overview",
        links: [
          { href: "/mon-home", label: "Yesterday's summary", icon: "home" },
          { href: "/mon-now", label: "Working now", icon: "clock" },
          { href: "/mon-alerts", label: "Alerts", icon: "bell", count: 15 },
          { href: "/mon-live", label: "Live view", icon: "grid", count: 27 },
        ],
      },
      {
        label: "People",
        links: [
          { href: "/mon-people", label: "People", icon: "users" },
          { href: "/mon-insights", label: "Anomalies and risk", icon: "sparkle" },
          { href: "/mon-targets", label: "Targets", icon: "chart" },
          { href: "/mon-input", label: "Typing and mouse", icon: "sliders" },
        ],
      },
      {
        label: "Screens",
        links: [
          { href: "/mon-shots", label: "Screenshots", icon: "capture" },
          { href: "/mon-recordings", label: "Recordings", icon: "record" },
          { href: "/mon-ocr", label: "Screen text", icon: "search" },
        ],
      },
      {
        label: "Devices",
        links: [
          { href: "/mon-all-devices", label: "All Devices", icon: "screen", count: 2 },
          { href: "/mon-uninstall", label: "Uninstall requests", icon: "shield" },
        ],
      },
      {
        label: "By location",
        closed: true,
        groups: [
          {
            label: "Head Office",
            total: 16,
            records: [
              { href: "/loc-ho", label: "All areas", icon: "building" },
              { href: "/area-ho-mgmt", label: "Management (1)", mark: "success" },
              { href: "/area-ho-sales", label: "Sales (5)", mark: "success" },
              { href: "/area-ho-pur", label: "Purchase (3)", mark: "success" },
              { href: "/area-ho-acc", label: "Accounts (3)", mark: "success" },
              { href: "/area-ho-mkt", label: "Marketing (2)", mark: "warning" },
              { href: "/area-ho-fd", label: "Front Desk (2)", mark: "success" },
            ],
          },
          {
            label: "Port Office",
            total: 3,
            records: [
              { href: "/loc-port", label: "All areas", icon: "building" },
              { href: "/area-port-doc", label: "Documentation (2)", mark: "success" },
              { href: "/area-port-dis", label: "Dispatch (1)", mark: "success" },
            ],
          },
          {
            label: "Warehouse",
            total: 6,
            records: [
              { href: "/loc-wh", label: "All areas", icon: "building" },
              { href: "/area-wh-sto", label: "Stores (2)", mark: "success" },
              { href: "/area-wh-dis", label: "Dispatch (3)", mark: "warning" },
              { href: "/area-wh-qc", label: "Quality (1)", mark: "success" },
            ],
          },
          {
            label: "Mumbai Branch",
            total: 5,
            records: [
              { href: "/loc-mum", label: "All areas", icon: "building" },
              { href: "/area-mum-sales", label: "Sales (3)", mark: "warning" },
              { href: "/area-mum-acc", label: "Accounts (1)", mark: "success" },
              { href: "/area-mum-fd", label: "Front Desk (1)", mark: "success" },
            ],
          },
        ],
      },
      {
        label: "Other logs",
        closed: true,
        links: [
          { href: "/mon-print", label: "Print jobs", icon: "document" },
          { href: "/mon-peripherals", label: "Scans, USB, clipboard", icon: "chip" },
          { href: "/mon-network", label: "Network", icon: "globe" },
          { href: "/mon-location", label: "Location snapshots", icon: "pin" },
          { href: "/mon-signins", label: "Failed sign-ins", icon: "key" },
        ],
      },
      {
        label: "Reports",
        links: [
          { href: "/rep-list", label: "Standard reports", icon: "document" },
          { href: "/rep-schedules", label: "Scheduled emails", icon: "mail", count: 3 },
          { href: "/rep-scorecard", label: "Weekly scorecard", icon: "chart" },
        ],
      },
      {
        label: "Account",
        links: [
          { href: "/me-profile", label: "My profile", icon: "user" },
          { href: "/set-checklist", label: "Set-up checklist", icon: "checkbox", count: 1 },
          { href: "/set-import", label: "Import from spreadsheet", icon: "upload" },
          { href: "/set-home", label: "Settings", icon: "settings" },
        ],
      },
    ],
  },
  settings: {
    key: "settings",
    title: "Settings",
    note: "Demo Exports Private Limited",
    sections: [
      {
        label: "Settings",
        links: [
          { href: "/mon-home", label: "Back to Monitor", icon: "chevron-left" },
          { href: "/set-home", label: "All settings", icon: "grid" },
        ],
      },
      {
        label: "Master Settings",
        links: [
          { href: "/set-org", label: "Organisation Profile", icon: "building" },
          { href: "/set-subscription", label: "Subscription", icon: "receipt" },
          { href: "/set-locations", label: "Location Master", icon: "building" },
          { href: "/set-users", label: "User Master", icon: "user" },
          { href: "/set-roles", label: "Role Master", icon: "shield" },
          { href: "/set-templates", label: "Template Master", icon: "mail" },
          { href: "/set-terms", label: "Terminology Master", icon: "tag" },
          { href: "/set-teams", label: "Teams", icon: "users" },
        ],
      },
      {
        label: "Master Settings · Monitoring",
        links: [{ href: "/mon-profiles", label: "Productivity Profiles", icon: "sliders" }],
      },
      {
        label: "Master Settings · Work",
        links: [
          { href: "/work-fields", label: "Fields, Task Types and Skills", icon: "sliders" },
          { href: "/work-rates", label: "Rates and Currencies", icon: "receipt" },
        ],
      },
      {
        label: "Rule Settings · General",
        links: [
          { href: "/set-company", label: "Company Defaults", icon: "settings" },
          { href: "/set-security", label: "Security and Sign-in", icon: "key" },
          { href: "/set-retention", label: "Data Retention", icon: "history" },
          { href: "/set-notifications", label: "Notifications", icon: "bell" },
          { href: "/set-mcp", label: "AI Connector (MCP)", icon: "link" },
          { href: "/set-support", label: "Support Access", icon: "shield" },
        ],
      },
      {
        label: "Rule Settings · Monitoring",
        links: [
          { href: "/mon-capture", label: "Capture Settings", icon: "capture" },
          { href: "/mon-rules", label: "Rules", icon: "bolt" },
          { href: "/mon-rules", label: "Rules", icon: "bolt" },
          { href: "/mon-alertrules", label: "Alert Rules", icon: "bell" },
          { href: "/mon-shifts", label: "Shifts and Breaks", icon: "clock" },
        ],
      },
      { label: "Audit Trail", links: [{ href: "/set-audit", label: "Audit Trail", icon: "document" }] },
    ],
  },
  work: {
    key: "work",
    title: "Work",
    note: "work.daydesk.in",
    sections: [
      {
        label: "Overview",
        links: [
          { href: "/work-home", label: "Dashboard", icon: "home" },
          { href: "/work-my", label: "My Work", icon: "checkbox" },
        ],
      },
      {
        label: "Projects and tasks",
        links: [
          { href: "/work-projects", label: "Projects", icon: "folder", count: 9 },
          { href: "/work-tasks", label: "All tasks", icon: "list" },
          { href: "/work-recurring", label: "Recurring and checklists", icon: "refresh" },
        ],
      },
      {
        label: "Project list",
        groups: [
          {
            label: "Active",
            total: 8,
            records: [
              { href: "/project-P001", label: "P001 Container booking — Dubai order", mark: "success" },
              { href: "/project-P009", label: "P009 Dubai order — documents", mark: "success" },
              { href: "/project-P002", label: "P002 Supplier onboarding — spice growers", mark: "success" },
              { href: "/project-P003", label: "P003 Monthly GST filing — December", mark: "success" },
              { href: "/project-P004", label: "P004 Trade fair catalogue 2027", mark: "success" },
              { href: "/project-P005", label: "P005 Rotterdam shipment — cashew lot 14", mark: "success" },
              { href: "/project-P006", label: "P006 Mumbai key accounts — Q1 plan", mark: "success" },
              { href: "/project-P008", label: "P008 Export incentive claims (RoDTEP)", mark: "warning" },
            ],
          },
          {
            label: "Completed",
            total: 1,
            records: [{ href: "/project-P007", label: "P007 Warehouse stock audit — Q3", mark: "offline" }],
          },
        ],
      },
      {
        label: "Time",
        links: [
          { href: "/work-timesheets", label: "Timesheets", icon: "calendar-grid", count: 12 },
          { href: "/work-eod", label: "Daily report", icon: "document" },
          { href: "/work-untagged", label: "Untagged time", icon: "tag" },
          { href: "/work-check", label: "Task vs activity", icon: "compare", count: 6 },
          { href: "/work-estimates", label: "Estimated vs actual", icon: "chart" },
        ],
      },
      {
        label: "Clients and billing",
        links: [
          { href: "/work-clients", label: "Clients", icon: "building" },
          { href: "/work-budgets", label: "Budgets", icon: "capacity" },
        ],
      },
      { label: "People", links: [{ href: "/work-org", label: "Org chart and archive", icon: "users" }] },
      {
        label: "Reports",
        links: [
          { href: "/rep-list", label: "Standard reports", icon: "document" },
          { href: "/rep-schedules", label: "Scheduled emails", icon: "mail", count: 3 },
          { href: "/rep-scorecard", label: "Weekly scorecard", icon: "chart" },
        ],
      },
      {
        label: "Account",
        links: [
          { href: "/me-profile", label: "My profile", icon: "user" },
          { href: "/set-checklist", label: "Set-up checklist", icon: "checkbox", count: 1 },
          { href: "/set-import", label: "Import from spreadsheet", icon: "upload" },
          { href: "/set-home", label: "Settings", icon: "settings" },
        ],
      },
    ],
  },
} satisfies Record<string, Menu>;
