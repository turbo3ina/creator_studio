import test from "node:test";
import assert from "node:assert/strict";
import { withRequestDeadline } from "../src/shared/api/requestDeadline.ts";

test("common deadline releases a blocked write without retrying it", async () => {
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(withRequestDeadline(signal => {
    calls++;
    assert.equal(signal, controller.signal);
    return new Promise(() => {});
  }, controller, 15, "timeout", "cancelled"), /timeout/);
  assert.equal(calls, 1);
  assert.equal(controller.signal.aborted, true);
  assert.equal(await withRequestDeadline(async () => "next", new AbortController(), 100, "timeout", "cancelled"), "next");
});

test("common deadline bounds a hanging response body and preserves other errors", async () => {
  await assert.rejects(withRequestDeadline(async () => {
    const response = { json: () => new Promise(() => {}) };
    return response.json();
  }, new AbortController(), 15, "timeout", "cancelled"), /timeout/);
  await assert.rejects(withRequestDeadline(async () => { throw new Error("403"); },
    new AbortController(), 100, "timeout", "cancelled"), /403/);
});

test("already aborted request is not performed", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(withRequestDeadline(async () => { assert.fail("called"); },
    controller, 100, "timeout", "cancelled"), /cancelled/);
});
