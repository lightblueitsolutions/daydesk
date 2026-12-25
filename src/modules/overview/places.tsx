"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useTerms } from "@/modules/words/context";
import { Icon } from "@/ui/icon";
import { StatusMark } from "@/ui/marks";
import { PageHead } from "@/ui/page";
import { EmptyState } from "@/ui/states";
import type { PlacesMenu } from "./overview";

export function PlacesHead() {
  const { location, area } = useTerms();
  return (
    <PageHead
      title={`By ${location.one}`}
      description={`Every ${location.one} and the ${area.many} inside it. The number is how many devices are there.`}
    />
  );
}

/** A card for each location. Its lines lead to the page of the whole location, or of one area. */
export function Places({ places }: { places: PlacesMenu }) {
  const { location, area } = useTerms();
  if (!places.length) return <EmptyState text={`No ${location.many} yet.`} />;
  return (
    <div className="setgrid">
      {places.map(({ id, name, devices, areas }) => (
        <section className="card setcard place" key={id}>
          <div className="ch">
            <h2 className="card-title">
              <Icon name="building" size={14} /> {name}
            </h2>
          </div>
          <div className="cb flush">
            <Line
              href={`/loc-${id}`}
              name={`All ${area.many}`}
              devices={devices}
              mark={<Icon name="building" size={14} />}
            />
            {areas.map((one) => (
              <Line
                key={one.id}
                href={`/area-${one.id}`}
                name={one.name}
                devices={one.devices}
                mark={<StatusMark kind={one.devices === 0 ? "offline" : one.some_off ? "warning" : "success"} />}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

const Line = (props: { href: string; name: string; devices: number; mark: ReactNode }) => (
  <Link className="li" href={props.href}>
    {props.mark}
    <span>{props.name}</span>
    <span className="n">{props.devices}</span>
    <Icon name="chevron-right" size={14} />
  </Link>
);
