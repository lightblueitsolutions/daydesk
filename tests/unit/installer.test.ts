import { beforeEach, describe, expect, it, vi } from "vitest";
import { newestProgram } from "@/lib/program";
import { run } from "@/lib/database/clients";
import { change } from "@/modules/settings/server";
import { startInstaller } from "@/modules/devices/actions";

vi.mock("@/lib/program", () => ({
  newestProgram: vi.fn(),
  installerLink: (version: string, code: string) => `https://store.example/${version}/${code}`,
}));
vi.mock("@/lib/database/clients", () => ({ asPerson: vi.fn(), run: vi.fn(), sessionEnded: () => false }));
vi.mock("@/modules/settings/server", () => ({ change: vi.fn() }));
vi.mock("@/modules/sign-in/server", () => ({ failed: vi.fn(), wayBack: vi.fn(), words: vi.fn() }));

const signedInWith = (...rights: string[]) => vi.mocked(run).mockResolvedValue({ rights });
const problem = { problem: "The program can't be downloaded now. Try again later." };

describe("the link to the installer", () => {
  beforeEach(() => {
    vi.mocked(newestProgram).mockResolvedValue({ version: "0.1.7", bytes: 1 });
    vi.mocked(change).mockReset().mockResolvedValue({ ok: true, answer: "new-code" });
  });

  it("holds a new code", async () => {
    signedInWith("devices.manage", "program.download");
    expect(await startInstaller()).toEqual({ link: "https://store.example/0.1.7/new-code" });
  });

  it.each([[["devices.manage"]], [["program.download"]], [[]]])(
    "is not for someone with only %j, and changes nothing",
    async (rights) => {
      signedInWith(...rights);
      expect(await startInstaller()).toEqual(problem);
      expect(change).not.toHaveBeenCalled();
    },
  );

  it("leaves the code as it is while there is no program, or the store doesn't answer", async () => {
    signedInWith("devices.manage", "program.download");
    vi.mocked(newestProgram).mockResolvedValueOnce(undefined);
    expect(await startInstaller()).toEqual(problem);
    vi.mocked(newestProgram).mockRejectedValueOnce(new Error("down"));
    expect(await startInstaller()).toEqual(problem);
    expect(change).not.toHaveBeenCalled();
  });
});
