import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export interface NoteLocation {
  /** The markdown file holding the note. */
  path: string;
  /** The `.notes` folder which gets a generated `index.md`, `null` for the global note. */
  indexRoot: string | null;
}

export function globalLocation(env: NodeJS.ProcessEnv = process.env): NoteLocation {
  const home = env.PASEO_HOME || join(homedir(), ".paseo");
  return { path: join(home, "plugin-data", "notes-document", "global.md"), indexRoot: null };
}

function inNotes(root: string, ...parts: string[]): NoteLocation {
  const indexRoot = join(root, ".notes");
  return { path: join(indexRoot, ...parts), indexRoot };
}

export async function workspaceLocation(directory: string): Promise<NoteLocation> {
  let output: string;
  try {
    ({ stdout: output } = await run(
      "git",
      ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir", "--show-toplevel"],
      { cwd: directory },
    ));
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr ?? "";
    // Anything else (git missing, unsafe directory, ...) must not silently pick another file.
    if (!stderr.includes("not a git repository")) throw error;
    return inNotes(await realpath(directory), "root.md");
  }
  const [gitDir, commonDir, topLevel] = output.trim().split("\n") as [string, string, string];
  if (gitDir === commonDir) return inNotes(topLevel, "root.md");
  // A linked worktree: the common dir is `<main repo>/.git`, or the repository itself if bare.
  const mainRoot = basename(commonDir) === ".git" ? dirname(commonDir) : commonDir;
  return inNotes(mainRoot, "worktrees", `${basename(gitDir)}.md`);
}
