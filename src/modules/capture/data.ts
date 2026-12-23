import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { CaptureSettings, Switches } from "./capture";

export const getCaptureSettings = async () => run<CaptureSettings>(await asPerson(), "capture_list");
/** The switches of the whole company. */
export const getCaptureSwitches = async () => run<Switches>(await asPerson(), "capture_switches");
