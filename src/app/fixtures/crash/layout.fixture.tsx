import { Suspense, type ReactNode } from "react";
import { DemoFrame } from "../demo-frame";

export default function CrashLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense>
      <DemoFrame module="mon" menu="mon" place={{ trail: [], title: "Crash" }}>
        <Suspense>{children}</Suspense>
      </DemoFrame>
    </Suspense>
  );
}
