import type { Metadata } from "next";
import { Suspense } from "react";
import { getMyDay } from "@/modules/overview/data";
import { MyDay, MyDayHead } from "@/modules/overview/my-day";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "My Day" };
export const instant = false;

export default function MyDayPage() {
  return (
    <Suspense
      fallback={
        <>
          <MyDayHead over="Interactive mode" />
          <LoadingState />
        </>
      }
    >
      <Mine />
    </Suspense>
  );
}

async function Mine() {
  return <MyDay days={await getMyDay()} />;
}
