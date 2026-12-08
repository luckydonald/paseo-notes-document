import { randomUUID } from "node:crypto";
import { mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/** The file content with `\n` line endings, `null` if there is no such file. */
export async function readTextIfExists(path: string): Promise<string | null> {
  try {
    return (await readFile(path, "utf8")).replace(/\r\n?/g, "\n");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Replaces the file in one step. A symlinked file stays a symlink. */
export async function writeTextAtomic(path: string, text: string): Promise<void> {
  const real = await realpath(path).catch(() => path);
  await mkdir(dirname(real), { recursive: true });
  const temporary = `${real}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, text, "utf8");
    await rename(temporary, real);
  } finally {
    await rm(temporary, { force: true });
  }
}
