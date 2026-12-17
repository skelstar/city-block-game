/** A small seeded generator (mulberry32), so a game can be replayed from its seed. */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const newSeed = (): number => Math.floor(Math.random() * 2 ** 31);

/** A repeatable, independent random stream for one game's given month. */
export const randomForMonth = (seed: number, month: number): (() => number) =>
  random((seed + Math.imul(month + 1, 0x9e3779b9)) >>> 0);
