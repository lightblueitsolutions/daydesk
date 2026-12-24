"use client";

import { usePathname, useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { Button } from "@/ui/button";
import { Segments } from "@/ui/chips";
import { FormPopup, TextField } from "@/ui/form";
import { addressOf, daysTyped, periodOf, periods, periodWords, type Period } from "./period";

/** Opens the same page for another period, or the address that a page makes for it. */
export function PeriodPicker(props: { period: Period; today: string; address?: (period: Period) => string }) {
  const { period, today, address } = props;
  const router = useRouter();
  const path = usePathname();
  const [shown, show] = useOptimistic(period);
  const [, start] = useTransition();
  const [choosing, setChoosing] = useState(false);
  const open = (next: Period) =>
    start(() => {
      show(next);
      router.push(address?.(next) ?? `${path}?${addressOf(next)}`);
    });
  return (
    <>
      <Segments
        label="Period"
        options={periods}
        chosen={shown.key === "custom" ? undefined : shown.key}
        choose={(key) => open(periodOf(key, today))}
      />
      <Button icon="calendar" onClick={() => setChoosing(true)}>
        {shown.key === "custom" && shown.from && shown.to
          ? `Custom: ${periodWords({ from: shown.from, to: shown.to }, today)}`
          : "Custom"}
      </Button>
      {choosing && (
        <FormPopup
          title="Custom period"
          saveLabel="Show"
          onClose={() => setChoosing(false)}
          save={async (typed) => {
            const days = daysTyped(typed, today);
            if ("fields" in days) return { ok: false, fields: days.fields };
            open(days);
            return { ok: true };
          }}
        >
          <div className="grid g2">
            <TextField name="from" type="date" label="First day" max={today} defaultValue={shown.from ?? ""} />
            <TextField name="to" type="date" label="Last day" max={today} defaultValue={shown.to ?? today} />
          </div>
        </FormPopup>
      )}
    </>
  );
}
