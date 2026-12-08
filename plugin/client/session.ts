/** The client side of the sync, free of React so it can be tested. */
import type { NoteEvent, SubmitInput } from "../shared/protocol";
import { apply, compose, diff, isNoop, type Operation, transform, transformIndex } from "../shared/ot";

/** Remote changes wait until the user paused this long, to not disturb autocorrect or a selection drag. */
export const IDLE_MS = 400;
/** But never longer than this. */
export const MAX_HOLD_MS = 2000;
const RETRY_MS = 2000;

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

  /** The user typed, pasted, cut, ... */
  edit(text: string): void {
    if (!this.state.ready || text === this.text) return;
    const op = diff(this.text, text);
    this.text = text;
    this.buffer = this.buffer ? compose(this.buffer, op) : op;
    this.touch();
    this.send();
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
      this.transmit([this.inflight, { op: this.buffer, opId: this.options.createId() }]);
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
    }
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
      if (!accepted && this.inflight?.opId === opId && !this.disposed) this.options.resync();
    }, retry);
  }

  private update(patch: Partial<SessionState>): void {
    const next = { ...this.state, ...patch };
    if (next.ready === this.state.ready && next.unsaved === this.state.unsaved && next.path === this.state.path) return;
    this.state = next;
    for (const listener of this.stateListeners) listener();
  }

  private emitText(): void {
    for (const listener of this.textListeners) listener();
  }
}
