<script lang="ts">
  import { renderEntitiesToHtml } from "../../../shared/wb-chat/serializer";
  import type {
    AttachedImage,
    PostButton,
    PostOptions,
    WbMessageEntity,
  } from "../../../shared/types/studio";
  import PreviewMediaGrid from "./PreviewMediaGrid.svelte";

  let {
    channelTitle = "Ваш канал",
    authorSignature = "",
    text = "",
    entities = [],
    images = [],
    onMoveImage,
    options,
    button = null,
  }: {
    channelTitle: string;
    authorSignature: string;
    text: string;
    entities: WbMessageEntity[];
    images: AttachedImage[];
    onMoveImage: (sourceId: string, targetId: string) => void;
    options: PostOptions;
    button: PostButton | null;
  } = $props();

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
      {#if authorSignature}
        <span class="pv-sign">{authorSignature},</span>
      {/if}
      <span>{nowTime}</span>
    </div>
  </article>

  {#if button && images.length <= 1}
    <a
      class={`pv-cta ${button.style ? `st-${button.style}` : ""}`}
      href={button.url}
      target="_blank"
      rel="noopener noreferrer"
    >
      <span>{button.text}</span>
      <svg viewBox="0 0 16 16" fill="none" width="13" height="13">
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

  .pv-sign {
    font-style: italic;
  }

  .pv-cta {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 10px 14px;
    border-radius: 11px;
    background: var(--pv-bubble);
    border: 1px solid var(--pv-border);
    color: var(--pv-accent);
    font-weight: 600;
    font-size: 13.5px;
    text-decoration: none;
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
