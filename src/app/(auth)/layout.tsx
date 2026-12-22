import type { ReactNode } from "react";
import { BesideBrand } from "@/modules/sign-in/card";

export default function BeforeSignInLayout({ children }: { children: ReactNode }) {
  return <BesideBrand>{children}</BesideBrand>;
}
