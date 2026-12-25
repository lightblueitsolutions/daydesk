/**
 * The AI apps that the page explains, as their own help pages had it on the day below. Each step was read there, not
 * guessed. "tried" is for those that really connected to the live site. An app stands here only when it can add a server
 * by its address and lets the person sign in to it.
 */
export const readOn = "2026-12-25";

export type AiApp = {
  id: string;
  name: string;
  /** Two letters in place of its logo, which its maker has to allow first (docs/decision-log.md, 25 December 2026). */
  mark?: string;
  /** What kind of app it is, in two or three words. */
  kind: "Chat app" | "Coding app" | "Command line" | "Agent builder" | "Any other app";
  /** Who can add a connector there. */
  plan: string;
  /** Something to know before starting. */
  know?: string;
  /** Where it doesn't work, in a few words for its badge. */
  only?: string;
  steps: string[];
  /** What to type or paste instead of the link alone. */
  paste?: (link: string) => string;
  /** A link that opens the app and fills everything in. */
  opens?: { label: string; href: (link: string) => string };
  /** Its page where the first step happens. */
  at?: string;
  tried?: true;
  help?: string;
  /** How it introduces itself. Only the person's own connections are compared with it, for the badge on its tile. */
  introduces: RegExp;
};

const allow = "Your browser opens DayDesk. Sign in, check the name of the app and press Allow.";
/** The link in letters that every browser and shell takes, as the app's own documentation asks for it. */
const cursorLink = (link: string) =>
  `cursor://anysphere.cursor-deeplink/mcp/install?name=DayDesk&config=${encodeURIComponent(btoa(JSON.stringify({ url: link })))}`;

