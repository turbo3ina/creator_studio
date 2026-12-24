// iOS WebKit can shrink or pan the visual viewport without changing 100dvh.
export function usesIOSViewport(win: Window = window): boolean {
  const { userAgent, platform, maxTouchPoints } = win.navigator;
  return Boolean(win.visualViewport &&
    (/iPhone|iPad|iPod/i.test(userAgent + platform) ||
      (/Mac/i.test(platform) && maxTouchPoints > 1)));
}

export function viewportBounds(layoutHeight: number, height: number, offsetTop: number) {
  const visible = Math.min(layoutHeight, Math.max(0, height));
  const top = Math.max(0, Math.min(offsetTop, layoutHeight - visible));
  return { height: visible, top, bottom: layoutHeight - visible - top };
}

export function installIOSViewport(): void {
  if (!usesIOSViewport()) return;
  const viewport = window.visualViewport!;
  const root = document.documentElement;
  let frame = 0;

  function sync() {
    frame = 0;
    // Do not reflow the whole app on user pinch-zoom.
    if (Math.abs(viewport.scale - 1) > 0.01 || viewport.height <= 0) return;
    const bounds = viewportBounds(window.innerHeight, viewport.height, viewport.offsetTop);
    root.style.setProperty("--studio-viewport-height", `${bounds.height}px`);
    root.style.setProperty("--studio-viewport-top", `${bounds.top}px`);
    root.style.setProperty("--studio-viewport-bottom", `${bounds.bottom}px`);
    root.dataset.studioIosViewport = "";

    // The sheet, not the page, should scroll to keep its focused input visible.
    const focused = document.activeElement;
    const body = focused?.closest<HTMLElement>(".bs-body");
    if (focused instanceof HTMLElement && body) {
      const field = focused.getBoundingClientRect();
      const area = body.getBoundingClientRect();
      if (field.bottom > area.bottom) body.scrollTop += field.bottom - area.bottom;
      else if (field.top < area.top) body.scrollTop += field.top - area.top;
    }
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(sync);
  }

  sync();
  viewport.addEventListener("resize", schedule);
  viewport.addEventListener("scroll", schedule);
  window.addEventListener("resize", schedule);
  document.addEventListener("focusin", schedule);
}
