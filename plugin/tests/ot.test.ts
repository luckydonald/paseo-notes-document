import { describe, expect, it } from "vitest";
import { apply, compose, diff, transform, transformIndex } from "../shared/ot";
import { randomEdit, seeded } from "./random";

describe("ot", () => {
  it("diffs, composes and transforms random texts consistently", () => {
    const random = seeded(1);
    for (let round = 0; round < 3000; round++) {
      const text = randomEdit(randomEdit("", random), random);
      const left = randomEdit(text, random);
      const right = randomEdit(text, random);
      const a = diff(text, left);
      const b = diff(text, right);
      expect(apply(text, a)).toBe(left);
      const [a2, b2] = transform(a, b);
      expect(apply(left, b2)).toBe(apply(right, a2));
      const next = diff(left, randomEdit(left, random));
      expect(apply(text, compose(a, next))).toBe(apply(left, next));
    }
  });

  it("keeps both of two separate edits", () => {
    const base = "one\ntwo\nthree\n";
    const [a] = transform(diff(base, "ONE\ntwo\nTHREE\n"), diff(base, "one\n2\nthree\n"));
    expect(apply("one\n2\nthree\n", a)).toBe("ONE\n2\nTHREE\n");
  });

  it("only replaces changed lines when there is too much to diff by character", () => {
    const block = (letter: string) => `${letter.repeat(1000)}\n`;
    const before = `${block("a")}keep me\n${block("b")}`;
    const after = `${block("c")}keep me\n${block("d")}`;
    const op = diff(before, after);
    expect(apply(before, op)).toBe(after);
    expect(op).toContain("keep me\n".length);
  });

  it("never splits a surrogate pair", () => {
    expect(diff("😀", "😁")).toEqual(["😁", -2]);
  });

  it("moves a cursor along with the text", () => {
    expect(transformIndex(3, diff("abc", "XXabc"))).toBe(5);
    expect(transformIndex(1, diff("abc", "abcd"))).toBe(1);
    expect(transformIndex(3, diff("abcd", "a"))).toBe(1);
  });
});