export const aiApps: AiApp[] = [
  {
    id: "claude",
    name: "Claude",
    mark: "Cl",
    kind: "Chat app",
    plan: "Every plan. The Free plan takes one custom connector.",
    // words-ok: the name of a plan there
    know: "On a Team or Enterprise plan an owner adds it first, under Organization settings, Connectors.",
    steps: [
      "Open claude.ai/customize/connectors.",
      "Press + Add, then Add custom connector.",
      "Paste your DayDesk link and press Continue.",
      "Name it DayDesk and press Add. Then connect it.",
      allow,
    ],
    tried: true,
    at: "https://claude.ai/customize/connectors",
    help: "https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp",
    introduces: /^claude(?!.*code)/i,
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    mark: "Ch",
    kind: "Chat app",
    plan: "Business, Enterprise and Edu, when an admin or owner adds it or allows you to. Pro: it can look things up, but change nothing.",
    know: "Only in the browser, not in the phone app.",
    steps: [
      "Open chatgpt.com/plugins.",
      "Press the plus button, then Add custom MCP server.",
      "Name it DayDesk and paste your DayDesk link under Connection.",
      "Choose OAuth as the way to sign in.",
      "Read the warning, tick the box and press Create as a plugin.",
      allow,
    ],
    at: "https://chatgpt.com/plugins",
    help: "https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt",
    introduces: /chatgpt|openai/i,
  },
  {
    id: "cursor",
    name: "Cursor",
    mark: "Cu",
    kind: "Coding app",
    plan: "Its help page names no plan.",
    know: "Since 30 November 2026 its maker calls it Grok Build. It is the same app.",
    steps: [
      "Press Add to Cursor below. The app opens with everything filled in.",
      "Press Install.",
      "If it doesn't ask you to sign in, open Customize in its sidebar and connect DayDesk there.",
      allow,
    ],
    opens: { label: "Add to Cursor", href: cursorLink },
    tried: true,
    help: "https://docs.grok.com/build/agents-window/mcp.md",
    introduces: /cursor|grok build/i,
  },
  {
    id: "gemini",
    name: "Gemini",
    mark: "Ge",
    kind: "Chat app",
    plan: "A personal Google account, 18 years or older. No work or school accounts.",
    know: "Google offers this in the United States only, and in English.",
    only: "US only",
    steps: [
      "Open gemini.google.com on a computer.",
      "Open Settings, then Connected Apps.",
      "Under Custom apps, press Add a custom app.",
      "Paste your DayDesk link and press Next.",
      allow,
    ],
    at: "https://gemini.google.com",
    help: "https://support.google.com/gemini/answer/17209137",
    introduces: /gemini(?!.*\bcli\b)/i,
  },
  {
    id: "grok",
    name: "Grok",
    mark: "Gr",
    kind: "Chat app",
    plan: "Every plan.",
    // words-ok: a role there
    know: "On Grok Business and Enterprise a team admin adds it first.",
    steps: ["Open grok.com/connectors.", "Press New Connector, then Custom.", "Paste your DayDesk link.", allow],
    at: "https://grok.com/connectors",
    help: "https://docs.grok.com/grok/connectors",
    introduces: /grok(?! build)|xai/i,
  },
  {
    id: "perplexity",
    name: "Perplexity",
    mark: "Pe",
    kind: "Chat app",
    plan: "Its help page names no plan. In an organisation an admin adds it.",
    steps: [
      "Open Plugins in the sidebar.",
      "Press Add custom, then Add MCP connector, and choose Remote.",
      "Name it DayDesk, paste your DayDesk link and choose OAuth.",
      "Tick the box, press Add as plugin, then Connect.",
      allow,
    ],
    help: "https://www.perplexity.ai/help-center/en/articles/13915507-adding-custom-remote-connectors",
    introduces: /perplexity/i,
  },
  {
    id: "mistral",
    name: "Mistral Vibe",
    mark: "Mi",
    kind: "Chat app",
    plan: "Every plan. On Free, Pro and Max you are your own admin.",
    know: "It was called Le Chat before. In an organisation an admin adds it.",
    steps: [
      "Open the Connectors page.",
      "Press + Add Connector and open Custom MCP Connector.",
      "Name it daydesk, without spaces, and paste your DayDesk link.",
      "Press Connect.",
      allow,
    ],
    help: "https://docs.mistral.ai/vibe/work/web/connectors/mcp-connectors",
    introduces: /mistral|\ble ?chat\b/i,
  },
  {
    id: "copilot",
    name: "Microsoft Copilot Studio",
    mark: "MC",
    kind: "Agent builder",
    plan: "For whoever builds your company's Copilot agents.",
    know: "It adds DayDesk to one agent, not to the Copilot app itself.",
    steps: [
      "Open the Tools page of your agent and press Add a tool, then New tool.",
      "Choose Model Context Protocol.",
      "Name it DayDesk, describe it and paste your DayDesk link.",
      "Choose OAuth 2.0, then Dynamic discovery, and press Create.",
      "Press Next, then Create a new connection.",
      allow,
      "Press Add to agent.",
    ],
    help: "https://learn.microsoft.com/en-us/microsoft-copilot-studio/mcp-add-existing-server-to-agent",
    introduces: /copilot studio|power (platform|apps|automate)|microsoft copilot/i,
  },
  {
    id: "vscode",
    name: "Visual Studio Code",
    mark: "VS",
    kind: "Coding app",
    plan: "With GitHub Copilot switched on.",
    steps: [
      "Open the Command Palette and run MCP: Add Server.",
      "Choose HTTP and paste your DayDesk link.",
      "Name it daydesk and choose Global.",
      allow,
    ],
    help: "https://code.visualstudio.com/docs/agent-customization/mcp-servers",
    introduces: /visual studio code|vs ?code/i,
  },
  {
    id: "claude-code",
    name: "Claude Code",
    mark: "CC",
    kind: "Command line",
    plan: "Every plan that has Claude Code.",
    know: "A connector that you added in Claude with the same account is there already.",
    steps: [
      "Paste the command below into your terminal.",
      "Start claude and type /mcp.",
      "Choose daydesk, then Authenticate.",
      allow,
    ],
    paste: (link) => `claude mcp add --scope user --transport http daydesk ${link}`,
    help: "https://code.claude.com/docs/en/mcp-quickstart",
    introduces: /claude.*code/i,
  },
  {
    id: "gemini-cli",
    name: "Gemini CLI",
    mark: "GC",
    kind: "Command line",
    plan: "Its help page names no plan.",
    know: "It has to run on your own computer, because the sign-in comes back to it there.",
    steps: ["Paste the command below into your terminal.", "Start gemini and type /mcp auth daydesk.", allow],
    paste: (link) => `gemini mcp add --scope user --transport http daydesk ${link}`,
    help: "https://geminicli.com/docs/tools/mcp-server.md",
    introduces: /gemini.*\bcli\b/i,
  },
  {
    id: "other",
    name: "Another app",
    kind: "Any other app",
    plan: "Any app that takes a remote MCP server with OAuth.",
    know: "If it asks for a client ID, a key or a password, it can't connect to DayDesk.",
    steps: [
      "Open the app's settings and find Connectors, sometimes called MCP servers.",
      "Add a custom one, name it DayDesk and paste your link.",
      "If it asks how to sign in, choose OAuth.",
      allow,
    ],
    introduces: /(?!)/,
  },
];

/** Which of them a connection is, by the name that it gave itself. Any other name is "Another app". */
export const appOf = (called: string) => aiApps.find(({ introduces }) => introduces.test(called)) ?? aiApps.at(-1)!;
