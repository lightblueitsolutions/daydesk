"use client";

import { Button } from "@/ui/button";
import { useSaving } from "@/ui/saving";
import { startExport } from "./actions";

export function StartExport({ main }: { main?: boolean }) {
  const [saving, save] = useSaving();
  return (
    <Button
      look={main ? "main" : undefined}
      icon={main ? "download" : undefined}
      disabled={saving}
      onClick={() =>
        save(
          startExport,
          "Export started · email with a 24-hour link when ready",
          undefined,
          "Couldn't start the export. Try again.",
        )
      }
    >
      Export all data
    </Button>
  );
}
