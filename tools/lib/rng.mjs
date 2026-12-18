// Deterministic PRNG for the data generator (Architecture.md 14.1).
// Own implementation (mulberry32), no dependency, no Math.random: the same
// seed always produces the same sequence on every machine, which is what
// makes generated datasets byte-identical across runs (T-GEN).

export function hashSeed(text) {
  // FNV-1a over UTF-16 code units, returned as an unsigned 32-bit integer.
  let h = 0x811c9dc5;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function createRng(seed) {
  let state = (typeof seed === "number" ? seed >>> 0 : hashSeed(seed)) || 0x9e3779b9;
  function nextUint32() {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0);
  }
  function next() {
    return nextUint32() / 4294967296; // [0, 1)
  }
  function int(minInclusive, maxInclusive) {
    return minInclusive + Math.floor(next() * (maxInclusive - minInclusive + 1));
  }
  function pick(list) {
    if (!Array.isArray(list) || list.length === 0) return undefined;
    return list[Math.floor(next() * list.length)];
  }
  function chance(p) {
    return next() < p;
  }
  return { next, nextUint32, int, pick, chance };
}
