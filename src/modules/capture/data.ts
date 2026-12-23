import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { CaptureSettings } from "./capture";

export const getCaptureSettings = async () => run<CaptureSettings>(await asPerson(), "capture_list");
