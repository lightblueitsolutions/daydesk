import type { Metadata } from "next";
import { Suspense } from "react";
import { firstPage } from "@/modules/sign-in/addresses";
import { getChoices, getHome, openWork } from "@/modules/work/data";
import { Home } from "@/modules/work/home";
import { NotFound } from "@/ui/not-found";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Work dashboard" };
export const instant = false;

export default async function WorkHomePage() {
  if (!(await openWork())) return <NotFound home={firstPage} />;
  return (
    <Suspense fallback={<LoadingState />}>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  const [home, offered] = await Promise.all([getHome(), getChoices()]);
  return <Home home={home} choices={offered.may_create_projects ? offered : undefined} />;
}
