import { NoteDocument } from "./document";
import { Coalescer, writeIndex } from "./index-file";
import type { NoteLocation } from "./location";

/** How long an unused document stays open, so reconnecting clients keep their history. */
const IDLE_CLOSE_MS = 5 * 60_000;

/** The open documents, one per file. */
export class NoteStore {
  private readonly documents = new Map<string, Promise<NoteDocument>>();
  private readonly idleTimers = new Map<string, NodeJS.Timeout>();
  private readonly index = new Coalescer(writeIndex, 1000);

  open({ path, indexRoot }: NoteLocation): Promise<NoteDocument> {
    let document = this.documents.get(path);
    if (!document) {
      document = NoteDocument.open(path, {
        onWritten: indexRoot ? () => this.index.request(indexRoot) : undefined,
      });
      this.documents.set(path, document);
      document.catch(() => this.documents.delete(path));
    }
    this.keep(path);
    return document;
  }

  /** Call after a subscriber left. */
  release(document: NoteDocument): void {
    if (document.subscriberCount > 0) return;
    this.keep(document.path);
    const timer = setTimeout(() => {
      this.documents.delete(document.path);
      document.close().catch((error) => console.error(`Closing ${document.path} failed:`, error));
    }, IDLE_CLOSE_MS);
    this.idleTimers.set(document.path, timer);
  }

  async close(): Promise<void> {
    for (const timer of this.idleTimers.values()) clearTimeout(timer);
    const documents = await Promise.all(this.documents.values());
    this.documents.clear();
    await Promise.all(documents.map((document) => document.close()));
    await this.index.flush();
  }

  private keep(path: string): void {
    clearTimeout(this.idleTimers.get(path));
    this.idleTimers.delete(path);
  }
}
