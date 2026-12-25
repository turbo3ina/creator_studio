import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateScheduleInput,
  formatLocalDateTime,
  resolveInitialScheduleDate,
} from "../src/shared/lib/scheduleDate.ts";

test("resolveInitialScheduleDate restores valid future value and falls back to now + 15m", () => {
  const now = new Date(2026, 11, 25, 17, 2, 15, 0).getTime();

  const fallback = resolveInitialScheduleDate("", now);
  assert.equal(formatLocalDateTime(fallback), "2026-12-25T17:18");

  const restored = resolveInitialScheduleDate("2026-12-26T09:30", now);
  assert.equal(formatLocalDateTime(restored), "2026-12-26T09:30");

  const expired = resolveInitialScheduleDate("2026-12-25T17:02", now);
  assert.equal(formatLocalDateTime(expired), "2026-12-25T17:18");

  const malformed = resolveInitialScheduleDate("not-a-date", now);
  assert.equal(formatLocalDateTime(malformed), "2026-12-25T17:18");
});

test("evaluateScheduleInput validates format, calendar rollover, and future boundary", () => {
  const now = new Date(2026, 11, 25, 17, 0, 0, 0).getTime();

  const future = evaluateScheduleInput("2026-12-25", "17:01", now);
  assert.equal(future.valid, true);
  assert.equal(future.value, "2026-12-25T17:01");
  assert.ok(future.date instanceof Date);

  const exactNow = evaluateScheduleInput("2026-12-25", "17:00", now);
  assert.equal(exactNow.valid, false);

  const past = evaluateScheduleInput("2026-12-24", "23:59", now);
  assert.equal(past.valid, false);

  const empty = evaluateScheduleInput("", "18:00", now);
  assert.equal(empty.valid, false);
  assert.equal(empty.date, null);

  // Calendar rollover like Feb 30 must be rejected.
  const rollover = evaluateScheduleInput("2026-02-30", "12:00", now);
  assert.equal(rollover.valid, false);
  assert.equal(rollover.date, null);

  // Two-digit year rollover (e.g. 0050 -> 1950 in JS Date) must be rejected.
  const smallYear = evaluateScheduleInput("0050-05-01", "12:00", now);
  assert.equal(smallYear.valid, false);
  assert.equal(smallYear.date, null);
});
