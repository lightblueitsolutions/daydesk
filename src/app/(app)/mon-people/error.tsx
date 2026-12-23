"use client";

import { PeopleHead } from "@/modules/activity/head";
import { ErrorState } from "@/ui/states";

export default function PeopleError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <PeopleHead />
      <ErrorState text="Couldn't load people." error={error} retry={retry} />
    </>
  );
}
