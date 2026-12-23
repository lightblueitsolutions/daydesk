"use client";

import { usePathname, useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { dayLabel, daysToChoose } from "./day";

/** Opens the same page for another day, and for the same person where the page has one in its address. */
export function DayPicker({ day, today, who }: { day: string; today: string; who?: string }) {
  const router = useRouter();
  const path = usePathname();
  const [shown, show] = useOptimistic(day);
  const [, start] = useTransition();
  return (
    <select
      className="inp"
      style={{ width: "auto" }}
      aria-label="Day"
      value={shown}
      onChange={({ target }) =>
        start(() => {
          show(target.value);
          router.push(`${path}?${new URLSearchParams({ ...(who && { who }), day: target.value })}`);
        })
      }
    >
      {daysToChoose(day, today).map((one) => (
        <option key={one} value={one}>
          {dayLabel(one, today)}
        </option>
      ))}
    </select>
  );
}
