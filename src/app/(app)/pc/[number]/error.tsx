"use client";

import { useParams } from "next/navigation";
import { backToAllPcs } from "@/modules/pcs/head";
import { PageHead } from "@/ui/page";
import { ErrorState } from "@/ui/states";

export default function OnePcError({ error, retry }: { error: unknown; retry: () => void }) {
  const { number } = useParams<{ number: string }>();
  return (
    <>
      <PageHead back={backToAllPcs} title={number} />
      <ErrorState text="Couldn't load this PC." error={error} retry={retry} />
    </>
  );
}
