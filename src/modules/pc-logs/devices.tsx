"use client";

import { useRouter } from "next/navigation";
import { useId, useOptimistic, useTransition } from "react";
import { RightMissing } from "@/ui/locked";
import { Badge, Neutral } from "@/ui/marks";
import { PageHead } from "@/ui/page";
import { EmptyState } from "@/ui/states";
import { TabBar } from "@/ui/tabs";
import { LogList, pcColumn, personColumn, SwitchedOff, whenColumn, type Reader } from "./list";
import { devicesPage, eventWords, type Devices, type DeviceTab } from "./logs";

export const DevicesHead = () => (
  <PageHead
    title="Scans, USB and clipboard"
    description="Clipboard logging is a company switch, off by default, with its own retention period."
  />
);

type Props = { devices: Devices; page: number; reader: Reader; roleMaster: boolean };

/** What was plugged in, scanned and copied at the PCs, each in its own tab. */
export function DeviceLogs(props: Props) {
  const { counts, show } = props.devices;
  const id = useId();
  const router = useRouter();
  const [, start] = useTransition();
  const [open, setOpen] = useOptimistic(show);
  const tab = (key: DeviceTab, words: string) => [key, words, counts[key] ?? undefined] as const;
  return (
    <>
      <TabBar
        id={id}
        label="Logs"
        tabs={[tab("usb", "USB"), tab("scans", "Scans"), tab("clipboard", "Clipboard")]}
        open={open}
        choose={(next) =>
          start(() => {
            setOpen(next);
            router.replace(`${devicesPage}?show=${next}`, { scroll: false });
          })
        }
      />
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${open}`}>
        <OpenLog {...props} />
      </div>
    </>
  );
}

function OpenLog({ devices, page, reader, roleMaster }: Props) {
  const off = devices.show === "clipboard" && !devices.clipboard_on && (
    <SwitchedOff
      icon="eye-off"
      text="Clipboard logging is switched off for the company. Nothing is logged."
      opensCompany={reader.opens.company}
    />
  );
  // What was logged while it was on stays.
  if (off && !(devices.rows && devices.found)) return off;
  if (!devices.rows) return <RightMissing right="screen_text.view" roleMaster={roleMaster} />;
  if (!devices.found) return <EmptyState text="Nothing logged in this period." />;
  const place = { page, address: `${devicesPage}?show=${devices.show}` };
  if (devices.show === "usb")
    return (
      <LogList
        {...place}
        title="USB devices"
        log={devices}
        columns={[
          whenColumn(reader.today),
          personColumn(),
          pcColumn(reader),
          { head: "Device", cell: ({ device }) => device },
          {
            head: "Event",
            cell: ({ event }) =>
              event === "plugged_in" ? (
                <Badge kind="warning">{eventWords[event]}</Badge>
              ) : (
                <Neutral>{eventWords[event]}</Neutral>
              ),
          },
        ]}
      />
    );
  if (devices.show === "scans")
    return (
      <LogList
        {...place}
        title="Scans"
        log={devices}
        columns={[
          whenColumn(reader.today),
          personColumn(),
          pcColumn(reader),
          { head: "Scanner", cell: ({ scanner }) => scanner },
          { head: "App", cell: ({ app }) => app ?? "—" },
          { head: "Saved file", cell: ({ file }) => (file ? <span className="mono">{file}</span> : "—") },
        ]}
      />
    );
  return (
    <div className="stack">
      {off}
      <LogList
        {...place}
        title="Clipboard"
        log={devices}
        columns={[
          whenColumn(reader.today),
          personColumn(),
          pcColumn(reader),
          {
            head: "Copied text (up to 1,000 characters)",
            wrap: true,
            cell: ({ text }) => text ?? <span className="subtle">Image copied (image not stored)</span>,
          },
        ]}
      />
    </div>
  );
}
