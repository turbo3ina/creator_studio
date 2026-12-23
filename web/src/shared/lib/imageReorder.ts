import type { AttachedImage } from "../types/studio";

export function moveAttachedImage(images: AttachedImage[], sourceId: string, targetId: string) {
  const from = images.findIndex((image) => image.id === sourceId);
  const to = images.findIndex((image) => image.id === targetId);
  if (from < 0 || to < 0 || from === to) return images;
  const result = [...images];
  const [image] = result.splice(from, 1);
  result.splice(to, 0, image);
  return result;
}

type MoveImage = (sourceId: string, targetId: string) => void;
type Point = { clientX: number; clientY: number };

// The same gesture works for the editor's strip and the preview grid.
export function reorderImages(root: HTMLElement, move: MoveImage) {
  let source: HTMLElement | null = null;
  let target: HTMLElement | null = null;
  let ghost: HTMLImageElement | null = null;
  let start: Point;
  let point: Point;
  let pointerId: number | null = null;
  let touchId: number | null = null;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  let suppressClick = false;

  function tile(element: EventTarget | null) {
    if (!(element instanceof Element)) return null;
    const item = element.closest<HTMLElement>("[data-image-id]");
    return item && root.contains(item) ? item : null;
  }

  function candidate(element: EventTarget | null) {
    if (element instanceof Element && element.closest("button, a")) return null;
    if (root.querySelectorAll("[data-image-id]").length < 2) return null;
    return tile(element);
  }

  function distance(p: Point) {
    return Math.hypot(p.clientX - start.clientX, p.clientY - start.clientY);
  }

  function highlight(item: HTMLElement | null) {
    target?.classList.remove("reorder-target");
    target = item;
    if (target !== source) target?.classList.add("reorder-target");
  }

  function update(p: Point) {
    point = { clientX: p.clientX, clientY: p.clientY };
    if (!ghost) return;
    ghost.style.left = point.clientX + "px";
    ghost.style.top = point.clientY + "px";
    highlight(tile(document.elementFromPoint(point.clientX, point.clientY)));
  }

  function autoScroll() {
    if (!ghost) return;
    const rect = root.getBoundingClientRect();
    const { clientX, clientY } = point;
    const edge = 28;
    if (clientY >= rect.top - edge && clientY <= rect.bottom + edge) {
      if (clientX >= rect.left - edge && clientX < rect.left + edge) root.scrollLeft -= 7;
      if (clientX <= rect.right + edge && clientX > rect.right - edge) root.scrollLeft += 7;
    }
    if (clientY < edge) window.scrollBy(0, -7);
    if (clientY > window.innerHeight - edge) window.scrollBy(0, 7);
    update(point);
    frame = requestAnimationFrame(autoScroll);
  }

  function begin() {
    if (!source || ghost) return;
    const photo = source.querySelector("img");
    if (!photo) return;
    ghost = document.createElement("img");
    ghost.src = photo.currentSrc || photo.src;
    ghost.alt = "";
    ghost.draggable = false;
    ghost.setAttribute("aria-hidden", "true");
    ghost.className = "photo-reorder-ghost";
    const rect = source.getBoundingClientRect();
    ghost.style.width = Math.min(rect.width, 100) + "px";
    ghost.style.height = Math.min(rect.height, 100) + "px";
    if (getComputedStyle(photo).filter !== "none") ghost.style.filter = getComputedStyle(photo).filter;
    document.body.append(ghost);
    source.classList.add("reorder-source");
    root.classList.add("reorder-active");
    suppressClick = true;
    update(point);
    frame = requestAnimationFrame(autoScroll);
  }

  function finish(commit: boolean) {
    clearTimeout(holdTimer);
    cancelAnimationFrame(frame);
    const from = source?.dataset.imageId;
    const to = target?.dataset.imageId;
    const dragged = Boolean(ghost);
    ghost?.remove();
    ghost = null;
    source?.classList.remove("reorder-source");
    highlight(null);
    root.classList.remove("reorder-active");
    source = null;
    pointerId = null;
    touchId = null;
    if (commit && dragged && from && to && from !== to) move(from, to);
  }

  function pointerDown(event: PointerEvent) {
    if (event.pointerType === "touch" || event.button !== 0 || source) return;
    suppressClick = false;
    source = candidate(event.target);
    if (!source) return;
    pointerId = event.pointerId;
    start = point = { clientX: event.clientX, clientY: event.clientY };
  }

  function pointerMove(event: PointerEvent) {
    if (event.pointerId !== pointerId || !source) return;
    if (!ghost && distance(event) >= 5) begin();
    if (ghost) {
      event.preventDefault();
      update(event);
    }
  }

  function pointerUp(event: PointerEvent) {
    if (event.pointerId !== pointerId) return;
    update(event);
    finish(true);
  }

  function pointerCancel(event: PointerEvent) {
    if (event.pointerId === pointerId) finish(false);
  }

  function touchStart(event: TouchEvent) {
    if (event.touches.length !== 1) {
      finish(false);
      return;
    }
    if (source) return;
    suppressClick = false;
    source = candidate(event.target);
    if (!source) return;
    const touch = event.changedTouches[0];
    touchId = touch.identifier;
    start = point = { clientX: touch.clientX, clientY: touch.clientY };
    holdTimer = setTimeout(begin, 240);
  }

  function touchMove(event: TouchEvent) {
    const touch = Array.from(event.changedTouches).find((t) => t.identifier === touchId);
    if (!touch || !source) return;
    if (!ghost && distance(touch) > 8) {
      finish(false);
      return;
    }
    if (ghost) {
      event.preventDefault();
      update(touch);
    }
  }

  function touchEnd(event: TouchEvent) {
    const touch = Array.from(event.changedTouches).find((t) => t.identifier === touchId);
    if (!touch) return;
    if (ghost) event.preventDefault();
    update(touch);
    finish(true);
  }

  function stopNativeDrag(event: DragEvent) {
    if (tile(event.target)) event.preventDefault();
  }

  function contextMenu(event: MouseEvent) {
    if (candidate(event.target)) event.preventDefault();
  }

  function click(event: MouseEvent) {
    if (!suppressClick) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function keyboard(event: KeyboardEvent) {
    if (event.key === "Escape" && source) {
      finish(false);
      return;
    }
    const item = tile(event.target);
    if (!item || event.target !== item) return;
    const delta = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1
      : event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : 0;
    if (!delta) return;
    const items = [...root.querySelectorAll<HTMLElement>("[data-image-id]")];
    const next = items[items.indexOf(item) + delta];
    if (!next) return;
    event.preventDefault();
    move(item.dataset.imageId!, next.dataset.imageId!);
  }

  function cancel() { finish(false); }

  root.addEventListener("pointerdown", pointerDown);
  window.addEventListener("pointermove", pointerMove);
  window.addEventListener("pointerup", pointerUp);
  window.addEventListener("pointercancel", pointerCancel);
  root.addEventListener("touchstart", touchStart, { passive: true });
  root.addEventListener("touchmove", touchMove, { passive: false });
  root.addEventListener("touchend", touchEnd, { passive: false });
  root.addEventListener("touchcancel", cancel);
  root.addEventListener("dragstart", stopNativeDrag);
  root.addEventListener("contextmenu", contextMenu);
  root.addEventListener("click", click, true);
  root.addEventListener("keydown", keyboard);
  window.addEventListener("blur", cancel);

  return () => {
    finish(false);
    root.removeEventListener("pointerdown", pointerDown);
    window.removeEventListener("pointermove", pointerMove);
    window.removeEventListener("pointerup", pointerUp);
    window.removeEventListener("pointercancel", pointerCancel);
    root.removeEventListener("touchstart", touchStart);
    root.removeEventListener("touchmove", touchMove);
    root.removeEventListener("touchend", touchEnd);
    root.removeEventListener("touchcancel", cancel);
    root.removeEventListener("dragstart", stopNativeDrag);
    root.removeEventListener("contextmenu", contextMenu);
    root.removeEventListener("click", click, true);
    root.removeEventListener("keydown", keyboard);
    window.removeEventListener("blur", cancel);
  };
}
