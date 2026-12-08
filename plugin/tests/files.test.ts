import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Coalescer, DISCLAIMER, writeIndex } from "../server/index-file";
import { workspaceLocation } from "../server/location";

let directory: string;

beforeEach(async () => {
  directory = await realpath(await mkdtemp(join(tmpdir(), "notes-")));
});
afterEach(() => rm(directory, { recursive: true, force: true }));

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, stdio: "pipe" });

describe("location", () => {
  it("uses the workspace folder outside of git", async () => {
    expect((await workspaceLocation(directory)).path).toBe(join(directory, ".notes", "root.md"));
  });

  it("stores worktree notes in the main repository", async () => {
    const main = join(directory, "main");
    await mkdir(join(main, "sub"), { recursive: true });
    git(main, "init");
    git(main, "commit", "--allow-empty", "--no-verify", "-m", "init");
    git(main, "worktree", "add", join(directory, "mango"));
    expect((await workspaceLocation(join(main, "sub"))).path).toBe(join(main, ".notes", "root.md"));
    expect((await workspaceLocation(join(directory, "mango"))).path).toBe(
      join(main, ".notes", "worktrees", "mango.md"),
    );
  });
});

describe("index", () => {
  it("lists files before folders", async () => {
    await mkdir(join(directory, "worktrees"));
    await mkdir(join(directory, "empty"));
    for (const file of ["root.md", "worktrees/b b.md", "worktrees/a.md", "other.tmp"]) {
      await writeFile(join(directory, file), "");
    }
    await writeIndex(directory);
    await writeIndex(directory);
    expect(await readFile(join(directory, "index.md"), "utf8")).toBe(
      [
        DISCLAIMER,
        "# Notes",
        "- [`root.md`](./root.md)",
        "- `worktrees/`",
        "  - [`a.md`](./worktrees/a.md)",
        "  - [`b b.md`](./worktrees/b%20b.md)",
        "",
      ].join("\n"),
    );
  });

  it("runs one at a time with a single follow up", async () => {
    let runs = 0;
    let active = 0;
    const coalescer = new Coalescer(async () => {
      expect(active++).toBe(0);
      runs++;
      await new Promise((resolve) => setTimeout(resolve, 20));
      active--;
    }, 1);
    coalescer.request("a");
    await new Promise((resolve) => setTimeout(resolve, 10));
    for (let i = 0; i < 5; i++) coalescer.request("a");
    await new Promise((resolve) => setTimeout(resolve, 80));
    await coalescer.flush();
    expect(runs).toBe(2);
  });
});
