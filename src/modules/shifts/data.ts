import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { ShiftsPage } from "./shifts";

export const getShifts = async () => run<ShiftsPage>(await asPerson(), "shifts_page");
