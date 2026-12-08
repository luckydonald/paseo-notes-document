/**
 * Plain text operational transformation.
 *
 * An operation walks over the whole document: a positive number retains that many UTF-16 units,
 * a negative number deletes them, a string is inserted.
 */
export type Component = number | string;
export type Operation = Component[];

/** Above this edit distance a diff compares whole lines instead of characters. */
const MAX_EDIT_DISTANCE = 1500;

/** Appends a component, merging it with its neighbour and keeping inserts before deletes. */
function push(op: Operation, component: Component): void {
  if (component === 0 || component === "") return;
  const last = op[op.length - 1];
  if (typeof component === "string") {
    if (typeof last === "string") {
      op[op.length - 1] = last + component;
    } else if (typeof last === "number" && last < 0) {
      op.pop();
      push(op, component);
      op.push(last);
    } else {
      op.push(component);
    }
  } else if (typeof last === "number" && Math.sign(last) === Math.sign(component)) {
    op[op.length - 1] = last + component;
  } else {
    op.push(component);
  }
}

export function isNoop(op: Operation): boolean {
  return op.every((c) => typeof c === "number" && c > 0);
}

/** Length of the document the operation can be applied to. */
export function baseLength(op: Operation): number {
  return op.reduce<number>((sum, c) => (typeof c === "number" ? sum + Math.abs(c) : sum), 0);
}

export function apply(text: string, op: Operation): string {
  if (baseLength(op) !== text.length) {
    throw new Error(`Operation expects ${baseLength(op)} characters, document has ${text.length}.`);
  }
  let index = 0;
  let result = "";
  for (const c of op) {
    if (typeof c === "string") {
      result += c;
    } else {
      if (c > 0) result += text.slice(index, index + c);
      index += Math.abs(c);
    }
  }
  return result;
}

/** Walks an operation, handing out components in caller defined sizes. */
class Cursor {
  private index = 0;
  private offset = 0;

  constructor(private readonly op: Operation) {}

  peek(): Component | undefined {
    const c = this.op[this.index];
    if (c === undefined) return undefined;
    if (typeof c === "string") return c.slice(this.offset);
    return c > 0 ? c - this.offset : c + this.offset;
  }

  take(length: number): void {
    const c = this.op[this.index]!;
    const total = typeof c === "string" ? c.length : Math.abs(c);
    this.offset += length;
    if (this.offset >= total) {
      this.index += 1;
      this.offset = 0;
    }
  }
}

const size = (c: Component): number => (typeof c === "string" ? c.length : Math.abs(c));

/** One operation with the effect of `a` followed by `b`. */
export function compose(a: Operation, b: Operation): Operation {
  const left = new Cursor(a);
  const right = new Cursor(b);
  const result: Operation = [];
  for (;;) {
    const x = left.peek();
    const y = right.peek();
    if (x === undefined && y === undefined) return result;
    if (typeof x === "number" && x < 0) {
      push(result, x);
      left.take(-x);
    } else if (typeof y === "string") {
      push(result, y);
      right.take(y.length);
    } else if (x === undefined || y === undefined) {
      throw new Error("Cannot compose operations of mismatching length.");
    } else {
      const length = Math.min(size(x), size(y));
      if (y > 0) push(result, typeof x === "string" ? x.slice(0, length) : length);
      else if (typeof x === "number") push(result, -length);
      left.take(length);
      right.take(length);
    }
  }
}

/**
 * For concurrent `a` and `b` returns `[a2, b2]` with `compose(a, b2) == compose(b, a2)`.
 * Inserts of `a` at the same position go first, so every side must pass the same operation as `a`.
 */
