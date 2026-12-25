import { describe, expect, it, test } from "vitest";
import {
  deviceWords,
  kindOfDevice,
  clockMinutesOff,
  daysOffline,
  filterOf,
  hardwareWords,
  isOnline,
  lastSeen,
  monitoredChoices,
  monitoredFact,
  monitoredToSave,
  noticeInAccount,
  noticeOf,
  noSeatWords,
  setUpNotes,
  shortName,
  tellApart,
  startOfDay,
  stateOf,
  storeWords,
  whenOf,
  type Account,
  type Hardware,
  type Device,
  type DevicePage,
} from "@/modules/devices/device";
import { deviceNumber } from "@/modules/devices/number";

const at = whenOf("2026-12-22T11:40:00+05:30", "Asia/Kolkata");
const device = (change: Partial<Device> = {}): Device => ({
  id: "one",
  number: "DEV-001",
  type: "computer",
  system: "windows",
  formSet: null,
  description: null,
  windowsName: "TEST-01",
  programVersion: "0.1.0",
  seat: "ok",
  use: "personal",
  ownership: "company",
  onlySelected: false,
  person: "Asha Test",
  location: "Head Office",
  area: "Sales",
  lastSeenAt: "2026-12-22T11:39:30+05:30",
  clockOffsetSeconds: 0,
  accountCount: 0,
  unmatched: 0,
  doing: null,
  ...change,
});
const seen = (time: string | null) => device({ lastSeenAt: time });

describe("a device's status", () => {
  it("is online when it checked in during the last 2 minutes", () => {
    expect(stateOf(seen("2026-12-22T11:38:00+05:30"), at)).toEqual(["success", "Online"]);
    expect(isOnline(seen("2026-12-22T11:37:59+05:30"), at)).toBe(false);
    expect(stateOf(seen("2026-12-22T11:37:59+05:30"), at)).toEqual(["offline", "Offline"]);
    expect(stateOf(seen(null), at)).toEqual(["offline", "Offline"]);
  });

  it("counts offline days by the calendar where the reader is", () => {
    expect(stateOf(seen("2026-12-19T18:52:00+05:30"), at)).toEqual(["offline", "Offline 3 days"]);
    expect(stateOf(seen("2026-12-21T23:59:00+05:30"), at)).toEqual(["offline", "Offline 1 day"]);
    // Still the 21st in London.
    expect(daysOffline(seen("2026-12-22T01:00:00+05:30"), whenOf("2026-12-22T11:40:00+05:30", "Europe/London"))).toBe(
      1,
    );
  });

  it("is waiting for a seat before anything else", () => {
    expect(stateOf(device({ seat: "waiting" }), at)).toEqual(["warning", "Waiting for seat"]);
  });
});

