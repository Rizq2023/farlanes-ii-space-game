// A small seeded random source (mulberry32), so ?seed=N always deals the same sector:
// the same asteroids, the same drifting convoys, the same first event. The game never calls
// Math.random for anything the player can see; the seed is the whole deal.

export function createRandom(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A number between low and high, from the seeded source. */
export function range(random, low, high) {
  return low + random() * (high - low);
}

/** One item of a list, from the seeded source. */
export function pick(random, list) {
  return list[Math.floor(random() * list.length)];
}
