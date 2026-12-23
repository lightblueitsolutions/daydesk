"use client";

import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "./button";

type DialogProps = { title: string; note?: string; wide?: boolean; onClose: () => void; children: ReactNode };

/**
 * The browser's own dialog keeps the keyboard inside, closes with Escape and gives the focus back.
 * Draw it only while it is open. It is drawn at the end of the page, so it never takes on the look of the place that
 * opened it, such as the dark top bar.
 */
function useOpenDialog(onClose: () => void) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const opener = document.activeElement;
    element?.showModal();
    element?.querySelector<HTMLElement>("form :is(input:not([type=hidden]), select, textarea, .btn.pri)")?.focus();
    return () => {
      element?.close();
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);
  const pressedOutside = useRef(false);
  return {
    ref: dialog,
    // Escape is handled here because Chrome lets a second Escape skip "cancel" and shut the dialog by itself.
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
      event.preventDefault();
      onClose();
    },
    // The back button on an Android phone, or Escape when nothing has the keyboard. When the browser won't be stopped,
    // it shuts the dialog, and onClose below opens it again to ask.
    onCancel: (event: React.SyntheticEvent) => {
      if (!event.cancelable) return;
      event.preventDefault();
      onClose();
    },
    onClose: () => {
      if (dialog.current?.open !== false) return;
      dialog.current.showModal();
      onClose();
    },
    // Only a whole click outside the box closes it, not selecting text and letting go outside.
    onMouseDown: (event: React.MouseEvent) => {
      pressedOutside.current = event.target === event.currentTarget;
    },
    onClick: (event: React.MouseEvent) => {
      if (pressedOutside.current && event.target === event.currentTarget) onClose();
    },
  };
}

const CloseButton = ({ onClose }: { onClose: () => void }) => (
  <span className="on-dark">
    <Button look="quiet" small icon="close" aria-label="Close" onClick={onClose} />
  </span>
);

export function Popup({ title, note, wide, onClose, children }: DialogProps) {
  return createPortal(
    <dialog className="ov on" aria-label={title} {...useOpenDialog(onClose)}>
      <div className={wide ? "box" : "box sm"}>
        <div className="bh">
          <b>{title}</b>
          {note && <span className="muted small">{note}</span>}
          <span className="sp" />
          <CloseButton onClose={onClose} />
        </div>
        {children}
      </div>
    </dialog>,
    document.body,
  );
}

const never = () => () => {};
/** An address can open a side panel right away. It comes when the page is in the browser, because it is drawn at its end. */
export function SidePanel(props: DialogProps) {
  const inBrowser = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  return inBrowser && <OpenPanel {...props} />;
}

function OpenPanel({ title, onClose, children }: DialogProps) {
  return createPortal(
    <dialog className="drawer on" aria-label={title} {...useOpenDialog(onClose)}>
      <div className="dh">
        <b>{title}</b>
        <span className="sp" />
        <CloseButton onClose={onClose} />
      </div>
      <div className="db">{children}</div>
    </dialog>,
    document.body,
  );
}