describe("a device's times", () => {
  it("shows the time today, the date before that, and the year when it isn't this one", () => {
    expect(lastSeen(seen("2026-12-22T09:05:00+05:30"), at)).toBe("22 Dec 09:05");
    expect(lastSeen(seen("2026-12-19T18:52:00+05:30"), at)).toBe("19 Dec 18:52");
    expect(lastSeen(seen("2025-12-19T18:52:00+05:30"), at)).toBe("19 Dec 2025 18:52");
    expect(lastSeen(seen(null), at)).toBe("—");
    expect(lastSeen(seen("2026-12-22T00:10:00+05:30"), at)).toBe("22 Dec 00:10");
  });

  it("says how much of its 7 days a device has used to keep what it couldn't send", () => {
    const store = (change: Partial<DevicePage>) =>
      storeWords({ ...seen("2026-12-22T11:40:00+05:30"), unsentSince: null, ...change }, at);
    expect(store({})).toBe("Empty");
    expect(store({ unsentSince: "2026-12-20T23:00:00+05:30" })).toBe("2 of 7 days used");
    expect(store({ unsentSince: "2026-12-22T08:00:00+05:30" })).toBe("Less than 1 of 7 days used");
    expect(store({ lastSeenAt: "2026-12-19T18:52:00+05:30" })).toBe("3 of 7 days used");
    expect(store({ lastSeenAt: "2026-12-01T18:52:00+05:30" })).toBe("7 of 7 days used");
    expect(store({ lastSeenAt: null })).toBe("Empty");
    expect(store({ lastSeenAt: "2026-12-19T18:52:00+05:30", seat: "waiting" })).toBe("Empty");
  });

  it("flags a clock more than 5 minutes off, either way", () => {
    expect(clockMinutesOff(device({ clockOffsetSeconds: 720 }))).toBe(12);
    expect(clockMinutesOff(device({ clockOffsetSeconds: -720 }))).toBe(12);
    expect(clockMinutesOff(device({ clockOffsetSeconds: 300 }))).toBe(0);
    expect(clockMinutesOff(device({ clockOffsetSeconds: 310 }))).toBe(5);
  });

  it("starts the day at midnight where the reader is, also when the clocks change", () => {
    expect(startOfDay(at).toISOString()).toBe("2026-12-21T18:30:00.000Z");
    expect(startOfDay(whenOf("2026-03-29T12:00:00Z", "Europe/London")).toISOString()).toBe("2026-03-29T00:00:00.000Z");
    expect(startOfDay(whenOf("2026-10-25T12:00:00Z", "Europe/London")).toISOString()).toBe("2026-10-24T23:00:00.000Z");
    // There the clocks go from midnight straight to 1 o'clock, so the day starts then.
    expect(startOfDay(whenOf("2026-09-06T15:00:00Z", "America/Santiago")).toISOString()).toBe(
      "2026-09-06T04:00:00.000Z",
    );
  });
});

describe("a device's number in an address", () => {
  it("is taken in any case, and anything else is no device", () => {
    expect(deviceNumber("DEV-001")).toBe("DEV-001");
    // A company's own, one that has ended, and one from before. The database says which device that is.
    for (const number of ["front-1", "DEV-002-OLD", "pc-1000", "7b"])
      expect(deviceNumber(number)).toBe(number.toUpperCase());
    for (const other of ["", "12345678", "PC-", "%", "DEV-001%", "DEV-001/x", "A--B", "PC-" + "1".repeat(3000)])
      expect(deviceNumber(other)).toBeUndefined();
  });
});

describe("which device it is", () => {
  it("has its device ID in groups that can be read out", () => {
    expect(deviceWords("4820193756102284")).toBe("4820 1937 5610 2284");
  });

  it("is told by its kind, or by who made it as long as the kind isn't known", () => {
    const [make, model, company] = ["Dell", "OptiPlex 7010", { ownership: "company" as const }];
    expect(kindOfDevice({ form: "all_in_one", make, model, ...company })).toEqual(["All-in-one", "Dell OptiPlex 7010"]);
    expect(kindOfDevice({ form: "virtual", make: null, model: null, ...company })).toEqual(["Virtual machine"]);
    expect(kindOfDevice({ form: null, make, model, ...company })).toEqual(["Unknown", "Dell OptiPlex 7010"]);
    expect(kindOfDevice({ form: null, make: null, model: null, ...company })).toEqual(["Unknown"]);
    expect(kindOfDevice({ form: null, make: null, model: null, ownership: "employee" })).toEqual(["Not collected"]);
    // An Admin's word goes first. On an employee's own device it is all that is told.
    expect(kindOfDevice({ form: "mini", form_set: "desktop", make, model, ...company })).toEqual([
      "Desktop",
      "Dell OptiPlex 7010",
    ]);
    expect(kindOfDevice({ form: "mini", form_set: "laptop", make, model, ownership: "employee" })).toEqual(["Laptop"]);
  });
});

describe("the address of the list", () => {
  it.each(["offline", "multi_user"])("knows %s", (filter) => expect(filterOf(filter)).toBe(filter));
  it.each([undefined, "", "everything", ["offline", "shared"]])("takes %s as all", (asked) =>
    expect(filterOf(asked)).toBe("all"),
  );
});

