"use client";

import { ErrorState } from "@/ui/states";

export const FailedState = () => <ErrorState retry={() => location.reload()} />;
