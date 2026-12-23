import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { hash, newPc, send, tell } from "./made-up-pc";
import { newCustomer, signIn, sql } from "./people";

// Without this, two pages hide their addresses from each other behind names that this machine can't look up.
test.use({ launchOptions: { args: ["--disable-features=WebRtcHideLocalIpsWithMdns"] } });

const account = hash("someone");
type Command = { name: string; id: string; screen: number; video?: boolean; offer?: string; offerNo?: number };
type Made = { key: string; id: string };

/** What the PC is told to do at this moment. */
async function checkIn(pc: Made): Promise<Command[]> {
  const { commands } = await tell(pc, "check-in", {
    settingsVersion: null,
    programVersion: "0.2.0",
    pcClock: new Date().toISOString(),
    account: { name: "SHOTS-01\\asha", fingerprint: account },
  });
  return commands ?? [];
}
/** The command that a PC gets once the browser has asked for it. */
async function told(pc: Made, name: string, isRight = (_: Command) => true) {
  let command: Command | undefined;
  await expect
    .poll(async () => (command = (await checkIn(pc)).find((one) => one.name === name && isRight(one))), {
      timeout: 15_000,
    })
    .toBeTruthy();
  return command!;
}

/** The PC's half of the video: a page that sends a moving square. */
const answerOf = (screen: Page, offer: string) =>
  screen.evaluate(async (sdp) => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [320, 180];
    const pen = canvas.getContext("2d")!;
    let n = 0;
    setInterval(() => {
      pen.fillStyle = "white";
      pen.fillRect(0, 0, 320, 180);
      pen.fillStyle = "black";
      pen.fillRect((n = (n + 5) % 300), 80, 20, 20);
    }, 50);
    const connection = new RTCPeerConnection();
    // Kept, or the browser would tidy it away.
    Object.assign(window, { connection });
    for (const track of canvas.captureStream(20).getTracks()) connection.addTrack(track);
    await connection.setRemoteDescription({ type: "offer", sdp });
    await connection.setLocalDescription(await connection.createAnswer());
    while (connection.iceGatheringState !== "complete") await new Promise((next) => setTimeout(next, 50));
    return connection.localDescription!.sdp;
  }, offer);

/** Sends one fresh screenshot of a view, as the PC does every few seconds. */
async function sendPicture(pc: Made, id: string, color: string, screens = [1]) {
  const picture = await sharp({ create: { width: 640, height: 400, channels: 3, background: color } })
    .webp()
    .toBuffer();
  const { goOn, type, places } = await tell(pc, "live-pictures", {
    id,
    account,
    sent: [],
    pictures: screens.map((screen) => ({ screen, bytes: picture.length })),
  });
  expect(goOn).toBe(true);
  for (const place of places) await send(place.picture, type, picture as Buffer<ArrayBuffer>);
  await tell(pc, "live-pictures", {
    id,
    account,
    sent: screens.map((screen) => ({ screen, at: new Date().toISOString() })),
    pictures: [],
  });
}
const auditOf = (customer: { id: string }) =>
  sql<{ detail: string }>(
    "select detail from public.audit_log where entity_id = $1 and action = 'Live view' order by created_at, id",
    [customer.id],
  ).then((rows) => rows.map(({ detail }) => detail));

async function start(page: Page, name: string) {
  const customer = await newCustomer(name);
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  const person = await customer.add("employee", { firstName: "Asha" });
  const pc = await newPc(customer, person);
  await signIn(page, owner.username);
  await page.waitForURL(/me-profile/);
  return { customer, owner, person, pc };
}
const window_ = (page: Page) => page.getByRole("dialog");
const toast = (page: Page) => page.locator(".toast.on");

