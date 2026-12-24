"use client";

import { useRouter } from "next/navigation";
import { useId, useOptimistic, useTransition } from "react";
import { RightMissing } from "@/ui/locked";
import { Badge, Neutral } from "@/ui/marks";
import { PageHead } from "@/ui/page";
import { EmptyState } from "@/ui/states";
import { TabBar } from "@/ui/tabs";
import { LogList, deviceColumn, personColumn, SwitchedOff, whenColumn, type Reader } from "./list";
import { peripheralsPage, eventWords, type Peripherals, type PeripheralTab } from "./logs";

export const PeripheralsHead = () => (
  <PageHead
    title="Scans, USB and clipboard"
    description="Clipboard logging is a company switch, off by default, with its own retention period."
  />
);

type Props = { peripherals: Peripherals; page: number; reader: Reader; roleMaster: boolean };

/** What was plugged in, scanned and copied at the devices, each in its own tab. */
export function PeripheralLogs(props: Props) {
  const { counts, show } = props.peripherals;
  const id = useId();
  const router = useRouter();
  const [, start] = useTransition();
  const [open, setOpen] = useOptimistic(show);
  const tab = (key: PeripheralTab, words: string) => [key, words, counts[key] ?? undefined] as const;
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
            router.replace(`${peripheralsPage}?show=${next}`, { scroll: false });
          })
        }
      />
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${open}`}>
        <OpenLog {...props} />
      </div>
    </>
  );
}

function OpenLog({ peripherals, page, reader, roleMaster }: Props) {
  const off = peripherals.show === "clipboard" && !peripherals.clipboard_on && (
    <SwitchedOff
      icon="eye-off"
      text="Clipboard logging is switched off for the company. Nothing is logged."
      opensCompany={reader.opens.company}
    />
  );
  // What was logged while it was on stays.
  if (off && !(peripherals.rows && peripherals.found)) return off;
  if (!peripherals.rows) return <RightMissing right="screen_text.view" roleMaster={roleMaster} />;
  if (!peripherals.found) return <EmptyState text="Nothing logged in this period." />;
  const place = { page, address: `${peripheralsPage}?show=${peripherals.show}` };
  if (peripherals.show === "usb")
    return (
      <LogList
        {...place}
        title="USB devices"
        log={peripherals}
        columns={[
          whenColumn(reader.today),
          personColumn(),
          deviceColumn(reader),
          { head: "USB device", cell: ({ usb_device }) => usb_device },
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
  if (peripherals.show === "scans")
    return (
      <LogList
        {...place}
        title="Scans"
        log={peripherals}
        columns={[
          whenColumn(reader.today),
          personColumn(),
          deviceColumn(reader),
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
        log={peripherals}
        columns={[
          whenColumn(reader.today),
          personColumn(),
          deviceColumn(reader),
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
