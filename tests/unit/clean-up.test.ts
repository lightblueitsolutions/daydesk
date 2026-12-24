import { captureException } from "@sentry/nextjs";
import { beforeEach, expect, it, vi } from "vitest";
import { deleteExpired, deleteOldFiles } from "@/lib/file-store/clean-up";

const { run, deleteFile, isSetUp } = vi.hoisted(() => ({ run: vi.fn(), deleteFile: vi.fn(), isSetUp: vi.fn() }));
vi.mock("@/lib/database/clients", () => ({ asServer: () => "server", run }));
vi.mock("@/lib/file-store/store", () => ({ cleanUpIsSetUp: isSetUp, deleteFile }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

const files = Array.from({ length: 25 }, (_, n) => `a/${n}.jpg`);
const forgotten = () => run.mock.calls.filter(([, what]) => what === "files_deleted").map(([, , { paths }]) => paths);

beforeEach(() => {
  vi.resetAllMocks();
  isSetUp.mockReturnValue(true);
  run.mockImplementation(async (_, what) => (what === "files_to_delete" ? files : undefined));
});

it("deletes every file that is due, and then takes them off the list", async () => {
  await deleteOldFiles();
  expect(deleteFile.mock.calls.map(([path]) => path)).toEqual(files);
  expect(forgotten()).toEqual([files]);
  expect(captureException).not.toHaveBeenCalled();
});

it("keeps on the list what it couldn't delete, and reports it", async () => {
  deleteFile.mockImplementation(async (path) => {
    if (path === "a/12.jpg") throw new Error("The file store answered 500");
  });
  await deleteOldFiles();
  expect(forgotten()).toEqual([files.filter((path) => path !== "a/12.jpg")]);
  expect(captureException).toHaveBeenCalledOnce();
});

it("leaves the rest for the next time when the store doesn't answer", async () => {
  deleteFile.mockRejectedValue(new Error("The file store answered 500"));
  await deleteOldFiles();
  expect(deleteFile).toHaveBeenCalledTimes(20);
  expect(forgotten()).toEqual([]);
  expect(captureException).toHaveBeenCalledOnce();
});

it("does nothing without the keys that can delete, or without anything to delete", async () => {
  isSetUp.mockReturnValue(false);
  await deleteOldFiles();
  expect(run).not.toHaveBeenCalled();
  isSetUp.mockReturnValue(true);
  run.mockResolvedValue([]);
  await deleteOldFiles();
  expect(forgotten()).toEqual([]);
});

const shots = Array.from({ length: 25 }, (_, n) => ({
  kind: "screenshot",
  customer: "a",
  key: { id: n },
  paths: [`a/${n}.jpg`, `a/${n}-small.jpg`],
}));
/** What the database is asked to forget, and how often it gave something out. */
const night = (parts: { more: boolean; captures: typeof shots; problem?: string }[]) =>
  run.mockImplementation(async (_, what) => (what === "expired_take" ? parts.shift() : undefined));
const calls = (what: string) => run.mock.calls.filter(([, name]) => name === what).map(([, , values]) => values);
const nothing = { more: false, captures: [] };

it("deletes the files of what is too old first and then its rows, part after part", async () => {
  night([{ more: true, captures: shots }, { more: true, captures: [] }, nothing]);
  deleteFile.mockImplementation(async () => expect(calls("expired_gone")).toEqual([]));
  await deleteExpired();
  expect(deleteFile).toHaveBeenCalledTimes(50);
  expect(calls("expired_gone")).toEqual([{ captures: shots }]);
  expect(calls("expired_take")).toHaveLength(3);
});

it("keeps the row when one of its files can't be deleted, and goes on with everything else", async () => {
  night([{ more: true, captures: shots }, nothing]);
  deleteFile.mockImplementation(async (path) => {
    if (path === "a/3-small.jpg") throw new Error("The file store answered 500");
  });
  await deleteExpired();
  expect(calls("expired_gone")).toEqual([{ captures: shots.filter(({ key }) => key.id !== 3) }]);
  expect(calls("expired_take").map(({ skip }) => skip)).toEqual([[], [3]]);
  expect(captureException).toHaveBeenCalledOnce();
});

it("goes on after a single file that never goes", async () => {
  const [stuck, ...others] = shots;
  night([{ more: true, captures: [stuck!] }, { more: true, captures: others }, nothing]);
  deleteFile.mockImplementation(async (path) => {
    if (path === "a/0.jpg") throw new Error("The file store answered 403");
  });
  await deleteExpired();
  expect(calls("expired_gone")).toEqual([{ captures: others }]);
});

it("stops until the next tick when the store doesn't answer", async () => {
  night([{ more: true, captures: shots }, nothing]);
  deleteFile.mockRejectedValue(new Error("The file store answered 500"));
  await deleteExpired();
  expect(calls("expired_gone")).toEqual([]);
  expect(calls("expired_take")).toHaveLength(1);
  expect(captureException).toHaveBeenCalledOnce();
});

it("reports a customer that left and can't be deleted", async () => {
  night([{ ...nothing, problem: "Something still holds on to users" }]);
  await deleteExpired();
  expect(captureException).toHaveBeenCalledOnce();
});

it("asks only for what has no files when the keys that can delete are missing", async () => {
  isSetUp.mockReturnValue(false);
  night([nothing]);
  await deleteExpired();
  expect(calls("expired_take")).toEqual([{ with_files: false, skip: [] }]);
});
