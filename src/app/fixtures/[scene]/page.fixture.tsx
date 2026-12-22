import { Suspense, type ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import type { SaveResult } from "@/ui/form";
import { Button } from "@/ui/button";
import { NotFound } from "@/ui/not-found";
import { PageHead } from "@/ui/page";
import { EmptyState, LoadingState } from "@/ui/states";
import type { FrameProps } from "@/frame/types";
import { DemoFrame } from "../demo-frame";
import { FailedState } from "../failed-state";
import { Teams } from "../teams";
import { demoNow, demoPc, demoPcs } from "../pcs";
import { AllPcsHead } from "@/modules/pcs/head";
import { PcList } from "@/modules/pcs/list";
import { OnePc } from "@/modules/pcs/one";
import { SubscriptionPage } from "@/modules/subscription/page";
import { RequestSeats } from "@/modules/subscription/request-seats";
import { SupportHead } from "@/modules/support/head";
import { SupportAccess } from "@/modules/support/panel";
import { demoSubscription } from "../subscription";

async function createTeam(typed: FormData): Promise<SaveResult> {
  "use server";
  await new Promise((done) => setTimeout(done, 300));
  if (typed.get("name") === "Signed out meanwhile") redirect("/fixtures/not-found");
  return typed.get("name") ? { ok: true } : { ok: false, fields: { name: "Enter a name." } };
}

const locationHead = (
  <PageHead
    title="Location Master"
    description="Locations and the areas inside them (the customer can rename both words). Each location has its own time zone; its reports use it."
    actions={
      <Button look="main" icon="plus">
        Add location
      </Button>
    }
  />
);

type Scene = Pick<FrameProps, "module" | "place"> & { menu: "mon" | "settings" | "work"; page: ReactNode };

const locationMaster = (state: ReactNode): Scene => ({
  module: "mon",
  menu: "settings",
  place: { trail: ["Settings", "Master Settings"], title: "Location Master", link: "/set-locations" },
  page: (
    <>
      {locationHead}
      {state}
    </>
  ),
});

const allPcs = (state: ReactNode, failed = false): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: [], title: "All PCs", link: "/mon-pcs" },
  page: (
    <>
      <AllPcsHead subscription={failed ? undefined : demoSubscription} />
      {state}
    </>
  ),
});

const onePc = (number: string, stopsToday = 0): Scene => ({
  module: "mon",
  menu: "mon",
  place: { trail: ["All PCs"], title: number, link: "/mon-pcs" },
  page: (
    <OnePc
      pc={demoPc(number)}
      stopsToday={stopsToday}
      when={demoNow}
      requestSeats={<RequestSeats inBanner subscription={demoSubscription} />}
    />
  ),
});

const support = (until?: string): Scene => ({
  module: "mon",
  menu: "settings",
  place: { trail: ["Settings", "Rule Settings", "General"], title: "Support Access", link: "/set-support" },
  page: (
    <>
      <SupportHead />
      <SupportAccess until={until} />
    </>
  ),
});

const scenes: Record<string, Scene> = {
  subscription: {
    module: "mon",
    menu: "settings",
    place: { trail: ["Settings", "Master Settings"], title: "Subscription", link: "/set-subscription" },
    page: <SubscriptionPage subscription={demoSubscription} {...demoNow} />,
  },
  support: support(),
  "support-on": support("23 Dec 11:40"),
  pcs: allPcs(<PcList mayInstall pcs={demoPcs} when={demoNow} subscription={demoSubscription} />),
  "pcs-loading": allPcs(<LoadingState />),
  "pcs-empty": allPcs(<PcList mayInstall pcs={[]} when={demoNow} />),
  "pcs-error": allPcs(<FailedState text="Couldn't load PCs." />, true),
  "pc-clock": onePc("PC-010"),
  "pc-offline": onePc("PC-012"),
  "pc-stopped": onePc("PC-016", 3),
  "pc-unassigned": onePc("PC-028"),
  "pc-waiting": onePc("PC-029"),
  "not-found": {
    module: "mon",
    menu: "mon",
    place: { trail: [], title: "Not found" },
    page: <NotFound home="/mon-home" />,
  },
  teams: {
    module: "mon",
    menu: "settings",
    place: { trail: ["Settings", "Master Settings"], title: "Teams", link: "/set-teams" },
    page: <Teams create={createTeam} />,
  },
  work: {
    module: "work",
    menu: "work",
    place: { trail: [], title: "Work dashboard", link: "/work-home" },
    page: <PageHead title="Work dashboard" />,
  },
  loading: locationMaster(<LoadingState />),
  empty: locationMaster(
    <EmptyState text="No locations yet. Add your first branch.">
      <Button look="main" small>
        Add location
      </Button>
    </EmptyState>,
  ),
  error: locationMaster(<FailedState />),
};

export const generateStaticParams = () => Object.keys(scenes).map((scene) => ({ scene }));

/** Made-up pages for the automatic tests. They are never built into the live site. */
export default async function FixturePage({ params }: { params: Promise<{ scene: string }> }) {
  const scene = scenes[(await params).scene];
  if (!scene) notFound();
  const { page, ...frame } = scene;
  return (
    <Suspense>
      <DemoFrame {...frame}>{page}</DemoFrame>
    </Suspense>
  );
}
