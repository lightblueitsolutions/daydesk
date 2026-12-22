"use client";

import { useEffect, useRef, useState } from "react";

const shown = new EventTarget();

/** A short message at the bottom of the screen for about two and a half seconds. */
export function showToast(text: string) {
  shown.dispatchEvent(new CustomEvent("toast", { detail: text }));
}

export function Toaster() {
  const [toast, setToast] = useState({ text: "", on: false });
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const show = (event: Event) => {
      clearTimeout(timer);
      // Shown afresh each time, so it lies above a pop-up that was opened since.
      box.current?.hidePopover();
      box.current?.showPopover();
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
    <div ref={box} popover="manual" className={toast.on ? "toast on" : "toast"} role="status" aria-live="polite">
      {toast.text}
    </div>
  );
}
