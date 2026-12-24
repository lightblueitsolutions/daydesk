"use client";

import Link from "next/link";
import { count } from "@/lib/formats";
import { backToAllDevices, ownershipWords, stateOf, usedAs, type Device, type When } from "@/modules/devices/device";
import { useTerms } from "@/modules/words/context";
import { ButtonLink } from "@/ui/button";
import { Icon } from "@/ui/icon";
import { Badge } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { EmptyState } from "@/ui/states";
import { addressOf, boardPage, onAPage, type Place } from "./overview";

/** Without a place while it is loading, or when it isn't one of the reader's. */
export const PlaceHead = ({ place, title }: { place?: Place; title: string }) => (
  <PageHead
    back={backToAllDevices}
    over={place && [place.city, place.time_zone].filter(Boolean).join(" · ")}
    title={place?.name ?? title}
    description={place?.address}
    actions={
      place && (
        <ButtonLink icon="clock" href={boardPage}>
          Working now
        </ButtonLink>
      )
    }
  />
);

export function NoAccess() {
  const { location } = useTerms();
  return (
    <>
      <PlaceHead title={location.One} />
      <div className="card">
        <div className="empty">You don&apos;t have access to this {location.one}.</div>
      </div>
    </>
  );
}

/** The areas of a location, or one of them, with their devices. */
export function PlacePage({ place, when, page, path }: { place: Place; when: When; page: number; path: string }) {
  const { area } = useTerms();
  return (
    <>
      <PlaceHead place={place} title={place.name} />
      <div className="stack">
        {place.found === 0 ? (
          <EmptyState text="No devices here yet." />
        ) : (
          place.areas.map((one) => (
            <Panel key={one.id} title={`${one.name} · ${count(one.count, "device")}`}>
              {one.count ? (
                <div className="wall">
                  {one.devices.map((device) => (
                    <DeviceTile key={device.number} device={device} when={when} />
                  ))}
                </div>
              ) : (
                <div className="empty">No devices in this {area.one}.</div>
              )}
            </Panel>
          ))
        )}
        {(place.found > onAPage || page > 1) && (
          <div className="card">
            <Pager
              page={page}
              size={onAPage}
              total={place.found}
              address={(other) => addressOf(path, { page: other })}
            />
          </div>
        )}
      </div>
    </>
  );
}

function DeviceTile({ device, when }: { device: Device; when: When }) {
  const [mark, words] = stateOf(device, when);
  return (
    <Link className="tile" href={`/device-${device.number}`} style={{ textDecoration: "none" }}>
      <div className="tf" style={{ borderBottom: "1px solid var(--line)" }}>
        <Icon name="screen" />
        <b className="mono">{device.number}</b>
        <span className="sp" />
        <Badge kind={mark}>{words}</Badge>
      </div>
      <div style={{ padding: "8px 10px" }} className="small">
        <div>
          <b>{whose(device)}</b>
        </div>
        <div className="muted">
          {device.use && device.ownership
            ? `${usedAs[device.use]} · ${ownershipWords[device.ownership]}`
            : "Not set up yet"}
        </div>
      </div>
    </Link>
  );
}

function whose(device: Device) {
  if (device.use === "shared") return "Shared device";
  if (device.use === "multi_user") return count(device.accountCount, "Windows account");
  return device.person ?? "Unassigned";
}
