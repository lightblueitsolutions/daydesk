import type { Entry, Verdict } from "./list";

/** Ready-made lists to begin with. Everything in them can be changed afterwards, and a template never changes what stands
 * on a list already. An app goes by the name that Windows shows for it. */
type Marked = Partial<Record<Verdict, { apps?: string[]; sites?: string[] }>>;
export type Template = { id: string; name: string; about: string; entries: Pick<Entry, "kind" | "name" | "verdict">[] };

const everyone: Marked = {
  productive: {
    apps: [
      "Microsoft Excel",
      "Microsoft Word",
      "Microsoft PowerPoint",
      "Microsoft Outlook",
      "Microsoft OneNote",
      "Microsoft Access",
      "Microsoft Teams", // words-ok: a program's name
      "LibreOffice",
      "Adobe Acrobat",
      "Adobe Acrobat Reader",
      "Zoom Meetings",
      "Slack",
    ],
    sites: [
      "mail.google.com",
      "docs.google.com",
      "drive.google.com",
      "calendar.google.com",
      "meet.google.com",
      "office.com",
      "outlook.office.com",
      "teams.microsoft.com",
      "sharepoint.com",
      "zoho.com",
      "zoho.in",
      "zoom.us",
      "slack.com",
    ],
  },
  neutral: {
    apps: ["Google Chrome", "Microsoft Edge", "Firefox", "Windows Explorer", "Notepad", "WhatsApp"],
    sites: ["google.com", "bing.com", "web.whatsapp.com", "linkedin.com", "wikipedia.org", "chatgpt.com", "claude.ai"],
  },
  unproductive: {
    apps: ["Steam", "Spotify", "VLC media player"],
    sites: [
      "youtube.com",
      "netflix.com",
      "primevideo.com",
      "hotstar.com",
      "sonyliv.com",
      "spotify.com",
      "facebook.com",
      "instagram.com",
      "x.com",
      "reddit.com",
      "pinterest.com",
      "snapchat.com",
      "amazon.in",
      "flipkart.com",
      "myntra.com",
      "meesho.com",
      "cricbuzz.com",
      "espncricinfo.com",
      "dream11.com",
      "poki.com",
    ],
  },
};

const made = (id: string, name: string, about: string, own: Marked): Template => {
  const entries = new Map<string, Template["entries"][number]>();
  // What the template says itself stands in for what they all say.
  for (const marked of [everyone, own])
    for (const verdict of ["productive", "neutral", "unproductive"] as const) {
      for (const app of marked[verdict]?.apps ?? []) entries.set(`app ${app}`, { kind: "app", name: app, verdict });
      for (const site of marked[verdict]?.sites ?? [])
        entries.set(`site ${site}`, { kind: "site", name: site, verdict });
    }
  return { id, name, about, entries: [...entries.values()] };
};

export const templates: Template[] = [
  made(
    "office",
    "Everyday office",
    "Documents, email and meetings. Social media, films, shopping and games count against.",
    {},
  ),
  made("accounts", "Accounts and tax", "The everyday office, with Tally, GST, income tax and banking.", {
    productive: {
      apps: ["TallyPrime", "Tally.ERP 9", "BUSY", "Marg ERP", "Calculator"],
      sites: [
        "gst.gov.in",
        "incometax.gov.in",
        "tdscpc.gov.in",
        "mca.gov.in",
        "epfindia.gov.in",
        "esic.gov.in",
        "ewaybillgst.gov.in",
        "cleartax.in",
        "intuit.com",
        "onlinesbi.sbi",
        "hdfcbank.com",
        "icicibank.com",
        "axisbank.com",
        "federalbank.co.in",
        "fednetbank.com",
      ],
    },
  }),
  made("sales", "Sales and customer service", "The everyday office, with WhatsApp, LinkedIn and customer lists.", {
    productive: {
      apps: ["WhatsApp"],
      sites: [
        "web.whatsapp.com",
        "business.whatsapp.com",
        "linkedin.com",
        "salesforce.com",
        "force.com",
        "hubspot.com",
        "freshworks.com",
        "freshdesk.com",
        "zendesk.com",
        "indiamart.com",
        "justdial.com",
        "maps.google.com",
      ],
    },
  }),
  made("design", "Design and marketing", "Design tools and social media count as work, and YouTube is neutral.", {
    productive: {
      apps: ["CorelDRAW", "Figma", "Canva", "Paint", "Blender"],
      sites: [
        "canva.com",
        "figma.com",
        "adobe.com",
        "freepik.com",
        "unsplash.com",
        "behance.net",
        "pinterest.com",
        "facebook.com",
        "instagram.com",
        "linkedin.com",
        "x.com",
        "ads.google.com",
        "analytics.google.com",
        "mailchimp.com",
      ],
    },
    neutral: { sites: ["youtube.com"] },
  }),
  made("pharmacy", "Pharmacy and clinic counter", "Billing and stock, medicine information and health portals.", {
    productive: {
      apps: ["Marg ERP", "TallyPrime", "Tally.ERP 9", "GoFrugal", "Calculator", "WhatsApp"],
      sites: [
        "web.whatsapp.com",
        "1mg.com",
        "pharmeasy.in",
        "drugs.com",
        "medscape.com",
        "mims.com",
        "practo.com",
        "abdm.gov.in",
        "cdsco.gov.in",
        "gst.gov.in",
      ],
    },
  }),
  made("software", "Software and IT", "Code editors, terminals and the websites that developers work with.", {
    productive: {
      apps: [
        "Visual Studio Code",
        "Cursor",
        "IntelliJ IDEA",
        "Android Studio",
        "Windows PowerShell",
        "Windows Command Processor",
        "Postman",
        "Docker Desktop",
        "Notepad++",
        "Remote Desktop Connection",
      ],
      sites: [
        "github.com",
        "gitlab.com",
        "bitbucket.org",
        "atlassian.net",
        "stackoverflow.com",
        "developer.mozilla.org",
        "learn.microsoft.com",
        "npmjs.com",
        "vercel.com",
        "supabase.com",
        "console.aws.amazon.com",
        "portal.azure.com",
        "console.cloud.google.com",
        "figma.com",
        "chatgpt.com",
        "claude.ai",
      ],
    },
  }),
];

export const templateRows = ({ entries }: Template) =>
  entries.map(({ kind, name, verdict }) => ({ kind, name, group: verdict }));
