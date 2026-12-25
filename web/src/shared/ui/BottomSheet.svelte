<script lang="ts">
  import type { Snippet } from "svelte";
  import { Drawer } from "vaul-svelte";
  import ArrowLeft from "@lucide/svelte/icons/arrow-left";
  import X from "@lucide/svelte/icons/x";
  import { getChatPage } from "../wb-chat/chatPage";
  import { overlayStack } from "./overlayStack.svelte";

  const MOBILE_QUERY = "(max-width: 819px) and (pointer: coarse)";

  let {
    open = $bindable(false),
    polished = false,
    lowerActions = false,
    title = "",
    subtitle = "",
    onClose,
    children,
    footer,
  }: {
    open: boolean;
    polished?: boolean;
    lowerActions?: boolean;
    title: string;
    subtitle?: string;
    onClose?: () => void;
    children: Snippet;
    footer?: Snippet;
  } = $props();

  const titleId = `bs-title-${Math.random().toString(36).slice(2, 9)}`;
  const hasNativeBack = Boolean(getChatPage()?.BackButton?.show && getChatPage()?.BackButton?.onClick);

  let isMobile = $state(
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(MOBILE_QUERY).matches
      : false,
  );

  $effect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(MOBILE_QUERY);
    isMobile = mq.matches;
    const onChange = (ev: MediaQueryListEvent) => {
      isMobile = ev.matches;
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  });

  function close() {
    if (!open) return;
    open = false;
    onClose?.();
  }

  function handleOpenChange(next: boolean) {
    open = next;
    if (!next) onClose?.();
  }

  $effect(() => {
    if (!open) return;
    const removeOverlay = overlayStack.push(close);
    if (!isMobile) return removeOverlay;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      removeOverlay();
    };
  });
</script>

