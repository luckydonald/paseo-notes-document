import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoteSession } from "../client/session";
import { NoteDocument } from "../server/document";
import type { NoteEvent } from "../shared/protocol";
import { type Random, randomEdit, seeded } from "./random";

let directory: string;
let documents: NoteDocument[] = [];

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "notes-"));
});

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(documents.map((document) => document.close()));
  documents = [];
  await rm(directory, { recursive: true, force: true });
});

async function open(): Promise<NoteDocument> {
  const document = await NoteDocument.open(join(directory, "root.md"), { saveDelay: 1e9, pollInterval: 1e9 });
  documents.push(document);
  return document;
}

/** A client with its own delayed, ordered channels to and from the server. */
class Client {
  down: NoteEvent[] = [];
  up: (() => void)[] = [];
  private unsubscribe = () => {};
  private ids = 0;
  readonly session: NoteSession;

  constructor(
    readonly name: string,
    private document: NoteDocument,
  ) {
    this.session = new NoteSession({
      submit: (input) =>
        new Promise((resolve, reject) => {
          const target = this.document;
          this.up.push(() => (target === this.document ? resolve({ accepted: target.submit(input) }) : reject()));
        }),
      resync: () => this.connect(this.document),
      createId: () => `${this.name}-${this.ids++}`,
    });
    this.connect(document);
  }

  connect(document: NoteDocument): void {
    this.unsubscribe();
    this.document = document;
    this.down = [];
    this.up = [];
    this.unsubscribe = document.subscribe((event) => this.down.push(event));
  }

  step(random: Random): void {
    const action = random(3);
    if (action === 0) this.session.edit(randomEdit(this.session.text, random));
    if (action === 1) this.up.shift()?.();
    if (action === 2 && this.down.length) this.session.receive(this.down.shift()!);
  }
}

async function settle(clients: Client[]): Promise<void> {
  for (let round = 0; round < 500; round++) {
    for (const client of clients) {
      while (client.up.length) client.up.shift()!();
      while (client.down.length) client.session.receive(client.down.shift()!);
    }
    await vi.advanceTimersByTimeAsync(5000);
  }
}

function serverText(document: NoteDocument): string {
  let text = "";
  document.subscribe((event) => {
    if (event.type === "snapshot") text = event.text;
  })();
  return text;
}

describe("sync", () => {
  it("converges for several clients with delays and reconnects", async () => {
    for (let seed = 1; seed <= 40; seed++) {
      const document = await open();
      vi.useFakeTimers();
      const random = seeded(seed);
      const clients = ["a", "b", "c"].map((name) => new Client(name, document));
      for (let step = 0; step < 400; step++) {
        const client = clients[random(clients.length)]!;
        if (random(60) === 0) client.connect(document);
        else client.step(random);
        await vi.advanceTimersByTimeAsync(random(200));
      }
      await settle(clients);
      for (const client of clients) {
        expect(client.session.text, `seed ${seed}`).toBe(serverText(document));
        expect(client.session.state.unsaved).toBe(false);
      }
      vi.useRealTimers();
    }
  }, 60_000);

  it("keeps offline typing when the server restarted", async () => {
    await writeFile(join(directory, "root.md"), "hello\n");
    const first = await open();
    vi.useFakeTimers();
    const client = new Client("a", first);
    client.session.receive(client.down.shift()!);
    client.session.edit("hello\nworld\n");
    const second = await open();
    client.connect(second);
    await settle([client]);
    expect(serverText(second)).toBe("hello\nworld\n");
  });

  it("sends everything once when closed before the confirmation", async () => {
    for (const delivered of [true, false]) {
      const document = await open();
      const client = new Client(`a${delivered}`, document);
      client.session.receive(client.down.shift()!);
      const before = client.session.text;
      client.session.edit(`${before}one `);
      client.session.edit(`${before}one two `);
      const first = client.up.shift()!;
      if (delivered) first();
      client.session.dispose();
      client.up.shift()!();
      if (!delivered) first();
      expect(serverText(document)).toBe(`${before}one two `);
    }
  });

  it("holds remote changes back while the user is busy", async () => {
    const document = await open();
    vi.useFakeTimers();
    const [a, b] = [new Client("a", document), new Client("b", document)];
    await settle([a, b]);
    b.session.select({ start: 0, end: 0 });
    b.session.edit("mine");
    a.session.edit("theirs ");
    a.up.shift()!();
    while (b.down.length) b.session.receive(b.down.shift()!);
    expect(b.session.text).toBe("mine");
    await settle([a, b]);
    expect(b.session.text).toBe(a.session.text);
  });

  it("merges edits made to the file with unsaved edits", async () => {
    const path = join(directory, "root.md");
    await writeFile(path, "one\ntwo\n");
    const document = await open();
    const events: NoteEvent[] = [];
    document.subscribe((event) => events.push(event));
    const snapshot = events[0] as Extract<NoteEvent, { type: "snapshot" }>;
    document.submit({ epoch: snapshot.epoch, baseRevision: 0, ops: [{ opId: "x", op: ["zero\n", 8] }] });
    await writeFile(path, "one\ntwo\nthree\n");
    await document.save();
    expect(await readFile(path, "utf8")).toBe("zero\none\ntwo\nthree\n");
    expect(serverText(document)).toBe("zero\none\ntwo\nthree\n");
  });
});
