"use client";

import { useRef } from "react";
import { FormPopup, SelectField } from "@/ui/form";
import { exportClip, exportShots } from "./media-actions";

const Sensitive = () => (
  <p className="small muted" style={{ marginBottom: 12 }}>
    Media export is a sensitive right. Every export is written to the audit trail.
  </p>
);

type Props = {
  who: string;
  day: string;
  /** The hour that is open. A day without screenshots has none. */
  hour: number | null;
  mayRecordings: boolean;
  onClose: () => void;
};

/** Asks which screenshots, and as what. They come by a link when they are ready. */
export function ExportShots({ who, day, hour, mayRecordings, onClose }: Props) {
  // Pressing again after a lost answer asks for the same file, and doesn't have it made twice.
  const id = useRef("");
  return (
    <FormPopup
      title="Export screenshots"
      saveLabel="Export"
      done="Export started · you will get an email link valid 24 hours"
      onClose={onClose}
      save={(typed) => {
        id.current ||= crypto.randomUUID();
        const what = typed.get("what");
        return exportShots(id.current, {
          who,
          day,
          hour: what === "hour" ? hour : null,
          recordings: what === "all",
          format: typed.get("format") === "pdf" ? "pdf" : "zip",
        });
      }}
    >
      <Sensitive />
      <SelectField
        name="what"
        label="What"
        options={[
          ...(hour === null ? [] : [{ value: "hour", label: "This hour (screenshots)" }]),
          { value: "day", label: "This day (screenshots)" },
          ...(mayRecordings ? [{ value: "all", label: "This day (screenshots + recordings)" }] : []),
        ]}
      />
      <SelectField
        name="format"
        label="Format"
        options={[
          { value: "zip", label: "Zip of images" },
          { value: "pdf", label: "PDF contact sheet" },
        ]}
      />
    </FormPopup>
  );
}

/** Saves one clip as it is. */
export const ExportClip = ({ clip, onClose }: { clip: { id: string; number: string }; onClose: () => void }) => (
  <FormPopup
    title={`Export ${clip.number}`}
    saveLabel="Export"
    onClose={onClose}
    save={async () => {
      const found = await exportClip(clip.id);
      if (!found.ok) return found;
      // The store tells the browser to save it, so this page stays.
      window.location.assign(found.link);
      return { ok: true };
    }}
  >
    <Sensitive />
    <p>The clip is saved as a video file (MP4).</p>
  </FormPopup>
);
