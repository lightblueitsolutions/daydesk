"use client";

import { UsernameField } from "@/modules/sign-in/username-field";
import { PageForm, SendButton } from "@/ui/form";
import { changeUsername } from "./actions";

export function UsernameForm({ username }: { username: string }) {
  return (
    <PageForm action={changeUsername} first={{}}>
      {() => (
        <UsernameField
          key={username}
          current={username}
          taken="This username is already used in DayDesk."
          hint="Must be unique across DayDesk."
          beside={<SendButton small>Change</SendButton>}
        />
      )}
    </PageForm>
  );
}
