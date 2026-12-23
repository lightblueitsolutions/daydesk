"use client";

import { usePathname, useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { dayLabel, daysToChoose } from "./day";

/** Opens the same page for another day. */
export function DayPicker({ day, today }: { day: string; today: string }) {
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
          router.push(`${path}?day=${target.value}`);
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
