import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_CARDS_IN_DOM, maxVisibleCards } from "../../cms/src/ui/cards.js";

test("G7: card cap is a whole number of pages, about 100, at least one page", () => {
  assert.equal(MAX_CARDS_IN_DOM, 100);
  assert.equal(maxVisibleCards(24), 96);
  assert.equal(maxVisibleCards(10), 100);
  assert.equal(maxVisibleCards(30), 90);
  assert.equal(maxVisibleCards(120), 120);
  for (const size of [1, 7, 24, 50, 99, 100, 150]) {
    const cap = maxVisibleCards(size);
    assert.equal(cap % size, 0);
    assert.ok(cap >= size);
    assert.ok(cap <= Math.max(size, MAX_CARDS_IN_DOM));
  }
});
