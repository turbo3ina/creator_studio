import test from "node:test";
import assert from "node:assert/strict";
import { viewportBounds, usesIOSViewport } from "../src/shared/wb-chat/iosViewport.ts";

test("iOS keyboard bounds restore after every resize, even with stale offset", () => {
  assert.deepEqual(viewportBounds(852, 450, 0), { height: 450, top: 0, bottom: 402 });
  assert.deepEqual(viewportBounds(852, 450, 120), { height: 450, top: 120, bottom: 282 });
  assert.deepEqual(viewportBounds(852, 500, 0), { height: 500, top: 0, bottom: 352 });
  assert.deepEqual(viewportBounds(852, 852, 120), { height: 852, top: 0, bottom: 0 });
  assert.deepEqual(viewportBounds(450, 450, -10), { height: 450, top: 0, bottom: 0 });
});

test("viewport workaround only applies to iOS devices with VisualViewport", () => {
  const device = (userAgent, platform, maxTouchPoints, visualViewport = {}) =>
    ({ navigator: { userAgent, platform, maxTouchPoints }, visualViewport });
  assert.equal(usesIOSViewport(device("iPhone", "iPhone", 5)), true);
  assert.equal(usesIOSViewport(device("Safari", "MacIntel", 5)), true);
  assert.equal(usesIOSViewport(device("Android", "Linux", 5)), false);
  assert.equal(usesIOSViewport(device("Safari", "MacIntel", 0)), false);
  assert.equal(usesIOSViewport(device("iPhone", "iPhone", 5, null)), false);
});
