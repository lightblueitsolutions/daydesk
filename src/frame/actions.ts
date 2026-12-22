"use client";

import { unstable_rethrow, useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { showToast } from "@/ui/toast";

const isOnline = () =>
  fetch("/api/version", { cache: "no-store", signal: AbortSignal.timeout(8000) }).then(
    (answer) => answer.ok,
    () => false,
  );

/**
 * Loads the page's data again and keeps the page as it is. Without internet the browser would replace the page with its
 * own error, losing what the person typed, so the connection is tried first.
 */
export function useRefresh() {
  const router = useRouter();
  const [refreshing, start] = useTransition();
  const afterwards = useRef("");
  useEffect(() => {
    if (refreshing || !afterwards.current) return;
    showToast(afterwards.current);
    afterwards.current = "";
  }, [refreshing]);
  const refresh = (message: string, before?: () => void) =>
    start(async () => {
      if (!(await isOnline())) return showToast("No internet. Check the connection and try again.");
      before?.();
      afterwards.current = message;
      start(() => router.refresh());
    });
  return [refreshing, refresh] as const;
}

export function useSignOut(signOut: () => Promise<void>) {
  const [leaving, start] = useTransition();
  const leave = () =>
    start(async () => {
      try {
        await signOut();
      } catch (error) {
        unstable_rethrow(error);
        showToast("Couldn't sign out. Try again.");
      }
    });
  return [leaving, leave] as const;
}
