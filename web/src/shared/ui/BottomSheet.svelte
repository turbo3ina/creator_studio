<script lang="ts">
  import type { Snippet } from "svelte";
  import { Drawer } from "vaul-svelte";
  import X from "@lucide/svelte/icons/x";
  import { usesIOSViewport } from "../wb-chat/iosViewport";

  const iosViewport = usesIOSViewport();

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

  function handleOpenChange(next: boolean) {
    open = next;
    if (!next) onClose?.();
  }
</script>

<Drawer.Root
  bind:open
  onOpenChange={handleOpenChange}
  shouldScaleBackground={false}
  direction="bottom"
  dismissible={true}
  handleOnly={false}
  closeThreshold={0.16}
  scrollLockTimeout={150}
  repositionInputs={!iosViewport}
  noBodyStyles={iosViewport}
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

<style>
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
    bottom: 0;
    z-index: 71;
    margin: 0 auto;
    width: 100%;
    max-width: 520px;
    max-height: 86dvh;
    background: var(--wb-surface);
    color: var(--wb-text);
    border: 1px solid var(--wb-sep);
    border-bottom: 0;
    border-radius: 18px 18px 0 0;
    box-shadow: var(--wb-shadow-md);
    display: flex;
    flex-direction: column;
    outline: none;
    padding-bottom: var(--chat-safe-area-inset-bottom, 0px);
  }

  :global(html[data-studio-ios-viewport] .bs-content) {
    bottom: var(--studio-viewport-bottom, 0px);
    max-height: min(86dvh, calc(var(--studio-viewport-height, 100dvh) - 12px));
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
