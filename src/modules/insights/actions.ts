"use server";

import { change } from "@/modules/settings/server";
import type { SaveResult } from "@/ui/form";
import { insightsPage } from "./insights";

/** The app in this flag moves or clicks by itself for a good reason. */
export const allowApp = async (flag: string): Promise<SaveResult> => change(insightsPage, "input_app_allow", { flag });
export const disallowApp = async (id: string): Promise<SaveResult> =>
  change(insightsPage, "input_app_disallow", { id });
