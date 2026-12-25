import test from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import {
  MOBILE_QUERY,
  matchesMobileViewport,
  viewportBounds,
  staticSheetHeight,
  installViewport,
  scrollWithinPage,
  scrollFocusedIntoContainer,
  keyboardVisible,
} from "../src/shared/wb-chat/viewport.ts";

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

test("static iOS sheets use resized native frame instead of double-subtracted keyboard", () => {
  const bounds = viewportBounds(340, 210, 80);
  assert.equal(staticSheetHeight(bounds, 340, 650, 340, 650), 340);
  assert.equal(staticSheetHeight(bounds, 340, 650, 650, 650), 340);
  assert.equal(staticSheetHeight(viewportBounds(650, 210, 80), 650, 650, 340, 650), 340);
  // When neither independent frame changed, visualViewport is the only source.
  assert.equal(staticSheetHeight(viewportBounds(650, 210, 80), 650, 650, 650, 650), 210);
  // A real resize to a smaller usable area remains possible.
  assert.equal(staticSheetHeight(viewportBounds(280, 160, 0), 280, 650, 280, 650), 280);
});

test("installViewport syncs visualViewport CSS vars regardless of platform and skips pinch-zoom", async () => {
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
  const emit = (target, name, event) => {
    for (const fn of listeners.get(`${target}:${name}`) || []) fn(event);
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
  assert.equal(get(keyboardVisible), false);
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
  assert.equal(get(keyboardVisible), true);

  assert.equal(attrs.has("data-studio-keyboard-scroll-lock"), true);
  assert.equal((listeners.get("doc:touchmove") || []).length, 1);

  // WebKit can pan its native scroll view separately from offsetTop.
  visualViewport.pageTop = 137;
  emit("win", "scroll");
  rafCb();
  assert.equal(props.get("--studio-viewport-page-top"), "137px");
  assert.equal(props.get("--studio-viewport-height"), "490px");
  visualViewport.pageTop = 0;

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
  assert.equal(get(keyboardVisible), true);

  // Focus can leave the field before the keyboard finishes closing.
  fakeWin.document.activeElement = null;
  emit("doc", "focusout");
  rafCb();
  assert.equal(attrs.has("data-studio-keyboard-open"), true);
  assert.equal(get(keyboardVisible), true);
  fakeWin.innerHeight = visualViewport.height = 844;
  emit("win", "resize");
  rafCb();
  assert.equal(attrs.has("data-studio-keyboard-open"), false);
  assert.equal(get(keyboardVisible), false);

  assert.equal(attrs.has("data-studio-keyboard-scroll-lock"), false);
  assert.equal((listeners.get("doc:touchmove") || []).length, 0);

  // Only the two static forms correct the second subtraction and ignore stale panning.
  fakeWin.document.querySelector = () => ({});
  fakeWin.document.activeElement = { matches: () => true };
  fakeWin.innerHeight = 340;
  visualViewport.height = 210;
  visualViewport.offsetTop = 80;
  visualViewport.pageTop = 100;
  emit("vv", "resize");
  rafCb();
  assert.equal(props.get("--studio-viewport-height"), "340px");
  assert.equal(props.get("--studio-viewport-page-top"), "0px");
  assert.equal(attrs.has("data-studio-static-keyboard"), true);
  visualViewport.height = 340;
  emit("vv", "resize");
  rafCb();
  assert.equal(props.get("--studio-viewport-page-top"), "0px");
  fakeWin.document.querySelector = () => null;
  visualViewport.height = 210;
  emit("vv", "resize");
  rafCb();
  assert.equal(props.get("--studio-viewport-height"), "210px");
  assert.equal(attrs.has("data-studio-static-keyboard"), false);
  fakeWin.document.activeElement = null;
  fakeWin.innerHeight = visualViewport.height = 844;
  visualViewport.offsetTop = visualViewport.pageTop = 0;
  emit("win", "resize");
  rafCb();

  // Native Done may close a static form's keyboard but report the old shrunken height.
  const customPrompt = { matches: () => true };
  fakeWin.document.querySelector = selector =>
    selector.includes("data-studio-static-input") ? customPrompt : {};
  fakeWin.document.activeElement = customPrompt;
  emit("doc", "focusin");
  rafCb();
  fakeWin.innerHeight = visualViewport.height = 340;
  emit("win", "resize");
  rafCb();
  assert.equal(get(keyboardVisible), true);
  fakeWin.document.activeElement = null;
  // A direct blur must recover even when no focusout/resize/rAF occurs and
  // WebKit still reports an intermediate zoom or 0 viewport.
  visualViewport.scale = 1.02;
  visualViewport.height = 0;
  emit("doc", "blur", { target: customPrompt });
  assert.equal(get(keyboardVisible), true);
  // Restore on the very next task, without a keyboard-animation delay.
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(get(keyboardVisible), false);
  assert.equal(props.get("--studio-viewport-height"), "844px");
  assert.equal(attrs.has("data-studio-keyboard-scroll-lock"), false);
  // Late stale WebKit scroll/resize events must not hide actions again.
  emit("vv", "scroll");
  rafCb();
  assert.equal(get(keyboardVisible), false);
  assert.equal(props.get("--studio-viewport-height"), "844px");
  fakeWin.document.activeElement = customPrompt;
  visualViewport.scale = 1;
  visualViewport.height = 340;
  emit("doc", "focusin");
  rafCb();
  assert.equal(get(keyboardVisible), true);
  assert.equal(props.get("--studio-viewport-height"), "340px");
  fakeWin.innerHeight = visualViewport.height = 844;
  fakeWin.document.activeElement = null;
  emit("win", "resize");
  rafCb();
  assert.equal(get(keyboardVisible), false);
  // On some builds activeElement still points at the field but :focus is gone.
  // The sheet-only watchdog must restore without a blur or viewport event.
  let focus = true;
  const anotherField = {
    matches: selector => selector !== ":focus" || focus,
    closest: () => ({ clientHeight: 844 }),
  };
  fakeWin.document.activeElement = anotherField;
  emit("doc", "focusin", { target: anotherField });
  rafCb();
  fakeWin.innerHeight = visualViewport.height = 340;
  emit("win", "resize");
  rafCb();
  assert.equal(get(keyboardVisible), true);
  // Moving to the next input in the same turn must not close the keyboard.
  fakeWin.document.activeElement = null;
  emit("doc", "blur", { target: anotherField });
  fakeWin.document.activeElement = anotherField;
  emit("doc", "focusin", { target: anotherField });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(get(keyboardVisible), true);
  assert.equal(props.get("--studio-viewport-height"), "340px");
  focus = false;
  await new Promise(resolve => setTimeout(resolve, 65));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(get(keyboardVisible), false);
  assert.equal(props.get("--studio-viewport-height"), "844px");
  fakeWin.document.activeElement = null;
  fakeWin.innerHeight = visualViewport.height = 844;
  emit("win", "resize");
  rafCb();
  fakeWin.document.querySelector = () => null;

  // The TipTap contenteditable is not a static sheet, but iOS Done can leave
  // exactly the same stale visualViewport and focus state behind.
  let editorFocused = true;
  const editorField = {
    matches: selector => selector === ":focus" ? editorFocused : selector.includes('[contenteditable="true"]'),
    closest: () => ({ clientHeight: 844 }),
  };
  fakeWin.document.activeElement = editorField;
  emit("doc", "focusin", { target: editorField });
  rafCb();
  fakeWin.innerHeight = 340;
  visualViewport.height = 210;
  visualViewport.offsetTop = 80;
  visualViewport.pageTop = 100;
  emit("win", "resize");
  rafCb();
  assert.equal(get(keyboardVisible), true);
  assert.equal(attrs.has("data-studio-static-keyboard"), false);
  assert.equal(props.get("--studio-viewport-height"), "210px");
  fakeWin.document.activeElement = null;
  visualViewport.scale = 1.02;
  visualViewport.height = 0;
  emit("doc", "blur", { target: editorField });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(get(keyboardVisible), false);
  assert.equal(props.get("--studio-viewport-height"), "844px");
  assert.equal(props.get("--studio-viewport-page-top"), "0px");
  assert.equal(attrs.has("data-studio-keyboard-scroll-lock"), false);

  // Late native events must not shrink the editor again.
  visualViewport.scale = 1;
  visualViewport.height = 210;
  emit("vv", "resize");
  rafCb();
  assert.equal(get(keyboardVisible), false);
  assert.equal(props.get("--studio-viewport-height"), "844px");

  // Reopening works, and an absent native blur event is also recovered.
  fakeWin.document.activeElement = editorField;
  emit("doc", "focusin", { target: editorField });
  rafCb();
  assert.equal(get(keyboardVisible), true);
  editorFocused = false;
  await new Promise(resolve => setTimeout(resolve, 65));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(get(keyboardVisible), false);
  assert.equal(props.get("--studio-viewport-height"), "844px");
  fakeWin.document.activeElement = null;
  fakeWin.innerHeight = visualViewport.height = 844;
  visualViewport.offsetTop = visualViewport.pageTop = 0;
  emit("win", "resize");
  rafCb();

  // Resizing or rotating without editing is not a keyboard.
  fakeWin.innerWidth = 844;
  fakeWin.innerHeight = visualViewport.height = 393;
  emit("win", "resize");
  rafCb();
  assert.equal(attrs.has("data-studio-keyboard-open"), false);
  assert.equal(get(keyboardVisible), false);

  teardown();
  assert.equal((listeners.get("vv:resize") || []).length, 0);
  assert.equal((listeners.get("doc:focusin") || []).length, 0);
  assert.equal((listeners.get("win:scroll") || []).length, 0);
  assert.equal((listeners.get("doc:touchmove") || []).length, 0);

  // Android retains native scrolling even while the layout viewport shrinks.
  fakeWin.navigator = { userAgent: "Android", platform: "Linux", maxTouchPoints: 5 };
  fakeWin.document.activeElement = { matches: () => true };
  const cleanAndroid = installViewport(fakeWin);
  fakeWin.innerHeight = visualViewport.height = 200;
  emit("win", "resize");
  rafCb();
  assert.equal(attrs.has("data-studio-keyboard-open"), true);
  assert.equal(get(keyboardVisible), true);
  assert.equal(attrs.has("data-studio-keyboard-scroll-lock"), false);
  assert.equal((listeners.get("doc:touchmove") || []).length, 0);
  cleanAndroid();
  assert.equal(get(keyboardVisible), false);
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

test("a full-screen form never scrolls its underlying editor", () => {
  const root = { scrollHeight: 1000, clientHeight: 400, scrollTop: 0 };
  const editor = { scrollHeight: 600, clientHeight: 200, scrollTop: 100, overflowY: "auto", parentElement: root };
  const sheet = { matches: selector => selector.includes(".bs-page"), parentElement: editor };
  const form = { scrollHeight: 450, clientHeight: 200, scrollTop: 200, overflowY: "auto", parentElement: sheet };
  const bar = { scrollHeight: 46, clientHeight: 46, scrollTop: 0, parentElement: sheet };
  const win = { document: { documentElement: root }, getComputedStyle: el => el };

  scrollWithinPage(win, form, 400);
  assert.equal(form.scrollTop, 250);
  assert.equal(editor.scrollTop, 100);
  scrollWithinPage(win, bar, -400);
  assert.equal(editor.scrollTop, 100);
});

test("focus scrolling leaves a fully visible textarea alone and clamps real overflow", () => {
  const previous = globalThis.HTMLElement;
  const area = {
    scrollHeight: 500, clientHeight: 300, scrollTop: 40,
    getBoundingClientRect: () => ({ top: 20, bottom: 320, height: 300 }),
  };
  let field = { top: 110, bottom: 315, height: 205 };
  class Field {
    closest() { return area; }
    getBoundingClientRect() { return field; }
    matches() { return false; }
  }
  globalThis.HTMLElement = Field;
  try {
    const focused = new Field();
    // The bottom is only five pixels from the edge, but is not clipped.
    scrollFocusedIntoContainer(focused);
    assert.equal(area.scrollTop, 40);
    field = { top: 160, bottom: 350, height: 190 };
    scrollFocusedIntoContainer(focused);
    assert.equal(area.scrollTop, 86);
    area.scrollHeight = 300;
    scrollFocusedIntoContainer(focused);
    assert.equal(area.scrollTop, 0);
  } finally {
    if (previous === undefined) delete globalThis.HTMLElement;
    else globalThis.HTMLElement = previous;
  }
});

test("matchesMobileViewport queries MOBILE_QUERY and handles missing matchMedia", () => {
  let queried = "";
  assert.equal(
    matchesMobileViewport({
      matchMedia: (query) => {
        queried = query;
        return { matches: true };
      },
    }),
    true,
  );
  assert.equal(queried, MOBILE_QUERY);
  assert.equal(matchesMobileViewport(undefined), false);
});
