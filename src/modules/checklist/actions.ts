"use server";

import { change } from "@/modules/settings/server";
import type { SaveResult } from "@/ui/form";
import type { Step } from "./steps";

export const tickStep = async (step: Step): Promise<SaveResult> => change("/set-checklist", "checklist_tick", { step });
