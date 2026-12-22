import { hostIn } from "@/lib/database/visitor";

/** The console's one address. Tests have a local one. Preview links have none, because they use the live database. */
function consoleHost() {
  if (process.env.VERCEL_ENV === "production") return "product.admin.console.daydesk.in";
  return process.env.VERCEL_ENV ? undefined : "product.admin.console.localhost";
}

export const isConsoleHost = (sent: Pick<Headers, "get">) => hostIn(sent) === consoleHost();
