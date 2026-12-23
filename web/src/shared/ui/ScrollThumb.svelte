<script lang="ts">
  let { target, content, label = "Прокрутка текста", controls = "editor-content", outside = false }: {
    target: HTMLElement | null;
    content: HTMLElement | null;
    label?: string;
    controls?: string;
    outside?: boolean;
  } = $props();

  let top = $state(0);
  let height = $state(0);
  let maxScroll = $state(0);
  let scrollTop = $state(0);
  let viewport = 0;
  let drag: { pointerId: number; y: number; scroll: number } | null = null;
  let dragging = $state(false);

  function measure() {
    const page = target;
    if (!page) return;
    viewport = page.clientHeight;
    const range = viewport > 0 ? Math.max(0, page.scrollHeight - viewport) : 0;
    const position = Math.max(0, Math.min(page.scrollTop, range));
    const thumbHeight = range ? Math.min(viewport, Math.max(28, viewport * viewport / page.scrollHeight)) : 0;
    maxScroll = range;
    scrollTop = position;
    height = thumbHeight;
    top = range ? position / range * (viewport - thumbHeight) : 0;
  }

  function scrollTo(value: number) {
    if (target) target.scrollTop = value;
  }

  function startDrag(event: PointerEvent) {
    if (event.button !== 0 || !maxScroll) return;
    event.preventDefault();
    const element = event.currentTarget as HTMLElement;
    element.setPointerCapture(event.pointerId);
    drag = { pointerId: event.pointerId, y: event.clientY, scroll: scrollTop };
    dragging = true;
  }

  function moveDrag(event: PointerEvent) {
    if (!drag || drag.pointerId !== event.pointerId || viewport <= height) return;
    scrollTo(drag.scroll + (event.clientY - drag.y) * maxScroll / (viewport - height));
  }

  function endDrag() {
    drag = null;
    dragging = false;
  }

  function onKey(event: KeyboardEvent) {
    let next: number;
    switch (event.key) {
      case "ArrowUp": next = scrollTop - 40; break;
      case "ArrowDown": next = scrollTop + 40; break;
      case "PageUp": next = scrollTop - viewport; break;
      case "PageDown": next = scrollTop + viewport; break;
      case "Home": next = 0; break;
      case "End": next = maxScroll; break;
      default: return;
    }
    event.preventDefault();
    scrollTo(next);
  }

  $effect(() => {
    if (!target) return;
    const area = target;
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    if (content) observer.observe(content);
    area.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      area.removeEventListener("scroll", measure);
    };
  });
</script>

{#if maxScroll > 0}
  <div
    class={["scroll-thumb", outside && "outside", dragging && "dragging"]}
    role="scrollbar"
    aria-label={label}
    aria-controls={controls}
    aria-orientation="vertical"
    aria-valuemin={0}
    aria-valuemax={Math.round(maxScroll)}
    aria-valuenow={Math.round(scrollTop)}
    tabindex="0"
    style:top={top + "px"}
    style:height={height + "px"}
    onpointerdown={startDrag}
    onpointermove={moveDrag}
    onpointerup={endDrag}
    onpointercancel={endDrag}
    onlostpointercapture={endDrag}
    onkeydown={onKey}
  ></div>
{/if}

<style>
  .scroll-thumb {
    position: absolute;
    right: 0;
    width: 12px;
    z-index: 2;
    touch-action: none;
    cursor: ns-resize;
  }
  /* Use the existing page padding as a rail for the external scrollbar. */
  .scroll-thumb.outside { right: -10px; }
  .scroll-thumb::before {
    content: "";
    position: absolute;
    inset: 0 2px 0 auto;
    width: 4px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--wb-text) 24%, transparent);
    transition: background 0.15s;
    pointer-events: none;
  }
  .scroll-thumb:hover::before,
  .scroll-thumb.dragging::before,
  .scroll-thumb:focus-visible::before {
    background: color-mix(in srgb, var(--wb-text) 52%, transparent);
  }
  .scroll-thumb:focus-visible {
    outline: 1px solid var(--wb-accent);
    border-radius: 6px;
  }
</style>
