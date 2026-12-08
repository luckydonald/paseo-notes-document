/** The client side of the sync, free of React so it can be tested. */
import type { NoteEvent, SubmitInput } from "../shared/protocol";
import { apply, compose, diff, isNoop, type Operation, transform, transformIndex } from "../shared/ot";

/** Remote changes wait until the user paused this long, to not disturb autocorrect or a selection drag. */
export const IDLE_MS = 400;
/** But never longer than this. */
export const MAX_HOLD_MS = 2000;
const RETRY_MS = 2000;
const MAX_SHOWN = 10;

/** The size of the single replaced range turning `before` into `after`, as a keystroke or paste does. */
function replacedSize(before: string, after: string): number {
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before[start] === after[start]) start++;
  let end = 0;
  while (end < shorter - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return before.length + after.length - 2 * (start + end);
}

export interface Selection {
  start: number;
  end: number;
}

export interface SessionState {
  /** `false` until the first snapshot arrived. */
  ready: boolean;
  /** Local edits the server has not confirmed yet. */
  unsaved: boolean;
  path: string | null;
}

export interface SessionOptions {
  submit: (input: Omit<SubmitInput, "target">) => Promise<{ accepted: boolean }>;
  /** Ask for a new snapshot. */
  resync: () => void;
  createId: () => string;
}

export class NoteSession {
  text = "";
  selection: Selection = { start: 0, end: 0 };
  state: SessionState = { ready: false, unsaved: false, path: null };

  /** The server text at `revision`. `text` is this plus `inflight` plus `buffer`. */
  private base = "";
  private epoch = "";
  private revision = 0;
  private inflight: { op: Operation; opId: string } | null = null;
  private buffer: Operation | null = null;
  /** What `buffer` was sent as while closing, in case that arrives without us hearing back. */
  private tail: { op: Operation; opId: string } | null = null;
  /** The texts the input may be displaying, as it does not have to take over a new value. */
  private shown: string[] = [""];

  private queue: NoteEvent[] = [];
  private lastActivity = 0;
  private heldSince: number | null = null;
  private holdTimer: ReturnType<typeof setTimeout> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  private readonly textListeners = new Set<() => void>();
  private readonly stateListeners = new Set<() => void>();

  constructor(private options: SessionOptions) {}

  setOptions(options: SessionOptions): void {
    this.options = options;
  }

  /** Fires when `text` changed for another reason than `edit`. */
  onRemoteText(listener: () => void): () => void {
    this.textListeners.add(listener);
    return () => this.textListeners.delete(listener);
  }

