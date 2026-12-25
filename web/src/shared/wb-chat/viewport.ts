import { writable } from "svelte/store";

export const keyboardVisible = writable(false);

// Sync visual viewport bounds (keyboard open, iOS/Android WebView panning)
// into CSS custom properties without sniffing the platform.
export const KEYBOARD_INSET_THRESHOLD = 80;
export const MOBILE_QUERY = "(max-width: 819px) and (pointer: coarse)";

export function matchesMobileViewport(
  win: Pick<Window, "matchMedia"> | undefined = typeof window !== "undefined"
    ? window
    : undefined,
): boolean {
  return Boolean(
    win && typeof win.matchMedia === "function" && win.matchMedia(MOBILE_QUERY).matches,
  );
}

export interface ViewportBounds {
  height: number;
  top: number;
  bottom: number;
  keyboardOpen: boolean;
}

export function viewportBounds(
  layoutHeight: number,
  height: number,
  offsetTop: number,
): ViewportBounds {
  const safeLayout = Math.max(0, layoutHeight);
  const visible = Math.min(safeLayout, Math.max(0, height));
  const top = Math.max(0, Math.min(offsetTop, safeLayout - visible));
  const bottom = Math.max(0, safeLayout - visible - top);
  const occluded = safeLayout - visible;
  return {
    height: visible,
    top,
    bottom,
    keyboardOpen: occluded > KEYBOARD_INSET_THRESHOLD,
  };
}

// WB Chat can resize its native WebView and WebKit can then subtract the
// keyboard again from visualViewport. Use the resized frame for static forms.
export function staticSheetHeight(
  bounds: ViewportBounds,
  layoutHeight: number,
  fullHeight: number,
  hostHeight: number,
  fullHostHeight: number,
): number {
  const hostResized = hostHeight > 0 && fullHostHeight - hostHeight > KEYBOARD_INSET_THRESHOLD;
  const layoutResized = fullHeight - layoutHeight > KEYBOARD_INSET_THRESHOLD;
  const frameHeight = hostResized
    ? Math.min(hostHeight, layoutHeight)
    : layoutResized ? layoutHeight : bounds.height;
  return Math.max(bounds.height, frameHeight);
}

export function scrollFocusedIntoContainer(
  focused: Element | null,
  margin = 16,
): void {
  if (
    !focused ||
    typeof HTMLElement === "undefined" ||
    !(focused instanceof HTMLElement)
  ) {
    return;
  }
  const container =
    focused.closest<HTMLElement>(".bs-body") ??
    focused.closest<HTMLElement>(".pane-editor");
  if (!container) return;
  const max = Math.max(0, container.scrollHeight - container.clientHeight);
  if (max === 0) {
    if (container.scrollTop !== 0) container.scrollTop = 0;
    return;
  }
  const field = focused.getBoundingClientRect();
  const area = container.getBoundingClientRect();
  // Never chase a margin around a field that is already on screen.
  if (field.top >= area.top && field.bottom <= area.bottom) return;
  if (focused.matches('[contenteditable="true"]') && field.height > area.height) return;
  const delta = field.top < area.top
    ? field.top - area.top - margin
    : field.height > area.height
      ? field.top - area.top - margin
      : field.bottom - area.bottom + margin;
  const next = Math.max(0, Math.min(max, container.scrollTop + delta));
  if (Math.abs(next - container.scrollTop) >= 1) container.scrollTop = next;
}

// With the iOS keyboard up, WebKit can pan the root even when overflow is
// hidden (WebKit #240860, #332417). Route vertical drags to inner scrollers.
export function scrollWithinPage(win: Window, target: Element | null, delta: number): void {
  for (let el = target; el && el !== win.document.body && el !== win.document.documentElement; el = el.parentElement) {
    // A mobile sheet can be nested in the editor DOM, but is a separate screen.
    if (el.matches?.(".bs-page, .bs-content")) return;
    const max = el.scrollHeight - el.clientHeight;
    if (max <= 0 || !/^(auto|scroll|overlay)$/.test(win.getComputedStyle(el).overflowY)) continue;
    const before = Math.max(0, Math.min(max, el.scrollTop));
    const next = Math.max(0, Math.min(max, before + delta));
    el.scrollTop = next;
    delta -= next - before;
    if (Math.abs(delta) < 1) return;
  }
}