describe("what a device in contact does", () => {
  const doing = (change: Partial<Device>) => stateOf(device(change), at);
  it("is idle, or outside the work account of someone's own device", () => {
    expect(doing({ doing: "idle" })).toEqual(["warning", "Idle"]);
    expect(doing({ doing: "not_in_account" })).toEqual(["offline", "Not in work account"]);
    expect(doing({ doing: "idle", lastSeenAt: "2026-12-22T11:30:00+05:30" })).toEqual(["offline", "Offline"]);
  });
});

describe("a Windows account's name", () => {
  const all = ["DEMO\\asha", "HOME\\ravi", "WORK\\Ravi", "temp"].map((name) => ({ name }));
  it("is short, unless two accounts would look the same", () => {
    expect(all.map(({ name }) => shortName(name, all))).toEqual(["asha", "HOME\\ravi", "WORK\\Ravi", "temp"]);
  });
});

describe("the hardware in words", () => {
  const nothing: Hardware = {
    windows: "Windows 11 Pro 23H2",
    form: null,
    make: null,
    model: null,
    processor: null,
    memoryMb: null,
    disks: null,
    graphics: null,
    displays: null,
    uuid: null,
    changedAt: null,
  };
  it("counts equal displays together, and names every disk", () => {
    const small = { inches: 24, width: 1920, height: 1080 };
    expect(
      hardwareWords({
        ...nothing,
        make: "HP",
        model: "ProDesk 400 G9",
        memoryMb: 8078,
        disks: [
          { gb: 256, kind: "SSD" },
          { gb: 1024, kind: "HDD" },
          { gb: 2000, kind: "HDD" },
        ],
        displays: [small, { inches: null, width: 2560, height: 1440 }, small],
      }),
    ).toMatchObject({
      "Make, model": "HP ProDesk 400 G9",
      RAM: "8 GB",
      Disks: "256 GB SSD + 1 TB HDD + 2 TB HDD",
      Displays: '2 × 24" 1920×1080 + 1 × 2560×1440',
    });
  });
  it("leaves out what the device couldn't read about a disk or a display", () => {
    const words = hardwareWords({
      ...nothing,
      disks: [
        { gb: 512, kind: null },
        { gb: null, kind: "SSD" },
      ],
      displays: [{ inches: null, width: null, height: null }],
    });
    expect(words).toMatchObject({ Disks: "512 GB + SSD", Displays: "—" });
  });
  it("has a dash for what the device didn't say", () => {
    const { Windows, "Desktop or laptop": form, ...rest } = hardwareWords(nothing);
    expect(form).toBe("Unknown");
    expect(Windows).toBe("Windows 11 Pro 23H2");
    expect(new Set(Object.values(rest))).toEqual(new Set(["—"]));
  });
});

const account = (change: Partial<Account> = {}): Account => ({
  id: "account",
  name: "someone",
  work: false,
  personId: null,
  person: null,
  mode: null,
  ownMode: false,
  monitored: null,
  inUse: false,
  noticeAt: null,
  ...change,
});
const page = (change: Partial<DevicePage> = {}): DevicePage => ({
  ...device(),
  areaId: null,
  personId: "person",
  personNumber: "40000000",
  personMonitored: true,
  mode: "background",
  signedIn: null,
  stopsToday: 0,
  deviceNumber: "4820193756102284",
  joinedAt: "2026-12-01T09:00:00+05:30",
  removedAt: null,
  keyCancelled: false,
  installedAgain: false,
  isNow: null,
  maybe: null,
  unsentSince: null,
  tellsOwner: true,
  noticeAt: null,
  accounts: [],
  hardware: null,
  screenshots: null,
  ...change,
});

