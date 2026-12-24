<script lang="ts">
  import Copy from "@lucide/svelte/icons/copy";
  import Check from "@lucide/svelte/icons/check";
  import { renderEntitiesToHtml } from "../../../shared/wb-chat/serializer";
  import type {
    AttachedImage,
    PostButton,
    PostButtonRow,
    PostOptions,
    WbMessageEntity,
  } from "../../../shared/types/studio";
  import PreviewMediaGrid from "./PreviewMediaGrid.svelte";

  let {
    channelTitle = "Ваш канал",
    text = "",
    entities = [],
    images = [],
    onMoveImage,
    options,
    buttonRows = [],
  }: {
    channelTitle: string;
    text: string;
    entities: WbMessageEntity[];
    images: AttachedImage[];
    onMoveImage: (sourceId: string, targetId: string) => void;
    options: PostOptions;
    buttonRows: PostButtonRow[];
  } = $props();

  let copiedId = $state<string | null>(null);
  let copiedTimer: ReturnType<typeof setTimeout> | null = null;

  function copyPreviewText(btn: PostButton) {
    const val = btn.copyText || "";
    if (!val) return;
    navigator.clipboard?.writeText(val).catch(() => {});
    copiedId = btn.id;
    if (copiedTimer) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
      copiedId = null;
    }, 1400);
  }

  const renderedHtml = $derived(renderEntitiesToHtml(text, entities));
  const nowTime = $derived(
    new Date().toLocaleTimeString("ru-RU", {
      hour: "2-digit",
      minute: "2-digit",
    }),
  );

  function handleRichTextClick(ev: MouseEvent) {
    const target = ev.target as HTMLElement | null;
    const sp = target?.closest(".wb-spoiler");
    if (sp) sp.classList.toggle("revealed");
  }
</script>

<div class="pv-msg-wrap">
  <article class="pv-bubble">
    <div class="pv-bubble-head">
      <span class="pv-author-name">{channelTitle}</span>
      {#if options.disable_notification || options.protect_content}
        <span class="pv-flags">
          {#if options.disable_notification}<span title="Без звука"
              >Без звука</span
            >{/if}
          {#if options.protect_content}<span title="Защита контента"
              >Защита</span
            >{/if}
        </span>
      {/if}
    </div>

    <PreviewMediaGrid {images} {onMoveImage} />

    {#if text.trim()}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="pv-text wb-rich-text" onclick={handleRichTextClick}>
        {@html renderedHtml}
      </div>
    {:else if images.length === 0}
      <div class="pv-placeholder">
        Здесь появится предпросмотр поста глазами подписчика.
      </div>
    {/if}

    <div class="pv-meta">
      <span>{nowTime}</span>
    </div>
  </article>

  {#if buttonRows.length > 0 && images.length <= 1}
    <div class="pv-cta-list">
      {#each buttonRows as row (row.id)}
        {#if row.items.length > 0}
          <div class="pv-cta-row">
            {#each row.items as btn (btn.id)}
              {#if btn.mode === "copy_text"}
                <button
                  type="button"
                  class={`pv-cta ${btn.style ? `st-${btn.style}` : ""}`}
                  onclick={() => copyPreviewText(btn)}
                >
                  <span class="pv-cta-text">{copiedId === btn.id ? "Скопировано" : btn.text}</span>
                  {#if copiedId === btn.id}
                    <Check size={13} strokeWidth={2.2} class="pv-cta-ico" />
                  {:else}
                    <Copy size={13} strokeWidth={1.8} class="pv-cta-ico" />
                  {/if}
                </button>
              {:else}
                <a
                  class={`pv-cta ${btn.style ? `st-${btn.style}` : ""}`}
                  href={btn.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span class="pv-cta-text">{btn.text}</span>
                  <svg class="pv-cta-ico" viewBox="0 0 16 16" fill="none" width="13" height="13">
                    <path
                      d="M5 11L11 5M6.5 5H11V9.5"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </a>
              {/if}
            {/each}
          </div>
        {/if}
      {/each}
    </div>
  {/if}
</div>

<style>
  .pv-msg-wrap {
    max-width: 420px;
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .pv-bubble {
    background: var(--pv-bubble);
    border: 1px solid var(--pv-border);
    border-radius: 15px 15px 15px 5px;
    padding: 10px 13px 8px;
  }

  .pv-bubble-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    margin-bottom: 5px;
  }

  .pv-author-name {
    font-weight: 650;
    font-size: 13px;
    color: var(--pv-accent);
  }

  .pv-flags {
    display: flex;
    gap: 6px;
    font-size: 11px;
    color: var(--pv-muted);
  }

  .pv-text {
    font-size: 14.5px;
    line-height: 1.52;
    word-break: break-word;
  }

  .pv-placeholder {
    font-size: 13.5px;
    color: var(--pv-muted);
    line-height: 1.5;
  }

  .pv-meta {
    margin-top: 7px;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 5px;
    font-size: 11px;
    color: var(--pv-muted);
  }


  .pv-cta-list {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .pv-cta-row {
    display: flex;
    gap: 5px;
    width: 100%;
  }

  .pv-cta {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 10px 10px;
    border-radius: 11px;
    background: var(--pv-bubble);
    border: 1px solid var(--pv-border);
    color: var(--pv-accent);
    font-weight: 600;
    font-size: 13.5px;
    text-decoration: none;
    cursor: pointer;
  }

  .pv-cta-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pv-cta :global(.pv-cta-ico) {
    flex-shrink: 0;
  }

  .pv-cta.st-primary {
    background: var(--wb-accent);
    color: var(--wb-accent-text);
    border-color: transparent;
  }

  .pv-cta.st-success {
    background: var(--wb-success);
    color: #fff;
    border-color: transparent;
  }

  .pv-cta.st-danger {
    background: var(--wb-danger);
    color: #fff;
    border-color: transparent;
  }
</style>
