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

export function installViewport(win: Window = window): () => void {
  const viewport = win.visualViewport;
  if (!viewport) return () => {};
  const doc = win.document;
  const root = doc.documentElement;
  let frame = 0;
  let fullHeight = win.innerHeight;
  let width = win.innerWidth;
  let keyboardOpen = false;

  function sync() {
    frame = 0;
    // Do not reflow the whole app on user pinch-zoom.
    if (Math.abs(viewport!.scale - 1) > 0.01 || viewport!.height <= 0) return;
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
    viewport.removeEventListener("resize", schedule);
    viewport.removeEventListener("scroll", schedule);
    win.removeEventListener("resize", schedule);
    doc.removeEventListener("focusin", schedule);
    doc.removeEventListener("focusout", schedule);
  };
}
