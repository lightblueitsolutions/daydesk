import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { Peripherals, PeripheralTab, Log, Network, NetworkAsked, DeviceLogs, SignIns, Snapshot } from "./logs";

export const getPeripherals = async (show: PeripheralTab, page: number) =>
  ({ ...(await run<Peripherals>(await asPerson(), "peripherals_log", { show, page })), show }) as Peripherals;
export const getConnections = async ({ show, period, device }: NetworkAsked, page: number) =>
  run<Network>(await asPerson(), "network_log", {
    ...{ page, show, from_day: period.from, to_day: period.to, device_number: device ?? null },
  });
export const getSnapshots = async (page: number) =>
  run<Log<Snapshot> & { on: boolean }>(await asPerson(), "location_log", { page });
export const getSignIns = async (page: number) => run<Log<SignIns>>(await asPerson(), "sign_in_log", { page });
/** Nothing when the person may not see that device. */
export const getDeviceLogs = async (number: string) =>
  run<DeviceLogs | null>(await asPerson(), "device_logs", { device_number: number });
