import { test } from "node:test";
import assert from "node:assert/strict";
import { createRng, hashSeed } from "../../tools/lib/rng.mjs";

test("rng: same seed produces the same sequence (deterministic, 14.1)", () => {
  const a = createRng("sunrise-kirana");
  const b = createRng("sunrise-kirana");
  const seqA = Array.from({ length: 20 }, () => a.next());
  const seqB = Array.from({ length: 20 }, () => b.next());
  assert.deepEqual(seqA, seqB);
});

test("rng: different seeds produce different sequences", () => {
  const a = createRng(1);
  const b = createRng(2);
  const seqA = Array.from({ length: 20 }, () => a.next());
  const seqB = Array.from({ length: 20 }, () => b.next());
  assert.notDeepEqual(seqA, seqB);
});

test("rng: next() stays in [0, 1); int() stays within inclusive bounds", () => {
  const rng = createRng("bounds");
  for (let i = 0; i < 1000; i++) {
    const v = rng.next();
    assert.ok(v >= 0 && v < 1, `next() out of range: ${v}`);
    const n = rng.int(3, 7);
    assert.ok(Number.isInteger(n) && n >= 3 && n <= 7, `int() out of range: ${n}`);
  }
});

test("rng: pick() returns list members; hashSeed is stable and string-sensitive", () => {
  const rng = createRng(42);
  const list = ["a", "b", "c"];
  for (let i = 0; i < 100; i++) assert.ok(list.includes(rng.pick(list)));
  assert.equal(rng.pick([]), undefined);
  assert.equal(hashSeed("seed"), hashSeed("seed"));
  assert.notEqual(hashSeed("seed"), hashSeed("Seed"));
  assert.ok(hashSeed("seed") >= 0 && hashSeed("seed") <= 0xffffffff);
});