describe("the monitoring notice of a device", () => {
  const confirmed = "2026-12-21T09:12:00+05:30";
  it("is confirmed or not for the person of a one-person device, and not due for one who isn't monitored", () => {
    expect(noticeOf(page(), at)).toBe("Not confirmed yet");
    expect(noticeOf(page({ noticeAt: confirmed }), at)).toBe("Confirmed 21 Dec 09:12");
    expect(noticeOf(page({ personMonitored: false }), at)).toBe("—");
    expect(noticeOf(page({ seat: "waiting" }), at)).toBe("—");
  });
  it("counts the accounts of a shared device, so that one doesn't speak for all", () => {
    const shared = (...accounts: Account[]) => noticeOf(page({ use: "shared", personMonitored: null, accounts }), at);
    expect(shared()).toBe("Not confirmed yet");
    expect(shared(account({ noticeAt: confirmed }))).toBe("Confirmed 21 Dec 09:12");
    expect(shared(account({ noticeAt: confirmed }), account())).toBe("Confirmed in 1 of 2 accounts");
  });
  it("is asked for in an unmatched account where all are monitored, not where only the selected ones are", () => {
    const multi = page({ use: "multi_user" });
    expect(noticeOf(multi, at)).toBe("Per account");
    expect(noticeInAccount(multi, account(), at)).toBe("Not confirmed yet");
    expect(noticeInAccount({ ...multi, onlySelected: true }, account(), at)).toBe("—");
    expect(noticeInAccount(multi, account({ monitored: false }), at)).toBe("—");
  });
});

test("two people with the same name get their User ID beside it", () => {
  const people = ["1 Asha Test", "2 Ravi Test", "3 Asha Test"].map((words) => ({
    id: words[0]!,
    number: `4000000${words[0]}`,
    name: words.slice(2),
    monitored: true,
    mode: "background" as const,
  }));
  expect(tellApart(people).map(({ name }) => name)).toEqual([
    "Asha Test · 40000001",
    "Ravi Test",
    "Asha Test · 40000003",
  ]);
});

describe("what an Admin is told before a use for which no seat is free", () => {
  const [none, monitored] = ["No device seat is free.", "No monitored device seat is free."].map(
    (words) => `${words} This device will wait for one and record nothing until then.`,
  );
  const full = { monitored: false, any: false };
  const sharedOnly = { monitored: false, any: true };
  const both = { monitored: true, any: true };
  // The company may have more shared devices than seats for them, so a shared one can sit on a monitored seat.
  const monitoredOnly = { monitored: true, any: false };

  it("a device without a seat needs one of the right kind", () => {
    for (const seat of ["waiting", "unassigned"] as const) {
      const told = (use: string, free: typeof full) => noSeatWords({ seat, use: null }, use, free);
      expect(["personal", "multi_user", "shared"].map((use) => told(use, full))).toEqual([monitored, monitored, none]);
      expect(["personal", "multi_user", "shared"].map((use) => told(use, sharedOnly))).toEqual([
        monitored,
        monitored,
        undefined,
      ]);
      expect(told("personal", both)).toBeUndefined();
      expect(told("personal", monitoredOnly)).toBe(monitored);
    }
  });

  it("a device with a seat can only lose it when it is shared no more", () => {
    expect(noSeatWords({ seat: "ok", use: "personal" }, "shared", full)).toBeUndefined();
    expect(noSeatWords({ seat: "ok", use: "personal" }, "multi_user", full)).toBeUndefined();
    expect(noSeatWords({ seat: "ok", use: "shared" }, "shared", full)).toBeUndefined();
    expect(noSeatWords({ seat: "ok", use: "shared" }, "personal", sharedOnly)).toBe(monitored);
    // It takes the seat that it has with it.
    expect(noSeatWords({ seat: "ok", use: "shared" }, "personal", monitoredOnly)).toBeUndefined();
  });

  it("says nothing of a device that waits already and stays what it is, or while the database can't tell", () => {
    expect(noSeatWords({ seat: "waiting", use: "shared" }, "shared", full)).toBeUndefined();
    expect(noSeatWords({ seat: "waiting", use: "personal" }, "personal")).toBeUndefined();
    expect(noSeatWords({ seat: "unassigned", use: null }, "personal")).toBeUndefined();
  });
});

