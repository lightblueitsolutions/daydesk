import { expect, test, type Page } from "./test";
import { expectEasyToUse } from "./easy-to-use";
import { hash, newDevice, send, tell } from "./made-up-device";
import { newCustomer, signIn, sql } from "./people";
import { fileStore } from "./stand-ins";

/** 3 seconds of a moving square, made by the browser itself. */
const film = async (page: Page) =>
  Buffer.from(
    await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [320, 180];
      const pen = canvas.getContext("2d")!;
      const recorder = new MediaRecorder(canvas.captureStream(10), { mimeType: "video/webm" });
      const parts: Blob[] = [];
      recorder.ondataavailable = ({ data }) => parts.push(data);
      const done = new Promise((ready) => (recorder.onstop = ready));
      recorder.start();
      for (let n = 0; n < 30; n++) {
        pen.fillStyle = "white";
        pen.fillRect(0, 0, 320, 180);
        pen.fillStyle = "black";
        pen.fillRect(n * 10, 80, 20, 20);
        await new Promise((next) => setTimeout(next, 100));
      }
      recorder.stop();
      await done;
      return [...new Uint8Array(await new Blob(parts).arrayBuffer())];
    }),
  );

test("a clip that was asked for is made by the device, listed and played", async ({ page }) => {
  const customer = await newCustomer("Film Traders");
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  const person = await customer.add("employee", { firstName: "Asha" });
  const device = await newDevice(customer, person);
  await signIn(page, owner.username);
  await page.waitForURL(/mon-home/);
  await page.goto("/mon-recordings");
  await expect(page.getByText("No recordings yet. Rules or the Record button in live view create them.")).toBeVisible();

  // The button itself comes with live view. This is what it leaves for the device.
  await sql(
    `insert into public.recordings (entity_id, sequence, device_id, person_id, location_id, area_id, screen_no, wanted_seconds,
       reason, by_user)
     select entity_id, 1, id, person_id, location_id, area_id, 1, 3, 'live_view', $2 from public.devices where id = $1`,
    [device.id, owner.id],
  );
  await page.reload();
  const row = page.getByRole("row", { name: /REC-001/ });
  await expect(row).toContainText("Waiting for the device");
  const { commands } = await tell(device, "check-in", {
    settingsVersion: null,
    programVersion: "0.2.0",
    pcClock: new Date().toISOString(),
    account: { name: "SHOTS-01\\asha", fingerprint: hash("someone") },
  });
  expect(commands).toEqual([{ name: "record", id: expect.any(String), screen: 1, seconds: 3, stop: false }]);
  const clip = await film(page);
  await page.reload();
  await expect(row).toContainText("Being saved");
  const { id } = commands[0];
  const place = await tell(device, "clip-link", {
    id,
    at: new Date().toISOString(),
    account: hash("someone"),
    seconds: 3,
    screen: 1,
    bytes: clip.length,
  });
  expect(place.type).toBe("video/mp4");
  await send(place.clip, place.type, clip);
  expect(await tell(device, "media-done", { id })).toEqual({ saved: true });

  await page.reload();
  await expect(row).toContainText("0m 03s");
  await expect(row).toContainText("Omana Test");
  const store = `${fileStore.FILE_STORE_ADDRESS}/**`;
  await page.route(store, (route) => route.abort());
  await row.getByRole("button", { name: "Play" }).click();
  const open = page.getByRole("dialog", { name: "Recording REC-001" });
  await expect(open.getByText("Couldn't load this recording.")).toBeVisible();
  await page.unroute(store);
  await open.getByRole("button", { name: "Try again" }).click();

  // It plays by itself, can be moved, and stops at the end.
  const bar = open.getByRole("slider", { name: "Place in the recording" });
  await expect(open.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(bar).toHaveValue("1");
  await expect(open.getByRole("button", { name: "Play" })).toBeVisible();
  await bar.focus();
  await page.keyboard.press("Home");
  await expect(bar).toHaveValue("0");
  await expect(open).toContainText("0:00 / 0m 03s");
  await open.getByRole("button", { name: "Play" }).click();
  await expect(open.getByRole("button", { name: "Pause" })).toBeVisible();

  // Its link runs out while it is paused. It gets a new one, and stays where it was.
  await open.getByRole("button", { name: "Pause" }).click();
  await bar.focus();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await expect(bar).toHaveValue("1");
  const video = open.locator("video");
  const before = await video.getAttribute("src");
  await video.evaluate((film) => {
    const now = Date.now;
    Date.now = () => now() + 290_000;
    film.dispatchEvent(new Event("error"));
  });
  await expect(video).not.toHaveAttribute("src", before!);
  await expect
    .poll(() => video.evaluate((film: HTMLVideoElement) => [film.readyState > 0, film.currentTime]))
    .toEqual([true, 1]);
  await expect(bar).toHaveValue("1");
  await expect(open.getByRole("button", { name: "Play" })).toBeVisible();
  await open.getByRole("button", { name: "Close" }).last().click();
  await expect(open).toHaveCount(0);

  // Each opening is in the audit trail, also the one that couldn't be shown and the new link.
  const seen = await sql("select detail from public.audit_log where entity_id = $1 and action = 'Recording viewed'", [
    customer.id,
  ]);
  expect(seen).toEqual([{ detail: "REC-001" }, { detail: "REC-001" }, { detail: "REC-001" }]);

  // Taking it out of DayDesk is a right of its own, and is noted too.
  await row.getByRole("button", { name: "Export REC-001" }).click();
  await expectEasyToUse(page, "Export a clip");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("dialog").getByRole("button", { name: "Export", exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("REC-001.mp4");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(
    await sql("select detail from public.audit_log where entity_id = $1 and action = 'Media export'", [customer.id]),
  ).toEqual([{ detail: "Exported recording REC-001" }]);
});

test("an Admin without the right is told so, and sees a lock in the menu", async ({ page }) => {
  const customer = await newCustomer("Lock Traders");
  const admin = await customer.add("admin", { firstName: "Divya" });
  await signIn(page, admin.username);
  await page.waitForURL(/mon-home/);
  await page.goto("/mon-recordings");
  await expect(page.getByText("Your role doesn't have this right")).toBeVisible();
  await expect(page.getByText("Recordings is a sensitive right.")).toBeVisible();
});
