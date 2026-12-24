import test from "node:test";
import assert from "node:assert/strict";
import { viewportBounds, installViewport, scrollWithinPage } from "../src/shared/wb-chat/viewport.ts";

test("viewportBounds computes visible area, offsets, and keyboardOpen across platforms", () => {
  assert.deepEqual(viewportBounds(852, 450, 0), {
    height: 450,
    top: 0,
    bottom: 402,
    keyboardOpen: true,
  });
  assert.deepEqual(viewportBounds(852, 450, 120), {
    height: 450,
    top: 120,
    bottom: 282,
    keyboardOpen: true,
  });
  // Even if the visual viewport is panned all the way down (bottom === 0),
  // occluded height still reports keyboardOpen = true.
  assert.deepEqual(viewportBounds(852, 500, 352), {
    height: 500,
    top: 352,
    bottom: 0,
    keyboardOpen: true,
  });
  assert.deepEqual(viewportBounds(852, 852, 120), {
    height: 852,
    top: 0,
    bottom: 0,
    keyboardOpen: false,
  });
  assert.deepEqual(viewportBounds(450, 450, -10), {
    height: 450,
    top: 0,
    bottom: 0,
    keyboardOpen: false,
  });
  // Small browser chrome delta (<= 80px) should not flip keyboardOpen.
  assert.deepEqual(viewportBounds(852, 800, 0), {
    height: 800,
    top: 0,
    bottom: 52,
    keyboardOpen: false,
  });
});