test("one PC as real video, with a screenshot and a recording", async ({ page, context }) => {
  test.setTimeout(90_000);
  const { customer, pc } = await start(page, "Live Traders");
  await page.goto("/mon-live");
  await expect(page.getByText("No PCs are online right now.")).toBeVisible();
  await checkIn(pc);
  await page.reload();
  await expect(page.getByText("0 of 25 open in your company")).toBeVisible();
  await page.getByTitle("Watch PC-001 live").click();
  await expect(window_(page).getByText("Connecting to the PC…")).toBeVisible();

  const command = await told(pc, "live_start", ({ offer }) => Boolean(offer));
  expect(command).toMatchObject({ video: true, screen: 1, offerNo: 1, sound: false, servers: [] });
  const screen = await context.newPage();
  await screen.goto("/api/version");
  const answer = await answerOf(screen, command.offer!);
  expect(await tell(pc, "live-answer", { id: command.id, account, offerNo: 1, answer })).toEqual({ goOn: true });
  const video = window_(page).locator("video");
  await expect
    .poll(() => video.evaluate((one: HTMLVideoElement) => one.videoWidth > 0 && one.currentTime > 0), {
      timeout: 15_000,
    })
    .toBe(true);
  expect(await video.evaluate((one: HTMLVideoElement) => one.muted)).toBe(true);
  // The company hasn't switched the sound on.
  await window_(page).getByRole("button", { name: "Unmute" }).click();
  await expect(toast(page)).toHaveText("Sound not available on this PC.");
  // The offer isn't told twice.
  expect((await told(pc, "live_start")).offer).toBeUndefined();

  await window_(page).getByRole("button", { name: "Screenshot" }).click();
  const shot = await told(pc, "capture_now");
  const picture = await sharp({ create: { width: 640, height: 400, channels: 3, background: "#808080" } })
    .webp()
    .toBuffer();
  const place = await tell(pc, "upload-link", {
    id: shot.id,
    kind: "screenshot",
    at: new Date().toISOString(),
    account,
    screen: shot.screen,
    bytes: picture.length,
    smallBytes: picture.length,
    blurred: false,
    reason: "on_demand",
  });
  await send(place.picture, place.type, picture as Buffer<ArrayBuffer>);
  await send(place.small, place.type, picture as Buffer<ArrayBuffer>);
  expect(await tell(pc, "media-done", { id: shot.id })).toEqual({ saved: true });
  await expect(toast(page)).toHaveText("Screenshot saved to the timeline and logged", { timeout: 10_000 });

  await window_(page).getByRole("button", { name: "Record" }).click();
  await expect(toast(page)).toHaveText("Recording started");
  await told(pc, "record");
  // Closing ends and saves it.
  await window_(page).getByRole("button", { name: "End live view" }).click();
  await expect(window_(page)).toHaveCount(0);
  await expect.poll(async () => (await checkIn(pc)).map(({ name }) => name)).not.toContain("live_start");
  expect((await checkIn(pc)).find(({ name }) => name === "record")).toMatchObject({ stop: true });
  await expect(page.getByText("0 of 25 open in your company")).toBeVisible();
  expect(await auditOf(customer)).toEqual([
    "Started watching PC-001",
    "On-demand screenshot of PC-001",
    expect.stringMatching(/^Stopped watching PC-001 after 00:\d\d$/),
  ]);
});

