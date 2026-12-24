// Sync visual viewport bounds (keyboard open, iOS/Android WebView panning)
// into CSS custom properties without sniffing the platform.
export const KEYBOARD_INSET_THRESHOLD = 80;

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
  const field = focused.getBoundingClientRect();
  const area = container.getBoundingClientRect();
  // Skip oversized rich-text surfaces whose own inner scroller manages caret visibility.
  if (field.height > area.height) return;
  if (field.bottom > area.bottom - margin) {
    container.scrollTop += field.bottom - area.bottom + margin;
  } else if (field.top < area.top + margin) {
    container.scrollTop += field.top - area.top - margin;
  }
}

// With the iOS keyboard up, WebKit can pan the root even when overflow is
// hidden (WebKit #240860, #332417). Route vertical drags to inner scrollers.
export function scrollWithinPage(win: Window, target: Element | null, delta: number): void {
  for (let el = target; el && el !== win.document.body && el !== win.document.documentElement; el = el.parentElement) {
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
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 4) return;
      point.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    }
    point.x = touch.clientX;
    point.y = touch.clientY;
    if (point.axis !== "y" || !event.cancelable) return;

    event.preventDefault();
    scrollWithinPage(win, target, -dy);
  }

  doc.addEventListener("touchstart", start, { passive: true });
  doc.addEventListener("touchmove", move, { passive: false });
  return () => {
    doc.removeEventListener("touchstart", start);
    doc.removeEventListener("touchmove", move);
  };
}

export function installViewport(win: Window = window): () => void {
  const viewport = win.visualViewport;
  if (!viewport) return () => {};
  const doc = win.document;
  const root = doc.documentElement;
  let frame = 0;
  let fullHeight = win.innerHeight;
  let width = win.innerWidth;
  let keyboardOpen = false;
  const navigator = win.navigator;
  const ios = Boolean(navigator && (
    /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (/Mac/i.test(navigator.platform) && navigator.maxTouchPoints > 1)
  ));
  let removeScrollGuard: (() => void) | undefined;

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
    // Do not reflow the whole app on user pinch-zoom.
    if (Math.abs(viewport!.scale - 1) > 0.01) {
      setScrollLock(false);
      return;
    }
    if (viewport!.height <= 0) return;
    const bounds = viewportBounds(
      win.innerHeight,
      viewport!.height,
      viewport!.offsetTop,
    );
    root.style.setProperty("--studio-viewport-height", `${bounds.height}px`);
    root.style.setProperty("--studio-viewport-top", `${bounds.top}px`);
    root.style.setProperty("--studio-viewport-bottom", `${bounds.bottom}px`);
    // Native WebViews and resizes-content can resize both viewports together.
    // Keep the pre-keyboard height while a text field is being edited.
    if (win.innerWidth !== width) {
      width = win.innerWidth;
      fullHeight = win.innerHeight;
      keyboardOpen = false;
    }
    const editing = doc.activeElement?.matches(
      'input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="button"]):not([type="submit"]), textarea, [contenteditable="true"]',
    );
    keyboardOpen = bounds.keyboardOpen || Boolean(
      win.matchMedia?.("(pointer: coarse)").matches &&
      (editing || keyboardOpen) &&
      fullHeight - bounds.height > KEYBOARD_INSET_THRESHOLD,
    );
    if (!keyboardOpen && (!editing || win.innerHeight > fullHeight)) {
      fullHeight = win.innerHeight;
    }
    root.toggleAttribute("data-studio-keyboard-open", keyboardOpen);
    setScrollLock(ios && keyboardOpen);

    scrollFocusedIntoContainer(doc.activeElement);
  }

  function schedule() {
    if (!frame) frame = win.requestAnimationFrame(sync);
  }

  sync();
  viewport.addEventListener("resize", schedule);
  viewport.addEventListener("scroll", schedule);
  win.addEventListener("resize", schedule);
  doc.addEventListener("focusin", schedule);
  doc.addEventListener("focusout", schedule);

  return () => {
    if (frame) win.cancelAnimationFrame(frame);
    setScrollLock(false);
    viewport.removeEventListener("resize", schedule);
    viewport.removeEventListener("scroll", schedule);
    win.removeEventListener("resize", schedule);
    doc.removeEventListener("focusin", schedule);
    doc.removeEventListener("focusout", schedule);
  };
}
