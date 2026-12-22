import type { Metadata } from "next";
import { NotFound } from "@/ui/not-found";

export const metadata: Metadata = { title: "Not found" };

export default function NotFoundPage() {
  return (
    <main className="content">
      <NotFound home="/" />
    </main>
  );
}
