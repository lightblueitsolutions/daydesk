"use client";

import { BudgetsHead } from "@/modules/work/budgets";
import { ErrorState } from "@/ui/states";

export default function BudgetsError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <BudgetsHead />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
