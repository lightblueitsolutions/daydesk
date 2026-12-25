"use client";

import { Button } from "@/ui/button";
import type { IconName } from "@/ui/icon";
import { showToast } from "@/ui/toast";

/** Copies something, and says what to do when the browser doesn't let it. */
export const copyText = (text: string, done: string) =>
  navigator.clipboard.writeText(text).then(
    () => showToast(done),
    () => showToast("Couldn't copy. Select the text and copy it by hand."),
  );

export const CopyLink = ({ link }: { link: string }) => (
  <Button small onClick={() => copyText(link, "Link copied")}>
    Copy
  </Button>
);

type Props = {
  /** What is copied, for whoever can't see beside what the button stands. */
  about: string;
  text: string;
  done: string;
  icon?: IconName;
  children?: string;
};
export const Copy = ({ about, text, done, icon, children = "Copy" }: Props) => (
  <Button small icon={icon} aria-label={`${children}: ${about}`} onClick={() => copyText(text, done)}>
    {children}
  </Button>
);