describe("whose device it is, who uses it, and which accounts are monitored", () => {
  it("never offers all accounts of an employee's own device, nor only some of a shared one of the company", () => {
    for (const use of ["personal", "multi_user", "shared"])
      expect(monitoredChoices("employee", use)).toEqual(["selected"]);
    for (const use of ["personal", "multi_user"]) expect(monitoredChoices("company", use)).toEqual(["all", "selected"]);
    expect(monitoredChoices("company", "shared")).toEqual(["all"]);
  });

  it("changes nothing about private accounts unless the page that was open knew of them", () => {
    expect(monitoredToSave("selected", "all")).toBe("selected");
    expect(monitoredToSave("all", "selected")).toBe("all");
    // Someone else may have made accounts private since, or the page is from before there were any.
    for (const was of ["all", ""]) expect(monitoredToSave("all", was)).toBeNull();
    expect(monitoredToSave("", "")).toBeNull();
  });

  it("says on the page which accounts are monitored", () => {
    const [one, two] = [account({ name: "HOME\\asha.work", work: true }), account({ name: "night", work: true })];
    expect(monitoredFact(page({ use: null, ownership: null }))).toEqual({ all: false, names: [] });
    expect(monitoredFact(page())).toEqual({ all: true, names: [] });
    expect(monitoredFact(page({ onlySelected: true, accounts: [one, two] }))).toEqual({
      all: false,
      names: ["HOME\\asha.work", "night"],
    });
    // In the minutes before the database knows of it.
    const { onlySelected: _, ...before } = page({ ownership: "employee", accounts: [one] });
    expect(monitoredFact(before)).toEqual({ all: false, names: ["HOME\\asha.work"] });
  });

  describe("what an Admin is told before saving", () => {
    const hardware = { windows: "Windows 11" } as Hardware;
    const laptop = page({
      accounts: [account({ name: "asha" }), account({ name: "family" })],
      hardware,
      tellsOwner: true,
    });
    const told = (change: Partial<Parameters<typeof setUpNotes>[1]>, was = laptop) =>
      setUpNotes(was, { use: "personal", ownership: "company", monitored: "all", ...change });
    const deleted = "An account without a tick is deleted here, with its name. What was recorded in it before stays.";
    const whole =
      "USB devices, printing, scans, network, failed sign-ins, its position and the sound of live view aren't recorded on this device, because they belong to the whole computer.";

    it("nothing when nothing changes", () => {
      expect(told({})).toEqual([]);
    });
    it("what goes when only some accounts are monitored from now on", () => {
      expect(told({ monitored: "selected" })).toEqual([deleted, whole]);
      expect(told({ monitored: "selected" }, page({ tellsOwner: true }))).toEqual([whole]);
    });
    it("that the hardware goes too when the device is the employee's own", () => {
      expect(told({ ownership: "employee", monitored: "selected" })).toEqual([
        deleted,
        "Its hardware details are deleted, except the Windows version.",
        whole,
      ]);
    });
    it("that accounts are private no more when all are monitored", () => {
      expect(told({}, { ...laptop, onlySelected: true })).toEqual([
        "Every account is monitored from then on, also those that were private until now. Each one sees the notice first.",
      ]);
    });
    it("that a program which is too old for it records nothing", () => {
      const old = { ...laptop, tellsOwner: false };
      const waits = "DayDesk on this device is too old for private accounts. It records nothing until it is updated.";
      expect(told({ monitored: "selected" }, old)).toContain(waits);
      expect(told({ monitored: "selected" }, { ...old, onlySelected: true })).toContain(waits);
      expect(told({}, old)).not.toContain(waits);
      expect(told({ ownership: "employee", monitored: "selected" }, old)).not.toContain(waits);
    });
    it("that its accounts lose their people", () => {
      const matched = page({ use: "multi_user", accounts: [account({ person: "Asha" })] });
      expect(told({ use: "multi_user" }, matched)).toEqual([]);
      expect(told({ use: "shared" }, matched)).toEqual(["Its Windows accounts will no longer be matched to people."]);
    });
  });
});