{#if isMobile}
  {#if open}
    <div
      class={["bs-page", polished && "polished-ui", lowerActions && "lower-actions"]}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <header class={["bs-page-head", hasNativeBack && "no-back"]}>
        {#if !hasNativeBack}
          <button type="button" class="bs-page-back" onclick={close} aria-label="Назад">
            <ArrowLeft size={20} strokeWidth={2} />
          </button>
        {/if}
        <div class="bs-head-text">
          <h2 id={titleId} class="bs-page-title">{title}</h2>
          {#if subtitle}
            <p class="bs-page-sub">{subtitle}</p>
          {/if}
        </div>
      </header>

      <div class="bs-body">
        {@render children()}
      </div>

      {#if footer}
        <div class="bs-footer">
          {@render footer()}
        </div>
      {/if}
    </div>
  {/if}
{:else}
  <Drawer.Root
    bind:open
    onOpenChange={handleOpenChange}
    shouldScaleBackground={false}
    direction="bottom"
    dismissible={true}
    handleOnly={false}
    closeThreshold={0.16}
    scrollLockTimeout={150}
    repositionInputs={false}
  >
    <Drawer.Portal>
      <Drawer.Overlay class={["bs-overlay", polished && "polished-overlay"]} />
      <Drawer.Content class={["bs-content", polished && "polished-ui", lowerActions && "lower-actions"]}>
        <div class="bs-handle-wrap">
          <Drawer.Handle class="bs-handle" />
        </div>

        <div class="bs-head">
          <div class="bs-head-text">
            <Drawer.Title class="bs-title">{title}</Drawer.Title>
            {#if subtitle}
              <Drawer.Description class="bs-sub">{subtitle}</Drawer.Description>
            {/if}
          </div>
          <Drawer.Close class="bs-close" aria-label="Закрыть">
            <X size={16} strokeWidth={2} />
          </Drawer.Close>
        </div>

        <div class="bs-body">
          {@render children()}
        </div>

        {#if footer}
          <div class="bs-footer">
            {@render footer()}
          </div>
        {/if}
      </Drawer.Content>
    </Drawer.Portal>
  </Drawer.Root>
{/if}

<style>
  .bs-page {
    /* The shell owns the visual viewport; a nested fixed layer can drift on iOS. */
    position: absolute;
    inset: 0;
    overflow: hidden;
    overscroll-behavior: none;
    z-index: 71;
    display: flex;
    flex-direction: column;
    background: var(--wb-surface);
    color: var(--wb-text);
    padding-top: var(--chat-safe-area-inset-top, 0px);
    padding-left: var(--chat-safe-area-inset-left, 0px);
    padding-right: var(--chat-safe-area-inset-right, 0px);
    padding-bottom: var(--studio-safe-bottom);
    animation: bs-page-in 160ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }

  @keyframes bs-page-in {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .bs-page-head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 52px;
    padding: 6px 14px 6px 6px;
    border-bottom: 1px solid var(--wb-sep);
    flex-shrink: 0;
    background: var(--wb-surface);
  }

  .bs-page-head.no-back {
    min-height: 48px;
    padding: 12px 16px;
  }

  .bs-page-back {
    border: 0;
    background: transparent;
    color: var(--wb-text);
    width: 40px;
    height: 40px;
    border-radius: 10px;
    display: grid;
    place-items: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color 0.14s ease;
  }

  .bs-page-back:active {
    background: color-mix(in srgb, var(--wb-text) 8%, transparent);
  }

  .bs-page-title {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    line-height: 1.28;
    color: var(--wb-text);
  }

  .bs-page-sub {
    margin: 0;
    font-size: 12.5px;
    color: var(--wb-polish-muted, var(--wb-muted));
    line-height: 1.32;
  }

  .bs-page :global(input),
  .bs-page :global(textarea) {
    user-select: text !important;
  }

  :global(.bs-overlay) {
    position: fixed;
    inset: 0;
    z-index: 70;
    background: rgba(10, 9, 16, 0.54);
    backdrop-filter: blur(2px);
  }

  :global(.bs-content) {
    position: fixed;
    left: 0;
    right: 0;
    bottom: var(--studio-viewport-bottom, 0px);
    z-index: 71;
    margin: 0 auto;
    width: 100%;
    max-width: 520px;
    max-height: min(86dvh, calc(var(--studio-viewport-height, 100dvh) - 12px));
    background: var(--wb-surface);
    color: var(--wb-text);
    border: 1px solid var(--wb-sep);
    border-bottom: 0;
    border-radius: 18px 18px 0 0;
    box-shadow: var(--wb-shadow-md);
    display: flex;
    flex-direction: column;
    outline: none;
    padding-bottom: var(--studio-safe-bottom);
  }

  :global(.bs-content input),
  :global(.bs-content textarea) {
    user-select: text !important;
  }

  .bs-handle-wrap {
    padding: 10px 0 8px;
    cursor: grab;
    touch-action: none;
    display: flex;
    justify-content: center;
    flex-shrink: 0;
  }

  :global(.bs-handle) {
    width: 36px !important;
    height: 4px !important;
    border-radius: 99px !important;
    background: color-mix(in srgb, var(--wb-muted) 42%, transparent) !important;
  }

  .bs-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    padding: 4px 16px 12px;
    border-bottom: 1px solid var(--wb-sep);
    flex-shrink: 0;
  }

  .bs-head-text {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  :global(.bs-title) {
    margin: 0;
    font-size: 15px;
    font-weight: 650;
    line-height: 1.3;
    color: var(--wb-text);
  }

  :global(.bs-sub) {
    margin: 0;
    font-size: 12px;
    color: var(--wb-muted);
    line-height: 1.35;
  }

  :global(.bs-close) {
    border: 0;
    background: color-mix(in srgb, var(--wb-text) 7%, transparent);
    color: var(--wb-muted);
    width: 28px;
    height: 28px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    cursor: pointer;
    flex-shrink: 0;
    transition:
      background 0.14s,
      color 0.14s;
  }

  :global(.bs-close:hover) {
    background: color-mix(in srgb, var(--wb-text) 12%, transparent);
    color: var(--wb-text);
  }

  .bs-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 14px 16px 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .bs-footer {
    padding: 10px 16px 14px;
    border-top: 1px solid var(--wb-sep);
    flex-shrink: 0;
    background: var(--wb-surface);
  }

  .bs-footer:empty,
  .bs-footer:not(:has(*)) {
    display: none;
  }

  .bs-page.polished-ui .bs-body {
    padding: 16px;
    gap: 12px;
  }

  .bs-page.polished-ui .bs-footer {
    padding: 12px 16px 14px;
  }

  .bs-page.lower-actions .bs-body {
    padding-bottom: 12px;
  }

  .bs-page.lower-actions .bs-body > :global(*) {
    flex-shrink: 0;
  }

  :global(.bs-content.polished-ui .bs-close) { width: 40px; height: 40px; background: transparent; border-radius: 8px; }
  @media (any-hover: hover) {
    :global(.bs-content.polished-ui .bs-close:hover) { background: transparent; color: var(--wb-text); }
  }
  :global(.bs-content.polished-ui .bs-title) { font-size: 16px; font-weight: 600; }
  :global(.bs-content.polished-ui .bs-sub) { font-size: 13px; color: var(--wb-polish-muted); }
  :global(.bs-content.polished-ui) .bs-head { padding: 4px 16px 12px; }
  :global(.bs-content.polished-ui) .bs-body { padding: 16px; gap: 12px; }
  :global(.bs-content.polished-ui) .bs-footer { padding: 12px 16px 16px; }
  :global(.bs-content.polished-ui) .bs-footer:empty, :global(.bs-content.polished-ui) .bs-footer:not(:has(*)) { display: none; }
  /* Keep the actions closer to the safe bottom edge on these three sheets. */
  :global(.bs-content.lower-actions) .bs-body { min-height: 0; padding-bottom: 8px; }
  :global(.bs-content.lower-actions) .bs-body > :global(*) { flex-shrink: 0; }
  :global(.bs-content.lower-actions) .bs-footer { padding-bottom: 8px; }
  :global(.bs-overlay.polished-overlay) { backdrop-filter: none; }
</style>
