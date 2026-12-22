import type { ReactNode } from "react";
import { PageHead } from "@/ui/page";

export const PeopleHead = ({ actions }: { actions?: ReactNode }) => (
  <PageHead
    title="People"
    description="Everyone monitored in your teams and viewing scope. Managers are monitored too and see their own data."
    actions={actions}
  />
);

/** The list, on the day that the person's page shows. */
export const backToPeople = (day?: string) => ({
  href: day ? `/mon-people?day=${day}` : "/mon-people",
  label: "People",
});

/** A User ID from an address. Nothing when nobody can have it. */
export const userNumber = (typed: string) => (/^[1-9]\d{7}$/.test(typed) ? typed : undefined);
