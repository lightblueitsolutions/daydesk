"use server";

import { change } from "@/modules/settings/server";
import { words } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";

export async function saveCompany(typed: FormData): Promise<SaveResult> {
  return change(
    "/set-org",
    "company_update",
    { legal_name: words(typed, "name"), short: words(typed, "short"), tax_number: words(typed, "gstin") },
    {
      "invalid: name": { fields: { name: "Enter the legal name." } },
      "invalid: short": { fields: { short: "Enter a short name of 2 to 40 letters." } },
      "invalid: gstin": { fields: { gstin: "A GSTIN has 15 letters and digits, such as 32ABCDE1234F1Z5." } },
    },
  );
}