function installKeyboardScrollGuard(win: Window, active: () => boolean): () => void {
  const doc = win.document;
  let point: { x: number; y: number; axis: "x" | "y" | null } | null = null;

  function start(event: TouchEvent) {
    const touch = event.touches[0];
    point = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY, axis: null } : null;
  }

  function move(event: TouchEvent) {
    if (event.touches.length !== 1) {
      point = null;
      return;
    }
    if (!active() || !point || event.defaultPrevented) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(".is-dragging, .reorder-active")) return;
    const touch = event.touches[0];
    const dx = touch.clientX - point.x;
    const dy = touch.clientY - point.y;
    if (!point.axis) {
      if (!dx && !dy) return;
      point.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    }
    point.x = touch.clientX;
    point.y = touch.clientY;
    if (point.axis !== "y" || !event.cancelable) return;

    event.preventDefault();
    scrollWithinPage(win, target, -dy);
  }

  doc.addEventListener("touchstart", start, { passive: true, capture: true });
  doc.addEventListener("touchmove", move, { passive: false, capture: true });
  return () => {
    doc.removeEventListener("touchstart", start, true);
    doc.removeEventListener("touchmove", move, true);
  };
}

export function installViewport(win: Window = window): () => void {
  const viewport = win.visualViewport;
  if (!viewport) return () => {};
  const doc = win.document;
  const root = doc.documentElement;
  let frame = 0;
  let fullHeight = win.innerHeight;
  const sheetSelector = ".bs-page:has(.cta-form), .bs-page:has(textarea.prompt-input)";
  function hostViewportHeight() {
    const value = win.getComputedStyle?.(root).getPropertyValue("--chat-viewport-height").trim();
    return value && /^\d+(?:\.\d+)?px$/.test(value) ? Number.parseFloat(value) : 0;
  }
  let fullHostHeight = hostViewportHeight();
  let width = win.innerWidth;
  let keyboardOpen = false;
  let lastHeight = 0;
  let lastFocused: Element | null = null;
  let revealTimer: ReturnType<typeof setTimeout> | undefined;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let blurTimer: ReturnType<typeof setTimeout> | undefined;
  let restoreAfterBlur = false;
  let restoreHeight = 0;
  let watchTimer: ReturnType<typeof setTimeout> | undefined;
  const recoverableInputSelector = '[data-studio-static-input], .editor-host [contenteditable="true"]';
  const editingSelector = 'input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="button"]):not([type="submit"]), textarea, [contenteditable="true"]';
  const navigator = win.navigator;
  const ios = Boolean(navigator && (
    /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (/Mac/i.test(navigator.platform) && navigator.maxTouchPoints > 1)
  ));
  let removeScrollGuard: (() => void) | undefined;

  function isEditing() {
    const field = doc.activeElement;
    return Boolean(field?.matches(editingSelector) &&
      (!field.matches(recoverableInputSelector) || doc.hasFocus?.() === false ||
        field.matches(":focus")));
  }

  function setScrollLock(locked: boolean) {
    root.toggleAttribute("data-studio-keyboard-scroll-lock", locked);
    if (locked && !removeScrollGuard) {
      removeScrollGuard = installKeyboardScrollGuard(win, () => keyboardOpen && Math.abs(viewport!.scale - 1) <= 0.01);
    } else if (!locked && removeScrollGuard) {
      removeScrollGuard();
      removeScrollGuard = undefined;
    }
  }

  function sync() {
    frame = 0;
    // Do not reflow on pinch-zoom, except a confirmed keyboard dismissal
    // which must work even before WebKit finishes restoring its viewport.
    if (!restoreAfterBlur && Math.abs(viewport!.scale - 1) > 0.01) {
      clearTimeout(revealTimer);
      setScrollLock(false);
      return;
    }
    if (!restoreAfterBlur && viewport!.height <= 0) return;
    const wasOpen = keyboardOpen;
    const bounds = viewportBounds(
      win.innerHeight,
      viewport!.height,
      viewport!.offsetTop,
    );
    // Native WebViews and resizes-content can resize both viewports together.
    // Keep the pre-keyboard height while a text field is being edited.
    if (!restoreAfterBlur && win.innerWidth !== width) {
      if (Math.abs(win.innerWidth - width) > KEYBOARD_INSET_THRESHOLD) {
        restoreHeight = 0;
      }
      width = win.innerWidth;
      fullHeight = win.innerHeight;
      fullHostHeight = hostViewportHeight();
      keyboardOpen = false;
      restoreAfterBlur = false;
      clearTimeout(blurTimer);
      blurTimer = undefined;
    }
    const editing = isEditing();
    if (editing || (Math.abs(viewport!.scale - 1) <= 0.01 &&
        bounds.height >= fullHeight - KEYBOARD_INSET_THRESHOLD)) {
      restoreAfterBlur = false;
      clearTimeout(blurTimer);
      blurTimer = undefined;
    }
    keyboardOpen = !restoreAfterBlur && (bounds.keyboardOpen || Boolean(
      win.matchMedia?.("(pointer: coarse)").matches &&
      (editing || keyboardOpen) &&
      fullHeight - bounds.height > KEYBOARD_INSET_THRESHOLD,
    ));
    // Also cover a focus transition reported only with a viewport event.
    if (ios && keyboardOpen && !editing &&
        (lastFocused?.matches(recoverableInputSelector) ||
          doc.activeElement?.matches(recoverableInputSelector)) &&
        blurTimer === undefined) {
      scheduleRestore();
    }
    if (!keyboardOpen && !restoreAfterBlur && (!editing || win.innerHeight > fullHeight)) {
      fullHeight = win.innerHeight;
      fullHostHeight = hostViewportHeight();
    }
    const staticSheet = ios && keyboardOpen && Boolean(doc.querySelector?.(sheetSelector));
    if (ios && keyboardOpen && (staticSheet ||
        doc.activeElement?.matches(recoverableInputSelector) ||
        lastFocused?.matches(recoverableInputSelector))) {
      watchKeyboard();
    } else {
      clearTimeout(watchTimer);
      watchTimer = undefined;
    }
    const height = restoreAfterBlur
      ? Math.max(fullHeight, win.innerHeight)
      : staticSheet
        ? staticSheetHeight(bounds, win.innerHeight, fullHeight, hostViewportHeight(), fullHostHeight)
        : bounds.height;
    // A resized native frame is already above the keyboard. Do not add a stale
    // visualViewport pan to it; use actual document displacement instead.
    const resizedFrame = staticSheet && (height > bounds.height ||
      fullHeight - win.innerHeight > KEYBOARD_INSET_THRESHOLD);
    const top = resizedFrame || restoreAfterBlur ? 0 : bounds.top;
    const pageTop = restoreAfterBlur ? 0 : resizedFrame
      ? Math.max(0, -(doc.body?.getBoundingClientRect().top ?? 0))
      : viewport!.pageTop ?? top;
    root.style.setProperty("--studio-viewport-height", `${height}px`);
    root.style.setProperty("--studio-viewport-top", `${top}px`);
    root.style.setProperty("--studio-viewport-page-top", `${pageTop}px`);
    root.style.setProperty("--studio-viewport-bottom", `${Math.max(0, win.innerHeight - height - top)}px`);
    root.toggleAttribute("data-studio-static-keyboard", staticSheet);
    root.toggleAttribute("data-studio-keyboard-open", keyboardOpen);
    keyboardVisible.set(keyboardOpen);
    setScrollLock(ios && keyboardOpen);

    // Wait for the keyboard animation to settle. A viewport scroll event must
    // never trigger another focus scroll, which would feed back into WebKit.
    const focused = doc.activeElement;
    if (!keyboardOpen || !editing || staticSheet) {
      clearTimeout(revealTimer);
    } else if (!wasOpen || focused !== lastFocused || Math.abs(height - lastHeight) >= 1) {
      clearTimeout(revealTimer);
      revealTimer = setTimeout(() => {
        if (keyboardOpen && doc.activeElement === focused) scrollFocusedIntoContainer(focused);
      }, 120);
    }
    lastHeight = height;
    lastFocused = focused;
  }

  function schedule() {
    if (!frame) frame = win.requestAnimationFrame(sync);
  }

  function scheduleRestore() {
    clearTimeout(blurTimer);
    blurTimer = setTimeout(() => {
      blurTimer = undefined;
      if (isEditing()) return;
      // Let a same-turn focus transfer finish, but don't wait for the native
      // keyboard animation or a potentially missing resize event.
      fullHeight = Math.max(fullHeight, restoreHeight);
      restoreAfterBlur = true;
      if (frame) win.cancelAnimationFrame(frame);
      sync();
    }, 0);
  }

  function watchKeyboard() {
    if (watchTimer !== undefined) return;
    watchTimer = setTimeout(() => {
      watchTimer = undefined;
      if (!keyboardOpen) return;
      // Some WebKit builds do not dispatch blur or resize on native Done.
      if (!isEditing()) {
        if (blurTimer === undefined) scheduleRestore();
      } else if (doc.activeElement?.matches(recoverableInputSelector) ||
          doc.querySelector?.(sheetSelector)) {
        watchKeyboard();
      }
    }, 32);
  }

  function handleFocusIn(event?: FocusEvent) {
    const field = event?.target as HTMLElement | null;
    if (ios && field?.matches?.(recoverableInputSelector) && !keyboardOpen) {
      restoreHeight = Math.max(fullHeight, win.innerHeight,
        field.closest?.(".bs-page, .studio-shell")?.clientHeight ?? 0);
    }
    if (field?.matches?.(editingSelector)) {
      clearTimeout(blurTimer);
      blurTimer = undefined;
      restoreAfterBlur = false;
    }
    scheduleResize();
  }

  function handleBlur(event?: FocusEvent) {
    if (ios && (event?.target as Element | null)?.matches?.(recoverableInputSelector)) {
      scheduleRestore();
    }
  }

  function handleFocusOut(event?: FocusEvent) {
    handleBlur(event);
    scheduleResize();
  }

  function scheduleResize() {
    schedule();
    if (!ios || !doc.querySelector?.(sheetSelector)) return;
    // iOS sometimes reports the pre-animation bounds in the last resize event.
    clearTimeout(settleTimer);
    settleTimer = setTimeout(schedule, 350);
  }

  sync();
  viewport.addEventListener("resize", scheduleResize);
  viewport.addEventListener("scroll", schedule);
  win.addEventListener("resize", scheduleResize);
  win.addEventListener("scroll", schedule);
  doc.addEventListener("focusin", handleFocusIn);
  doc.addEventListener("focusout", handleFocusOut);
  doc.addEventListener("blur", handleBlur, true);

  return () => {
    if (frame) win.cancelAnimationFrame(frame);
    clearTimeout(revealTimer);
    clearTimeout(settleTimer);
    clearTimeout(blurTimer);
    clearTimeout(watchTimer);
    setScrollLock(false);
    root.toggleAttribute("data-studio-static-keyboard", false);
    root.toggleAttribute("data-studio-keyboard-open", false);
    keyboardVisible.set(false);
    viewport.removeEventListener("resize", scheduleResize);
    viewport.removeEventListener("scroll", schedule);
    win.removeEventListener("resize", scheduleResize);
    win.removeEventListener("scroll", schedule);
    doc.removeEventListener("focusin", handleFocusIn);
    doc.removeEventListener("focusout", handleFocusOut);
    doc.removeEventListener("blur", handleBlur, true);
  };
}
