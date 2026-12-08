export type Random = (limit: number) => number;

export function seeded(seed: number): Random {
  let state = seed;
  return (limit) => {
    state = (state * 48271) % 2147483647;
    return state % limit;
  };
}

const ALPHABET = ["a", "b", " ", "\n", "😀", "x"];

export function randomEdit(text: string, random: Random): string {
  const characters = Array.from(text);
  const at = random(characters.length + 1);
  const insert = Array.from({ length: random(4) }, () => ALPHABET[random(ALPHABET.length)]!);
  characters.splice(at, random(3), ...insert);
  return characters.join("");
}
