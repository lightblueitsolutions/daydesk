"use client";

import { useEffect, useState } from "react";

const shown = new EventTarget();

/** A short message at the bottom of the screen for about two and a half seconds. */
export function showToast(text: string) {
  shown.dispatchEvent(new CustomEvent("toast", { detail: text }));
}

export function Toaster() {
  const [toast, setToast] = useState({ text: "", on: false });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const show = (event: Event) => {
      clearTimeout(timer);
      setToast({ text: (event as CustomEvent<string>).detail, on: true });
      timer = setTimeout(() => setToast((last) => ({ ...last, on: false })), 2400);
    };
    shown.addEventListener("toast", show);
    return () => {
      clearTimeout(timer);
      shown.removeEventListener("toast", show);
    };
  }, []);
  return (
    <div className={toast.on ? "toast on" : "toast"} role="status" aria-live="polite">
      {toast.text}
    </div>
  );
}
