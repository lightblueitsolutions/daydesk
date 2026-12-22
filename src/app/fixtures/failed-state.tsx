"use client";

import { ErrorState } from "@/ui/states";

export const FailedState = ({ text }: { text?: string }) => <ErrorState text={text} retry={() => location.reload()} />;
