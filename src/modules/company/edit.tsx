"use client";

import { useState } from "react";
import { Button } from "@/ui/button";
import { FormPopup, TextField } from "@/ui/form";
import { saveCompany } from "./actions";
import type { Company } from "./data";

export function EditCompany({ company }: { company: Pick<Company, "name" | "short_name" | "gstin"> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button icon="settings" onClick={() => setOpen(true)}>
        Edit
      </Button>
      {open && (
        <FormPopup title="Edit Organisation Profile" save={saveCompany} done="Saved" onClose={() => setOpen(false)}>
          <TextField name="name" label="Legal name" defaultValue={company.name} maxLength={120} />
          <div className="grid g2">
            <TextField
              name="short"
              label="Short name"
              hint="Shown in the top bar"
              defaultValue={company.short_name}
              maxLength={40}
            />
            <TextField name="gstin" label="GSTIN" defaultValue={company.gstin ?? ""} maxLength={15} />
          </div>
        </FormPopup>
      )}
    </>
  );
}
