"use client";

import { Button } from "@/ui/button";
import { showToast } from "@/ui/toast";

export const CopyLink = ({ link }: { link: string }) => (
  <Button
    small
    onClick={() =>
      navigator.clipboard.writeText(link).then(
        () => showToast("Link copied"),
        () => showToast("Couldn't copy. Select the link and copy it by hand."),
      )
    }
  >
    Copy
  </Button>
);
