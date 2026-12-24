"use client";

import { PageHead } from "@/ui/page";
import { EmptyState } from "@/ui/states";
import { LogList, deviceColumn, whenColumn, type Reader } from "./list";
import { signInsPage, type Log, type SignIns } from "./logs";

export const SignInsHead = () => (
  <PageHead
    title="Failed Windows sign-ins"
    description="One-person and multi-user devices only. Alert rule: 3 in 10 minutes."
  />
);

/** Wrong Windows passwords. Those in a row at one account are one line. */
export function FailedSignIns({ log, page, reader }: { log: Log<SignIns>; page: number; reader: Reader }) {
  if (!log.found) return <EmptyState text="Nothing here yet." />;
  return (
    <LogList
      title="Failed sign-ins"
      log={log}
      page={page}
      address={signInsPage}
      columns={[
        whenColumn(reader.today),
        deviceColumn(reader),
        {
          head: "Windows account",
          cell: ({ account }) =>
            account ? <span className="mono">{account}</span> : <span className="subtle">Unknown account</span>,
        },
        { head: "Attempts", number: true, cell: ({ attempts }) => attempts },
      ]}
    />
  );
}
