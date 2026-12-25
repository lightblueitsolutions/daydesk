"use client";

import { AllDevicesHead } from "@/modules/devices/head";
import { ErrorState } from "@/ui/states";

export default function AllDevicesError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <AllDevicesHead />
      <ErrorState text="Couldn't load devices." error={error} retry={retry} />
    </>
  );
}
