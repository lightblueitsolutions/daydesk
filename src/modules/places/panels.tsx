"use client";

import { useState, type ReactNode } from "react";
import { count } from "@/lib/formats";
import { phoneText } from "@/lib/phone";
import { useModules } from "@/modules/me/modules";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { Popup } from "@/ui/dialog";
import { FormPopup, SelectField, TextField } from "@/ui/form";
import { StatusMark } from "@/ui/marks";
import { Facts, PageHead, Panel } from "@/ui/page";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { deletePlace, saveArea, savePlace } from "./actions";
import type { Area, Place } from "./data";
import { stillInUse } from "./in-use";

/** Every location the person sees, one panel each, with its areas. */
export function Places({ places, zones, mayChange }: { places: Place[]; zones: string[]; mayChange: boolean }) {
  const { location, area } = useTerms();
  const { monitoring } = useModules();
  const [open, setOpen] = useState<ReactNode>();
  const close = () => setOpen(undefined);
  const edit = (place?: Place) => setOpen(<PlacePopup place={place} zones={zones} onClose={close} />);
  const editArea = (place: Place, one?: Area) => setOpen(<AreaPopup place={place} area={one} onClose={close} />);
  return (
    <>
      <PageHead
        title="Location Master" // words-ok: menu label
        description={`${location.Many} and the ${area.many} inside them. Each ${location.one} has its own time zone; its reports use it.`}
        actions={
          mayChange && (
            <Button look="main" icon="plus" onClick={() => edit()}>
              {`Add ${location.one}`}
            </Button>
          )
        }
      />
      {places.length === 0 && (
        <EmptyState text={`No ${location.many} yet. Add your first ${location.one}.`}>
          {mayChange && <Button small onClick={() => edit()}>{`Add ${location.one}`}</Button>}
        </EmptyState>
      )}
      <div className="stack">
        {places.map((place) => (
          <Panel
            key={place.id}
            title={[place.name, place.city].filter(Boolean).join(" · ")}
            flush
            actions={
              mayChange && (
                <>
                  <Button small icon="plus" onClick={() => editArea(place)}>
                    {`Add ${area.one}`}
                  </Button>
                  <Button small onClick={() => edit(place)}>
                    Edit
                  </Button>
                  <Button small look="danger" onClick={() => setOpen(<DeletePopup place={place} onClose={close} />)}>
                    Delete
                  </Button>
                </>
              )
            }
          >
            <Facts
              style={{ padding: 12 }}
              facts={[
                ["Address", place.address],
                ["Phone", place.phone && phoneText(place.phone), true],
                ["Time zone", place.time_zone, true],
                ["Short name", place.short_name],
                [`${location.One} ID`, place.code, true],
                [
                  "In use",
                  [monitoring && count(place.devices, "device"), count(place.people, "person", "people")]
                    .filter(Boolean)
                    .join(" · "),
                ],
              ]}
            />
            <Table
              rows={place.areas}
              rowKey={(one) => one.id}
              empty="Nothing here yet."
              columns={[
                { head: area.One, cell: (one) => one.name },
                ...(monitoring ? [{ head: "Devices", cell: (one: Area) => one.devices, number: true }] : []),
                { head: "People", cell: (one) => one.people, number: true },
                {
                  head: "",
                  cell: (one) =>
                    mayChange ? (
                      <Button small onClick={() => editArea(place, one)}>
                        Rename
                      </Button>
                    ) : (
                      "—"
                    ),
                },
              ]}
            />
          </Panel>
        ))}
      </div>
      {open}
    </>
  );
}

function PlacePopup({ place, zones, onClose }: { place?: Place; zones: string[]; onClose: () => void }) {
  const { location, area } = useTerms();
  // A time zone can go by a name that isn't on the list.
  const all = place && !zones.includes(place.time_zone) ? [place.time_zone, ...zones] : zones;
  return (
    <FormPopup
      title={place ? `Edit ${place.name}` : `Add ${location.one}`}
      save={(typed) => savePlace(place?.id ?? null, typed)}
      done={place ? "Saved" : `${location.One} added with one ${area.one} "General"`}
      onClose={onClose}
    >
      <TextField
        name="name"
        label="Name"
        placeholder="e.g. Chennai Branch"
        defaultValue={place?.name}
        maxLength={120}
      />
      <TextField name="city" label="City" defaultValue={place?.city ?? ""} maxLength={80} />
      <TextField name="address" label="Address" defaultValue={place?.address ?? ""} maxLength={300} />
      <div className="grid g2">
        <TextField
          name="phone"
          label="Phone"
          type="tel"
          defaultValue={place?.phone ? phoneText(place.phone) : "+91 "}
          maxLength={30}
        />
        <SelectField
          name="zone"
          label="Time zone"
          options={all.map((zone) => ({ value: zone, label: zone }))}
          defaultValue={place?.time_zone}
        />
      </div>
      <div className="grid g2">
        <TextField
          name="short"
          label="Short name"
          hint="Used where there is little room. Leave it empty and DayDesk makes one."
          defaultValue={place?.short_name}
          maxLength={15}
        />
        <TextField
          name="code"
          label={`${location.One} ID`}
          hint="Your own code, if you have one."
          defaultValue={place?.code}
          maxLength={15}
        />
      </div>
    </FormPopup>
  );
}

function AreaPopup({ place, area, onClose }: { place: Place; area?: Area; onClose: () => void }) {
  const words = useTerms();
  return (
    <FormPopup
      title={area ? "Rename" : `Add ${words.area.one}`}
      note={place.name}
      save={(typed) => saveArea(area?.id ?? null, place.id, typed)}
      done={area ? "Renamed" : `${words.area.One} added`}
      onClose={onClose}
    >
      <TextField name="name" label="Name" placeholder="e.g. Documentation" defaultValue={area?.name} maxLength={120} />
    </FormPopup>
  );
}

function DeletePopup({ place, onClose }: { place: Place; onClose: () => void }) {
  const words = useTerms();
  const title = `Delete ${place.name}?`;
  if (place.devices + place.people > 0)
    return (
      <Popup title={title} onClose={onClose}>
        <div className="bb">
          <div className="ban danger">
            <StatusMark kind="danger" />
            <span>{stillInUse(place, words)}</span>
          </div>
        </div>
        <div className="bf">
          <Button look="main" onClick={onClose}>
            OK
          </Button>
        </div>
      </Popup>
    );
  return (
    <FormPopup
      title={title}
      save={() => deletePlace(place.id)}
      saveLabel="Delete"
      done="Deleted"
      danger
      onClose={onClose}
    >
      <p>{`Delete this ${words.location.one}?`}</p>
    </FormPopup>
  );
}