export function transform(a: Operation, b: Operation): [Operation, Operation] {
  const left = new Cursor(a);
  const right = new Cursor(b);
  const a2: Operation = [];
  const b2: Operation = [];
  for (;;) {
    const x = left.peek();
    const y = right.peek();
    if (x === undefined && y === undefined) return [a2, b2];
    if (typeof x === "string") {
      push(a2, x);
      push(b2, x.length);
      left.take(x.length);
    } else if (typeof y === "string") {
      push(a2, y.length);
      push(b2, y);
      right.take(y.length);
    } else if (x === undefined || y === undefined) {
      throw new Error("Cannot transform operations of mismatching length.");
    } else {
      const length = Math.min(size(x), size(y));
      if (x > 0 && y > 0) {
        push(a2, length);
        push(b2, length);
      } else if (x < 0 && y > 0) {
        push(a2, -length);
      } else if (x > 0 && y < 0) {
        push(b2, -length);
      }
      left.take(length);
      right.take(length);
    }
  }
}

/** Where a cursor at `position` ends up after the operation. */
export function transformIndex(position: number, op: Operation): number {
  let remaining = position;
  let result = position;
  for (const c of op) {
    if (remaining <= 0) break;
    if (typeof c === "string") {
      result += c.length;
    } else if (c > 0) {
      remaining -= c;
    } else {
      result -= Math.min(remaining, -c);
      remaining += c;
    }
  }
  return result;
}

type Edit = { kind: "keep" | "delete" | "insert"; value: string };

/** Myers diff over code points or lines, `null` if the texts are further apart than `MAX_EDIT_DISTANCE`. */
function myers(a: string[], b: string[]): Edit[] | null {
  const limit = Math.min(a.length + b.length, MAX_EDIT_DISTANCE);
  const offset = limit + 1;
  const furthest = new Int32Array(2 * limit + 3);
  const trace: Int32Array[] = [];
  for (let d = 0; d <= limit; d++) {
    trace.push(furthest.slice(offset - d, offset + d + 1));
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && furthest[offset + k - 1]! < furthest[offset + k + 1]!);
      let x = down ? furthest[offset + k + 1]! : furthest[offset + k - 1]! + 1;
      let y = x - k;
      while (x < a.length && y < b.length && a[x] === b[y]) {
        x++;
        y++;
      }
      furthest[offset + k] = x;
      if (x >= a.length && y >= b.length) return backtrack(a, b, trace, d);
    }
  }
  return null;
}

function backtrack(a: string[], b: string[], trace: Int32Array[], distance: number): Edit[] {
  const edits: Edit[] = [];
  let x = a.length;
  let y = b.length;
  for (let d = distance; d > 0; d--) {
    const previous = trace[d]!;
    const at = (k: number): number => previous[k + d]!;
    const k = x - y;
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const previousK = down ? k + 1 : k - 1;
    const previousX = at(previousK);
    const previousY = previousX - previousK;
    while (x > previousX && y > previousY) {
      edits.push({ kind: "keep", value: a[--x]! });
      y--;
    }
    if (down) edits.push({ kind: "insert", value: b[--y]! });
    else edits.push({ kind: "delete", value: a[--x]! });
  }
  while (x > 0) edits.push({ kind: "keep", value: a[--x]! });
  return edits.reverse();
}

const lines = (characters: string[]): string[] => characters.join("").match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** The operation turning `before` into `after`. Never splits surrogate pairs. */
export function diff(before: string, after: string): Operation {
  const a = Array.from(before);
  const b = Array.from(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;

  const middleA = a.slice(start, a.length - end);
  const middleB = b.slice(start, b.length - end);
  const op: Operation = [];
  push(op, a.slice(0, start).join("").length);
  const edits = myers(middleA, middleB) ?? myers(lines(middleA), lines(middleB));
  // Only reached if even thousands of lines differ.
  if (edits === null) {
    push(op, middleB.join(""));
    push(op, -middleA.join("").length);
  } else {
    for (const { kind, value } of edits) {
      push(op, kind === "insert" ? value : kind === "delete" ? -value.length : value.length);
    }
  }
  push(op, a.slice(a.length - end).join("").length);
  return op;
}
