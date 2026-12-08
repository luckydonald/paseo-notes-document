import { randomUUID } from "node:crypto";
import { unwatchFile, watchFile } from "node:fs";
import type { NoteEvent, SubmitInput } from "../shared/protocol";
import { apply, diff, isNoop, type Operation, transform } from "../shared/ot";
import { readTextIfExists, writeTextAtomic } from "./files";

export const HISTORY_LIMIT = 2000;

export interface DocumentOptions {
  saveDelay?: number;
  pollInterval?: number;
  /** Called after the file on disk changed, by us or by somebody else. */
  onWritten?: () => void;
}

type Listener = (event: NoteEvent) => void;

/** The authoritative copy of one note while somebody is using it. */
export class NoteDocument {
  readonly epoch = randomUUID();
  private revision = 0;
  private history: { op: Operation; opId: string }[] = [];
  private readonly listeners = new Set<Listener>();
  private saveTimer: NodeJS.Timeout | undefined;
  /** Serializes everything touching the disk. */
  private disk: Promise<void> = Promise.resolve();

  private constructor(
    readonly path: string,
    private text: string,
    /** What we last saw in the file. */
    private saved: string,
    private readonly options: DocumentOptions,
  ) {
    watchFile(path, { interval: options.pollInterval ?? 1000 }, this.onFileChange);
  }

  static async open(path: string, options: DocumentOptions = {}): Promise<NoteDocument> {
    const content = (await readTextIfExists(path)) ?? "";
    return new NoteDocument(path, content, content, options);
  }

  get subscriberCount(): number {
    return this.listeners.size;
  }

  subscribe(listener: Listener): () => void {
    listener({
      type: "snapshot",
      epoch: this.epoch,
      revision: this.revision,
      text: this.text,
      recentOpIds: this.history.slice(-200).map((entry) => entry.opId),
      path: this.path,
    });
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Applies client operations. `false` if the client has to start over from a snapshot. */
  submit({ epoch, baseRevision, ops }: Omit<SubmitInput, "target">): boolean {
    if (epoch !== this.epoch) return false;
    const missed = this.revision - baseRevision;
    if (missed < 0 || missed > this.history.length) return false;
    const pending = [...ops];
    for (const entry of this.history.slice(this.history.length - missed)) {
      // Resent after a lost response: already applied.
      if (entry.opId === pending[0]?.opId) {
        pending.shift();
        continue;
      }
      let concurrent = entry.op;
      pending.forEach(({ opId, op }, i) => {
        const [transformed, rest] = transform(op, concurrent);
        pending[i] = { opId, op: transformed };
        concurrent = rest;
      });
    }
    const fresh = pending.filter(({ opId }) => !this.history.some((entry) => entry.opId === opId));
    for (const { opId, op } of fresh) this.commit(op, opId);
    if (fresh.length) this.scheduleSave();
    return true;
  }

  /** Merges changes somebody else made to the file. */
  sync(): Promise<void> {
    return this.queue(() => this.mergeDisk());
  }

  save(): Promise<void> {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    return this.queue(async () => {
      await this.mergeDisk();
      const content = this.text;
      if (content === this.saved) return;
      await writeTextAtomic(this.path, content);
      this.saved = content;
      this.options.onWritten?.();
    });
  }

  async close(): Promise<void> {
    unwatchFile(this.path, this.onFileChange);
    await this.save();
  }

  private readonly onFileChange = (): void => {
    this.sync().catch((error) => console.error(`Reading ${this.path} failed:`, error));
  };

  private async mergeDisk(): Promise<void> {
    const content = await readTextIfExists(this.path);
    // A deleted file is recreated by the next save, so the note is not lost.
    if (content === null || content === this.saved) return;
    const ours = diff(this.saved, this.text);
    const theirs = diff(this.saved, content);
    const [, incoming] = transform(ours, theirs);
    this.saved = content;
    if (!isNoop(incoming)) this.commit(incoming, `disk-${randomUUID()}`);
    if (this.text !== this.saved) this.scheduleSave();
    this.options.onWritten?.();
  }

  private commit(op: Operation, opId: string): void {
    this.text = apply(this.text, op);
    this.revision += 1;
    this.history.push({ op, opId });
    if (this.history.length > HISTORY_LIMIT) this.history.shift();
    for (const listener of this.listeners) {
      listener({ type: "operation", revision: this.revision, opId, op });
    }
  }

  /** Not restarted by further edits, so continuous typing still saves regularly. */
  private scheduleSave(): void {
    this.saveTimer ??= setTimeout(() => {
      this.save().catch((error) => {
        console.error(`Saving ${this.path} failed:`, error);
        this.scheduleSave();
      });
    }, this.options.saveDelay ?? 500);
  }

  private queue(task: () => Promise<void>): Promise<void> {
    const result = this.disk.then(task);
    this.disk = result.catch(() => {});
    return result;
  }
}
