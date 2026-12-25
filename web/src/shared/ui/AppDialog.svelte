<script lang="ts">
  import type { DialogRequest } from "../../app/model/dialogStore.svelte";
  import { overlayStack } from "./overlayStack.svelte";

  let {
    dialog = null,
    onRespond,
  }: {
    dialog: DialogRequest | null;
    onRespond: (ok: boolean) => void;
  } = $props();

  let element = $state<HTMLDialogElement | null>(null);

  function respond(ok: boolean) {
    if (!dialog) return;
    // Release native modality before a confirmed action changes the list.
    element?.close();
    onRespond(ok);
  }

  $effect(() => {
    if (!dialog || !element) return;
    // The browser manages modality without a global body pointer-events lock.
    if (!element.open) element.showModal();
    return overlayStack.push(() => respond(false));
  });
</script>

{#if dialog}
  <dialog
    bind:this={element}
    class="ad-content"
    role="alertdialog"
    aria-modal="true"
    aria-labelledby="ad-title"
    aria-describedby="ad-desc"
    oncancel={(event) => {
      event.preventDefault();
      respond(false);
    }}
  >
    <h2 id="ad-title" class="ad-title">{dialog.title}</h2>
    <p id="ad-desc" class="ad-desc">{dialog.description}</p>
    <div class="ad-actions">
      {#if dialog.kind === "confirm"}
        <button type="button" class="ad-btn ad-cancel" onclick={() => respond(false)}>
          {dialog.cancelLabel}
        </button>
      {/if}
      <button
        type="button"
        class={["ad-btn", dialog.destructive ? "ad-danger" : "ad-confirm"]}
        onclick={() => respond(true)}
      >
        {dialog.confirmLabel}
      </button>
    </div>
  </dialog>
{/if}

<style>
  .ad-content::backdrop {
    background: rgba(10, 9, 16, 0.56);
  }

  .ad-content {
    position: fixed;
    inset: 0;
    margin: auto;
    max-height: calc(100% - 32px);
    width: calc(100% - 32px);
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
