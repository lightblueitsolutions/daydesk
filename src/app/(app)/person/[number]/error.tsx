"use client";

import { backToPeople } from "@/modules/activity/head";
import { PageHead } from "@/ui/page";
import { ErrorState } from "@/ui/states";

export default function PersonError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <PageHead back={backToPeople()} title="Person" />
      <ErrorState text="Couldn't load this person's day." error={error} retry={retry} />
    </>
  );
}
