"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/ui/button";
import { FormPopup, type SaveResult } from "@/ui/form";

/** The pop-up of one thing, with a button that removes it once the person has said yes. After a no, everything typed is
 * still there. */
export function Removable(props: {
  /** What the button and the question say, such as "Remove". */
  label: string;
  question: string;
  says: string;
  remove: () => Promise<SaveResult>;
  done: string;
  onClose: () => void;
  /** Where to go once it is gone, when that isn't the page behind. */
  onRemoved?: () => void;
  children: (remove: ReactNode) => ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      {props.children(
        <Button look="quiet" onClick={() => setAsking(true)}>
          {props.label}
        </Button>,
      )}
      {asking && (
        <FormPopup
          danger
          title={props.question}
          save={props.remove}
          saveLabel={props.label}
          done={props.done}
          onClose={() => setAsking(false)}
          onSaved={props.onRemoved ?? props.onClose}
        >
          <p>{props.says}</p>
        </FormPopup>
      )}
    </>
  );
}
