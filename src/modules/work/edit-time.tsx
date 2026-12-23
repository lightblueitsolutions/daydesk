"use client";

import { duration } from "@/lib/formats";
import { FormPopup, TextField } from "@/ui/form";
import type { TimeLine } from "./timer";
import { correctTime } from "./timer-actions";

export type Edited = Pick<TimeLine, "id" | "who" | "minutes">;

/** Puts right how long someone's timer ran, with the reason. */
export function EditTime({ code, time, onClose }: { code: string; time: Edited; onClose: () => void }) {
  return (
    <FormPopup
      title="Edit tracked time"
      note={`${code} · ${time.who}`}
      save={(typed) => correctTime(time.id, code, typed)}
      done="Time corrected · reason logged"
      onClose={onClose}
    >
      <TextField name="time" label="Correct time" defaultValue={duration(time.minutes)} maxLength={20} />
      <TextField
        name="reason"
        label="Reason (logged)"
        placeholder="e.g. Render ran overnight, confirmed by phone"
        maxLength={500}
      />
    </FormPopup>
  );
}
