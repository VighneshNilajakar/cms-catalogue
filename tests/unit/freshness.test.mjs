import { test } from "node:test";
import assert from "node:assert/strict";
import * as freshness from "../../cms/src/core/freshness.js";
import { formatTimestamp, getFreshness, parseTimestamp } from "../../cms/src/core/freshness.js";

const LAST_SYNC = "2026-12-10T22:41:07+05:30";
const LAST_SYNC_MS = Date.UTC(2026, 11, 10, 17, 11, 7);

function now(iso) {
  const ms = parseTimestamp(iso);
  assert.notEqual(ms, null, iso);
  return ms;
}

test("freshness.js exports exactly parseTimestamp, getFreshness, formatTimestamp", () => {
  assert.deepEqual(Object.keys(freshness).sort(), [
    "formatTimestamp",
    "getFreshness",
    "parseTimestamp",
  ]);
});

test("parseTimestamp converts offsets and fractions to epoch ms", () => {
  assert.equal(parseTimestamp(LAST_SYNC), LAST_SYNC_MS);
  assert.equal(parseTimestamp("2026-01-15T10:30:00Z"), Date.UTC(2026, 0, 15, 10, 30, 0));
  assert.equal(parseTimestamp("2026-01-15T10:30:00-05:00"), Date.UTC(2026, 0, 15, 15, 30, 0));
  assert.equal(parseTimestamp("2026-01-15T10:30:00.5Z"), Date.UTC(2026, 0, 15, 10, 30, 0, 500));
  assert.equal(parseTimestamp("2026-01-15T10:30:00.05Z"), Date.UTC(2026, 0, 15, 10, 30, 0, 50));
  assert.equal(parseTimestamp("2026-01-15T10:30:00.123Z"), Date.UTC(2026, 0, 15, 10, 30, 0, 123));
  assert.equal(parseTimestamp("2024-02-29T12:00:00Z"), Date.UTC(2024, 1, 29, 12, 0, 0));
  assert.equal(parseTimestamp("2000-02-29T00:00:00Z"), Date.UTC(2000, 1, 29, 0, 0, 0));
});

test("parseTimestamp rejects impossible calendar values and malformed strings (9.3)", () => {
  const invalid = [
    "2026-02-30T10:00:00+05:30",
    "2023-02-29T10:00:00Z",
    "1900-02-29T10:00:00Z",
    "2026-13-01T10:00:00Z",
    "2026-00-10T10:00:00Z",
    "2026-01-00T10:00:00Z",
    "2026-01-32T10:00:00Z",
    "2026-04-31T10:00:00Z",
    "2026-01-15T24:00:00Z",
    "2026-01-15T10:60:00Z",
    "2026-01-15T23:59:60Z",
    "2026-01-15T10:30:00+24:00",
    "2026-01-15T10:30:00+05:60",
    "2026-01-15T10:30:00",
    "2026-01-15 10:30:00Z",
    "2026-01-15T10:30:00z",
    "2026-01-15T10:30:00.1234Z",
    "10/12/2026",
    "",
    42,
    null,
    undefined,
  ];
  for (const value of invalid) {
    assert.equal(parseTimestamp(value), null, String(value));
  }
});

test("getFreshness: every deterministic row of 9.7", () => {
  assert.deepEqual(getFreshness(LAST_SYNC, now("2026-12-10T22:38:07+05:30"), 36), {
    state: "fresh",
    ageHours: 0,
    lastSyncMs: LAST_SYNC_MS,
  });
  const twelve = getFreshness(LAST_SYNC, now("2026-12-11T10:41:07+05:30"), 36);
  assert.equal(twelve.state, "fresh");
  assert.equal(twelve.ageHours, 12);

  const exactly36 = getFreshness(LAST_SYNC, now("2026-12-12T10:41:07+05:30"), 36);
  assert.equal(exactly36.state, "fresh");
  assert.equal(exactly36.ageHours, 36);

  const plus1s = getFreshness(LAST_SYNC, now("2026-12-12T10:41:08+05:30"), 36);
  assert.equal(plus1s.state, "stale");
  assert.ok(plus1s.ageHours > 36);

  const about82 = getFreshness(LAST_SYNC, now("2026-12-14T09:00:00+05:30"), 36);
  assert.equal(about82.state, "stale");
  assert.ok(about82.ageHours > 82 && about82.ageHours < 83);

  assert.deepEqual(getFreshness(LAST_SYNC, now("2026-12-10T22:30:00+05:30"), 36), {
    state: "future",
    ageHours: null,
    lastSyncMs: LAST_SYNC_MS,
  });
});

test("getFreshness: missing and invalid lastSyncAt (9.7 table)", () => {
  const at = now("2026-12-11T10:41:07+05:30");
  for (const missing of [null, undefined, ""]) {
    assert.deepEqual(getFreshness(missing, at, 36), {
      state: "missing",
      ageHours: null,
      lastSyncMs: null,
    });
  }
  for (const bad of ["10/12/2026", "2026-02-30T10:00:00+05:30", "2026-12-10T22:41:07", 42]) {
    assert.deepEqual(
      getFreshness(bad, at, 36),
      { state: "invalid", ageHours: null, lastSyncMs: null },
      String(bad),
    );
  }
});

test("getFreshness: future tolerance boundary is exactly 5 minutes", () => {
  assert.equal(getFreshness(LAST_SYNC, LAST_SYNC_MS - 300000, 36).state, "fresh");
  assert.equal(getFreshness(LAST_SYNC, LAST_SYNC_MS - 300001, 36).state, "future");
});

test("getFreshness: invalid thresholds fall back to 36; custom thresholds respected", () => {
  const at36 = LAST_SYNC_MS + 36 * 3600000;
  const at36plus = at36 + 1000;
  for (const bad of [undefined, null, 0, 721, Number.NaN, "36"]) {
    assert.equal(getFreshness(LAST_SYNC, at36, bad).state, "fresh", String(bad));
    assert.equal(getFreshness(LAST_SYNC, at36plus, bad).state, "stale", String(bad));
  }
  assert.equal(getFreshness(LAST_SYNC, LAST_SYNC_MS + 3600000, 1).state, "fresh");
  assert.equal(getFreshness(LAST_SYNC, LAST_SYNC_MS + 3601000, 1).state, "stale");
  assert.equal(getFreshness(LAST_SYNC, LAST_SYNC_MS + 2 * 3600000, 720).state, "fresh");
});

test("getFreshness: an unusable injected clock cannot classify (never throws)", () => {
  assert.deepEqual(getFreshness(LAST_SYNC, Number.NaN, 36), {
    state: "invalid",
    ageHours: null,
    lastSyncMs: LAST_SYNC_MS,
  });
  assert.equal(getFreshness(LAST_SYNC, "now", 36).state, "invalid");
});

test("formatTimestamp renders the 9.5 fields for locale/timezone; bad input gives empty", () => {
  const rendered = formatTimestamp(LAST_SYNC_MS, "en-IN", "Asia/Kolkata");
  const expected = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(LAST_SYNC_MS);
  assert.equal(rendered, expected);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    })
      .formatToParts(LAST_SYNC_MS)
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, p.value]),
  );
  assert.equal(parts.day, "10");
  assert.equal(parts.month, "Dec");
  assert.equal(parts.year, "2026");
  assert.equal(parts.minute, "41");
  assert.equal(formatTimestamp(Number.NaN, "en-IN", "Asia/Kolkata"), "");
  assert.equal(formatTimestamp(LAST_SYNC_MS, "en-IN", "Not/AZone"), "");
});
