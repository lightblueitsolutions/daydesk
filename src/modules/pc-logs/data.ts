import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { Connection, Devices, DeviceTab, Log, PcLogs, SignIns, Snapshot } from "./logs";

export const getDevices = async (show: DeviceTab, page: number) =>
  ({ ...(await run<Devices>(await asPerson(), "devices_log", { show, page })), show }) as Devices;
export const getConnections = async (page: number) => run<Log<Connection>>(await asPerson(), "network_log", { page });
export const getSnapshots = async (page: number) =>
  run<Log<Snapshot> & { on: boolean }>(await asPerson(), "location_log", { page });
export const getSignIns = async (page: number) => run<Log<SignIns>>(await asPerson(), "sign_in_log", { page });
/** Nothing when the person may not see that PC. */
export const getPcLogs = async (number: string) =>
  run<PcLogs | null>(await asPerson(), "pc_logs", { pc_number: number });
