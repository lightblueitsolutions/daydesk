"use client";

import { UsernameField } from "@/modules/sign-in/username-field";
import { FormProblem, PageForm, SendButton } from "@/ui/form";
import { changeUsername } from "./actions";

export function UsernameForm({ username }: { username: string }) {
  return (
    <PageForm action={changeUsername} first={{}}>
      {(answer) => (
        <>
          <UsernameField
            key={username}
            current={username}
            taken="This username is already used in DayDesk."
            hint="Must be unique across DayDesk."
            beside={<SendButton small>Change</SendButton>}
          />
          <FormProblem>{answer.problem}</FormProblem>
        </>
      )}
    </PageForm>
  );
}
