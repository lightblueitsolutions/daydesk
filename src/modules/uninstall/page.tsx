"use client";

import Link from "next/link";
import { useState } from "react";
import { momentWords, type When } from "@/modules/devices/device";
import { Button } from "@/ui/button";
import { FormPopup, TextField } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Badge } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { useSaving } from "@/ui/saving";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { approveUninstall, sendNewCode } from "./actions";
import { requestsOnAPage, statusOf, uninstallPage, type UninstallRequest, type UninstallRequests } from "./uninstall";

export const UninstallHead = () => (
  <PageHead
    title="Uninstall requests"
    description="Uninstalling needs an approver's User ID (it only picks who gets the code) and an email code to that approver. Same customer only, 5 tries per hour per device. Every attempt alerts."
  />
);

/** Every attempt to remove DayDesk from a device, the newest first. */
export function UninstallList(
  props: UninstallRequests & {
    page: number;
    when: When;
    /** Whether the reader's role may approve. */
    mayApprove: boolean;
  },
) {
  const { found, requests, page, when, mayApprove } = props;
  const [open, setOpen] = useState<UninstallRequest>();
  if (!found) return <EmptyState text="No uninstall attempts." />;
  return (
    <div className="stack">
      {!mayApprove && (
        <div className="ban info">
          <Icon name="lock" />
          <span>
            Approving an uninstall is a sensitive right your role doesn&apos;t have. You can see attempts only.
          </span>
        </div>
      )}
      <Panel title="Attempts" flush>
        <Table
          rows={requests}
          rowKey={({ id }) => id}
          empty="Nothing to show."
          columns={[
            { head: "Request", cell: ({ number }) => <span className="mono">{number}</span> },
            {
              head: "Device",
              cell: ({ device }) => (
                <Link className="mono" href={`/device-${device}`}>
                  {device}
                </Link>
              ),
            },
            { head: "When", cell: ({ at }) => <span className="mono">{momentWords(at, when, true)}</span> },
            { head: "Approver User ID", cell: ({ typed }) => <span className="mono">{typed || "—"}</span> },
            { head: "Tries", number: true, cell: ({ tries }) => tries },
            {
              head: "Status",
              cell: (request) => {
                const [kind, words] = statusOf(request);
                return <Badge kind={kind}>{words}</Badge>;
              },
            },
            {
              head: "",
              cell: (request) =>
                !request.open ? (
                  "—"
                ) : request.mine && mayApprove ? (
                  <Button small look="main" onClick={() => setOpen(request)}>
                    Approve with code
                  </Button>
                ) : (
                  <span className="small muted">Waiting for {request.approver}</span>
                ),
            },
          ]}
        />
      </Panel>
      <Pager
        page={page}
        size={requestsOnAPage}
        total={found}
        address={(next) => (next > 1 ? `${uninstallPage}?page=${next}` : uninstallPage)}
      />
      {open && <Approve request={open} onClose={() => setOpen(undefined)} />}
    </div>
  );
}

function Approve({ request, onClose }: { request: UninstallRequest; onClose: () => void }) {
  const [sending, send] = useSaving();
  return (
    <FormPopup
      title="Approve uninstall"
      save={(typed) => approveUninstall(request.id, typed)}
      saveLabel="Approve"
      done="Approved · the program uninstalls on that device"
      onClose={onClose}
      aside={
        <Button disabled={sending} onClick={() => send(() => sendNewCode(request.id), "A new code is on its way")}>
          Send a new code
        </Button>
      }
    >
      <p style={{ marginBottom: 12 }}>
        We emailed a 6-digit code to you. Enter it to let the uninstall run on {request.device}.
      </p>
      <TextField
        name="code"
        label="Email code"
        mono
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={7}
        placeholder="6 digits"
      />
    </FormPopup>
  );
}
