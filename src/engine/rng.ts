/** Seeded PRNG (mulberry32). State lives in a plain number so game state stays serializable. */

export interface RngHolder {
  rng: number;
}

/** Returns a float in [0, 1) and advances `holder.rng`. */
export function random(holder: RngHolder): number {
  const t = (holder.rng + 0x6d2b79f5) >>> 0;
  holder.rng = t;
  let r = Math.imul(t ^ (t >>> 15), t | 1);
  r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
  return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
}

/** Fisher–Yates shuffle, in place. */
export function shuffleInPlace<T>(holder: RngHolder, items: T[]): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random(holder) * (i + 1));
    const tmp = items[i]!;
    items[i] = items[j]!;
    items[j] = tmp;
  }
}

/** A standalone seeded random function, e.g. for AI decisions. */
export function createRandom(seed: number): () => number {
  const holder = { rng: seed >>> 0 };
  return () => random(holder);
}
