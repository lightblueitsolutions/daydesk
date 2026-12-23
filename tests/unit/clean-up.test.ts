import { captureException } from "@sentry/nextjs";
import { beforeEach, expect, it, vi } from "vitest";
import { deleteOldFiles } from "@/lib/file-store/clean-up";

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

it("keeps on the list what it couldn't delete, reports it and leaves the rest for the next time", async () => {
  deleteFile.mockImplementation(async (path) => {
    if (path === "a/12.jpg") throw new Error("The file store answered 500");
  });
  await deleteOldFiles();
  expect(deleteFile).toHaveBeenCalledTimes(20);
  expect(forgotten()).toEqual([files.slice(0, 20).filter((path) => path !== "a/12.jpg")]);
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