  onState(listener: () => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  /**
   * The user typed, pasted, cut, ... and the input now contains `text`.
   * Only what the user changed is taken from it, never the text as a whole: it may be outdated.
   */
  edit(text: string): void {
    if (!this.state.ready) return;
    if (text === this.text) {
      this.shown = [text];
      return;
    }
    // The change was made to whichever displayed text is closest to the result.
    let from = this.text;
    let smallest = Infinity;
    for (const candidate of [...this.shown].reverse()) {
      const size = candidate === text ? Infinity : replacedSize(candidate, text);
      if (size < smallest) {
        smallest = size;
        from = candidate;
      }
    }
    const [mine, unseen] = transform(diff(from, text), diff(from, this.text));
    this.text = apply(this.text, mine);
    this.buffer = this.buffer ? compose(this.buffer, mine) : mine;
    this.shown = [text];
    this.touch();
    this.send();
    if (this.text !== text) {
      this.moveSelection(unseen);
      this.emitText();
    }
  }

  select(selection: Selection): void {
    const moved = selection.start !== this.selection.start || selection.end !== this.selection.end;
    this.selection = selection;
    if (moved) this.touch();
  }

  receive(event: NoteEvent): void {
    if (event.type === "snapshot") {
      this.queue = [];
      this.load(event);
    } else {
      this.queue.push(event);
      this.pump();
    }
  }

  attach(): void {
    this.disposed = false;
    this.send();
  }

  /** Stops timers. Edits not sent yet go out together with the unconfirmed ones. */
  dispose(): void {
    this.disposed = true;
    clearTimeout(this.holdTimer);
    clearTimeout(this.retryTimer);
    if (this.inflight && this.buffer) {
      this.tail = { op: this.buffer, opId: this.options.createId() };
      this.transmit([this.inflight, this.tail]);
    }
  }

  private touch(): void {
    this.lastActivity = Date.now();
  }

  private load(snapshot: Extract<NoteEvent, { type: "snapshot" }>): void {
    const before = this.text;
    let base = this.base;
    if (this.inflight && snapshot.recentOpIds.includes(this.inflight.opId)) {
      base = apply(base, this.inflight.op);
      if (this.tail && snapshot.recentOpIds.includes(this.tail.opId)) base = apply(base, this.tail.op);
    }
    this.tail = null;
    // Three way merge of what we typed and what happened on the server meanwhile.
    const ours = this.state.ready ? diff(base, this.text) : [];
    this.inflight = null;
    this.buffer = null;
    if (isNoop(ours) || this.text === snapshot.text) {
      this.moveSelection(diff(before, snapshot.text));
      this.text = snapshot.text;
    } else {
      const [pending, incoming] = transform(ours, diff(base, snapshot.text));
      this.moveSelection(incoming);
      this.text = apply(snapshot.text, pending);
      this.buffer = isNoop(pending) ? null : pending;
    }
    this.base = snapshot.text;
    this.epoch = snapshot.epoch;
    this.revision = snapshot.revision;
    this.update({ ready: true, path: snapshot.path });
    if (this.text !== before) this.emitText();
    this.send();
  }

  private pump(): void {
    clearTimeout(this.holdTimer);
    for (;;) {
      const event = this.queue[0];
      if (!event || event.type !== "operation") return;
      const own = event.opId === this.inflight?.opId;
      if (!own) {
        const now = Date.now();
        this.heldSince ??= now;
        const wait = Math.min(this.lastActivity + IDLE_MS, this.heldSince + MAX_HOLD_MS) - now;
        if (wait > 0) {
          this.holdTimer = setTimeout(() => this.pump(), wait);
          return;
        }
      }
      this.queue.shift();
      if (!own) this.heldSince = null;
      if (event.revision !== this.revision + 1) {
        this.queue = [];
        this.options.resync();
        return;
      }
      this.revision = event.revision;
      if (own) this.acknowledge();
      else this.applyRemote(event.op);
    }
  }

  private acknowledge(): void {
    clearTimeout(this.retryTimer);
    // The server may have transformed it, but `base` plus our transformed copy is the same text.
    this.base = apply(this.base, this.inflight!.op);
    this.inflight = null;
    this.send();
  }

  private applyRemote(remote: Operation): void {
    this.base = apply(this.base, remote);
    let incoming = remote;
    if (this.inflight) {
      const [op, rest] = transform(this.inflight.op, incoming);
      this.inflight = { ...this.inflight, op };
      incoming = rest;
    }
    if (this.buffer) {
      const [op, rest] = transform(this.buffer, incoming);
      this.buffer = op;
      incoming = rest;
    }
    this.text = apply(this.text, incoming);
    this.moveSelection(incoming);
    this.emitText();
  }

  private moveSelection(op: Operation): void {
    this.selection = {
      start: transformIndex(this.selection.start, op),
      end: transformIndex(this.selection.end, op),
    };
  }

  private send(): void {
    if (!this.inflight && this.buffer && !this.disposed) {
      this.inflight = { op: this.buffer, opId: this.options.createId() };
      this.buffer = null;
      this.transmit();
    }
    this.update({ unsaved: this.inflight !== null || this.buffer !== null });
  }

  private transmit(ops = [this.inflight!]): void {
    const { opId } = ops[0]!;
    const retry = (): void => {
      if (this.disposed || this.inflight?.opId !== opId) return;
      this.retryTimer = setTimeout(() => {
        // `inflight` and `revision` may have moved on together, the id stays.
        if (this.inflight?.opId === opId) this.transmit();
      }, RETRY_MS);
    };
    this.options.submit({ epoch: this.epoch, baseRevision: this.revision, ops }).then(({ accepted }) => {
      if (this.inflight?.opId !== opId) return;
      if (!accepted) {
        if (!this.disposed) this.options.resync();
      } else if (this.disposed && (ops.length > 1 || !this.buffer)) {
        // Closed, so no confirmation will arrive through the subscription.
        this.base = this.text;
        this.inflight = this.buffer = this.tail = null;
        this.update({ unsaved: false });
      }
    }, retry);
  }

  private update(patch: Partial<SessionState>): void {
    const next = { ...this.state, ...patch };
    if (next.ready === this.state.ready && next.unsaved === this.state.unsaved && next.path === this.state.path) return;
    this.state = next;
    for (const listener of this.stateListeners) listener();
  }

  private emitText(): void {
    this.shown = [...this.shown.filter((text) => text !== this.text), this.text].slice(-MAX_SHOWN);
    for (const listener of this.textListeners) listener();
  }
}
