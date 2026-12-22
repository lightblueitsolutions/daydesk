import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { FirstTheme } from "@/frame/first-theme";
import "@/styles/index.css";
import { Toaster } from "@/ui/toast";

export const metadata: Metadata = {
  title: { default: "DayDesk", template: "%s · DayDesk" },
  description: "DayDesk",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The view is chosen before React starts, so the server can't know it.
    <html lang="en-IN" suppressHydrationWarning>
      <head>
        <FirstTheme />
      </head>
      <body>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
