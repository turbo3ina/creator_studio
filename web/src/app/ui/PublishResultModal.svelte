<script lang="ts">
  import { AlertDialog } from "bits-ui";
  import Check from "@lucide/svelte/icons/check";
  import type { PublishedPost } from "../../shared/types/studio";

  let {
    post,
    onClose,
    onOpenHistory,
  }: {
    post: PublishedPost;
    onClose: () => void;
    onOpenHistory: () => void;
  } = $props();
</script>

<AlertDialog.Root
  open={true}
  onOpenChange={(next) => {
    if (!next) onClose();
  }}
>
  <AlertDialog.Portal>
    <AlertDialog.Overlay class="res-overlay" />
    <AlertDialog.Content class="res-card">
      <div class="res-icon" aria-hidden="true">
        <Check size={22} strokeWidth={2.5} />
      </div>
      <AlertDialog.Title class="res-title"
        >{post.messageId
          ? "Пост опубликован"
          : "Сообщение отправлено"}</AlertDialog.Title
      >
      <AlertDialog.Description class="res-desc">
        <strong>{post.channelTitle}</strong>{#if post.messageId}
          · сообщение <code>#{post.messageId}</code>{/if}
        {#if post.mediaCount}
          · {post.mediaCount} фото
        {/if}
      </AlertDialog.Description>
      <div class="res-actions">
        <button
          type="button"
          class="res-btn res-btn-sec"
          onclick={onOpenHistory}
        >
          К истории
        </button>
        <AlertDialog.Action class="res-btn res-btn-pri" onclick={onClose}>
          Написать ещё
        </AlertDialog.Action>
      </div>
    </AlertDialog.Content>
  </AlertDialog.Portal>
</AlertDialog.Root>

<style>
  :global(.res-overlay) {
    position: fixed;
    inset: 0;
    background: rgba(10, 9, 16, 0.56);
    backdrop-filter: blur(2px);
    z-index: 80;
  }

  :global(.res-card) {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    z-index: 81;
    width: calc(100% - 32px);
    max-width: 340px;
    background: var(--wb-surface);
    color: var(--wb-text);
    border: 1px solid var(--wb-sep);
    border-radius: 18px;
    padding: 20px 18px 16px;
    text-align: center;
    box-shadow: var(--wb-shadow-md);
    outline: none;
  }

  .res-icon {
    width: 44px;
    height: 44px;
    margin: 0 auto 12px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--wb-success) 15%, transparent);
    color: var(--wb-success);
    display: grid;
    place-items: center;
  }

  :global(.res-title) {
    margin: 0 0 6px;
    font-size: 16px;
    font-weight: 650;
  }

  :global(.res-desc) {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.45;
    color: var(--wb-muted);
  }

  .res-actions {
    margin-top: 16px;
    display: flex;
    gap: 8px;
  }

  :global(.res-btn) {
    flex: 1;
    border-radius: 10px;
    padding: 9.5px 12px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  :global(.res-btn-sec) {
    background: transparent;
    color: var(--wb-text);
    border: 1px solid var(--wb-sep);
  }

  :global(.res-btn-pri) {
    background: var(--wb-accent);
    color: var(--wb-accent-text);
    border: 0;
  }
</style>
