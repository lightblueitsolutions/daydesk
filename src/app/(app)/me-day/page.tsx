import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getMe } from "@/modules/me/data";
import { getMyDay } from "@/modules/overview/data";
import { MyDay, MyDayHead } from "@/modules/overview/my-day";
import { firstPage } from "@/modules/sign-in/addresses";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "My Day" };
export const instant = false;

export default async function MyDayPage() {
  // In Background mode nothing is said about it (03-screens.md section 6).
  if (!(await getMe()).my_day) redirect(firstPage);
  return (
    <Suspense
      fallback={
        <>
          <MyDayHead />
          <LoadingState />
        </>
      }
    >
      <Mine />
    </Suspense>
  );
}

async function Mine() {
  const days = await getMyDay();
  // It was switched off just now.
  if (!days) redirect(firstPage);
  return <MyDay days={days} />;
}
