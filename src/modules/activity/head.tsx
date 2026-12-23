"use client";

import type { ReactNode } from "react";
import { useTerms } from "@/modules/words/context";
import { PageHead } from "@/ui/page";

export function PeopleHead({ actions }: { actions?: ReactNode }) {
  const { team } = useTerms();
  return (
    <PageHead
      title="People"
      description={`Everyone monitored in your ${team.many} and viewing scope. Managers are monitored too and see their own data.`}
      actions={actions}
    />
  );
}