test("installViewport syncs visualViewport CSS vars regardless of platform and skips pinch-zoom", () => {
  const props = new Map();
  const attrs = new Set();
  const listeners = new Map();
  const add = (target, name, fn) => {
    const key = `${target}:${name}`;
    listeners.set(key, [...(listeners.get(key) || []), fn]);
  };
  const remove = (target, name, fn) => {
    const key = `${target}:${name}`;
    listeners.set(key, (listeners.get(key) || []).filter((f) => f !== fn));
  };
  const emit = (target, name) => {
    for (const fn of listeners.get(`${target}:${name}`) || []) fn();
  };

  const visualViewport = {
    height: 844,
    offsetTop: 0,
    scale: 1,
    addEventListener: (name, fn) => add("vv", name, fn),
    removeEventListener: (name, fn) => remove("vv", name, fn),
  };

  let rafCb = null;
  const fakeWin = {
    innerHeight: 844,
    innerWidth: 393,
    navigator: { userAgent: "iPhone", platform: "iPhone", maxTouchPoints: 5 },
    matchMedia: () => ({ matches: true }),
    visualViewport,
    requestAnimationFrame: (cb) => {
      rafCb = cb;
      return 1;
    },
    cancelAnimationFrame: () => {
      rafCb = null;
    },
    addEventListener: (name, fn) => add("win", name, fn),
    removeEventListener: (name, fn) => remove("win", name, fn),
    document: {
      activeElement: null,
      documentElement: {
        style: { setProperty: (k, v) => props.set(k, v) },
        toggleAttribute: (name, force) => {
          if (force) attrs.add(name);
          else attrs.delete(name);
        },
      },
      addEventListener: (name, fn) => add("doc", name, fn),
      removeEventListener: (name, fn) => remove("doc", name, fn),
    },
  };

  const teardown = installViewport(fakeWin);
  assert.equal(props.get("--studio-viewport-height"), "844px");
  assert.equal(props.get("--studio-viewport-top"), "0px");
  assert.equal(props.get("--studio-viewport-bottom"), "0px");
  assert.equal(attrs.has("data-studio-keyboard-open"), false);
  assert.equal((listeners.get("doc:touchmove") || []).length, 0);

  // Simulate software keyboard opening (e.g. Android resizes-visual or iOS WebKit).
  visualViewport.height = 490;
  visualViewport.offsetTop = 40;
  emit("vv", "resize");
  assert.ok(rafCb);
  rafCb();
  assert.equal(props.get("--studio-viewport-height"), "490px");
  assert.equal(props.get("--studio-viewport-top"), "40px");
  assert.equal(props.get("--studio-viewport-bottom"), "314px");
  assert.equal(attrs.has("data-studio-keyboard-open"), true);

  assert.equal(attrs.has("data-studio-keyboard-scroll-lock"), true);
  assert.equal((listeners.get("doc:touchmove") || []).length, 1);

  // Pinch-zoom should not reflow the viewport CSS vars.
  visualViewport.scale = 1.5;
  visualViewport.height = 300;
  emit("vv", "resize");
  if (rafCb) rafCb();
  assert.equal(props.get("--studio-viewport-height"), "490px");

  assert.equal(attrs.has("data-studio-keyboard-scroll-lock"), false);
  assert.equal((listeners.get("doc:touchmove") || []).length, 0);

  // A native WebView can shrink both layout and visual viewport together.
  visualViewport.scale = 1;
  visualViewport.height = 844;
  visualViewport.offsetTop = 0;
  emit("vv", "resize");
  rafCb();
  fakeWin.document.activeElement = { matches: () => true };
  emit("doc", "focusin");
  rafCb();
  for (const height of [820, 790, 760, 730, 450]) {
    fakeWin.innerHeight = visualViewport.height = height;
    emit("win", "resize");
    rafCb();
  }
  assert.equal(props.get("--studio-viewport-height"), "450px");
  assert.equal(props.get("--studio-viewport-bottom"), "0px");
  assert.equal(attrs.has("data-studio-keyboard-open"), true);

  // Focus can leave the field before the keyboard finishes closing.
  fakeWin.document.activeElement = null;
  emit("doc", "focusout");
  rafCb();
  assert.equal(attrs.has("data-studio-keyboard-open"), true);
  fakeWin.innerHeight = visualViewport.height = 844;
  emit("win", "resize");
  rafCb();
  assert.equal(attrs.has("data-studio-keyboard-open"), false);

  assert.equal(attrs.has("data-studio-keyboard-scroll-lock"), false);
  assert.equal((listeners.get("doc:touchmove") || []).length, 0);

  // Resizing or rotating without editing is not a keyboard.
  fakeWin.innerWidth = 844;
  fakeWin.innerHeight = visualViewport.height = 393;
  emit("win", "resize");
  rafCb();
  assert.equal(attrs.has("data-studio-keyboard-open"), false);

  teardown();
  assert.equal((listeners.get("vv:resize") || []).length, 0);
  assert.equal((listeners.get("doc:focusin") || []).length, 0);
  assert.equal((listeners.get("doc:touchmove") || []).length, 0);

  // Android retains native scrolling even while the layout viewport shrinks.
  fakeWin.navigator = { userAgent: "Android", platform: "Linux", maxTouchPoints: 5 };
  fakeWin.document.activeElement = { matches: () => true };
  const cleanAndroid = installViewport(fakeWin);
  fakeWin.innerHeight = visualViewport.height = 200;
  emit("win", "resize");
  rafCb();
  assert.equal(attrs.has("data-studio-keyboard-open"), true);
  assert.equal(attrs.has("data-studio-keyboard-scroll-lock"), false);
  assert.equal((listeners.get("doc:touchmove") || []).length, 0);
  cleanAndroid();
});


test("keyboard drag is clamped inside nested scroll regions, never the document", () => {
  const root = { scrollHeight: 1000, clientHeight: 400, scrollTop: 0, overflowY: "auto" };
  const body = { ...root, parentElement: root };
  const outer = { scrollHeight: 500, clientHeight: 200, scrollTop: 100, overflowY: "auto", parentElement: body };
  const inner = { scrollHeight: 300, clientHeight: 200, scrollTop: 50, overflowY: "auto", parentElement: outer };
  const input = { scrollHeight: 40, clientHeight: 40, scrollTop: 0, overflowY: "hidden", parentElement: inner };
  const win = { document: { body, documentElement: root }, getComputedStyle: el => el };

  scrollWithinPage(win, input, 20);
  assert.equal(inner.scrollTop, 70);
  assert.equal(outer.scrollTop, 100);
  scrollWithinPage(win, input, 500);
  assert.equal(inner.scrollTop, 100);
  assert.equal(outer.scrollTop, 300);
  assert.equal(body.scrollTop, 0);
  assert.equal(root.scrollTop, 0);

  scrollWithinPage(win, input, -500);
  assert.equal(inner.scrollTop, 0);
  assert.equal(outer.scrollTop, 0);
  assert.equal(body.scrollTop, 0);
  assert.equal(root.scrollTop, 0);
});