test("video that can't connect becomes a fresh screenshot every few seconds, on each screen", async ({ page }) => {
  test.setTimeout(90_000);
  const { pc } = await start(page, "Still Traders");
  await checkIn(pc);
  await sql(
    `insert into public.pc_hardware (entity_id, pc_id, displays, windows)
     select entity_id, id, '[{"width":1920,"height":1080},{"width":1920,"height":1080}]', 'Windows 11' from public.pcs where id = $1`,
    [pc.id],
  );
  await page.goto("/mon-live");
  await page.getByTitle("Watch PC-001 live").click();
  const command = await told(pc, "live_start", ({ offer }) => Boolean(offer));
  await tell(pc, "live-answer", { id: command.id, account, refused: "no_video" });
  await expect(window_(page).getByText("Screenshot only — live video unavailable")).toBeVisible();
  await told(pc, "live_start", ({ video }) => video === false);
  await sendPicture(pc, command.id, "#336699");
  const shown = window_(page).getByAltText("Screenshot");
  await expect(shown).toBeVisible();
  await expect(window_(page).getByText(/^Screenshot \d\d:\d\d:\d\d$/)).toBeVisible();
  // The next one takes its place.
  const before = await shown.getAttribute("src");
  await sendPicture(pc, command.id, "#993366");
  await expect(shown).not.toHaveAttribute("src", before!);

  await window_(page).getByRole("button", { name: "All screens" }).click();
  await told(pc, "live_start", ({ screen }) => screen === 0);
  await sendPicture(pc, command.id, "#669933", [1, 2]);
  await expect(shown).toHaveCount(2);
  await expect(window_(page).getByRole("button", { name: "Record" })).toBeDisabled();

  // At 4 minutes 30 seconds it asks, and it goes on when someone answers.
  const endsIn = (time: string) =>
    sql("update public.live_view_sessions set ends_at = now() + $2::interval where id = $1", [command.id, time]);
  await endsIn("25 seconds");
  await expect(window_(page).getByText("Are you still watching?")).toBeVisible();
  await window_(page).getByRole("button", { name: "Keep watching" }).click();
  await expect(toast(page)).toHaveText("Live view continues for another 5 minutes");
  await expect(window_(page).getByText("Are you still watching?")).toHaveCount(0);
  await endsIn("4 seconds");
  await expect(toast(page)).toHaveText("Live view of PC-001 ended after 5 minutes", { timeout: 15_000 });
  await expect(window_(page)).toHaveCount(0);
  // Nothing of it is kept.
  expect(await sql("select from app.live_pictures where session_id = $1", [command.id])).toHaveLength(0);
});

test("4 at once are screenshots, and a click opens one as video", async ({ page }) => {
  test.setTimeout(90_000);
  const { customer, pc } = await start(page, "Four Traders");
  await checkIn(pc);
  await page.goto("/mon-live");
  await page.getByRole("button", { name: "Watch 4 at once" }).click();
  await expect(window_(page).getByText("Screenshots", { exact: true })).toBeVisible();
  const command = await told(pc, "live_start");
  expect(command).toMatchObject({ video: false, screen: 1 });
  expect(command).not.toHaveProperty("servers");
  await sendPicture(pc, command.id, "#336699");
  await expect(window_(page).getByAltText("Screenshot")).toBeVisible();

  await window_(page).getByTitle("Open live video of PC-001").click();
  const video = await told(pc, "live_start", ({ offer }) => Boolean(offer));
  expect(video.id).not.toBe(command.id);
  await window_(page).getByRole("button", { name: "Back to 4 screens" }).click();
  await expect(window_(page).getByText("Screenshots", { exact: true })).toBeVisible();
  await told(pc, "live_start", ({ video }) => video === false);
  await page.keyboard.press("Escape");
  await expect(window_(page)).toHaveCount(0);
  await expect
    .poll(() => auditOf(customer).then((all) => all.map((one) => one.replace(/ after .*/, ""))))
    .toEqual([
      "Watching screenshots of PC-001",
      "Stopped watching PC-001",
      "Started watching PC-001",
      "Stopped watching PC-001",
      "Watching screenshots of PC-001",
      "Stopped watching PC-001",
    ]);
});

test("the 26th view is refused, and so is a person without the right", async ({ page }) => {
  const { customer, owner, pc } = await start(page, "Full Traders");
  await checkIn(pc);
  await page.goto("/mon-live");
  await sql(
    `with s as (insert into public.live_view_sessions (entity_id, pc_id, person_id, location_id, area_id, viewer_id, kind)
       select entity_id, id, person_id, location_id, area_id, $2, 'video' from public.pcs, generate_series(1, 25) where id = $1
       returning id)
     insert into app.live_links (session_id, is_video) select id, true from s`,
    [pc.id, owner.id],
  );
  await page.getByTitle("Watch PC-001 live").click();
  await expect(toast(page)).toHaveText("25 live views are already open in your company. Close one and try again.");
  await expect(window_(page)).toHaveCount(0);

  const manager = await customer.add("manager", { firstName: "Meera" });
  await page.context().clearCookies();
  await signIn(page, manager.username);
  await page.waitForURL(/me-profile/);
  await page.goto("/mon-live");
  await expect(page.getByText("Your role doesn't have this right")).toBeVisible();
});
