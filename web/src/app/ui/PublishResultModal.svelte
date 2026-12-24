<script lang="ts">
  import { AlertDialog } from "bits-ui";
  import Check from "@lucide/svelte/icons/check";
  import TriangleAlert from "@lucide/svelte/icons/triangle-alert";
  import type { PublishFailure } from "../model/studioStore.svelte";
  import type { PublishedPost } from "../../shared/types/studio";

  let {
    posts = [],
    failures = [],
    onClose,
    onOpenHistory,
  }: {
    posts: PublishedPost[];
    failures: PublishFailure[];
    onClose: () => void;
    onOpenHistory: () => void;
  } = $props();

  const partial = $derived(failures.length > 0);

  function recipientsWord(n: number): string {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return "получатель";
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "получателя";
    return "получателей";
  }

  const title = $derived.by(() => {
    if (partial) {
      return posts.length > 0
        ? `Доставлено в ${posts.length} ${recipientsWord(posts.length)}`
        : "Отправка не завершена";
    }
    if (posts.length > 1) return "Опубликовано";
    return posts[0]?.messageId ? "Пост опубликован" : "Сообщение отправлено";
  });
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
      <div class={["res-icon", partial && "res-icon-warn"]} aria-hidden="true">
        {#if partial}
          <TriangleAlert size={22} strokeWidth={2.2} />
        {:else}
          <Check size={22} strokeWidth={2.5} />
        {/if}
      </div>
      <AlertDialog.Title class="res-title">{title}</AlertDialog.Title>
      <AlertDialog.Description class="res-desc">
        {#if posts.length === 1 && !partial}
          <strong>{posts[0].channelTitle}</strong>{#if posts[0].messageId}
            · сообщение <code>#{posts[0].messageId}</code>{/if}
          {#if posts[0].mediaCount}
            · {posts[0].mediaCount} фото
          {/if}
        {:else}
          {#each posts as p (p.id)}
            <span class="res-line">
              <span class="res-ch">{p.channelTitle}</span>{#if p.messageId}
                · <code>#{p.messageId}</code>{/if}
            </span>
          {/each}
        {/if}
      </AlertDialog.Description>

      {#if partial}
        <div class="res-fails">
          <div class="res-fails-title">Не удалось отправить:</div>
          {#each failures as f (f.channelTitle)}
            <div class="res-fail"><span class="res-fail-ch">{f.channelTitle}</span> — {f.reason}</div>
          {/each}
          <div class="res-fails-hint">Текст остался в редакторе — выберите другие получатели и отправьте снова.</div>
        </div>
      {/if}

      <div class="res-actions">
        <button
          type="button"
          class="res-btn res-btn-sec"
          onclick={onOpenHistory}
        >
          К истории
        </button>
        <AlertDialog.Action class="res-btn res-btn-pri" onclick={onClose}>
          {partial ? "Дослать" : "Написать ещё"}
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
    max-height: calc(100dvh - 48px);
    overflow-y: auto;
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

  .res-icon-warn {
    background: color-mix(in srgb, var(--wb-warn) 15%, transparent);
    color: var(--wb-warn);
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

  .res-line {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    padding: 2px 0;
  }

  .res-ch {
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--wb-text);
  }

  .res-fails {
    margin-top: 12px;
    padding: 10px 12px;
    border-radius: 11px;
    background: color-mix(in srgb, var(--wb-danger) 9%, transparent);
    border: 1px solid color-mix(in srgb, var(--wb-danger) 22%, transparent);
    text-align: left;
  }

  .res-fails-title {
    font-size: 12px;
    font-weight: 650;
    color: var(--wb-danger);
    margin-bottom: 4px;
  }

  .res-fail {
    font-size: 12px;
    line-height: 1.45;
    color: var(--wb-text);
  }

  .res-fail-ch {
    font-weight: 600;
  }

  .res-fails-hint {
    margin-top: 6px;
    font-size: 11.5px;
    line-height: 1.4;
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
