"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import { TextField } from "@/ui/form";
import { usernameIsFree } from "./actions";
import { usernameProblem } from "./words";

/** Says while the person types whether a username is free. Saving checks it again. */
export function UsernameField({
  current,
  link,
  taken,
  hint,
  ...rest
}: { current: string; link?: string; taken: string; hint: string } & Pick<
  ComponentProps<typeof TextField>,
  "beside" | "className"
>) {
  const [found, setFound] = useState<{ mistake?: string | null; hint?: string }>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const newest = useRef("");
  useEffect(() => () => clearTimeout(timer.current), []);

  const look = (typed: string) => {
    clearTimeout(timer.current);
    newest.current = typed;
    if (typed.trim().toLowerCase() === current) return setFound({ mistake: null });
    timer.current = setTimeout(async () => {
      const problem = usernameProblem(typed);
      if (problem) return setFound({ mistake: problem });
      const free = await usernameIsFree(typed, link);
      if (newest.current !== typed) return;
      setFound(free === undefined ? {} : free ? { mistake: null, hint: "This username is free." } : { mistake: taken });
    }, 300);
  };

  return (
    <TextField
      {...rest}
      name="username"
      label="Username"
      autoComplete="username"
      autoCapitalize="none"
      spellCheck={false}
      defaultValue={current}
      hint={found.hint ?? hint}
      mistake={found.mistake}
      onChange={(event) => look(event.target.value)}
    />
  );
}
