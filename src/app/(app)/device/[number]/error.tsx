"use client";

import { useParams } from "next/navigation";
import { backToAllDevices } from "@/modules/devices/device";
import { PageHead } from "@/ui/page";
import { ErrorState } from "@/ui/states";

export default function OneDeviceError({ error, retry }: { error: unknown; retry: () => void }) {
  const { number } = useParams<{ number: string }>();
  return (
    <>
      <PageHead back={backToAllDevices} title={number} />
      <ErrorState text="Couldn't load this device." error={error} retry={retry} />
    </>
  );
}
