// Freshness classification (Architecture.md section 9).
// Timestamps are validated explicitly (never delegated to Date.parse), and
// the clock is injected: nowMs always comes from the caller.

import { FRESHNESS, RE } from "./contract.js";

const TIMESTAMP_PARTS_RE =
  /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]{1,3}))?(Z|[+-][0-9]{2}:[0-9]{2})$/;

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year, month) {
  const lengths = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return lengths[month - 1];
}

export function parseTimestamp(str) {
  try {
    if (typeof str !== "string" || !RE.isoTimestamp.test(str)) return null;
    const match = TIMESTAMP_PARTS_RE.exec(str);
    if (match === null) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = Number(match[6]);
    const fractionMs = match[7] === undefined ? 0 : Number(match[7].padEnd(3, "0"));
    const zone = match[8];

    if (month < 1 || month > 12) return null;
    if (day < 1 || day > daysInMonth(year, month)) return null;
    if (hour > 23 || minute > 59 || second > 59) return null;

    let offsetMinutes = 0;
    if (zone !== "Z") {
      const sign = zone[0] === "-" ? -1 : 1;
      const offsetHour = Number(zone.slice(1, 3));
      const offsetMinute = Number(zone.slice(4, 6));
      if (offsetHour > 23 || offsetMinute > 59) return null;
      offsetMinutes = sign * (offsetHour * 60 + offsetMinute);
    }

    const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second, fractionMs));
    // Date.UTC maps years 0-99 onto 1900-1999; restore the literal year.
    if (year < 100) date.setUTCFullYear(year);
    return date.getTime() - offsetMinutes * 60000;
  } catch {
    return null;
  }
}

export function getFreshness(lastSyncAt, nowMs, thresholdHours) {
  try {
    const threshold =
      typeof thresholdHours === "number" &&
      Number.isFinite(thresholdHours) &&
      thresholdHours >= 1 &&
      thresholdHours <= 720
        ? thresholdHours
        : FRESHNESS.defaultThresholdHours;

    if (lastSyncAt === null || lastSyncAt === undefined || lastSyncAt === "") {
      return { state: "missing", ageHours: null, lastSyncMs: null };
    }
    const lastSyncMs = parseTimestamp(lastSyncAt);
    if (lastSyncMs === null) {
      return { state: "invalid", ageHours: null, lastSyncMs: null };
    }
    if (typeof nowMs !== "number" || !Number.isFinite(nowMs)) {
      return { state: "invalid", ageHours: null, lastSyncMs };
    }
    let ageMs = nowMs - lastSyncMs;
    if (ageMs < -FRESHNESS.futureToleranceMs) {
      return { state: "future", ageHours: null, lastSyncMs };
    }
    ageMs = Math.max(ageMs, 0);
    const ageHours = ageMs / 3600000;
    if (ageMs > threshold * 3600000) {
      return { state: "stale", ageHours, lastSyncMs };
    }
    return { state: "fresh", ageHours, lastSyncMs };
  } catch {
    return { state: "invalid", ageHours: null, lastSyncMs: null };
  }
}

export function formatTimestamp(ms, locale, timeZone) {
  try {
    if (typeof ms !== "number" || !Number.isFinite(ms)) return "";
    return new Intl.DateTimeFormat(locale, {
      timeZone,
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(ms);
  } catch {
    return "";
  }
}
