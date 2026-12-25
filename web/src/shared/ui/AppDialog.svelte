<script lang="ts">
  import { tick } from "svelte";
  import type { DialogRequest } from "../../app/model/dialogStore.svelte";
  import { overlayStack } from "./overlayStack.svelte";

  let {
    dialog = null,
    native = false,
    onRespond,
  }: {
    dialog: DialogRequest | null;
    native?: boolean;
    onRespond: (ok: boolean) => void;
  } = $props();

  let element = $state<HTMLElement | null>(null);
  let restoreFocus: HTMLElement | null = null;

  function respond(ok: boolean) {
    if (!dialog) return;
    if (element?.tagName === "DIALOG") (element as HTMLDialogElement).close();
    onRespond(ok);
  }

  $effect.pre(() => {
    if (dialog) {
      if (!restoreFocus && document.activeElement instanceof HTMLElement) {
        restoreFocus = document.activeElement;
      }
    } else if (restoreFocus) {
      const previous = restoreFocus;
      restoreFocus = null;
      void tick().then(() => {
        if (!dialog && previous.isConnected && !previous.closest("[inert]")) {
          previous.focus({ preventScroll: true });
        }
      });
    }
  });

  $effect(() => {
    if (!dialog || !element) return;
    const panel = element;
    const removeOverlay = overlayStack.push(() => respond(false));
    // Keep native modality only above an existing desktop publication drawer.
    // Its focus trap otherwise pulls focus away from a separate HTML overlay.
    if (panel.tagName === "DIALOG") {
      const nativePanel = panel as HTMLDialogElement;
      if (!nativePanel.open) nativePanel.showModal();
      return removeOverlay;
    }
    const buttons = () => [...panel.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    buttons()[0]?.focus({ preventScroll: true });

    function onKeydown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        respond(false);
      } else if (event.key === "Tab") {
        event.preventDefault();
        event.stopImmediatePropagation();
        const items = buttons();
        if (!items.length) return;
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = index < 0
          ? (event.shiftKey ? items.length - 1 : 0)
          : (index + (event.shiftKey ? -1 : 1) + items.length) % items.length;
        items[next].focus({ preventScroll: true });
      }
    }

    window.addEventListener("keydown", onKeydown, true);
    return () => {
      window.removeEventListener("keydown", onKeydown, true);
      removeOverlay();
    };
  });
</script>

{#snippet content(request: DialogRequest)}
  <h2 id="ad-title" class="ad-title">{request.title}</h2>
  <p id="ad-desc" class="ad-desc">{request.description}</p>
  <div class="ad-actions">
    {#if request.kind === "confirm"}
      <button type="button" class="ad-btn ad-cancel" onclick={() => respond(false)}>
        {request.cancelLabel}
      </button>
    {/if}
    <button
      type="button"
      class={["ad-btn", request.destructive ? "ad-danger" : "ad-confirm"]}
      onclick={() => respond(true)}
    >
      {request.confirmLabel}
    </button>
  </div>
{/snippet}

{#if dialog}
  {#if native}
    <dialog
      bind:this={element}
      class="ad-content ad-native"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="ad-title"
      aria-describedby="ad-desc"
      oncancel={(event) => {
        event.preventDefault();
        respond(false);
      }}
    >
      {@render content(dialog)}
    </dialog>
  {:else}
    <div class="ad-overlay">
      <div
        bind:this={element}
        class="ad-content"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="ad-title"
        aria-describedby="ad-desc"
      >
        {@render content(dialog)}
      </div>
    </div>
  {/if}
{/if}

<style>
  .ad-overlay {
    position: fixed;
    top: var(--studio-viewport-top, 0px);
    left: 0;
    right: 0;
    height: var(--studio-viewport-height, 100dvh);
    z-index: 200;
    display: grid;
    place-items: center;
    padding: 16px;
    background: rgba(10, 9, 16, 0.56);
    pointer-events: auto;
    overscroll-behavior: contain;
  }

  .ad-content {
    max-height: 100%;
    overflow-y: auto;
    width: 100%;
    max-width: 340px;
    background: var(--wb-surface);
    color: var(--wb-text);
    border: 1px solid var(--wb-sep);
    border-radius: 16px;
    padding: 18px 18px 16px;
    box-shadow: var(--wb-shadow-md);
    outline: none;
    animation: adFade 0.14s ease-out;
  }

  .ad-native {
    pointer-events: auto;
    position: fixed;
    inset: 0;
    margin: auto;
    max-height: calc(100% - 32px);
    width: calc(100% - 32px);
  }

  .ad-native::backdrop {
    background: rgba(10, 9, 16, 0.56);
  }

  .ad-title {
    margin: 0 0 6px;
    font-size: 15.5px;
    font-weight: 650;
    line-height: 1.3;
  }

  .ad-desc {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.48;
    color: var(--wb-muted);
  }

  .ad-actions {
    margin-top: 16px;
    display: flex;
    gap: 8px;
  }

  .ad-btn {
    flex: 1;
    border-radius: 10px;
    padding: 9.5px 12px;
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
    transition: opacity 0.12s;
  }

  .ad-cancel {
    border: 1px solid var(--wb-sep);
    background: transparent;
    color: var(--wb-text);
  }

  .ad-confirm {
    border: 0;
    background: var(--wb-accent);
    color: var(--wb-accent-text);
  }

  .ad-danger {
    border: 0;
    background: var(--wb-danger);
    color: #ffffff;
  }

  @keyframes adFade {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

</style>
