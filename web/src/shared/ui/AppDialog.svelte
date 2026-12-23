<script lang="ts">
  import { AlertDialog } from "bits-ui";
  import type { DialogRequest } from "../../app/model/dialogStore.svelte";

  let {
    dialog = null,
    onRespond,
  }: {
    dialog: DialogRequest | null;
    onRespond: (ok: boolean) => void;
  } = $props();

  const open = $derived(dialog !== null);
</script>

<AlertDialog.Root
  {open}
  onOpenChange={(next) => {
    if (!next && dialog) onRespond(false);
  }}
>
  <AlertDialog.Portal>
    <AlertDialog.Overlay class="ad-overlay" />
    <AlertDialog.Content class="ad-content">
      {#if dialog}
        <AlertDialog.Title class="ad-title">{dialog.title}</AlertDialog.Title>
        <AlertDialog.Description class="ad-desc">
          {dialog.description}
        </AlertDialog.Description>
        <div class="ad-actions">
          {#if dialog.kind === "confirm"}
            <AlertDialog.Cancel
              class="ad-btn ad-cancel"
              onclick={() => onRespond(false)}
            >
              {dialog.cancelLabel}
            </AlertDialog.Cancel>
          {/if}
          <AlertDialog.Action
            class={["ad-btn", dialog.destructive ? "ad-danger" : "ad-confirm"]}
            onclick={() => onRespond(true)}
          >
            {dialog.confirmLabel}
          </AlertDialog.Action>
        </div>
      {/if}
    </AlertDialog.Content>
  </AlertDialog.Portal>
</AlertDialog.Root>

<style>
  :global(.ad-overlay) {
    position: fixed;
    inset: 0;
    z-index: 90;
    background: rgba(10, 9, 16, 0.56);
    backdrop-filter: blur(2px);
    animation: adFade 0.14s ease-out;
  }

  :global(.ad-content) {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    z-index: 91;
    width: calc(100% - 32px);
    max-width: 340px;
    background: var(--wb-surface);
    color: var(--wb-text);
    border: 1px solid var(--wb-sep);
    border-radius: 16px;
    padding: 18px 18px 16px;
    box-shadow: var(--wb-shadow-md);
    outline: none;
    animation: adPop 0.16s cubic-bezier(0.2, 0.8, 0.2, 1);
  }

  :global(.ad-title) {
    margin: 0 0 6px;
    font-size: 15.5px;
    font-weight: 650;
    line-height: 1.3;
  }

  :global(.ad-desc) {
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

  :global(.ad-btn) {
    flex: 1;
    border-radius: 10px;
    padding: 9.5px 12px;
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
    transition: opacity 0.12s;
  }

  :global(.ad-cancel) {
    border: 1px solid var(--wb-sep);
    background: transparent;
    color: var(--wb-text);
  }

  :global(.ad-confirm) {
    border: 0;
    background: var(--wb-accent);
    color: var(--wb-accent-text);
  }

  :global(.ad-danger) {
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

  @keyframes adPop {
    from {
      opacity: 0;
      transform: translate(-50%, -47%) scale(0.97);
    }
    to {
      opacity: 1;
      transform: translate(-50%, -50%) scale(1);
    }
  }
</style>
