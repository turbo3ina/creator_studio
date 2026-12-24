<script lang="ts">
  import { onMount, tick } from "svelte";
  import { Spring } from "svelte/motion";
  import {
    arrow,
    autoUpdate,
    computePosition,
    flip,
    offset,
    shift,
    type Placement,
    type ReferenceElement,
    type VirtualElement,
  } from "@floating-ui/dom";
  import Megaphone from "@lucide/svelte/icons/megaphone";
  import FileText from "@lucide/svelte/icons/file-text";
  import Sparkles from "@lucide/svelte/icons/sparkles";
  import Eye from "@lucide/svelte/icons/eye";
  import Calendar from "@lucide/svelte/icons/calendar";
  import Library from "@lucide/svelte/icons/library";
  import X from "@lucide/svelte/icons/x";
  import ChevronLeft from "@lucide/svelte/icons/chevron-left";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import Check from "@lucide/svelte/icons/check";
  import {
    onboardingSteps,
    tourSteps,
    type TourStep,
  } from "../../features/onboarding/state";
  import {
    TOUR_STEP_CONFIG,
    findVisibleTourTarget,
  } from "../../features/onboarding/tourSteps";
  import { safeCall } from "../../shared/wb-chat/chatPage";

  let {
    step,
    canCorrect,
    connectAsSheet = true,
    saving = false,
    onStepChange,
    onBackToConnect,
    onClose,
    onFinish,
  }: {
    step: TourStep;
    canCorrect: boolean;
    connectAsSheet?: boolean;
    saving?: boolean;
    onStepChange: (nextStep: TourStep) => void;
    onBackToConnect?: () => void;
    onClose: () => void;
    onFinish: () => void;
  } = $props();

  const ICONS: Record<TourStep, typeof FileText> = {
    connect: Megaphone,
    editor: FileText,
    assistant: Sparkles,
    preview: Eye,
    publish: Calendar,
    library: Library,
  };

  const steps = $derived(tourSteps(canCorrect, !connectAsSheet));
  const allSteps = $derived(onboardingSteps(canCorrect));
  const tourIdx = $derived(Math.max(0, steps.indexOf(step)));
  const displayIndex = $derived(connectAsSheet ? tourIdx + 1 : tourIdx);
  const displayTotal = $derived(allSteps.length);
  const isFirstTourStep = $derived(tourIdx === 0);
  const isLast = $derived(tourIdx === steps.length - 1);
  const canGoBack = $derived(!isFirstTourStep || (connectAsSheet && Boolean(onBackToConnect)));
  const config = $derived(TOUR_STEP_CONFIG[step]);
  const StepIcon = $derived(ICONS[step]);

  let bubbleEl = $state<HTMLDivElement | null>(null);
  let arrowEl = $state<HTMLDivElement | null>(null);

  let vw = $state(typeof window !== "undefined" ? window.innerWidth : 390);
  let vh = $state(typeof window !== "undefined" ? window.innerHeight : 844);

  let bubbleX = $state(0);
  let bubbleY = $state(0);
  let resolvedPlacement = $state<Placement>("bottom");
  let arrowX = $state<number | null>(null);
  let arrowY = $state<number | null>(null);
  let positioned = $state(false);
  let glideEnabled = $state(false);
  let hasSpotlight = $state(false);
  let isVirtualBottom = $state(false);

  const reducedMotion = () =>
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  const spot = new Spring(
    { x: 0, y: 0, width: 0, height: 0, rx: 12 },
    { stiffness: 0.24, damping: 0.84 },
  );

  const side = $derived(
    resolvedPlacement.split("-")[0] as "top" | "right" | "bottom" | "left",
  );
  const staticSide = $derived(
    (
      {
        top: "bottom",
        right: "left",
        bottom: "top",
        left: "right",
      } as const
    )[side],
  );

  function createVirtualBottomAnchor(): VirtualElement {
    return {
      getBoundingClientRect() {
        const w = Math.min(Math.max(window.innerWidth - 24, 160), 360);
        const left = (window.innerWidth - w) / 2;
        const bottom = window.innerHeight;
        return {
          x: left,
          y: bottom - 2,
          top: bottom - 2,
          left,
          right: left + w,
          bottom,
          width: w,
          height: 2,
        };
      },
    };
  }

  function createCenteredFallbackAnchor(): VirtualElement {
    return {
      getBoundingClientRect() {
        const cx = window.innerWidth / 2;
        const cy = window.innerHeight / 2;
        return {
          x: cx,
          y: cy,
          top: cy,
          left: cx,
          right: cx,
          bottom: cy,
          width: 0,
          height: 0,
        };
      },
    };
  }

  async function updatePosition(
    reference: ReferenceElement,
    targetEl: HTMLElement | null,
    cfg: typeof config,
    instant: boolean,
  ) {
    if (!bubbleEl) return;

    vw = window.innerWidth;
    vh = window.innerHeight;

    if (targetEl) {
      const rect = targetEl.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const pad = cfg.padding;
        const clampedX = Math.max(4, rect.left - pad);
        const clampedY = Math.max(4, rect.top - pad);
        const clampedW = Math.min(vw - clampedX - 4, rect.width + pad * 2);
        const clampedH = Math.min(vh - clampedY - 4, rect.height + pad * 2);
        const wasHidden = !hasSpotlight;
        hasSpotlight = true;
        isVirtualBottom = false;
        void spot.set(
          {
            x: clampedX,
            y: clampedY,
            width: Math.max(0, clampedW),
            height: Math.max(0, clampedH),
            rx: cfg.radius,
          },
          { instant: instant || wasHidden || reducedMotion() },
        );
      } else {
        hasSpotlight = false;
      }
    } else {
      hasSpotlight = false;
      isVirtualBottom = Boolean(cfg.virtualBottomFallback);
    }

    const { x, y, placement, middlewareData } = await computePosition(
      reference,
      bubbleEl,
      {
        strategy: "fixed",
        placement: cfg.placement,
        middleware: [
          offset(targetEl ? 14 : 18),
          flip({
            padding: 12,
            fallbackAxisSideDirection: "start",
          }),
          shift({ padding: 12 }),
          ...(arrowEl ? [arrow({ element: arrowEl, padding: 16 })] : []),
        ],
      },
    );

    bubbleX = Math.round(x);
    bubbleY = Math.round(y);
    resolvedPlacement = placement;
    arrowX =
      middlewareData.arrow?.x != null
        ? Math.round(middlewareData.arrow.x)
        : null;
    arrowY =
      middlewareData.arrow?.y != null
        ? Math.round(middlewareData.arrow.y)
        : null;

    if (!positioned) {
      positioned = true;
      requestAnimationFrame(() => {
        glideEnabled = true;
      });
    }
  }

  $effect(() => {
    const currentStep = step;
    const cfg = TOUR_STEP_CONFIG[currentStep];
    if (!bubbleEl) return;

    let cancelled = false;
    let cleanupAutoUpdate: (() => void) | null = null;
    let currentTarget: HTMLElement | null = null;

    const bind = (instant: boolean) => {
      if (cancelled || !bubbleEl) return;
      cleanupAutoUpdate?.();
      cleanupAutoUpdate = null;

      currentTarget = findVisibleTourTarget(cfg.selectors);
      if (currentTarget) {
        currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
      const reference: ReferenceElement =
        currentTarget ??
        (cfg.virtualBottomFallback
          ? createVirtualBottomAnchor()
          : createCenteredFallbackAnchor());

      const run = () => {
        if (cancelled) return;
        // Re-check visibility if layout crossed a responsive breakpoint (e.g. 820px split view)
        const latest = findVisibleTourTarget(cfg.selectors);
        if (latest !== currentTarget) {
          bind(false);
          return;
        }
        void updatePosition(reference, currentTarget, cfg, false);
      };

      void updatePosition(reference, currentTarget, cfg, instant);

      if (currentTarget) {
        cleanupAutoUpdate = autoUpdate(currentTarget, bubbleEl, run, {
          ancestorScroll: true,
          ancestorResize: true,
          elementResize: true,
          layoutShift: true,
        });
      } else {
        const onViewport = () => run();
        window.addEventListener("resize", onViewport);
        window.addEventListener("scroll", onViewport, true);
        cleanupAutoUpdate = () => {
          window.removeEventListener("resize", onViewport);
          window.removeEventListener("scroll", onViewport, true);
        };
      }
    };

    void tick().then(() => bind(!positioned));

    return () => {
      cancelled = true;
      cleanupAutoUpdate?.();
    };
  });

  onMount(() => {
    bubbleEl?.focus({ preventScroll: true });
    const onResize = () => {
      vw = window.innerWidth;
      vh = window.innerHeight;
    };
    window.addEventListener("resize", onResize);
    window.visualViewport?.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.visualViewport?.removeEventListener("resize", onResize);
    };
  });

  function goPrev() {
    if (saving) return;
    if (tourIdx > 0) {
      safeCall((cp) => cp.HapticFeedback.selectionChanged());
      onStepChange(steps[tourIdx - 1]);
    } else if (connectAsSheet && onBackToConnect) {
      safeCall((cp) => cp.HapticFeedback.selectionChanged());
      onBackToConnect();
    }
  }

  function goNext() {
    if (saving) return;
    if (isLast) {
      safeCall((cp) => cp.HapticFeedback.notificationOccurred("success"));
      onFinish();
    } else {
      safeCall((cp) => cp.HapticFeedback.selectionChanged());
      onStepChange(steps[tourIdx + 1]);
    }
  }

  function handleKeydown(ev: KeyboardEvent) {
    if (ev.key === "Escape") {
      ev.preventDefault();
      onClose();
    } else if (ev.key === "ArrowRight") {
      ev.preventDefault();
      goNext();
    } else if (ev.key === "ArrowLeft" && canGoBack) {
      ev.preventDefault();
      goPrev();
    }
  }

  const arrowStyle = $derived.by(() => {
    const parts: string[] = [];
    if (arrowX != null) parts.push(`left:${arrowX}px`);
    if (arrowY != null) parts.push(`top:${arrowY}px`);
    parts.push(`${staticSide}:-6px`);
    return parts.join(";");
  });
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="tour-root polished-ui" aria-live="polite">
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="tour-backdrop" onclick={onClose}>
    <svg
      class="spotlight-svg"
      width={vw}
      height={vh}
      viewBox={`0 0 ${vw} ${vh}`}
      aria-hidden="true"
    >
      <defs>
        <mask id="wb-tour-spotlight-mask">
          <rect x="0" y="0" width={vw} height={vh} fill="white" />
          {#if hasSpotlight}
            <rect
              x={spot.current.x}
              y={spot.current.y}
              width={spot.current.width}
              height={spot.current.height}
              rx={spot.current.rx}
              ry={spot.current.rx}
              fill="black"
            />
          {/if}
        </mask>
      </defs>

      <rect
        x="0"
        y="0"
        width={vw}
        height={vh}
        class="scrim"
        mask="url(#wb-tour-spotlight-mask)"
      />

      {#if hasSpotlight}
        <rect
          x={spot.current.x}
          y={spot.current.y}
          width={spot.current.width}
          height={spot.current.height}
          rx={spot.current.rx}
          ry={spot.current.rx}
          class="spotlight-pulse"
        />
        <rect
          x={spot.current.x}
          y={spot.current.y}
          width={spot.current.width}
          height={spot.current.height}
          rx={spot.current.rx}
          ry={spot.current.rx}
          class="spotlight-ring"
        />
      {/if}
    </svg>

    {#if isVirtualBottom}
      <div class="virtual-bottom-glow" aria-hidden="true"></div>
    {/if}
  </div>

  <div
    bind:this={bubbleEl}
    class={[
      "tour-bubble",
      positioned && "visible",
      glideEnabled && "glide",
    ]}
    role="dialog"
    aria-modal="true"
    aria-labelledby="wb-tour-title"
    aria-describedby="wb-tour-desc"
    tabindex="-1"
    style={`transform: translate3d(${bubbleX}px, ${bubbleY}px, 0);`}
  >
    <div
      bind:this={arrowEl}
      class={["tour-arrow", `arrow-${staticSide}`]}
      style={arrowStyle}
      aria-hidden="true"
    ></div>

    <div class="bubble-inner">
      <div class="bubble-head">
        <div class="head-left">
          <span class="step-badge" aria-hidden="true">
            <StepIcon size={15} strokeWidth={2} />
          </span>
          <span class="step-counter">
            Шаг {displayIndex + 1} из {displayTotal}
          </span>
        </div>
        <button
          type="button"
          class="close-btn"
          aria-label="Закрыть подсказки"
          disabled={saving}
          onclick={onClose}
        >
          <X size={16} strokeWidth={2} />
        </button>
      </div>

      {#key step}
        <div class="bubble-body">
          <h3 id="wb-tour-title">{config.title}</h3>
          <p id="wb-tour-desc">{config.text}</p>
        </div>
      {/key}

      <div class="bubble-foot">
        <div class="dots" aria-hidden="true">
          {#each Array(displayTotal) as _, i}
            <span
              class={[
                "dot",
                i < displayIndex && "done",
                i === displayIndex && "active",
              ]}
            ></span>
          {/each}
        </div>

        <div class="actions">
          {#if canGoBack}
            <button
              type="button"
              class="btn-back"
              disabled={saving}
              onclick={goPrev}
              aria-label="Предыдущий шаг"
            >
              <ChevronLeft size={15} strokeWidth={2.1} />
              <span>Назад</span>
            </button>
          {/if}
          <button
            type="button"
            class="btn-next"
            disabled={saving}
            onclick={goNext}
          >
            {#if saving}
              <span>Сохраняем…</span>
            {:else if isLast}
              <Check size={15} strokeWidth={2.3} />
              <span>Готово</span>
            {:else}
              <span>Далее</span>
              <ChevronRight size={15} strokeWidth={2.1} />
            {/if}
          </button>
        </div>
      </div>
    </div>
  </div>
</div>

<style>
  .tour-root {
    position: fixed;
    inset: 0;
    z-index: 70;
    pointer-events: none;
  }

  .tour-backdrop {
    position: fixed;
    inset: 0;
    pointer-events: auto;
    animation: tour-fade-in 180ms ease-out both;
  }

  .spotlight-svg {
    display: block;
    width: 100%;
    height: 100%;
  }

  .scrim {
    fill: rgba(18, 12, 32, 0.56);
  }

  @media (prefers-color-scheme: dark) {
    .scrim {
      fill: rgba(6, 4, 14, 0.68);
    }
  }

  .spotlight-ring {
    fill: none;
    stroke: var(--wb-accent);
    stroke-width: 2;
  }

  .spotlight-pulse {
    fill: none;
    stroke: var(--wb-accent);
    stroke-width: 6;
    opacity: 0.24;
    animation: wb-pulse 1.9s ease-in-out infinite;
  }

  .virtual-bottom-glow {
    position: fixed;
    left: 50%;
    bottom: 0;
    transform: translateX(-50%);
    width: min(calc(100vw - 28px), 340px);
    height: 4px;
    border-radius: 99px 99px 0 0;
    background: var(--wb-accent);
    box-shadow: 0 -2px 16px color-mix(in srgb, var(--wb-accent) 65%, transparent);
    pointer-events: none;
  }

  .tour-bubble {
    position: fixed;
    top: 0;
    left: 0;
    width: min(316px, calc(100vw - 24px));
    z-index: 72;
    pointer-events: auto;
    opacity: 0;
    outline: none;
    will-change: transform, opacity;
  }

  .tour-bubble.visible {
    opacity: 1;
    transition: opacity 180ms ease-out;
  }

  .tour-bubble.visible.glide {
    transition:
      transform 280ms cubic-bezier(0.22, 1, 0.36, 1),
      opacity 180ms ease-out;
  }

  .bubble-inner {
    position: relative;
    background: var(--wb-surface);
    color: var(--wb-text);
    border: 1px solid color-mix(in srgb, var(--wb-accent) 28%, var(--wb-sep));
    border-radius: 16px;
    padding: 13px 14px 12px;
    box-shadow:
      0 18px 42px rgba(20, 12, 42, 0.26),
      0 3px 10px color-mix(in srgb, var(--wb-accent) 14%, transparent);
    display: flex;
    flex-direction: column;
    gap: 9px;
  }

  @media (prefers-color-scheme: dark) {
    .bubble-inner {
      box-shadow:
        0 20px 48px rgba(0, 0, 0, 0.54),
        0 2px 12px color-mix(in srgb, var(--wb-accent) 18%, transparent);
    }
  }

  .tour-arrow {
    position: absolute;
    width: 12px;
    height: 12px;
    background: var(--wb-surface);
    transform: rotate(45deg);
    z-index: 1;
    pointer-events: none;
  }

  .arrow-top {
    border-top: 1px solid color-mix(in srgb, var(--wb-accent) 28%, var(--wb-sep));
    border-left: 1px solid color-mix(in srgb, var(--wb-accent) 28%, var(--wb-sep));
    border-radius: 2px 0 0 0;
  }

  .arrow-bottom {
    border-right: 1px solid color-mix(in srgb, var(--wb-accent) 28%, var(--wb-sep));
    border-bottom: 1px solid color-mix(in srgb, var(--wb-accent) 28%, var(--wb-sep));
    border-radius: 0 0 2px 0;
  }

  .arrow-left {
    border-left: 1px solid color-mix(in srgb, var(--wb-accent) 28%, var(--wb-sep));
    border-bottom: 1px solid color-mix(in srgb, var(--wb-accent) 28%, var(--wb-sep));
    border-radius: 0 0 0 2px;
  }

  .arrow-right {
    border-top: 1px solid color-mix(in srgb, var(--wb-accent) 28%, var(--wb-sep));
    border-right: 1px solid color-mix(in srgb, var(--wb-accent) 28%, var(--wb-sep));
    border-radius: 0 2px 0 0;
  }

  .bubble-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .head-left {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .step-badge {
    width: 28px;
    height: 28px;
    border-radius: 9px;
    background: color-mix(in srgb, var(--wb-accent) 14%, var(--wb-surface));
    color: var(--wb-accent);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .step-counter {
    font-size: 12px;
    font-weight: 600;
    color: var(--wb-accent);
    letter-spacing: 0.01em;
  }

  .close-btn {
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--wb-muted);
    display: grid;
    place-items: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color 140ms ease, color 140ms ease;
  }

  .close-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--wb-text) 8%, transparent);
    color: var(--wb-text);
  }

  .bubble-body {
    display: flex;
    flex-direction: column;
    gap: 4px;
    animation: step-enter 200ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  h3 {
    margin: 0;
    font-size: 15.5px;
    line-height: 1.28;
    font-weight: 650;
    color: var(--wb-text);
  }

  p {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.48;
    color: var(--wb-polish-muted, var(--wb-muted));
  }

  .bubble-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding-top: 4px;
  }

  .dots {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .dot {
    width: 6px;
    height: 6px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--wb-text) 16%, transparent);
    transition: width 220ms cubic-bezier(0.22, 1, 0.36, 1), background-color 180ms ease;
  }

  .dot.done {
    background: color-mix(in srgb, var(--wb-accent) 46%, transparent);
  }

  .dot.active {
    width: 18px;
    background: var(--wb-accent);
  }

  .actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .btn-back,
  .btn-next {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-height: 34px;
    padding: 0 11px;
    border-radius: 10px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color 140ms ease,
      color 140ms ease,
      transform 100ms ease,
      opacity 140ms ease;
  }

  .btn-back {
    border: 1px solid var(--wb-sep);
    background: var(--wb-surface);
    color: var(--wb-text);
    padding: 0 10px 0 7px;
  }

  .btn-back:hover:not(:disabled) {
    background: color-mix(in srgb, var(--wb-text) 6%, var(--wb-surface));
  }

  .btn-next {
    border: 0;
    background: var(--wb-accent);
    color: var(--wb-polish-accent-text, var(--wb-accent-text));
    padding: 0 12px;
  }

  .btn-next:hover:not(:disabled) {
    filter: brightness(1.06);
  }

  .btn-back:active:not(:disabled),
  .btn-next:active:not(:disabled) {
    transform: scale(0.97);
  }

  button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  @keyframes tour-fade-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  @keyframes step-enter {
    from {
      opacity: 0;
      transform: translateY(4px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes wb-pulse {
    0%,
    100% {
      opacity: 0.16;
    }
    50% {
      opacity: 0.34;
    }
  }
</style>
